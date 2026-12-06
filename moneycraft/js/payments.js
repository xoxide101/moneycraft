// One implementation of \"take a payment\", shared by the invoice view, the bill
// view, the command line and the HTTP command API.
//
// The builders validate against the live document and return the rows to write;
// the caller commits them in one batch. Nothing here touches the DOM or state
// directly, which is what lets the server run the same rules.

import { fmtMoney, uid } from './lib.js';
import * as model from './model.js';
import * as reconcile from './reconcile.js';
import { TX_TAG } from './codes.js';

export class PaymentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PaymentError';
  }
}

export const INVOICE_METHODS = ['transfer', 'cash', 'card', 'other'];
export const BILL_METHODS = ['transfer', 'cheque', 'cash', 'card'];

function currencyOf(document, data) {
  return document?.currency || data.accounts[0]?.currency || 'USD';
}

function clientName(data, id) {
  return (data.clients || []).find((row) => row.id === id)?.name || '';
}

function accountOf(data, accountId) {
  if (!accountId) return null;
  const account = (data.accounts || []).find((row) => row.id === accountId && !row.deleted);
  if (!account) throw new PaymentError('That account no longer exists.');
  return account;
}

function lockCheck(account, date) {
  if (account && reconcile.isLocked(account, date)) {
    throw new PaymentError(
      `${account.name} is reconciled through ${account.reconciledThrough}; unlock it before posting on ${date}.`,
    );
  }
}

/**
 * One amount split across weighted buckets in whole cents. Every cent lands
 * somewhere and the shares always add back to the amount, so a split payment
 * cannot leave money missing from the register.
 */
export function splitByWeight(totalCents, weights = []) {
  const cents = Math.round(Number(totalCents) || 0);
  const cleaned = weights.map((weight) => Math.max(0, Number(weight) || 0));
  if (cents <= 0 || !cleaned.length) return [];
  const sum = cleaned.reduce((total, weight) => total + weight, 0);
  if (!sum) return cleaned.map((_, index) => (index === 0 ? cents : 0));

  const shares = cleaned.map((weight) => Math.floor((cents * weight) / sum));
  const remainders = cleaned.map((weight, index) => ({
    index,
    rest: (cents * weight) % sum,
  }));
  let left = cents - shares.reduce((total, share) => total + share, 0);
  remainders.sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of remainders) {
    if (left <= 0) break;
    shares[index] += 1;
    left -= 1;
  }
  return shares;
}

/**
 * How a payment divides over the document's chart accounts. The document's own
 * account wins; with none, each line account gets its share of the lines it
 * covers, so a mixed invoice writes one register row per category. Nothing
 * mapped falls back to the first category of the right kind, as before.
 */
function lineShares(data, document, lines, foreignKey, kind) {
  const categories = (data.categories || []).filter(
    (category) => !category.deleted && category.kind === kind,
  );
  const valid = (id) => categories.find((category) => category.id === id) || null;
  const header = valid(document?.categoryId);
  if (header) return [{ category: header, weight: 1 }];

  const groups = new Map();
  let unassigned = 0;
  for (const line of lines || []) {
    if (line.deleted || line[foreignKey] !== document?.id) continue;
    const weight = Math.abs((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0));
    const category = valid(line.categoryId);
    if (!category) {
      unassigned += weight;
      continue;
    }
    const group = groups.get(category.id) || { category, weight: 0 };
    group.weight += weight;
    groups.set(category.id, group);
  }
  // A line with no account of its own falls back to the first category of the
  // kind, as a single-row payment always did; counting its value there keeps a
  // half-mapped document from putting all of the money on its one mapped line.
  if (unassigned > 0 && categories[0]) {
    const fallback = categories[0];
    const group = groups.get(fallback.id) || { category: fallback, weight: 0 };
    group.weight += unassigned;
    groups.set(fallback.id, group);
  }
  const mapped = [...groups.values()].filter((group) => group.weight > 0);
  if (mapped.length === 1) return [{ category: mapped[0].category, weight: 1 }];
  if (mapped.length > 1) return mapped;
  return categories.length ? [{ category: categories[0], weight: 1 }] : [];
}

/** The one account a single-row document posts to (used for matched rows). */
function mappedCategory(data, document, lines, foreignKey, kind) {
  const shares = lineShares(data, document, lines, foreignKey, kind);
  if (!shares.length) return null;
  return [...shares].sort((a, b) => b.weight - a.weight)[0].category;
}

/**
 * Weighted buckets to register amounts: the one place money is apportioned.
 * A till sale and a document both hand it category weights and get back rows
 * that add up to the amount exactly, because splitByWeight is the only
 * rounding step. A bucket with no category joins the fallback, and no bucket
 * with a category at all falls back whole rather than losing the money.
 */
export function apportionByWeight(weights = [], amountCents = 0, fallbackCategoryId = null) {
  const cents = Math.round(Number(amountCents) || 0);
  if (cents <= 0) return [];
  const groups = new Map();
  let unassigned = 0;
  for (const bucket of weights) {
    const weight = Math.abs(Number(bucket?.weight) || 0);
    if (!weight) continue;
    if (!bucket.categoryId) {
      unassigned += weight;
      continue;
    }
    groups.set(bucket.categoryId, (groups.get(bucket.categoryId) || 0) + weight);
  }
  const fallback = fallbackCategoryId || null;
  if (unassigned > 0 && fallback) {
    groups.set(fallback, (groups.get(fallback) || 0) + unassigned);
  }
  if (!groups.size) return [{ categoryId: fallback, amount: cents }];
  const ids = [...groups.keys()];
  if (ids.length === 1) return [{ categoryId: ids[0], amount: cents }];
  const amounts = splitByWeight(cents, ids.map((id) => groups.get(id)));
  return ids
    .map((id, index) => ({ categoryId: id, amount: amounts[index] || 0 }))
    .filter((row) => row.amount > 0);
}

/**
 * One category and amount per register row. A single mapped account keeps the
 * whole amount; several accounts split it by the lines each one covers.
 */
function allocationsFor(data, document, lines, foreignKey, kind, amountCents) {
  const shares = lineShares(data, document, lines, foreignKey, kind);
  return apportionByWeight(
    shares.map((share) => ({ categoryId: share.category.id, weight: share.weight })),
    amountCents,
    shares.length ? shares[0].category.id : null,
  );
}

/**
 * One amount split over the categories its lines carry. The till uses this so
 * two items with different default income accounts write two register rows;
 * value with no account falls back to the first category, as a single-row sale
 * always did. Every cent lands somewhere.
 */
export function categoryAllocations(
  lines = [],
  amountCents = 0,
  fallbackCategoryId = null,
  validCategoryIds = null,
) {
  // An item may point at a category that was since deleted or changed kind; a
  // register row must never post to a category the books no longer know.
  const allowed = validCategoryIds ? new Set(validCategoryIds) : null;
  const valid = (id) => (id && (!allowed || allowed.has(id)) ? id : null);
  return apportionByWeight(
    (lines || []).map((line) => ({ categoryId: valid(line?.categoryId), weight: line?.amount })),
    amountCents,
    valid(fallbackCategoryId),
  );
}

/**
 * What a payment would write to the register, before it is saved. It uses the
 * same allocation as the posted rows, so the preview cannot promise a split the
 * payment does not make.
 */
export function paymentPreview({
  data = {},
  document = null,
  lines = [],
  foreignKey = '',
  kind = 'income',
  amountCents = 0,
} = {}) {
  const cents = Math.round(Number(amountCents) || 0);
  const categories = (data.categories || []).filter((row) => !row.deleted);
  const label = (id) => categories.find((row) => row.id === id)?.name || 'Uncoded';
  if (!document || !cents) return [];
  return allocationsFor(data, document, lines, foreignKey, kind, cents).map((row) => ({
    ...row,
    category: label(row.categoryId),
  }));
}

/**
 * The batch that collapses a split payment into one register row. Shared by the
 * invoice and bill views so the two cannot disagree about the sign, the target
 * account or the payment's id list. Call it from one `state.commitMany`.
 */
export function mergeSplitEntries({ entity, payment, split = [], categoryId = null }) {
  const keep = split[0]?.transaction;
  if (!keep) return [];
  const amount = Number(keep.amount) < 0 ? -Math.abs(payment.amount) : Math.abs(payment.amount);
  return [
    {
      entity: 'transaction',
      type: 'update',
      row: { ...keep, categoryId: categoryId || keep.categoryId || null, amount, cleared: true },
    },
    ...split.slice(1).map((row) => ({
      entity: 'transaction',
      type: 'delete',
      row: { ...row.transaction, deleted: true },
    })),
    {
      entity,
      type: 'update',
      row: { ...payment, transactionId: keep.id, transactionIds: '[]' },
    },
  ];
}

/**
 * Every register row behind a payment. Payments written before split payments
 * existed only carry transactionId; a split payment lists the rest in
 * transactionIds, so one removal cleans up all of its rows.
 */
export function paymentTransactionIds(payment) {
  const ids = [];
  if (payment?.transactionId) ids.push(payment.transactionId);
  let extra = payment?.transactionIds;
  if (typeof extra === 'string') {
    try {
      extra = JSON.parse(extra || '[]');
    } catch {
      extra = [];
    }
  }
  if (Array.isArray(extra)) {
    for (const id of extra) if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function paymentSplitField(transactionIds) {
  return transactionIds.length > 1 ? JSON.stringify(transactionIds) : '[]';
}

/**
 * The register rows behind a split payment, with their categories, for the
 * document's payment list. Empty for an ordinary single-row payment.
 */
export function paymentSplit(payment, data = {}) {
  const ids = paymentTransactionIds(payment);
  if (ids.length < 2) return [];
  const transactions = data.transactions || [];
  const categories = (data.categories || []).filter((row) => !row.deleted);
  return ids
    .map((id) => transactions.find((row) => row.id === id && !row.deleted))
    .filter(Boolean)
    .map((transaction) => ({
      transaction,
      category: categories.find((row) => row.id === transaction.categoryId) || null,
      amount: transaction.amount,
    }));
}

/**
 * The rows for a customer payment: one payment plus, when money reaches an
 * account, the matching income row in the register.
 */
export function invoicePaymentEntries({
  invoice,
  data,
  amountCents,
  date,
  method = 'transfer',
  accountId = null,
  notes = '',
}) {
  const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
  const state = model.invoiceState(invoice, totals, model.refundState(invoice, data.invoiceLines));
  if (state.key === 'draft') {
    throw new PaymentError('This invoice is still a draft — send it before taking a payment.');
  }
  if (['void', 'credit', 'refunded'].includes(state.key) || invoice.refundedAt) {
    throw new PaymentError('This invoice is closed — no further payments.');
  }
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new PaymentError('Enter an amount above zero.');
  }
  if (amountCents > totals.due) {
    throw new PaymentError(
      `That is more than the ${fmtMoney(totals.due, currencyOf(invoice, data))} still owed on ${invoice.number}.`,
    );
  }

  const chosen = String(method || 'transfer').toLowerCase();
  if (!INVOICE_METHODS.includes(chosen)) {
    throw new PaymentError(`Method must be one of ${INVOICE_METHODS.join(', ')}.`);
  }
  const account = accountOf(data, accountId);
  lockCheck(account, date);

  const now = new Date().toISOString();
  const entries = [];
  const transactionIds = [];

  if (account) {
    const allocations = allocationsFor(
      data,
      invoice,
      data.invoiceLines,
      'invoiceId',
      'income',
      amountCents,
    );

    for (const allocation of allocations) {
      const id = uid();
      transactionIds.push(id);
      entries.push({
        entity: 'transaction',
        type: 'create',
        row: {
          id,
          accountId: account.id,
          categoryId: allocation.categoryId,
          projectId: invoice.projectId || null,
          date,
          payee: clientName(data, invoice.clientId) || `Invoice ${invoice.number}`,
          notes: `${TX_TAG.PAYMENT} Invoice ${invoice.number}${notes ? ` ${notes}` : ''}`,
          amount: allocation.amount,
          cleared: true,
          rev: 0,
          createdAt: now,
        },
      });
    }
  }
  const transactionId = transactionIds[0] || null;

  const payment = {
    id: uid(),
    invoiceId: invoice.id,
    projectId: invoice.projectId || null,
    accountId: account?.id || null,
    transactionId,
    transactionIds: paymentSplitField(transactionIds),
    date,
    amount: amountCents,
    method: chosen,
    notes,
    rev: 0,
    createdAt: now,
  };
  entries.push({ entity: 'payment', type: 'create', row: payment });

  return {
    entries,
    payment,
    transactionId,
    transactionIds,
    account,
    totals,
    remaining: totals.due - amountCents,
  };
}

/**
 * The rows for a vendor payment: the expense, the instalment and the bill's
 * new status. The three rows are meant to be committed together.
 */
export function billPaymentEntries({
  bill,
  data,
  amountCents,
  date,
  accountId,
  method = 'transfer',
  checkNumber = '',
  notes = '',
  categoryId = null,
  transactionId = null,
}) {
  const totals = model.billTotals(bill, data.billLines, data.billPayments);
  const state = model.billState(bill, totals);
  if (state.key === 'draft') {
    throw new PaymentError('This bill is still a draft — mark it open before paying it.');
  }
  if (['void', 'credit', 'paid'].includes(state.key)) {
    throw new PaymentError(`This bill is ${state.label.toLowerCase()} — no further payments.`);
  }
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new PaymentError('Enter an amount above zero.');
  }
  if (amountCents > totals.due) {
    throw new PaymentError(
      `That is more than the ${fmtMoney(totals.due, currencyOf(bill, data))} still owed on ${bill.number}.`,
    );
  }

  const account = accountOf(data, accountId);
  if (!account) throw new PaymentError('Choose the account the money came out of.');

  const chosen = String(method || 'transfer').toLowerCase();
  if (!BILL_METHODS.includes(chosen)) {
    throw new PaymentError(`Method must be one of ${BILL_METHODS.join(', ')}.`);
  }
  const cheque = chosen === 'cheque' ? String(checkNumber || '').trim() : '';
  if (chosen === 'cheque' && !cheque) {
    throw new PaymentError('Enter the cheque number, so the payment can be matched on the bank statement.');
  }
  if (cheque.length > 24) throw new PaymentError('A cheque number is at most 24 characters.');

  const currency = currencyOf(bill, data);
  const wanted = String(transactionId || '').trim();
  let matched = null;
  if (wanted) {
    matched = (data.transactions || []).find((row) => row.id === wanted && !row.deleted) || null;
    if (!matched) {
      throw new PaymentError(
        'That register row is no longer in the books. Choose another, or record a new expense.',
      );
    }
    if (matched.accountId !== account.id) {
      throw new PaymentError('That register row belongs to a different account.');
    }
    const expected = -Math.abs(amountCents);
    if (Math.round(Number(matched.amount) || 0) !== expected) {
      throw new PaymentError(
        `That register row is ${fmtMoney(matched.amount, currency)}, not the ${fmtMoney(
          expected,
          currency,
        )} this payment needs.`,
      );
    }
    const taken =
      (data.billPayments || []).some(
        (row) => !row.deleted && row.transactionId === matched.id && row.billId !== bill.id,
      ) ||
      (data.payments || []).some((row) => !row.deleted && row.transactionId === matched.id) ||
      (data.bills || []).some(
        (row) =>
          !row.deleted &&
          row.id !== bill.id &&
          row.transactionId === matched.id &&
          !['draft', 'void'].includes(row.status),
      );
    if (taken) {
      throw new PaymentError('That register row is already matched to another payment.');
    }
  }

  // A matched row is already in the register, so the money has left: asking
  // whether the account can afford it again would count the expense twice.
  const when = matched ? String(matched.date || date).slice(0, 10) : date;
  lockCheck(account, when);
  if (!matched) {
    const funds = model.accountFundsError(account, data.transactions, -Math.abs(amountCents), currency);
    if (funds) throw new PaymentError(funds);
  }

  const now = new Date().toISOString();
  const remaining = totals.due - amountCents;
  const billTag = `${TX_TAG.BILL} ${bill.number}`;
  const transactionIds = [];
  const registerEntries = [];

  if (matched) {
    // A register row already exists, so it keeps its single account; there is
    // nothing to split without writing a second row the bank cannot match.
    const expenseCategory =
      String(categoryId || '').trim() ||
      mappedCategory(data, bill, data.billLines, 'billId', 'expense')?.id ||
      null;
    transactionIds.push(matched.id);
    registerEntries.push({
      entity: 'transaction',
      type: 'update',
      row: {
        ...matched,
        accountId: account.id,
        categoryId: expenseCategory || matched.categoryId || null,
        projectId: bill.projectId || matched.projectId || null,
        contactId: bill.clientId || matched.contactId || null,
        date: when,
        cleared: true,
        notes: String(matched.notes || '').includes(TX_TAG.BILL)
          ? matched.notes
          : [matched.notes, billTag].filter(Boolean).join(' · '),
      },
    });
  } else {
    const explicit = String(categoryId || '').trim();
    const allocations = explicit
      ? [{ categoryId: explicit, amount: amountCents }]
      : allocationsFor(data, bill, data.billLines, 'billId', 'expense', amountCents);
    for (const allocation of allocations) {
      const id = uid();
      transactionIds.push(id);
      registerEntries.push({
        entity: 'transaction',
        type: 'create',
        row: {
          id,
          accountId: account.id,
          categoryId: allocation.categoryId,
          projectId: bill.projectId || null,
          contactId: bill.clientId,
          date: when,
          payee: clientName(data, bill.clientId) || `Bill ${bill.number}`,
          notes: `${billTag}${notes ? ` ${notes}` : ''}`,
          checkNumber: cheque,
          amount: -Math.abs(allocation.amount),
          cleared: true,
          rev: 0,
          createdAt: now,
        },
      });
    }
  }

  const linkedId = transactionIds[0] || null;
  const payment = {
    id: uid(),
    billId: bill.id,
    accountId: account.id,
    date: when,
    amount: amountCents,
    transactionId: linkedId,
    transactionIds: paymentSplitField(transactionIds),
    method: chosen,
    checkNumber: cheque,
    notes,
    rev: 0,
    createdAt: now,
  };

  const entries = [
    ...registerEntries,
    { entity: 'billPayment', type: 'create', row: payment },
    {
      entity: 'bill',
      type: 'update',
      row: {
        ...bill,
        status: remaining <= 0 ? 'paid' : 'open',
        paidDate: when,
        accountId: account.id,
        transactionId: linkedId,
      },
    },
  ];

  return {
    entries,
    payment,
    transactionId: linkedId,
    transactionIds,
    account,
    totals,
    remaining,
    matched: Boolean(matched),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(left, right) {
  const a = new Date(`${String(left || '').slice(0, 10)}T12:00:00Z`);
  const b = new Date(`${String(right || '').slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return Infinity;
  return Math.abs(Math.round((a.getTime() - b.getTime()) / DAY_MS));
}

/**
 * Register rows a scanned receipt could be the paper for: the same account and
 * the same expense amount, close to the purchase date, and not already matched
 * to another bill or invoice. The person still chooses; this only offers rows.
 */
export function receiptMatchCandidates({
  data = {},
  accountId = '',
  amountCents = 0,
  date = '',
  days = 10,
} = {}) {
  const amount = Math.round(Number(amountCents) || 0);
  const on = String(date || '').slice(0, 10);
  if (!accountId || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return [];

  const used = new Set();
  for (const row of data.billPayments || []) {
    if (!row.deleted && row.transactionId) used.add(row.transactionId);
  }
  for (const row of data.payments || []) {
    if (!row.deleted && row.transactionId) used.add(row.transactionId);
  }
  for (const bill of data.bills || []) {
    if (!bill.deleted && bill.transactionId && !['draft', 'void'].includes(bill.status)) {
      used.add(bill.transactionId);
    }
  }

  return (data.transactions || [])
    .filter(
      (row) =>
        row &&
        !row.deleted &&
        row.accountId === accountId &&
        Math.round(Number(row.amount) || 0) === -amount &&
        !used.has(row.id),
    )
    .map((transaction) => ({ transaction, daysAway: daysBetween(transaction.date, on) }))
    .filter((row) => row.daysAway <= Math.max(0, Number(days) || 0))
    .sort(
      (a, b) =>
        a.daysAway - b.daysAway ||
        String(b.transaction.date).localeCompare(String(a.transaction.date)),
    );
}

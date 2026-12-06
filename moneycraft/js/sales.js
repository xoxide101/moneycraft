// Writing and reversing a till sale. A sale touches an invoice, its lines, a
// payment, a register row and stock movements, so all of it happens here
// instead of in the view: a half-written sale must never reach the books.
//
// Three actions:
//   chargeSale — validate the cart, write the sale row by row, and take back
//                every row already written if one write fails.
//   voidSale   — the sale was a mistake. Remove the payment and its register
//                row, put the stock back, mark the invoice void. It disappears
//                from the day's sales report because it never happened.
//   refundSale — the customer brought goods back, all of them or some. Keep
//                the original sale and payment (the day's Z-report must not
//                change), post the returned value as today's refund expense,
//                restock only the returned units, and close the invoice once
//                every line has come back. Every refund also writes a numbered
//                credit note the customer can be sent and the books matched to.
//
// The reversals take a per-invoice lock and re-read the invoice after claiming
// it, so a double tap cannot post two refunds or restock twice.

import { fmtMoney, todayISO, uid } from './lib.js';
import * as state from './state.js';
import * as model from './model.js';
import { normalizeLocation, onHandAt, tillTotals } from './inventory.js';
import { TX_TAG } from './codes.js';
import { categoryAllocations, paymentTransactionIds } from './payments.js';
import { guard } from './staff.js';

const inFlight = new Set();

function appendNote(notes, line) {
  const text = String(notes || '').trim();
  return text ? `${text} · ${line}` : line;
}

function current(invoice) {
  return state.byId(state.data.invoices, invoice.id) || invoice;
}

export function saleMovements(invoice) {
  return state.data.stockMovements.filter(
    (row) => !row.deleted && row.refId === invoice.id && row.reason === 'sale',
  );
}

export function salePayments(invoice) {
  return state.data.payments.filter((row) => !row.deleted && row.invoiceId === invoice.id);
}

/* --------------------------------------------------------------- charge */

/**
 * Ring up a cart. The caller gets the saved invoice or an Error; on failure
 * every row this attempt wrote has already been discarded.
 */
export async function chargeSale({
  // The caller's role is a workflow control; the server still validates totals.
  cart = [],
  taxBp = 0,
  method = 'card',
  accountId = '',
  clientId = '',
  issuerId = '',
  cash = 0,
  tenders = null,
  roundCash = false,
} = {}) {
  guard('sale');
  if (!cart.length) throw new Error('The sale is empty.');

  const account =
    state.byId(state.data.accounts, accountId) || state.data.accounts[0] || null;
  if (!account) throw new Error('Pick an account for the money.');

  const totals = tillTotals(cart, taxBp);
  if (clientId) {
    const contact = state.byId(state.data.clients, clientId);
    // The sale is written as a sent invoice, so its whole total counts.
    const limit = model.creditCheck(contact, state.data, { total: totals.total });
    if (!limit.fits) {
      throw new Error(
        `Account paused: ${contact.name} would go over the approved credit limit of ${fmtMoney(limit.limit, account.currency || 'USD')}.`,
      );
    }
  }
  for (const line of cart) {
    const product = state.byId(state.data.products, line.productId);
    if (!product) throw new Error('An item in the sale no longer exists.');
    if (product.trackStock === false) continue;
    const onHand = onHandAt(product.id, state.data.stockMovements, product.location);
    if (onHand < line.quantity) {
      throw new Error(`Only ${Math.max(onHand, 0)} × ${product.name} on hand.`);
    }
  }

  const roundToFive = (cents) => Math.round((Number(cents) || 0) / 5) * 5;
  const rows = (Array.isArray(tenders) && tenders.length
    ? tenders
    : [{ method, accountId, amount: totals.total, tendered: method === 'cash' ? cash : 0 }]
  ).map((tender) => ({
    method: tender.method || method || 'card',
    account: state.byId(state.data.accounts, tender.accountId) || account,
    amount: Math.max(0, Math.round(Number(tender.amount) || 0)),
    tendered: tender.tendered === null || tender.tendered === undefined
      ? null
      : Math.max(0, Math.round(Number(tender.tendered) || 0)),
  }));

  const currencies = new Set(rows.map((tender) => tender.account?.currency || 'USD'));
  if (currencies.size > 1) throw new Error('Every tender must use the same currency.');

  // Allocate each tender against the sale in order. The last row absorbs any
  // overrun, so payments always add up to the invoice total even when a cash
  // customer hands over the next note.
  let left = totals.total;
  for (const tender of rows) {
    const applied = Math.min(tender.amount, left);
    if (tender.method === 'cash') {
      let received = tender.tendered ?? applied;
      // Rounding belongs to the cash handled at the counter, never to the
      // invoice total. Round up enough to cover the cash portion.
      if (roundCash) received = Math.max(applied, roundToFive(received));
      if (received < applied) {
        throw new Error(
          `Cash received is ${fmtMoney(applied - received, account.currency || 'USD')} short.`,
        );
      }
      tender.tendered = received;
      tender.change = received - applied;
    } else {
      tender.tendered = null;
      tender.change = 0;
    }
    tender.applied = applied;
    left -= applied;
  }
  if (left > 0) {
    throw new Error(`Payments are ${fmtMoney(left, account.currency || 'USD')} short of the total.`);
  }
  for (const tender of rows) {
    if (!tender.account) throw new Error('Pick an account for every tender.');
    if (tender.applied <= 0) continue;
  }
  const change = rows.reduce((total, tender) => total + (tender.change || 0), 0);

  const now = new Date().toISOString();
  const invoiceId = uid();
  const number = state.nextInvoiceNumber();

  // Build the whole sale first, then write it in one browser transaction: a
  // half-written sale (an invoice without its lines or stock) must never
  // reach the books, however the tab ends.
  const entries = [];
  const add = (entity, row) => {
    entries.push({ entity, row, type: 'create' });
    return entries.length - 1;
  };

  const incomeCategories = state.data.categories.filter(
    (category) => !category.deleted && category.kind === 'income',
  );
  const posIncomeCategory = incomeCategories[0] || null;
  const incomeIds = incomeCategories.map((category) => category.id);
  // Only a line whose account is still a live income account counts; a deleted
  // or reclassified account falls back like an uncoded item.
  const lineAccounts = cart.map((line) => {
    const account = state.byId(state.data.products, line.productId)?.incomeCategoryId || null;
    return account && incomeIds.includes(account) ? account : null;
  });
  // With one item account on every line the invoice carries it; otherwise the
  // header is left blank so the chart maps each line to its own account instead
  // of reporting the whole sale under the first item's ledger.
  const headerCategory =
    lineAccounts.length && lineAccounts.every((id) => id && id === lineAccounts[0])
      ? lineAccounts[0]
      : null;
  const invoiceIndex = add('invoice', {
    id: invoiceId,
    number,
    categoryId: headerCategory ?? posIncomeCategory?.id ?? null,
    clientId: clientId || null,
    projectId: null,
    issueDate: todayISO(),
    dueDate: todayISO(),
    currency: rows[0]?.account?.currency || account.currency || 'USD',
    taxBp,
    status: 'sent',
    issuerId: issuerId || null,
    channel: 'pos',
    notes: 'Point of sale',
    rev: 0,
    createdAt: now,
  });

  for (const [position, line] of cart.entries()) {
    const product = state.byId(state.data.products, line.productId);
    add('invoiceLine', {
      id: uid(),
      invoiceId,
      productId: product.id,
      // The item's own income account keeps its sales on its ledger; blank
      // falls back to the till's default category below.
      categoryId: product.incomeCategoryId || null,
      description: product.name,
      quantity: Math.round(line.quantity * 100),
      unitPrice: Number(line.unitPrice) || 0,
      position,
      taxable: line.taxable !== false,
      taxBp: product.taxBp === null || product.taxBp === undefined ? null : Number(product.taxBp),
      refundedQuantity: 0,
      rev: 0,
      createdAt: now,
    });
  }

  const incomeCategory = state.data.categories.find((category) => category.kind === 'income');
  // Split the money over the items' own income accounts, so a till sale of two
  // differently coded items writes a row for each instead of putting everything
  // on the first income category.
  const saleLines = cart.map((line, index) => ({
    categoryId: lineAccounts[index],
    amount: Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100),
  }));
  const paymentIndexes = [];
  for (const [index, tender] of rows.entries()) {
    if (tender.applied <= 0) continue;
    const allocations = categoryAllocations(
      saleLines,
      tender.applied,
      posIncomeCategory?.id ?? null,
      incomeIds,
    );
    const transactionIds = [];
    for (const allocation of allocations) {
      const transactionId = uid();
      transactionIds.push(transactionId);
      add('transaction', {
        id: transactionId,
        accountId: tender.account.id,
        categoryId: allocation.categoryId,
        projectId: null,
        contactId: clientId || null,
        date: todayISO(),
        payee: clientId ? state.clientName(clientId) : 'Walk-in sale',
        notes: `${TX_TAG.POS} Invoice ${number} · ${tender.method}`,
        amount: allocation.amount,
        cleared: true,
        rev: 0,
        createdAt: now,
      });
    }
    const transactionId = transactionIds[0] || null;

    const note = tender.method === 'cash'
      ? `POS · cash ${fmtMoney(tender.tendered, tender.account.currency || 'USD')} · change ${fmtMoney(
          tender.change,
          tender.account.currency || 'USD',
        )}${roundCash ? ' · rounded' : ''}${rows.length > 1 ? ` · split ${index + 1}/${rows.length}` : ''}`
      : `POS · ${tender.method}${rows.length > 1 ? ` · split ${index + 1}/${rows.length}` : ''}`;
    paymentIndexes.push(
      add('payment', {
        id: uid(),
        invoiceId,
        projectId: null,
        accountId: tender.account.id,
        transactionId,
        transactionIds: transactionIds.length > 1 ? JSON.stringify(transactionIds) : '[]',
        date: todayISO(),
        amount: tender.applied,
        method: tender.method,
        tendered: tender.method === 'cash' ? tender.tendered : null,
        changeCents: tender.method === 'cash' ? tender.change : null,
        notes: note,
        rev: 0,
        createdAt: now,
      }),
    );
  }

  for (const line of cart) {
    const product = state.byId(state.data.products, line.productId);
    if (product.trackStock === false) continue;
    add('stockMovement', {
      id: uid(),
      productId: product.id,
      quantity: -line.quantity,
      reason: 'sale',
      unitCost: Number(product.cost) || 0,
      refId: invoiceId,
      location: normalizeLocation(product.location),
      date: todayISO(),
      notes: number,
      rev: 0,
      createdAt: now,
    });
  }

  const savedRows = await state.commitMany(entries);
  return {
    invoice: savedRows[invoiceIndex],
    totals,
    change,
    number,
    payments: paymentIndexes.map((index) => savedRows[index]),
    tenders: rows,
  };
}

/* ------------------------------------------------------------ reversals */

function assertInvoice(invoice) {
  if (!invoice) throw new Error('That invoice no longer exists.');
  if (invoice.creditOf) throw new Error(`${invoice.number} is a credit note — it cannot be refunded.`);
  if (invoice.status === 'draft') throw new Error(`${invoice.number} is a draft — send it before refunding.`);
  if (invoice.status === 'void') throw new Error(`${invoice.number} is already void.`);
  if (invoice.refundedAt) throw new Error(`${invoice.number} has already been refunded.`);
  // Refunds pay money back, so there has to be money received. A balance still
  // owing is settled or voided, not refunded; that keeps the credit note from
  // creating a credit the invoice's own balance does not account for.
  const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
  if (totals.total > 0 && totals.due > 0) {
    throw new Error(`${invoice.number} still has money owing — record the payment before refunding it.`);
  }
}

async function withLock(invoice, work, { refundGuard = true } = {}) {
  const row = current(invoice);
  if (inFlight.has(row.id)) throw new Error('That sale is already being reversed.');
  inFlight.add(row.id);
  try {
    if (refundGuard) assertInvoice(row);
    return await work(row);
  } finally {
    inFlight.delete(row.id);
  }
}

/** The stock item an invoice line came from, falling back to its description. */
function productForLine(line) {
  if (line.productId) {
    const product = state.byId(state.data.products, line.productId);
    if (product) return product;
  }
  return state.data.products.find(
    (product) => !product.deleted && product.name === line.description,
  ) || null;
}

/**
 * Put whole units back on the shelf at the cost they left at. `pairs` is a list
 * of [line, quantity in hundredths], so a partial refund returns only what came
 * back while a void returns everything.
 */
async function restockLines(invoice, pairs, label, when = todayISO()) {
  const now = new Date().toISOString();
  const entries = [];
  for (const [line, rawQuantity] of pairs) {
    // Stock moves in whole units. A fractional invoice line (hours, say) is not
    // shelf stock, so never invent the extra half unit.
    const units = Math.floor((Number(rawQuantity) || 0) / 100);
    if (units <= 0) continue;
    const product = productForLine(line);
    if (!product || product.trackStock === false) continue;
    const movement = saleMovements(invoice).find((row) => row.productId === product.id);
    entries.push({
      entity: 'stockMovement',
      type: 'create',
      row: {
        id: uid(),
        productId: product.id,
        quantity: units,
        reason: 'return',
        unitCost: Number(movement?.unitCost ?? product.cost) || 0,
        refId: invoice.id,
        location: movement?.location || normalizeLocation(product.location),
        date: when,
        notes: label,
        rev: 0,
        createdAt: now,
      },
    });
  }
  const rows = entries.length ? await state.commitMany(entries) : [];
  return { restocked: rows.length, rows };
}

/** The sale never happened: no payment, no income row, stock back. */
export function voidSale(invoice) {
  guard('void');
  return withLock(invoice, async (row) => {
    // A void rewrites the sale's day, which only makes sense for a till sale.
    // An office invoice is voided as a document, not reversed out of the books.
    if (row.channel !== 'pos') throw new Error('Only a till sale can be voided.');
    const refund = model.refundState(row, state.data.invoiceLines);
    if (refund.any) {
      throw new Error(`${row.number} has a refund recorded — refund the rest instead of voiding it.`);
    }

    let removed = 0;
    for (const payment of salePayments(row)) {
      for (const id of paymentTransactionIds(payment)) {
        const tx = state.byId(state.data.transactions, id);
        if (tx) await state.discard('transaction', tx);
      }
      await state.discard('payment', payment);
      removed += 1;
    }
    const { restocked } = await restockLines(
      row,
      refund.lines.map((line) => [line, line.quantity]),
      `Void ${row.number}`,
    );
    await state.commit(
      'invoice',
      { ...row, status: 'void', notes: appendNote(row.notes, `Voided ${todayISO()}`) },
      'update',
    );
    return { restocked, payments: removed };
  });
}

/**
 * The customer was refunded, at the till or against a sent invoice. `requested`
 * maps line ids to the quantity being brought back (hundredths); omit it to
 * return whatever is still outstanding. The original sale and its payment stay,
 * so its day still reports what was sold, while the returned value becomes
 * today's refund expense and a credit note. Money only goes back as far as it
 * came in: an unpaid invoice is credited without a cash row.
 */
export function refundSale(
  invoice,
  requested = null,
  { date, reason, accountCredit = false } = {},
) {
  // When and why are part of the record, not an afterthought: they go on the
  // credit note, its register row, the stock return and the original invoice.
  const typed = String(date || '').trim();
  if (typed && (!/^\d{4}-\d{2}-\d{2}$/.test(typed) || Number.isNaN(Date.parse(`${typed}T12:00:00`)))) {
    throw new Error('Enter a valid refund date.');
  }
  const when = typed ? typed.slice(0, 10) : todayISO();
  const why = String(reason || '').trim().slice(0, 200);
  guard('refund');
  return withLock(invoice, async (row) => {
    const issued = String(row.issueDate || '').slice(0, 10);
    if (when > todayISO()) throw new Error('A refund cannot be dated in the future.');
    if (issued && when < issued) {
      throw new Error(`A refund cannot be dated before ${row.number} was issued (${issued}).`);
    }
    if (
      state.data.payments.some(
        (payment) =>
          payment.invoiceId === row.id && !payment.deleted && payment.creditNoteId,
      )
    ) {
      throw new Error('This invoice was paid with account credit. Remove that payment before refunding.');
    }
    const refund = model.refundState(row, state.data.invoiceLines);
    if (!refund.lines.length) throw new Error(`${row.number} has no lines to refund.`);

    const request = {};
    for (const line of refund.lines) {
      request[line.id] = requested ? requested[line.id] : line.remainingQuantity;
    }
    const quote = model.refundQuote(row, state.data.invoiceLines, request);
    if (!quote.returning.length) throw new Error(`${row.number} has nothing left to refund.`);

    // What can be paid back: the money received on this invoice, less refunds
    // already paid. The guard above means a fully paid invoice passes this
    // whole; the cap is the safety net against paying out more than came in.
    const cashRefunded = state.data.invoices
      .filter((credit) => credit.creditOf === row.id && !credit.deleted)
      .reduce((total, credit) => {
        const tx = credit.transactionId
          ? state.byId(state.data.transactions, credit.transactionId)
          : null;
        return total + (tx ? Math.abs(Number(tx.amount) || 0) : 0);
      }, 0);
    const received = model.invoiceTotals(row, state.data.invoiceLines, state.data.payments).paid;
    const cash = accountCredit
      ? 0
      : Math.max(0, Math.min(quote.amount, received - cashRefunded));

    // Restock, expense, line counters and the closed invoice have to move as
    // one sale-side fact. If a write fails, undo every write this attempt made
    // so the shelf and the books do not disagree.
    const undo = [];
    const remember = (entry) => undo.push(entry);

    try {
      const payment = salePayments(row)[0] || null;
      const now = new Date().toISOString();
      const creditNumber = state.nextCreditNoteNumber();
      const label = `${quote.allReturned ? 'Refund' : 'Part refund'} ${row.number} · ${creditNumber}${
        why ? ` — ${why}` : ''
      }`;
      const { restocked, rows } = await restockLines(
        row,
        quote.returning.map((line) => [line, line.refundQuantity]),
        label,
        when,
      );
      for (const saved of rows) remember({ entity: 'stockMovement', row: saved });

      let refundTransaction = null;
      if (cash > 0) {
        const refundAccount =
          state.byId(state.data.accounts, payment?.accountId) || state.data.accounts[0] || null;
        const issue = refundAccount
          ? model.accountFundsError(
              refundAccount,
              state.data.transactions,
              -Math.abs(cash),
              refundAccount.currency || row.currency || 'USD',
            )
          : '';
        if (issue) throw new Error(issue);
        const refundCategory =
          state.data.categories.find(
            (category) => category.kind === 'expense' && /refund|return/i.test(category.name || ''),
          ) || null;
        refundTransaction = await state.commit(
          'transaction',
          {
            id: uid(),
            accountId: payment?.accountId || state.data.accounts[0]?.id || null,
            categoryId: refundCategory?.id ?? null,
            projectId: row.projectId || null,
            contactId: row.clientId || null,
            date: when,
            payee: row.clientId ? state.clientName(row.clientId) : 'Walk-in refund',
            notes: `${TX_TAG.REFUND} Invoice ${row.number} · ${creditNumber}${
              why ? ` — ${why}` : ''
            }`,
            amount: -Math.abs(cash),
            cleared: true,
            rev: 0,
            createdAt: now,
          },
          'create',
        );
        remember({ entity: 'transaction', row: refundTransaction });
      }

      // The customer-facing document for what came back. It lives in the same
      // invoice table as the sale (channel 'credit', negative totals), points at
      // the invoice it credits and at the register row that paid the money back,
      // so it can be printed, emailed and matched during reconciliation. Its
      // credited total is stored, not recomputed, so it agrees with the refund
      // row to the cent even when tax allocation would round differently.
      const originalTotals = model.invoiceTotals(row, state.data.invoiceLines, []);
      const returnedSubtotal = quote.returning.reduce(
        (total, line) =>
          total + Math.round((line.refundQuantity * (Number(line.unitPrice) || 0)) / 100),
        0,
      );
      const fullDiscount = model.discountCents(row, originalTotals.subtotal);
      const creditDiscount = originalTotals.subtotal > 0
        ? Math.min(
            returnedSubtotal,
            Math.round((fullDiscount * returnedSubtotal) / originalTotals.subtotal),
          )
        : 0;
      const creditNote = await state.commit(
        'invoice',
        {
          id: uid(),
          number: creditNumber,
          categoryId:
            row.categoryId ||
            state.data.categories.find((category) => category.kind === 'income')?.id ||
            null,
          clientId: row.clientId || null,
          projectId: row.projectId || null,
          issueDate: when,
          dueDate: null,
          currency: row.currency || 'USD',
          taxBp: Number(row.taxBp) || 0,
          discountType: creditDiscount ? 'amount' : '',
          discountValue: creditDiscount,
          creditTotal: quote.amount,
          refundReason: why,
          creditOf: row.id,
          transactionId: refundTransaction?.id || null,
          status: 'sent',
          issuerId: row.issuerId || null,
          channel: 'credit',
          notes: accountCredit
            ? `Credit held on account for ${row.number}`
            : `Credit note for ${row.number}${quote.allReturned ? '' : ' (part refund)'}`,
          rev: 0,
          createdAt: now,
        },
        'create',
      );
      remember({ entity: 'invoice', row: creditNote });

      for (const [position, line] of quote.returning.entries()) {
        const saved = await state.commit(
          'invoiceLine',
          {
            id: uid(),
            invoiceId: creditNote.id,
            description: line.description,
            quantity: line.refundQuantity,
            unitPrice: Number(line.unitPrice) || 0,
            taxable: line.taxable !== false,
            productId: line.productId || null,
            refundedQuantity: 0,
            position,
            rev: 0,
            createdAt: now,
          },
          'create',
        );
        remember({ entity: 'invoiceLine', row: saved });
      }

      for (const line of quote.returning) {
        const source = state.byId(state.data.invoiceLines, line.id);
        if (!source) continue;
        const before = { ...source };
        const saved = await state.commit(
          'invoiceLine',
          { ...source, refundedQuantity: line.nextRefunded },
          'update',
        );
        remember({ entity: 'invoiceLine', row: saved, restore: before });
      }

      const before = { ...row };
      const saved = await state.commit(
        'invoice',
        {
          ...row,
          refundedAt: quote.allReturned ? when : row.refundedAt || null,
          notes: appendNote(
            row.notes,
            `${accountCredit ? 'Credited to account' : quote.allReturned ? 'Refunded' : 'Part refunded'} ${fmtMoney(
              quote.amount,
              row.currency || 'USD',
            )} on ${when} · ${creditNumber}${why ? ` — ${why}` : ''}`,
          ),
        },
        'update',
      );
      remember({ entity: 'invoice', row: saved, restore: before });

      return {
        refunded: quote.amount,
        cash,
        restocked,
        complete: quote.allReturned,
        creditNote,
        accountCredit: Boolean(accountCredit),
        date: when,
        reason: why,
      };
    } catch (err) {
      for (const entry of undo.reverse()) {
        try {
          if (entry.restore) await state.commit(entry.entity, entry.restore, 'update');
          else await state.discard(entry.entity, entry.row);
        } catch {
          /* leave anything that cannot be rolled back for review */
        }
      }
      throw err;
    }
  });
}

/**
 * Use credit held on a customer's account against a sent invoice, oldest
 * credit first. One payment row per credit note, marked so the statement and
 * the refund guard know this was not new money.
 */
export async function applyAccountCredit(invoice) {
  guard('invoice');
  return withLock(invoice, async (row) => {
    if (row.creditOf) throw new Error('A credit note cannot take account credit.');
    if (['draft', 'void'].includes(row.status) || row.refundedAt) {
      throw new Error(`${row.number} is not open for a credit.`);
    }
    if (!row.clientId) throw new Error('A walk-in sale has no account credit.');
    const totals = model.invoiceTotals(row, state.data.invoiceLines, state.data.payments);
    if (totals.due <= 0) throw new Error('Nothing is due on this invoice.');
    const pool = model.availableCredit(row.clientId, state.data);
    if (!pool.total) throw new Error('This contact has no account credit available.');

    const now = new Date().toISOString();
    let left = totals.due;
    let applied = 0;
    const entries = [];
    for (const entry of pool.rows) {
      if (left <= 0) break;
      const amount = Math.min(entry.remaining, left);
      entries.push({
        entity: 'payment',
        type: 'create',
        row: {
          id: uid(),
          invoiceId: row.id,
          date: todayISO(),
          amount,
          method: 'account credit',
          accountId: null,
          creditNoteId: entry.note.id,
          notes: `${TX_TAG.CREDIT} ${entry.note.number} → ${row.number}`,
          rev: 0,
          createdAt: now,
        },
      });
      left -= amount;
      applied += amount;
    }
    if (entries.length) await state.commitMany(entries);
    return applied;
  }, { refundGuard: false });
}

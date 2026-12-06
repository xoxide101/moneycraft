// All derived money math lives here so every view agrees on the numbers.
// Amounts are integer cents everywhere; quantities are hundredths.

import { csvMoney, daysBetween, fmtMoney, monthKey, shiftMonth, sum, todayISO } from './lib.js';
import { TX_TAG, hasTag } from './codes.js';
import { overdraftExemptType } from './accountTypes.js';

/**
 * What changing a category's kind would move. The register is the profit and
 * loss, and a document line mapped to the category stops matching a document
 * of its old kind, so both are counted before the change is saved.
 */
export function categoryKindMove(data, categoryId, nextKind) {
  const category = (data.categories || []).find(
    (row) => row.id === categoryId && !row.deleted,
  );
  if (!category || category.kind === nextKind) return null;
  const count = (rows) =>
    (rows || []).filter((row) => !row.deleted && row.categoryId === categoryId).length;
  const transactions = count(data.transactions);
  const documentLines =
    count(data.invoiceLines) +
    count(data.billLines) +
    count(data.estimateLines) +
    count(data.purchaseOrderLines) +
    count(data.recurringLines);
  const budgets = count(data.budgets);
  return {
    from: category.kind,
    to: nextKind,
    transactions,
    documentLines,
    budgets,
    total: transactions + documentLines + budgets,
  };
}

/* ------------------------------------------------------------ accounts */

export function accountBalance(account, transactions) {
  const movement = sum(
    transactions.filter((tx) => tx.accountId === account.id && !tx.deleted),
    (tx) => tx.amount,
  );
  return (Number(account.openingBalance) || 0) + movement;
}

export function totalBalance(accounts, transactions) {
  return sum(
    accounts.filter((account) => !account.deleted && !account.archived),
    (account) => accountBalance(account, transactions),
  );
}

// Credit cards, loans and investments normally carry a negative balance, so
// an overdraft limit would be meaningless (and block ordinary spending) there.
// The exemption lives with the type catalogue so a new card brand is covered.
export function overdraftApplies(account) {
  return !overdraftExemptType(account?.type);
}

/** Whether spending `delta` cents would take an account past its limit. */
export function accountOverdraft(account, transactions = [], delta = 0) {
  const limit = Math.max(0, Number(account?.overdraftLimit) || 0);
  const after = accountBalance(account, transactions) + (Number(delta) || 0);
  return { limit, after, exceeded: overdraftApplies(account) && after < -limit };
}

/** The refusal message, or an empty string when the spending fits. */
export function accountFundsError(account, transactions = [], delta = 0, currency = 'USD') {
  const { limit, after, exceeded } = accountOverdraft(account, transactions, delta);
  if (!exceeded) return '';
  return `${account?.name || 'That account'} would go ${fmtMoney(
    -limit - after,
    currency,
  )} past its ${fmtMoney(limit, currency)} overdraft limit.`;
}

export function clearedBalance(account, transactions, upTo) {
  const limit = upTo ? String(upTo).slice(0, 10) : '9999-12-31';
  return (
    (Number(account.openingBalance) || 0) +
    sum(
      transactions.filter(
        (tx) =>
          !tx.deleted &&
          tx.accountId === account.id &&
          tx.cleared &&
          String(tx.date).slice(0, 10) <= limit,
      ),
      (tx) => tx.amount,
    )
  );
}

/** Balance including every posted transaction, cleared or not. */
export function bookBalanceTo(account, transactions, upTo) {
  const limit = upTo ? String(upTo).slice(0, 10) : '9999-12-31';
  return (
    (Number(account.openingBalance) || 0) +
    sum(
      transactions.filter(
        (tx) =>
          !tx.deleted && tx.accountId === account.id && String(tx.date).slice(0, 10) <= limit,
      ),
      (tx) => tx.amount,
    )
  );
}

/* -------------------------------------------------------- transactions */

/** Two rows that move money between accounts, not in or out of the business. */
export function isTransfer(tx) {
  return Boolean(tx.transferId);
}

/**
 * The live rows a transfer edit replaces: both sides of the transfer, or the
 * one plain row that is being turned into a transfer. Editing must rewrite
 * these instead of adding another pair, or the money is counted twice.
 */
export function transferEditRows(transactions = [], source) {
  if (!source) return [];
  if (source.transferId) {
    return transactions.filter((row) => !row.deleted && row.transferId === source.transferId);
  }
  return transactions.filter((row) => !row.deleted && row.id === source.id);
}

export function inMonth(transactions, month) {
  return transactions.filter((tx) => !tx.deleted && monthKey(tx.date) === month);
}

export function incomeOf(transactions) {
  return sum(
    transactions.filter((tx) => tx.amount > 0 && !tx.transferId),
    (tx) => tx.amount,
  );
}

export function expenseOf(transactions) {
  return Math.abs(
    sum(transactions.filter((tx) => tx.amount < 0 && !tx.transferId), (tx) => tx.amount),
  );
}

export function spendingByCategory(transactions, categories) {
  const totals = new Map();
  for (const tx of transactions) {
    if (tx.deleted || tx.amount >= 0 || tx.transferId) continue;
    const key = tx.categoryId || '__none';
    totals.set(key, (totals.get(key) || 0) + Math.abs(tx.amount));
  }
  return [...totals.entries()]
    .map(([categoryId, value]) => {
      const category = categories.find((item) => item.id === categoryId);
      return {
        id: categoryId,
        label: category ? category.name : 'Uncategorised',
        color: category?.color || '#7f8fa6',
        value,
      };
    })
    .sort((a, b) => b.value - a.value);
}

/** Last `count` months including the current one, oldest first. */
export function monthlyTotals(transactions, count = 6, anchor = todayISO()) {
  const months = [];
  for (let i = count - 1; i >= 0; i -= 1) months.push(shiftMonth(monthKey(anchor), -i));
  return months.map((month) => {
    const rows = inMonth(transactions, month);
    return {
      month,
      income: incomeOf(rows),
      expense: expenseOf(rows),
    };
  });
}

/* ------------------------------------------------------------ invoices */

/**
 * An invoice discount is either a share of the subtotal (stored in basis
 * points, like tax) or a fixed amount (stored in cents). It never exceeds the
 * subtotal, so a total can never go negative.
 */
export function discountCents(invoice, subtotal) {
  const value = Math.max(0, Math.round(Number(invoice?.discountValue) || 0));
  if (!value || subtotal <= 0) return 0;
  if (invoice?.discountType === 'percent') {
    return Math.min(subtotal, Math.round((subtotal * Math.min(value, 10000)) / 10000));
  }
  if (invoice?.discountType === 'amount') return Math.min(subtotal, value);
  return 0;
}

export function invoiceTotals(invoice, lines, payments = []) {
  const own = lines.filter((line) => line.invoiceId === invoice.id && !line.deleted);
  const lineTotal = (line) =>
    Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100);
  const subtotal = own.reduce((total, line) => total + lineTotal(line), 0);
  // Tax follows each line. A till line records whether its item was taxable, so
  // an exempt item keeps the invoice total honest after the cart is gone.
  const taxableSubtotal = own.reduce(
    (total, line) => total + (line.taxable === false ? 0 : lineTotal(line)),
    0,
  );
  // A discount comes off before tax, and off taxable and exempt value in
  // proportion to what was billed, so an exempt line stays exempt.
  const discount = discountCents(invoice, subtotal);
  const netSubtotal = subtotal - discount;
  const explicitTax = own.some((line) => line.taxBp !== null && line.taxBp !== undefined);
  const rates = new Set(own.map((line) => (line.taxable === false ? 0 : Number(line.taxBp ?? invoice.taxBp) || 0)));
  const inclusive = invoice.pricesIncludeTax === true;

  // The original one-rate formula rounds once on the whole taxable subtotal.
  // Keep it when every line inherits the document rate, so existing invoices
  // and credit notes do not move by a cent. Mixed or inclusive tax is allocated
  // line by line because each line can have a different rate.
  let tax;
  let lineNet = netSubtotal;
  if (!explicitTax && !inclusive && rates.size <= 1) {
    const taxableNet = subtotal > 0 ? Math.round((taxableSubtotal * netSubtotal) / subtotal) : 0;
    tax = Math.round((taxableNet * (Number(invoice.taxBp) || 0)) / 10000);
  } else {
    let allocated = 0;
    let netTotal = 0;
    tax = 0;
    own.forEach((line, index) => {
      const gross = lineTotal(line);
      // Allocate the document discount in proportion to each line, giving the
      // last line the rounding remainder so the allocated shares always add up.
      const share = subtotal > 0
        ? index === own.length - 1
          ? netSubtotal - allocated
          : Math.round((gross * netSubtotal) / subtotal)
        : 0;
      allocated += share;
      const rate = line.taxable === false ? 0 : Number(line.taxBp ?? invoice.taxBp) || 0;
      const net = inclusive && rate
        ? Math.round((share * 10000) / (10000 + rate))
        : share;
      netTotal += net;
      tax += inclusive && rate ? share - net : Math.round((net * rate) / 10000);
    });
    lineNet = netTotal;
  }
  const total = lineNet + tax;
  const paid = sum(
    payments.filter((payment) => payment.invoiceId === invoice.id && !payment.deleted),
    (payment) => payment.amount,
  );

  // A credit note is the document a refund hands the customer: the returned
  // lines, counted as negative money. Its credited total is stored when the
  // refund is posted, because recomputing tax from the returned lines can
  // differ by a cent and the note must match its register row exactly.
  if (invoice.creditOf) {
    // Honour an explicit 0 too: a fully discounted return still owes nothing.
    const stored = invoice.creditTotal;
    const credited = stored === null || stored === undefined
      ? total
      : Math.max(0, Math.round(Number(stored) || 0));
    return {
      subtotal: -subtotal,
      discount: -discount,
      netSubtotal: -lineNet,
      taxableSubtotal,
      taxableNet: lineNet,
      tax: -(credited - lineNet),
      total: -credited,
      paid,
      due: -credited,
      credit: true,
      lines: own,
    };
  }

  return {
    subtotal,
    discount,
    netSubtotal: lineNet,
    taxableSubtotal,
    taxableNet: lineNet,
    tax,
    total,
    paid,
    due: total - paid,
    credit: false,
    lines: own,
  };
}

/** Visual + textual state: draft, sent, partial, paid, overdue, void. */
export function invoiceState(invoice, totals, refund = null) {
  if (invoice.status === 'void') return { key: 'void', label: 'Void', tone: 'muted' };
  if (invoice.creditOf) return { key: 'credit', label: 'Credit note', tone: 'info' };
  // A refunded sale stays in its day's report, but the document is closed.
  if (invoice.refundedAt) return { key: 'refunded', label: 'Refunded', tone: 'warn' };
  if (invoice.status === 'draft') return { key: 'draft', label: 'Draft', tone: 'muted' };
  // Some lines came back but the sale is still open for the rest.
  if (refund?.any) return { key: 'partrefund', label: 'Part refunded', tone: 'warn' };
  if (totals.total > 0 && totals.due <= 0) return { key: 'paid', label: 'Paid', tone: 'ok' };
  const overdue = invoice.dueDate && invoice.dueDate < todayISO() && totals.due > 0;
  if (overdue) return { key: 'overdue', label: 'Overdue', tone: 'danger' };
  if (totals.paid > 0) return { key: 'partial', label: 'Part paid', tone: 'warn' };
  return { key: 'sent', label: 'Sent', tone: 'info' };
}

export function invoiceLinesFor(invoiceId, invoiceLines) {
  return invoiceLines
    .filter((line) => line.invoiceId === invoiceId && !line.deleted)
    .sort((a, b) => (a.position || 0) - (b.position || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
}

/* -------------------------------------------------------------- refunds */

/** Money already paid back for this invoice, from its refund expense rows. */
export function refundedCents(invoice, transactions = []) {
  const tag = `${TX_TAG.REFUND} Invoice ${invoice.number}`;
  return sum(
    transactions.filter((tx) => {
      // INV-1 must not also match INV-10's refund row.
      const text = String(tx.notes || '').trim();
      return !tx.deleted && (text === tag || text.startsWith(`${tag} · `));
    }),
    (tx) => Math.abs(Number(tx.amount) || 0),
  );
}

/**
 * Credit notes written against one invoice, oldest first. This is the order the
 * refund ledger reads in, so the first money back is the first line shown.
 */
export function creditNotesFor(invoiceId, invoices = []) {
  return invoices
    .filter(
      (row) => row.creditOf === invoiceId && !row.deleted && row.status !== 'void',
    )
    .sort(
      (a, b) =>
        String(a.issueDate).localeCompare(String(b.issueDate)) ||
        String(a.createdAt).localeCompare(String(b.createdAt)),
    );
}

/**
 * Credit held on a customer's account and not yet used. A credit note with no
 * register row was never paid out, so it waits here, oldest first.
 */
export function availableCredit(contactId, { invoices = [], payments = [] } = {}) {
  const used = new Map();
  for (const payment of payments) {
    if (payment.deleted || !payment.creditNoteId) continue;
    used.set(
      payment.creditNoteId,
      (used.get(payment.creditNoteId) || 0) + (Number(payment.amount) || 0),
    );
  }
  const rows = invoices
    .filter(
      (note) =>
        note.clientId === contactId &&
        note.creditOf &&
        !note.deleted &&
        note.status !== 'void' &&
        !note.transactionId,
    )
    .map((note) => ({
      note,
      remaining: Math.max(0, (Number(note.creditTotal) || 0) - (used.get(note.id) || 0)),
    }))
    .filter((row) => row.remaining > 0)
    .sort(
      (a, b) =>
        String(a.note.issueDate).localeCompare(String(b.note.issueDate)) ||
        String(a.note.createdAt).localeCompare(String(b.note.createdAt)),
    );
  return { total: rows.reduce((total, row) => total + row.remaining, 0), rows };
}

/** Payments that spend a supplier credit, wherever they were applied. */
export function supplierCreditApplications(creditId, billPayments = []) {
  return billPayments.filter(
    (payment) => !payment.deleted && payment.creditBillId === creditId,
  );
}

/**
 * Supplier credit held with a vendor, whether it came from a return or is
 * still waiting to be spent. A credit paid back in cash has no balance left.
 */
export function supplierCredits({ bills = [], billPayments = [] } = {}) {
  const applied = new Map();
  for (const payment of billPayments) {
    if (payment.deleted || !payment.creditBillId) continue;
    applied.set(
      payment.creditBillId,
      (applied.get(payment.creditBillId) || 0) + Math.abs(Number(payment.amount) || 0),
    );
  }

  return bills
    .filter((bill) => bill.creditOf && !bill.deleted && bill.status !== 'void')
    .map((credit) => {
      const total = Math.max(0, Number(credit.creditTotal) || 0);
      const used = Math.min(total, Math.max(0, applied.get(credit.id) || 0));
      const paidOut = Boolean(credit.transactionId);
      const remaining = paidOut ? 0 : Math.max(0, total - used);
      const state = paidOut
        ? { key: 'refunded', label: 'Refunded in cash', tone: 'muted' }
        : remaining <= 0
          ? { key: 'used', label: 'Used', tone: 'ok' }
          : used > 0
            ? { key: 'partial', label: 'Part used', tone: 'warn' }
            : { key: 'open', label: 'Available', tone: 'info' };
      return {
        credit,
        original: bills.find((bill) => bill.id === credit.creditOf && !bill.deleted) || null,
        total,
        applied: used,
        remaining,
        paidOut,
        view: state,
      };
    })
    .sort(
      (a, b) =>
        String(b.credit.issueDate).localeCompare(String(a.credit.issueDate)) ||
        String(a.credit.number).localeCompare(String(b.credit.number)),
    );
}

/** Credit still available to spend with one vendor. */
export function availableSupplierCredit(contactId, data = {}) {
  const rows = supplierCredits(data).filter(
    (row) =>
      row.credit.clientId === contactId &&
      !row.paidOut &&
      row.remaining > 0,
  );
  return {
    total: rows.reduce((total, row) => total + row.remaining, 0),
    rows,
  };
}

/**
 * The one credit-exposure calculation. The browser calls it with its cached
 * rows and the server calls it with the same rows read from MariaDB, so a sale
 * can never pass one and fail the other.
 */
export function creditExposure(contact, data = {}) {
  if (!contact) return { limit: 0, exposure: 0, exceeded: false, remaining: 0 };
  const ledger = contactLedger(contact.id, data);
  // Credit already held with them is money that can settle the next document,
  // so it lowers the exposure that counts against the limit.
  const receivable = Math.max(0, ledger.receivable - availableCredit(contact.id, data).total);
  const payable = Math.max(
    0,
    ledger.payable - availableSupplierCredit(contact.id, data).total,
  );
  // A contact that is both customer and vendor has one approved limit, so both
  // sides count against it; a single-kind contact only ever counts its own side.
  const exposure =
    contact.kind === 'vendor' ? payable : contact.kind === 'both' ? receivable + payable : receivable;
  const limit = Math.max(0, Number(contact.creditLimit) || 0);
  return {
    limit,
    exposure,
    exceeded: limit > 0 && exposure > limit,
    remaining: limit - exposure,
  };
}

/** Is this contact over the credit you approved for them? */
export function contactLimit(contact, data = {}) {
  return creditExposure(contact, data);
}

/**
 * Would a document of `total` cents fit inside the contact's approved credit?
 * `replaces` is what the document being edited already adds to the exposure:
 * 0 for a new document, and 0 for a draft, which is not counted until it opens.
 * The document is judged at its new size instead of on top of itself, so the
 * browser pre-checks and the server reach the same answer through
 * creditExposure.
 */
export function creditCheck(contact, data = {}, { total = 0, replaces = 0 } = {}) {
  const position = creditExposure(contact, data);
  const after = Math.max(
    0,
    position.exposure - Math.max(0, Number(replaces) || 0) + Math.max(0, Number(total) || 0),
  );
  return { ...position, after, fits: position.limit <= 0 || after <= position.limit };
}

/**
 * Each line with how much of it has already come back, in the same hundredths
 * as quantity, so one item can be refunded without closing the whole sale.
 */
export function refundState(invoice, invoiceLines = []) {
  const lines = invoiceLinesFor(invoice.id, invoiceLines).map((line) => {
    const quantity = Math.max(0, Number(line.quantity) || 0);
    const refundedQuantity = Math.min(quantity, Math.max(0, Number(line.refundedQuantity) || 0));
    return { ...line, quantity, refundedQuantity, remainingQuantity: quantity - refundedQuantity };
  });
  const quantity = sum(lines, (line) => line.quantity);
  const refunded = sum(lines, (line) => line.refundedQuantity);
  return {
    lines,
    quantity,
    refunded,
    remaining: quantity - refunded,
    any: refunded > 0,
    complete: lines.length > 0 && lines.every((line) => line.remainingQuantity <= 0),
  };
}

/**
 * What returning `requested` more units (lineId -> hundredths) is worth. Tax is
 * allocated in proportion to the invoice's taxable value, and when the last unit
 * comes back the refund is closed out at the exact invoice total, so a run of
 * partial refunds adds up to the sale without a drifting cent.
 */
export function refundQuote(invoice, invoiceLines = [], requested = {}) {
  const current = refundState(invoice, invoiceLines);
  const lines = current.lines.map((line) => {
    const asked = requested && requested[line.id] !== undefined ? Number(requested[line.id]) : 0;
    const refundQuantity = Math.min(
      line.remainingQuantity,
      Math.max(0, Math.round(Number.isFinite(asked) ? asked : 0)),
    );
    return { ...line, refundQuantity, nextRefunded: line.refundedQuantity + refundQuantity };
  });

  const totals = invoiceTotals(invoice, invoiceLines, []);
  // Returned value is net of its share of the invoice discount, so a run of
  // part refunds on a discounted sale still adds up to what was charged.
  const netOf = (value) =>
    value - (totals.subtotal > 0 ? Math.round((totals.discount * value) / totals.subtotal) : 0);
  const grossAt = (rows) => {
    let subtotal = 0;
    let taxable = 0;
    for (const line of rows) {
      const value = Math.round((line.nextRefunded * (Number(line.unitPrice) || 0)) / 100);
      subtotal += value;
      if (line.taxable !== false) taxable += value;
    }
    const tax = totals.taxableSubtotal > 0
      ? Math.round((totals.tax * taxable) / totals.taxableSubtotal)
      : 0;
    const net = netOf(subtotal);
    return { subtotal: net, tax, total: net + tax };
  };

  const before = grossAt(lines.map((line) => ({ ...line, nextRefunded: line.refundedQuantity })));
  const after = grossAt(lines);
  const allReturned = current.lines.length > 0 && lines.every((line) => line.nextRefunded >= line.quantity);
  // The amount comes from the returned quantities, not from the refund rows:
  // a deleted expense row must never make the next refund pay out twice. When
  // the last unit comes back the refund closes at the exact invoice total, so a
  // run of part refunds adds up to the sale without a drifting cent.
  const gross = allReturned ? totals.total : after.total;
  const alreadyRefunded = current.complete ? totals.total : before.total;
  const amount = Math.max(0, gross - alreadyRefunded);

  return {
    lines,
    returning: lines.filter((line) => line.refundQuantity > 0),
    subtotal: after.subtotal,
    tax: after.tax,
    amount,
    alreadyRefunded,
    allReturned,
  };
}

/* ----------------------------------------------------------- estimates */

export function estimateTotals(estimate, estimateLines = []) {
  const own = estimateLines
    .filter((line) => line.estimateId === estimate.id && !line.deleted)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  const subtotal = own.reduce(
    (total, line) => total + Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100),
    0,
  );
  const explicit = own.some(
    (line) =>
      (line.taxBp !== null && line.taxBp !== undefined) || line.taxable === false,
  );
  let tax = 0;
  let total = subtotal;
  if (explicit) {
    total = 0;
    for (const line of own) {
      const gross = Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100);
      const rate = line.taxable === false ? 0 : Number(line.taxBp ?? estimate.taxBp) || 0;
      const lineTax = Math.round((gross * rate) / 10000);
      tax += lineTax;
      total += gross + lineTax;
    }
  } else {
    tax = Math.round((subtotal * (Number(estimate.taxBp) || 0)) / 10000);
    total = subtotal + tax;
  }
  return { subtotal, tax, total, lines: own };
}

/** Whether a quote is still open: it has not been decided or invoiced. */
export function estimateState(estimate, totals = { total: 0 }) {
  if (estimate.status === 'converted') return { key: 'converted', label: 'Invoiced', tone: 'ok' };
  if (estimate.status === 'accepted') return { key: 'accepted', label: 'Accepted', tone: 'ok' };
  if (estimate.status === 'declined') return { key: 'declined', label: 'Declined', tone: 'muted' };
  if (estimate.status === 'void') return { key: 'void', label: 'Void', tone: 'muted' };
  const expired = estimate.expiryDate && estimate.expiryDate < todayISO();
  if (expired) return { key: 'expired', label: 'Expired', tone: 'danger' };
  if (estimate.status === 'sent') return { key: 'sent', label: 'Sent', tone: 'info' };
  return { key: 'draft', label: 'Draft', tone: 'muted' };
}

export function openEstimateTotals(estimates, estimateLines) {
  const open = estimates.filter(
    (estimate) => !estimate.deleted && ['draft', 'sent', 'accepted'].includes(estimate.status),
  );
  return {
    count: open.length,
    value: sum(open, (estimate) => estimateTotals(estimate, estimateLines).total),
  };
}

/* ---------------------------------------------------------------- bills */

export function billTotals(bill, billLines = [], billPayments = []) {
  const own = billLines
    .filter((line) => line.billId === bill.id && !line.deleted)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  const subtotal = own.reduce(
    (total, line) => total + Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100),
    0,
  );
  // A supplier credit stores the exact money it is worth, including the tax
  // share of the returned lines. Like an invoice credit note, the stored total
  // wins so the document and the credit ledger agree to the cent; the tax line
  // is whatever makes the arithmetic close.
  const creditTotal = bill.creditOf ? Math.max(0, Number(bill.creditTotal) || 0) : 0;
  const explicit = own.some(
    (line) =>
      (line.taxBp !== null && line.taxBp !== undefined) || line.taxable === false,
  );
  let tax = 0;
  let grossTotal = subtotal;
  if (bill.creditOf) {
    tax = -(creditTotal - Math.abs(subtotal));
  } else if (explicit) {
    grossTotal = 0;
    for (const line of own) {
      const gross = Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100);
      const rate = line.taxable === false ? 0 : Number(line.taxBp ?? bill.taxBp) || 0;
      const lineTax = Math.round((gross * rate) / 10000);
      tax += lineTax;
      grossTotal += gross + lineTax;
    }
  } else {
    tax = Math.round((subtotal * (Number(bill.taxBp) || 0)) / 10000);
    grossTotal = subtotal + tax;
  }
  const total = bill.creditOf ? -creditTotal : grossTotal;
  let paid = sum(
    billPayments.filter((payment) => payment.billId === bill.id && !payment.deleted),
    (payment) => Number(payment.amount) || 0,
  );
  // A bill marked paid before instalments existed has no payment rows; treat
  // it as settled rather than showing the whole amount as still owed.
  if (bill.status === 'paid' && paid === 0 && total > 0) paid = total;
  // Supplier credit is not paid *to* the vendor, so it never counts as cash.
  // It is tracked on the credit bill itself: how much of the return has been
  // spent against other bills, and how much is left.
  const creditApplied = bill.creditOf
    ? sum(
        billPayments.filter((payment) => payment.creditBillId === bill.id && !payment.deleted),
        (payment) => Number(payment.amount) || 0,
      )
    : 0;
  return {
    subtotal,
    tax,
    total,
    paid,
    due: total - paid,
    creditApplied,
    creditRemaining: bill.creditOf ? Math.max(0, creditTotal - creditApplied) : 0,
    lines: own,
  };
}

export function billState(bill, totals = { total: 0, paid: 0, due: 0 }) {
  if (bill.status === 'void') return { key: 'void', label: 'Void', tone: 'muted' };
  if (bill.creditOf) return { key: 'credit', label: 'Supplier credit', tone: 'info' };
  if (bill.status === 'draft') return { key: 'draft', label: 'Draft', tone: 'muted' };
  // Derived from the balance, not the stored flag: a paid bill edited upward
  // has money owing again and must be payable.
  if (totals.total > 0 && totals.due <= 0) {
    return { key: 'paid', label: 'Paid', tone: 'ok' };
  }
  const overdue = bill.dueDate && bill.dueDate < todayISO();
  if (overdue) return { key: 'overdue', label: 'Overdue', tone: 'danger' };
  if (totals.paid > 0) return { key: 'partial', label: 'Part paid', tone: 'warn' };
  return { key: 'open', label: 'Open', tone: 'info' };
}

/**
 * What returning quantities (lineId -> hundredths) is worth. Tax follows the
 * returned share of the bill, and when every line comes back the credit closes
 * at exactly the bill total less what has already been returned, so repeated
 * partial returns never drift by a cent.
 */
export function supplierReturnQuote(
  bill,
  billLines = [],
  billPayments = [],
  requested = {},
  alreadyReturned = 0,
) {
  const totals = billTotals(bill, billLines, billPayments);
  const lines = totals.lines.map((line) => {
    const quantity = Math.max(0, Number(line.quantity) || 0);
    const returned = Math.min(quantity, Math.max(0, Number(line.refundedQuantity) || 0));
    const refundQuantity = Math.min(
      quantity - returned,
      Math.max(0, Math.round(Number(requested[line.id]) || 0)),
    );
    return { ...line, quantity, returned, refundQuantity, nextReturned: returned + refundQuantity };
  });

  const returnedSubtotal = lines.reduce(
    (total, line) =>
      total + Math.round((line.refundQuantity * (Number(line.unitPrice) || 0)) / 100),
    0,
  );
  const tax = totals.subtotal > 0
    ? Math.round((totals.tax * returnedSubtotal) / totals.subtotal)
    : 0;
  const remaining = Math.max(0, totals.total - alreadyReturned);
  const allReturned =
    lines.length > 0 && lines.every((line) => line.nextReturned >= line.quantity);

  return {
    lines,
    returning: lines.filter((line) => line.refundQuantity > 0),
    amount: allReturned
      ? remaining
      : Math.min(remaining, Math.max(0, returnedSubtotal + tax)),
  };
}

/* --------------------------------------------------------------- aging */

/** Standard five-bucket aging, oldest last. tone drives the colour ramp. */
export const AGING_BUCKETS = [
  { key: 'future', label: 'Not due', tone: 5 },
  { key: 'current', label: 'Current', tone: 0 },
  { key: 'd1', label: '1–30', tone: 1 },
  { key: 'd31', label: '31–60', tone: 2 },
  { key: 'd61', label: '61–90', tone: 3 },
  { key: 'd90', label: '90+', tone: 4 },
];

/** Days past due -> bucket key. A missing due date counts as current. */
export function agingBucket(dueDate, asOf = todayISO()) {
  if (!dueDate) return 'current';
  const days = daysBetween(dueDate, asOf);
  // Negative days means the due date is still ahead: not due yet.
  if (days < 0) return 'future';
  if (days === 0) return 'current';
  if (days <= 30) return 'd1';
  if (days <= 60) return 'd31';
  if (days <= 90) return 'd61';
  return 'd90';
}

function emptyBuckets() {
  return Object.fromEntries(AGING_BUCKETS.map((bucket) => [bucket.key, 0]));
}

/**
 * Receivables (unpaid invoices) and payables (open vendor bills) by contact
 * and age. Draft and void documents are not real money yet, so they are out.
 */
export function agingReport(
  { invoices = [], invoiceLines = [], payments = [], bills = [], billLines = [], billPayments = [] } = {},
  asOf = todayISO(),
) {
  const group = (entries) => {
    const byContact = new Map();
    for (const entry of entries) {
      // Supplier credits are negative payables and belong in the same buckets,
      // so the report nets to what is really owed.
      if (!entry.contactId || entry.amount === 0) continue;
      const row = byContact.get(entry.contactId) || {
        contactId: entry.contactId,
        buckets: emptyBuckets(),
        total: 0,
      };
      row.buckets[agingBucket(entry.dueDate, asOf)] += entry.amount;
      row.total += entry.amount;
      byContact.set(entry.contactId, row);
    }
    return [...byContact.values()].sort((a, b) => b.total - a.total);
  };

  const summarise = (rows) => {
    const totals = emptyBuckets();
    for (const row of rows) {
      for (const bucket of AGING_BUCKETS) totals[bucket.key] += row.buckets[bucket.key];
    }
    return {
      rows,
      totals,
      total: AGING_BUCKETS.reduce((total, bucket) => total + totals[bucket.key], 0),
    };
  };

  const receivable = invoices
    .filter((invoice) => !invoice.deleted && !['draft', 'void'].includes(invoice.status))
    .map((invoice) => ({
      contactId: invoice.clientId,
      dueDate: invoice.dueDate || invoice.issueDate,
      amount: Math.max(invoiceTotals(invoice, invoiceLines, payments).due, 0),
    }));

  const payable = bills
    .filter((bill) => !bill.deleted && !['draft', 'void'].includes(bill.status))
    .flatMap((bill) => {
      const totals = billTotals(bill, billLines, billPayments);
      if (bill.creditOf) {
        return bill.transactionId || totals.creditRemaining <= 0
          ? []
          : [{
              contactId: bill.clientId,
              dueDate: bill.issueDate,
              amount: -totals.creditRemaining,
            }];
      }
      return [{
        contactId: bill.clientId,
        dueDate: bill.dueDate || bill.issueDate,
        amount: Math.max(totals.due, 0),
      }];
    });

  return { asOf, receivable: summarise(group(receivable)), payable: summarise(group(payable)) };
}

/** 1..3 shade strength for a cell, relative to the largest cell in its row. */
export function agingTint(value, max) {
  if (!value || !max) return 1;
  const share = value / max;
  if (share > 0.66) return 3;
  if (share > 0.33) return 2;
  return 1;
}

/* ------------------------------------------------------------ contacts */

/**
 * Every balance a contact carries, whatever role it plays. A customer has a
 * receivable (unpaid invoices), a vendor has a payable (expenses tagged with
 * them), and one record can have both.
 */
export function contactLedger(
  contactId,
  {
    invoices = [],
    invoiceLines = [],
    payments = [],
    estimates = [],
    estimateLines = [],
    bills = [],
    billLines = [],
    billPayments = [],
    transactions = [],
  } = {},
) {
  const ownInvoices = invoices.filter(
    (invoice) => invoice.clientId === contactId && !invoice.deleted && !['draft', 'void'].includes(invoice.status),
  );
  const invoiceIds = new Set(ownInvoices.map((invoice) => invoice.id));

  let invoiced = 0;
  let receivable = 0;
  for (const invoice of ownInvoices) {
    const totals = invoiceTotals(invoice, invoiceLines, payments);
    invoiced += totals.total;
    receivable += Math.max(totals.due, 0);
  }

  const collected = sum(
    payments.filter((payment) => !payment.deleted && invoiceIds.has(payment.invoiceId)),
    (payment) => Number(payment.amount) || 0,
  );

  const openEstimates = estimates.filter(
    (estimate) =>
      estimate.clientId === contactId &&
      !estimate.deleted &&
      ['draft', 'sent', 'accepted'].includes(estimate.status),
  );
  const quoted = sum(openEstimates, (estimate) => estimateTotals(estimate, estimateLines).total);

  const rows = transactions.filter((tx) => tx.contactId === contactId && !tx.deleted && !tx.transferId);

  // What you still owe: open bills, plus expenses bought without a bill.
  // A paid bill's `[bill]` row is already settled and must not count twice, and
  // a [refund] row is money back to the customer, not a payable.
  const billRows = bills
    .filter(
      (bill) => bill.clientId === contactId && !bill.deleted && !['draft', 'void'].includes(bill.status),
    )
    .map((bill) => ({ bill, totals: billTotals(bill, billLines, billPayments) }));
  const billed = sum(billRows, (row) => row.totals.total);
  const openBills = billRows.filter((row) => row.totals.due > 0);
  const payable =
    sum(openBills, (row) => row.totals.due) +
    Math.abs(
      sum(
        rows.filter(
          (tx) =>
            tx.amount < 0 &&
            !hasTag(tx.notes, TX_TAG.BILL) &&
            !hasTag(tx.notes, TX_TAG.REFUND),
        ),
        (tx) => tx.amount,
      ),
    );
  const received = sum(rows.filter((tx) => tx.amount > 0), (tx) => tx.amount);

  return {
    invoiced,
    receivable,
    collected,
    quoted,
    openEstimates: openEstimates.length,
    billed,
    openBills: openBills.length,
    payable,
    received,
    transactions: rows.length,
  };
}

/* ------------------------------------------------------------ projects */

export function projectSummary(project, { transactions, invoices, invoiceLines, payments }) {
  const projectInvoices = invoices.filter((invoice) => invoice.projectId === project.id && !invoice.deleted);
  const invoiced = projectInvoices.reduce(
    (total, invoice) => total + invoiceTotals(invoice, invoiceLines, payments).total,
    0,
  );

  const invoiceIds = new Set(projectInvoices.map((invoice) => invoice.id));
  const received = sum(
    payments.filter(
      (payment) => !payment.deleted && (payment.projectId === project.id || invoiceIds.has(payment.invoiceId)),
    ),
    (payment) => payment.amount,
  );

  const rows = transactions.filter((tx) => tx.projectId === project.id && !tx.deleted && !tx.transferId);
  const costs = Math.abs(sum(rows.filter((tx) => tx.amount < 0), (tx) => tx.amount));
  // Recording a payment writes a mirror transaction so the register and the
  // account balance stay honest. Those rows are tagged [payment] and skipped
  // here, or the same money would be counted twice.
  const otherIncome = sum(
    rows.filter((tx) => tx.amount > 0 && !hasTag(tx.notes, TX_TAG.PAYMENT)),
    (tx) => tx.amount,
  );

  return {
    invoices: projectInvoices,
    invoiced,
    received,
    income: received + otherIncome,
    costs,
    net: received + otherIncome - costs,
    outstanding: invoiced - received,
    budget: Number(project.budget) || 0,
  };
}

/* -------------------------------------------------------------- budgets */

/** Spend per category per month, from a single pass over the transactions. */
export function spendingIndex(transactions) {
  const totals = new Map();
  for (const tx of transactions) {
    if (tx.deleted || tx.amount >= 0 || !tx.categoryId) continue;
    const key = `${tx.categoryId}|${String(tx.date).slice(0, 7)}`;
    totals.set(key, (totals.get(key) || 0) + Math.abs(tx.amount));
  }
  return totals;
}

export function spentIn(index, categoryId, month) {
  return index.get(`${categoryId}|${month}`) || 0;
}

/** What earlier rollover budgets left over for a category. */
export function budgetCarryIn(budgets, index, categoryId, month) {
  let carry = 0;
  for (const budget of budgets) {
    if (budget.deleted || !budget.rollover) continue;
    if (budget.categoryId !== categoryId) continue;
    if (String(budget.month) >= String(month)) continue;
    // Overspending is a warning for that month, not a debt carried forward.
    carry += Math.max(
      0,
      (Number(budget.amount) || 0) - spentIn(index, categoryId, budget.month),
    );
  }
  return carry;
}

export function budgetProgress(budgets, transactions, categories, month) {
  const index = spendingIndex(transactions);
  return budgets
    .filter((budget) => budget.month === month && !budget.deleted)
    .map((budget) => {
      const category = categories.find((item) => item.id === budget.categoryId);
      const spent = spentIn(index, budget.categoryId, month);
      const amount = Number(budget.amount) || 0;
      const carry = budget.rollover ? budgetCarryIn(budgets, index, budget.categoryId, month) : 0;
      const available = amount + carry;
      return {
        budget,
        category,
        amount,
        carry,
        available,
        spent,
        remaining: available - spent,
        ratio: available > 0 ? spent / available : 0,
      };
    })
    .sort((a, b) => b.ratio - a.ratio);
}

/* -------------------------------------------------------------- reports */

function isoOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/** First and last day of a named reporting period. */
export function reportRange(period, anchor = todayISO()) {
  const [year, month] = String(anchor).slice(0, 7).split('-').map(Number);

  if (period === 'last') {
    return {
      from: isoOf(new Date(year, month - 2, 1)),
      to: isoOf(new Date(year, month - 1, 0)),
    };
  }

  if (period === 'quarter') {
    const first = Math.floor((month - 1) / 3) * 3 + 1;
    return {
      from: `${year}-${String(first).padStart(2, '0')}-01`,
      to: isoOf(new Date(year, first + 2, 0)),
    };
  }

  if (period === 'year') {
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }

  return {
    from: `${year}-${String(month).padStart(2, '0')}-01`,
    to: isoOf(new Date(year, month, 0)),
  };
}

/** Income and expenses by category between two dates, inclusive. */
export function profitAndLoss(transactions, categories, { from, to } = {}) {
  const limit = (date) => String(date || '').slice(0, 10);
  const start = limit(from) || '0000-01-01';
  const end = limit(to) || '9999-12-31';

  const rows = transactions.filter((tx) => {
    if (tx.deleted || tx.transferId) return false;
    const date = limit(tx.date);
    return date >= start && date <= end;
  });

  const group = (list) => {
    const totals = new Map();
    for (const tx of list) {
      const key = tx.categoryId || '__none';
      totals.set(key, (totals.get(key) || 0) + Math.abs(tx.amount));
    }
    return [...totals.entries()]
      .map(([categoryId, amount]) => {
        const category = categories.find((item) => item.id === categoryId);
        return {
          categoryId,
          code: category?.code || '',
          label: category ? category.name : 'Uncategorised',
          amount,
        };
      })
      .sort((a, b) => b.amount - a.amount);
  };

  const income = group(rows.filter((tx) => tx.amount > 0));
  const expenses = group(rows.filter((tx) => tx.amount < 0));
  const totalIncome = sum(income, (row) => row.amount);
  const totalExpenses = sum(expenses, (row) => row.amount);

  return {
    from: start,
    to: end,
    count: rows.length,
    income,
    expenses,
    totalIncome,
    totalExpenses,
    net: totalIncome - totalExpenses,
  };
}

/**
 * One account's statement: the balance it opened the period with, every row in
 * date order with the balance after it, and what moved in and out. Everything
 * posted before the period rolls into the opening balance, so the statement
 * closes at model.accountBalance(account) for the last day of the period.
 */
export function accountStatement(account, transactions = [], categories = [], { from, to } = {}) {
  const limit = (date) => String(date || '').slice(0, 10);
  const start = limit(from) || '0000-01-01';
  const end = limit(to) || '9999-12-31';
  const currency = account?.currency || 'USD';
  if (!account) {
    return {
      account: null,
      from: start,
      to: end,
      currency,
      opening: 0,
      closing: 0,
      rows: [],
      count: 0,
      totalIn: 0,
      totalOut: 0,
      net: 0,
      uncleared: 0,
    };
  }

  const own = transactions.filter((tx) => tx && !tx.deleted && tx.accountId === account.id);
  const opening =
    (Number(account.openingBalance) || 0) +
    sum(own.filter((tx) => limit(tx.date) < start), (tx) => Number(tx.amount) || 0);

  const rows = own
    .filter((tx) => limit(tx.date) >= start && limit(tx.date) <= end)
    .sort(
      (a, b) =>
        limit(a.date).localeCompare(limit(b.date)) ||
        String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
        String(a.id).localeCompare(String(b.id)),
    );

  let running = opening;
  const lines = rows.map((tx) => {
    running += Number(tx.amount) || 0;
    const category = categories.find((item) => item.id === tx.categoryId);
    return {
      ...tx,
      running,
      category: tx.transferId ? 'Transfer' : category?.name || 'Uncategorised',
    };
  });

  return {
    account,
    from: start,
    to: end,
    currency,
    opening,
    closing: running,
    rows: lines,
    count: lines.length,
    totalIn: sum(lines.filter((tx) => tx.amount > 0), (tx) => tx.amount),
    totalOut: Math.abs(sum(lines.filter((tx) => tx.amount < 0), (tx) => tx.amount)),
    net: sum(lines, (tx) => tx.amount),
    uncleared: lines.filter((tx) => !tx.cleared).length,
  };
}

/**
 * A statement's CSV as rows, cheque column included. It lives here rather than
 * in the Reports view so the headless check can read it without a page.
 */
export function statementCsvRows(statement) {
  const rows = [
    ['date', 'payee', 'cheque_number', 'category', 'notes', 'cleared', 'amount', 'balance'],
  ];
  rows.push(['opening', '', '', '', '', '', '', csvMoney(statement.opening)]);
  for (const tx of statement.rows) {
    rows.push([
      tx.date,
      tx.payee || '',
      tx.checkNumber || '',
      tx.category,
      tx.notes || '',
      tx.cleared ? 'yes' : 'no',
      csvMoney(tx.amount),
      csvMoney(tx.running),
    ]);
  }
  rows.push(['closing', '', '', '', '', '', '', csvMoney(statement.closing)]);
  return rows;
}

/**
 * Category amounts by month. Transfers are left out because they are not
 * income or expense, and a category with no row in the period is not listed.
 * The months themselves cover the whole period, so an empty month still gets
 * a column and two reports over the same dates line up.
 */
export function categoryReport(transactions = [], categories = [], { from, to } = {}) {
  const limit = (date) => String(date || '').slice(0, 10);
  const start = limit(from) || '0000-01-01';
  const end = limit(to) || '9999-12-31';

  const rows = transactions.filter((tx) => {
    if (!tx || tx.deleted || tx.transferId) return false;
    const date = limit(tx.date);
    return date >= start && date <= end;
  });

  const months =
    monthsBetweenDates(start, end) ||
    [...new Set(rows.map((tx) => String(tx.date || '').slice(0, 7)))].sort();

  const build = (list) => {
    const table = new Map();
    for (const tx of list) {
      const key = tx.categoryId || '__none';
      const category = categories.find((item) => item.id === key);
      const entry = table.get(key) || {
        categoryId: tx.categoryId || '',
        code: category?.code || '',
        label: category?.name || 'Uncategorised',
        byMonth: {},
        amount: 0,
      };
      const month = limit(tx.date).slice(0, 7);
      entry.byMonth[month] = (entry.byMonth[month] || 0) + Math.abs(Number(tx.amount) || 0);
      entry.amount += Math.abs(Number(tx.amount) || 0);
      table.set(key, entry);
    }
    return [...table.values()].sort((a, b) => b.amount - a.amount);
  };

  const income = build(rows.filter((tx) => tx.amount > 0));
  const expenses = build(rows.filter((tx) => tx.amount < 0));
  return {
    from: start,
    to: end,
    months,
    income,
    expenses,
    totalIncome: sum(income, (row) => row.amount),
    totalExpenses: sum(expenses, (row) => row.amount),
    count: rows.length,
  };
}

/**
 * Register rows that carry a cheque number, in date order and then by number,
 * so a cheque book can be ticked off against the bank statement.
 */
export function chequeRegister(transactions = [], accounts = [], { from, to, accountId = '' } = {}) {
  const limit = (date) => String(date || '').slice(0, 10);
  const start = limit(from) || '0000-01-01';
  const end = limit(to) || '9999-12-31';

  const rows = transactions
    .filter((tx) => {
      if (!tx || tx.deleted || !String(tx.checkNumber || '').trim()) return false;
      if (accountId && tx.accountId !== accountId) return false;
      const date = limit(tx.date);
      return date >= start && date <= end;
    })
    .sort(
      (a, b) =>
        limit(a.date).localeCompare(limit(b.date)) ||
        String(a.checkNumber).localeCompare(String(b.checkNumber), undefined, { numeric: true }),
    );

  return {
    from: start,
    to: end,
    rows: rows.map((tx) => ({
      ...tx,
      account: accounts.find((entry) => entry.id === tx.accountId)?.name || '—',
    })),
    count: rows.length,
    total: sum(rows, (tx) => Number(tx.amount) || 0),
    out: Math.abs(sum(rows.filter((tx) => tx.amount < 0), (tx) => tx.amount)),
  };
}

/**
 * Every month between two dates, so a report can show a zero column for a
 * month with no rows. Returns null when a range is open at either end or
 * wider than ten years, so a mistyped date cannot build thousands of columns.
 */
export function monthsBetweenDates(start, end) {
  const first = /^\d{4}-\d{2}/.test(String(start || '')) ? String(start).slice(0, 7) : '';
  const last = /^\d{4}-\d{2}/.test(String(end || '')) ? String(end).slice(0, 7) : '';
  if (!first || !last || first > last) return null;
  const count =
    (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
    (Number(last.slice(5, 7)) - Number(first.slice(5, 7))) +
    1;
  if (!Number.isFinite(count) || count < 1 || count > 120) return null;
  const months = [];
  let year = Number(first.slice(0, 4));
  let month = Number(first.slice(5, 7));
  for (let index = 0; index < count; index += 1) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** Tax charged on invoices issued in a period, grouped by rate. */
export function invoiceTaxSummary(invoices, invoiceLines, { from, to } = {}) {
  const limit = (date) => String(date || '').slice(0, 10);
  const start = limit(from) || '0000-01-01';
  const end = limit(to) || '9999-12-31';

  const rows = invoices.filter((invoice) => {
    if (invoice.deleted || ['draft', 'void'].includes(invoice.status)) return false;
    const date = limit(invoice.issueDate);
    return date >= start && date <= end;
  });

  const groups = new Map();
  for (const invoice of rows) {
    const totals = invoiceTotals(invoice, invoiceLines, []);
    const taxBp = Number(invoice.taxBp) || 0;
    const entry = groups.get(taxBp) || { taxBp, count: 0, subtotal: 0, tax: 0, total: 0 };
    entry.count += 1;
    entry.subtotal += totals.subtotal;
    entry.tax += totals.tax;
    entry.total += totals.total;
    groups.set(taxBp, entry);
  }

  const rates = [...groups.values()].sort((a, b) => a.taxBp - b.taxBp);
  return {
    from: start,
    to: end,
    count: rows.length,
    rates,
    subtotal: sum(rates, (row) => row.subtotal),
    tax: sum(rates, (row) => row.tax),
    total: sum(rates, (row) => row.total),
  };
}

/**
 * Everything a client owes over a period: an opening balance, each charge and
 * payment in date order, and the balance after each row.
 */
/** Shared assembly for a customer or vendor statement. */
function buildStatement(charges, credits, { from, to } = {}) {
  const limit = (date) => String(date || '').slice(0, 10);
  const start = limit(from) || '0000-01-01';
  const end = limit(to) || '9999-12-31';

  let opening = 0;
  for (const row of charges) if (row.date < start) opening += row.charge;
  for (const row of credits) if (row.date < start) opening -= row.payment;

  // One total order, so same-day rows always read the same way: document,
  // credit note, refund, then payment.
  const order = { invoice: 0, bill: 0, credit: 1, refund: 2, payment: 3 };
  const rows = [...charges, ...credits]
    .filter((row) => row.date >= start && row.date <= end)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (order[a.kind] ?? 9) - (order[b.kind] ?? 9) ||
        String(a.id).localeCompare(String(b.id)),
    );

  let running = opening;
  const lines = rows.map((row) => {
    running += row.charge - row.payment;
    return { ...row, balance: running };
  });

  return {
    from: start,
    to: end,
    opening,
    rows: lines,
    charges: sum(lines, (row) => row.charge),
    paid: sum(lines, (row) => row.payment),
    refunded: sum(lines, (row) => (row.kind === 'refund' ? row.charge : 0)),
    closing: running,
  };
}

/**
 * Everything a client owes over a period: an opening balance, each charge and
 * payment in date order, and the balance after each row.
 */
export function clientStatement(
  clientId,
  { invoices, invoiceLines, payments, projects, transactions = [] },
  { from, to } = {},
) {
  const limit = (date) => String(date || '').slice(0, 10);

  const clientProjects = new Set(
    projects.filter((project) => project.clientId === clientId && !project.deleted).map((project) => project.id),
  );
  const own = invoices.filter(
    (invoice) =>
      invoice.clientId === clientId &&
      !invoice.deleted &&
      !['draft', 'void'].includes(invoice.status),
  );
  const byId = new Map(own.map((invoice) => [invoice.id, invoice]));

  const charges = [
    ...own.map((invoice) => ({
      id: invoice.id,
      date: limit(invoice.issueDate),
      kind: invoice.creditOf ? 'credit' : 'invoice',
      reference: invoice.number || (invoice.creditOf ? 'Credit note' : 'Invoice'),
      charge: invoiceTotals(invoice, invoiceLines, []).total,
      payment: 0,
    })),
    // The credit note reduces what was billed; paying the money out puts the
    // balance back. Without this row the closing balance is short by the refund.
    ...own
      .filter((invoice) => invoice.creditOf)
      .flatMap((note) => {
        const tx = note.transactionId
          ? transactions.find((row) => row.id === note.transactionId && !row.deleted)
          : null;
        return tx
          ? [{
              id: `${note.id}:refund`,
              date: limit(tx.date),
              kind: 'refund',
              reference: note.number || 'Refund',
              charge: Math.abs(Number(tx.amount) || 0),
              payment: 0,
            }]
          : [];
      }),
  ];

  const credits = payments
    .filter(
      (payment) =>
        !payment.deleted &&
        // Account credit was already counted as its credit note; applying it
        // to an invoice must not count the money twice.
        !payment.creditNoteId &&
        ((payment.invoiceId && byId.has(payment.invoiceId)) ||
          (payment.projectId && clientProjects.has(payment.projectId))),
    )
    .map((payment) => ({
      id: payment.id,
      date: limit(payment.date),
      kind: 'payment',
      reference: payment.invoiceId ? byId.get(payment.invoiceId)?.number || 'Payment' : 'Deposit',
      charge: 0,
      payment: Math.abs(Number(payment.amount) || 0),
    }));

  return buildStatement(charges, credits, { from, to });
}

/**
 * The other side: what you owe a vendor over a period. Bills are the charges
 * and bill payments the credits, so a vendor and a customer read the same way.
 */
export function vendorStatement(
  contactId,
  { bills = [], billLines = [], billPayments = [], transactions = [] } = {},
  { from, to } = {},
) {
  const limit = (date) => String(date || '').slice(0, 10);

  const own = bills.filter(
    (bill) =>
      bill.clientId === contactId && !bill.deleted && !['draft', 'void'].includes(bill.status),
  );
  const byId = new Map(own.map((bill) => [bill.id, bill]));

  const charges = [
    ...own.map((bill) => ({
      id: bill.id,
      date: limit(bill.issueDate),
      kind: bill.creditOf ? 'credit' : 'bill',
      reference: bill.number || (bill.creditOf ? 'Supplier credit' : 'Bill'),
      charge: billTotals(bill, billLines, []).total,
      payment: 0,
    })),
    // A supplier credit reduces the bill; the money the vendor sent back puts
    // the balance back where it was.
    ...own
      .filter((bill) => bill.creditOf)
      .flatMap((credit) => {
        const tx = credit.transactionId
          ? transactions.find((row) => row.id === credit.transactionId && !row.deleted)
          : null;
        return tx
          ? [{
              id: `${credit.id}:refund`,
              date: limit(tx.date),
              kind: 'refund',
              reference: credit.number || 'Supplier credit',
              charge: Math.abs(Number(tx.amount) || 0),
              payment: 0,
            }]
          : [];
      }),
  ];

  const credits = billPayments
    .filter(
      (payment) =>
        !payment.deleted &&
        // A supplier credit application is not cash and must not be counted as
        // a payment: the negative credit bill already reduces the balance by
        // the full credit. Counting the application too would subtract the
        // spent part twice. Its allocation lives on the credit ledger instead.
        !payment.creditBillId &&
        byId.has(payment.billId),
    )
    .map((payment) => ({
      id: payment.id,
      date: limit(payment.date),
      kind: 'payment',
      reference: byId.get(payment.billId)?.number || 'Payment',
      charge: 0,
      payment: Math.abs(Number(payment.amount) || 0),
    }));

  return buildStatement(charges, credits, { from, to });
}

/** Every project with what it was invoiced, received, cost and earned. */
export function projectProfitability(projects, data) {
  return projects
    .filter((project) => !project.deleted)
    .map((project) => {
      const summary = projectSummary(project, data);
      return {
        project,
        invoiced: summary.invoiced,
        received: summary.received,
        costs: summary.costs,
        net: summary.net,
        outstanding: summary.outstanding,
        margin: summary.income > 0 ? summary.net / summary.income : null,
      };
    })
    .sort((a, b) => b.net - a.net);
}

/* ------------------------------------------------------------- inventory */

/** Units on hand: the sum of every movement, never a field on the item. */
export function stockOnHand(productId, movements = []) {
  return sum(
    movements.filter((movement) => movement.productId === productId && !movement.deleted),
    (movement) => Number(movement.quantity) || 0,
  );
}

export function stockValue(products, movements) {
  return sum(
    products.filter((product) => !product.deleted && product.trackStock !== false),
    (product) => Math.max(stockOnHand(product.id, movements), 0) * (Number(product.cost) || 0),
  );
}

export function retailValue(products, movements) {
  return sum(
    products.filter((product) => !product.deleted && product.trackStock !== false),
    (product) => Math.max(stockOnHand(product.id, movements), 0) * (Number(product.price) || 0),
  );
}

export function lowStockItems(products, movements) {
  return products.filter(
    (product) =>
      !product.deleted &&
      product.active !== false &&
      product.trackStock !== false &&
      stockOnHand(product.id, movements) <= (Number(product.reorderLevel) || 0),
  );
}

/** Margin on the charge price, as a fraction, or null when the price is zero. */
export function productMargin(product) {
  const price = Number(product.price) || 0;
  if (price <= 0) return null;
  return (price - (Number(product.cost) || 0)) / price;
}

/**
 * Cart maths for the till. Lines carry whole units, not hundredths, and each
 * line says whether tax applies, so this matches the invoice that will follow.
 */
export function cartTotals(lines, taxBp = 0) {
  const lineTotal = (line) => (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0);
  const subtotal = sum(lines, lineTotal);
  const taxableSubtotal = sum(
    lines.filter((line) => line.taxable !== false),
    lineTotal,
  );
  const tax = Math.round((taxableSubtotal * (Number(taxBp) || 0)) / 10000);
  return { subtotal, taxableSubtotal, tax, total: subtotal + tax };
}

/**
 * One day at the till: what was sold, the tax, what the goods cost (cost of
 * goods sold, from the sale movements), the gross profit and the takings by
 * payment method, for the end-of-day close.
 */
export function registerDay(
  invoices = [],
  invoiceLines = [],
  payments = [],
  movements = [],
  date = todayISO(),
) {
  const day = String(date).slice(0, 10);
  const rows = invoices.filter(
    (invoice) =>
      !invoice.deleted &&
      invoice.channel === 'pos' &&
      !['draft', 'void'].includes(invoice.status) &&
      String(invoice.issueDate).slice(0, 10) === day,
  );
  const ids = new Set(rows.map((invoice) => invoice.id));

  let subtotal = 0;
  let tax = 0;
  let total = 0;
  for (const invoice of rows) {
    const totals = invoiceTotals(invoice, invoiceLines, payments);
    subtotal += totals.subtotal;
    tax += totals.tax;
    total += totals.total;
  }

  const cogs = Math.abs(
    sum(
      movements.filter(
        (movement) => !movement.deleted && movement.reason === 'sale' && ids.has(movement.refId),
      ),
      (movement) => (Number(movement.quantity) || 0) * (Number(movement.unitCost) || 0),
    ),
  );

  const paid = payments.filter((payment) => !payment.deleted && ids.has(payment.invoiceId));
  const byMethod = {};
  for (const payment of paid) {
    const method = payment.method || 'other';
    byMethod[method] = (byMethod[method] || 0) + (Number(payment.amount) || 0);
  }

  const sales = rows
    .map((invoice) => {
      const totals = invoiceTotals(invoice, invoiceLines, payments);
      const payment = paid.find((row) => row.invoiceId === invoice.id);
      return { invoice, totals, method: payment?.method || '', paid: payment?.amount || 0 };
    })
    .sort((a, b) => String(a.invoice.createdAt).localeCompare(String(b.invoice.createdAt)));

  return {
    date: day,
    count: rows.length,
    subtotal,
    tax,
    total,
    cogs,
    profit: total - tax - cogs,
    byMethod,
    cash: byMethod.cash || 0,
    sales,
  };
}

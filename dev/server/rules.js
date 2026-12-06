// Cross-row invariants the server can enforce on its own.
//
// Field validation happens per row in repo.js. These checks look at the other
// rows a change depends on, so a stale browser tab or a second device cannot
// spend credit twice, overdraw an account, or pay an invoice beyond its value.
// The browser applies the same rules for immediate feedback; this is the
// authority when several clients sync at once.

import { creditExposure } from '../../js/model.js';
import { overdraftExemptType } from '../../js/accountTypes.js';
import { ENTITIES } from './entities.js';
import { BadRequest, serializeRow } from './repo.js';

/**
 * A credit note or supplier credit is not held against a limit, because it is
 * money owed back. It has to point at one of the contact's own documents,
 * though, or any fake id would hide a real sale from the limit.
 */
async function assertCreditSource(conn, table, creditId, clientId, label) {
  const [rows] = await conn.query(
    `SELECT client_id FROM ${table} WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [creditId],
  );
  if (!rows[0]) throw new BadRequest(`That ${label} does not exist`);
  if (String(rows[0].client_id || '') !== String(clientId)) {
    throw new BadRequest(`That ${label} must be raised against this contact's own document`);
  }
}

/** Put each incoming row in place of the stored one with the same id. */
function mergeRows(rows, extra) {
  for (const row of extra) {
    const at = rows.findIndex((item) => item.id === row.id);
    if (at >= 0) rows[at] = row;
    else rows.push(row);
  }
}

function money(cents) {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

/** Discount on a document, mirroring model.discountCents. */
function discountFor(row, subtotal) {
  const value = Math.max(0, Math.round(Number(row.discount_value) || 0));
  if (!value || subtotal <= 0) return 0;
  if (row.discount_type === 'percent') {
    return Math.min(subtotal, Math.round((subtotal * Math.min(value, 10000)) / 10000));
  }
  if (row.discount_type === 'amount') return Math.min(subtotal, value);
  return 0;
}

async function lineWorth(conn, table, foreignKey, id, row) {
  // Bill lines have no taxable flag (they follow the bill's tax rate), so the
  // shared query asks for that column only on the table that has it.
  const taxable = table === 'invoice_lines' ? 'taxable' : 'NULL AS taxable';
  const [lines] = await conn.query(
    `SELECT id, quantity, unit_price, ${taxable}, tax_bp FROM ${table}
      WHERE ${foreignKey} = ? AND deleted_at IS NULL`,
    [id],
  );
  let subtotal = 0;
  for (const line of lines) {
    subtotal += Math.round(((Number(line.quantity) || 0) * (Number(line.unit_price) || 0)) / 100);
  }
  const discount = discountFor(row, subtotal);
  const net = subtotal - discount;
  const inclusive = Boolean(row.prices_include_tax);
  let tax = 0;
  if (
    inclusive ||
    lines.some(
      (line) =>
        (line.tax_bp !== null && line.tax_bp !== undefined) || line.taxable === 0,
    )
  ) {
    let allocated = 0;
    lines.forEach((line, index) => {
      const gross = Math.round(((Number(line.quantity) || 0) * (Number(line.unit_price) || 0)) / 100);
      const share = subtotal > 0
        ? index === lines.length - 1
          ? net - allocated
          : Math.round((gross * net) / subtotal)
        : 0;
      allocated += share;
      const rate = line.taxable === 0 ? 0 : Number(line.tax_bp ?? row.tax_bp) || 0;
      const lineNet = inclusive && rate ? Math.round((share * 10000) / (10000 + rate)) : share;
      tax += inclusive && rate ? share - lineNet : Math.round((lineNet * rate) / 10000);
    });
  } else {
    tax = Math.round((net * (Number(row.tax_bp) || 0)) / 10000);
  }
  return { subtotal, discount, net, tax, total: inclusive ? net : net + tax };
}

async function invoiceWorth(conn, row) {
  if (row.credit_of) {
    return { total: -Math.max(0, Number(row.credit_total) || 0), credit: true };
  }
  return lineWorth(conn, 'invoice_lines', 'invoice_id', row.id, row);
}

/** The invoice line as it will be stored: payload over the stored row, defaults. */
function pendingInvoiceLine(id, invoiceId, existing, payload) {
  const pick = (name, column, fallback) => {
    const raw = payload[name] !== undefined ? payload[name] : existing?.[column];
    return raw === undefined || raw === null ? fallback : raw;
  };
  const taxBp = pick('taxBp', 'tax_bp', null);
  return {
    id,
    invoiceId,
    description: String(pick('description', 'description', 'Line')),
    quantity: Number(pick('quantity', 'quantity', 100)) || 0,
    unitPrice: Number(pick('unitPrice', 'unit_price', 0)) || 0,
    taxable: Boolean(Number(pick('taxable', 'taxable', 1))),
    taxBp: taxBp === '' ? null : taxBp,
    position: Number(pick('position', 'position', 0)) || 0,
    deleted: false,
  };
}

/** The bill line as it will be stored: payload over the stored row, defaults. */
function pendingBillLine(id, billId, existing, payload) {
  const pick = (name, column, fallback) => {
    const raw = payload[name] !== undefined ? payload[name] : existing?.[column];
    return raw === undefined || raw === null ? fallback : raw;
  };
  const taxBp = pick('taxBp', 'tax_bp', null);
  return {
    id,
    billId,
    description: String(pick('description', 'description', 'Line')),
    quantity: Number(pick('quantity', 'quantity', 100)) || 0,
    unitPrice: Number(pick('unitPrice', 'unit_price', 0)) || 0,
    position: Number(pick('position', 'position', 0)) || 0,
    taxBp: taxBp === '' ? null : taxBp,
    deleted: false,
  };
}

async function billWorth(conn, row) {
  if (row.credit_of) {
    return { total: -Math.max(0, Number(row.credit_total) || 0), credit: true };
  }
  return lineWorth(conn, 'bill_lines', 'bill_id', row.id, row);
}

async function paidAgainst(conn, table, foreignKey, id, excludeId = null) {
  const [rows] = await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS paid FROM ${table}
      WHERE ${foreignKey} = ? AND deleted_at IS NULL AND id <> ?`,
    [id, excludeId || ''],
  );
  return Number(rows[0]?.paid) || 0;
}

async function enforceOverdraft(conn, id, existing, payload) {
  const accountId = String(payload.accountId ?? existing?.account_id ?? '');
  if (!accountId) return;
  const amount = payload.amount === undefined ? Number(existing?.amount) || 0 : Number(payload.amount) || 0;
  if (!amount) return;

  const [accounts] = await conn.query(
    'SELECT name, type, opening_balance, overdraft_limit FROM accounts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [accountId],
  );
  const account = accounts[0];
  if (!account || overdraftExemptType(account.type)) return;

  const [totals] = await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS movement FROM transactions
      WHERE account_id = ? AND deleted_at IS NULL AND id <> ?`,
    [accountId, id],
  );
  const after =
    (Number(account.opening_balance) || 0) + (Number(totals[0]?.movement) || 0) + amount;
  const limit = Math.max(0, Number(account.overdraft_limit) || 0);
  if (after < -limit) {
    throw new BadRequest(
      `${account.name || 'That account'} would go ${money(-limit - after)} past its ${money(limit)} overdraft limit`,
    );
  }
}

async function enforcePaymentCeiling(conn, invoiceId, amount, paymentId) {
  if (!invoiceId || amount <= 0) return;
  const [invoices] = await conn.query(
    'SELECT * FROM invoices WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [invoiceId],
  );
  const invoice = invoices[0];
  if (!invoice) throw new BadRequest('That invoice does not exist');
  if (invoice.credit_of) throw new BadRequest('A credit note cannot receive a payment');
  const worth = await invoiceWorth(conn, invoice);
  const already = await paidAgainst(conn, 'payments', 'invoice_id', invoiceId, paymentId);
  if (already + amount > worth.total + 1) {
    throw new BadRequest(
      `That payment is more than the ${money(worth.total - already)} still due on the invoice`,
    );
  }
}

async function enforceBillPaymentCeiling(conn, billId, amount, paymentId, payload) {
  if (!billId || amount <= 0) return;
  const [bills] = await conn.query(
    'SELECT * FROM bills WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [billId],
  );
  const bill = bills[0];
  if (!bill) throw new BadRequest('That bill does not exist');
  if (bill.credit_of) throw new BadRequest('A supplier credit cannot receive a payment');
  // A credit-funded instalment is checked by the credit rule instead.
  if (payload.creditBillId) return;
  const worth = await billWorth(conn, bill);
  const already = await paidAgainst(conn, 'bill_payments', 'bill_id', billId, paymentId);
  if (already + amount > worth.total + 1) {
    throw new BadRequest(
      `That payment is more than the ${money(worth.total - already)} still due on the bill`,
    );
  }
}

/** Rows a contact's credit position is computed from, in the browser's shape. */
async function contactBook(conn, contactId, kind) {
  const book = { invoices: [], invoiceLines: [], payments: [] };
  // A vendor's exposure is the payable side only, so its invoices, lines and
  // payments are not read at all: what it owes the business plays no part in
  // the limit, and loading those rows was the bulk of the work.
  if (kind !== 'vendor') {
    const [invoices] = await conn.query(
      'SELECT * FROM invoices WHERE client_id = ? AND deleted_at IS NULL',
      [contactId],
    );
    const invoiceIds = invoices.map((row) => row.id);
    book.invoices = invoices.map((row) => serializeRow(ENTITIES.invoice, row));
    if (invoiceIds.length) {
      const [lines] = await conn.query(
        'SELECT * FROM invoice_lines WHERE deleted_at IS NULL AND invoice_id IN (?)',
        [invoiceIds],
      );
      // A credit note is spent by a payment that names it, which may sit on
      // another invoice, so both columns have to be read.
      const [payments] = await conn.query(
        `SELECT * FROM payments WHERE deleted_at IS NULL
          AND (invoice_id IN (?) OR credit_note_id IN (?))`,
        [invoiceIds, invoiceIds],
      );
      book.invoiceLines = lines.map((row) => serializeRow(ENTITIES.invoiceLine, row));
      book.payments = payments.map((row) => serializeRow(ENTITIES.payment, row));
    }
  }

  if (kind === 'vendor' || kind === 'both') {
    // The payable side, exactly as the browser computes it. A contact that is
    // both customer and vendor has both sides read, because both count against
    // the one approved limit.
    const [bills] = await conn.query(
      'SELECT * FROM bills WHERE client_id = ? AND deleted_at IS NULL',
      [contactId],
    );
    const billIds = bills.map((row) => row.id);
    book.bills = bills.map((row) => serializeRow(ENTITIES.bill, row));
    book.billLines = [];
    book.billPayments = [];
    if (billIds.length) {
      const [billLines] = await conn.query(
        'SELECT * FROM bill_lines WHERE deleted_at IS NULL AND bill_id IN (?)',
        [billIds],
      );
      const [billPayments] = await conn.query(
        `SELECT * FROM bill_payments WHERE deleted_at IS NULL
          AND (bill_id IN (?) OR credit_bill_id IN (?))`,
        [billIds, billIds],
      );
      book.billLines = billLines.map((row) => serializeRow(ENTITIES.billLine, row));
      book.billPayments = billPayments.map((row) => serializeRow(ENTITIES.billPayment, row));
    }
    const [transactions] = await conn.query(
      'SELECT * FROM transactions WHERE contact_id = ? AND deleted_at IS NULL',
      [contactId],
    );
    book.transactions = transactions.map((row) => serializeRow(ENTITIES.transaction, row));
  }

  return book;
}

async function enforceCreditLimit(conn, invoiceId, existing, payload, pendingLine = null) {
  const status = String(payload.status ?? existing?.status ?? 'draft');
  const clientId = String(payload.clientId ?? existing?.client_id ?? '');
  if (!clientId || ['draft', 'void'].includes(status)) return;

  const [clients] = await conn.query(
    'SELECT name, kind, credit_limit FROM clients WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [clientId],
  );
  const client = clients[0];
  const limit = Math.max(0, Number(client?.credit_limit) || 0);
  if (!client || limit <= 0) return;

  const creditOf = payload.creditOf ?? existing?.credit_of;
  if (creditOf) {
    await assertCreditSource(conn, 'invoices', creditOf, clientId, 'credit note');
    return;
  }

  const book = await contactBook(conn, clientId, client.kind);

  const at = book.invoices.findIndex((invoice) => invoice.id === invoiceId);
  // The book already holds this invoice's lines and payments when it belongs to
  // the contact, so only a document moved here from another contact needs its
  // own rows read a second time. Skipping those two queries is what keeps a POS
  // sale's per-line check cheap.
  if (at < 0) {
    const [ownLines] = await conn.query(
      'SELECT * FROM invoice_lines WHERE deleted_at IS NULL AND invoice_id = ?',
      [invoiceId],
    );
    const [ownPayments] = await conn.query(
      'SELECT * FROM payments WHERE deleted_at IS NULL AND invoice_id = ?',
      [invoiceId],
    );
    mergeRows(book.invoiceLines, ownLines.map((row) => serializeRow(ENTITIES.invoiceLine, row)));
    mergeRows(book.payments, ownPayments.map((row) => serializeRow(ENTITIES.payment, row)));
  }
  const stored = at >= 0 ? book.invoices[at] : { id: invoiceId, deleted: false, taxBp: 0 };
  const folded = { ...stored, ...payload, id: invoiceId, clientId, status };
  if (at >= 0) book.invoices[at] = folded;
  else book.invoices.push(folded);

  if (pendingLine) {
    const lineAt = book.invoiceLines.findIndex((line) => line.id === pendingLine.id);
    if (lineAt >= 0) book.invoiceLines[lineAt] = pendingLine;
    else book.invoiceLines.push(pendingLine);
  }

  // One calculation, shared with the browser, so both refuse the same sale.
  const position = creditExposure(
    { id: clientId, kind: client.kind || 'customer', creditLimit: limit },
    book,
  );
  if (position.exceeded) {
    throw new BadRequest(
      `${client.name || 'That contact'} would go over the approved credit limit of ${money(limit)}`,
    );
  }
}

/**
 * The payable mirror of enforceCreditLimit: an open bill, or a line about to be
 * added to one, must not push what the business owes a supplier past the credit
 * approved for that contact. The browser already checks this when a bill is
 * saved; this is the authority when several devices sync at once.
 */
async function enforceVendorLimit(conn, billId, existing, payload, pendingLine = null) {
  const status = String(payload.status ?? existing?.status ?? 'draft');
  const clientId = String(payload.clientId ?? existing?.client_id ?? '');
  if (!clientId || ['draft', 'void'].includes(status)) return;

  const [clients] = await conn.query(
    'SELECT name, kind, credit_limit FROM clients WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [clientId],
  );
  const client = clients[0];
  const limit = Math.max(0, Number(client?.credit_limit) || 0);
  if (!client || limit <= 0) return;

  const creditOf = payload.creditOf ?? existing?.credit_of;
  if (creditOf) {
    await assertCreditSource(conn, 'bills', creditOf, clientId, 'supplier credit');
    return;
  }

  const book = await contactBook(conn, clientId, client.kind || 'customer');
  // A contact whose kind is not "vendor" has no payable side loaded; the shared
  // calculation ignores those rows anyway, so an empty list is the right shape.
  book.bills = book.bills || [];
  book.billLines = book.billLines || [];
  book.billPayments = book.billPayments || [];

  const at = book.bills.findIndex((bill) => bill.id === billId);
  if (at < 0) {
    const [ownLines] = await conn.query(
      'SELECT * FROM bill_lines WHERE deleted_at IS NULL AND bill_id = ?',
      [billId],
    );
    const [ownPayments] = await conn.query(
      'SELECT * FROM bill_payments WHERE deleted_at IS NULL AND bill_id = ?',
      [billId],
    );
    mergeRows(book.billLines, ownLines.map((row) => serializeRow(ENTITIES.billLine, row)));
    mergeRows(book.billPayments, ownPayments.map((row) => serializeRow(ENTITIES.billPayment, row)));
  }

  const stored = at >= 0 ? book.bills[at] : { id: billId, deleted: false, taxBp: 0 };
  // The shared model treats a bill marked paid with no payment rows as settled.
  // That is right for data imported from before instalments existed, but it
  // would let the document being saved hide its own lines from the limit, so a
  // bill without payment evidence counts as open here.
  const settled = book.billPayments.some(
    (payment) => payment.billId === billId && !payment.deleted,
  );
  const folded = {
    ...stored,
    ...payload,
    id: billId,
    clientId,
    status: status === 'paid' && !settled ? 'open' : status,
  };
  if (at >= 0) book.bills[at] = folded;
  else book.bills.push(folded);

  if (pendingLine) {
    const lineAt = book.billLines.findIndex((line) => line.id === pendingLine.id);
    if (lineAt >= 0) book.billLines[lineAt] = pendingLine;
    else book.billLines.push(pendingLine);
  }

  const position = creditExposure(
    { id: clientId, kind: client.kind || 'customer', creditLimit: limit },
    book,
  );
  if (position.exceeded) {
    throw new BadRequest(
      `${client.name || 'That contact'} would go over the approved credit limit of ${money(limit)}`,
    );
  }
}

async function enforceCredit(conn, rule, id, existing, payload) {
  const creditId = String(payload[rule.field]);
  const [rows] = await conn.query(
    `SELECT credit_total, transaction_id FROM ${rule.table}
      WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [creditId],
  );
  if (!rows[0]) throw new BadRequest(rule.missing);
  if (rule.refunded && rows[0].transaction_id) throw new BadRequest(rule.refunded);

  const amount =
    payload.amount === undefined ? Number(existing?.amount) || 0 : Number(payload.amount) || 0;
  const used = await usedCredit(conn, rule.paymentTable, rule.paymentColumn, creditId, id);
  const worth = Math.max(0, Number(rows[0].credit_total) || 0);
  if (used + amount > worth) {
    throw new BadRequest(`That payment would use more ${rule.label} than the credit is worth`);
  }
}

async function usedCredit(conn, table, column, creditId, paymentId) {
  const [rows] = await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM ${table}
      WHERE ${column} = ? AND deleted_at IS NULL AND id <> ?`,
    [creditId, paymentId],
  );
  return Number(rows[0]?.total) || 0;
}

const CREDIT_RULES = {
  payment: {
    field: 'creditNoteId',
    table: 'invoices',
    paymentTable: 'payments',
    paymentColumn: 'credit_note_id',
    label: 'customer credit',
    missing: 'That credit note does not exist',
  },
  billPayment: {
    field: 'creditBillId',
    table: 'bills',
    paymentTable: 'bill_payments',
    paymentColumn: 'credit_bill_id',
    label: 'supplier credit',
    missing: 'That supplier credit does not exist',
    refunded: 'That supplier credit was refunded in cash and cannot be applied',
  },
};

/** Cross-row checks for one operation. */
export async function enforceRules(conn, entity, id, existing, payload) {
  if (entity === 'transaction') {
    await enforceOverdraft(conn, id, existing, payload);
    return;
  }

  if (entity === 'invoice') {
    await enforceCreditLimit(conn, id, existing, payload);
    return;
  }

  if (entity === 'bill') {
    await enforceVendorLimit(conn, id, existing, payload);
    return;
  }

  if (entity === 'billLine') {
    // A bill writes its header first too, so the supplier limit has to be
    // checked again when the lines arrive.
    const billId = payload.billId ?? existing?.bill_id;
    if (!billId) return;
    const [bills] = await conn.query(
      'SELECT * FROM bills WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [billId],
    );
    if (!bills[0]) return;
    await enforceVendorLimit(
      conn,
      billId,
      bills[0],
      {},
      pendingBillLine(id, billId, existing, payload),
    );
    return;
  }

  if (entity === 'invoiceLine') {
    // A POS sale writes its header first, so the credit-limit check must also
    // run when the lines arrive. Otherwise a quick till sale could slip past a
    // limit that a hand-entered invoice would fail.
    const invoiceId = payload.invoiceId ?? existing?.invoice_id;
    if (!invoiceId) return;
    const [invoices] = await conn.query(
      'SELECT * FROM invoices WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [invoiceId],
    );
    if (!invoices[0]) return;
    // This line is not in invoice_lines yet, so the shared calculation folds it
    // in before counting what the contact owes.
    await enforceCreditLimit(
      conn,
      invoiceId,
      invoices[0],
      {},
      pendingInvoiceLine(id, invoiceId, existing, payload),
    );
    return;
  }

  if (entity === 'payment') {
    const amount = payload.amount === undefined ? Number(existing?.amount) || 0 : Number(payload.amount) || 0;
    if (amount <= 0) throw new BadRequest('A payment must be more than zero');
    const invoiceId = payload.invoiceId ?? existing?.invoice_id;
    await enforcePaymentCeiling(conn, invoiceId, amount, id);
    const creditRule = CREDIT_RULES.payment;
    if (payload[creditRule.field] ?? existing?.[creditRule.paymentColumn]) {
      await enforceCredit(conn, creditRule, id, existing, {
        ...payload,
        [creditRule.field]:
          payload[creditRule.field] ?? existing?.[creditRule.paymentColumn],
      });
    }
    return;
  }

  if (entity === 'billPayment') {
    const amount = payload.amount === undefined ? Number(existing?.amount) || 0 : Number(payload.amount) || 0;
    if (amount <= 0) throw new BadRequest('A bill payment must be more than zero');
    const billId = payload.billId ?? existing?.bill_id;
    await enforceBillPaymentCeiling(conn, billId, amount, id, payload);
    const creditRule = CREDIT_RULES.billPayment;
    if (payload[creditRule.field] ?? existing?.[creditRule.paymentColumn]) {
      await enforceCredit(conn, creditRule, id, existing, {
        ...payload,
        [creditRule.field]:
          payload[creditRule.field] ?? existing?.[creditRule.paymentColumn],
      });
    }
  }
}

export { invoiceWorth, billWorth };

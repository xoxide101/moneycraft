// Validation and the second opinion on every total.
//
// model.js is the one place totals are *derived*. This module recomputes the
// same totals a second way — integer BigInt arithmetic instead of Number
// rounding — and compares them. A mismatch is a bug, not a rounding choice, so
// saves and integrity checks can refuse the row instead of storing a number no
// other view agrees with.

import * as model from './model.js';
import { isIsoDate } from './lib.js';
import { TX_TAG, hasTag } from './codes.js';

export { isIsoDate };

export class ValidationError extends Error {
  constructor(message, { code = 'invalid', field = '' } = {}) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
    this.field = field;
  }
}

export function assert(condition, message, meta = {}) {
  if (!condition) throw new ValidationError(message, meta);
  return condition;
}

export function fail(message, meta = {}) {
  throw new ValidationError(message, meta);
}

export function assertDate(value, { field = 'Date', required = true } = {}) {
  if (!required && (value === null || value === undefined || value === '')) return null;
  if (!isIsoDate(value)) fail(`${field} must be a real date (YYYY-MM-DD).`, { code: 'date', field });
  return String(value).slice(0, 10);
}

export function assertDateBetween(value, from, to, { field = 'Date' } = {}) {
  const date = assertDate(value, { field });
  if (from && date < String(from).slice(0, 10)) {
    fail(`${field} cannot be before ${from}.`, { code: 'date-range', field });
  }
  if (to && date > String(to).slice(0, 10)) {
    fail(`${field} cannot be after ${to}.`, { code: 'date-range', field });
  }
  return date;
}

/** Integer cents, never a float and never outside safe integer range. */
export function assertCents(value, { field = 'Amount', min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number)) fail(`${field} must be a number.`, { code: 'money', field });
  if (!Number.isInteger(number)) fail(`${field} must be whole cents.`, { code: 'money', field });
  if (number < min) fail(`${field} cannot be below ${min} cents.`, { code: 'money', field });
  if (number > max) fail(`${field} is too large.`, { code: 'money', field });
  return number;
}

export function assertQty(value, { field = 'Quantity', min = 0 } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number)) fail(`${field} must be a number.`, { code: 'qty', field });
  if (!Number.isInteger(number)) fail(`${field} must be whole hundredths.`, { code: 'qty', field });
  if (number < min) fail(`${field} cannot be negative.`, { code: 'qty', field });
  return number;
}

/* --------------------------------------------------------- second opinion */

/** Integer division rounded half away from zero, the way Math.round works. */
function roundDiv(numerator, denominator) {
  if (denominator === 0n) return 0n;
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  const half = denominator / 2n;
  const result = (absolute + half) / denominator;
  return negative ? -result : result;
}

function toSafe(value, field) {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    fail(`${field} does not fit in a safe integer.`, { code: 'range', field });
  }
  return number;
}

/**
 * Invoice totals from first principles. This intentionally shares no code with
 * model.invoiceTotals: same rules, independent arithmetic.
 */
export function expectedInvoiceTotals(invoice, invoiceLines = []) {
  const lines = invoiceLines.filter((line) => line.invoiceId === invoice.id && !line.deleted);
  let subtotal = 0n;
  let taxableSubtotal = 0n;
  for (const line of lines) {
    const quantity = assertQty(line.quantity, { field: `Line ${line.description || line.id} quantity` });
    const unitPrice = assertCents(line.unitPrice, {
      field: `Line ${line.description || line.id} unit price`,
      min: Number.MIN_SAFE_INTEGER,
    });
    const value = roundDiv(BigInt(quantity) * BigInt(unitPrice), 100n);
    subtotal += value;
    if (line.taxable !== false) taxableSubtotal += value;
  }

  const rawDiscount = Math.max(0, Math.round(Number(invoice.discountValue) || 0));
  let discount = 0n;
  if (rawDiscount && subtotal > 0n) {
    if (invoice.discountType === 'percent') {
      discount = roundDiv(subtotal * BigInt(Math.min(rawDiscount, 10000)), 10000n);
    } else if (invoice.discountType === 'amount') {
      discount = BigInt(Math.min(rawDiscount, Number(subtotal)));
    }
    if (discount > subtotal) discount = subtotal;
  }

  const netSubtotal = subtotal - discount;
  const taxableNet = subtotal > 0n ? roundDiv(taxableSubtotal * netSubtotal, subtotal) : 0n;
  const taxBp = Math.max(0, Math.round(Number(invoice.taxBp) || 0));
  const tax = roundDiv(taxableNet * BigInt(taxBp), 10000n);
  const total = netSubtotal + tax;

  return {
    subtotal: toSafe(subtotal, 'Subtotal'),
    discount: toSafe(discount, 'Discount'),
    netSubtotal: toSafe(netSubtotal, 'Net subtotal'),
    taxableSubtotal: toSafe(taxableSubtotal, 'Taxable subtotal'),
    taxableNet: toSafe(taxableNet, 'Taxable net'),
    tax: toSafe(tax, 'Tax'),
    total: toSafe(total, 'Total'),
  };
}

function compare(issues, entity, id, label, actual, expected) {
  if (Number(actual) !== Number(expected)) {
    issues.push({
      level: 'error',
      code: 'math',
      entity,
      id,
      message: `${label}: ${actual} stored, ${expected} recomputed`,
    });
  }
}

/** Empty array means the stored totals agree with the second opinion. */
export function invoiceMathIssues(invoice, totals, invoiceLines = []) {
  const issues = [];
  const expected = expectedInvoiceTotals(invoice, invoiceLines);

  if (invoice.creditOf) {
    const credited = Math.max(0, Math.round(Number(invoice.creditTotal) || 0));
    compare(issues, 'invoice', invoice.number || invoice.id, 'Credit note total', totals.total, -credited);
    compare(issues, 'invoice', invoice.number || invoice.id, 'Credit note subtotal', totals.subtotal, -expected.subtotal);
    compare(issues, 'invoice', invoice.number || invoice.id, 'Credit note discount', totals.discount, -expected.discount);
    compare(
      issues,
      'invoice',
      invoice.number || invoice.id,
      'Credit note tax',
      totals.tax,
      totals.total - totals.netSubtotal,
    );
    if (totals.due !== totals.total) {
      issues.push({
        level: 'error',
        code: 'math',
        entity: 'invoice',
        id: invoice.number || invoice.id,
        message: `Credit note due ${totals.due} does not equal its total ${totals.total}`,
      });
    }
    return issues;
  }

  compare(issues, 'invoice', invoice.number || invoice.id, 'Subtotal', totals.subtotal, expected.subtotal);
  compare(issues, 'invoice', invoice.number || invoice.id, 'Discount', totals.discount, expected.discount);
  compare(issues, 'invoice', invoice.number || invoice.id, 'Tax', totals.tax, expected.tax);
  compare(issues, 'invoice', invoice.number || invoice.id, 'Total', totals.total, expected.total);
  if (totals.total !== totals.netSubtotal + totals.tax) {
    issues.push({
      level: 'error',
      code: 'math',
      entity: 'invoice',
      id: invoice.number || invoice.id,
      message: `Total ${totals.total} is not net ${totals.netSubtotal} + tax ${totals.tax}`,
    });
  }
  return issues;
}

export function expectedBillTotals(bill, billLines = []) {
  const lines = billLines.filter((line) => line.billId === bill.id && !line.deleted);
  let subtotal = 0n;
  for (const line of lines) {
    const quantity = assertQty(line.quantity, { field: `Bill line ${line.id} quantity` });
    const unitPrice = assertCents(line.unitPrice, {
      field: `Bill line ${line.id} unit price`,
      min: Number.MIN_SAFE_INTEGER,
    });
    subtotal += roundDiv(BigInt(quantity) * BigInt(unitPrice), 100n);
  }
  const taxBp = Math.max(0, Math.round(Number(bill.taxBp) || 0));
  const tax = roundDiv(subtotal * BigInt(taxBp), 10000n);
  return {
    subtotal: toSafe(subtotal, 'Bill subtotal'),
    tax: toSafe(tax, 'Bill tax'),
    total: toSafe(subtotal + tax, 'Bill total'),
  };
}

export function billMathIssues(bill, totals, billLines = []) {
  const issues = [];
  const expected = expectedBillTotals(bill, billLines);
  if (bill.creditOf) {
    // A supplier credit carries the tax share as a stored total, so the tax
    // line is derived from it instead of the bill's tax rate.
    const total = -Math.max(0, Number(bill.creditTotal) || 0);
    compare(issues, 'bill', bill.number || bill.id, 'Subtotal', totals.subtotal, expected.subtotal);
    compare(issues, 'bill', bill.number || bill.id, 'Total', totals.total, total);
    compare(issues, 'bill', bill.number || bill.id, 'Tax', totals.tax, total - expected.subtotal);
    return issues;
  }
  compare(issues, 'bill', bill.number || bill.id, 'Subtotal', totals.subtotal, expected.subtotal);
  compare(issues, 'bill', bill.number || bill.id, 'Tax', totals.tax, expected.tax);
  compare(issues, 'bill', bill.number || bill.id, 'Total', totals.total, expected.total);
  if (totals.total !== totals.subtotal + totals.tax) {
    issues.push({
      level: 'error',
      code: 'math',
      entity: 'bill',
      id: bill.number || bill.id,
      message: `Total ${totals.total} is not subtotal ${totals.subtotal} + tax ${totals.tax}`,
    });
  }
  return issues;
}

/** Refuse a document whose derived totals disagree with the second opinion. */
export function assertInvoiceMath(invoice, totals, invoiceLines) {
  const issues = invoiceMathIssues(invoice, totals, invoiceLines);
  if (issues.length) {
    fail(`The invoice totals do not add up: ${issues[0].message}.`, {
      code: 'math',
      field: 'total',
    });
  }
}

export function assertBillMath(bill, totals, billLines) {
  const issues = billMathIssues(bill, totals, billLines);
  if (issues.length) {
    fail(`The bill totals do not add up: ${issues[0].message}.`, {
      code: 'math',
      field: 'total',
    });
  }
}

/* ------------------------------------------------------------ integrity */

function duplicateIds(rows, entity, storeName, issues) {
  const seen = new Set();
  for (const row of rows) {
    if (!row?.id) {
      issues.push({ level: 'error', code: 'id', entity, id: '', message: `${storeName}: row without an id` });
      continue;
    }
    if (seen.has(row.id)) {
      issues.push({
        level: 'error',
        code: 'id',
        entity,
        id: row.id,
        message: `${storeName}: duplicate id ${row.id}`,
      });
    }
    seen.add(row.id);
  }
  return seen;
}

function orphan(rows, foreignKey, parentIds, entity, label, issues) {
  for (const row of rows) {
    const id = row[foreignKey];
    if (id && !parentIds.has(id)) {
      issues.push({
        level: 'error',
        code: 'orphan',
        entity,
        id: row.id,
        message: `${label} ${row.id} points at missing ${foreignKey} ${id}`,
      });
    }
  }
}

/**
 * A whole-dataset audit: duplicate ids, orphan children, whole-cent fields and
 * every total in both directions. Warnings are things a user can fix in the UI;
 * errors should never be saved by this app.
 */
export function integrityIssues(data = {}) {
  const issues = [];
  const ids = {};
  const stores = [
    'accounts',
    'categories',
    'transactions',
    'budgets',
    'recurring',
    'clients',
    'projects',
    'estimates',
    'estimateLines',
    'bills',
    'billLines',
    'billPayments',
    'purchaseOrders',
    'invoices',
    'invoiceLines',
    'payments',
    'products',
    'stockMovements',
  ];
  for (const store of stores) ids[store] = duplicateIds(data[store] || [], store, store, issues);

  orphan(data.invoiceLines || [], 'invoiceId', ids.invoices, 'invoiceLine', 'Invoice line', issues);
  orphan(data.billLines || [], 'billId', ids.bills, 'billLine', 'Bill line', issues);
  orphan(data.billPayments || [], 'billId', ids.bills, 'billPayment', 'Bill payment', issues);
  orphan(data.estimateLines || [], 'estimateId', ids.estimates, 'estimateLine', 'Estimate line', issues);
  orphan(data.stockMovements || [], 'productId', ids.products, 'stockMovement', 'Stock movement', issues);
  orphan(data.purchaseOrders || [], 'billId', ids.bills, 'purchaseOrder', 'Purchase order', issues);
  for (const payment of data.payments || []) {
    if (payment.invoiceId && !ids.invoices.has(payment.invoiceId)) {
      issues.push({
        level: 'error',
        code: 'orphan',
        entity: 'payment',
        id: payment.id,
        message: `Payment ${payment.id} points at missing invoice ${payment.invoiceId}`,
      });
    }
    if (payment.creditNoteId && !ids.invoices.has(payment.creditNoteId)) {
      issues.push({
        level: 'error',
        code: 'orphan',
        entity: 'payment',
        id: payment.id,
        message: `Payment ${payment.id} spends missing credit note ${payment.creditNoteId}`,
      });
    }
  }
  for (const payment of data.billPayments || []) {
    if (payment.creditBillId && !ids.bills.has(payment.creditBillId)) {
      issues.push({
        level: 'error',
        code: 'orphan',
        entity: 'billPayment',
        id: payment.id,
        message: `Bill payment ${payment.id} spends missing supplier credit ${payment.creditBillId}`,
      });
    }
  }
  for (const invoice of data.invoices || []) {
    if (invoice.creditOf && !ids.invoices.has(invoice.creditOf)) {
      issues.push({
        level: 'error',
        code: 'orphan',
        entity: 'invoice',
        id: invoice.number || invoice.id,
        message: `Credit note ${invoice.number || invoice.id} points at missing invoice ${invoice.creditOf}`,
      });
    }
  }
  for (const bill of data.bills || []) {
    if (bill.creditOf && !ids.bills.has(bill.creditOf)) {
      issues.push({
        level: 'error',
        code: 'orphan',
        entity: 'bill',
        id: bill.number || bill.id,
        message: `Supplier credit ${bill.number || bill.id} points at missing bill ${bill.creditOf}`,
      });
    }
  }

  const money = (row, field, entity) => {
    if (row[field] === null || row[field] === undefined) return;
    const value = Number(row[field]);
    if (!Number.isSafeInteger(value)) {
      issues.push({
        level: 'error',
        code: 'money',
        entity,
        id: row.id,
        message: `${entity} ${row.id} ${field} is not whole cents (${row[field]})`,
      });
    }
  };
  for (const line of data.invoiceLines || []) {
    money(line, 'unitPrice', 'invoiceLine');
    money(line, 'quantity', 'invoiceLine');
    money(line, 'refundedQuantity', 'invoiceLine');
  }
  for (const line of data.billLines || []) {
    money(line, 'unitPrice', 'billLine');
    money(line, 'quantity', 'billLine');
  }
  for (const row of data.billPayments || []) money(row, 'amount', 'billPayment');
  for (const row of data.payments || []) money(row, 'amount', 'payment');
  for (const row of data.bills || []) money(row, 'creditTotal', 'bill');
  for (const row of data.invoices || []) money(row, 'creditTotal', 'invoice');
  for (const row of data.transactions || []) money(row, 'amount', 'transaction');

  for (const invoice of data.invoices || []) {
    const totals = model.invoiceTotals(invoice, data.invoiceLines || [], data.payments || []);
    try {
      issues.push(...invoiceMathIssues(invoice, totals, data.invoiceLines || []));
    } catch (error) {
      issues.push({
        level: 'error',
        code: 'math',
        entity: 'invoice',
        id: invoice.number || invoice.id,
        message: error.message,
      });
    }
    if (!invoice.creditOf && totals.due < 0) {
      issues.push({
        level: 'warn',
        code: 'overpaid',
        entity: 'invoice',
        id: invoice.number || invoice.id,
        message: `${invoice.number || invoice.id} is paid more than its total`,
      });
    }
  }
  for (const bill of data.bills || []) {
    const totals = model.billTotals(bill, data.billLines || [], data.billPayments || []);
    try {
      issues.push(...billMathIssues(bill, totals, data.billLines || []));
    } catch (error) {
      issues.push({
        level: 'error',
        code: 'math',
        entity: 'bill',
        id: bill.number || bill.id,
        message: error.message,
      });
    }
  }

  // Customer credit: applications cannot spend more than the note was worth.
  const customerUsed = new Map();
  for (const payment of data.payments || []) {
    if (!payment.creditNoteId || payment.deleted) continue;
    customerUsed.set(
      payment.creditNoteId,
      (customerUsed.get(payment.creditNoteId) || 0) + Math.abs(Number(payment.amount) || 0),
    );
  }
  for (const note of data.invoices || []) {
    if (!note.creditOf) continue;
    const used = customerUsed.get(note.id) || 0;
    const total = Number(note.creditTotal) || 0;
    if (used > total) {
      issues.push({
        level: 'error',
        code: 'credit',
        entity: 'invoice',
        id: note.number || note.id,
        message: `${note.number || note.id} has ${used} applied against ${total} of credit`,
      });
    }
  }

  // Supplier credit: same rule, and a credit paid out in cash cannot also be
  // applied to a bill.
  const supplierUsed = new Map();
  for (const payment of data.billPayments || []) {
    if (!payment.creditBillId || payment.deleted) continue;
    supplierUsed.set(
      payment.creditBillId,
      (supplierUsed.get(payment.creditBillId) || 0) + Math.abs(Number(payment.amount) || 0),
    );
  }
  for (const credit of data.bills || []) {
    if (!credit.creditOf) continue;
    const used = supplierUsed.get(credit.id) || 0;
    const total = Number(credit.creditTotal) || 0;
    if (used > total) {
      issues.push({
        level: 'error',
        code: 'credit',
        entity: 'bill',
        id: credit.number || credit.id,
        message: `${credit.number || credit.id} has ${used} applied against ${total} of supplier credit`,
      });
    }
    if (credit.transactionId && used > 0) {
      issues.push({
        level: 'error',
        code: 'credit',
        entity: 'bill',
        id: credit.number || credit.id,
        message: `${credit.number || credit.id} was refunded in cash and also applied to a bill`,
      });
    }
    if (credit.transactionId) {
      const tx = (data.transactions || []).find((row) => row.id === credit.transactionId && !row.deleted);
      if (!tx || !hasTag(tx.notes, TX_TAG.SUPPLIER_RETURN)) {
        issues.push({
          level: 'warn',
          code: 'register',
          entity: 'bill',
          id: credit.number || credit.id,
          message: `${credit.number || credit.id} has no supplier-return register row`,
        });
      }
    }
  }

  const errors = issues.filter((issue) => issue.level === 'error');
  return {
    ok: errors.length === 0,
    errors,
    warnings: issues.filter((issue) => issue.level === 'warn'),
    issues,
  };
}

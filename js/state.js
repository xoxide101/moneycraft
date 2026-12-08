// In-memory snapshot of everything, loaded from IndexedDB on each refresh.
// Views read this synchronously; they never touch IndexedDB directly.

import * as store from './store.js';
import { rowFormatProblem } from './lib.js';
import { SERIES } from './codes.js';
import { ensurePersistence } from './storage.js';

const commitListeners = new Set();
export function onCommit(fn) {
  commitListeners.add(fn);
  return () => commitListeners.delete(fn);
}
function notifyCommit(event) {
  for (const fn of commitListeners) {
    try {
      fn(event);
    } catch {
      /* listener error never blocks state persistence */
    }
  }
}

export const data = {
  accounts: [],
  categories: [],
  transactions: [],
  budgets: [],
  plans: [],
  recurring: [],
  clients: [],
  projects: [],
  estimates: [],
  estimateLines: [],
  bills: [],
  billLines: [],
  billPayments: [],
  purchaseOrders: [],
  invoices: [],
  invoiceLines: [],
  payments: [],
  products: [],
  stockMovements: [],
  recurringLines: [],
  purchaseOrderLines: [],
  attachments: [],
  staff: [],
  reconciliations: [],
  trash: [],
};

export async function load() {
  const trash = [];

  await Promise.all(
    Object.entries(store.ENTITY_STORE).map(async ([entity, storeName]) => {
      const rows = await store.getAll(storeName);
      data[storeName] = rows.filter((row) => !row.deleted);
      for (const row of rows) {
        if (row.deleted) trash.push({ entity, row });
      }
    }),
  );

  trash.sort((a, b) => String(b.row.updatedAt).localeCompare(String(a.row.updatedAt)));
  data.trash = trash;
  return data;
}

/**
 * Create or update several rows in one browser transaction, then update the
 * in-memory snapshot. A sale or a restore therefore lands whole or not at all,
 * even if the tab closes in the middle. Pass `activity: false` for bulk writes
 * that will record one summary entry instead of thousands of field diffs.
 */
export async function commitMany(entries, { activity = true, history = true } = {}) {
  if (!entries || !entries.length) return [];
  void ensurePersistence();

  const prepared = entries.map((entry) => {
    const storeName = store.ENTITY_STORE[entry.entity];
    const existing = storeName
      ? (data[storeName] || []).find((item) => item.id === entry.row?.id) || null
      : null;
    return { ...entry, before: entry.before ?? existing };
  });

  // Every date is a real YYYY-MM-DD, every budget month is YYYY-MM and every
  // tax rate is whole basis points in range. A missing check in a view stops
  // here rather than writing a value the rest of the app cannot read.
  for (const entry of prepared) {
    const problem = rowFormatProblem(entry.row);
    if (problem) throw new Error(`${problem} Nothing was saved.`);
  }

  const saved = await store.saveMany(
    prepared.map(({ entity, row, type }) => ({ entity, row, type })),
  );

  saved.forEach((row, index) => {
    const storeName = store.ENTITY_STORE[prepared[index].entity];
    const rows = data[storeName] || (data[storeName] = []);
    if (row.deleted) {
      data[storeName] = rows.filter((item) => item.id !== row.id);
      return;
    }
    const at = rows.findIndex((item) => item.id === row.id);
    if (at >= 0) rows[at] = row;
    else rows.push(row);
  });

  if (activity) {
    const records = prepared.map((entry, index) => ({
      entity: entry.entity,
      entityId: saved[index].id,
      action: entry.type ?? (entry.row?.rev ? 'update' : 'create'),
      summary: saved[index].number || saved[index].name || saved[index].description || '',
      before: entry.before,
      after: saved[index],
    }));
    void store.recordActivity(records);
  }

  if (history) {
    notifyCommit({
      changes: prepared.map((entry, index) => ({
        entity: entry.entity,
        before: entry.before ? JSON.parse(JSON.stringify(entry.before)) : null,
        after: saved[index] ? JSON.parse(JSON.stringify(saved[index])) : null,
      })),
    });
  }

  return saved;
}

/** Create or update one row locally, queue it, and refresh the snapshot. */
export async function commit(entity, row, type) {
  const [saved] = await commitMany([{ entity, row, type }]);
  return saved;
}

/** Soft-delete one row locally, queue it, and refresh the snapshot. */
export async function discard(entity, row, { history = true } = {}) {
  const storeName = store.ENTITY_STORE[entity];
  const before = JSON.parse(JSON.stringify(row));
  await store.removeEntity(entity, row);
  data[storeName] = (data[storeName] || []).filter((item) => item.id !== row.id);
  void store.recordActivity([
    {
      entity,
      entityId: row.id,
      action: 'delete',
      summary: before.number || before.name || before.description || '',
      before,
      after: null,
    },
  ]);
  if (history) {
    notifyCommit({
      changes: [{ entity, before, after: { ...before, deleted: true } }],
    });
  }
}

export function byId(rows, id) {
  return rows.find((row) => row.id === id) ?? null;
}

export function categoryName(id) {
  const category = byId(data.categories, id);
  return category ? category.name : 'Uncategorised';
}

export function clientName(id) {
  const client = byId(data.clients, id);
  return client ? client.name : '';
}

/** The same record is a client on an invoice and a vendor on a payment. */
export const contactName = clientName;

export function accountLabel(id) {
  const account = byId(data.accounts, id);
  return account ? account.name : '—';
}

/** One number series, reserved before a write so two refunds never collide. */
const reserved = new Map();

const SERIES_KEY = 'moneycraft.series.';

function sharedHighest(prefix) {
  try {
    return Number(localStorage.getItem(SERIES_KEY + prefix)) || 0;
  } catch {
    return 0;
  }
}

function rememberHighest(prefix, value) {
  try {
    localStorage.setItem(SERIES_KEY + prefix, String(value));
  } catch {
    /* private mode: numbers stay unique within this tab from the rows alone */
  }
}

function allocate(rows, prefix, { reserve = false } = {}) {
  const year = new Date().getFullYear();
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  // A second tab has its own in-memory rows, so a shared counter keeps two tabs
  // from handing out the same number for the same day's documents.
  let highest = Math.max(reserved.get(prefix) || 0, sharedHighest(prefix));
  for (const row of rows) {
    const match = pattern.exec(row.number || '');
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  const next = highest + 1;
  if (reserve) reserved.set(prefix, next);
  rememberHighest(prefix, next);
  return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
}

/** Next invoice number in the INV-YYYY-NNNN series, based on local invoices. */
export function nextInvoiceNumber() {
  return allocate(data.invoices, SERIES.INVOICE);
}

/** Next supplementary invoice number in the SUP-YYYY-NNNN series. */
export function nextSupplementNumber() {
  return allocate(data.invoices, SERIES.SUPPLEMENT);
}

/** Next credit note number in the CN-YYYY-NNNN series. */
export function nextCreditNoteNumber() {
  return allocate(data.invoices, SERIES.CREDIT_NOTE, { reserve: true });
}

/** Next supplier credit note in the BCN-YYYY-NNNN series. */
export function nextSupplierCreditNumber() {
  return allocate(data.bills, SERIES.SUPPLIER_CREDIT, { reserve: true });
}

/** Next estimate number in the EST-YYYY-NNNN series. */
export function nextEstimateNumber() {
  return allocate(data.estimates, SERIES.ESTIMATE);
}

/** Next vendor bill number in the BILL-YYYY-NNNN series. */
export function nextBillNumber() {
  return allocate(data.bills, SERIES.BILL);
}

/** Next purchase order number in the PO-YYYY-NNNN series. */
export function nextPurchaseOrderNumber() {
  return allocate(data.purchaseOrders, SERIES.PURCHASE_ORDER);
}

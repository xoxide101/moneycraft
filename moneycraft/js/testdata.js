// Importing and clearing the bundled test company.
//
// All of the dataset lives in test-data.json at the site root: ordinary rows,
// the identities it uses, and the date it was built (`asOf`). Importing shifts
// every date by whole days so a file written months ago still has today's till
// sales, this month's budget and an overdue invoice that is still overdue.
// Nothing about the rows is generated in the browser.
//
// Clearing removes exactly the ids listed in the JSON, so anything added after
// the import stays. Both actions leave MariaDB alone: they work on the browser
// copy, and with sync on the changes queue like any other edit.

import { daysBetween, todayISO, uid } from './lib.js';
import { getIdentities, removeIdentity, saveIdentity, setActiveIdentityId } from './config.js';
import { restoreBackup } from './backup.js';
import * as state from './state.js';
import * as store from './store.js';

export const TEST_DATA_URL = './test-data.json';
export const TEST_DATA_APP = 'moneycraft-test-data';

const DAY_FIELDS = new Set([
  'date',
  'issueDate',
  'dueDate',
  'paidDate',
  'nextDate',
  'startDate',
  'expiryDate',
  'expectedDate',
  'refundedAt',
  'lastPaidOn',
]);
const MONTH_FIELDS = new Set(['month']);
const STAMP_FIELDS = new Set(['createdAt', 'updatedAt']);

function pad(value) {
  return String(value).padStart(2, '0');
}

function shiftDay(iso, days) {
  const [year, month, day] = String(iso).split('-').map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shiftMonth(month, days) {
  return shiftDay(`${month}-01`, days).slice(0, 7);
}

function shiftStamp(value, days) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

function shiftRow(row, days) {
  const out = { ...row };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value !== 'string') continue;
    if (DAY_FIELDS.has(key) && /^\d{4}-\d{2}-\d{2}$/.test(value)) out[key] = shiftDay(value, days);
    else if (MONTH_FIELDS.has(key) && /^\d{4}-\d{2}$/.test(value)) out[key] = shiftMonth(value, days);
    else if (STAMP_FIELDS.has(key)) out[key] = shiftStamp(value, days);
  }
  return out;
}

/** Parse and sanity-check test-data.json text. */
export function readTestData(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (parsed?.app !== TEST_DATA_APP || parsed.version !== 1 || typeof parsed.data !== 'object' || parsed.data === null) {
    throw new Error('That is not a Moneycraft test-data file.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(parsed.asOf || ''))) {
    throw new Error('Test data is missing its asOf date.');
  }
  if (!Array.isArray(parsed.identities)) {
    throw new Error('Test data is missing its identities.');
  }
  const knownStores = new Set(Object.values(store.ENTITY_STORE));
  for (const [name, rows] of Object.entries(parsed.data)) {
    if (!knownStores.has(name)) throw new Error(`Test data has an unknown section "${name}".`);
    if (!Array.isArray(rows)) throw new Error(`Test data section "${name}" is not a list of rows.`);
  }
  return parsed;
}

/** The same dataset with every date moved so `asOf` becomes `anchor`. */
export function rebaseTestData(payload, anchor = todayISO()) {
  const days = daysBetween(payload.asOf, anchor);
  const data = {};
  for (const [name, rows] of Object.entries(payload.data)) {
    data[name] = rows.map((row) => shiftRow(row, days));
  }
  return {
    ...payload,
    asOf: anchor,
    identities: payload.identities.map((row) => ({ ...row })),
    data,
  };
}

/** store name -> Set of row ids, for clearing exactly what was imported. */
export function testDataIds(payload) {
  const ids = new Map();
  for (const [name, rows] of Object.entries(payload.data)) {
    ids.set(
      name,
      new Set(rows.filter((row) => row && !row.deleted).map((row) => row.id)),
    );
  }
  return ids;
}

/** Fetch the bundled dataset without letting the browser serve a cached copy. */
export async function fetchTestData(url = TEST_DATA_URL) {
  let response;
  try {
    response = await fetch(url, { cache: 'no-store' });
  } catch {
    throw new Error(
      'test-data.json could not be fetched. Serve the site over http:// (the Node server or a static server), not file://.',
    );
  }
  if (!response.ok) {
    throw new Error(`test-data.json was not found (HTTP ${response.status}). Keep it at the site root.`);
  }
  return readTestData(await response.text());
}

/**
 * Replace this browser's copy with the test company. Dates are rebased to
 * today, identities are installed, and every row is queued like a normal edit.
 */
export async function importTestData(payload) {
  const parsed = typeof payload === 'string' ? readTestData(payload) : payload;
  const rebased = rebaseTestData(parsed);

  await store.resetLocal();
  await state.load();

  const testIdentityIds = new Set(rebased.identities.map((row) => row.id));
  const existing = getIdentities().map((row) => row.id);
  for (const identity of rebased.identities) saveIdentity(identity);
  for (const id of existing) if (!testIdentityIds.has(id)) removeIdentity(id);
  const active = rebased.identities[0]?.id;
  if (active) setActiveIdentityId(active);

  const result = await restoreBackup({
    app: 'moneycraft',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: rebased.data,
  });
  await state.load();

  return {
    restored: result.restored,
    skipped: result.skipped,
    asOf: rebased.asOf,
    rows: Object.values(rebased.data).reduce((total, rows) => total + rows.length, 0),
  };
}

/**
 * Remove the rows listed in the dataset (and its identities) by id. Rows the
 * user added after importing are left alone.
 */
export async function clearTestData(payload) {
  const ids = testDataIds(payload);
  let removed = 0;

  for (const [name, rowIds] of ids) {
    const entity = store.entityForStore(name);
    if (!entity || !rowIds.size) continue;
    const rows = await store.getAll(name);
    for (const row of rows) {
      if (row.deleted || !rowIds.has(row.id)) continue;
      await state.discard(entity, row);
      removed += 1;
    }
  }

  const testIdentities = new Set((payload.identities || []).map((row) => row.id));
  const existingList = getIdentities();
  // identities are never allowed to reach zero, so when the test identities are
  // all you have, put a clean default in place before removing them.
  if (existingList.length && existingList.every((row) => testIdentities.has(row.id))) {
    saveIdentity({
      id: uid(),
      label: 'Default',
      name: 'Your business name',
      terms: 'Payment due within 30 days.',
    });
  }
  let identitiesRemoved = 0;
  const existing = new Set(getIdentities().map((row) => row.id));
  for (const id of testIdentities) {
    if (!existing.has(id)) continue;
    removeIdentity(id);
    identitiesRemoved += 1;
  }

  await state.load();
  return { removed, identitiesRemoved };
}

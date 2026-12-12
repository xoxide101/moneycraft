// IndexedDB cache: one object store per entity, plus the outbox, local activity
// and attachment bytes.
//
// The browser is the read cache; MariaDB is the source of truth when a server
// is connected. Every local edit is written here immediately and, when a server
// may exist, queued as an operation, so the UI never waits on the network.
// Browser-only mode skips the queue entirely: there is nothing to send, and an
// outbox that never drains only grows.

import { uid } from './lib.js';
import { getConnection } from './connection.js';
import { announceChange } from './tabs.js';
import { changeDetail } from './activity.js';

export const ENTITY_STORE = {
  account: 'accounts',
  category: 'categories',
  transaction: 'transactions',
  budget: 'budgets',
  plan: 'plans',
  recurring: 'recurring',
  client: 'clients',
  project: 'projects',
  estimate: 'estimates',
  estimateLine: 'estimateLines',
  bill: 'bills',
  billLine: 'billLines',
  billPayment: 'billPayments',
  purchaseOrder: 'purchaseOrders',
  invoice: 'invoices',
  invoiceLine: 'invoiceLines',
  payment: 'payments',
  product: 'products',
  stockMovement: 'stockMovements',
  recurringLine: 'recurringLines',
  purchaseOrderLine: 'purchaseOrderLines',
  attachment: 'attachments',
  staff: 'staff',
  reconciliation: 'reconciliations',
};

const META_FIELDS = new Set(['id', 'rev', 'createdAt', 'updatedAt', 'deleted']);

/** Local activity is capped; the oldest entries are dropped first. */
export const ACTIVITY_LIMIT = 2000;
const ACTIVITY_WRITES_KEY = 'activityWrites';
const ACTOR_NAME_KEY = 'moneycraft.staff.activeName';

export function entityForStore(storeName) {
  return Object.keys(ENTITY_STORE).find((entity) => ENTITY_STORE[entity] === storeName) ?? null;
}

const DB_NAME = 'moneycraft';
// v10 adds the plans store for scheduled bills and installments.
const DB_VERSION = 10;

let dbPromise = null;

/** Turn a DOMException into a message that tells the user what to do. */
export function storageError(err, what = 'This change') {
  if (err?.name === 'QuotaExceededError' || err?.code === 22 || err?.inner?.name === 'QuotaExceededError') {
    return new Error(
      `${what} could not be saved: browser storage is full. Download a backup from Settings, then delete old snapshots or large attachments in Office.`,
    );
  }
  if (err?.name === 'InvalidStateError') {
    return new Error(
      'This browser is not allowing local storage. Turn off private browsing (or allow site data) and reload.',
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      dbPromise = null;
      reject(storageError(err));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of Object.values(ENTITY_STORE)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox'))
        db.createObjectStore('outbox', { keyPath: 'opId' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('attachmentFiles'))
        db.createObjectStore('attachmentFiles', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('changes'))
        db.createObjectStore('changes', { keyPath: 'id' });
    };
    request.onblocked = () => {
      // Another tab is holding an older version open. Without this the upgrade
      // would hang forever and the app would look empty.
      dbPromise = null;
      reject(
        new Error(
          'Another Moneycraft tab is using an older version of the browser database. Close the other tabs, then reload this page.',
        ),
      );
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer tab wants to upgrade: let go so it can, and reopen next time.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(storageError(request.error, 'The browser database'));
    };
  });
  return dbPromise;
}

function asPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Whether a write should also be queued for a server. */
export function shouldQueue() {
  try {
    return getConnection().mode !== 'local';
  } catch {
    return true;
  }
}

export async function getAll(storeName) {
  const db = await openDb();
  return asPromise(db.transaction(storeName).objectStore(storeName).getAll());
}

export async function getRecord(storeName, id) {
  const db = await openDb();
  return asPromise(db.transaction(storeName).objectStore(storeName).get(id));
}

export async function putMany(storeName, rows) {
  if (!rows || !rows.length) return;
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const row of rows) store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    throw storageError(err, `${rows.length} row${rows.length === 1 ? '' : 's'}`);
  }
}

function prepare(entity, row, type) {
  const storeName = ENTITY_STORE[entity];
  if (!storeName) throw new Error(`unknown entity ${entity}`);
  if (!row || !row.id) throw new Error(`a ${entity} row needs an id`);
  const now = new Date().toISOString();
  const stored = { ...row, updatedAt: now, deleted: row.deleted ?? false };
  return {
    entity,
    storeName,
    row: stored,
    op: {
      opId: uid(),
      entity,
      type: type ?? (stored.rev ? 'update' : 'create'),
      entityId: stored.id,
      payload: payloadOf(stored),
      queuedAt: now,
    },
  };
}

/**
 * Write several rows across several stores in one IndexedDB transaction, so a
 * sale (invoice + lines + payment + register row + stock) is all there or not
 * there at all. Rows are written first, then queued in the same transaction.
 */
export async function saveMany(entries) {
  if (!entries || !entries.length) return [];
  const prepared = entries.map((entry) => prepare(entry.entity, entry.row, entry.type));
  const queue = shouldQueue();
  const stores = [...new Set([...prepared.map((entry) => entry.storeName), ...(queue ? ['outbox'] : [])])];
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      for (const entry of prepared) tx.objectStore(entry.storeName).put(entry.row);
      if (queue) {
        const outbox = tx.objectStore('outbox');
        for (const entry of prepared) outbox.add(entry.op);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    throw storageError(err, 'These changes');
  }
  announceChange();
  return prepared.map((entry) => entry.row);
}

/** Persist one row locally and, when a server may exist, queue it. */
export async function saveEntity(entity, row, type = 'update') {
  const [saved] = await saveMany([{ entity, row, type }]);
  return saved;
}

/** Soft delete: the row stays as a tombstone so other devices learn about it. */
export async function removeEntity(entity, row) {
  const storeName = ENTITY_STORE[entity];
  if (!storeName) throw new Error(`unknown entity ${entity}`);
  const now = new Date().toISOString();
  const stored = { ...row, deleted: true, updatedAt: now };
  const queue = shouldQueue();
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(queue ? [storeName, 'outbox'] : [storeName], 'readwrite');
      tx.objectStore(storeName).put(stored);
      if (queue) {
        tx.objectStore('outbox').add({
          opId: uid(),
          entity,
          type: 'delete',
          entityId: row.id,
          payload: {},
          queuedAt: now,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    throw storageError(err, 'That deletion');
  }
  announceChange();
  return stored;
}

/**
 * Queue every live row for upload, dropping queued operations first. Used when
 * browser-only data is switched to a server: the rows here are the truth, so a
 * fresh seed covers everything the outbox would have said.
 */
export async function queueSeed() {
  const db = await openDb();
  const entries = [];
  for (const [entity, storeName] of Object.entries(ENTITY_STORE)) {
    const rows = await asPromise(db.transaction(storeName).objectStore(storeName).getAll());
    for (const row of rows) {
      if (row.deleted) continue;
      entries.push({
        opId: uid(),
        entity,
        type: row.rev ? 'update' : 'create',
        entityId: row.id,
        payload: payloadOf(row),
        queuedAt: new Date().toISOString(),
      });
    }
  }
  await new Promise((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite');
    const outbox = tx.objectStore('outbox');
    outbox.clear();
    for (const entry of entries) outbox.add(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return entries.length;
}

export async function enqueue(op) {
  const db = await openDb();
  await asPromise(db.transaction('outbox', 'readwrite').objectStore('outbox').add(op));
}

/**
 * What this browser holds right now: live rows, the stores with any rows, and
 * operations still waiting for a server. The connection card uses it to test
 * browser-only storage and to say how much a switch to a server would queue.
 */
export async function localRowCounts() {
  const db = await openDb();
  const byStore = {};
  let rows = 0;
  for (const storeName of Object.values(ENTITY_STORE)) {
    const all = await asPromise(db.transaction(storeName).objectStore(storeName).getAll());
    const live = all.filter((row) => !row.deleted).length;
    if (live) byStore[storeName] = live;
    rows += live;
  }
  const queued = (await asPromise(db.transaction('outbox').objectStore('outbox').getAll())).length;
  return { rows, queued, stores: Object.keys(byStore).length, byStore };
}

export async function pendingOps() {
  const db = await openDb();
  const rows = await asPromise(db.transaction('outbox').objectStore('outbox').getAll());
  return rows.sort((a, b) => String(a.queuedAt).localeCompare(String(b.queuedAt)));
}

export async function clearOps(opIds) {
  if (!opIds.length) return;
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    for (const id of opIds) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMeta(key, fallback = null) {
  const db = await openDb();
  const row = await asPromise(db.transaction('meta').objectStore('meta').get(key));
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  const db = await openDb();
  await asPromise(db.transaction('meta', 'readwrite').objectStore('meta').put({ key, value }));
}

export function payloadOf(row) {
  const payload = {};
  for (const [key, value] of Object.entries(row)) {
    if (!META_FIELDS.has(key)) payload[key] = value;
  }
  return payload;
}

/* ---------------------------------------------------- attachment bytes */

/** Keep a receipt's bytes beside the row, not inside it. */
export async function putAttachmentFile(id, blob) {
  const db = await openDb();
  try {
    await asPromise(
      db.transaction('attachmentFiles', 'readwrite').objectStore('attachmentFiles').put({
        id,
        blob,
        size: Number(blob?.size) || 0,
        type: blob?.type || '',
      }),
    );
  } catch (err) {
    throw storageError(err, `Attachment ${id.slice(0, 8)}`);
  }
}

export async function getAttachmentFile(id) {
  const db = await openDb();
  const row = await asPromise(
    db.transaction('attachmentFiles').objectStore('attachmentFiles').get(id),
  );
  return row?.blob ?? null;
}

export async function deleteAttachmentFile(id) {
  const db = await openDb();
  await asPromise(db.transaction('attachmentFiles', 'readwrite').objectStore('attachmentFiles').delete(id));
}

/* ----------------------------------------------------- local activity */

function actorName() {
  try {
    return localStorage.getItem(ACTOR_NAME_KEY) || 'Owner';
  } catch {
    return 'Owner';
  }
}

/**
 * A compact local history for browser-only users, who have no server audit
 * trail. Entries are capped so this can never grow without bound.
 */
export async function recordActivity(entries) {
  if (!entries || !entries.length) return;
  const db = await openDb();
  const now = new Date().toISOString();
  const actor = actorName();
  const rows = entries.map((entry) => ({
    id: uid(),
    at: now,
    actor,
    entity: entry.entity,
    entityId: entry.entityId || '',
    action: entry.action || 'update',
    summary: String(entry.summary || '').slice(0, 300),
    detail:
      entry.detail !== undefined
        ? entry.detail
        : changeDetail(entry.before, entry.after),
  }));
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('changes', 'readwrite');
      const store = tx.objectStore('changes');
      for (const row of rows) store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const writes = Number(await getMeta(ACTIVITY_WRITES_KEY, 0)) + rows.length;
    if (writes > ACTIVITY_LIMIT * 0.75) {
      await pruneActivity();
      await setMeta(ACTIVITY_WRITES_KEY, 0);
    } else {
      await setMeta(ACTIVITY_WRITES_KEY, writes);
    }
  } catch {
    // History is a convenience; never fail a save because of it.
  }
}

async function pruneActivity() {
  const rows = await getAll('changes');
  if (rows.length <= ACTIVITY_LIMIT) return;
  const excess = rows
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .slice(0, rows.length - ACTIVITY_LIMIT);
  if (!excess.length) return;
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('changes', 'readwrite');
    const store = tx.objectStore('changes');
    for (const row of excess) store.delete(row.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Newest local activity first. */
export async function recentActivity(limit = 200) {
  const rows = await getAll('changes');
  rows.sort(
    (a, b) => String(b.at).localeCompare(String(a.at)) || String(b.id).localeCompare(String(a.id)),
  );
  return rows.slice(0, Math.max(1, limit));
}

export async function clearActivity() {
  const db = await openDb();
  await asPromise(db.transaction('changes', 'readwrite').objectStore('changes').clear());
}

/** Wipes the browser copy only. MariaDB is untouched. */
export async function resetLocal() {
  const db = await openDb();
  const names = [
    ...Object.values(ENTITY_STORE),
    'outbox',
    'meta',
    'attachmentFiles',
    'changes',
  ];
  await new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) tx.objectStore(name).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

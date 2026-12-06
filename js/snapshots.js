// In-browser snapshots, kept in their own IndexedDB database so clearing the
// live cache (moneycraft) never clears the backups. A snapshot is exactly the
// same JSON shape as a downloaded backup, restored through backup.restoreBackup.

import { buildBackup, deletedAfter, restoreBackup } from './backup.js';
import * as state from './state.js';
import { download, uid } from './lib.js';

const DB_NAME = 'moneycraft-backups';
const DB_VERSION = 1;
const STORE = 'snapshots';
const META = 'meta';
const MAX_SNAPSHOTS = 8;
const LAST_DAY_KEY = 'lastDailySnapshot';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META)) {
        db.createObjectStore(META, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function asPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function messageFor(err) {
  if (err?.name === 'QuotaExceededError' || err?.code === 22) {
    return new Error(
      'Backup storage is full. Download and delete older snapshots, then try again.',
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

async function allSnapshots() {
  const db = await openDb();
  const rows = await asPromise(db.transaction(STORE).objectStore(STORE).getAll());
  return rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

async function putSnapshot(row) {
  const db = await openDb();
  await asPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).put(row));
}

async function deleteRow(id) {
  const db = await openDb();
  await asPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id));
}

async function getMeta(key, fallback = null) {
  const db = await openDb();
  const row = await asPromise(
    db.transaction(META).objectStore(META).get(key),
  );
  return row ? row.value : fallback;
}

async function setMeta(key, value) {
  const db = await openDb();
  await asPromise(
    db.transaction(META, 'readwrite').objectStore(META).put({ key, value }),
  );
}

/** Metadata only, newest first. Payloads can be large, so leave them out. */
export async function listSnapshots() {
  try {
    const rows = await allSnapshots();
    return rows.map((row) => ({
      id: row.id,
      at: row.at,
      label: row.label || 'Snapshot',
      rows: Number(row.rows) || 0,
      bytes: Number(row.bytes) || 0,
    }));
  } catch {
    return [];
  }
}

/** Capture every live row now. Keeps the newest 8 snapshots. */
export async function snapshotNow(label = 'Manual snapshot') {
  try {
    // Snapshots stay small: attachment bytes live in their own store and are
    // only included in a downloaded backup.
    const payload = await buildBackup({ includeFiles: false });
    const text = JSON.stringify(payload);
    const rows = Object.values(payload.data).reduce(
      (total, list) => total + (Array.isArray(list) ? list.length : 0),
      0,
    );
    const existing = await allSnapshots();
    const row = {
      id: uid(),
      at: new Date().toISOString(),
      label: String(label || 'Snapshot').slice(0, 120),
      rows,
      bytes: text.length,
      payload,
    };
    await putSnapshot(row);

    for (const old of existing.slice(MAX_SNAPSHOTS - 1)) {
      await deleteRow(old.id);
    }
    return { ...row, payload: undefined };
  } catch (err) {
    throw messageFor(err);
  }
}

/** One automatic snapshot per calendar day. Safe to call on every startup. */
export async function ensureDailySnapshot(today = new Date().toISOString().slice(0, 10)) {
  try {
    const last = await getMeta(LAST_DAY_KEY, '');
    if (last === today) return null;
    const saved = await snapshotNow(`Automatic · ${today}`);
    await setMeta(LAST_DAY_KEY, today);
    return saved;
  } catch {
    // Automatic snapshots must never stop the app from opening.
    return null;
  }
}

export async function getSnapshot(id) {
  const db = await openDb();
  return asPromise(db.transaction(STORE).objectStore(STORE).get(id));
}

export async function lastBackup() {
  const rows = await listSnapshots();
  return rows[0] || null;
}

export async function restoreSnapshot(id) {
  const snapshot = await getSnapshot(id);
  if (!snapshot?.payload) throw new Error('That snapshot is missing its data.');
  // Read the current rows first, so the trash holds every deletion made since
  // the view last painted. Anything deleted after this snapshot was taken then
  // stays deleted: a restore must not undo the user's deletions.
  await state.load();
  return restoreBackup(snapshot.payload, {
    keepDeleted: deletedAfter(state.data.trash, snapshot.at),
  });
}

export async function deleteSnapshot(id) {
  await deleteRow(id);
}

/** Download a snapshot in the same format as Settings → Download backup. */
export function downloadSnapshot(snapshot) {
  if (!snapshot?.payload) throw new Error('That snapshot has no data to download.');
  download(
    `moneycraft-snapshot-${String(snapshot.at || '').slice(0, 10)}-${snapshot.id.slice(0, 8)}.json`,
    `${JSON.stringify(snapshot.payload, null, 2)}\n`,
    'application/json',
  );
}

/** Download the newest snapshot, or return null when there is none. */
export async function downloadLatestSnapshot() {
  const row = await allSnapshots();
  if (!row.length) return null;
  downloadSnapshot(row[0]);
  return row[0];
}

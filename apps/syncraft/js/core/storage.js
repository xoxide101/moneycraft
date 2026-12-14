// Syncraft Core: the old copy of the work, in IndexedDB.
//
// The SQL database in sql-store.js holds the work now. This file keeps the copy
// from build 99 and older, so an older browser moves its work across once.
// After that move the row is cleared, and the room comes back.
//
// The database is named after this app. Another app on the same web address
// has its own database, so it cannot read or change these notes.

const DB_NAME = 'syncraft-db';
const DB_VERSION = 1;
const STORE_WORKSPACE = 'workspace';
const ROW_KEY = 'current';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORKSPACE)) {
          db.createObjectStore(STORE_WORKSPACE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function saveToIDB(doc) {
  const db = await openDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORKSPACE, 'readwrite');
      tx.objectStore(STORE_WORKSPACE).put({
        key: ROW_KEY,
        savedAt: Number(doc.savedAt) || Date.now(),
        doc,
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (e) {
      resolve(false);
    }
  });
}

// Drop the old copy. The SQL database holds the work now, so this room comes
// back to the browser.
export async function clearIDB() {
  const db = await openDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORKSPACE, 'readwrite');
      tx.objectStore(STORE_WORKSPACE).delete(ROW_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (e) {
      resolve(false);
    }
  });
}

// Returns { doc, savedAt } or null. A new browser gets an empty database.
export async function loadFromIDB() {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORKSPACE, 'readonly');
      const req = tx.objectStore(STORE_WORKSPACE).get(ROW_KEY);
      req.onsuccess = () => {
        const row = req.result;
        if (!row || !row.doc) {
          resolve(null);
          return;
        }
        resolve({ doc: row.doc, savedAt: Number(row.savedAt) || 0 });
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

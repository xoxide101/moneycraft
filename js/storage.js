// Browser storage durability: ask the browser to keep the data, report how
// much room is used, and remember when the last backup file was downloaded.

import * as store from './store.js';

const EXPORT_KEY = 'lastExportAt';
const EXPORT_ROWS_KEY = 'lastExportRows';

let persistenceAsked = false;

/**
 * Ask for persistent storage, which stops the browser from evicting the
 * database under pressure. Chrome grants this silently for engaged sites; a
 * browser that refuses still works, it is just easier to lose. Called on the
 * first save and from Office.
 */
export async function ensurePersistence({ force = false } = {}) {
  if (persistenceAsked && !force) return null;
  persistenceAsked = true;
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return { supported: false, persisted: false };
    }
    if (await navigator.storage.persisted?.()) {
      return { supported: true, persisted: true };
    }
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: Boolean(granted) };
  } catch {
    return { supported: false, persisted: false };
  }
}

/** Usage and quota in bytes, plus whether the browser promised to keep it. */
export async function storageInfo() {
  const info = { supported: false, usage: 0, quota: 0, persisted: null };
  if (typeof navigator === 'undefined' || !navigator.storage) return info;
  info.supported = true;
  try {
    const estimate = await navigator.storage.estimate?.();
    info.usage = Number(estimate?.usage) || 0;
    info.quota = Number(estimate?.quota) || 0;
  } catch {
    /* some browsers refuse the estimate; the rest still works */
  }
  try {
    info.persisted = navigator.storage.persisted
      ? Boolean(await navigator.storage.persisted())
      : null;
  } catch {
    info.persisted = null;
  }
  return info;
}

/** Record that a full backup file left this browser. */
export async function noteExported(rows) {
  try {
    await store.setMeta(EXPORT_KEY, new Date().toISOString());
    await store.setMeta(EXPORT_ROWS_KEY, Number(rows) || 0);
  } catch {
    /* the download already happened; the reminder is a convenience */
  }
}

export async function exportStatus() {
  try {
    return {
      at: (await store.getMeta(EXPORT_KEY, '')) || '',
      rows: Number(await store.getMeta(EXPORT_ROWS_KEY, 0)) || 0,
    };
  } catch {
    return { at: '', rows: 0 };
  }
}

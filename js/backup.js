// Full backup and restore of the browser copy.
//
// The JSON file holds every live row, so it can be restored into this browser
// or another one. A downloaded backup also carries attachment bytes; automatic
// snapshots leave them out to stay small. Restoring queues each row for the
// server when one may exist, so a backup is also a way to move data into MariaDB.

import { download, toCsv } from './lib.js';
import * as state from './state.js';
import {
  entityForStore,
  getAttachmentFile,
  putAttachmentFile,
  recordActivity,
} from './store.js';
import { noteExported } from './storage.js';

export const RESTORE_ORDER = [
  'accounts',
  'categories',
  'clients',
  'projects',
  'products',
  'stockMovements',
  'estimates',
  'estimateLines',
  'bills',
  'billLines',
  'billPayments',
  'purchaseOrders',
  'invoices',
  'invoiceLines',
  'transactions',
  'budgets',
  'plans',
  'recurring',
  'recurringLines',
  'purchaseOrderLines',
  'attachments',
  'staff',
  'reconciliations',
  'payments',
];

export const BACKUP_VERSION = 2;

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    if (!blob || typeof FileReader === 'undefined') {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(url) {
  const response = await fetch(url);
  return response.blob();
}

/**
 * Every live row. `includeFiles` embeds attachment bytes as data URLs (for a
 * downloaded backup); snapshots pass false and keep only attachment metadata.
 */
export async function buildBackup({ includeFiles = true } = {}) {
  const data = Object.fromEntries(RESTORE_ORDER.map((name) => [name, state.data[name] || []]));
  if (includeFiles && (state.data.attachments || []).length) {
    const attachments = [];
    for (const row of state.data.attachments || []) {
      const copy = { ...row };
      if (!copy.content) {
        try {
          const blob = await getAttachmentFile(row.id);
          if (blob) copy.content = await blobToDataUrl(blob);
        } catch {
          /* a missing file must not stop the backup */
        }
      }
      attachments.push(copy);
    }
    data.attachments = attachments;
  }
  return {
    app: 'moneycraft',
    version: BACKUP_VERSION,
    includesFiles: Boolean(includeFiles),
    exportedAt: new Date().toISOString(),
    counts: Object.fromEntries(RESTORE_ORDER.map((name) => [name, (data[name] || []).length])),
    data,
  };
}

export async function downloadBackup() {
  const payload = await buildBackup();
  const rows = Object.values(payload.counts).reduce((total, count) => total + count, 0);
  download(
    `moneycraft-backup-${payload.exportedAt.slice(0, 10)}.json`,
    JSON.stringify(payload, null, 2),
    'application/json',
  );
  await noteExported(rows);
  return payload;
}

export function downloadCsvBundle() {
  const rows = [
    ['account', 'date', 'payee', 'notes', 'category', 'project', 'amount', 'cleared'],
    ...state.data.transactions.map((tx) => [
      state.accountLabel(tx.accountId),
      tx.date,
      tx.payee || '',
      tx.notes || '',
      state.categoryName(tx.categoryId),
      state.byId(state.data.projects, tx.projectId)?.name || '',
      (tx.amount / 100).toFixed(2),
      tx.cleared ? 'yes' : 'no',
    ]),
  ];
  download(
    `moneycraft-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}

export function readBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (parsed?.app !== 'moneycraft' || typeof parsed.data !== 'object' || parsed.data === null) {
    throw new Error('That is not a Moneycraft backup file.');
  }
  const version = Number(parsed.version) || 1;
  if (version > BACKUP_VERSION) {
    throw new Error(
      'That backup was made by a newer version of Moneycraft. Update the app before restoring it.',
    );
  }
  // A truncated file is worse than no file: refuse it rather than restore half
  // a set of books.
  if (parsed.counts && typeof parsed.counts === 'object') {
    for (const [name, count] of Object.entries(parsed.counts)) {
      const rows = parsed.data[name];
      if (Array.isArray(rows) && Number(count) !== rows.length) {
        throw new Error(
          `That backup is incomplete: it says ${count} ${name} but contains ${rows.length}.`,
        );
      }
    }
  }
  return parsed;
}

/** What a restore would do, without writing anything. */
export function previewRestore(payload) {
  const byEntity = [];
  let total = 0;
  let adding = 0;
  let replacing = 0;
  for (const storeName of RESTORE_ORDER) {
    const rows = payload?.data?.[storeName];
    if (!Array.isArray(rows) || !rows.length) continue;
    const existing = new Set((state.data[storeName] || []).map((row) => row.id));
    const replacingHere = rows.filter((row) => row && existing.has(row.id)).length;
    byEntity.push({
      store: storeName,
      rows: rows.length,
      replacing: replacingHere,
      adding: rows.length - replacingHere,
    });
    total += rows.length;
    replacing += replacingHere;
    adding += rows.length - replacingHere;
  }
  return { total, adding, replacing, byEntity };
}

/**
 * Ids of rows deleted after `at` (an ISO timestamp), given state.data.trash.
 * An older snapshot must not bring those back, or a restore quietly undoes the
 * deletions the user made since it was taken.
 */
export function deletedAfter(trash = [], at = '') {
  const taken = String(at || '');
  if (!taken) return new Set();
  return new Set(
    trash
      .filter(({ row }) => String(row?.updatedAt || '') > taken)
      .map(({ row }) => row.id),
  );
}

/**
 * Write every row back, parents first, and queue the changes for sync.
 * `keepDeleted` names rows to leave deleted instead of restoring them; a
 * snapshot passes the ids deleted after it was taken. A downloaded backup
 * passes nothing and restores exactly what the file holds.
 *
 * The rows are written in one browser transaction, so an interrupted restore
 * cannot leave half the books behind.
 */
export async function restoreBackup(payload, { keepDeleted = [] } = {}) {
  const skipped = [];
  const keep = keepDeleted instanceof Set ? keepDeleted : new Set(keepDeleted);
  const entries = [];
  const byEntity = {};

  for (const storeName of RESTORE_ORDER) {
    const entity = entityForStore(storeName);
    const rows = payload?.data?.[storeName];
    if (!entity || !Array.isArray(rows)) continue;

    for (const raw of rows) {
      if (!raw || typeof raw !== 'object' || !raw.id) {
        skipped.push(`${storeName}: entry without an id`);
        continue;
      }
      if (keep.has(raw.id)) {
        skipped.push(`${storeName}: deleted after this copy was taken`);
        continue;
      }
      let row = { ...raw, rev: raw.rev ?? 0, deleted: false };
      if (entity === 'attachment' && typeof row.content === 'string' && row.content.startsWith('data:')) {
        try {
          await putAttachmentFile(row.id, await dataUrlToBlob(row.content));
        } catch {
          skipped.push(`${storeName}: its file could not be restored`);
        }
        row = { ...row, content: '' };
      }
      entries.push({ entity, row, type: 'update' });
      byEntity[storeName] = (byEntity[storeName] || 0) + 1;
    }
  }

  if (entries.length) {
    await state.commitMany(entries, { activity: false });
    void recordActivity([
      {
        entity: 'backup',
        entityId: '',
        action: 'update',
        summary: `Restored ${entries.length} rows`,
        before: null,
        after: null,
      },
    ]);
  }

  return { restored: entries.length, skipped, byEntity };
}

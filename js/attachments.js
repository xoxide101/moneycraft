// Attachments keep their bytes in this browser's own store and sync only the
// metadata row. Images and other files stay under 1 MB; a PDF invoice from a
// vendor portal or Amazon can be up to 8 MB, which is also the reader's cap.
// Every attachment is fingerprinted so the same document is not filed twice.

import { el, fmtDate, uid } from './lib.js';
import * as state from './state.js';
import { ENTITY_STORE, deleteAttachmentFile, getAttachmentFile, putAttachmentFile } from './store.js';
import { scheduleSync } from './sync.js';
import { banner, button, card, table } from './ui.js';
import { fileFingerprint, sameDocument } from './fingerprint.js';

const MAX_BYTES = 1000 * 1000;
const MAX_PDF_BYTES = 8 * 1024 * 1024;
const ACCEPT = 'image/*,application/pdf,text/plain,text/csv,application/json,.csv,.txt,.pdf,.png,.jpg,.jpeg,.webp';

const ENTITY_LABELS = {
  invoice: 'Invoice',
  bill: 'Bill',
  purchaseOrder: 'Purchase order',
  client: 'Contact',
  project: 'Project',
  transaction: 'Transaction',
  expense: 'Expense',
};

function sizeText(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function isPdf(file) {
  return Boolean(file) && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''));
}

function allowed(file) {
  if (!file) return false;
  if (isPdf(file)) return file.size <= MAX_PDF_BYTES;
  if (file.size > MAX_BYTES) return false;
  return (
    /^image\//.test(file.type) ||
    ['text/plain', 'text/csv', 'application/json'].includes(file.type) ||
    /\.(png|jpe?g|webp|csv|txt|json)$/i.test(file.name)
  );
}

export function attachmentProblem(file) {
  if (!file) return 'Choose a file to attach.';
  if (isPdf(file) && file.size > MAX_PDF_BYTES) return 'That PDF is larger than 8 MB.';
  if (!isPdf(file) && file.size > MAX_BYTES)
    return 'Choose an image, CSV or text file no larger than 1 MB.';
  if (!allowed(file)) return 'Choose an image, PDF, CSV or text file.';
  return '';
}

/**
 * An attachment in these books already holding the same bytes, ignoring rows
 * whose record has been deleted. The scan page asks this before it creates a
 * second bill; passing `data` keeps a tombstoned bill from blocking a rescan.
 */
export function duplicateAttachmentFor(attachments, fingerprint, { data = null, exceptId = null } = {}) {
  if (!fingerprint) return null;
  const matches = (attachments || []).filter(
    (row) => row && !row.deleted && row.id !== exceptId && sameDocument(row, fingerprint),
  );
  if (!data) return matches[0] || null;
  return (
    matches.find((row) => {
      const storeName = ENTITY_STORE[row.entityType];
      if (!storeName) return true;
      return (data[storeName] || []).some((record) => record.id === row.entityId && !record.deleted);
    }) || null
  );
}

/** Store a file and its attachment row; the caller links it to a record. */
export async function attachFile(entityType, entityId, file, notes = '', { fingerprint = null } = {}) {
  const problem = attachmentProblem(file);
  if (problem) throw new Error(problem);
  const marks = fingerprint || (await fileFingerprint(file).catch(() => null));
  // The bytes go in their own store, not inside the synced row: a multi-megabyte
  // PDF would otherwise be copied into every load, snapshot and sync push.
  const id = uid();
  await putAttachmentFile(id, file);
  try {
    return await state.commit(
      'attachment',
      {
        id,
        entityType,
        entityId,
        name: file.name || 'Attachment',
        mime: file.type || 'application/octet-stream',
        size: Number(file.size) || 0,
        sha256: marks?.sha256 || null,
        crc32: marks?.crc32 || '',
        content: '',
        notes,
        rev: 0,
        createdAt: new Date().toISOString(),
      },
      'create',
    );
  } catch (err) {
    await deleteAttachmentFile(id).catch(() => {});
    throw err;
  }
}

async function addFile(ctx, entityType, entityId, file) {
  await attachFile(entityType, entityId, file);
  scheduleSync();
  ctx.refresh();
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: name || 'attachment' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadLink(row) {
  // Older rows still carry their bytes inline; new ones keep them in the
  // attachment store, so the file has to be read before it can be saved.
  if (typeof row.content === 'string' && row.content.startsWith('data:')) {
    return el(
      'a',
      { class: 'btn ghost', href: row.content, download: row.name || 'attachment' },
      'Download',
    );
  }
  return button(
    'Download',
    async () => {
      try {
        const blob = await getAttachmentFile(row.id);
        if (!blob) {
          throw new Error(
            'The file is not in this browser. Restore a backup that includes attachments.',
          );
        }
        saveBlob(blob, row.name);
      } catch (err) {
        alert(`Download failed: ${err.message}`);
      }
    },
    'ghost',
  );
}

export function attachmentCard(ctx, entityType, entityId) {
  const rows = (state.data.attachments || [])
    .filter((row) => !row.deleted && row.entityType === entityType && row.entityId === entityId)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const picker = el('input', {
    type: 'file',
    accept: ACCEPT,
    style: { display: 'none' },
    onchange: async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      try {
        await addFile(ctx, entityType, entityId, file);
      } catch (err) {
        alert(`Attachment not added: ${err.message}`);
      }
    },
  });

  return card(
    'Attachments',
    el(
      'p',
      { class: 'muted' },
      'Proof, receipts and paperwork. The file itself stays in this browser (the record syncs on its own); a downloaded backup includes the bytes, and restoring it on another device brings them along. PDFs can be up to 8 MB; images, CSV and text stay under 1 MB.',
    ),
    rows.length
      ? table(
          ['File', 'Size', 'Added', ''],
          rows.map((row) => [
            el('div', {}, el('strong', {}, row.name || 'Attachment'), row.notes ? el('div', { class: 'muted' }, row.notes) : null),
            sizeText(row.size),
            fmtDate(row.createdAt),
            el(
              'div',
              { class: 'row-actions' },
              downloadLink(row),
              button(
                'Delete',
                async () => {
                  if (!confirm(`Delete ${row.name || 'this attachment'}?`)) return;
                  await state.discard('attachment', row);
                  await deleteAttachmentFile(row.id).catch(() => {});
                  scheduleSync();
                  ctx.refresh();
                },
                'danger',
              ),
            ),
          ]),
        )
      : el('p', { class: 'muted' }, 'No files attached yet.'),
    picker,
    el('div', { class: 'row-actions' }, button('Add attachment', () => picker.click(), 'ghost')),
  );
}

/** Recent files across the books, with a safe route into bills for receipts. */
export function attachmentInboxCard(ctx) {
  const rows = (state.data.attachments || [])
    .filter((row) => !row.deleted)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 20);

  return card(
    'Attachment inbox',
    el(
      'p',
      { class: 'muted' },
      'A receipt can be filed here first, then attached to the bill or expense it belongs to. Moneycraft does not guess a total from the image.',
    ),
    rows.length
      ? table(
          ['File', 'Attached to', 'Size', 'Added', ''],
          rows.map((row) => [
            row.name || 'Attachment',
            `${ENTITY_LABELS[row.entityType] || row.entityType || 'Record'} · ${String(row.entityId || '').slice(0, 8)}`,
            sizeText(row.size),
            fmtDate(row.createdAt),
            downloadLink(row),
          ]),
        )
      : banner('No attachments yet. Open an invoice, bill or purchase order and use its Attachments card.', 'info'),
    el(
      'div',
      { class: 'row-actions' },
      button('New bill from a receipt', () => ctx.navigate('bills'), 'ghost'),
    ),
  );
}

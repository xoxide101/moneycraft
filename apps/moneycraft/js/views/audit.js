// One record's history: reached from a History link on a category, account,
// staff member, contact, invoice, bill, cheque or reconciliation. Shows every
// stored change with its fields, so a balance or code can be traced back.

import { download, el, toCsv, todayISO } from '../lib.js';
import { entityLabel } from '../activity.js';
import { recordHistory } from '../audit.js';
import { banner, button, card, chip, pageHead, table } from '../ui.js';

const ACTIONS = { create: 'Created', update: 'Updated', delete: 'Deleted' };

const ui = {
  key: '',
  rows: [],
  error: '',
  busy: false,
  loaded: false,
  open: new Set(),
};

export function render(root, ctx) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const entity = params.get('entity') || '';
  const id = params.get('id') || '';
  const label = params.get('label') || '';
  const key = `${entity}|${id}`;
  if (key !== ui.key) {
    ui.key = key;
    ui.rows = [];
    ui.error = '';
    ui.busy = false;
    ui.loaded = false;
    ui.open = new Set();
  }
  if (entity && id && !ui.loaded && !ui.busy) void load(ctx, entity, id);

  root.append(
    pageHead(
      `History · ${label || entityLabel(entity) || 'Record'}`,
      button('Back', () => window.history.back(), 'ghost'),
      button('Office audit log', () => ctx.navigate('office'), 'ghost'),
      ui.rows.length
        ? button('Export CSV', () => exportHistory(entity, id, label), 'ghost')
        : null,
    ),
  );

  if (!entity || !id) {
    root.append(
      card(
        'Pick a record',
        el(
          'p',
          { class: 'muted' },
          'History opens from a record’s History link — a category or account in Settings, a contact, an invoice, a bill, a cheque in the cheque register, a saved reconciliation or a staff profile. The same changes are listed together in Office → audit.',
        ),
        el('div', { class: 'row-actions' }, button('Open Office', () => ctx.navigate('office'), 'ghost')),
      ),
    );
    return;
  }

  root.append(
    card(
      `${entityLabel(entity)} history`,
      el(
        'p',
        { class: 'muted' },
        'Every stored change to this record, newest first. Browser-only mode reads the local activity log; with a server connected, its audit trail is merged in.',
      ),
      ui.error ? banner(ui.error, 'warn') : null,
      ui.loaded
        ? el(
            'div',
            { class: 'row-actions' },
            chip(`${ui.rows.length} change${ui.rows.length === 1 ? '' : 's'}`, ui.rows.length ? 'info' : 'muted'),
            el('span', { class: 'muted' }, id),
          )
        : el('p', { class: 'muted' }, 'Reading the history…'),
      ui.rows.length
        ? historyTable(ctx)
        : ui.loaded
          ? el(
              'p',
              { class: 'muted' },
              'No changes recorded for this record. History starts with the first change saved after it was created, and the browser keeps the newest 2,000 entries.',
            )
          : null,
    ),
  );
}

async function load(ctx, entity, id) {
  ui.busy = true;
  const result = await recordHistory(entity, id);
  ui.rows = result.rows;
  ui.error = result.error;
  ui.busy = false;
  ui.loaded = true;
  ctx.refresh();
}

// Audit text comes from names and notes, so a value that looks like a formula
// is written as text when the CSV opens in a spreadsheet.
function safeCell(value) {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function exportHistory(entity, id, label) {
  const slug = String(label || id || entity || 'record')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'record';
  const rows = [
    ['when', 'who', 'action', 'reference', 'field', 'before', 'after'],
    ...ui.rows.flatMap((row) => {
      const fields = Object.entries(row.detail || {}).filter(([key]) => !key.startsWith('_'));
      if (!fields.length) {
        return [[
          new Date(row.at).toISOString(),
          safeCell(row.actor),
          ACTIONS[row.action] || row.action || '',
          safeCell(row.summary),
          '', '', '',
        ]];
      }
      return fields.map(([field, change]) => [
        new Date(row.at).toISOString(),
        safeCell(row.actor),
        ACTIONS[row.action] || row.action || '',
        safeCell(row.summary),
        field,
        safeCell(showValue(change?.before)),
        safeCell(showValue(change?.after)),
      ]);
    }),
  ];
  download(`moneycraft-history-${slug}-${todayISO()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

function showValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function detailBlock(row) {
  const detail = row.detail;
  const fields = detail ? Object.entries(detail).filter(([key]) => !key.startsWith('_')) : [];
  return el(
    'div',
    { class: 'audit-detail-body' },
    !detail
      ? el('p', { class: 'muted' }, 'No field values were stored for this change.')
      : detail._note
        ? el('p', { class: 'muted' }, detail._note)
        : fields.length
          ? table(
              ['Field', 'Before', 'After'],
              fields.map(([key, change]) => [key, showValue(change?.before), showValue(change?.after)]),
            )
          : el('p', { class: 'muted' }, 'No stored field values changed.'),
  );
}

function historyTable(ctx) {
  const rows = [];
  for (const row of ui.rows) {
    const open = ui.open.has(row.id);
    rows.push(
      el(
        'tr',
        {},
        el('td', { class: 'muted' }, new Date(row.at).toLocaleString()),
        el('td', {}, row.actor || '—'),
        el('td', {}, ACTIONS[row.action] || row.action || '—'),
        el('td', {}, row.summary || el('span', { class: 'muted' }, '—')),
        el(
          'td',
          { class: 'num' },
          button(
            open ? 'Hide' : 'Changes',
            () => {
              if (open) ui.open.delete(row.id);
              else ui.open.add(row.id);
              ctx.refresh();
            },
            'ghost',
          ),
        ),
      ),
    );
    if (open) {
      rows.push(el('tr', { class: 'audit-detail' }, el('td', { colspan: 5 }, detailBlock(row))));
    }
  }
  return el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: 'table' },
      el(
        'thead',
        {},
        el('tr', {}, ...['When', 'Who', 'Action', 'Reference', ''].map((head) => el('th', {}, head))),
      ),
      el('tbody', {}, ...rows),
    ),
  );
}

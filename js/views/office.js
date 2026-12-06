// Office: the operational side of the app — backups, staff and audit, email
// delivery, attachments and install/offline status. Everything here works
// without a server except the audit log and server-side email.

import { daysBetween, download, el, emailProblem, fmtDate, toCsv, todayISO, uid } from '../lib.js';
import * as state from '../state.js';
import { apiUrl, authHeaders, getConnection } from '../connection.js';
import { scheduleSync } from '../sync.js';
import {
  ROLES,
  activeStaff,
  can,
  clearActiveStaff,
  hashPin,
  roleLabel,
  setActiveStaff,
} from '../staff.js';
import {
  deleteSnapshot,
  downloadSnapshot,
  ensureDailySnapshot,
  getSnapshot,
  lastBackup,
  listSnapshots,
  restoreSnapshot,
  snapshotNow,
} from '../snapshots.js';
import { attachmentInboxCard } from '../attachments.js';
import { downloadBackup } from '../backup.js';
import { ensurePersistence, exportStatus, storageInfo } from '../storage.js';
import { health, runHealthCheck } from '../health.js';
import { pwa } from '../pwa.js';
import { recentActivity } from '../store.js';
import { historyLink } from '../audit.js';
import { banner, button, card, chip, field, input, pageHead, select, table } from '../ui.js';

const REMINDERS_KEY = 'moneycraft.reminders';
const DEFAULT_REMINDERS = {
  days: 7,
  subject: 'Payment reminder · {{number}}',
  body:
    'Hello {{contact}},\n\nThis is a reminder that invoice {{number}} for {{amount}} was due on {{due}}.\n\nIf it has already been paid, thank you — please ignore this note.\n\n{{business}}',
};

const ui = {
  error: '',
  notice: '',
  backups: null,
  staffDraft: null,
  emailStatus: null,
  emailError: '',
  reminders: null,
  autoChecked: false,
  storage: null,
  storageTried: false,
  storageBusy: false,
  storageError: '',
  exportAt: '',
  exportRows: 0,
};

let installPrompt = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
  });
}

function sizeText(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function readReminders() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMINDERS_KEY) || 'null');
    return { ...DEFAULT_REMINDERS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_REMINDERS };
  }
}

function saveReminders(next) {
  try {
    localStorage.setItem(REMINDERS_KEY, JSON.stringify(next));
  } catch {
    /* private mode: defaults still work */
  }
  return next;
}

async function loadBackups(ctx) {
  try {
    ui.backups = await listSnapshots();
  } catch (err) {
    ui.error = `Backups: ${err.message}`;
    ui.backups = [];
  }
  ctx.refresh();
}

export function render(root, ctx) {
  if (!ui.autoChecked) {
    ui.autoChecked = true;
    void ensureDailySnapshot().then(() => loadBackups(ctx));
  }
  if (ui.backups === null) {
    void loadBackups(ctx);
  }
  if (!ui.reminders) ui.reminders = readReminders();
  if (!audit.loaded && !audit.busy) void loadAudit(ctx);
  if (!ui.storageTried && !ui.storageBusy) void loadStorage(ctx);

  root.append(pageHead('Office', button('Open settings', () => ctx.navigate('settings'), 'ghost')));
  if (ui.error) root.append(banner(ui.error, 'danger'));
  if (ui.notice) root.append(banner(ui.notice, 'info'));

  root.append(backupCard(ctx));
  root.append(storageCard(ctx));
  root.append(staffCard(ctx));
  root.append(auditCard(ctx));
  root.append(emailCard(ctx));
  root.append(attachmentInboxCard(ctx));
  root.append(pwaCard());
}

/* --------------------------------------------------------------- backups */

function backupCard(ctx) {
  const rows = ui.backups || [];
  const latest = rows[0] || null;
  const old = !latest || Date.now() - new Date(latest.at).getTime() > 7 * 86400000;

  const create = async () => {
    if (!can('backup')) {
      ui.error = 'Only an owner or manager can make snapshots. Switch staff in this page.';
      ctx.refresh();
      return;
    }
    ui.error = '';
    try {
      const saved = await snapshotNow('Manual snapshot');
      ui.notice = `Snapshot saved: ${saved.rows} rows.`;
      await loadBackups(ctx);
    } catch (err) {
      ui.error = `Snapshot failed: ${err.message}`;
      ctx.refresh();
    }
  };

  const restore = async (snapshot) => {
    if (!can('backup')) {
      ui.error = 'Only an owner or manager can restore a snapshot. Switch staff in this page.';
      ctx.refresh();
      return;
    }
    if (!confirm(`Restore “${snapshot.label}” from ${fmtDate(snapshot.at)}? Rows are written back; rows added since are kept.`)) {
      return;
    }
    try {
      await snapshotNow('Before snapshot restore');
      const result = await restoreSnapshot(snapshot.id);
      ui.notice = `Restored ${result.restored} rows${result.skipped?.length ? `, skipped ${result.skipped.length}` : ''}.`;
      ui.error = '';
      scheduleSync();
      await loadBackups(ctx);
    } catch (err) {
      ui.error = `Restore failed: ${err.message}`;
      ctx.refresh();
    }
  };

  return card(
    'Snapshots',
    el(
      'p',
      { class: 'muted' },
      'A snapshot is the same JSON as Download backup, kept in a separate browser database so clearing the live cache does not remove it. The newest eight are kept.',
    ),
    old
      ? banner(
          latest
            ? `The newest snapshot is from ${fmtDate(latest.at)}. Make a fresh one before big changes.`
            : 'No snapshot has been saved yet. Make one before importing data or changing machines.',
          'warn',
        )
      : banner(`Newest snapshot: ${fmtDate(latest.at)} · ${sizeText(latest.bytes)}`, 'info'),
    el(
      'div',
      { class: 'row-actions' },
      button('Create snapshot', create, 'primary'),
      latest
        ? button('Download newest', async () => {
            const row = await lastBackup();
            const full = row ? await getSnapshot(row.id) : null;
            if (full) downloadSnapshot(full);
          }, 'ghost')
        : null,
    ),
    rows.length
      ? table(
          ['When', 'Label', 'Rows', 'Size', ''],
          rows.map((row) => [
            fmtDate(row.at),
            row.label,
            String(row.rows),
            sizeText(row.bytes),
            el(
              'div',
              { class: 'row-actions' },
              button('Download', async () => {
                const full = await getSnapshot(row.id);
                if (full) downloadSnapshot(full);
              }, 'ghost'),
              button('Restore', () => void restore(row), 'ghost'),
              button('Delete', async () => {
                if (!can('backup')) {
                  ui.error = 'Only an owner or manager can delete snapshots.';
                  ctx.refresh();
                  return;
                }
                if (!confirm(`Delete the snapshot from ${fmtDate(row.at)}?`)) return;
                await deleteSnapshot(row.id);
                await loadBackups(ctx);
              }, 'danger'),
            ),
          ]),
        )
      : el('p', { class: 'muted' }, 'No snapshots yet.'),
  );
}

/* ------------------------------------------------------------- storage */

async function loadStorage(ctx) {
  if (ui.storageBusy) return;
  ui.storageBusy = true;
  try {
    const [info, exported] = await Promise.all([storageInfo(), exportStatus()]);
    ui.storage = info;
    ui.exportAt = exported.at;
    ui.exportRows = exported.rows;
    ui.storageError = '';
  } catch (err) {
    ui.storageError = `Storage information unavailable: ${err.message}`;
  } finally {
    ui.storageTried = true;
    ui.storageBusy = false;
    ctx.refresh();
  }
}

function storageBar(usage, quota, percent) {
  if (!quota) {
    return el('p', { class: 'muted' }, 'This browser does not report how much storage is used.');
  }
  return el(
    'div',
    {},
    el(
      'div',
      {
        style: {
          height: '8px',
          background: 'var(--line)',
          borderRadius: '999px',
          overflow: 'hidden',
        },
      },
      el('div', {
        style: {
          height: '100%',
          width: `${percent}%`,
          background: percent > 85 ? 'var(--err)' : 'var(--accent)',
        },
      }),
    ),
    el('p', { class: 'muted' }, `${sizeText(usage)} of ${sizeText(quota)} used (${percent}%).`),
  );
}

function storageCard(ctx) {
  const info = ui.storage;
  const usage = Number(info?.usage) || 0;
  const quota = Number(info?.quota) || 0;
  const percent = quota ? Math.min(100, Math.round((usage / quota) * 1000) / 10) : 0;
  const exported = ui.exportAt ? String(ui.exportAt).slice(0, 10) : '';
  const age = exported ? Math.max(0, daysBetween(exported)) : null;
  const stale = age === null || age > 7;
  const rows = Object.values(state.data).reduce(
    (total, list) => total + (Array.isArray(list) ? list.length : 0),
    0,
  );

  const keep = async () => {
    const result = await ensurePersistence({ force: true });
    ui.notice = result?.persisted
      ? 'The browser agreed to keep this data.'
      : 'The browser did not promise to keep this data. Download a backup file regularly.';
    ui.error = '';
    await loadStorage(ctx);
  };

  const download = async () => {
    if (!can('backup')) {
      ui.error = 'Only an owner or manager can download a backup.';
      ctx.refresh();
      return;
    }
    try {
      const payload = await downloadBackup();
      const total = Object.values(payload.counts).reduce((sum, count) => sum + count, 0);
      ui.notice = `Backup downloaded: ${total} rows, attachments included.`;
      ui.error = '';
      await loadStorage(ctx);
    } catch (err) {
      ui.error = `Backup failed: ${err.message}`;
      ctx.refresh();
    }
  };

  const check = health;
  const checkText = !check.checkedAt
    ? 'Data check running…'
    : check.ok
      ? 'Data check: no errors'
      : `Data check: ${check.errors} error${check.errors === 1 ? '' : 's'}${
          check.warnings
            ? `, ${check.warnings} warning${check.warnings === 1 ? '' : 's'}`
            : ''
        }`;

  return card(
    'Browser storage and backups',
    stale
      ? banner(
          exported
            ? `The last backup file was downloaded on ${fmtDate(exported)}. A snapshot stays in this browser; a downloaded file survives clearing site data or losing this computer.`
            : 'No backup file has ever been downloaded from this browser. Snapshots stay here too, so clearing site data would lose the books.',
          'warn',
        )
      : banner(`Last backup file: ${fmtDate(exported)} · ${ui.exportRows} rows.`, 'info'),
    el(
      'div',
      { class: 'row-actions' },
      chip(
        info?.persisted === true
          ? 'Browser keeps this data'
          : info?.persisted === false
            ? 'Browser may clear this data'
            : 'Persistence not reported',
        info?.persisted === true ? 'ok' : 'warn',
      ),
      chip(`${rows} rows in this browser`),
      info?.persisted === true ? null : button('Ask browser to keep data', keep, 'ghost'),
      button('Download backup now', download, 'primary'),
    ),
    storageBar(usage, quota, percent),
    ui.storageError ? banner(ui.storageError, 'warn') : null,
    el(
      'p',
      { class: 'muted' },
      'A backup is one JSON file holding every row and its attachments. Snapshots stay inside this browser profile; the downloaded file is what survives clearing site data.',
    ),
    el(
      'div',
      { class: 'row-actions' },
      chip(checkText, !check.checkedAt ? 'muted' : check.ok ? 'ok' : 'danger'),
      button(
        'Run data check',
        () => {
          runHealthCheck(state.data, { force: true });
          ctx.navigate('settings');
        },
        'ghost',
      ),
      button('Refresh usage', () => void loadStorage(ctx), 'ghost'),
    ),
  );
}

/* ---------------------------------------------------------------- staff */

function staffCard(ctx) {
  const rows = (state.data.staff || []).filter((row) => !row.deleted);
  const current = activeStaff();
  const draft = ui.staffDraft;
  const allowed = can('staff');

  const save = async () => {
    if (!can('staff')) {
      ui.error = 'Only an owner can change the staff roster.';
      ctx.refresh();
      return;
    }
    if (!draft.name.trim()) {
      ui.error = 'A staff member needs a name.';
      ctx.refresh();
      return;
    }
    const emailIssue = emailProblem(draft.email);
    if (emailIssue) {
      ui.error = emailIssue;
      ctx.refresh();
      return;
    }
    const existing = rows.find((row) => row.id === draft.id);
    const pinHash = draft.pin.trim() ? await hashPin(draft.pin.trim()) : existing?.pinHash || '';
    const saved = await state.commit(
      'staff',
      {
        id: draft.id || uid(),
        name: draft.name.trim(),
        role: draft.role,
        email: draft.email.trim(),
        pinHash,
        active: draft.active,
        rev: existing?.rev ?? 0,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      },
      existing ? 'update' : 'create',
    );
    if (saved.active !== false) setActiveStaff(saved.id, saved.name);
    else if (current.id === saved.id) clearActiveStaff();
    ui.staffDraft = null;
    ui.error = '';
    ui.notice = `${saved.name} saved${saved.active !== false ? ' and selected' : ''}.`;
    scheduleSync();
    ctx.refresh();
  };

  return card(
    'Staff and roles',
    el(
      'p',
      { class: 'muted' },
      'Choose who is using this browser. Roles guard what the interface offers; they are not server authentication, because the shared API token remains the real credential.',
    ),
    el(
      'div',
      { class: 'row-actions' },
      chip(`Active: ${current.name}`, current.isDefault ? 'warn' : 'ok'),
      current.isDefault
        ? null
        : button('Clear selection', () => {
            clearActiveStaff();
            ctx.refresh();
          }, 'ghost'),
      allowed
        ? button('Add staff', () => {
            ui.staffDraft = { id: '', name: '', role: 'cashier', email: '', active: true, pin: '' };
            ui.error = '';
            ctx.refresh();
          }, 'ghost')
        : null,
    ),
    allowed ? null : banner('Only an owner can edit the staff roster. Switch to an owner profile in the table below.', 'warn'),
    rows.length
      ? table(
          ['Name', 'Role', 'PIN', 'State', ''],
          rows.map((row) => [
            el('div', {}, el('strong', {}, row.name), row.email ? el('div', { class: 'muted' }, row.email) : null),
            roleLabel(row.role),
            row.pinHash ? chip('Set', 'ok') : el('span', { class: 'muted' }, '—'),
            row.active === false ? chip('Inactive', 'muted') : chip('Active', 'ok'),
            el(
              'div',
              { class: 'row-actions' },
              historyLink('staff', row, row.name),
              row.id === current.id
                ? chip('Using', 'info')
                : button('Use', () => {
                    setActiveStaff(row.id, row.name);
                    ctx.refresh();
                  }, 'ghost'),
              allowed
                ? button('Edit', () => {
                    ui.staffDraft = {
                      id: row.id,
                      name: row.name,
                      role: row.role || 'cashier',
                      email: row.email || '',
                      active: row.active !== false,
                      pin: '',
                    };
                    ui.error = '';
                    ctx.refresh();
                  }, 'ghost')
                : null,
            ),
          ]),
        )
      : el('p', { class: 'muted' }, 'No staff profiles yet. The owner default is active.'),
    draft
      ? el(
          'div',
          { class: 'form-grid' },
          field('Name', input({ value: draft.name, oninput: (e) => (draft.name = e.target.value) })),
          field('Role', select(ROLES, draft.role, (value) => { draft.role = value; ctx.refresh(); })),
          field('Email (optional)', input({ value: draft.email, oninput: (e) => (draft.email = e.target.value) })),
          field('PIN (optional)', input({
            type: 'password',
            value: draft.pin,
            placeholder: draft.id ? 'Leave blank to keep' : '4–8 digits',
            oninput: (e) => (draft.pin = e.target.value),
          }), 'A local convenience lock, not a password.'),
          field('State', select(
            [{ value: 'yes', label: 'Active' }, { value: 'no', label: 'Inactive' }],
            draft.active ? 'yes' : 'no',
            (value) => (draft.active = value === 'yes'),
          )),
        )
      : null,
    draft
      ? el(
          'div',
          { class: 'row-actions' },
          button('Cancel', () => { ui.staffDraft = null; ctx.refresh(); }, 'ghost'),
          button('Save staff', save, 'primary'),
        )
      : null,
    el(
      'p',
      { class: 'muted' },
      ROLES.map((role) => `${role.label}: ${role.description}`).join(' '),
    ),
  );
}

/* ---------------------------------------------------------------- audit */

const AUDIT_PAGE = 100;
const ACTION_LABELS = { create: 'Created', update: 'Updated', delete: 'Deleted' };

const audit = {
  rows: [],
  total: 0,
  nextBefore: null,
  more: false,
  facets: null,
  filters: { actor: '', entity: '', action: '', from: '', to: '', q: '' },
  search: '',
  open: new Set(),
  error: '',
  loaded: false,
  busy: false,
  local: false,
};

/** "invoiceLine" → "Invoice line", so the log reads like the rest of the app. */
function entityLabel(entity) {
  if (!entity) return '—';
  const words = String(entity).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

function auditValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/** Rows the local history keeps after the in-memory filters are applied. */
function localFilteredRows() {
  const filters = audit.filters;
  const text = String(filters.q || '').toLowerCase();
  return audit.rows.filter((row) => {
    if (filters.entity && row.entity !== filters.entity) return false;
    if (filters.action && row.action !== filters.action) return false;
    if (!text) return true;
    return [row.summary, row.entityId, row.actor, entityLabel(row.entity)].some((value) =>
      String(value || '').toLowerCase().includes(text),
    );
  });
}

// A cell a spreadsheet would treat as a formula is prefixed with an apostrophe,
// because audit text comes from names and notes the user (or a contact) typed.
function safeCell(value) {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function auditCsvRows(rows) {
  return [
    ['when', 'staff', 'action', 'record', 'reference', 'entity_id', 'detail'],
    ...rows.map((row) => [
      row.at ? new Date(row.at).toISOString() : '',
      safeCell(row.actor),
      ACTION_LABELS[row.action] || row.action || '',
      entityLabel(row.entity),
      safeCell(row.summary),
      safeCell(row.entityId),
      row.detail ? safeCell(JSON.stringify(row.detail)) : '',
    ]),
  ];
}

function downloadAuditCsv(rows, source) {
  download(
    `moneycraft-audit-${source}-${todayISO()}.csv`,
    toCsv(auditCsvRows(rows)),
    'text/csv;charset=utf-8',
  );
}

/** Every page that matches the current filters, for a complete CSV. */
async function exportServerAudit(ctx) {
  audit.error = '';
  try {
    const all = [];
    let before = null;
    for (let page = 0; page < 20; page += 1) {
      const params = new URLSearchParams({ limit: '500' });
      for (const [key, value] of Object.entries(audit.filters)) {
        if (value) params.set(key, value);
      }
      if (before !== null) params.set('before', String(before));
      const response = await fetch(apiUrl(`/api/audit?${params.toString()}`), {
        headers: { ...authHeaders() },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      const rows = Array.isArray(data.audit) ? data.audit : [];
      all.push(...rows);
      if (!data.more || !rows.length) break;
      before = data.nextBefore;
    }
    if (!all.length) {
      audit.error = 'Nothing matches these filters, so there is no CSV to export.';
    } else {
      downloadAuditCsv(all, 'server');
    }
  } catch (err) {
    audit.error = `Export failed: ${err.message}`;
  }
  ctx.refresh();
}

async function loadAudit(ctx, { older = false } = {}) {
  if (audit.busy) return;
  audit.busy = true;
  audit.error = '';
  if (!older) audit.rows = [];

  // No server: read the bounded local history instead of an empty screen.
  if (getConnection().mode === 'local') {
    audit.local = true;
    try {
      const rows = await recentActivity(2000);
      audit.rows = rows;
      audit.total = rows.length;
      audit.nextBefore = null;
      audit.more = false;
    } catch (err) {
      audit.error = `Local activity unavailable: ${err.message}`;
    } finally {
      audit.loaded = true;
      audit.busy = false;
      ctx.refresh();
    }
    return;
  }
  audit.local = false;

  try {
    const params = new URLSearchParams({ limit: String(AUDIT_PAGE) });
    for (const [key, value] of Object.entries(audit.filters)) {
      if (value) params.set(key, value);
    }
    if (older && audit.nextBefore !== null) params.set('before', String(audit.nextBefore));
    if (!audit.facets) params.set('facets', '1');
    const response = await fetch(apiUrl(`/api/audit?${params.toString()}`), {
      headers: { ...authHeaders() },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    const rows = Array.isArray(data.audit) ? data.audit : [];
    audit.rows = older ? [...audit.rows, ...rows] : rows;
    audit.total = Number(data.total) || 0;
    audit.nextBefore = data.nextBefore ?? null;
    audit.more = Boolean(data.more) && audit.nextBefore !== null;
    if (data.facets) audit.facets = data.facets;
  } catch (err) {
    audit.error =
      getConnection().mode === 'local'
        ? 'Browser-only mode: the audit log lives on the server. Connect a server to read it.'
        : `Audit log unavailable: ${err.message}`;
  } finally {
    audit.loaded = true;
    audit.busy = false;
    ctx.refresh();
  }
}

function auditDetailBlock(row) {
  const detail = row.detail;
  const fields = detail ? Object.entries(detail).filter(([key]) => !key.startsWith('_')) : [];
  return el(
    'div',
    { class: 'audit-detail-body' },
    el(
      'p',
      { class: 'muted' },
      `${entityLabel(row.entity)} · revision ${row.rev}${row.entityId ? ` · ${row.entityId}` : ''}`,
    ),
    !detail
      ? el(
          'p',
          { class: 'muted' },
          'No field history: this entry was written before changes were captured, or only the timestamp changed.',
        )
      : detail._note
        ? el('p', { class: 'muted' }, detail._note)
        : fields.length
          ? table(
              ['Field', 'Before', 'After'],
              fields.map(([key, change]) => [key, auditValue(change?.before), auditValue(change?.after)]),
            )
          : el('p', { class: 'muted' }, 'No stored field values changed.'),
  );
}

function auditTable(ctx, source = audit.rows) {
  const rows = [];
  for (const row of source) {
    const open = audit.open.has(row.id);
    rows.push(
      el(
        'tr',
        {},
        el('td', { class: 'muted' }, new Date(row.at).toLocaleString()),
        el('td', {}, row.actor || '—'),
        el('td', {}, ACTION_LABELS[row.action] || row.action || '—'),
        el('td', {}, entityLabel(row.entity)),
        el(
          'td',
          {},
          row.summary || el('span', { class: 'muted' }, row.entityId ? row.entityId.slice(0, 8) : '—'),
        ),
        el(
          'td',
          { class: 'num' },
          button(
            open ? 'Hide' : 'Changes',
            () => {
              if (open) audit.open.delete(row.id);
              else audit.open.add(row.id);
              ctx.refresh();
            },
            'ghost',
          ),
        ),
      ),
    );
    if (open) {
      rows.push(el('tr', { class: 'audit-detail' }, el('td', { colspan: 6 }, auditDetailBlock(row))));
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
        el('tr', {}, ...['When', 'Staff', 'Action', 'Record', 'Reference', ''].map((head) => el('th', {}, head))),
      ),
      el('tbody', {}, ...rows),
    ),
  );
}

function auditCard(ctx) {
  const facets = audit.facets;
  const staffOptions = [
    { value: '', label: 'All staff' },
    ...(facets?.actors || []).map((row) => ({ value: row.value, label: `${row.value} (${row.count})` })),
  ];
  const recordOptions = [
    { value: '', label: 'All records' },
    ...(facets?.entities || []).map((row) => ({ value: row.value, label: `${entityLabel(row.value)} (${row.count})` })),
  ];
  const actionOptions = [
    { value: '', label: 'All actions' },
    ...Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })),
  ];

  const applySearch = () => {
    audit.filters.q = audit.search.trim();
    void loadAudit(ctx);
  };

  if (audit.local) {
    const shown = localFilteredRows();
    const localEntities = [...new Set(audit.rows.map((row) => row.entity).filter(Boolean))].sort();
    const applyLocalSearch = () => {
      audit.filters.q = audit.search.trim();
      ctx.refresh();
    };
    return card(
      'Local activity',
      el(
        'p',
        { class: 'muted' },
        'Browser-only mode: this is the change history kept in this browser (the newest 2,000 entries, with the fields each change touched). Connect a server to see the full server audit trail instead.',
      ),
      el(
        'div',
        { class: 'form-grid' },
        field(
          'Record',
          select(
            [
              { value: '', label: 'All records' },
              ...localEntities.map((entity) => ({ value: entity, label: entityLabel(entity) })),
            ],
            audit.filters.entity,
            (value) => {
              audit.filters.entity = value;
              ctx.refresh();
            },
          ),
        ),
        field(
          'Action',
          select(
            [
              { value: '', label: 'All actions' },
              ...Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })),
            ],
            audit.filters.action,
            (value) => {
              audit.filters.action = value;
              ctx.refresh();
            },
          ),
        ),
        field(
          'Search',
          input({
            type: 'search',
            value: audit.search,
            placeholder: 'Payee, number or staff',
            oninput: (event) => {
              audit.search = event.target.value;
            },
            onkeydown: (event) => {
              if (event.key === 'Enter') applyLocalSearch();
            },
          }),
        ),
      ),
      el(
        'div',
        { class: 'row-actions' },
        button('Apply search', applyLocalSearch, 'primary'),
        button('Refresh', () => void loadAudit(ctx), 'ghost'),
        button(
          'Reset',
          () => {
            audit.filters = { actor: '', entity: '', action: '', from: '', to: '', q: '' };
            audit.search = '';
            audit.open.clear();
            ctx.refresh();
          },
          'ghost',
        ),
        button(
          'Export CSV',
          () => downloadAuditCsv(shown, 'local'),
          'ghost',
        ),
        audit.loaded ? chip(`${shown.length} of ${audit.total} local change${audit.total === 1 ? '' : 's'}`) : null,
      ),
      audit.error ? banner(audit.error, 'warn') : null,
      shown.length
        ? auditTable(ctx, shown)
        : audit.loaded
          ? el(
              'p',
              { class: 'muted' },
              audit.rows.length ? 'No local changes match these filters.' : 'No local changes recorded yet.',
            )
          : null,
      shown.length
        ? el(
            'p',
            { class: 'muted' },
            `Showing ${shown.length} of ${audit.rows.length} local changes. This history is never sent anywhere.`,
          )
        : null,
    );
  }

  return card(
    'Server audit trail',
    el(
      'p',
      { class: 'muted' },
      'Every accepted sync operation is recorded on the server with the active staff name and the fields it changed (before → after). Filter by staff, record, action or date, search a reference, and open an entry to see its change. The log is append-only and is not synced back into this browser.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Staff',
        select(staffOptions, audit.filters.actor, (value) => {
          audit.filters.actor = value;
          void loadAudit(ctx);
        }),
      ),
      field(
        'Record',
        select(recordOptions, audit.filters.entity, (value) => {
          audit.filters.entity = value;
          void loadAudit(ctx);
        }),
      ),
      field(
        'Action',
        select(actionOptions, audit.filters.action, (value) => {
          audit.filters.action = value;
          void loadAudit(ctx);
        }),
      ),
      field(
        'From',
        input({
          type: 'date',
          value: audit.filters.from,
          onchange: (event) => {
            audit.filters.from = event.target.value;
            void loadAudit(ctx);
          },
        }),
      ),
      field(
        'To',
        input({
          type: 'date',
          value: audit.filters.to,
          onchange: (event) => {
            audit.filters.to = event.target.value;
            void loadAudit(ctx);
          },
        }),
      ),
      field(
        'Search',
        input({
          type: 'search',
          value: audit.search,
          placeholder: 'Payee, number or staff',
          oninput: (event) => {
            audit.search = event.target.value;
          },
          onkeydown: (event) => {
            if (event.key === 'Enter') applySearch();
          },
        }),
      ),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Apply search', applySearch, 'primary'),
      button('Export CSV', () => void exportServerAudit(ctx), 'ghost'),
      button('Refresh', () => void loadAudit(ctx), 'ghost'),
      button(
        'Reset',
        () => {
          audit.filters = { actor: '', entity: '', action: '', from: '', to: '', q: '' };
          audit.search = '';
          audit.open.clear();
          void loadAudit(ctx);
        },
        'ghost',
      ),
      audit.loaded ? chip(`${audit.total} entr${audit.total === 1 ? 'y' : 'ies'}`) : null,
    ),
    audit.error ? banner(audit.error, 'warn') : null,
    !audit.loaded && audit.busy ? el('p', { class: 'muted' }, 'Reading the log…') : null,
    audit.rows.length
      ? auditTable(ctx)
      : audit.loaded && !audit.error
        ? el('p', { class: 'muted' }, 'No entries match these filters.')
        : null,
    audit.rows.length
      ? el(
          'p',
          { class: 'muted' },
          `Showing ${audit.rows.length} of ${audit.total} matching entries, newest first.`,
        )
      : null,
    audit.more
      ? el(
          'div',
          { class: 'row-actions' },
          button('Load older entries', () => void loadAudit(ctx, { older: true }), 'ghost'),
        )
      : null,
  );
}

/* ---------------------------------------------------------------- email */

function emailCard(ctx) {
  const status = ui.emailStatus;
  const reminders = ui.reminders || readReminders();
  const check = async () => {
    ui.emailError = '';
    try {
      const response = await fetch(apiUrl('/api/email/status'), {
        headers: { ...authHeaders() },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      ui.emailStatus = data;
    } catch (err) {
      ui.emailStatus = null;
      ui.emailError =
        getConnection().mode === 'local'
          ? 'Browser-only mode: email uses your mail app. Add SMTP on a server to send directly.'
          : `Email status unavailable: ${err.message}`;
    }
    ctx.refresh();
  };

  return card(
    'Email and reminder defaults',
    el(
      'p',
      { class: 'muted' },
      'Invoices still offer a mailto: fallback. With SMTP_HOST, SMTP_FROM and a login in dev/.env, the server can send directly. Reminder defaults are stored in this browser and used by the invoice reminder action.',
    ),
    el('div', { class: 'row-actions' }, button('Check email server', check, 'ghost')),
    status
      ? banner(status.configured ? `Server email is ready · from ${status.from || 'configured sender'}` : 'Server email is not configured; mailto: remains available.', status.configured ? 'info' : 'warn')
      : null,
    ui.emailError ? banner(ui.emailError, 'warn') : null,
    el(
      'div',
      { class: 'form-grid' },
      field('Remind after (days overdue)', input({
        value: String(reminders.days),
        inputmode: 'numeric',
        oninput: (event) => {
          ui.reminders = { ...reminders, days: Math.max(0, Math.round(Number(event.target.value) || 0)) };
        },
      })),
      field('Subject', input({
        value: reminders.subject,
        oninput: (event) => {
          ui.reminders = { ...reminders, subject: event.target.value };
        },
      })),
      field('Message', el('textarea', {
        value: reminders.body,
        oninput: (event) => {
          ui.reminders = { ...reminders, body: event.target.value };
        },
      }), 'Placeholders: {{contact}}, {{number}}, {{amount}}, {{due}}, {{business}}.'),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Save reminder defaults', () => {
        if (!can('settings')) {
          ui.error = 'Only an owner or manager can change reminder settings.';
          ctx.refresh();
          return;
        }
        ui.reminders = saveReminders(ui.reminders || DEFAULT_REMINDERS);
        ui.notice = 'Reminder defaults saved in this browser.';
        ui.error = '';
        ctx.refresh();
      }, 'primary'),
    ),
  );
}

/* ------------------------------------------------------------------ PWA */

function pwaCard() {
  const secure = typeof window !== 'undefined' && ['http:', 'https:'].includes(window.location.protocol);
  const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const controlled = sw && Boolean(navigator.serviceWorker.controller);
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;

  return card(
    'Install and offline',
    el(
      'p',
      { class: 'muted' },
      'The app shell is cached so the interface opens without a network after the first visit. Data still comes from this browser, and /api is never cached.',
    ),
    el(
      'div',
      { class: 'row-actions' },
      chip(secure ? 'HTTP(S)' : 'Not served over HTTP', secure ? 'ok' : 'warn'),
      chip(sw ? (controlled ? 'Offline shell ready' : 'Service worker installed') : 'No service worker', sw ? 'ok' : 'muted'),
      chip(online ? 'Online' : 'Offline', online ? 'ok' : 'warn'),
    ),
    el(
      'div',
      { class: 'row-actions' },
      installPrompt
        ? button('Install Moneycraft', async () => {
            installPrompt.prompt();
            await installPrompt.userChoice.catch(() => null);
            installPrompt = null;
          }, 'primary')
        : el('span', { class: 'muted' }, 'Installation is available from the browser menu when the app is served over HTTP(S).'),
      pwa.updateReady ? chip('Update ready — reload to use it', 'warn') : null,
    ),
    pwa.incomplete.length
      ? banner(
          `The offline copy is incomplete: ${pwa.incomplete.length} file${
            pwa.incomplete.length === 1 ? '' : 's'
          } could not be cached. Reload once while online to complete it.`,
          'warn',
        )
      : null,
  );
}

/* --------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Office',
      items: [
        {
          label: 'Snapshot now',
          run: async () => {
            try {
              const saved = await snapshotNow('Ribbon snapshot');
              ui.notice = `Snapshot saved: ${saved.rows} rows.`;
              await loadBackups(ctx);
            } catch (err) {
              ui.error = err.message;
              ctx.refresh();
            }
          },
        },
        { label: 'Settings', run: () => ctx.navigate('settings') },
      ],
    },
  ];
}

export { can };

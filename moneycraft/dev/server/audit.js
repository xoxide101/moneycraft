// Server audit trail helpers: the query behind the viewer in Office, and the
// before/after detail stored with each accepted operation.
//
// `actor` is a display name sent by the browser, not an authenticated identity;
// the shared API token remains the real credential. The log is append-only.

export const AUDIT_ACTIONS = ['create', 'update', 'delete'];
export const AUDIT_DEFAULT_LIMIT = 100;
export const AUDIT_MAX_LIMIT = 500;

const MAX_VALUE = 180;
const MAX_DETAIL = 6000;
// Never copy secrets or attachment bytes into the log. A receipt is a 1 MB data
// URL and a PIN is a hash; neither belongs in an audit row.
const PRIVATE_KEY = /(pin|token|password|secret|hash|dataurl|data_url|content|bytes)/i;
const SKIP_KEY = new Set(['id', 'rev', 'createdAt', 'updatedAt', 'deleted']);
const REDACTED = '[not recorded]';

function text(value, max = 120) {
  return String(value ?? '').trim().slice(0, max);
}

function day(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  return match ? match[0] : '';
}

/** The day after `iso`, for an exclusive upper bound on a date filter. */
export function nextDay(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Escape LIKE wildcards so a search for "50%" does not match everything. */
function like(value) {
  return `%${String(value).replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function blank(value) {
  return value === null || value === undefined || value === '';
}

function show(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const string = typeof value === 'string' ? value : JSON.stringify(value);
  return string.length > MAX_VALUE ? `${string.slice(0, MAX_VALUE)}…` : string;
}

/**
 * The fields an operation changed, shaped as { field: { before, after } }.
 * Unchanged fields are left out, private fields are marked rather than copied,
 * and a change too large to store becomes a note instead of half a diff.
 */
export function auditDetail(before, after) {
  if (!before && !after) return null;
  const detail = {};
  // An update payload is partial, so a field missing from `after` means "not
  // sent", not "emptied". Only a delete (after === null) removes fields.
  const keys = new Set(after ? Object.keys(after) : Object.keys(before || {}));
  for (const key of keys) {
    if (SKIP_KEY.has(key) || key.startsWith('_')) continue;
    const previous = before ? before[key] : null;
    const next = after ? after[key] : null;
    if (before && after && String(previous ?? '') === String(next ?? '')) continue;
    // An optional field that was empty on both sides is not a change.
    if (blank(previous) && blank(next)) continue;
    if (PRIVATE_KEY.test(key)) {
      detail[key] = {
        before: previous === null || previous === undefined ? null : REDACTED,
        after: next === null || next === undefined ? null : REDACTED,
      };
      continue;
    }
    detail[key] = { before: show(previous), after: show(next) };
  }
  if (!Object.keys(detail).length) return null;
  if (JSON.stringify(detail).length > MAX_DETAIL) {
    return { _note: `A change to ${Object.keys(detail).length} fields was too large to store.` };
  }
  return detail;
}

/** A page size the viewer can ask for, clamped to what the server will do. */
export function clampAuditLimit(raw) {
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value) || value <= 0) return AUDIT_DEFAULT_LIMIT;
  return Math.min(AUDIT_MAX_LIMIT, value);
}

/**
 * WHERE clause and parameters for GET /api/audit. Every filter is optional;
 * `before` is an id cursor, because ids only go up.
 */
export function buildAuditWhere(query = {}) {
  const clauses = [];
  const params = [];

  const actor = text(query.actor);
  if (actor) {
    clauses.push('actor = ?');
    params.push(actor);
  }

  const entity = text(query.entity, 40);
  if (entity) {
    clauses.push('entity = ?');
    params.push(entity);
  }

  // One record's history, exactly. `q` also matches the reference text and the
  // id, so a record view uses this instead of a free search.
  const entityId = text(query.entityId, 64);
  if (entityId) {
    clauses.push('entity_id = ?');
    params.push(entityId);
  }

  const action = text(query.action, 16);
  if (AUDIT_ACTIONS.includes(action)) {
    clauses.push('action = ?');
    params.push(action);
  }

  const search = text(query.q, 120);
  if (search) {
    clauses.push('(summary LIKE ? OR entity_id LIKE ? OR actor LIKE ?)');
    params.push(like(search), like(search), like(search));
  }

  const from = day(query.from);
  if (from) {
    clauses.push('created_at >= ?');
    params.push(`${from} 00:00:00.000`);
  }

  const to = day(query.to);
  if (to) {
    clauses.push('created_at < ?');
    params.push(`${nextDay(to)} 00:00:00.000`);
  }

  const before = Math.floor(Number(query.before));
  if (Number.isFinite(before) && before > 0) {
    clauses.push('id < ?');
    params.push(before);
  }

  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

function parseDetail(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** One audit_log row in the shape the viewer reads. */
export function parseAuditRow(row) {
  return {
    id: Number(row.id),
    rev: Number(row.rev),
    actor: row.actor || '',
    entity: row.entity || '',
    entityId: row.entity_id || '',
    action: row.action || '',
    summary: row.summary || '',
    at: new Date(`${String(row.created_at).replace(' ', 'T')}Z`).toISOString(),
    detail: parseDetail(row.detail_json),
  };
}

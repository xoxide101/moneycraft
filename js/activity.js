// Change detail for the local activity log. Same shape as the server audit
// trail's detail: { field: { before, after } }, private fields marked instead
// of copied, long values shortened, oversized changes reduced to a note.

const MAX_VALUE = 180;
const MAX_DETAIL = 6000;
const PRIVATE_KEY = /(pin|token|password|secret|hash|dataurl|data_url|content|bytes)/i;
const SKIP_KEY = new Set(['id', 'rev', 'createdAt', 'updatedAt', 'deleted']);
const REDACTED = '[not recorded]';

function blank(value) {
  return value === null || value === undefined || value === '';
}

function show(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const string = typeof value === 'string' ? value : JSON.stringify(value);
  return string.length > MAX_VALUE ? `${string.slice(0, MAX_VALUE)}…` : string;
}

export function changeDetail(before, after) {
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
    if (blank(previous) && blank(next)) continue;
    if (PRIVATE_KEY.test(key)) {
      detail[key] = {
        before: blank(previous) ? null : REDACTED,
        after: blank(next) ? null : REDACTED,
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

/** "invoiceLine" → "Invoice line". */
export function entityLabel(entity) {
  if (!entity) return '—';
  const words = String(entity).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

export const ACTIVITY_ACTIONS = { create: 'Created', update: 'Updated', delete: 'Deleted' };

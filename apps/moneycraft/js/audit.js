// Record history: the changes behind one category, account, staff member,
// contact, invoice, bill, cheque or reconciliation. The local activity log
// always answers; a connected server adds its audit trail on top, so a change
// made in another browser still appears here.

import { el } from './lib.js';
import { apiUrl, authHeaders, getConnection } from './connection.js';
import { recentActivity } from './store.js';

/** Link to the history page for one record: `#/audit?entity=…&id=…`. */
export function auditHref(entity, id, label = '') {
  const params = new URLSearchParams({ entity: String(entity || ''), id: String(id || '') });
  if (label) params.set('label', String(label));
  return `audit?${params.toString()}`;
}

/** A small History link for a table row or card action. */
export function historyLink(entity, row, label = '') {
  const text = label || row?.number || row?.name || '';
  return el('a', { class: 'btn ghost', href: `#/${auditHref(entity, row?.id, text)}` }, 'History');
}

/**
 * Every change recorded against one record, newest first. Local first, then
 * the server's audit trail when one is connected; duplicate entries (the same
 * change seen in both) are counted once.
 */
export async function recordHistory(entity, id, { limit = 500, server = true } = {}) {
  const wanted = String(id || '');
  let rows = [];
  let error = '';
  try {
    rows = (await recentActivity(limit * 4))
      .filter((row) => row.entity === entity && row.entityId === wanted)
      .slice(0, limit);
  } catch (err) {
    error = `Local history unavailable: ${err.message}`;
  }

  if (server && wanted && getConnection().mode !== 'local') {
    try {
      const params = new URLSearchParams({ limit: String(limit), entity, entityId: wanted });
      const response = await fetch(apiUrl(`/api/audit?${params.toString()}`), {
        headers: { ...authHeaders() },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      const seen = new Set(rows.map((row) => row.id));
      for (const row of Array.isArray(data.audit) ? data.audit : []) {
        // The server search also matches the reference text, so keep only the
        // rows that really belong to this record.
        if (row.entityId && row.entityId !== wanted) continue;
        if (!row.entityId) continue;
        if (seen.has(row.id)) continue;
        rows.push(row);
      }
    } catch (err) {
      error = error || `Server audit unavailable: ${err.message}`;
    }
  }

  rows.sort(
    (a, b) => String(b.at).localeCompare(String(a.at)) || String(b.id).localeCompare(String(a.id)),
  );
  return { rows: rows.slice(0, limit), error };
}

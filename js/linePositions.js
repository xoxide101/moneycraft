// Document lines carry a position so a line is "line 2" wherever it is shown.
// Every editor writes it, but rows saved before that did not; this fills only
// the missing ones, in the same order the editor would have numbered them.

import * as state from './state.js';

export const LINE_SETS = [
  { entity: 'invoiceLine', store: 'invoiceLines', parent: 'invoiceId' },
  { entity: 'billLine', store: 'billLines', parent: 'billId' },
  { entity: 'estimateLine', store: 'estimateLines', parent: 'estimateId' },
  { entity: 'purchaseOrderLine', store: 'purchaseOrderLines', parent: 'purchaseOrderId' },
  { entity: 'recurringLine', store: 'recurringLines', parent: 'recurringId' },
];

function hasPosition(row) {
  return Number.isFinite(Number(row?.position));
}

/**
 * The lines of one document that need a number, each with the position it
 * should take. Saved positions are kept as they are; a missing one goes after
 * the numbered lines, ordered the way the document was written.
 */
export function positionsToFill(rows, parentKey) {
  const groups = new Map();
  for (const row of rows || []) {
    if (row.deleted) continue;
    const key = row[parentKey] || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const fixes = [];
  for (const group of groups.values()) {
    const ordered = [...group].sort(
      (a, b) =>
        (hasPosition(a) ? Number(a.position) : Number.POSITIVE_INFINITY) -
          (hasPosition(b) ? Number(b.position) : Number.POSITIVE_INFINITY) ||
        String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
        String(a.id || '').localeCompare(String(b.id || '')),
    );
    ordered.forEach((row, index) => {
      if (!hasPosition(row)) fixes.push({ row, position: index });
    });
  }
  return fixes;
}

/** Every line row in the snapshot whose position is missing. */
export function missingLinePositions(data) {
  const fixes = [];
  for (const set of LINE_SETS) {
    for (const fix of positionsToFill(data[set.store] || [], set.parent)) {
      fixes.push({ ...fix, entity: set.entity, store: set.store });
    }
  }
  return fixes;
}

/**
 * Write the missing positions once at startup. Returns how many rows changed;
 * a book whose editors already numbered its lines writes nothing.
 */
export async function backfillLinePositions(data = state.data) {
  const fixes = missingLinePositions(data);
  if (!fixes.length) return 0;
  await state.commitMany(
    fixes.map(({ entity, row, position }) => ({
      entity,
      type: 'update',
      row: { ...row, position },
    })),
    { activity: false },
  );
  return fixes.length;
}

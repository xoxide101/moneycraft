// Legacy document lines have no position. The backfill numbers only those,
// after the lines that already have one, without touching deleted rows.

import { LINE_SETS, positionsToFill } from '../../../js/linePositions.js';

export default async function positionChecks(check) {
  const rows = [
    { id: 'c', invoiceId: 'i1', createdAt: '3' },
    { id: 'a', invoiceId: 'i1', position: 0, createdAt: '1' },
    { id: 'b', invoiceId: 'i1', createdAt: '2' },
    { id: 'x', invoiceId: 'i2', createdAt: '1' },
    { id: 'y', invoiceId: 'i2', deleted: true },
  ];
  const fixes = positionsToFill(rows, 'invoiceId');

  check('positions: only missing positions are filled', fixes.length === 3, JSON.stringify(fixes));
  check(
    'positions: a legacy line is numbered after the saved ones in creation order',
    fixes.find((fix) => fix.row.id === 'b')?.position === 1 &&
      fixes.find((fix) => fix.row.id === 'c')?.position === 2 &&
      fixes.find((fix) => fix.row.id === 'x')?.position === 0,
    JSON.stringify(fixes),
  );
  check(
    'positions: a deleted line is left alone',
    !fixes.some((fix) => fix.row.id === 'y'),
  );
  check(
    'positions: every kind of document line is covered',
    LINE_SETS.map((set) => set.entity).join(',') ===
      'invoiceLine,billLine,estimateLine,purchaseOrderLine,recurringLine',
    LINE_SETS.map((set) => set.entity).join(','),
  );
}

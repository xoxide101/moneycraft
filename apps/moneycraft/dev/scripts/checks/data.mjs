// Data hygiene: an as-of balance sheet must not count later inventory, and an
// old snapshot must not revive rows deleted after it was taken.

import * as accounting from '../../../js/accounting.js';
import * as state from '../../../js/state.js';
import { deletedAfter, restoreBackup } from '../../../js/backup.js';
import { restoreSnapshot, snapshotNow } from '../../../js/snapshots.js';
import { resetLocal } from '../../../js/store.js';

export default async function (check) {
  /* -------------------------------------------------- inventory as of a date */
  const stockProducts = [{ id: 'inv-1', name: 'Part', trackStock: true, cost: 100, deleted: false }];
  const stockMoves = [
    { id: 'm1', productId: 'inv-1', quantity: 10, unitCost: 100, date: '2026-01-10', deleted: false },
    { id: 'm2', productId: 'inv-1', quantity: -2, unitCost: 100, date: '2026-02-15', deleted: false },
    { id: 'm3', productId: 'inv-1', quantity: 5, unitCost: 120, date: '2026-03-05', deleted: false },
  ];
  const atFeb = accounting.inventoryValuation(stockProducts, stockMoves, { asOf: '2026-02-01' });
  const atMar = accounting.inventoryValuation(stockProducts, stockMoves, { asOf: '2026-03-31' });
  const everything = accounting.inventoryValuation(stockProducts, stockMoves);
  check(
    'inventory valued as of a date ignores later receipts and sales',
    atFeb.value === 1000 && atFeb.quantity === 10 && atMar.value === 1400 && atMar.quantity === 13,
    JSON.stringify({ atFeb: atFeb.value, atMar: atMar.value }),
  );
  check(
    'inventory valuation without a date still counts every movement',
    everything.value === atMar.value && everything.quantity === atMar.quantity,
    JSON.stringify({ everything: everything.value }),
  );

  const sheetData = {
    accounts: [{ id: 'cash-1', name: 'Cash', type: 'cash', openingBalance: 0, deleted: false }],
    products: stockProducts,
    stockMovements: stockMoves,
    invoices: [],
    invoiceLines: [],
    payments: [],
    bills: [],
    billLines: [],
    billPayments: [],
    transactions: [],
    clients: [],
  };
  const febSheet = accounting.balanceSheet(sheetData, '2026-02-01');
  const marSheet = accounting.balanceSheet(sheetData, '2026-03-31');
  const inventoryRow = (sheet) =>
    sheet.assets.find((row) => row.label === 'Inventory at weighted cost')?.value;
  check(
    'a balance sheet counts only the stock it had on its as-of date',
    febSheet.inventoryValue === 1000 &&
      inventoryRow(febSheet) === 1000 &&
      febSheet.totalAssets === 1000 &&
      marSheet.inventoryValue === 1400 &&
      inventoryRow(marSheet) === 1400 &&
      marSheet.totalAssets === 1400,
    JSON.stringify({
      feb: { inventory: febSheet.inventoryValue, assets: febSheet.totalAssets },
      mar: { inventory: marSheet.inventoryValue, assets: marSheet.totalAssets },
    }),
  );

  /* ------------------------------------------ a snapshot keeps later deletions */
  const takenAt = new Date(Date.now() - 60_000).toISOString();
  const trash = [
    { entity: 'account', row: { id: 'gone-after', updatedAt: new Date().toISOString() } },
    { entity: 'account', row: { id: 'gone-before', updatedAt: '2020-01-01T00:00:00.000Z' } },
    { entity: 'account', row: { id: 'no-date' } },
  ];
  const guarded = deletedAfter(trash, takenAt);
  check(
    'only rows deleted after the snapshot are held back',
    guarded.has('gone-after') && !guarded.has('gone-before') && !guarded.has('no-date'),
    JSON.stringify([...guarded]),
  );
  check(
    'a snapshot without a timestamp holds nothing back',
    deletedAfter(trash, '').size === 0,
    String(deletedAfter(trash, '').size),
  );

  await resetLocal();
  state.data.accounts = [];
  const oldRow = { id: 'snap-acc', name: 'Old cash', rev: 0, deleted: false };
  state.data.accounts.push({ ...oldRow });
  const snapshot = await snapshotNow('data check');
  // Move past the snapshot's timestamp so the deletion is unambiguously later.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await state.discard('account', oldRow);
  const kept = await restoreSnapshot(snapshot.id);
  check(
    'restoring a snapshot does not bring back a row deleted after it was taken',
    !state.data.accounts.some((row) => row.id === 'snap-acc') &&
      kept.skipped.length === 1 &&
      kept.restored === 0,
    JSON.stringify(kept),
  );
  const payload = { app: 'moneycraft', version: 1, data: { accounts: [{ ...oldRow }] } };
  const plain = await restoreBackup(payload);
  check(
    'a plain backup restore still writes the rows the file holds',
    state.data.accounts.some((row) => row.id === 'snap-acc') &&
      plain.restored === 1 &&
      plain.skipped.length === 0,
    JSON.stringify(plain),
  );
}

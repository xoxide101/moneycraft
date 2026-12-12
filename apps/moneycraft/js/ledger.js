// Per-account views that are pure arithmetic: the running ledger and the
// starting balances used to convert books from another system. Both stay out
// of the views so they can be checked without a browser.

import { isDerivedType, accountTypeClass } from './accountTypes.js';

/**
 * Every row on one account, with the balance after each row. Rows are oldest
 * first while the running balance is worked out, then ordered for display.
 * The final balance always equals openingBalance + all rows, the same number
 * the rest of the app calls the account balance.
 */
export function accountLedger(account, transactions = [], { sort = 'dateDesc', limit = 300 } = {}) {
  const opening = Number(account?.openingBalance) || 0;
  const rows = transactions
    .filter((tx) => tx && !tx.deleted && tx.accountId === account.id)
    .sort(
      (a, b) =>
        String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
    );

  let running = opening;
  const withBalance = rows.map((tx) => {
    running += Number(tx.amount) || 0;
    return { tx, balance: running };
  });

  const cleared = rows.filter((tx) => tx.cleared);
  const uncleared = rows.filter((tx) => !tx.cleared);
  const ordered = sort === 'dateAsc' ? withBalance : withBalance.slice().reverse();

  return {
    opening,
    balance: running,
    clearedBalance:
      opening + cleared.reduce((total, tx) => total + (Number(tx.amount) || 0), 0),
    uncleared: uncleared.reduce((total, tx) => total + (Number(tx.amount) || 0), 0),
    unclearedCount: uncleared.length,
    income: rows
      .filter((tx) => Number(tx.amount) > 0 && !tx.transferId)
      .reduce((total, tx) => total + (Number(tx.amount) || 0), 0),
    spending: rows
      .filter((tx) => Number(tx.amount) < 0 && !tx.transferId)
      .reduce((total, tx) => total + Math.abs(Number(tx.amount) || 0), 0),
    total: rows.length,
    rows: ordered.slice(0, Math.max(1, limit)),
    truncated: rows.length > limit,
  };
}

/**
 * Opening balances for a conversion, grouped the way the balance sheet reads:
 * assets, liabilities (shown as money owed) and equity, with the leftover
 * difference. Receivables, inventory and payables are left out because open
 * invoices, bills and stock already calculate them.
 */
export function startingBalances(data = {}) {
  const rows = (data.accounts || [])
    .filter((account) => !account.deleted && !account.archived)
    .map((account) => {
      const classification = accountTypeClass(account.type)?.value || '';
      return {
        account,
        classification,
        derived: isDerivedType(account.type),
        opening: Number(account.openingBalance) || 0,
      };
    })
    .filter((row) => ['asset', 'liability', 'equity'].includes(row.classification));

  const editable = rows.filter((row) => !row.derived);
  const total = (list, valueOf) => list.reduce((sum, row) => sum + valueOf(row), 0);
  const assets = editable.filter((row) => row.classification === 'asset');
  const liabilities = editable.filter((row) => row.classification === 'liability');
  const equity = editable.filter((row) => row.classification === 'equity');

  const totalAssets = total(assets, (row) => row.opening);
  const totalLiabilities = total(liabilities, (row) => Math.abs(Math.min(0, row.opening)));
  const totalEquity = total(equity, (row) => row.opening);
  const difference = totalAssets - totalLiabilities - totalEquity;

  return {
    rows: editable,
    derived: rows.filter((row) => row.derived),
    totalAssets,
    totalLiabilities,
    totalEquity,
    difference,
    balanced: difference === 0,
  };
}

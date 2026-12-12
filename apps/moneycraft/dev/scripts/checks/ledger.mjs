// The per-account ledger and the starting-balance conversion: running balances,
// cleared split, ordering, and the assets = liabilities + equity check.

import { accountLedger, startingBalances } from '../../../js/ledger.js';

function tx(overrides = {}) {
  return {
    id: 't1',
    accountId: 'a1',
    date: '2026-12-01',
    amount: -1000,
    cleared: true,
    createdAt: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

export default async function ledgerChecks(check) {
  const account = { id: 'a1', openingBalance: 100000, currency: 'USD' };
  const rows = [
    tx({ id: 't1', date: '2026-12-01', amount: -1000 }),
    tx({ id: 't2', date: '2026-12-02', amount: 5000, createdAt: '2026-12-02T09:00:00.000Z' }),
    tx({
      id: 't3',
      date: '2026-12-02',
      amount: -500,
      cleared: false,
      createdAt: '2026-12-02T10:00:00.000Z',
    }),
    tx({ id: 't4', amount: -9999, deleted: true }),
    tx({ id: 't5', accountId: 'a2', amount: -9999 }),
    tx({
      id: 't6',
      date: '2026-12-03',
      amount: -7000,
      transferId: 'xfer-1',
      createdAt: '2026-12-03T09:00:00.000Z',
    }),
  ];

  const ledger = accountLedger(account, rows);
  check(
    'ledger: the balance is the opening balance plus every live row',
    ledger.balance === 96500,
    String(ledger.balance),
  );
  check(
    'ledger: deleted rows and other accounts are left out',
    ledger.total === 4,
    String(ledger.total),
  );
  check(
    'ledger: the newest row comes first and carries the final balance',
    ledger.rows[0]?.tx.id === 't6' && ledger.rows[0]?.balance === 96500,
    JSON.stringify(ledger.rows.map((row) => `${row.tx.id}:${row.balance}`)),
  );
  check(
    'ledger: oldest first starts from the opening balance',
    accountLedger(account, rows, { sort: 'dateAsc' }).rows[0]?.balance === 99000,
    String(accountLedger(account, rows, { sort: 'dateAsc' }).rows[0]?.balance),
  );
  check(
    'ledger: the balance after each row is cumulative',
    (() => {
      const ascending = accountLedger(account, rows, { sort: 'dateAsc' }).rows;
      return (
        ascending.length === 4 &&
        ascending[0].balance === 99000 &&
        ascending[1].balance === 104000 &&
        ascending[2].balance === 103500 &&
        ascending[3].balance === 96500
      );
    })(),
  );
  check(
    'ledger: cleared balance leaves pending rows out',
    ledger.clearedBalance === 97000 && ledger.uncleared === -500 && ledger.unclearedCount === 1,
    `${ledger.clearedBalance}/${ledger.uncleared}/${ledger.unclearedCount}`,
  );
  check(
    'ledger: in/out totals ignore transfers',
    ledger.income === 5000 && ledger.spending === 1500,
    `${ledger.income}/${ledger.spending}`,
  );
  check(
    'ledger: a long account is cut to the limit and says so',
    (() => {
      const cut = accountLedger(account, rows, { limit: 2 });
      return cut.rows.length === 2 && cut.truncated === true && cut.total === 4;
    })(),
  );
  check(
    'ledger: an account with no rows still shows its opening balance',
    (() => {
      const empty = accountLedger(account, []);
      return empty.balance === 100000 && empty.rows.length === 0 && empty.total === 0;
    })(),
  );

  /* ------------------------------------------------------ starting balances */

  const book = startingBalances({
    accounts: [
      { id: 'a1', name: 'Bank', type: 'checking', openingBalance: 100000 },
      { id: 'a2', name: 'Visa', type: 'visa', openingBalance: -20000 },
      { id: 'a3', name: 'Owner equity', type: 'equity', openingBalance: 80000 },
      { id: 'a4', name: 'Receivable', type: 'receivable', openingBalance: 5000 },
      { id: 'a5', name: 'Old', type: 'savings', openingBalance: 999, archived: true },
      { id: 'a6', name: 'Gone', type: 'checking', openingBalance: 999, deleted: true },
      { id: 'a7', name: 'Brokerage', type: 'investment', openingBalance: 25000 },
    ],
  });
  check(
    'starting balances: assets, liabilities and equity are totalled by class',
    book.totalAssets === 125000 && book.totalLiabilities === 20000 && book.totalEquity === 80000,
    `${book.totalAssets}/${book.totalLiabilities}/${book.totalEquity}`,
  );
  check(
    'starting balances: the difference is assets minus liabilities and equity',
    book.difference === 25000 && book.balanced === false,
    String(book.difference),
  );
  check(
    'starting balances: derived and archived accounts are not editable rows',
    book.rows.length === 4 &&
      book.derived.length === 1 &&
      book.derived[0].account.id === 'a4' &&
      !book.rows.some((row) => ['a5', 'a6'].includes(row.account.id)),
    JSON.stringify(book.rows.map((row) => row.account.id)),
  );
  check(
    'starting balances: a balanced set reports balanced',
    (() => {
      const balanced = startingBalances({
        accounts: [
          { id: 'b1', name: 'Bank', type: 'checking', openingBalance: 100000 },
          { id: 'b2', name: 'Visa', type: 'visa', openingBalance: -20000 },
          { id: 'b3', name: 'Owner equity', type: 'equity', openingBalance: 80000 },
        ],
      });
      return balanced.difference === 0 && balanced.balanced;
    })(),
  );
}

// Boolean search, the global result list, spending trends and recent searches.
// No DOM or database needed.

import {
  clearRecentSearches,
  compileQuery,
  loadRecentSearches,
  rememberSearch,
  searchAll,
  spendingTrends,
  transactionRecord,
} from '../../../js/search.js';

function record(text, fields = {}) {
  return { text, fields };
}

function errorOf(query) {
  return compileQuery(query).error;
}

export default async function searchChecks(check) {
  /* ------------------------------------------------------------- boolean */

  const coffeeFood = record(['Coffee shop', 'food lunch'], {});
  const coffeeOnly = record(['Coffee shop'], {});
  check(
    'search: two words must both match',
    compileQuery('coffee food').test(coffeeFood) &&
      !compileQuery('coffee food').test(coffeeOnly),
  );
  check(
    'search: OR accepts either side',
    compileQuery('coffee OR tea').test(coffeeOnly) &&
      compileQuery('coffee OR tea').test(record(['Tea house'], {})),
  );
  check(
    'search: NOT excludes, and a leading - does too',
    !compileQuery('coffee NOT lunch').test(coffeeFood) &&
      !compileQuery('coffee -lunch').test(coffeeFood) &&
      compileQuery('coffee -tea').test(coffeeFood),
  );
  check(
    'search: parentheses group before AND',
    compileQuery('(coffee OR tea) AND milk').test(record(['Coffee with milk'], {})) &&
      !compileQuery('(coffee OR tea) AND milk').test(record(['Coffee'], {})),
  );
  check(
    'search: a quoted phrase keeps its spaces',
    compileQuery('"acme ltd"').test(record(['Invoice for Acme Ltd'], {})) &&
      !compileQuery('"acme ltd"').test(record(['Acme and Ltd partners'], {})),
  );
  check(
    'search: matching ignores case',
    compileQuery('COFFEE').test(record(['coffee'], {})),
  );

  /* ------------------------------------------------------- field filters */

  const officeTx = record(['Printer paper', 'paid by card'], {
    payee: 'Office Depot',
    note: 'Printer paper',
    category: 'Office supplies',
    account: 'Main checking',
    amount: 129.9,
    date: '2026-12-02',
    type: 'expense',
    cleared: 'cleared',
  });
  check(
    'search: category: limits the match',
    compileQuery('category:office').test(officeTx) &&
      !compileQuery('category:travel').test(officeTx),
  );
  check(
    'search: a quoted field value keeps spaces',
    compileQuery('category:"Office supplies"').test(officeTx) &&
      !compileQuery('category:"Office supplies"').test(record(['x'], { category: 'Office' })),
  );
  check(
    'search: a field does not read the other text',
    !compileQuery('payee:travel').test(officeTx) &&
      compileQuery('printer').test(officeTx),
  );
  check(
    'search: amount> compares money',
    compileQuery('amount>100').test(officeTx) &&
      !compileQuery('amount>200').test(officeTx) &&
      compileQuery('amount<=130').test(officeTx),
  );
  check(
    'search: date>= and date: compare dates',
    compileQuery('date>=2026-12-01').test(officeTx) &&
      !compileQuery('date>=2026-12-03').test(officeTx) &&
      compileQuery('date:2026-12').test(officeTx) &&
      !compileQuery('date:2026-11').test(officeTx),
  );
  check(
    'search: field names are case-insensitive',
    compileQuery('CATEGORY:office').test(officeTx),
  );
  check(
    'search: a bare number compares nothing implicitly',
    !compileQuery('129.90').test(officeTx),
  );

  /* -------------------------------------------------------------- errors */

  check('search: an empty query matches everything', compileQuery('   ').test(record([], {})));
  check(
    'search: an unclosed quote is reported',
    /closing quote/.test(errorOf('payee:"acme')),
  );
  check('search: a missing ")" is reported', /matching/.test(errorOf('(coffee OR tea')));
  check('search: a stray ")" is reported', /matching/.test(errorOf('coffee)')));
  check('search: a trailing operator is reported', /ends with an operator/.test(errorOf('coffee AND')));
  check('search: empty parentheses are reported', /empty/.test(errorOf('coffee AND ()')));
  check('search: an unknown field is reported', /Unknown field/.test(errorOf('colour:red')));
  check(
    'search: a bad query matches nothing rather than everything',
    !compileQuery('coffee AND').test(coffeeFood),
  );

  /* ------------------------------------------------------ transaction doc */

  const txRecord = transactionRecord(
    {
      payee: 'Acme Ltd',
      notes: 'paper',
      checkNumber: '1001',
      amount: -129900,
      date: '2026-12-02',
      accountId: 'a1',
      categoryId: 'c1',
      contactId: 'cl1',
      projectId: 'p1',
      cleared: true,
    },
    {
      categoryName: () => 'Office supplies',
      accountName: () => 'Main checking',
      contactName: () => 'Acme Ltd',
      projectName: () => 'Website',
    },
  );
  check(
    'search: a transaction carries its names and type',
    compileQuery('account:"Main checking" AND category:office').test(txRecord) &&
      compileQuery('type:expense AND cleared:cleared').test(txRecord) &&
      compileQuery('amount>1000').test(txRecord),
    JSON.stringify(txRecord.fields),
  );

  /* -------------------------------------------------------------- trends */

  const categories = [
    { id: 'c1', name: 'Office' },
    { id: 'c2', name: 'Dining' },
    { id: 'c3', name: 'Travel' },
  ];
  const trends = spendingTrends(
    {
      categories,
      transactions: [
        // November: Office 100.00, Dining 50.00
        { id: 'n1', date: '2026-11-05', amount: -10000, payee: 'Acme', categoryId: 'c1' },
        { id: 'n2', date: '2026-11-09', amount: -5000, payee: 'Cafe', categoryId: 'c2' },
        // December: Office 300.00, Travel 70.00
        { id: 'd1', date: '2026-12-02', amount: -30000, payee: 'Acme', categoryId: 'c1' },
        { id: 'd2', date: '2026-12-04', amount: -7000, payee: 'Travel Co', categoryId: 'c3' },
        // Ignored: income, a transfer, a deleted row and another month.
        { id: 'i1', date: '2026-12-04', amount: 90000, payee: 'Client', categoryId: 'c1' },
        { id: 'x1', date: '2026-12-04', amount: -99999, payee: 'Transfer', transferId: 't1' },
        { id: 'd3', date: '2026-10-04', amount: -11111, payee: 'Old', categoryId: 'c1' },
        { id: 'd4', date: '2026-12-04', amount: -22222, payee: 'Gone', categoryId: 'c1', deleted: true },
      ],
    },
    { month: '2026-12', limit: 6 },
  );
  check(
    'trends: totals only count money out for the two months',
    trends.currentTotal === 37000 && trends.previousTotal === 15000,
    `${trends.currentTotal}/${trends.previousTotal}`,
  );
  check(
    'trends: categories are ordered by the size of the move',
    trends.categories.map((row) => row.name).join(',') === 'Office,Travel,Dining',
    JSON.stringify(trends.categories.map((row) => `${row.name}:${row.change}`)),
  );
  check(
    'trends: a new category is marked new',
    trends.categories.find((row) => row.name === 'Travel')?.direction === 'new',
  );
  check(
    'trends: a category with no spending this month is marked gone',
    trends.categories.find((row) => row.name === 'Dining')?.direction === 'gone',
  );
  check(
    'trends: the percent change is against last month',
    trends.categories.find((row) => row.name === 'Office')?.percent === 200,
  );
  check(
    'trends: payees move too',
    trends.payees[0]?.name === 'Acme' && trends.payees[0]?.change === 20000,
    JSON.stringify(trends.payees),
  );
  const emptyTrends = spendingTrends({ transactions: [], categories: [] }, { month: '2026-12' });
  check(
    'trends: no spending is an empty list, not an error',
    emptyTrends.categories.length === 0 && emptyTrends.currentTotal === 0,
  );

  /* ------------------------------------------------------- searchAll data */

  const data = {
    accounts: [
      { id: 'a1', name: 'Main checking', type: 'checking', currency: 'USD', openingBalance: 100000 },
    ],
    categories: [{ id: 'c1', name: 'Office supplies' }],
    clients: [{ id: 'cl1', name: 'Acme Ltd', email: 'billing@acme.test', kind: 'client' }],
    projects: [{ id: 'p1', name: 'Website', clientId: 'cl1' }],
    products: [{ id: 'pr1', sku: 'SKU-1', name: 'Coffee beans', group: 'Food', price: 1500 }],
    transactions: [
      {
        id: 't1',
        accountId: 'a1',
        categoryId: 'c1',
        projectId: 'p1',
        contactId: 'cl1',
        payee: 'Acme Ltd',
        notes: 'printer paper',
        amount: -129900,
        date: '2026-12-02',
        cleared: true,
      },
      {
        id: 't2',
        accountId: 'a1',
        payee: 'Cafe',
        amount: -500,
        date: '2026-12-04',
        cleared: false,
      },
    ],
    invoices: [
      {
        id: 'inv1',
        number: 'INV-2026-0042',
        clientId: 'cl1',
        status: 'sent',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
      },
    ],
    invoiceLines: [],
    payments: [],
    bills: [
      {
        id: 'b1',
        number: 'BILL-2026-0007',
        clientId: 'cl1',
        status: 'open',
        issueDate: '2026-12-01',
        dueDate: '2026-12-15',
      },
    ],
    billLines: [],
    billPayments: [],
    estimates: [],
  };

  const found = searchAll(data, 'acme');
  check(
    'search all: a name finds transactions, invoices, bills and contacts',
    ['transactions', 'invoices', 'bills', 'contacts'].every((key) =>
      found.groups.some((group) => group.key === key),
    ),
    JSON.stringify(found.groups.map((group) => group.key)),
  );
  check(
    'search all: a document number finds just that document',
    searchAll(data, 'INV-2026-0042').groups.map((group) => group.key).join(',') === 'invoices',
    JSON.stringify(searchAll(data, 'INV-2026-0042').groups.map((group) => group.key)),
  );
  check(
    'search all: an item SKU finds the item',
    searchAll(data, 'sku-1').groups.some((group) => group.key === 'items'),
  );
  check(
    'search all: boolean operators combine with fields',
    searchAll(data, 'category:office AND amount>100').groups.map((group) => group.key).join(',') ===
      'transactions',
    JSON.stringify(searchAll(data, 'category:office AND amount>100').groups.map((group) => group.key)),
  );
  check(
    'search all: NOT removes matches',
    searchAll(data, 'acme NOT paper').groups.every((group) => group.key !== 'transactions'),
    JSON.stringify(searchAll(data, 'acme NOT paper').groups.map((group) => group.key)),
  );
  check(
    'search all: nothing matching is an empty list',
    searchAll(data, 'zzz-nothing').groups.length === 0,
  );
  check(
    'search all: a broken query is an error, not a crash',
    /Unknown field/.test(searchAll(data, 'colour:red').error),
  );

  /* ---------------------------------------------------------- recent list */

  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  };
  rememberSearch('acme', storage);
  rememberSearch('amount>50', storage);
  rememberSearch('acme', storage);
  const recent = loadRecentSearches(storage);
  check(
    'search: recent searches are newest first without duplicates',
    recent.join(',') === 'acme,amount>50',
    JSON.stringify(recent),
  );
  for (let index = 0; index < 8; index += 1) rememberSearch(`query ${index}`, storage);
  check(
    'search: recent searches keep at most six',
    loadRecentSearches(storage).length === 6,
    String(loadRecentSearches(storage).length),
  );
  clearRecentSearches(storage);
  check('search: recent searches can be cleared', loadRecentSearches(storage).length === 0);
}

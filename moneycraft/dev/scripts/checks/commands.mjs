// The command engine: parsing, resolution, money movement, payments, dry run
// and the read views. Every command goes through the same adapter the app uses,
// so these checks also prove the API/AI entry point writes real rows.

import { runCommand } from '../../../js/commands.js';

function world(overrides = {}) {
  const data = {
    accounts: [
      {
        id: 'acct-checking',
        name: 'Chequing',
        code: '1010',
        type: 'checking',
        currency: 'USD',
        openingBalance: 100000,
        overdraftLimit: 0,
      },
      {
        id: 'acct-savings',
        name: 'Savings',
        code: '1020',
        type: 'savings',
        currency: 'USD',
        openingBalance: 50000,
        overdraftLimit: 0,
      },
    ],
    categories: [
      { id: 'cat-food', name: 'Food', code: '5000', kind: 'expense' },
      { id: 'cat-salary', name: 'Salary', code: '4000', kind: 'income' },
    ],
    clients: [{ id: 'cli-acme', name: 'Acme Ltd', kind: 'customer', accountNumber: 'ACME-1' }],
    projects: [],
    products: [],
    stockMovements: [],
    transactions: [],
    invoices: [
      {
        id: 'inv-1',
        number: 'INV-2026-0001',
        clientId: 'cli-acme',
        status: 'sent',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        currency: 'USD',
        taxBp: 0,
        discountType: '',
        discountValue: 0,
      },
      {
        id: 'inv-draft',
        number: 'INV-2026-0002',
        clientId: 'cli-acme',
        status: 'draft',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        currency: 'USD',
        taxBp: 0,
        discountType: '',
        discountValue: 0,
      },
    ],
    invoiceLines: [
      { id: 'line-1', invoiceId: 'inv-1', quantity: 100, unitPrice: 5000, taxBp: null, position: 0 },
      { id: 'line-2', invoiceId: 'inv-draft', quantity: 100, unitPrice: 2000, taxBp: null, position: 0 },
    ],
    payments: [],
    bills: [
      {
        id: 'bill-1',
        number: 'BILL-2026-0001',
        clientId: 'cli-acme',
        status: 'open',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        currency: 'USD',
        taxBp: 0,
      },
    ],
    billLines: [
      { id: 'bline-1', billId: 'bill-1', quantity: 100, unitPrice: 2000, taxBp: null, position: 0 },
    ],
    billPayments: [],
    ...overrides,
  };

  const lists = {
    transaction: 'transactions',
    payment: 'payments',
    billPayment: 'billPayments',
    bill: 'bills',
  };
  const writes = [];

  async function commit(entity, row, type = 'create') {
    writes.push({ entity, row, type });
    const list = data[lists[entity]];
    if (Array.isArray(list)) {
      const at = list.findIndex((item) => item.id === row.id);
      if (at >= 0) list[at] = row;
      else list.push(row);
    }
    return row;
  }

  return {
    data,
    writes,
    commit,
    commitMany: (entries) => Promise.all(entries.map((entry) => commit(entry.entity, entry.row, entry.type))),
  };
}

function run(text, book, options) {
  return runCommand(text, book, options);
}

export default async function commandChecks(check) {
  let book = world();
  let result = await run(
    'spend 12.50 at "Blue Bottle" from Chequing category Food date 2026-12-04 note "team coffee"',
    book,
  );
  const spent = book.data.transactions[0];
  check(
    'commands: spend creates one negative register row with resolved names',
    result.ok &&
      spent?.payee === 'Blue Bottle' &&
      spent.amount === -1250 &&
      spent.accountId === 'acct-checking' &&
      spent.categoryId === 'cat-food' &&
      spent.date === '2026-12-04' &&
      spent.notes === 'team coffee',
    result.error || JSON.stringify(spent),
  );
  check(
    'commands: spend reports the new balance',
    result.ok && result.data.balance === 98750 && /Spent \$12\.50/.test(result.summary),
    result.summary,
  );
  check('commands: spend wrote through the adapter', book.writes.length === 1);

  result = await run('receive 250 Acme into Savings category Salary date 2026-12-05', book);
  const received = book.data.transactions[1];
  check(
    'commands: receive is positive and resolves the account',
    result.ok && received.amount === 25000 && received.accountId === 'acct-savings',
    result.error,
  );

  result = await run('transfer 100 from Chequing to Savings date 2026-12-05', book);
  const transferRows = book.data.transactions.filter((row) => row.transferId);
  check(
    'commands: transfer writes both sides with one transfer id',
    result.ok &&
      transferRows.length === 2 &&
      transferRows.every((row) => row.transferId === result.data.transferId) &&
      transferRows.find((row) => row.accountId === 'acct-checking').amount === -10000 &&
      transferRows.find((row) => row.accountId === 'acct-savings').amount === 10000,
    result.error || JSON.stringify(transferRows),
  );
  check(
    'commands: transfer refuses the same account on both sides',
    !(await run('transfer 10 from Chequing to Chequing', book)).ok,
  );

  result = await run('pay invoice INV-2026-0001 from Chequing date 2026-12-05', book);
  const payment = book.data.payments[0];
  const mirror = book.data.transactions.find((row) => row.id === payment?.transactionId);
  check(
    'commands: pay invoice defaults to the full amount and writes a payment plus register row',
    result.ok &&
      payment?.amount === 5000 &&
      payment.invoiceId === 'inv-1' &&
      payment.method === 'transfer' &&
      mirror?.amount === 5000 &&
      /\[payment\]/.test(mirror?.notes || ''),
    result.error || JSON.stringify({ payment, mirror }),
  );
  check(
    'commands: paying the invoice again is refused',
    !(await run('pay invoice INV-2026-0001 from Chequing', book)).ok,
  );
  check(
    'commands: paying a draft invoice is refused',
    !(await run('pay invoice INV-2026-0002 from Chequing', book)).ok,
  );
  check(
    'commands: overpaying an invoice is refused',
    (() => {
      const other = world({
        invoices: [
          {
            id: 'inv-3',
            number: 'INV-2026-0003',
            clientId: 'cli-acme',
            status: 'sent',
            issueDate: '2026-12-01',
            dueDate: '2026-12-31',
            currency: 'USD',
            taxBp: 0,
          },
        ],
        invoiceLines: [
          { id: 'line-3', invoiceId: 'inv-3', quantity: 100, unitPrice: 1000, taxBp: null, position: 0 },
        ],
      });
      return run('pay invoice INV-2026-0003 amount 50 from Chequing', other);
    })().then((outcome) => !outcome.ok),
  );

  book = world();
  result = await run('pay bill BILL-2026-0001 from Chequing date 2026-12-05', book);
  const bill = book.data.bills[0];
  const billPayment = book.data.billPayments[0];
  const billRow = book.data.transactions.find((row) => row.id === billPayment?.transactionId);
  check(
    'commands: pay bill writes the expense, payment and marks the bill paid',
    result.ok &&
      billPayment?.amount === 2000 &&
      bill.status === 'paid' &&
      billRow?.amount === -2000 &&
      /\[bill\]/.test(billRow?.notes || ''),
    result.error || JSON.stringify({ bill, billPayment, billRow }),
  );
  check(
    'commands: a cheque payment needs a cheque number',
    !(await run('pay bill BILL-2026-0001 from Chequing method cheque', world())).ok,
  );
  const partBook = world();
  result = await run('pay bill BILL-2026-0001 amount 5 from Chequing', partBook);
  check(
    'commands: a part payment leaves the bill open with the balance owing',
    result.ok && result.data.remaining === 1500 && partBook.data.bills[0].status === 'open',
    result.error,
  );

  book = world();
  result = await run(
    'spend 2000 Coffee from Chequing date 2026-12-05',
    book,
  );
  check('commands: overdraft limit stops a spend before writing', !result.ok && book.writes.length === 0);

  const locked = world();
  locked.data.accounts[0].reconciledThrough = '2026-12-05';
  result = await run('spend 10 Coffee from Chequing date 2026-12-04', locked);
  check('commands: a reconciled date cannot be changed', !result.ok && locked.writes.length === 0);

  const duplicate = world();
  duplicate.data.accounts.push({
    id: 'acct-checking-2',
    name: 'Chequing',
    type: 'checking',
    currency: 'USD',
    openingBalance: 0,
    overdraftLimit: 0,
  });
  result = await run('spend 10 Coffee from Chequing', duplicate);
  check(
    'commands: an ambiguous account is refused with the choices',
    !result.ok && /matches more than one account/i.test(result.error || ''),
    result.error,
  );

  book = world();
  result = await run('spend 5 Coffee from Chequing --dry-run', book);
  check(
    'commands: dry run validates without writing',
    result.ok && result.dryRun === true && book.writes.length === 0 && result.writes?.length === 1,
    JSON.stringify(result),
  );

  book = world();
  result = await run(
    { command: 'spend', amount: 7.25, payee: 'Corner Store', account: 'Chequing' },
    book,
  );
  check(
    'commands: structured command objects run through the same path',
    result.ok && book.data.transactions[0]?.amount === -725,
    result.error,
  );

  book = world();
  result = await run('accounts', book);
  check('commands: accounts lists every balance', result.ok && result.lines.length === 3);
  result = await run('balance Chequing', book);
  check(
    'commands: balance shows opening, cleared and pending',
    result.ok && result.data.balance === 100000 && /Opening/.test(result.lines.join('\n')),
  );
  result = await run('register limit 5', book);
  check('commands: an empty register says so', result.ok && result.lines.length === 1);
  result = await run('invoices', book);
  check(
    'commands: invoices lists only what is still owed',
    result.ok && result.data.invoices.length === 1 && result.data.invoices[0].number === 'INV-2026-0001',
  );
  result = await run('bills', book);
  check('commands: bills lists open bills', result.ok && result.data.bills[0]?.number === 'BILL-2026-0001');
  result = await run('find Acme', book);
  check(
    'commands: find searches contacts and invoices',
    result.ok && result.data.matches.clients.length === 1 && result.data.matches.invoices.length === 2,
  );
  result = await run('help', book);
  check('commands: help lists the language', result.ok && /pay invoice/.test(result.lines.join('\n')));
  result = await run('frobnicate 1', book);
  check('commands: an unknown command explains itself', !result.ok && /Unknown command/.test(result.error));
}

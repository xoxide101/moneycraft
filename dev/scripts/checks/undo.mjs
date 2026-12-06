// Undo, multi-undo, checkpoints and persistence, exercised through the command
// engine so the same paths the command bar and API use are covered.

import { runCommand } from '../../../js/commands.js';
import { createUndoStore } from '../../../js/undo.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function world(overrides = {}) {
  const data = {
    accounts: [
      {
        id: 'acct-checking',
        name: 'Chequing',
        type: 'checking',
        currency: 'USD',
        openingBalance: 100000,
        overdraftLimit: 0,
      },
    ],
    categories: [
      { id: 'cat-food', name: 'Food', kind: 'expense' },
      { id: 'cat-salary', name: 'Salary', kind: 'income' },
    ],
    clients: [{ id: 'cli-acme', name: 'Acme Ltd', kind: 'customer' }],
    transactions: [],
    bills: [
      {
        id: 'bill-1',
        number: 'BILL-1',
        clientId: 'cli-acme',
        status: 'open',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        currency: 'USD',
        taxBp: 0,
      },
    ],
    billLines: [{ id: 'bline-1', billId: 'bill-1', quantity: 100, unitPrice: 2000, position: 0 }],
    billPayments: [],
    ...overrides,
  };

  const collection = {
    transaction: 'transactions',
    bill: 'bills',
    billPayment: 'billPayments',
    payment: 'payments',
  };

  const commit = async (entity, row, type) => {
    const list = data[collection[entity]];
    const at = list.findIndex((item) => item.id === row.id);
    if (type === 'delete' || row.deleted) {
      if (at >= 0) list.splice(at, 1);
      return { ...row, deleted: true };
    }
    if (at >= 0) list[at] = row;
    else list.push(row);
    return row;
  };

  const adapter = {
    data,
    commit,
    commitMany: (entries) =>
      Promise.all(entries.map((entry) => commit(entry.entity, entry.row, entry.type))),
    schedule: () => {},
  };
  adapter.undo = createUndoStore({
    storage: overrides.storage,
    data,
    commitMany: (entries) => adapter.commitMany(entries),
  });
  return adapter;
}

export default async function undoChecks(check) {
  const storage = memoryStorage();
  const book = world({ storage });

  let result = await runCommand('spend 10 Coffee from Chequing date 2026-12-05', book);
  check('undo: a write is recorded after it succeeds', result.ok && book.undo.list().length === 1, result.error);
  const first = book.data.transactions[0];

  result = await runCommand('spend 20 Lunch from Chequing date 2026-12-05', book);
  check('undo: two commands stack in order', result.ok && book.undo.list().length === 2, result.error);

  result = await runCommand('undo', book);
  const afterUndo = book.data.transactions;
  check(
    'undo: the last command is reversed',
    result.ok && afterUndo.length === 1 && afterUndo[0].id === first.id,
    result.error || JSON.stringify(afterUndo),
  );
  check('undo: the remaining write is still there', result.ok && book.undo.list().length === 1);

  result = await runCommand('spend 5 Tea from Chequing date 2026-12-05', book);
  result = await runCommand('spend 7 Bun from Chequing date 2026-12-05', book);
  result = await runCommand('undo 2', book);
  check(
    'undo: undo 2 reverses two commands at once',
    result.ok && book.data.transactions.length === 1 && book.undo.list().length === 1,
    result.error || JSON.stringify(book.data.transactions),
  );

  // Checkpoints: set a point, run more commands, return to it.
  await runCommand('spend 1 One from Chequing date 2026-12-05', book);
  await runCommand('spend 2 Two from Chequing date 2026-12-05', book);
  result = await runCommand('checkpoint stocktake', book);
  check('undo: a named checkpoint is stored', result.ok && book.undo.checkpoints()[0]?.name === 'stocktake', result.error);
  await runCommand('spend 3 Three from Chequing date 2026-12-05', book);
  await runCommand('spend 4 Four from Chequing date 2026-12-05', book);

  result = await runCommand('undo to stocktake', book);
  check(
    'undo: undo to a checkpoint reverses only the commands after it',
    result.ok && result.data.count === 2 && book.data.transactions.length === 3,
    result.error || JSON.stringify({ count: result.data?.count, rows: book.data.transactions.length }),
  );
  check(
    'undo: the checkpoint stays where it was',
    book.undo.checkpoints()[0]?.at === 3 && book.undo.checkpoints()[0]?.undoable === 0,
    JSON.stringify(book.undo.checkpoints()),
  );

  result = await runCommand('checkpoints', book);
  check('undo: checkpoints lists the point and its depth', result.ok && /stocktake/.test(result.lines.join(' ')), result.error);

  result = await runCommand('history', book);
  check('undo: history lists the remaining commands', result.ok && result.data.history.length === 3, result.error);

  // Persistence: a new store on the same storage can still undo.
  const reloaded = world({ storage });
  reloaded.data.transactions = JSON.parse(JSON.stringify(book.data.transactions));
  const beforeReload = reloaded.data.transactions.length;
  result = await runCommand('undo', reloaded);
  check(
    'undo: history survives a reload',
    result.ok && reloaded.data.transactions.length === beforeReload - 1,
    result.error || JSON.stringify({ before: beforeReload, after: reloaded.data.transactions.length }),
  );

  // Undoing an update puts the old row back, not just deleting the new one.
  const billBook = world({ storage: memoryStorage() });
  result = await runCommand('pay bill BILL-1 from Chequing date 2026-12-05', billBook);
  check(
    'undo: a bill payment writes three rows',
    result.ok && billBook.undo.list().length === 1 && billBook.data.bills[0].status === 'paid',
    result.error,
  );
  result = await runCommand('undo', billBook);
  check(
    'undo: a bill payment is reversed, including the bill status',
    result.ok &&
      billBook.data.bills[0].status === 'open' &&
      billBook.data.billPayments.length === 0 &&
      billBook.data.transactions.length === 0,
    result.error || JSON.stringify(billBook.data),
  );

  // A row changed after the command must not be silently overwritten.
  const stale = world({ storage: memoryStorage() });
  await runCommand('spend 10 Coffee from Chequing date 2026-12-05', stale);
  stale.data.transactions[0].amount = -999;
  result = await runCommand('undo', stale);
  check(
    'undo: a changed row refuses the reversal instead of overwriting it',
    !result.ok && /changed after/i.test(result.error) && stale.data.transactions[0].amount === -999,
    result.error || JSON.stringify(stale.data.transactions),
  );
  check('undo: a refused reversal stays on the stack', stale.undo.list().length === 1);

  // A storage failure leaves the whole command on the stack, not a half-undo.
  const failing = world({ storage: memoryStorage() });
  await runCommand('spend 10 Coffee from Chequing date 2026-12-05', failing);
  failing.commitMany = async () => {
    throw new Error('disk full');
  };
  result = await runCommand('undo', failing);
  check(
    'undo: a failed batch keeps the books and the stack unchanged',
    !result.ok && failing.data.transactions.length === 1 && failing.undo.list().length === 1,
    result.error || JSON.stringify(failing.data.transactions),
  );

  // A failed command is not recorded.
  const failed = world({ storage: memoryStorage() });
  result = await runCommand('spend 999999 Coffee from Chequing', failed);
  check('undo: a refused command is not added to the stack', !result.ok && failed.undo.list().length === 0, result.error);

  // Undo must not record itself as another command.
  result = await runCommand('undo', failed);
  check('undo: an empty stack reports nothing to undo', !result.ok && /nothing to undo/i.test(result.error), result.error);

  const apiStyle = world({ storage: memoryStorage() });
  result = await runCommand(
    { command: 'undo', count: 1 },
    apiStyle,
  );
  check('undo: the structured form reaches undo too', !result.ok && /nothing to undo/i.test(result.error), result.error);
}

// One command language for the whole app.
//
// A person types it in the command bar, an AI sends the same text, or an API
// sends the structured object form. Either way the command is resolved against
// the real accounts, contacts, invoices and bills in state, and writes through
// the same commit path as the views. Nothing here touches the DOM, so the same
// module runs in the browser and in the offline checks.
//
// Text form:
//   spend 12.50 at "Blue Bottle" from Chequing category Coffee date 2026-12-05
//   pay invoice INV-2026-0001 from Chequing
//   transfer 250 from Chequing to Savings note "monthly savings"
// Structured form:
//   { command: 'spend', amount: '12.50', payee: 'Blue Bottle', account: 'Chequing' }

import { fmtDate, fmtMoney, parseDate, parseMoney, todayISO, uid } from './lib.js';
import * as model from './model.js';
import * as reconcile from './reconcile.js';
import {
  BILL_METHODS,
  INVOICE_METHODS,
  PaymentError,
  billPaymentEntries,
  invoicePaymentEntries,
} from './payments.js';
import { recordingAdapter } from './recording.js';

export class CommandError extends Error {}

const RESERVED = new Set([
  'from',
  'into',
  'to',
  'account',
  'category',
  'date',
  'note',
  'method',
  'amount',
  'check',
  'cheque',
]);

export const COMMAND_HELP = [
  'balance [account]                     balances, or one account in detail',
  'accounts                              every account and its balance',
  'register [account] [limit N]          recent register rows',
  'find <text>                           search the books',
  'invoices [open]                       invoices still owed, or all',
  'bills [open]                          bills still owed, or all',
  'spend <amount> <payee> [from <account>] [category <name>] [date <date>] [note <text>]',
  'receive <amount> <payee> [into <account>] [category <name>] [date <date>] [note <text>]',
  'transfer <amount> from <account> to <account> [date <date>] [note <text>]',
  'pay invoice <number or contact> [amount <amount>] [from <account>] [date <date>] [method transfer|cash|card|other] [note <text>]',
  'pay bill <number or vendor> [amount <amount>] [from <account>] [date <date>] [method transfer|cheque] [check <number>] [note <text>]',
  'undo [N]                              reverse the last N commands (default 1)',
  'undo to <checkpoint>                  reverse every command since a checkpoint',
  'checkpoint [name]                     mark where undo can return to',
  'checkpoints                           list checkpoints and how far back they are',
  'history                               commands that can still be undone',
  '',
  'Amounts accept 12.50 or $12.50. Names may be quoted. Dates accept 2026-12-05 or 12/5/2026.',
  'Add --dry-run to check a command without saving it.',
];

/* --------------------------------------------------------------- parsing */

function tokenize(text) {
  const tokens = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = pattern.exec(String(text || '')))) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

function takeUntil(tokens, start, stops = RESERVED) {
  const words = [];
  let index = start;
  while (index < tokens.length && !stops.has(tokens[index].toLowerCase())) {
    words.push(tokens[index]);
    index += 1;
  }
  return [words.join(' '), index];
}

function parseText(text) {
  let tokens = tokenize(text);
  const dryRun = tokens.includes('--dry-run') || tokens.includes('--preview');
  tokens = tokens.filter((token) => token !== '--dry-run' && token !== '--preview');

  const command = String(tokens.shift() || '').toLowerCase();
  if (!command) throw new CommandError('Type a command, or help.');

  if (command === 'help' || command === 'commands' || command === '?') {
    return { command: 'help', args: {}, dryRun };
  }
  if (command === 'accounts') return { command, args: {}, dryRun };
  if (command === 'balance') {
    return { command, args: { account: tokens.join(' ') }, dryRun };
  }
  if (command === 'register') {
    const args = {};
    let index = 0;
    while (index < tokens.length) {
      const key = tokens[index].toLowerCase();
      if (key === 'limit') {
        args.limit = Number(tokens[index + 1]);
        index += 2;
      } else {
        args.account = [args.account, tokens[index]].filter(Boolean).join(' ');
        index += 1;
      }
    }
    return { command, args, dryRun };
  }
  if (command === 'find' || command === 'search') {
    return { command: 'find', args: { text: tokens.join(' ') }, dryRun };
  }
  if (command === 'invoices' || command === 'bills') {
    return {
      command,
      args: { all: tokens.some((token) => token.toLowerCase() === 'all') },
      dryRun,
    };
  }
  if (command === 'checkpoints' || command === 'history') {
    return { command, args: {}, dryRun };
  }
  if (command === 'checkpoint') {
    return { command, args: { name: tokens.join(' ').trim() }, dryRun };
  }
  if (command === 'undo') {
    if (tokens[0]?.toLowerCase() === 'to') {
      const name = tokens.slice(1).join(' ').trim();
      if (!name) throw new CommandError('Which checkpoint? Type checkpoints to list them.');
      return { command, args: { to: name }, dryRun };
    }
    if (!tokens.length) return { command, args: { count: 1 }, dryRun };
    const count = Number(tokens[0]);
    if (!Number.isInteger(count) || count < 1) {
      throw new CommandError('Usage: undo [number] or undo to <checkpoint>.');
    }
    return { command, args: { count }, dryRun };
  }

  if (command === 'spend' || command === 'expense' || command === 'receive' || command === 'income') {
    const kind = command === 'spend' || command === 'expense' ? 'spend' : 'receive';
    const amount = tokens.shift();
    if (amount === undefined) throw new CommandError(`Usage: ${kind} <amount> <payee> … — type help.`);
    let payee = '';
    if (tokens[0]?.toLowerCase() === 'at') tokens.shift();
    [payee] = takeUntil(tokens, 0);
    let index = payee ? tokens.findIndex((token) => RESERVED.has(token.toLowerCase())) : 0;
    if (index < 0) index = tokens.length;

    const args = { amount, payee };
    while (index < tokens.length) {
      const key = tokens[index].toLowerCase();
      index += 1;
      if (key === 'note') {
        args.note = tokens.slice(index).join(' ');
        index = tokens.length;
      } else if (key === 'cleared' || key === 'pending') {
        args.cleared = key === 'cleared';
      } else if (key === 'from' || key === 'into' || key === 'account') {
        const [value, next] = takeUntil(tokens, index);
        args.account = value;
        index = next;
      } else if (key === 'category') {
        const [value, next] = takeUntil(tokens, index);
        args.category = value;
        index = next;
      } else if (key === 'date') {
        args.date = tokens[index];
        index += 1;
      } else {
        throw new CommandError(`Unexpected “${tokens[index - 1]}”. Type help for the syntax.`);
      }
    }
    if (!args.payee) throw new CommandError(`Say who the money is ${kind === 'spend' ? 'paid to' : 'received from'}.`);
    return { command: kind, args, dryRun };
  }

  if (command === 'transfer') {
    const amount = tokens.shift();
    if (amount === undefined) throw new CommandError('Usage: transfer <amount> from <account> to <account>.');
    const args = { amount };
    let index = 0;
    while (index < tokens.length) {
      const key = tokens[index].toLowerCase();
      index += 1;
      if (key === 'note') {
        args.note = tokens.slice(index).join(' ');
        index = tokens.length;
      } else if (key === 'date') {
        args.date = tokens[index];
        index += 1;
      } else if (key === 'from' || key === 'to' || key === 'into' || key === 'account') {
        const [value, next] = takeUntil(tokens, index);
        if (key === 'from') args.from = value;
        else args.to = value;
        index = next;
      } else if (key === 'cleared' || key === 'pending') {
        args.cleared = key === 'cleared';
      } else {
        throw new CommandError(`Unexpected “${tokens[index - 1]}” in a transfer.`);
      }
    }
    return { command, args, dryRun };
  }

  if (command === 'pay') {
    const kind = String(tokens.shift() || '').toLowerCase();
    if (kind !== 'invoice' && kind !== 'bill') {
      throw new CommandError('Usage: pay invoice <number> … or pay bill <number> …');
    }
    const [target] = takeUntil(tokens, 0);
    let index = target ? tokens.findIndex((token) => RESERVED.has(token.toLowerCase())) : 0;
    if (index < 0) index = tokens.length;
    if (!target) throw new CommandError(`Which ${kind}? Give its number or contact name.`);

    const args = {};
    while (index < tokens.length) {
      const key = tokens[index].toLowerCase();
      index += 1;
      if (key === 'note') {
        args.note = tokens.slice(index).join(' ');
        index = tokens.length;
      } else if (key === 'amount') {
        args.amount = tokens[index];
        index += 1;
      } else if (key === 'date') {
        args.date = tokens[index];
        index += 1;
      } else if (key === 'method') {
        args.method = tokens[index];
        index += 1;
      } else if (key === 'from' || key === 'into' || key === 'account') {
        const [value, next] = takeUntil(tokens, index);
        args.account = value;
        index = next;
      } else if (key === 'check' || key === 'cheque') {
        args.checkNumber = tokens[index];
        index += 1;
      } else {
        throw new CommandError(`Unexpected “${tokens[index - 1]}”. Type help for the syntax.`);
      }
    }
    return { command: kind === 'invoice' ? 'payInvoice' : 'payBill', args: { target, ...args }, dryRun };
  }

  throw new CommandError(`Unknown command “${command}”. Type help for the list.`);
}

/* ---------------------------------------------------------- resolution */

function lower(value) {
  return String(value ?? '').toLowerCase();
}

function displayName(row, keys) {
  return keys.map((key) => row?.[key]).find(Boolean) || row?.id || '—';
}

function resolveOne(rows, reference, label, keys = ['name']) {
  const ref = String(reference ?? '').trim();
  if (!ref) throw new CommandError(`Which ${label}?`);
  const needle = lower(ref);
  const list = (rows || []).filter((row) => row && !row.deleted);

  const byId = list.find((row) => row.id === ref);
  if (byId) return byId;

  const exact = list.filter((row) => keys.some((key) => lower(row[key]) === needle));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    throw new CommandError(
      `“${ref}” matches more than one ${label}: ${exact
        .slice(0, 8)
        .map((row) => displayName(row, keys))
        .join(', ')}. Say more of the name.`,
    );
  }

  const partial = list.filter((row) => keys.some((key) => lower(row[key]).includes(needle)));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new CommandError(
      `“${ref}” matches ${partial.length} ${label}s: ${partial
        .slice(0, 8)
        .map((row) => displayName(row, keys))
        .join(', ')}. Say more of the name.`,
    );
  }

  const names = list.slice(0, 8).map((row) => displayName(row, keys));
  throw new CommandError(
    `No ${label} matches “${ref}”.${names.length ? ` Known: ${names.join(', ')}.` : ''}`,
  );
}

function resolveAccount(data, reference, field = 'account') {
  const ref = String(reference ?? '').trim();
  if (!ref) {
    if (data.accounts.length === 1) return data.accounts[0];
    const names = data.accounts.slice(0, 8).map((row) => row.name);
    throw new CommandError(
      `Say which account with “${field} <account>”.${names.length ? ` Accounts: ${names.join(', ')}.` : ''}`,
    );
  }
  if (lower(ref) === 'none') return null;
  return resolveOne(data.accounts, ref, 'account', ['name', 'code', 'id']);
}

function resolveCategory(data, reference, kind) {
  if (!reference) return null;
  const category = resolveOne(data.categories, reference, 'category', ['name', 'code']);
  if (kind && category.kind !== kind) {
    throw new CommandError(`“${category.name}” is a ${category.kind} category, not ${kind}.`);
  }
  return category;
}

function resolveContact(data, reference, label = 'contact') {
  return resolveOne(data.clients, reference, label, ['name', 'accountNumber']);
}

function invoiceOptions(data, { openOnly = true } = {}) {
  return (data.invoices || [])
    .filter((invoice) => !invoice.deleted && !invoice.creditOf && invoice.status !== 'void')
    .filter((invoice) => {
      if (!openOnly) return true;
      if (invoice.status === 'draft') return false;
      const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
      return totals.due > 0;
    });
}

function resolveInvoice(data, reference) {
  const ref = String(reference ?? '').trim();
  const all = invoiceOptions(data, { openOnly: false });
  const open = invoiceOptions(data);
  const needle = lower(ref);

  const byNumber = all.filter((invoice) => lower(invoice.number) === needle);
  if (byNumber.length === 1 && open.includes(byNumber[0])) return byNumber[0];
  if (byNumber.length === 1) {
    throw new CommandError(`${byNumber[0].number} has nothing left to pay.`);
  }

  const numberPartial = open.filter((invoice) => lower(invoice.number).includes(needle));
  if (numberPartial.length === 1) return numberPartial[0];
  if (numberPartial.length > 1) {
    throw new CommandError(
      `“${ref}” matches several invoices: ${numberPartial.map((row) => row.number).join(', ')}.`,
    );
  }

  const byContact = open.filter((invoice) =>
    lower(resolveClientName(data, invoice.clientId)).includes(needle),
  );
  if (byContact.length === 1) return byContact[0];
  if (byContact.length > 1) {
    throw new CommandError(
      `“${ref}” has ${byContact.length} open invoices: ${byContact
        .map((row) => `${row.number} (${fmtMoney(model.invoiceTotals(row, data.invoiceLines, data.payments).due, row.currency)})`)
        .join(', ')}. Give the invoice number.`,
    );
  }

  throw new CommandError(`No open invoice matches “${ref}”.`);
}

function resolveClientName(data, id) {
  return (data.clients || []).find((row) => row.id === id)?.name || '';
}

function resolveBill(data, reference) {
  const ref = String(reference ?? '').trim();
  const needle = lower(ref);
  const all = (data.bills || []).filter(
    (bill) => !bill.deleted && !bill.creditOf && bill.status !== 'void',
  );
  const open = all.filter(
    (bill) =>
      bill.status !== 'draft' &&
      model.billTotals(bill, data.billLines, data.billPayments).due > 0,
  );

  const byNumber = all.filter((bill) => lower(bill.number) === needle);
  if (byNumber.length === 1 && open.includes(byNumber[0])) return byNumber[0];
  if (byNumber.length === 1) throw new CommandError(`${byNumber[0].number} has nothing left to pay.`);

  const numberPartial = open.filter((bill) => lower(bill.number).includes(needle));
  if (numberPartial.length === 1) return numberPartial[0];
  if (numberPartial.length > 1) {
    throw new CommandError(
      `“${ref}” matches several bills: ${numberPartial.map((row) => row.number).join(', ')}.`,
    );
  }

  const byVendor = open.filter((bill) =>
    lower(resolveClientName(data, bill.clientId)).includes(needle),
  );
  if (byVendor.length === 1) return byVendor[0];
  if (byVendor.length > 1) {
    throw new CommandError(
      `“${ref}” has ${byVendor.length} open bills: ${byVendor
        .map((row) => `${row.number} (${fmtMoney(model.billTotals(row, data.billLines, data.billPayments).due, row.currency)})`)
        .join(', ')}. Give the bill number.`,
    );
  }

  throw new CommandError(`No open bill matches “${ref}”.`);
}

/* --------------------------------------------------------------- helpers */

function amountOf(value, label = 'amount') {
  if (value === undefined || value === null || value === '') {
    throw new CommandError(`Give an ${label}.`);
  }
  const cents = parseMoney(value);
  if (cents === null) throw new CommandError(`“${value}” is not a valid ${label}.`);
  return Math.abs(cents);
}

function dateOf(value, fallback = todayISO()) {
  if (!value) return fallback;
  const date = parseDate(value);
  if (!date) throw new CommandError(`“${value}” is not a valid date.`);
  return date;
}

function currencyOf(row, data) {
  return row?.currency || data.accounts[0]?.currency || 'USD';
}

function lockCheck(account, date) {
  if (account && reconcile.isLocked(account, date)) {
    throw new CommandError(
      `${account.name} is reconciled through ${account.reconciledThrough}; unlock it before posting on ${date}.`,
    );
  }
}

function fundsCheck(data, account, cents, currency) {
  if (!account || cents >= 0) return;
  const issue = model.accountFundsError(account, data.transactions, cents, currency);
  if (issue) throw new CommandError(issue);
}

function balanceOf(account, data) {
  return model.bookBalanceTo(account, data.transactions);
}

function currencyOfAccount(account, data) {
  return currencyOf(account, data);
}

function statusOfInvoice(data, invoice) {
  const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
  const refund = model.refundState(invoice, data.invoiceLines);
  return model.invoiceState(invoice, totals, refund);
}

function statusOfBill(data, bill) {
  const totals = model.billTotals(bill, data.billLines, data.billPayments);
  return model.billState(bill, totals);
}

function makeTransaction(fields) {
  return {
    id: fields.id || uid(),
    accountId: fields.accountId,
    categoryId: fields.categoryId ?? null,
    projectId: fields.projectId ?? null,
    contactId: fields.contactId ?? null,
    transferId: fields.transferId || '',
    date: fields.date,
    payee: fields.payee,
    notes: fields.notes || '',
    checkNumber: fields.checkNumber || '',
    amount: fields.amount,
    taxCents: Math.abs(Math.round(Number(fields.taxCents) || 0)),
    cleared: fields.cleared !== false,
    rev: 0,
    createdAt: fields.createdAt || new Date().toISOString(),
  };
}

function transactionEntry(fields) {
  return { entity: 'transaction', type: 'create', row: makeTransaction(fields) };
}

/* --------------------------------------------------------------- output */

function result(command, summary, lines, data = {}, records = []) {
  return { ok: true, command, summary, lines: [summary, ...lines].filter(Boolean), data, records };
}

/* -------------------------------------------------------------- commands */

async function spendOrReceive(kind, args, adapter) {
  const data = adapter.data;
  const cents = amountOf(args.amount);
  if (!cents) throw new CommandError('The amount must be above zero.');
  const account = resolveAccount(data, args.account, kind === 'spend' ? 'from' : 'into');
  if (!account) throw new CommandError('A transaction needs an account.');
  const category = resolveCategory(data, args.category, kind === 'spend' ? 'expense' : 'income');
  const date = dateOf(args.date);
  const currency = currencyOfAccount(account, data);
  const signed = kind === 'spend' ? -cents : cents;

  lockCheck(account, date);
  fundsCheck(data, account, signed, currency);

  const payee = String(args.payee || '').trim();
  if (!payee) throw new CommandError('Say who the money is for.');
  const row = makeTransaction({
    accountId: account.id,
    categoryId: category?.id ?? null,
    date,
    payee,
    notes: args.note || '',
    amount: signed,
    cleared: args.cleared !== false,
  });
  await adapter.commit('transaction', row, 'create');

  const verb = kind === 'spend' ? 'Spent' : 'Received';
  const categoryText = category ? ` · ${category.name}` : ' · uncategorised';
  const after = balanceOf(account, data);
  return result(
    kind,
    `${verb} ${fmtMoney(cents, currency)} ${kind === 'spend' ? 'to' : 'from'} ${row.payee} ${
      kind === 'spend' ? 'from' : 'into'
    } ${account.name}${categoryText}.`,
    [`Date ${date} · balance now ${fmtMoney(after, currency)}`],
    {
      id: row.id,
      entity: 'transaction',
      amount: signed,
      accountId: account.id,
      account: account.name,
      balance: after,
      categoryId: category?.id ?? null,
      date,
    },
    [{ entity: 'transaction', id: row.id }],
  );
}

async function transferCommand(args, adapter) {
  const data = adapter.data;
  const cents = amountOf(args.amount);
  if (!cents) throw new CommandError('The amount must be above zero.');
  const from = resolveAccount(data, args.from, 'from');
  const to = resolveAccount(data, args.to, 'to');
  if (!from || !to) throw new CommandError('A transfer needs a source and a destination account.');
  if (from.id === to.id) throw new CommandError('A transfer needs two different accounts.');
  const date = dateOf(args.date);
  const currency = currencyOfAccount(from, data);

  lockCheck(from, date);
  lockCheck(to, date);
  fundsCheck(data, from, -cents, currency);

  const transferId = uid();
  const common = {
    date,
    payee: 'Transfer',
    notes: args.note || '',
    cleared: args.cleared !== false,
    transferId,
    categoryId: null,
    contactId: null,
    projectId: null,
  };
  await adapter.commitMany([
    transactionEntry({ ...common, accountId: from.id, amount: -cents }),
    transactionEntry({ ...common, accountId: to.id, amount: cents }),
  ]);

  return result(
    'transfer',
    `Transferred ${fmtMoney(cents, currency)} from ${from.name} to ${to.name}.`,
    [
      `Date ${date} · ${from.name} ${fmtMoney(balanceOf(from, data), currency)} · ${to.name} ${fmtMoney(
        balanceOf(to, data),
        currency,
      )}`,
    ],
    { transferId, amount: cents, from: from.name, to: to.name, date },
    [
      { entity: 'transaction', transferId, accountId: from.id },
      { entity: 'transaction', transferId, accountId: to.id },
    ],
  );
}

async function undoCommand(args, adapter, dryRun) {
  if (!adapter.undo) throw new CommandError('Undo is only available in the app, not over the stateless HTTP command API.');
  if (dryRun) throw new CommandError('Undo changes the books; it cannot be a dry run.');

  try {
    if (args.to) {
      const outcome = await adapter.undo.undoTo(args.to);
      if (!outcome.count) return result('undo', `Already at checkpoint “${outcome.checkpoint}”.`, [], {
        checkpoint: outcome.checkpoint,
        count: 0,
      });
      return result(
        'undo',
        `Undid ${outcome.count} command${outcome.count === 1 ? '' : 's'} back to “${outcome.checkpoint}”.`,
        outcome.labels,
        { checkpoint: outcome.checkpoint, count: outcome.count, labels: outcome.labels },
        [{ entity: 'undo', id: `undo-${Date.now()}`, count: outcome.count }],
      );
    }

    const outcome = await adapter.undo.undo(args.count || 1);
    if (!outcome.count) throw new CommandError('There is nothing to undo.');
    return undoResult(outcome);
  } catch (error) {
    if (error?.name === 'UndoConflict') throw new CommandError(error.message);
    throw error;
  }
}

function undoResult(outcome) {
  return result(
    'undo',
    `Undid the last ${outcome.count} command${outcome.count === 1 ? '' : 's'}.`,
    outcome.labels.map((label) => `↶ ${label}`),
    { count: outcome.count, labels: outcome.labels },
    [{ entity: 'undo', id: `undo-${Date.now()}`, count: outcome.count }],
  );
}

function checkpointCommand(args, adapter) {
  if (!adapter.undo) throw new CommandError('Checkpoints are only available in the app.');
  const point = adapter.undo.checkpoint(args.name);
  return result(
    'checkpoint',
    `Checkpoint “${point.name}” set at the current position.`,
    ['Run commands, then: undo to ' + point.name],
    point,
  );
}

function checkpointsCommand(adapter) {
  if (!adapter.undo) throw new CommandError('Checkpoints are only available in the app.');
  const rows = adapter.undo.checkpoints();
  return result(
    'checkpoints',
    rows.length ? `${rows.length} checkpoint${rows.length === 1 ? '' : 's'}.` : 'No checkpoints yet.',
    rows.map((row) => `${row.name} · ${row.undoable} command${row.undoable === 1 ? '' : 's'} after it`),
    { checkpoints: rows },
  );
}

function historyCommand(adapter) {
  if (!adapter.undo) throw new CommandError('Undo history is only available in the app.');
  const rows = adapter.undo.list();
  return result(
    'history',
    rows.length ? `${rows.length} command${rows.length === 1 ? '' : 's'} can be undone.` : 'Nothing to undo.',
    rows.map((row) => `${row.number}. ${row.label}`),
    { history: rows },
  );
}

async function payInvoice(args, adapter) {
  const data = adapter.data;
  if (!args.target) throw new CommandError('Which invoice? Give its number or contact name.');
  const invoice = resolveInvoice(data, args.target);
  const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
  const state = statusOfInvoice(data, invoice);
  if (['void', 'credit', 'refunded', 'draft'].includes(state.key)) {
    throw new CommandError(`${invoice.number} is ${state.label.toLowerCase()} — it cannot take a payment.`);
  }
  if (totals.due <= 0) throw new CommandError(`${invoice.number} has nothing left to pay.`);

  const cents = args.amount ? amountOf(args.amount) : totals.due;
  if (cents <= 0) throw new CommandError('The payment must be above zero.');
  if (cents > totals.due) {
    throw new CommandError(
      `That is more than the ${fmtMoney(totals.due, currencyOf(invoice, data))} still owed on ${invoice.number}.`,
    );
  }

  const account = args.account
    ? resolveAccount(data, args.account, 'from')
    : data.accounts.length === 1
      ? data.accounts[0]
      : resolveAccount(data, '', 'from');
  const date = dateOf(args.date);
  const method = String(args.method || 'transfer').toLowerCase();
  if (!INVOICE_METHODS.includes(method)) {
    throw new CommandError(`Method must be one of ${INVOICE_METHODS.join(', ')}.`);
  }
  if (account) lockCheck(account, date);

  let plan;
  try {
    plan = invoicePaymentEntries({
      invoice,
      data,
      amountCents: cents,
      date,
      method,
      accountId: account?.id || null,
      notes: args.note || '',
    });
  } catch (error) {
    throw error instanceof PaymentError ? new CommandError(error.message) : error;
  }
  await adapter.commitMany(plan.entries);

  const remaining = plan.remaining;
  const transactionId = plan.transactionId;
  const currency = currencyOf(invoice, data);
  return result(
    'payInvoice',
    `Paid ${fmtMoney(cents, currency)} on ${invoice.number}${
      account ? ` from ${account.name}` : ' without a register row'
    }.`,
    [
      remaining > 0
        ? `${fmtMoney(remaining, currency)} still owed.`
        : `${invoice.number} is now fully paid.`,
    ],
    {
      invoiceId: invoice.id,
      number: invoice.number,
      amount: cents,
      remaining,
      accountId: account?.id || null,
      transactionId,
      date,
      method,
    },
    plan.entries.map((entry) => ({ entity: entry.entity, id: entry.row.id })),
  );
}

async function payBill(args, adapter) {
  const data = adapter.data;
  if (!args.target) throw new CommandError('Which bill? Give its number or vendor name.');
  const bill = resolveBill(data, args.target);
  const totals = model.billTotals(bill, data.billLines, data.billPayments);
  const state = statusOfBill(data, bill);
  if (['void', 'credit', 'paid', 'draft'].includes(state.key)) {
    throw new CommandError(`${bill.number} is ${state.label.toLowerCase()} — it cannot take a payment.`);
  }
  if (totals.due <= 0) throw new CommandError(`${bill.number} has nothing left to pay.`);

  const cents = args.amount ? amountOf(args.amount) : totals.due;
  if (cents <= 0) throw new CommandError('The payment must be above zero.');
  if (cents > totals.due) {
    throw new CommandError(
      `That is more than the ${fmtMoney(totals.due, currencyOf(bill, data))} still owed on ${bill.number}.`,
    );
  }

  const account = args.account
    ? resolveAccount(data, args.account, 'from')
    : data.accounts.length === 1
      ? data.accounts[0]
      : resolveAccount(data, '', 'from');
  if (!account) throw new CommandError('Say which account the money came out of.');
  const date = dateOf(args.date);
  const method = String(args.method || 'transfer').toLowerCase();
  if (!BILL_METHODS.includes(method)) {
    throw new CommandError(`Method must be one of ${BILL_METHODS.join(', ')}.`);
  }
  const checkNumber = method === 'cheque' ? String(args.checkNumber || '').trim() : '';
  if (method === 'cheque' && !checkNumber) {
    throw new CommandError('A cheque payment needs its number: check <number>.');
  }
  if (checkNumber.length > 24) throw new CommandError('A cheque number is at most 24 characters.');

  const currency = currencyOf(bill, data);
  let plan;
  try {
    plan = billPaymentEntries({
      bill,
      data,
      amountCents: cents,
      date,
      accountId: account.id,
      method,
      checkNumber,
      notes: args.note || '',
    });
  } catch (error) {
    throw error instanceof PaymentError ? new CommandError(error.message) : error;
  }
  await adapter.commitMany(plan.entries);

  const remaining = plan.remaining;
  const transactionId = plan.transactionId;

  return result(
    'payBill',
    `Paid ${fmtMoney(cents, currency)} on ${bill.number} from ${account.name}.`,
    [
      remaining > 0
        ? `${fmtMoney(remaining, currency)} still owed.`
        : `${bill.number} is now fully paid.`,
    ],
    {
      billId: bill.id,
      number: bill.number,
      amount: cents,
      remaining,
      accountId: account.id,
      transactionId,
      date,
      method,
    },
    plan.entries.map((entry) => ({ entity: entry.entity, id: entry.row.id })),
  );
}

/* ----------------------------------------------------------- read views */

function accountsCommand(adapter) {
  const data = adapter.data;
  if (!data.accounts.length) return result('accounts', 'No accounts yet.', []);
  const lines = data.accounts.map((account) => {
    const balance = balanceOf(account, data);
    return `${account.name} (${account.type}) · ${fmtMoney(balance, currencyOf(account, data))}`;
  });
  return result('accounts', `${data.accounts.length} account${data.accounts.length === 1 ? '' : 's'}.`, lines, {
    accounts: data.accounts.map((account) => ({
      id: account.id,
      name: account.name,
      type: account.type,
      balance: balanceOf(account, data),
      currency: currencyOf(account, data),
    })),
  });
}

function balanceCommand(args, adapter) {
  const data = adapter.data;
  if (!args.account) {
    if (!data.accounts.length) return result('balance', 'No accounts yet.', []);
    const lines = data.accounts.map(
      (account) =>
        `${account.name}: ${fmtMoney(balanceOf(account, data), currencyOf(account, data))}`,
    );
    return result('balance', 'Balances by account.', lines);
  }
  const account = resolveAccount(data, args.account, 'account');
  if (!account) throw new CommandError('Say which account.');
  const currency = currencyOf(account, data);
  const posted = balanceOf(account, data);
  const cleared = model.clearedBalance(account, data.transactions);
  const pending = posted - cleared;
  return result(
    'balance',
    `${account.name}: ${fmtMoney(posted, currency)}.`,
    [
      `Opening ${fmtMoney(account.openingBalance, currency)} · cleared ${fmtMoney(
        cleared,
        currency,
      )} · pending ${fmtMoney(pending, currency)}`,
      account.reconciledThrough ? `Reconciled through ${account.reconciledThrough}.` : 'Never reconciled.',
    ],
    {
      accountId: account.id,
      balance: posted,
      cleared,
      pending,
      opening: Number(account.openingBalance) || 0,
      currency,
    },
  );
}

function registerCommand(args, adapter) {
  const data = adapter.data;
  const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 100);
  const account = args.account ? resolveAccount(data, args.account, 'account') : null;
  const rows = data.transactions
    .filter((row) => !row.deleted)
    .filter((row) => (account ? row.accountId === account.id : true))
    .sort((a, b) => `${b.date}T${b.createdAt || ''}`.localeCompare(`${a.date}T${a.createdAt || ''}`))
    .slice(0, limit);

  if (!rows.length) return result('register', 'No transactions found.', []);
  const lines = rows.map((row) => {
    const currency = currencyOf(account || data.accounts.find((item) => item.id === row.accountId), data);
    const where = account ? '' : ` · ${data.accounts.find((item) => item.id === row.accountId)?.name || '—'}`;
    return `${row.date} · ${row.payee || '—'} · ${fmtMoney(row.amount, currency)}${where}${
      row.cleared ? '' : ' · pending'
    }`;
  });
  return result('register', `${rows.length} row${rows.length === 1 ? '' : 's'}.`, lines, {
    rows: rows.map((row) => ({
      id: row.id,
      date: row.date,
      payee: row.payee,
      amount: row.amount,
      accountId: row.accountId,
      cleared: Boolean(row.cleared),
    })),
  });
}

function findCommand(args, adapter) {
  const data = adapter.data;
  const needle = lower(args.text || '').trim();
  if (!needle) throw new CommandError('What should I look for? Try: find coffee');
  const lines = [];
  const matches = { transactions: [], clients: [], invoices: [], bills: [], items: [] };

  for (const row of data.transactions.filter((item) => !item.deleted)) {
    if (lower(row.payee).includes(needle) || lower(row.notes).includes(needle)) {
      matches.transactions.push({
        id: row.id,
        date: row.date,
        payee: row.payee,
        amount: row.amount,
      });
    }
  }
  for (const row of data.clients.filter((item) => !item.deleted)) {
    if (
      [row.name, row.email, row.accountNumber].some((value) => lower(value).includes(needle))
    ) {
      matches.clients.push({ id: row.id, name: row.name, kind: row.kind });
    }
  }
  for (const row of data.invoices.filter((item) => !item.deleted)) {
    if (
      lower(row.number).includes(needle) ||
      lower(resolveClientName(data, row.clientId)).includes(needle)
    ) {
      matches.invoices.push({ id: row.id, number: row.number });
    }
  }
  for (const row of data.bills.filter((item) => !item.deleted)) {
    if (
      lower(row.number).includes(needle) ||
      lower(resolveClientName(data, row.clientId)).includes(needle)
    ) {
      matches.bills.push({ id: row.id, number: row.number });
    }
  }
  for (const row of (data.products || []).filter((item) => !item.deleted)) {
    if (lower(row.name).includes(needle) || lower(row.sku).includes(needle)) {
      matches.items.push({ id: row.id, name: row.name, sku: row.sku });
    }
  }

  for (const row of matches.transactions.slice(0, 4)) {
    lines.push(`transaction · ${row.date} · ${row.payee || '—'} · ${fmtMoney(row.amount)}`);
  }
  for (const row of matches.clients.slice(0, 3)) lines.push(`contact · ${row.name}`);
  for (const row of matches.invoices.slice(0, 3)) lines.push(`invoice · ${row.number}`);
  for (const row of matches.bills.slice(0, 3)) lines.push(`bill · ${row.number}`);
  for (const row of matches.items.slice(0, 3)) {
    lines.push(`item · ${row.sku ? `${row.sku} · ` : ''}${row.name}`);
  }

  const total = Object.values(matches).reduce((sum, list) => sum + list.length, 0);
  return result(
    'find',
    total ? `${total} match${total === 1 ? '' : 'es'} for “${args.text}”.` : `Nothing matches “${args.text}”.`,
    lines,
    { matches },
  );
}

function invoicesCommand(args, adapter) {
  const data = adapter.data;
  const rows = args.all ? invoiceOptions(data, { openOnly: false }) : invoiceOptions(data);
  if (!rows.length) return result('invoices', args.all ? 'No invoices.' : 'No open invoices.', []);
  const lines = rows.map((invoice) => {
    const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
    const state = statusOfInvoice(data, invoice);
    return `${invoice.number} · ${resolveClientName(data, invoice.clientId) || '—'} · ${
      state.label
    } · ${fmtMoney(totals.due, currencyOf(invoice, data))} due`;
  });
  return result('invoices', `${rows.length} invoice${rows.length === 1 ? '' : 's'}.`, lines, {
    invoices: rows.map((invoice) => {
      const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
      return {
        id: invoice.id,
        number: invoice.number,
        clientId: invoice.clientId,
        due: totals.due,
        total: totals.total,
        status: statusOfInvoice(data, invoice).key,
      };
    }),
  });
}

function billsCommand(args, adapter) {
  const data = adapter.data;
  const openOnly = !args.all;
  const rows = (data.bills || []).filter((bill) => {
    if (bill.deleted || bill.creditOf || bill.status === 'void') return false;
    if (!openOnly) return true;
    return bill.status !== 'draft' && model.billTotals(bill, data.billLines, data.billPayments).due > 0;
  });
  if (!rows.length) return result('bills', openOnly ? 'No open bills.' : 'No bills.', []);
  const lines = rows.map((bill) => {
    const totals = model.billTotals(bill, data.billLines, data.billPayments);
    return `${bill.number} · ${resolveClientName(data, bill.clientId) || '—'} · ${
      statusOfBill(data, bill).label
    } · ${fmtMoney(totals.due, currencyOf(bill, data))} due`;
  });
  return result('bills', `${rows.length} bill${rows.length === 1 ? '' : 's'}.`, lines, {
    bills: rows.map((bill) => {
      const totals = model.billTotals(bill, data.billLines, data.billPayments);
      return {
        id: bill.id,
        number: bill.number,
        clientId: bill.clientId,
        due: totals.due,
        total: totals.total,
        status: statusOfBill(data, bill).key,
      };
    }),
  });
}

/* ---------------------------------------------------------------- runner */

function fromObject(input) {
  const command = String(input.command || input.cmd || '').toLowerCase();
  const args = { ...input };
  delete args.command;
  delete args.cmd;
  delete args.dryRun;

  if (['spend', 'expense', 'receive', 'income', 'transfer', 'payInvoice', 'payBill'].includes(command)) {
    return { command, args, dryRun: Boolean(input.dryRun || input.preview) };
  }
  if (command === 'pay') {
    const kind = String(input.kind || input.targetType || '').toLowerCase();
    if (kind !== 'invoice' && kind !== 'bill') {
      throw new CommandError('A pay object needs kind: "invoice" or "bill".');
    }
    return {
      command: kind === 'invoice' ? 'payInvoice' : 'payBill',
      args,
      dryRun: Boolean(input.dryRun || input.preview),
    };
  }
  if (['balance', 'accounts', 'register', 'find', 'search', 'invoices', 'bills', 'help', 'checkpoints', 'history'].includes(command)) {
    return {
      command: command === 'search' ? 'find' : command,
      args,
      dryRun: Boolean(input.dryRun || input.preview),
    };
  }
  if (command === 'checkpoint') {
    return { command, args: { name: input.name || input.label || '' }, dryRun: Boolean(input.dryRun) };
  }
  if (command === 'undo') {
    return {
      command,
      args: input.to ? { to: input.to } : { count: input.count ?? input.n ?? 1 },
      dryRun: Boolean(input.dryRun),
    };
  }
  throw new CommandError(`Unknown command “${input.command}”.`);
}

function dryRunAdapter(adapter, writes) {
  return {
    ...adapter,
    commit: async (entity, row, type) => {
      writes.push({ entity, row, type });
      return row;
    },
    commitMany: async (entries) => {
      writes.push(...entries);
      return entries.map((entry) => entry.row);
    },
  };
}

/**
 * Run text or a structured command.
 * adapter: { data, commit(entity,row,type), commitMany(entries), schedule? }
 * options: { dryRun }
 */
export async function runCommand(input, adapter, options = {}) {
  let parsed;
  try {
    parsed = typeof input === 'string' ? parseText(input) : fromObject(input || {});
  } catch (error) {
    return { ok: false, command: '', error: error.message };
  }

  const dryRun = Boolean(options.dryRun || parsed.dryRun);
  const writes = [];
  const runner = dryRun ? dryRunAdapter(adapter, writes) : adapter;
  const command = parsed.command;
  const args = parsed.args || {};
  const textLabel =
    options.label || (typeof input === 'string' ? input.trim() : `command ${command}`);
  const recordable =
    !dryRun &&
    adapter?.undo &&
    !['help', 'undo', 'checkpoint', 'checkpoints', 'history'].includes(command);
  const recorded = [];
  const executing = recordable ? recordingAdapter(runner, recorded) : runner;

  try {
    if (command !== 'help' && !adapter?.data) {
      throw new CommandError('No books are loaded.');
    }

    let outcome;
    switch (command) {
      case 'help':
        outcome = result('help', 'Commands:', COMMAND_HELP);
        break;
      case 'accounts':
        outcome = accountsCommand(executing, args);
        break;
      case 'balance':
        outcome = balanceCommand(args, executing);
        break;
      case 'register':
        outcome = registerCommand(args, executing);
        break;
      case 'find':
        outcome = findCommand(args, executing);
        break;
      case 'invoices':
        outcome = invoicesCommand(args, executing);
        break;
      case 'bills':
        outcome = billsCommand(args, executing);
        break;
      case 'spend':
      case 'receive':
        outcome = await spendOrReceive(command, args, executing);
        break;
      case 'transfer':
        outcome = await transferCommand(args, executing);
        break;
      case 'payInvoice':
        outcome = await payInvoice(args, executing);
        break;
      case 'payBill':
        outcome = await payBill(args, executing);
        break;
      case 'undo':
        outcome = await undoCommand(args, adapter, dryRun);
        break;
      case 'checkpoint':
        outcome = checkpointCommand(args, adapter);
        break;
      case 'checkpoints':
        outcome = checkpointsCommand(adapter);
        break;
      case 'history':
        outcome = historyCommand(adapter);
        break;
      default:
        throw new CommandError(`Unknown command “${command}”.`);
    }

    if (dryRun) {
      outcome.dryRun = true;
      outcome.writes = writes;
      outcome.summary = `${outcome.summary} (dry run — nothing saved)`;
      outcome.lines[0] = outcome.summary;
    } else {
      if (recorded.length) adapter.undo.push(textLabel, recorded);
      if (outcome.records?.length && adapter.schedule) adapter.schedule();
    }
    return outcome;
  } catch (error) {
    return {
      ok: false,
      command,
      error: error instanceof CommandError ? error.message : `Command failed: ${error.message}`,
    };
  }
}

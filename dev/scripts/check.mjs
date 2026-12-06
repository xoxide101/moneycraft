// Checks that need no database:
//   * dev/db/schema.sql matches dev/server/entities.js column by column
//   * every entity has a browser store, and every page asset exists and is relative
//   * money, CSV and date parsing, invoice totals, project profit, budgets
//     (the same list the browser self-test page runs)
//
// Layout: the website is the project root; everything else lives in dev/.
//   node scripts/check.mjs        (or: npm run check)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'fake-indexeddb/auto';
import { ENTITIES, ENTITY_NAMES } from '../server/entities.js';
import { ADDED_COLUMNS, ADDED_INDEXES, splitSqlStatements } from '../server/db.js';
import { applyOp, serializeRow } from '../server/repo.js';
import { ENTITY_STORE, enqueue, entityForStore, payloadOf, pendingOps, resetLocal } from '../../js/store.js';
import * as syncEngine from '../../js/sync.js';
import * as state from '../../js/state.js';
import * as model from '../../js/model.js';
import * as sales from '../../js/sales.js';
import * as purchases from '../../js/purchases.js';
import { expectedInvoiceTotals, integrityIssues, invoiceMathIssues } from '../../js/validate.js';
import { TX_TAG } from '../../js/codes.js';
import { daysBetween, todayISO } from '../../js/lib.js';
import { clearTestData, importTestData, readTestData, rebaseTestData, testDataIds } from '../../js/testdata.js';
import { logicChecks } from '../../js/selftest.js';
import * as accounting from '../../js/accounting.js';
import * as inventory from '../../js/inventory.js';
import * as purchasing from '../../js/purchasing.js';
import * as reconcile from '../../js/reconcile.js';
import { enforceRules } from '../server/rules.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const devRoot = path.resolve(here, '..');
const siteRoot = path.resolve(devRoot, '..');

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ------------------------------------- schema vs entity registry */

const sql = await fs.readFile(path.join(devRoot, 'db/schema.sql'), 'utf8');
const tables = new Map();
for (const match of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\) ENGINE=/g)) {
  const columns = match[2]
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.startsWith('--') &&
        !/^(KEY|PRIMARY KEY|UNIQUE|INDEX|CONSTRAINT)\b/i.test(line),
    )
    .map((line) => line.split(/\s+/)[0].replace(/,$/, ''));
  tables.set(match[1], columns);
}

const META_COLUMNS = new Set(['id', 'rev', 'created_at', 'updated_at', 'deleted_at']);

for (const name of ENTITY_NAMES) {
  const spec = ENTITIES[name];
  const columns = tables.get(spec.table);
  check(`${name}: table ${spec.table} exists in schema.sql`, Boolean(columns));
  if (!columns) continue;

  for (const [fieldName, field] of Object.entries(spec.fields)) {
    check(`${name}.${fieldName}: column ${field.column} exists`, columns.includes(field.column));
  }
  for (const column of columns) {
    if (META_COLUMNS.has(column)) continue;
    check(
      `${spec.table}.${column}: covered by a field spec`,
      Object.values(spec.fields).some((field) => field.column === column),
    );
  }
}

check('sync_counter table exists', tables.has('sync_counter'));
check(
  'a semicolon inside a schema comment does not split a statement',
  splitSqlStatements('-- cents; quantities\nCREATE TABLE t (id INT);\n').join('|') ===
    'CREATE TABLE t (id INT)',
  splitSqlStatements('-- cents; quantities\nCREATE TABLE t (id INT);\n').join('|'),
);
check(
  'every schema statement is real SQL',
  splitSqlStatements(sql).every((statement) => /^(CREATE|INSERT|ALTER|SET|DROP)\b/i.test(statement)),
  splitSqlStatements(sql).find((statement) => !/^(CREATE|INSERT|ALTER|SET|DROP)\b/i.test(statement)),
);

// Every post-release migration must also be present in schema.sql, so a fresh
// install and an upgraded database end up with the same shape.
for (const { table, column } of ADDED_COLUMNS) {
  check(
    `migration column ${table}.${column} exists in schema.sql`,
    Boolean(tables.get(table)?.includes(column)),
  );
}
for (const { table, index } of ADDED_INDEXES) {
  check(
    `migration index ${table}.${index} exists in schema.sql`,
    new RegExp(`\\b${index}\\b`).test(sql) && sql.includes(index),
  );
}
check('every entity has a browser store', ENTITY_NAMES.every((name) => ENTITY_STORE[name]));
check(
  'no orphan browser stores',
  Object.keys(ENTITY_STORE).every((name) => ENTITY_NAMES.includes(name)),
);

/* ----------------------------------------------- page assets exist */

for (const page of ['index.html', 'selftest.html']) {
  const html = await fs.readFile(path.join(siteRoot, page), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const value = match[1];
    if (!value || value.startsWith('#') || value.startsWith('data:') || /^https?:/i.test(value)) continue;
    const relative = value.replace(/^\.\//, '').replace(/^\//, '').split(/[?#]/)[0];
    if (!relative || relative.startsWith('api/')) continue; // server route, not a file
    const exists = await fs
      .stat(path.join(siteRoot, relative))
      .then(() => true)
      .catch(() => false);
    check(`${page} asset ${value} exists`, exists);
    check(`${page} asset ${value} is relative`, !value.startsWith('/'));
  }
}

// Every relative import in the browser modules must resolve to a real file.
async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

const siteFiles = await walk(path.join(siteRoot, 'js'));
let siteDependsOnDev = false;

for (const file of siteFiles) {
  const source = await fs.readFile(file, 'utf8');
  if (source.includes('../dev/')) siteDependsOnDev = true;
  for (const match of source.matchAll(/from\s+'(\.\.?\/[^']+)'/g)) {
    const target = path.resolve(path.dirname(file), match[1]);
    const exists = await fs
      .stat(target)
      .then(() => true)
      .catch(() => false);
    check(`${path.relative(siteRoot, file)} imports ${match[1]}`, exists);
  }
}

check('the website does not import anything from dev/', !siteDependsOnDev);

const views = await fs.readdir(path.join(siteRoot, 'js/views'));
check('twenty views are present', views.filter((name) => name.endsWith('.js')).length === 20, views.join(','));

/* ------------------------------------------------------ shared logic */

for (const item of logicChecks) {
  let result;
  try {
    result = item.run();
  } catch (err) {
    result = err.message;
  }
  check(`${item.group}: ${item.name}`, result === true, result === true ? '' : String(result));
}

/* ------------------------------------------- sale service (IndexedDB) */

// The till service now owns charging, voiding and refunding. These run through
// the same state/store modules the browser uses, on fake-indexeddb, so a broken
// rollback, restock or refund counter fails `npm run check` rather than only a
// manual till session.

const saleNow = new Date().toISOString();
const saleToday = todayISO();
const write = (entity, row) => state.commit(entity, row, 'create');

await write('account', {
  id: 'svc-account',
  name: 'Service cash',
  type: 'cash',
  currency: 'USD',
  openingBalance: 100000,
  overdraftLimit: 0,
  rev: 0,
  createdAt: saleNow,
});
const overdraftAccount = {
  id: 'svc-overdraft',
  name: 'Overdraft account',
  type: 'checking',
  currency: 'USD',
  openingBalance: 1000,
  overdraftLimit: 500,
};
check(
  'an account may spend into its overdraft limit',
  model.accountOverdraft(overdraftAccount, [], -1200).exceeded === false &&
    model.accountOverdraft(overdraftAccount, [], -1200).after === -200,
);
check(
  'an account cannot spend past its overdraft limit',
  model.accountOverdraft(overdraftAccount, [], -1700).exceeded === true &&
    model.accountOverdraft(overdraftAccount, [], -1700).after === -700,
  String(model.accountOverdraft(overdraftAccount, [], -1700).after),
);
check(
  'a credit card is exempt from the overdraft limit',
  model.accountOverdraft({ ...overdraftAccount, type: 'credit' }, [], -900000).exceeded === false,
);
await write('category', { id: 'svc-income', name: 'Sales', kind: 'income', rev: 0, createdAt: saleNow });
await write('category', {
  id: 'svc-refunds',
  name: 'Refunds & returns',
  kind: 'expense',
  rev: 0,
  createdAt: saleNow,
});
await write('client', { id: 'svc-client', name: 'Service customer', kind: 'customer', rev: 0, createdAt: saleNow });
await write('product', {
  id: 'svc-widget',
  sku: 'SVC-1',
  name: 'Service widget',
  price: 1000,
  cost: 400,
  taxable: true,
  trackStock: true,
  active: true,
  rev: 0,
  createdAt: saleNow,
});
await write('stockMovement', {
  id: 'svc-opening',
  productId: 'svc-widget',
  quantity: 10,
  reason: 'opening',
  unitCost: 400,
  refId: '',
  date: saleToday,
  rev: 0,
  createdAt: saleNow,
});

let saleError = '';
try {
  await sales.chargeSale({ cart: [] });
} catch (err) {
  saleError = err.message;
}
check('till service refuses an empty cart', /sale is empty/i.test(saleError), saleError);

const charged = await sales.chargeSale({
  cart: [{ productId: 'svc-widget', quantity: 3, unitPrice: 1000, taxable: true }],
  taxBp: 1000,
  method: 'card',
  accountId: 'svc-account',
  clientId: 'svc-client',
  issuerId: 'svc-business',
});
const chargedLine = state.data.invoiceLines.find((line) => line.invoiceId === charged.invoice.id);
check('till service writes the totals it returned', charged.totals.total === 3300, String(charged.totals.total));
check('till service stores the stock item on the line', chargedLine?.productId === 'svc-widget');
check('till service takes the units off the shelf', model.stockOnHand('svc-widget', state.data.stockMovements) === 7, String(model.stockOnHand('svc-widget', state.data.stockMovements)));

const refundToday = todayISO();
const partRefund = await sales.refundSale(
  charged.invoice,
  { [chargedLine.id]: 100 },
  { date: refundToday, reason: 'Damaged on arrival' },
);
const afterPart = () => state.byId(state.data.invoices, charged.invoice.id);
check('a part refund returns its value plus tax', partRefund.refunded === 1100, String(partRefund.refunded));
check('a part refund leaves the sale open', !afterPart().refundedAt);
check('a part refund records the returned unit', state.byId(state.data.invoiceLines, chargedLine.id).refundedQuantity === 100);
check('a part refund restocks only that unit', model.stockOnHand('svc-widget', state.data.stockMovements) === 8, String(model.stockOnHand('svc-widget', state.data.stockMovements)));
check('the return movement uses the refund date', state.data.stockMovements.some((row) => row.date === refundToday && /CN-\d{4}-\d{4}/.test(String(row.notes))), JSON.stringify(state.data.stockMovements.find((row) => row.date === refundToday) || null));

// Every refund also writes the document the customer is sent, tied to the sale
// and to the register row, so the books can be matched.
const partCredit = state.data.invoices.find(
  (row) => row.creditOf === charged.invoice.id && !row.deleted && row.creditTotal === 1100,
);
check('a part refund writes a credit note', Boolean(partCredit));
check('the credit note numbers itself CN-YYYY-NNNN', /^CN-\d{4}-\d{4}$/.test(partCredit?.number || ''), String(partCredit?.number));
check(
  'the credit note is negative money against the sale',
  model.invoiceTotals(partCredit, state.data.invoiceLines, []).total === -1100,
  String(model.invoiceTotals(partCredit, state.data.invoiceLines, []).total),
);
check(
  'the credit note keeps when and why',
  partCredit?.issueDate === refundToday && partCredit?.refundReason === 'Damaged on arrival',
  JSON.stringify(partCredit || null),
);
check(
  'the refund is noted on the original invoice',
  String(afterPart().notes).includes(partCredit.number) &&
    String(afterPart().notes).includes('Damaged on arrival') &&
    String(afterPart().notes).includes(refundToday),
  String(afterPart().notes),
);
check(
  'the credit note points at the refund register row',
  Boolean(partCredit?.transactionId) &&
    state.byId(state.data.transactions, partCredit.transactionId)?.amount === -1100,
);
check(
  'the credit note lists the returned unit',
  state.data.invoiceLines
    .filter((line) => line.invoiceId === partCredit?.id && !line.deleted)
    .reduce((total, line) => total + line.quantity, 0) === 100,
);
check(
  'the credit note reads as a credit note, not an unpaid invoice',
  model.invoiceState(partCredit, model.invoiceTotals(partCredit, state.data.invoiceLines, [])).key === 'credit',
);
check(
  'a part refund posts a refund expense on the chosen date',
  state.data.transactions.some(
    (tx) =>
      String(tx.notes || '').startsWith(
        `[refund] Invoice ${charged.invoice.number} · ${partCredit.number}`,
      ) &&
      tx.notes.includes('Damaged on arrival') &&
      tx.date === refundToday &&
      tx.amount === -1100 &&
      tx.categoryId === 'svc-refunds',
  ),
);
check('the day report still shows the original sale', model.registerDay(state.data.invoices, state.data.invoiceLines, state.data.payments, state.data.stockMovements, charged.invoice.issueDate).total === 3300);
check(
  'a refund row for INV-1 does not pay INV-10',
  model.refundedCents(
    { number: 'INV-1' },
    [
      { notes: '[refund] Invoice INV-10 · CN-2026-0009', amount: -500, deleted: false },
      { notes: '[refund] Invoice INV-1 · CN-2026-0010', amount: -300, deleted: false },
    ],
  ) === 300,
);

// Pricing reads the returned quantities, so deleting the expense row cannot
// make the next refund pay out the whole sale again.
const remainingQuote = model.refundQuote(afterPart(), state.data.invoiceLines, { [chargedLine.id]: 200 });
const refundRow = state.data.transactions.find(
  (tx) =>
    String(tx.notes || '').startsWith(`[refund] Invoice ${charged.invoice.number}`) &&
    tx.amount === -1100,
);
await state.discard('transaction', refundRow);
const repairedQuote = model.refundQuote(afterPart(), state.data.invoiceLines, { [chargedLine.id]: 200 });
check('a deleted refund row does not change the remaining refund', remainingQuote.amount === 2200 && repairedQuote.amount === 2200, `${remainingQuote.amount} / ${repairedQuote.amount}`);

let saleGuard = '';
try {
  await sales.voidSale(charged.invoice);
} catch (err) {
  saleGuard = err.message;
}
check('a part-refunded sale cannot be voided', /refund recorded/i.test(saleGuard), saleGuard);
check('the refused void kept the payment', sales.salePayments(afterPart()).length === 1);

const rest = await sales.refundSale(charged.invoice, null, { date: todayISO() });
check('the remaining refund closes at the invoice total', rest.refunded === 2200 && rest.complete, `${rest.refunded} / ${rest.complete}`);
const restCredit = state.data.invoices.find(
  (row) => row.creditOf === charged.invoice.id && !row.deleted && row.creditTotal === 2200,
);
check('a second refund writes its own credit note', Boolean(restCredit));
const refundLedger = model.creditNotesFor(charged.invoice.id, state.data.invoices);
check(
  'the refund ledger reads oldest first (FIFO)',
  refundLedger.length === 2 && refundLedger[0].id === partCredit.id && refundLedger[1].id === restCredit.id,
  refundLedger.map((row) => `${row.issueDate}:${row.number}`).join(', '),
);
check(
  'each refund is noted on the original invoice',
  [partCredit, restCredit].every((note) => String(afterPart().notes).includes(note.number)),
  String(afterPart().notes),
);
check(
  'the credit notes add up to the original sale',
  state.data.invoices
    .filter((row) => row.creditOf === charged.invoice.id && !row.deleted)
    .reduce((total, row) => total + model.invoiceTotals(row, state.data.invoiceLines, []).total, 0) === -3300,
);
check(
  'the credit notes are not counted as register takings',
  model.registerDay(
    state.data.invoices,
    state.data.invoiceLines,
    state.data.payments,
    state.data.stockMovements,
    charged.invoice.issueDate,
  ).total === 3300,
);
check('the invoice is fully refunded', Boolean(afterPart().refundedAt));
check('every unit is back on the shelf', model.stockOnHand('svc-widget', state.data.stockMovements) === 10, String(model.stockOnHand('svc-widget', state.data.stockMovements)));
check('the refund state is complete', model.refundState(afterPart(), state.data.invoiceLines).complete);

/* --------------------------------------------------- invoice discounts */

// $20 taxable + $10 exempt, 15% tax: 3000 + 300 = 3300 before any discount.
const discounted = {
  id: 'disc-invoice',
  number: 'INV-DISCOUNT',
  taxBp: 1500,
  discountType: 'percent',
  discountValue: 1000,
};
const discountedLines = [
  { id: 'disc-a', invoiceId: discounted.id, description: 'Taxable', quantity: 100, unitPrice: 2000, taxable: true },
  { id: 'disc-b', invoiceId: discounted.id, description: 'Exempt', quantity: 100, unitPrice: 1000, taxable: false },
];
const discountedTotals = model.invoiceTotals(discounted, discountedLines, []);
check(
  'a 10% discount comes off the subtotal',
  discountedTotals.subtotal === 3000 && discountedTotals.discount === 300,
  `${discountedTotals.subtotal} / ${discountedTotals.discount}`,
);
check('tax follows the discounted taxable value', discountedTotals.tax === 270, String(discountedTotals.tax));
check('the discounted total is net plus tax', discountedTotals.total === 2970, String(discountedTotals.total));

const fixedTotals = model.invoiceTotals(
  { ...discounted, discountType: 'amount', discountValue: 500 },
  discountedLines,
  [],
);
check(
  'a fixed discount comes off before tax',
  fixedTotals.discount === 500 && fixedTotals.total === 2750,
  `${fixedTotals.discount} / ${fixedTotals.total}`,
);
check(
  'a discount cannot take the subtotal below zero',
  model.invoiceTotals({ ...discounted, discountType: 'amount', discountValue: 9000 }, discountedLines, []).discount === 3000,
);

const discountedHalf = model.refundQuote(discounted, discountedLines, { 'disc-a': 50 });
check(
  'a part refund returns the discounted value plus its tax',
  discountedHalf.amount === 1035,
  String(discountedHalf.amount),
);
const discountedRest = model.refundQuote(
  discounted,
  discountedLines.map((line) => (line.id === 'disc-a' ? { ...line, refundedQuantity: 50 } : line)),
  { 'disc-a': 50, 'disc-b': 100 },
);
check(
  'a discounted sale still refunds exactly to its total',
  discountedHalf.amount + discountedRest.amount === discountedTotals.total,
  `${discountedHalf.amount} + ${discountedRest.amount}`,
);

saleGuard = '';
try {
  await sales.refundSale(charged.invoice);
} catch (err) {
  saleGuard = err.message;
}
check('a refunded sale cannot be refunded twice', /already been refunded/i.test(saleGuard), saleGuard);

/* -------------------------------------------- refunding office invoices */

const saleNowOffice = new Date().toISOString();
await write('invoice', {
  id: 'svc-office',
  number: 'OFFICE-1',
  clientId: 'svc-client',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 1000,
  status: 'sent',
  channel: '',
  rev: 0,
  createdAt: saleNowOffice,
});
await write('invoiceLine', {
  id: 'svc-office-l1',
  invoiceId: 'svc-office',
  description: 'Consulting',
  quantity: 100,
  unitPrice: 5000,
  position: 0,
  taxable: true,
  rev: 0,
  createdAt: saleNowOffice,
});
let unpaidGuard = '';
try {
  await sales.refundSale(state.byId(state.data.invoices, 'svc-office'));
} catch (err) {
  unpaidGuard = err.message;
}
check('an unpaid office invoice cannot be refunded', /owing/i.test(unpaidGuard), unpaidGuard);

await write('payment', {
  id: 'svc-office-payment',
  invoiceId: 'svc-office',
  date: saleToday,
  amount: 5500,
  method: 'transfer',
  rev: 0,
  createdAt: saleNowOffice,
});
const officeRefund = await sales.refundSale(state.byId(state.data.invoices, 'svc-office'));
check(
  'a fully paid office invoice can be refunded',
  officeRefund.refunded === 5500 && officeRefund.cash === 5500 && Boolean(officeRefund.creditNote),
  `${officeRefund.refunded} / ${officeRefund.cash}`,
);
check(
  'the office refund posts a register row',
  state.data.transactions.some(
    (tx) =>
      String(tx.notes || '').startsWith(`[refund] Invoice OFFICE-1 · ${officeRefund.creditNote.number}`) &&
      tx.amount === -5500,
  ),
);
check(
  'the office credit note carries the full credit',
  officeRefund.creditNote?.creditTotal === 5500 &&
    officeRefund.creditNote?.creditOf === 'svc-office' &&
    officeRefund.creditNote?.channel === 'credit',
  JSON.stringify(officeRefund.creditNote),
);

let creditGuard = '';
try {
  await sales.refundSale(officeRefund.creditNote);
} catch (err) {
  creditGuard = err.message;
}
check('a credit note cannot be refunded', /credit note/i.test(creditGuard), creditGuard);

/* ------------------------------------- refund dates and account credit */

const dateNow = new Date().toISOString();
await write('invoice', {
  id: 'svc-date',
  number: 'DATE-1',
  clientId: 'svc-client',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 0,
  status: 'sent',
  channel: '',
  rev: 0,
  createdAt: dateNow,
});
await write('invoiceLine', {
  id: 'svc-date-l1',
  invoiceId: 'svc-date',
  description: 'Date test',
  quantity: 100,
  unitPrice: 1000,
  position: 0,
  taxable: true,
  rev: 0,
  createdAt: dateNow,
});
await write('payment', {
  id: 'svc-date-p1',
  invoiceId: 'svc-date',
  date: saleToday,
  amount: 1000,
  method: 'transfer',
  rev: 0,
  createdAt: dateNow,
});
let futureDate = '';
let earlyDate = '';
try {
  await sales.refundSale(state.byId(state.data.invoices, 'svc-date'), null, {
    date: '2999-01-01',
  });
} catch (err) {
  futureDate = err.message;
}
try {
  await sales.refundSale(state.byId(state.data.invoices, 'svc-date'), null, {
    date: '2020-01-01',
  });
} catch (err) {
  earlyDate = err.message;
}
check('a refund cannot be dated in the future', /future/i.test(futureDate), futureDate);
check('a refund cannot predate its invoice', /before DATE-1/i.test(earlyDate), earlyDate);

await write('invoice', {
  id: 'svc-acct-src',
  number: 'ACCT-1',
  clientId: 'svc-client',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 0,
  status: 'sent',
  channel: '',
  rev: 0,
  createdAt: dateNow,
});
await write('invoiceLine', {
  id: 'svc-acct-src-l1',
  invoiceId: 'svc-acct-src',
  description: 'Account credit source',
  quantity: 100,
  unitPrice: 1000,
  position: 0,
  taxable: true,
  rev: 0,
  createdAt: dateNow,
});
await write('payment', {
  id: 'svc-acct-src-p1',
  invoiceId: 'svc-acct-src',
  date: saleToday,
  amount: 1000,
  method: 'transfer',
  rev: 0,
  createdAt: dateNow,
});
const transactionsBefore = state.data.transactions.length;
const accountRefund = await sales.refundSale(
  state.byId(state.data.invoices, 'svc-acct-src'),
  null,
  { date: saleToday, reason: 'Kept on account', accountCredit: true },
);
check(
  'account credit pays no money out',
  accountRefund.cash === 0 &&
    accountRefund.accountCredit &&
    accountRefund.creditNote?.transactionId === null &&
    state.data.transactions.length === transactionsBefore,
  `${accountRefund.cash} / ${accountRefund.creditNote?.transactionId}`,
);
check(
  'the credit sits on the contact account',
  model.availableCredit('svc-client', state.data).total === 1000,
  String(model.availableCredit('svc-client', state.data).total),
);

await write('invoice', {
  id: 'svc-acct-target',
  number: 'ACCT-2',
  clientId: 'svc-client',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 0,
  status: 'sent',
  channel: '',
  rev: 0,
  createdAt: dateNow,
});
await write('invoiceLine', {
  id: 'svc-acct-target-l1',
  invoiceId: 'svc-acct-target',
  description: 'Account credit target',
  quantity: 100,
  unitPrice: 1000,
  position: 0,
  taxable: true,
  rev: 0,
  createdAt: dateNow,
});
const appliedCredit = await sales.applyAccountCredit(
  state.byId(state.data.invoices, 'svc-acct-target'),
);
check(
  'account credit is applied against the next invoice',
  appliedCredit === 1000 &&
    model.availableCredit('svc-client', state.data).total === 0 &&
    model.invoiceTotals(
      state.byId(state.data.invoices, 'svc-acct-target'),
      state.data.invoiceLines,
      state.data.payments,
    ).due === 0,
  `${appliedCredit} / ${model.availableCredit('svc-client', state.data).total}`,
);
const acctStatement = model.clientStatement('svc-client', state.data, {
  from: '0000-01-01',
  to: '9999-12-31',
});
check(
  'the statement counts the credit once, not the application too',
  !acctStatement.rows.some((row) => row.reference === 'ACCT-2' && row.payment > 0) &&
    acctStatement.rows.some((row) => row.kind === 'credit'),
  acctStatement.rows.map((row) => `${row.kind}:${row.reference}`).join(', '),
);

await write('client', {
  id: 'svc-limit',
  name: 'Limit Co',
  kind: 'customer',
  creditLimit: 5000,
  email: '',
  phone: '',
  address: '',
  notes: '',
  rev: 0,
  createdAt: dateNow,
});
let limitGuard = '';
try {
  await sales.chargeSale({
    cart: [{ productId: 'svc-widget', quantity: 1, unitPrice: 6000, taxable: false }],
    taxBp: 0,
    method: 'card',
    accountId: 'svc-account',
    clientId: 'svc-limit',
  });
} catch (err) {
  limitGuard = err.message;
}
check('a paused account cannot take a new sale', /paused/i.test(limitGuard), limitGuard);
check(
  'the limit is what pauses the account',
  model.contactLimit(state.byId(state.data.clients, 'svc-limit'), state.data).limit === 5000,
  String(model.contactLimit(state.byId(state.data.clients, 'svc-limit'), state.data).limit),
);

const partPaidNow = new Date().toISOString();
await write('invoice', {
  id: 'svc-office-paid',
  number: 'OFFICE-2',
  clientId: 'svc-client',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 0,
  status: 'sent',
  channel: '',
  rev: 0,
  createdAt: partPaidNow,
});
await write('invoiceLine', {
  id: 'svc-office-paid-l1',
  invoiceId: 'svc-office-paid',
  description: 'Support retainer',
  quantity: 100,
  unitPrice: 5000,
  position: 0,
  taxable: true,
  rev: 0,
  createdAt: partPaidNow,
});
await write('payment', {
  id: 'svc-office-paid-payment',
  invoiceId: 'svc-office-paid',
  date: saleToday,
  amount: 2000,
  method: 'transfer',
  rev: 0,
  createdAt: partPaidNow,
});
let partPaidGuard = '';
try {
  await sales.refundSale(state.byId(state.data.invoices, 'svc-office-paid'));
} catch (err) {
  partPaidGuard = err.message;
}
check('a part-paid office invoice is not refundable', /owing/i.test(partPaidGuard), partPaidGuard);

check(
  'credit notes and supplements number in their own series',
  /^CN-\d{4}-\d{4}$/.test(state.nextCreditNoteNumber()) &&
    /^SUP-\d{4}-0001$/.test(state.nextSupplementNumber()),
  `${state.nextCreditNoteNumber()} / ${state.nextSupplementNumber()}`,
);

await write('invoice', {
  id: 'svc-draft',
  number: 'SVC-DRAFT',
  clientId: 'svc-client',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 0,
  status: 'draft',
  channel: 'pos',
  rev: 0,
  createdAt: saleNow,
});
let draftError = '';
try {
  await sales.refundSale(state.byId(state.data.invoices, 'svc-draft'));
} catch (err) {
  draftError = err.message;
}
check('a draft POS invoice cannot be refunded', /draft/i.test(draftError), draftError);

// The statement must carry the refund payout as well as the credit note, or
// the closing balance lands short by the money handed back.
const statementFixture = {
  invoices: [
    {
      id: 'st-inv',
      clientId: 'st-client',
      number: 'ST-1',
      issueDate: '2026-01-01',
      status: 'sent',
      currency: 'USD',
      taxBp: 0,
      discountType: '',
      discountValue: 0,
      deleted: false,
    },
    {
      id: 'st-cn',
      clientId: 'st-client',
      number: 'CN-ST',
      issueDate: '2026-01-02',
      status: 'sent',
      currency: 'USD',
      taxBp: 0,
      discountType: '',
      discountValue: 0,
      creditOf: 'st-inv',
      creditTotal: 10000,
      transactionId: 'st-tx',
      deleted: false,
    },
  ],
  invoiceLines: [
    { id: 'st-l1', invoiceId: 'st-inv', quantity: 100, unitPrice: 10000, taxable: false, deleted: false, position: 0, createdAt: '2026-01-01' },
    { id: 'st-l2', invoiceId: 'st-cn', quantity: 100, unitPrice: -10000, taxable: false, deleted: false, position: 0, createdAt: '2026-01-02' },
  ],
  payments: [
    { id: 'st-p', invoiceId: 'st-inv', date: '2026-01-01', amount: 10000, deleted: false },
  ],
  transactions: [
    { id: 'st-tx', notes: '[refund] Invoice ST-1 · CN-ST', amount: -10000, date: '2026-01-02', deleted: false },
  ],
  projects: [],
};
const st = model.clientStatement('st-client', statementFixture, {
  from: '2026-01-01',
  to: '2026-01-31',
});
check('a refunded invoice closes its statement at zero', st.closing === 0, String(st.closing));
check(
  'the statement carries the credit note and the refund payout',
  st.rows.some((row) => row.kind === 'credit') &&
    st.rows.some((row) => row.kind === 'refund' && row.charge === 10000),
  st.rows.map((row) => `${row.kind}:${row.charge}/${row.payment}`).join(', '),
);
check(
  'same-day statement rows keep a fixed order',
  st.rows.map((row) => row.kind).join(',') === 'invoice,payment,credit,refund',
  st.rows.map((row) => row.kind).join(','),
);

const ledger = model.contactLedger('svc-client', {
  invoices: state.data.invoices,
  invoiceLines: state.data.invoiceLines,
  payments: state.data.payments,
  transactions: state.data.transactions,
});
check('a customer refund is not counted as money you owe', ledger.payable === 0, String(ledger.payable));

/* ------------------------------------- supplier credits and returns */

await write('client', {
  id: 'svc-vendor-credit',
  name: 'Credit Vendor',
  kind: 'vendor',
  accountNumber: 'VC-1',
  email: '',
  phone: '',
  address: '',
  notes: '',
  creditLimit: 0,
  rev: 0,
  createdAt: dateNow,
});

const supplierBill = async (id, number, cents, paid) => {
  await write('bill', {
    id,
    number,
    clientId: 'svc-vendor-credit',
    issueDate: saleToday,
    dueDate: saleToday,
    currency: 'USD',
    taxBp: 0,
    status: paid ? 'paid' : 'open',
    rev: 0,
    createdAt: dateNow,
  });
  await write('billLine', {
    id: `${id}-l1`,
    billId: id,
    description: `${number} parts`,
    quantity: 100,
    unitPrice: cents,
    position: 0,
    rev: 0,
    createdAt: dateNow,
  });
  if (paid) {
    await write('billPayment', {
      id: `${id}-p1`,
      billId: id,
      accountId: 'svc-account',
      date: saleToday,
      amount: cents,
      notes: 'paid source',
      rev: 0,
      createdAt: dateNow,
    });
  }
};

await supplierBill('svc-sup-source', 'SUP-1', 5000, true);
await supplierBill('svc-sup-target', 'SUP-2', 3000, false);
await supplierBill('svc-sup-target2', 'SUP-3', 3000, false);
await supplierBill('svc-sup-cash', 'SUP-4', 4000, true);

const transactionsBeforeCredit = state.data.transactions.length;
const supplierReturn = await purchases.recordSupplierReturn(
  state.byId(state.data.bills, 'svc-sup-source'),
  {
    lines: { 'svc-sup-source-l1': 40 },
    date: saleToday,
    reason: 'Damaged parts',
    accountCredit: true,
  },
);
check(
  'a supplier return kept on account writes no register row',
  supplierReturn.accountCredit &&
    supplierReturn.credit.transactionId === null &&
    state.data.transactions.length === transactionsBeforeCredit,
  String(state.data.transactions.length - transactionsBeforeCredit),
);
check(
  'the supplier credit is available to spend',
  model.availableSupplierCredit('svc-vendor-credit', state.data).total === 2000,
  String(model.availableSupplierCredit('svc-vendor-credit', state.data).total),
);

const applied = await purchases.applySupplierCredit(
  state.byId(state.data.bills, supplierReturn.credit.id),
  'svc-sup-target',
  1200,
);
check(
  'supplier credit pays the target bill without a register row',
  applied.amount === 1200 &&
    state.data.transactions.length === transactionsBeforeCredit &&
    model.billTotals(
      state.byId(state.data.bills, 'svc-sup-target'),
      state.data.billLines,
      state.data.billPayments,
    ).due === 1800,
  String(applied.amount),
);
check(
  'the credit ledger shows what is applied and what is left',
  model.supplierCredits(state.data).find((row) => row.credit.id === supplierReturn.credit.id)
    ?.applied === 1200 &&
    model.supplierCredits(state.data).find((row) => row.credit.id === supplierReturn.credit.id)
      ?.remaining === 800,
  JSON.stringify(
    model.supplierCredits(state.data)
      .filter((row) => row.credit.id === supplierReturn.credit.id)
      .map((row) => [row.applied, row.remaining]),
  ),
);

await purchases.applySupplierCredit(
  state.byId(state.data.bills, supplierReturn.credit.id),
  'svc-sup-target',
  800,
);
let spentGuard = '';
try {
  await purchases.applySupplierCredit(
    state.byId(state.data.bills, supplierReturn.credit.id),
    'svc-sup-target2',
    100,
  );
} catch (err) {
  spentGuard = err.message;
}
check('a used supplier credit cannot be applied again', /fully used/i.test(spentGuard), spentGuard);
check(
  'both applications reduce the target bill to what is still owed',
  model.billTotals(
    state.byId(state.data.bills, 'svc-sup-target'),
    state.data.billLines,
    state.data.billPayments,
  ).due === 1000,
  String(
    model.billTotals(
      state.byId(state.data.bills, 'svc-sup-target'),
      state.data.billLines,
      state.data.billPayments,
    ).due,
  ),
);

const supplierStatement = model.vendorStatement('svc-vendor-credit', state.data, {
  from: '0000-01-01',
  to: '9999-12-31',
});
check(
  'the vendor statement carries the supplier credit once, not as a payment too',
  supplierStatement.rows.some((row) => row.kind === 'credit' && row.charge < 0) &&
    !supplierStatement.rows.some((row) => row.kind === 'credit-applied'),
  supplierStatement.rows.map((row) => row.kind).join(','),
);
check(
  'the vendor balance is the bills still owed less the credit left',
  supplierStatement.closing === 4000,
  String(supplierStatement.closing),
);

const firstApplication = model
  .supplierCreditApplications(supplierReturn.credit.id, state.data.billPayments)
  .find((payment) => payment.amount === 1200);
await purchases.removeSupplierCreditApplication(firstApplication);
check(
  'undoing an application returns the credit and reopens the bill',
  model.availableSupplierCredit('svc-vendor-credit', state.data).total === 1200 &&
    model.billTotals(
      state.byId(state.data.bills, 'svc-sup-target'),
      state.data.billLines,
      state.data.billPayments,
    ).due === 2200,
  `${model.availableSupplierCredit('svc-vendor-credit', state.data).total}`,
);

const openBillTotal = state.data.bills
  .filter(
    (bill) =>
      !bill.deleted &&
      bill.clientId === 'svc-vendor-credit' &&
      !bill.creditOf &&
      !['draft', 'void'].includes(bill.status),
  )
  .reduce(
    (total, bill) =>
      total + Math.max(model.billTotals(bill, state.data.billLines, state.data.billPayments).due, 0),
    0,
  );
const supplierAging = model.agingReport(state.data, saleToday);
check(
  'payables aging nets supplier credit against the vendor balance',
  supplierAging.payable.total === openBillTotal - 1200,
  `${supplierAging.payable.total} vs ${openBillTotal} - 1200`,
);

const cashReturn = await purchases.recordSupplierReturn(
  state.byId(state.data.bills, 'svc-sup-cash'),
  {
    lines: { 'svc-sup-cash-l1': 25 },
    date: saleToday,
    reason: 'Refunded',
    accountCredit: false,
  },
);
check(
  'a cash supplier return writes its register row and leaves no credit',
  state.data.transactions.length === transactionsBeforeCredit + 1 &&
    state.data.transactions.some(
      (tx) => tx.id === cashReturn.credit.transactionId && tx.notes.startsWith(TX_TAG.SUPPLIER_RETURN),
    ) &&
    model.availableSupplierCredit('svc-vendor-credit', state.data).total === 1200,
  String(model.availableSupplierCredit('svc-vendor-credit', state.data).total),
);
let cashCreditGuard = '';
try {
  await purchases.applySupplierCredit(
    state.byId(state.data.bills, cashReturn.credit.id),
    'svc-sup-target2',
    100,
  );
} catch (err) {
  cashCreditGuard = err.message;
}
check(
  'a supplier credit already paid in cash cannot be applied',
  /refunded in cash/i.test(cashCreditGuard),
  cashCreditGuard,
);

let futureReturn = '';
try {
  await purchases.recordSupplierReturn(state.byId(state.data.bills, 'svc-sup-source'), {
    lines: { 'svc-sup-source-l1': 1 },
    date: '2999-01-01',
  });
} catch (err) {
  futureReturn = err.message;
}
check('a supplier return cannot be dated in the future', /after/i.test(futureReturn), futureReturn);

// Line-level return: restocks the shelf and records how much of the source
// line has come back, so the same unit cannot be returned twice.
await write('client', {
  id: 'svc-vendor-line',
  name: 'Line Vendor',
  kind: 'vendor',
  accountNumber: 'VL-1',
  email: '',
  phone: '',
  address: '',
  notes: '',
  creditLimit: 0,
  rev: 0,
  createdAt: dateNow,
});
await write('bill', {
  id: 'svc-sup-line',
  number: 'SUP-LINE',
  clientId: 'svc-vendor-line',
  issueDate: saleToday,
  dueDate: saleToday,
  currency: 'USD',
  taxBp: 0,
  status: 'paid',
  rev: 0,
  createdAt: dateNow,
});
await write('billLine', {
  id: 'svc-sup-line-l1',
  billId: 'svc-sup-line',
  description: 'Service widget',
  quantity: 200,
  unitPrice: 2500,
  position: 0,
  productId: 'svc-widget',
  rev: 0,
  createdAt: dateNow,
});
await write('billPayment', {
  id: 'svc-sup-line-p1',
  billId: 'svc-sup-line',
  accountId: 'svc-account',
  date: saleToday,
  amount: 5000,
  notes: 'paid source',
  rev: 0,
  createdAt: dateNow,
});
const stockBeforeLineReturn = model.stockOnHand('svc-widget', state.data.stockMovements);
const lineReturn = await purchases.recordSupplierReturn(
  state.byId(state.data.bills, 'svc-sup-line'),
  { lines: { 'svc-sup-line-l1': 100 }, date: saleToday, reason: 'One back', accountCredit: true },
);
check(
  'a line return is valued at the returned quantity',
  lineReturn.amount === 2500 &&
    model.billTotals(
      state.byId(state.data.bills, lineReturn.credit.id),
      state.data.billLines,
      state.data.billPayments,
    ).total === -2500,
  `${lineReturn.amount}`,
);
check(
  'a line return restocks the product',
  model.stockOnHand('svc-widget', state.data.stockMovements) === stockBeforeLineReturn + 1,
  `${stockBeforeLineReturn} -> ${model.stockOnHand('svc-widget', state.data.stockMovements)}`,
);
check(
  'the source line remembers what came back',
  state.byId(state.data.billLines, 'svc-sup-line-l1').refundedQuantity === 100,
  String(state.byId(state.data.billLines, 'svc-sup-line-l1').refundedQuantity),
);
let overLineGuard = '';
try {
  await purchases.recordSupplierReturn(state.byId(state.data.bills, 'svc-sup-line'), {
    lines: { 'svc-sup-line-l1': 200 },
    date: saleToday,
    accountCredit: true,
  });
} catch (err) {
  overLineGuard = err.message;
}
check(
  'a line cannot return more than is left on it',
  /still returnable/i.test(overLineGuard) &&
    state.byId(state.data.billLines, 'svc-sup-line-l1').refundedQuantity === 100,
  overLineGuard,
);

/* ------------------------------------------------ second-opinion maths */

const mathInvoice = {
  id: 'math-inv',
  taxBp: 1333,
  discountType: 'percent',
  discountValue: 733,
};
const mathLines = [
  { id: 'ml1', invoiceId: 'math-inv', quantity: 333, unitPrice: 1999, taxable: true, deleted: false },
  { id: 'ml2', invoiceId: 'math-inv', quantity: 100, unitPrice: 501, taxable: false, deleted: false },
];
const mathTotals = model.invoiceTotals(mathInvoice, mathLines, []);
const mathExpected = expectedInvoiceTotals(mathInvoice, mathLines);
check(
  'the independent total agrees to the cent on a rounded invoice',
  mathTotals.subtotal === mathExpected.subtotal &&
    mathTotals.discount === mathExpected.discount &&
    mathTotals.tax === mathExpected.tax &&
    mathTotals.total === mathExpected.total,
  JSON.stringify({ mathTotals, mathExpected }),
);
check(
  'a correct invoice has no math issues',
  invoiceMathIssues(mathInvoice, mathTotals, mathLines).length === 0,
  JSON.stringify(invoiceMathIssues(mathInvoice, mathTotals, mathLines)),
);
check(
  'a tampered total is caught by the second opinion',
  invoiceMathIssues(mathInvoice, { ...mathTotals, total: mathTotals.total + 1 }, mathLines).length > 0,
);

const integrityFixture = {
  invoices: [
    { id: 'i1', number: 'I-1', status: 'sent', taxBp: 0, discountValue: 0, issueDate: '2026-01-01', clientId: 'c1' },
    { id: 'cn1', number: 'CN-1', status: 'sent', taxBp: 0, creditOf: 'i1', creditTotal: 100, issueDate: '2026-01-02', clientId: 'c1' },
  ],
  invoiceLines: [
    { id: 'il1', invoiceId: 'i1', quantity: 100, unitPrice: 1000, taxable: true },
    { id: 'il2', invoiceId: 'cn1', quantity: 100, unitPrice: 100, taxable: true },
  ],
  payments: [
    { id: 'p1', invoiceId: 'i1', amount: 1000, creditNoteId: 'cn1', date: '2026-01-02' },
    { id: 'p2', invoiceId: 'i1', amount: 100, creditNoteId: 'cn1', date: '2026-01-02' },
  ],
  bills: [],
  billLines: [],
  billPayments: [],
  purchaseOrders: [],
  transactions: [],
  clients: [],
  accounts: [],
  categories: [],
  projects: [],
  estimates: [],
  estimateLines: [],
  budgets: [],
  recurring: [],
  products: [],
  stockMovements: [],
};
const badCredit = integrityIssues(integrityFixture);
check(
  'the data check catches credit spent twice',
  badCredit.errors.some((issue) => issue.code === 'credit'),
  badCredit.errors.map((issue) => issue.code).join(','),
);

/* ---------------------------------------------- sync payload contract */

// The browser queues whole rows and the server maps them onto columns. These
// checks feed the real payload builder into the real op applier with a fake
// connection, so a renamed field or a forgotten column fails here rather than
// halfway through a sync against MariaDB.

const sampleId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sampleDate = '2026-12-04T10:00:00.000Z';
const sampleMysql = '2026-12-04 10:00:00.000';
const stockItem = sampleId(9);

const sampleRows = {
  invoice: {
    id: sampleId(1),
    number: 'INV-2026-0099',
    categoryId: sampleId(9),
    clientId: null,
    projectId: null,
    issueDate: '2026-12-04',
    dueDate: null,
    currency: 'USD',
    taxBp: 1500,
    discountType: 'percent',
    discountValue: 1000,
    status: 'sent',
    issuerId: 'issuer-1',
    channel: 'pos',
    sentOn: null,
    lastReminderOn: null,
    paymentUrl: '',
    pricesIncludeTax: false,
    lateFeeBp: 0,
    refundedAt: '2026-12-05',
    creditOf: sampleId(6),
    transactionId: sampleId(7),
    creditTotal: 1100,
    refundReason: 'Customer return',
    supplementOf: sampleId(8),
    notes: '[pos]',
    rev: 0,
    createdAt: sampleDate,
    updatedAt: sampleDate,
    deleted: false,
  },
  invoiceLine: {
    id: sampleId(2),
    invoiceId: sampleId(1),
    description: 'Widget',
    quantity: 200,
    unitPrice: 1000,
    position: 0,
    categoryId: sampleId(9),
    taxable: false,
    taxBp: null,
    taxJurisdiction: '',
    productId: stockItem,
    refundedQuantity: 100,
    rev: 1,
    createdAt: sampleDate,
    updatedAt: sampleDate,
    deleted: false,
  },
  payment: {
    id: sampleId(3),
    invoiceId: sampleId(1),
    projectId: null,
    accountId: sampleId(4),
    transactionId: sampleId(5),
    transactionIds: '[]',
    date: '2026-12-04',
    amount: 3450,
    tendered: 4000,
    changeCents: 550,
    method: 'cash',
    creditNoteId: null,
    notes: 'POS · cash',
    rev: 2,
    createdAt: sampleDate,
    updatedAt: sampleDate,
    deleted: false,
  },
  transaction: {
    id: sampleId(6),
    accountId: sampleId(4),
    categoryId: sampleId(7),
    projectId: null,
    contactId: sampleId(8),
    transferId: '',
    importHash: '',
    checkNumber: '',
    splitGroupId: '',
    date: '2026-12-05',
    payee: 'Walk-in refund',
    notes: '[refund] Invoice INV-2026-0099',
    amount: -1100,
    taxCents: 0,
    cleared: true,
    rev: 3,
    createdAt: sampleDate,
    updatedAt: sampleDate,
    deleted: false,
  },
  stockMovement: {
    id: sampleId(10),
    productId: stockItem,
    quantity: 1,
    reason: 'return',
    unitCost: 400,
    refId: sampleId(1),
    location: 'Main',
    date: '2026-12-05',
    notes: 'Part refund INV-2026-0099',
    rev: 4,
    createdAt: sampleDate,
    updatedAt: sampleDate,
    deleted: false,
  },
  billPayment: {
    id: sampleId(11),
    billId: sampleId(12),
    accountId: null,
    transactionId: null,
    transactionIds: '[]',
    creditBillId: sampleId(13),
    date: '2026-12-05',
    amount: 500,
    method: 'cheque',
    checkNumber: '1024',
    notes: '[credit] BCN-2026-0001 → BILL-2026-0099',
    rev: 5,
    createdAt: sampleDate,
    updatedAt: sampleDate,
    deleted: false,
  },
};

function fakeConn(existing = null) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return [existing ? [existing] : []];
    },
    async execute(sql, params) {
      calls.push({ sql, params });
      return [{}];
    },
  };
}

/** The INSERT column list zipped with the params, i.e. the row written. */
function writtenRow(call) {
  const match = /INSERT INTO \w+ \(([^)]*)\)/.exec(call.sql);
  if (!match) throw new Error(`not an insert: ${call.sql}`);
  const row = {};
  match[1]
    .split(',')
    .map((column) => column.trim())
    .forEach((column, index) => {
      row[column] = call.params[index];
    });
  return row;
}

for (const [entity, row] of Object.entries(sampleRows)) {
  const payload = payloadOf(row);
  check(
    `${entity} payload carries every entity field`,
    Object.keys(payload).sort().join(',') === Object.keys(ENTITIES[entity].fields).sort().join(','),
    Object.keys(payload).join(','),
  );
}

const billPaymentConn = fakeConn();
// The credit-application rule asks the database for the credit and its uses.
billPaymentConn.query = async (query, params) => {
  billPaymentConn.calls.push({ sql: query, params });
  if (query.includes('FROM bills')) return [[{ credit_total: 500, transaction_id: null }]];
  if (query.includes('SUM(amount)')) return [[{ total: 0 }]];
  return [[]];
};
await applyOp(
  billPaymentConn,
  {
    entity: 'billPayment',
    type: 'create',
    entityId: sampleRows.billPayment.id,
    payload: payloadOf(sampleRows.billPayment),
  },
  6,
  sampleMysql,
);
const createdBillPayment = writtenRow(billPaymentConn.calls.at(-1));
check(
  'sync writes bill_payments.credit_bill_id',
  createdBillPayment.credit_bill_id === sampleId(13),
  String(createdBillPayment.credit_bill_id),
);

async function creditRuleError(creditTotal, used, transactionId = null) {
  const conn = fakeConn();
  conn.query = async (query, params) => {
    conn.calls.push({ sql: query, params });
    if (query.includes('FROM bills')) {
      return [[{ credit_total: creditTotal, transaction_id: transactionId }]];
    }
    if (query.includes('SUM(amount)')) return [[{ total: used }]];
    return [[]];
  };
  try {
    await applyOp(
      conn,
      {
        entity: 'billPayment',
        type: 'create',
        entityId: sampleRows.billPayment.id,
        payload: payloadOf(sampleRows.billPayment),
      },
      8,
      sampleMysql,
    );
    return '';
  } catch (err) {
    return err.message;
  }
}
check(
  'the server refuses to over-apply supplier credit',
  /more supplier credit/i.test(await creditRuleError(400, 0)),
  await creditRuleError(400, 0),
);
check(
  'the server refuses to apply a cash-refunded supplier credit',
  /refunded in cash/i.test(await creditRuleError(500, 0, 'tx-1')),
  await creditRuleError(500, 0, 'tx-1'),
);

const lineConn = fakeConn();
await applyOp(
  lineConn,
  {
    entity: 'invoiceLine',
    type: 'create',
    entityId: sampleRows.invoiceLine.id,
    payload: payloadOf(sampleRows.invoiceLine),
  },
  7,
  sampleMysql,
);
const createdLine = writtenRow(lineConn.calls.at(-1));
check('sync writes invoice_lines.product_id', createdLine.product_id === stockItem, String(createdLine.product_id));
check('sync writes invoice_lines.refunded_qty', createdLine.refunded_qty === 100, String(createdLine.refunded_qty));
check('sync writes invoice_lines.taxable as 0/1', createdLine.taxable === 0, String(createdLine.taxable));
check('sync stamps the new revision', createdLine.rev === 7, String(createdLine.rev));

const existingLine = {
  id: sampleRows.invoiceLine.id,
  invoice_id: sampleRows.invoiceLine.invoiceId,
  description: 'Widget',
  quantity: 200,
  unit_price: 1000,
  position: 0,
  taxable: 1,
  product_id: stockItem,
  refunded_qty: 0,
  rev: 3,
  created_at: sampleMysql,
  updated_at: sampleMysql,
  deleted_at: null,
};
const updateConn = fakeConn(existingLine);
await applyOp(
  updateConn,
  {
    entity: 'invoiceLine',
    type: 'update',
    entityId: existingLine.id,
    payload: { refundedQuantity: 100 },
  },
  8,
  sampleMysql,
);
const updatedCall = updateConn.calls.at(-1);
check(
  'a partial line update touches only refunded_qty',
  /refunded_qty/.test(updatedCall.sql) && !/description/.test(updatedCall.sql),
  updatedCall.sql,
);
const partialLine = writtenRow(updatedCall);
check('the partial update writes the new returned quantity', partialLine.refunded_qty === 100, String(partialLine.refunded_qty));
check(
  'the partial update leaves the stored tax flag alone',
  partialLine.taxable === undefined,
  String(partialLine.taxable),
);

const invoiceConn = fakeConn();
await applyOp(
  invoiceConn,
  {
    entity: 'invoice',
    type: 'create',
    entityId: sampleRows.invoice.id,
    payload: payloadOf(sampleRows.invoice),
  },
  9,
  sampleMysql,
);
const createdInvoice = writtenRow(invoiceConn.calls.at(-1));
check('sync writes invoices.refunded_at', createdInvoice.refunded_at === '2026-12-05', String(createdInvoice.refunded_at));
check('sync writes invoices.channel', createdInvoice.channel === 'pos', String(createdInvoice.channel));
check('sync writes invoices.tax_bp', createdInvoice.tax_bp === 1500, String(createdInvoice.tax_bp));
check('sync writes invoices.discount_type', createdInvoice.discount_type === 'percent', String(createdInvoice.discount_type));
check('sync writes invoices.discount_value', createdInvoice.discount_value === 1000, String(createdInvoice.discount_value));
check('sync writes invoices.credit_of', createdInvoice.credit_of === sampleId(6), String(createdInvoice.credit_of));
check('sync writes invoices.transaction_id', createdInvoice.transaction_id === sampleId(7), String(createdInvoice.transaction_id));
check('sync writes invoices.credit_total', createdInvoice.credit_total === 1100, String(createdInvoice.credit_total));
check('sync writes invoices.refund_reason', createdInvoice.refund_reason === 'Customer return', String(createdInvoice.refund_reason));
check('sync writes invoices.supplement_of', createdInvoice.supplement_of === sampleId(8), String(createdInvoice.supplement_of));

const paymentConn = fakeConn();
paymentConn.query = async (query, params) => {
  paymentConn.calls.push({ sql: query, params });
  if (query.includes('FROM invoices')) {
    return [[{ id: sampleId(1), credit_of: null, tax_bp: 0, discount_type: '', discount_value: 0, prices_include_tax: 0 }]];
  }
  if (query.includes('FROM invoice_lines')) return [[{ quantity: 100, unit_price: 3450, taxable: 1, tax_bp: null }]];
  if (query.includes('SUM(amount)')) return [[{ paid: 0 }]];
  return [[]];
};
await applyOp(
  paymentConn,
  {
    entity: 'payment',
    type: 'create',
    entityId: sampleRows.payment.id,
    payload: payloadOf(sampleRows.payment),
  },
  10,
  sampleMysql,
);
const createdPayment = writtenRow(paymentConn.calls.at(-1));
check('sync writes payments.tendered', createdPayment.tendered === 4000, String(createdPayment.tendered));
check('sync writes payments.change_cents', createdPayment.change_cents === 550, String(createdPayment.change_cents));

const refundConn = fakeConn();
await applyOp(
  refundConn,
  {
    entity: 'transaction',
    type: 'create',
    entityId: sampleRows.transaction.id,
    payload: payloadOf(sampleRows.transaction),
  },
  11,
  sampleMysql,
);
const createdRefund = writtenRow(refundConn.calls.at(-1));
check('sync writes a refund expense', createdRefund.amount === -1100, String(createdRefund.amount));
check(
  'sync keeps the refund on its contact',
  createdRefund.contact_id === sampleId(8),
  String(createdRefund.contact_id),
);
check(
  'sync writes the refund note the day report reads',
  createdRefund.notes === '[refund] Invoice INV-2026-0099',
  String(createdRefund.notes),
);

const returnConn = fakeConn();
await applyOp(
  returnConn,
  {
    entity: 'stockMovement',
    type: 'create',
    entityId: sampleRows.stockMovement.id,
    payload: payloadOf(sampleRows.stockMovement),
  },
  12,
  sampleMysql,
);
const createdReturn = writtenRow(returnConn.calls.at(-1));
check('sync writes a return movement', createdReturn.reason === 'return' && createdReturn.quantity === 1, JSON.stringify(createdReturn));
check(
  'sync links the return to its sale',
  createdReturn.ref_id === sampleId(1),
  String(createdReturn.ref_id),
);
check('sync keeps the returned cost', createdReturn.unit_cost === 400, String(createdReturn.unit_cost));

let rejected = '';
try {
  await applyOp(
    fakeConn(),
    {
      entity: 'invoice',
      type: 'create',
      entityId: sampleId(11),
      payload: { ...payloadOf(sampleRows.invoice), status: 'bogus' },
    },
    11,
    sampleMysql,
  );
} catch (err) {
  rejected = err.message;
}
check('sync rejects an unknown invoice status', /status must be one of/.test(rejected), rejected);

const serializedLine = serializeRow(ENTITIES.invoiceLine, {
  ...existingLine,
  refunded_qty: 100,
  taxable: 1,
});
check('a pulled line keeps its stock item', serializedLine.productId === stockItem, String(serializedLine.productId));
check(
  'a pulled line keeps its returned quantity',
  serializedLine.refundedQuantity === 100,
  String(serializedLine.refundedQuantity),
);
check('a pulled tax flag is a boolean', serializedLine.taxable === true, String(serializedLine.taxable));

const serializedPayment = serializeRow(ENTITIES.payment, {
  ...existingLine,
  id: sampleRows.payment.id,
  invoice_id: sampleRows.payment.invoiceId,
  pay_date: '2026-12-04',
  amount: 3450,
  tendered: 4000,
  change_cents: 550,
  method: 'cash',
  rev: 4,
  created_at: sampleMysql,
  updated_at: sampleMysql,
  deleted_at: null,
});
check('a pulled payment keeps its change', serializedPayment.changeCents === 550, String(serializedPayment.changeCents));

/* --------------------------------------------------------- test data JSON */

// The app imports this exact file, so it has to stay a complete, internally
// consistent dataset. Dates are rebased on import; the stored file must not be
// rewritten just by reading it.

const testText = await fs.readFile(path.join(siteRoot, 'test-data.json'), 'utf8');
let testPayload = null;
try {
  testPayload = readTestData(testText);
  check('test-data.json is valid test data', true);
} catch (err) {
  check('test-data.json is valid test data', false, err.message);
}

let badTestData = '';
try {
  readTestData('{"app":"something-else"}');
} catch (err) {
  badTestData = err.message;
}
check('the test-data reader rejects a foreign file', /not a Moneycraft test-data/i.test(badTestData), badTestData);

if (testPayload) {
  const stores = Object.keys(testPayload.data);
  const testRows = stores.reduce((total, name) => total + testPayload.data[name].length, 0);
  check(
    'test data names the Northline company and its build date',
    testPayload.name === 'Northline Computer Co.' && /^\d{4}-\d{2}-\d{2}$/.test(testPayload.asOf),
    `${testPayload.name} / ${testPayload.asOf}`,
  );
  check(
    'test data covers every entity store',
    stores.length === Object.keys(ENTITY_STORE).length && stores.every((name) => entityForStore(name)),
    stores.join(','),
  );
  check('test data holds the whole test company', testRows === 200, String(testRows));
  const testAudit = integrityIssues(testPayload.data);
  check(
    'the test data passes the totals and credit data check',
    testAudit.ok && testAudit.warnings.length === 0,
    `${testAudit.errors.length} errors / ${testAudit.warnings.length} warnings`,
  );

const reservedA = state.nextCreditNoteNumber();
const reservedB = state.nextCreditNoteNumber();
check(
  'credit note numbers are reserved before they are saved',
  reservedA !== reservedB,
  `${reservedA} / ${reservedB}`,
);

const seededCredit = testPayload.data.invoices.find((row) => row.number === 'CN-2026-0001');
check(
  'test data ships a credit note for a till sale',
  seededCredit?.creditOf === 'inv-0009' &&
    seededCredit?.creditTotal === 7935 &&
    seededCredit?.channel === 'credit',
  JSON.stringify(seededCredit || null),
);
  check(
    'test data ships purchase orders, one linked to its bill',
    testPayload.data.purchaseOrders?.length === 2 &&
      testPayload.data.purchaseOrders.every((po) => /^PO-\d{4}-\d{4}$/.test(po.number)) &&
      testPayload.data.purchaseOrders.some((po) => po.billId === 'bill-0001'),
    JSON.stringify(testPayload.data.purchaseOrders || null),
  );
  check(
    'the seeded credit note matches its returned line and register row',
  testPayload.data.invoiceLines.some(
    (line) => line.invoiceId === 'inv-0009' && line.refundedQuantity === 100,
  ) &&
    seededCredit?.refundReason === 'Customer returned one RAM stick' &&
    testPayload.data.transactions.some(
      (tx) =>
        String(tx.notes || '').startsWith('[refund] Invoice INV-2026-0009') &&
        tx.amount === -7935 &&
        tx.notes.includes('CN-2026-0001'),
    ) &&
    String(testPayload.data.invoices.find((row) => row.id === 'inv-0009')?.notes || '').includes(
      'CN-2026-0001',
    ),
);

  const testIds = testDataIds(testPayload);
  check(
    'every test row has a unique id',
    stores.every((name) => {
      const rows = testPayload.data[name];
      return rows.every((row) => row && row.id) && testIds.get(name).size === rows.length;
    }),
  );

  const testInvoiceIds = new Set(testPayload.data.invoices.map((row) => row.id));
  const testProductIds = new Set(testPayload.data.products.map((row) => row.id));
  check(
    'test invoice lines point at a test invoice',
    testPayload.data.invoiceLines.every((row) => testInvoiceIds.has(row.invoiceId)),
  );
  check(
    'test payments point at a test invoice',
    testPayload.data.payments.every((row) => !row.invoiceId || testInvoiceIds.has(row.invoiceId)),
  );
  check(
    'test stock movements point at a test item',
    testPayload.data.stockMovements.every((row) => testProductIds.has(row.productId)),
  );

  const future = '2030-01-15';
  const delta = daysBetween(testPayload.asOf, future);
  const rebased = rebaseTestData(testPayload, future);
  const testInvoice = testPayload.data.invoices.find((row) => row.number === 'INV-2026-0006');
  const movedInvoice = rebased.data.invoices.find((row) => row.id === testInvoice.id);
  check(
    'importing rebases dates and the budget month',
    rebased.asOf === future &&
      daysBetween(testInvoice.issueDate, movedInvoice.issueDate) === delta &&
      rebased.data.budgets.every((row) => row.month === '2030-01'),
    `${movedInvoice.issueDate} / ${rebased.data.budgets[0]?.month}`,
  );
  check(
    'rebasing does not rewrite the stored file',
    testPayload.asOf !== future &&
      testPayload.data.invoices.find((row) => row.id === testInvoice.id).issueDate === testInvoice.issueDate,
  );

  const imported = await importTestData(testPayload);
  check(
    'importing writes every test row',
    imported.restored === testRows && imported.skipped.length === 0,
    JSON.stringify(imported.skipped.slice(0, 2)),
  );
  check(
    'imported data is readable in the app',
    state.data.invoices.length === testPayload.data.invoices.length &&
      state.data.products.length === testPayload.data.products.length,
    `${state.data.invoices.length} invoices / ${state.data.products.length} items`,
  );

  await state.commit(
    'account',
    {
      id: 'check-user-account',
      name: 'A row the user added',
      type: 'cash',
      currency: 'USD',
      openingBalance: 0,
      rev: 0,
      createdAt: new Date().toISOString(),
    },
    'create',
  );
  const cleared = await clearTestData(testPayload);
  check('clearing removes exactly the imported rows', cleared.removed === testRows, String(cleared.removed));
  check('clearing keeps a row the user added', Boolean(state.byId(state.data.accounts, 'check-user-account')));
  check(
    'clearing leaves no test invoices or items',
    state.data.invoices.length === 0 && state.data.products.length === 0,
    `${state.data.invoices.length} / ${state.data.products.length}`,
  );
}


/* ------------------------------------------------- new feature contracts */

// Tax: per-line rates and inclusive pricing must not move legacy invoices.
const mixedTaxInvoice = { id: 'mix-tax', taxBp: 1000, discountType: '', discountValue: 0, creditOf: null };
const mixedTaxLines = [
  { id: 'mt1', invoiceId: 'mix-tax', quantity: 100, unitPrice: 1000, taxable: true, taxBp: 0 },
  { id: 'mt2', invoiceId: 'mix-tax', quantity: 100, unitPrice: 1000, taxable: true, taxBp: 2000 },
];
const mixedTax = model.invoiceTotals(mixedTaxInvoice, mixedTaxLines, []);
check('per-line tax rates are summed, not one document rate', mixedTax.tax === 200 && mixedTax.total === 2200, JSON.stringify(mixedTax));
const inclusiveTax = model.invoiceTotals(
  { ...mixedTaxInvoice, pricesIncludeTax: true },
  [{ id: 'it1', invoiceId: 'mix-tax', quantity: 100, unitPrice: 1100, taxable: true }],
  [],
);
check(
  'tax-inclusive prices split net and tax without changing the gross total',
  inclusiveTax.netSubtotal === 1000 && inclusiveTax.tax === 100 && inclusiveTax.total === 1100,
  JSON.stringify(inclusiveTax),
);
check(
  'a line with no override still uses the document rate',
  model.invoiceTotals(
    { id: 'legacy-tax', taxBp: 1500, discountType: '', discountValue: 0 },
    [{ id: 'lt1', invoiceId: 'legacy-tax', quantity: 100, unitPrice: 1000, taxable: true }],
    [],
  ).tax === 150,
);

const billTax = model.billTotals(
  { id: 'bill-tax', taxBp: 1000, creditOf: null },
  [
    { id: 'bt1', billId: 'bill-tax', quantity: 100, unitPrice: 1000, taxable: true, taxBp: 0 },
    { id: 'bt2', billId: 'bill-tax', quantity: 100, unitPrice: 1000, taxable: true, taxBp: 2000 },
  ],
  [],
);
check('bill totals follow the same per-line tax as invoices', billTax.tax === 200 && billTax.total === 2200, JSON.stringify(billTax));
check(
  'a legacy bill keeps its one document tax rate',
  model.billTotals(
    { id: 'bill-legacy', taxBp: 1500, creditOf: null },
    [{ id: 'bl1', billId: 'bill-legacy', quantity: 100, unitPrice: 1000, taxable: true }],
    [],
  ).tax === 150,
);
const estimateTax = model.estimateTotals(
  { id: 'est-tax', taxBp: 1000 },
  [
    { id: 'et1', estimateId: 'est-tax', quantity: 100, unitPrice: 1000, taxable: true, taxBp: 0 },
    { id: 'et2', estimateId: 'est-tax', quantity: 100, unitPrice: 1000, taxable: true, taxBp: 2000 },
  ],
);
check('estimate totals follow the same per-line tax as invoices', estimateTax.tax === 200 && estimateTax.total === 2200, JSON.stringify(estimateTax));
check(
  'an all-exempt bill charges no document tax',
  model.billTotals(
    { id: 'bill-exempt', taxBp: 1500, creditOf: null },
    [{ id: 'be1', billId: 'bill-exempt', quantity: 100, unitPrice: 1000, taxable: false }],
    [],
  ).tax === 0,
);
check(
  'an all-exempt estimate charges no document tax',
  model.estimateTotals(
    { id: 'est-exempt', taxBp: 1500 },
    [{ id: 'ee1', estimateId: 'est-exempt', quantity: 100, unitPrice: 1000, taxable: false }],
  ).tax === 0,
);

// Purchasing totals, status and three-way matching.
const poFixture = {
  id: 'po1', amount: 0, taxBp: 1000, status: 'open', description: '',
};
const poLineFixture = [
  { id: 'pol1', poId: 'po1', productId: 'p1', description: 'Part', quantity: 1000, quantityReceived: 400, unitCost: 500, taxBp: null, position: 0 },
  { id: 'pol2', poId: 'po1', productId: 'p2', description: 'Cable', quantity: 200, quantityReceived: 200, unitCost: 1000, taxBp: null, position: 1 },
];
const poSum = purchasing.poTotals(poFixture, poLineFixture);
check('a PO total includes line tax and ignores the legacy amount', poSum.subtotal === 7000 && poSum.tax === 700 && poSum.total === 7700, JSON.stringify(poSum));
check('a partly received PO is partial', purchasing.poState(poFixture, poLineFixture).key === 'partial');
const poMatch = purchasing.threeWayMatch(
  { id: 'b1', poId: 'po1' },
  [
    { id: 'bl1', billId: 'b1', productId: 'p1', description: 'Part', quantity: 400, unitPrice: 600, position: 0 },
  ],
  poFixture,
  poLineFixture,
);
check(
  'three-way matching flags a billed cost above the order',
  poMatch.rows.some((row) => row.key === 'p:p1' && row.priceDifference > 0),
  JSON.stringify(poMatch.rows),
);

// Bank reconciliation fingerprints, duplicates and lock dates.
const a = { date: '2026-12-01', amount: -1250, payee: '  ACME   Store ', id: 'a' };
const b = { date: '2026-12-01', amount: -1250, payee: 'acme store', id: 'b' };
check('statement fingerprints ignore case and extra spaces', reconcile.fingerprint(a) === reconcile.fingerprint(b));
check('an exact imported row is found again', reconcile.findDuplicate(a, [b])?.id === 'b');
check('a near-date same-amount row is offered as a match', reconcile.matchCandidates({ date: '2026-12-02', amount: -1250, payee: 'Acme' }, [b]).some((row) => row.transaction.id === 'b'));
check('a reconciled date locks that day and earlier', reconcile.isLocked({ reconciledThrough: '2026-12-01' }, '2026-12-01') && !reconcile.isLocked({ reconciledThrough: '2026-12-01' }, '2026-12-02'));

// Inventory location counts and reorder suggestions.
const locMoves = [
  { id: 'm1', productId: 'p', quantity: 5, location: 'Main', date: '2026-12-01', reason: 'opening', deleted: false },
  { id: 'm2', productId: 'p', quantity: 3, location: 'Shelf', date: '2026-12-01', reason: 'purchase', deleted: false },
  { id: 'm3', productId: 'p', quantity: -2, location: 'Main', date: '2026-12-02', reason: 'sale', deleted: false },
];
check('on-hand can be counted for one location', inventory.onHandAt('p', locMoves, 'Main') === 3 && inventory.onHandAt('p', locMoves) === 6);
const reorder = inventory.reorderSuggestions(
  [{ id: 'p', sku: 'P', name: 'Part', reorderLevel: 2, trackStock: true, active: true }],
  [
    ...locMoves,
    { id: 'm4', productId: 'p', quantity: -4, location: 'Main', date: todayISO(), reason: 'sale', deleted: false },
  ],
  { days: 30, leadDays: 14, asOf: todayISO() },
)[0];
check('reorder suggestions use recent sales and lead time', reorder.suggested > 0, JSON.stringify(reorder));

// Accounting reports run from the same data and reconcile their own totals.
const accountingData = {
  accounts: [{ id: 'cash', name: 'Cash', type: 'cash', openingBalance: 10000, currency: 'USD', archived: false }],
  transactions: [],
  invoices: [
    { id: 'ar1', number: 'I-1', status: 'sent', issueDate: '2026-12-01', dueDate: '2026-12-10', taxBp: 0, discountType: '', discountValue: 0, clientId: 'c1' },
  ],
  invoiceLines: [{ id: 'arl1', invoiceId: 'ar1', quantity: 100, unitPrice: 5000, taxable: true }],
  payments: [],
  bills: [],
  billLines: [],
  billPayments: [],
  products: [{ id: 'p', name: 'Part', trackStock: true, cost: 300, price: 500, active: true, deleted: false }],
  stockMovements: [{ id: 'sm1', productId: 'p', quantity: 10, reason: 'opening', unitCost: 300, date: '2026-12-01', deleted: false }],
  recurring: [],
  categories: [],
  projects: [],
};
const sheet = accounting.balanceSheet(accountingData, '2026-12-31');
check('the balance sheet carries cash, receivables and inventory', sheet.cash === 10000 && sheet.receivable === 5000 && sheet.inventoryValue === 3000, JSON.stringify(sheet.assets));
const valuation = accounting.inventoryValuation(accountingData.products, accountingData.stockMovements);
check('inventory valuation uses the movement cost', valuation.value === 3000 && valuation.rows[0].quantity === 10, JSON.stringify(valuation));
const forecast = accounting.cashFlowForecast(accountingData, { from: '2026-12-01', weeks: 2 });
check('the cash forecast starts from cash and adds the open invoice', forecast.totalIn >= 5000, JSON.stringify(forecast.weeks[0]));
const checklist = accounting.closeChecklist(accountingData, '2026-12-31');
check('the close checklist reports open receivables', checklist.items.some((item) => item.key === 'overdue' && item.count > 0), JSON.stringify(checklist));

// Server-side second line of defence.
const serverRules = async (conn, entity, id, payload) => {
  try {
    await enforceRules(conn, entity, id, null, payload);
    return '';
  } catch (err) {
    return err.message;
  }
};
const overdraftConn = {
  async query(query) {
    if (query.includes('FROM accounts')) return [[{ name: 'Cash', type: 'cash', opening_balance: 0, overdraft_limit: 500 }]];
    if (query.includes('SUM(amount)')) return [[{ movement: 0 }]];
    return [[]];
  },
};
check('the server refuses spending past an overdraft', (await serverRules(overdraftConn, 'transaction', 'tx1', { accountId: 'a1', amount: -700 })).includes('overdraft'));
check('the server allows spending inside the overdraft', (await serverRules(overdraftConn, 'transaction', 'tx1', { accountId: 'a1', amount: -400 })) === '');
const ceilingConn = {
  async query(query) {
    if (query.includes('FROM invoices')) return [[{ id: 'i1', credit_of: null, tax_bp: 0, discount_type: '', discount_value: 0, prices_include_tax: 0 }]];
    if (query.includes('FROM invoice_lines')) return [[{ quantity: 100, unit_price: 1000, taxable: 1, tax_bp: null }]];
    if (query.includes('SUM(amount)')) return [[{ paid: 0 }]];
    return [[]];
  },
};
check('the server refuses a payment above the invoice', (await serverRules(ceilingConn, 'payment', 'pay1', { invoiceId: 'i1', amount: 1100 })).includes('still due'));
check('the server allows a payment at the invoice total', (await serverRules(ceilingConn, 'payment', 'pay1', { invoiceId: 'i1', amount: 1000 })) === '');

/* ------------------------------- no silent truncation or dropped writes */

let tooLongError = '';
try {
  await applyOp(
    fakeConn(),
    { entity: 'account', type: 'create', entityId: sampleId(40), payload: { name: 'x'.repeat(121) } },
    40,
    sampleMysql,
  );
} catch (err) {
  tooLongError = err.message;
}
check(
  'a value over the field limit is refused, not truncated',
  /longer than 120 characters/.test(tooLongError),
  tooLongError,
);

// A 1 MB file read as a data URL, the largest the attachment card accepts.
const contentMax = ENTITIES.attachment.fields.content.max;
const oneMegabyteUrl = `data:application/pdf;base64,${'a'.repeat(Math.ceil(1000000 / 3) * 4)}`;
check(
  'a 1 MB file becomes a data URL inside the attachment field',
  oneMegabyteUrl.length <= contentMax,
  `${oneMegabyteUrl.length} > ${contentMax}`,
);
let attachmentError = '';
try {
  await applyOp(
    fakeConn(),
    {
      entity: 'attachment',
      type: 'create',
      entityId: sampleId(41),
      payload: {
        entityType: 'invoice',
        entityId: sampleId(1),
        name: 'scan.pdf',
        mime: 'application/pdf',
        size: 1000000,
        content: oneMegabyteUrl,
      },
    },
    41,
    sampleMysql,
  );
} catch (err) {
  attachmentError = err.message;
}
check('that data URL is stored whole', attachmentError === '', attachmentError);

// The server rule and the browser now run the same exposure calculation, so an
// unused credit note lowers the exposure for both: $80 owed - $30 credit = $50
// against a $100 limit leaves room for a $40 invoice but not a $60 one.
const creditLimitConn = {
  async query(query) {
    if (query.includes('FROM clients')) {
      return [[{ name: 'Limit Co', kind: 'customer', credit_limit: 10000 }]];
    }
    if (query.includes('FROM invoices WHERE id')) {
      return [[{ id: 'inv-new', client_id: 'c-limit', status: 'sent', credit_of: null, tax_bp: 0, discount_type: '', discount_value: 0, prices_include_tax: 0 }]];
    }
    if (query.includes('FROM invoices')) {
      return [
        [
          { id: 'inv-open', client_id: 'c-limit', status: 'sent', credit_of: null, tax_bp: 0, discount_type: '', discount_value: 0, prices_include_tax: 0 },
          { id: 'inv-credit', client_id: 'c-limit', status: 'sent', credit_of: 'inv-open', credit_total: 3000, tax_bp: 0, discount_type: '', discount_value: 0, prices_include_tax: 0 },
        ],
      ];
    }
    if (query.includes('FROM invoice_lines')) {
      return [[{ id: 'line-open', invoice_id: 'inv-open', quantity: 100, unit_price: 8000, taxable: 1, tax_bp: null }]];
    }
    if (query.includes('FROM payments')) return [[]];
    return [[]];
  },
};
const limitBook = {
  invoices: [
    { id: 'inv-open', clientId: 'c-limit', status: 'sent', issueDate: '2026-12-01', taxBp: 0, discountType: '', discountValue: 0 },
    { id: 'inv-credit', clientId: 'c-limit', status: 'sent', creditOf: 'inv-open', creditTotal: 3000, taxBp: 0 },
  ],
  invoiceLines: [{ id: 'line-open', invoiceId: 'inv-open', quantity: 100, unitPrice: 8000, taxable: true }],
  payments: [],
};
check(
  'the browser and the server share one credit exposure',
  model.creditExposure({ id: 'c-limit', kind: 'customer', creditLimit: 10000 }, limitBook).exposure === 5000,
  JSON.stringify(model.creditExposure({ id: 'c-limit', kind: 'customer', creditLimit: 10000 }, limitBook)),
);
const pendingLine = (unitPrice) => ({
  invoiceId: 'inv-new',
  description: 'Sale',
  quantity: 100,
  unitPrice,
  position: 0,
});
const smallLine = await serverRules(creditLimitConn, 'invoiceLine', 'line-new', pendingLine(4000));
check('the server allows a line the browser credit check allows', smallLine === '', smallLine);
const bigLine = await serverRules(creditLimitConn, 'invoiceLine', 'line-new', pendingLine(6000));
check('the server refuses a line the browser credit check refuses', /credit limit/.test(bigLine), bigLine);

// The same limit on the payable side: $60 already owed to a supplier against a
// $100 limit leaves room for a $30 bill line but not a $50 one.
const vendorLimitConn = {
  async query(query, params = []) {
    if (query.includes('FROM clients')) {
      return [[{ name: 'Parts Ltd', kind: 'vendor', credit_limit: 10000 }]];
    }
    if (query.includes('FROM bills WHERE id')) {
      if (params[0] === 'bill-missing') return [[]];
      return [[{ id: 'bill-open', client_id: 'v-limit', status: 'open', credit_of: null, tax_bp: 0 }]];
    }
    if (query.includes('FROM bills')) {
      return [[{ id: 'bill-open', client_id: 'v-limit', status: 'open', credit_of: null, tax_bp: 0 }]];
    }
    if (query.includes('FROM bill_lines')) {
      return [[{ id: 'bill-line', bill_id: 'bill-open', quantity: 100, unit_price: 6000, tax_bp: null, position: 0 }]];
    }
    return [[]];
  },
};
const billLine = (unitPrice) => ({
  billId: 'bill-open',
  description: 'Parts',
  quantity: 100,
  unitPrice,
  position: 1,
});
const vendorSmall = await serverRules(vendorLimitConn, 'billLine', 'bill-line-new', billLine(3000));
check('the server allows a bill line inside the supplier limit', vendorSmall === '', vendorSmall);
const vendorBig = await serverRules(vendorLimitConn, 'billLine', 'bill-line-new', billLine(5000));
check('the server refuses a bill line past the supplier limit', /credit limit/.test(vendorBig), vendorBig);
const vendorHeader = await serverRules(vendorLimitConn, 'bill', 'bill-new', { clientId: 'v-limit', status: 'open' });
check('the server allows an empty bill that stays inside the limit', vendorHeader === '', vendorHeader);
const fakeCredit = await serverRules(vendorLimitConn, 'bill', 'bill-fake', {
  clientId: 'v-limit',
  status: 'open',
  creditOf: 'bill-missing',
});
check('a supplier credit must point at a real bill', /does not exist/.test(fakeCredit), fakeCredit);

// A bill that declares itself paid with no payment rows used to be invisible to
// the payable side, which let it hold lines for free. It now counts as open.
const paidBillConn = {
  async query(query) {
    if (query.includes('FROM clients')) {
      return [[{ name: 'Parts Ltd', kind: 'vendor', credit_limit: 10000 }]];
    }
    if (query.includes('FROM bills')) {
      return [[{ id: 'bill-paid', client_id: 'v-limit', status: 'paid', credit_of: null, tax_bp: 0 }]];
    }
    if (query.includes('FROM bill_lines')) {
      return [[{ id: 'bill-paid-line', bill_id: 'bill-paid', quantity: 100, unit_price: 9000, tax_bp: null, position: 0 }]];
    }
    return [[]];
  },
};
const paidLine = (unitPrice) => ({
  billId: 'bill-paid',
  description: 'Stock',
  quantity: 100,
  unitPrice,
  position: 1,
});
const paidAtLimit = await serverRules(paidBillConn, 'billLine', 'bill-paid-line-2', paidLine(1000));
check('a bill with no payment rows still counts against the supplier limit', paidAtLimit === '', paidAtLimit);
const paidOver = await serverRules(paidBillConn, 'billLine', 'bill-paid-line-2', paidLine(1500));
check('a paid-looking bill cannot hide its lines from the supplier limit', /credit limit/.test(paidOver), paidOver);

// The credit check no longer re-reads rows the book already holds, and a vendor
// book skips the whole receivable side: fewer queries per check.
const countedCalls = [];
const countedConn = {
  query(sql, params) {
    countedCalls.push(sql);
    return creditLimitConn.query(sql, params);
  },
};
const ownLine = await serverRules(countedConn, 'invoiceLine', 'line-open-2', {
  invoiceId: 'inv-open',
  description: 'More',
  quantity: 100,
  unitPrice: 4000,
  position: 1,
});
check(
  'a line on an invoice already in the book is checked without re-reading it',
  ownLine === '' &&
    countedCalls.length === 5 &&
    !countedCalls.some((sql) => /invoice_id = \?/.test(sql)),
  `${ownLine} / ${countedCalls.length} queries`,
);
const vendorCalls = [];
const countedVendorConn = {
  query(sql, params) {
    vendorCalls.push(sql);
    return vendorLimitConn.query(sql, params);
  },
};
const countedVendorLine = await serverRules(
  countedVendorConn,
  'billLine',
  'bill-line-new',
  billLine(3000),
);
check(
  'a vendor credit check reads no invoice rows at all',
  countedVendorLine === '' &&
    // bill by id, client, bills, bill lines, bill payments, transactions
    vendorCalls.length === 6 &&
    !vendorCalls.some((sql) => /FROM invoices|FROM invoice_lines|FROM payments/.test(sql)),
  `${countedVendorLine} / ${vendorCalls.length} queries`,
);

// Detailed reports: an account statement opens before the period, carries the
// balance through each row and closes after it; category amounts split by
// month; the cheque register lists numbered rows only.
const reportAccount = { id: 'acc-report', name: 'Checking', openingBalance: 100000, currency: 'USD' };
const reportRows = [
  { id: 't0', accountId: 'acc-report', date: '2026-01-31', amount: -20000, payee: 'Before', cleared: true },
  { id: 't1', accountId: 'acc-report', date: '2026-02-01', amount: 50000, payee: 'In', categoryId: 'cat-sales', cleared: true },
  { id: 't2', accountId: 'acc-report', date: '2026-02-10', amount: -30000, payee: 'Out', categoryId: 'cat-rent', cleared: false, checkNumber: '1024' },
  { id: 't3', accountId: 'acc-report', date: '2026-03-01', amount: 10000, payee: 'After', cleared: true },
];
const reportCategories = [
  { id: 'cat-sales', name: 'Sales', kind: 'income' },
  { id: 'cat-rent', name: 'Rent', kind: 'expense' },
];
const statement = model.accountStatement(reportAccount, reportRows, reportCategories, {
  from: '2026-02-01',
  to: '2026-02-28',
});
check(
  'an account statement opens before the period and closes after it',
  statement.opening === 80000 &&
    statement.closing === 100000 &&
    statement.count === 2 &&
    statement.totalIn === 50000 &&
    statement.totalOut === 30000 &&
    statement.rows[1].running === 100000 &&
    statement.rows[1].category === 'Rent' &&
    statement.uncleared === 1,
  JSON.stringify({ opening: statement.opening, closing: statement.closing, rows: statement.count }),
);
const categoryAmounts = model.categoryReport(reportRows, reportCategories, {
  from: '2026-02-01',
  to: '2026-02-28',
});
check(
  'category amounts are split by month and by side',
  categoryAmounts.months.length === 1 &&
    categoryAmounts.months[0] === '2026-02' &&
    categoryAmounts.income[0].amount === 50000 &&
    categoryAmounts.income[0].byMonth['2026-02'] === 50000 &&
    categoryAmounts.expenses[0].amount === 30000 &&
    categoryAmounts.totalIncome === 50000 &&
    categoryAmounts.totalExpenses === 30000,
  JSON.stringify(categoryAmounts),
);
const filledMonths = model.categoryReport(
  [
    { id: 'f1', date: '2026-01-05', amount: 1000, categoryId: 'cat-sales' },
    { id: 'f3', date: '2026-03-05', amount: -2000, categoryId: 'cat-rent' },
  ],
  reportCategories,
  { from: '2026-01-01', to: '2026-03-31' },
);
check(
  'category amounts keep a column for a month with no rows',
  filledMonths.months.join(',') === '2026-01,2026-02,2026-03',
  JSON.stringify(filledMonths.months),
);
check(
  'every month in a period is listed, empty or not',
  model.monthsBetweenDates('2026-01-01', '2026-03-31').join(',') === '2026-01,2026-02,2026-03' &&
    model.monthsBetweenDates('2025-11-30', '2026-02-01').join(',') ===
      '2025-11,2025-12,2026-01,2026-02' &&
    model.monthsBetweenDates('', '2026-02-01') === null &&
    model.monthsBetweenDates('2026-01-01', '') === null &&
    model.monthsBetweenDates('2016-01-01', '2026-12-31') === null,
  JSON.stringify([
    model.monthsBetweenDates('2026-01-01', '2026-03-31'),
    model.monthsBetweenDates('2016-01-01', '2026-12-31'),
  ]),
);
const wideMonths = model.categoryReport(
  [{ id: 'w1', date: '2016-01-05', amount: 1000, categoryId: 'cat-sales' }],
  reportCategories,
  { from: '2016-01-01', to: '2026-12-31' },
);
check(
  'a range wider than ten years lists only the months that have rows',
  wideMonths.months.join(',') === '2016-01',
  JSON.stringify(wideMonths.months),
);
const cheques = model.chequeRegister(reportRows, [reportAccount], {
  from: '2026-02-01',
  to: '2026-02-28',
});
check(
  'the cheque register lists numbered rows only',
  cheques.count === 1 &&
    cheques.rows[0].checkNumber === '1024' &&
    cheques.rows[0].account === 'Checking' &&
    cheques.out === 30000 &&
    cheques.total === -30000,
  JSON.stringify(cheques),
);

const statementCsv = model.statementCsvRows(statement);
check(
  'a statement CSV keeps the cheque number with its row',
  statementCsv[0].length === 8 &&
    statementCsv[0][2] === 'cheque_number' &&
    statementCsv.every((row) => row.length === 8) &&
    statementCsv[1][2] === '' &&
    statementCsv[2][2] === '' &&
    statementCsv[3][2] === '1024',
  JSON.stringify(statementCsv),
);

// Editing a transfer rewrites both of its sides in place, so an edit never
// leaves the old pair behind as a second copy of the money.
const transferRows = [
  { id: 'tr-out', accountId: 'acc-report', date: '2026-02-05', amount: -25000, transferId: 'tr-1' },
  { id: 'tr-in', accountId: 'acc-other', date: '2026-02-05', amount: 25000, transferId: 'tr-1' },
  { id: 'tr-gone', accountId: 'acc-other', date: '2026-02-05', amount: 25000, transferId: 'tr-2', deleted: true },
  { id: 'plain-1', accountId: 'acc-report', date: '2026-02-06', amount: -1000 },
];
check(
  'editing a transfer replaces both of its sides',
  model.transferEditRows(transferRows, transferRows[0]).map((row) => row.id).join(',') ===
    'tr-out,tr-in' &&
    model.transferEditRows(transferRows, transferRows[1]).map((row) => row.id).join(',') ===
      'tr-out,tr-in' &&
    model.transferEditRows(transferRows, { id: 'plain-1', accountId: 'acc-report' })
      .map((row) => row.id)
      .join(',') === 'plain-1' &&
    model.transferEditRows(transferRows, null).length === 0,
  JSON.stringify({
    fromOut: model.transferEditRows(transferRows, transferRows[0]).map((row) => row.id),
    fromPlain: model.transferEditRows(transferRows, { id: 'plain-1' }).map((row) => row.id),
  }),
);
check(
  'a deleted side of a transfer is not rewritten by an edit',
  model.transferEditRows(transferRows, { id: 'tr-gone', transferId: 'tr-2' }).length === 0,
  JSON.stringify(model.transferEditRows(transferRows, { id: 'tr-gone', transferId: 'tr-2' })),
);

// A saved reconciliation must only lock rows that are still on that account,
// still cleared and still inside its statement date.
const savedRecon = {
  statementDate: '2026-02-28',
  clearedBalance: 120000,
  transactionIds: JSON.stringify(['t1', 't2']),
};
const reconRows = [
  reportRows[1],
  { ...reportRows[2], cleared: true },
  reportRows[3],
];
const locked = reconcile.savedRows(savedRecon, reportAccount, reconRows);
check(
  'a saved reconciliation locks its cleared rows in date order',
  locked.rows.length === 2 &&
    locked.rows[1].tx.id === 't2' &&
    locked.rows[1].running === 120000 &&
    locked.drift === 0 &&
    locked.changed.length === 0,
  JSON.stringify(locked),
);
const escaped = reconcile.savedRows(savedRecon, reportAccount, [
  { ...reconRows[0], accountId: 'acc-other' },
  { ...reconRows[1], cleared: false },
  reconRows[2],
]);
check(
  'rows changed since the reconciliation are reported, not counted as locked',
  escaped.rows.length === 0 &&
    escaped.changed.length === 2 &&
    escaped.changed[0].reason === 'moved to another account' &&
    escaped.changed[1].reason === 'no longer cleared' &&
    escaped.drift === -20000,
  JSON.stringify({ changed: escaped.changed, drift: escaped.drift }),
);
const redated = reconcile.savedRows(savedRecon, reportAccount, [
  reconRows[0],
  { ...reconRows[1], date: '2026-03-02' },
]);
check(
  'a row dated after the saved statement is no longer locked',
  redated.rows.length === 1 &&
    redated.changed[0]?.reason === 'dated after the statement' &&
    redated.drift === 30000,
  JSON.stringify({ changed: redated.changed, drift: redated.drift }),
);

// A batch can accept some operations and refuse others. A refused one must not
// vanish with the batch: it moves to the rejected list and can be retried.
Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
await resetLocal();
await enqueue({
  opId: 'sync-ok',
  entity: 'account',
  type: 'create',
  entityId: sampleId(42),
  payload: { name: 'Kept' },
  queuedAt: '2026-12-05T09:00:00.000Z',
});
await enqueue({
  opId: 'sync-refused',
  entity: 'account',
  type: 'create',
  entityId: sampleId(43),
  payload: { name: 'x'.repeat(121) },
  queuedAt: '2026-12-05T09:00:01.000Z',
});
const realFetch = globalThis.fetch;
globalThis.fetch = async () =>
  new Response(
    JSON.stringify({
      rev: 20,
      applied: [
        { opId: 'sync-ok', ok: true },
        { opId: 'sync-refused', ok: false, error: 'name is longer than 120 characters' },
      ],
      changes: {},
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
await syncEngine.syncNow();
const refusedRows = await syncEngine.rejectedOps();
check(
  'a refused operation is kept with its error instead of dropped',
  (await pendingOps()).length === 0 &&
    refusedRows.length === 1 &&
    refusedRows[0].op.opId === 'sync-refused' &&
    /longer than 120 characters/.test(refusedRows[0].error),
  JSON.stringify(refusedRows),
);

globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  return new Response(
    JSON.stringify({
      rev: 21,
      applied: (body.ops || []).map((op) => ({ opId: op.opId, ok: true })),
      changes: {},
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};
await syncEngine.retryRejectedOps();
check(
  'retrying the refused operation clears it once the server accepts it',
  (await pendingOps()).length === 0 && (await syncEngine.rejectedOps()).length === 0,
  JSON.stringify(await syncEngine.rejectedOps()),
);

// A refusal the user does not want to fix can be dismissed: it leaves the
// banner and is not sent again, but the local row keeps the edit.
await enqueue({
  opId: 'sync-dismiss',
  entity: 'account',
  type: 'create',
  entityId: sampleId(44),
  payload: { name: 'y'.repeat(121) },
  queuedAt: '2026-12-05T09:00:02.000Z',
});
globalThis.fetch = async () =>
  new Response(
    JSON.stringify({
      rev: 22,
      applied: [
        { opId: 'sync-dismiss', ok: false, error: 'name is longer than 120 characters' },
      ],
      changes: {},
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
await syncEngine.syncNow();
const beforeDismiss = await syncEngine.rejectedOps();
await syncEngine.dismissRejectedOps();
const afterDismiss = await syncEngine.rejectedOps();
check(
  'a dismissed refusal stops asking without being sent or forgotten',
  beforeDismiss.length === 1 &&
    afterDismiss.length === 1 &&
    afterDismiss.every((row) => row.dismissed) &&
    (await pendingOps()).length === 0,
  JSON.stringify(afterDismiss),
);

// Saving the same row again is a new chance for it, so the dismissed entry goes.
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  return new Response(
    JSON.stringify({
      rev: 23,
      applied: (body.ops || []).map((op) => ({ opId: op.opId, ok: true })),
      changes: {},
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};
await enqueue({
  opId: 'sync-refix',
  entity: 'account',
  type: 'update',
  entityId: sampleId(44),
  payload: { name: 'Fixed' },
  queuedAt: '2026-12-05T09:00:03.000Z',
});
await syncEngine.syncNow();
check(
  'saving the same row again clears its dismissed refusal',
  (await syncEngine.rejectedOps()).length === 0 && (await pendingOps()).length === 0,
  JSON.stringify(await syncEngine.rejectedOps()),
);
globalThis.fetch = realFetch;

/* -------------------------------------- topic checks, one file per area */
// A file in scripts/checks/ exports a function that is handed this file's
// check() helper, so an area can add its own checks without editing this file.
const checksDir = path.join(here, 'checks');
const topicFiles = (await fs.readdir(checksDir).catch(() => [])).filter((file) => file.endsWith('.mjs')).sort();
for (const file of topicFiles) {
  const topic = await import(path.join(checksDir, file));
  if (typeof topic.default === 'function') await topic.default(check);
}

/* -------------------------------------------------------------- report */

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  for (const failure of failures) console.log(`  - ${failure}`);
  process.exit(1);
}

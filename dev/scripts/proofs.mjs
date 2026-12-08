// Zero-dependency automated Accounting & Double-Entry Math Proof Suite.
// Run directly with: node dev/scripts/proofs.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as model from '../../js/model.js';
import * as accounting from '../../js/accounting.js';
import { splitEvenly, splitProblem, splitTotal } from '../../js/splits.js';
import { auditBooksIntegrity, buildDoubleEntryTrialBalance } from '../../js/doubleEntry.js';
import { trialTransaction, trialTransfer } from '../../js/trial.js';
import { amountToWords } from '../../js/checkprint.js';
import { detectSubscriptions } from '../../js/subscriptions.js';
import { buildFinancialInsights } from '../../js/insights.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const testData = JSON.parse(fs.readFileSync(path.join(root, 'test-data.json'), 'utf8'));

let passed = 0;
function proof(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log('MoneyCraft Accounting & Double-Entry Proof Suite\n');

proof('1. Full bundled test-data.json passes all 8 Books Integrity Proofs', () => {
  const audit = auditBooksIntegrity(testData.data, { asOf: testData.asOf || '2099-12-31' });
  for (const c of audit.checks) {
    assert.equal(c.ok, true, `Failed check ${c.id}: ${c.detail}`);
  }
  assert.equal(audit.trialBalance.balanced, true);
  assert.equal(audit.trialBalance.difference, 0);
  assert.equal(audit.trialBalance.totalDebits, audit.trialBalance.totalCredits);
});

proof('2. Balance Sheet historical asOf payment cutoff (payments after asOf do not wipe earlier AR/AP)', () => {
  const book = {
    accounts: [{ id: 'a1', name: 'Checking', type: 'checking', openingBalance: 100000 }],
    categories: [],
    transactions: [{ id: 't1', accountId: 'a1', date: '2026-07-05', amount: 50000 }],
    invoices: [{ id: 'i1', number: 'INV-1', issueDate: '2026-06-15', status: 'paid', taxBp: 0 }],
    invoiceLines: [{ id: 'il1', invoiceId: 'i1', quantity: 100, unitPrice: 50000, taxable: false }],
    payments: [{ id: 'p1', invoiceId: 'i1', date: '2026-07-05', amount: 50000 }],
    bills: [],
    billLines: [],
    billPayments: [],
    products: [],
    stockMovements: [],
    clients: [],
  };
  const june30 = accounting.balanceSheet(book, '2026-06-30');
  const july10 = accounting.balanceSheet(book, '2026-07-10');
  // June 30: $1,000 cash + $500 receivable = $1,500 equity
  assert.equal(june30.cash, 100000);
  assert.equal(june30.receivable, 50000);
  assert.equal(june30.equity, 150000);
  // July 10: $1,500 cash + $0 receivable = $1,500 equity (no double-count, no missing $500!)
  assert.equal(july10.cash, 150000);
  assert.equal(july10.receivable, 0);
  assert.equal(july10.equity, 150000);
});

proof('3. Overpaid Credit Card positive balance is conserved as an Asset (zero vanishing cents)', () => {
  const book = {
    accounts: [{ id: 'cc1', name: 'Visa', type: 'credit', openingBalance: 20000 }],
    transactions: [],
    invoices: [],
    invoiceLines: [],
    payments: [],
    bills: [],
    billLines: [],
    billPayments: [],
    products: [],
    stockMovements: [],
    clients: [],
  };
  const bs = accounting.balanceSheet(book, '2026-12-01');
  assert.equal(bs.totalAssets, 20000);
  assert.equal(bs.totalLiabilities, 0);
  assert.equal(bs.equity, 20000);
});

proof('4. Supplier credit held is classified as an Asset, never a Liability', () => {
  const book = {
    accounts: [{ id: 'a1', name: 'Checking', type: 'checking', openingBalance: 50000 }],
    transactions: [],
    invoices: [],
    invoiceLines: [],
    payments: [],
    bills: [
      { id: 'b1', number: 'B-1', clientId: 'v1', issueDate: '2026-06-01', status: 'open', taxBp: 0, creditOf: 'b0', creditTotal: 15000 },
    ],
    billLines: [{ id: 'bl1', billId: 'b1', quantity: 100, unitPrice: 15000 }],
    billPayments: [],
    products: [],
    stockMovements: [],
    clients: [{ id: 'v1', name: 'Vendor A', role: 'vendor' }],
  };
  const bs = accounting.balanceSheet(book, '2026-06-30');
  assert.equal(
    bs.liabilities.some((r) => /supplier credit/i.test(r.label)),
    false,
    'Supplier credit must never appear in liabilities',
  );
});

proof('5. Double-entry Trial Balance catches orphaned one-sided transfer via Suspense + Integrity Audit', () => {
  const broken = {
    accounts: [{ id: 'a1', name: 'Checking', type: 'checking', openingBalance: 10000 }],
    categories: [],
    transactions: [
      { id: 't1', accountId: 'a1', date: '2026-06-01', amount: -2500, transferId: 'tr-orphan' },
    ],
    invoices: [],
    invoiceLines: [],
    payments: [],
    bills: [],
    billLines: [],
    billPayments: [],
  };
  const audit = auditBooksIntegrity(broken, { asOf: '2026-06-30' });
  const trCheck = audit.checks.find((c) => c.id === 'transfer-symmetry');
  assert.equal(trCheck.ok, false, 'Orphaned transfer must be flagged');
  const tb = buildDoubleEntryTrialBalance(broken, { asOf: '2026-06-30' });
  assert.equal(tb.balanced, true, 'Trial balance still stays algebraically balanced via 3999 Suspense');
  assert.equal(tb.rows.some((r) => r.code === '3999'), true);
});

proof('6. Split transaction penny-remainder conservation (100 cents / 3 = 33 + 33 + 34 = 100)', () => {
  const parts = splitEvenly(100, 3);
  assert.deepEqual(parts, [33, 33, 34]);
  assert.equal(splitTotal(parts.map((amount) => ({ amount }))), 100);
  assert.equal(splitProblem(parts.map((amount) => ({ amount })), 100), '');
  assert.notEqual(splitProblem([{ amount: 33 }, { amount: 33 }, { amount: 33 }], 100), '');
});

proof('7. Invoice multi-line discount & tax-inclusive arithmetic proof (netSubtotal + tax === total)', () => {
  const inv = { id: 'i1', taxBp: 1500, discountType: 'percent', discountValue: 1250, pricesIncludeTax: true };
  const lines = [
    { id: 'l1', invoiceId: 'i1', quantity: 300, unitPrice: 1999, taxable: true },
    { id: 'l2', invoiceId: 'i1', quantity: 150, unitPrice: 4500, taxable: false },
    { id: 'l3', invoiceId: 'i1', quantity: 100, unitPrice: 3333, taxable: true, taxBp: 750 },
  ];
  const t = model.invoiceTotals(inv, lines, []);
  assert.equal(t.netSubtotal + t.tax, t.total);
  assert.equal(Number.isInteger(t.netSubtotal), true);
  assert.equal(Number.isInteger(t.tax), true);
  assert.equal(Number.isInteger(t.total), true);
});

proof('8. Pre-commit Trial Transaction validator blocks overdraft/reconciled lock and previews exact Dr=Cr', () => {
  const book = {
    accounts: [
      { id: 'a1', name: 'Checking', type: 'checking', openingBalance: 5000, overdraftLimit: 0, reconciledThrough: '2026-05-31' },
    ],
    categories: [{ id: 'c1', name: 'Meals', kind: 'expense', code: '5100' }],
    transactions: [],
    budgets: [],
  };
  const okTrial = trialTransaction({ kind: 'expense', cents: 2500, accountId: 'a1', categoryId: 'c1', date: '2026-06-15', payee: 'Cafe' }, book);
  assert.equal(okTrial.ok, true);
  assert.equal(okTrial.beforeBalance, 5000);
  assert.equal(okTrial.afterBalance, 2500);
  assert.equal(okTrial.journal.amount, 2500);

  const lockedTrial = trialTransaction({ kind: 'expense', cents: 1000, accountId: 'a1', categoryId: 'c1', date: '2026-05-20', payee: 'Old' }, book);
  assert.equal(lockedTrial.ok, false);

  const overdraftTrial = trialTransaction({ kind: 'expense', cents: 9000, accountId: 'a1', categoryId: 'c1', date: '2026-06-15', payee: 'Too Big' }, book);
  assert.equal(overdraftTrial.ok, false);
});

proof('9. Printable check amount-in-words legal wording accuracy', () => {
  assert.equal(amountToWords(220000), 'Two Thousand Two Hundred and 00/100 Dollars');
  assert.equal(amountToWords(123456), 'One Thousand Two Hundred Thirty-Four and 56/100 Dollars');
  assert.equal(amountToWords(75), 'Zero and 75/100 Dollars');
});

proof('10. Subscription detector identifies repeating monthly charge and price hike', () => {
  const txs = [
    { id: '1', date: '2026-04-05', payee: 'FiberNet ISP', amount: -7999 },
    { id: '2', date: '2026-05-05', payee: 'FiberNet ISP', amount: -8999 },
  ];
  const res = detectSubscriptions(txs, []);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].confirmed, true);
  assert.equal(res.items[0].frequency, 'monthly');
  assert.equal(res.items[0].priceDelta, 1000);
});

proof('11. Transfer Trial validator conserves total cash across accounts and blocks same-account transfer', () => {
  const book = {
    accounts: [
      { id: 'a1', name: 'Checking', type: 'checking', openingBalance: 50000, overdraftLimit: 0 },
      { id: 'a2', name: 'Savings', type: 'savings', openingBalance: 10000, overdraftLimit: 0 },
    ],
    transactions: [],
  };
  const ok = trialTransfer({ accountId: 'a1', toAccountId: 'a2', cents: 15000, date: '2026-06-15' }, book);
  assert.equal(ok.ok, true);
  assert.equal(ok.fromBefore + ok.toBefore, ok.fromAfter + ok.toAfter);
  assert.equal(ok.fromAfter, 35000);
  assert.equal(ok.toAfter, 25000);

  const same = trialTransfer({ accountId: 'a1', toAccountId: 'a1', cents: 5000, date: '2026-06-15' }, book);
  assert.equal(same.ok, false);
});

proof('12. Financial Insights engine surfaces actionable alerts on sample company data', () => {
  const items = buildFinancialInsights(testData.data);
  assert.equal(items.length >= 1, true);
  assert.equal(Boolean(items[0].title && items[0].route), true);
});

console.log(`\nALL ${passed} ACCOUNTING PROOFS PASSED`);

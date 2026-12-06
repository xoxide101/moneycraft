// Checks shared by the browser self-test page (public/selftest.html) and by
// scripts/check.mjs. No DOM access at module level, so Node can import it.

import * as lib from './lib.js';
import * as model from './model.js';
import { cleanPayee, detectFormat, parseOfx, parseQif } from './importers.js';
import { addPeriod, isDue, planPosting } from './recurring.js';
import { buildDemo } from './demo.js';

function eq(actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return true;
  return `got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`;
}

/* ------------------------------------------------------------ fixtures */

const invoiceLines = [
  { invoiceId: 'inv1', quantity: 150, unitPrice: 2000, description: 'Design', position: 0 },
  { invoiceId: 'inv1', quantity: 100, unitPrice: 5000, description: 'Build', position: 1 },
  { invoiceId: 'inv2', quantity: 100, unitPrice: 9999, description: 'Other invoice', position: 0 },
];

const invoice = {
  id: 'inv1',
  clientId: 'c1',
  projectId: 'p1',
  taxBp: 1300,
  status: 'sent',
  issueDate: '2026-11-01',
  dueDate: '2026-11-30',
  currency: 'USD',
};

const transactions = [
  { accountId: 'a1', amount: -1250, deleted: false, categoryId: 'cat1', date: '2026-12-01' },
  { accountId: 'a1', amount: 50000, deleted: false, categoryId: 'cat2', date: '2026-12-02' },
  { accountId: 'a2', amount: -9999, deleted: false, categoryId: 'cat1', date: '2026-12-02' },
  { accountId: 'a1', amount: -1000, deleted: true, categoryId: 'cat1', date: '2026-12-03' },
];

const categories = [
  { id: 'cat1', name: 'Groceries', kind: 'expense', color: '#5fbf8f' },
  { id: 'cat2', name: 'Salary', kind: 'income', color: '#4ecb8b' },
];

/* -------------------------------------------------------------- checks */

export const logicChecks = [
  // money
  { group: 'Money', name: 'plain amount', run: () => eq(lib.parseMoney('1234.56'), 123456) },
  { group: 'Money', name: 'currency symbol and thousands', run: () => eq(lib.parseMoney('$1,234.56'), 123456) },
  { group: 'Money', name: 'decimal comma', run: () => eq(lib.parseMoney('12,50'), 1250) },
  { group: 'Money', name: 'thousands only', run: () => eq(lib.parseMoney('1,234'), 123400) },
  { group: 'Money', name: 'negative', run: () => eq(lib.parseMoney('-8.5'), -850) },
  { group: 'Money', name: 'parentheses negative', run: () => eq(lib.parseMoney('(45.00)'), -4500) },
  { group: 'Money', name: 'empty is null', run: () => eq(lib.parseMoney('   '), null) },
  { group: 'Money', name: 'junk is null', run: () => eq(lib.parseMoney('abc'), null) },
  { group: 'Money', name: 'format', run: () => eq(lib.fmtMoney(123456, 'USD').replace(/\u00a0/g, ' '), '$1,234.56') },
  { group: 'Money', name: 'whole quantity', run: () => eq(lib.fmtQty(100), '1') },
  { group: 'Money', name: 'fractional quantity', run: () => eq(lib.fmtQty(150), '1.5') },
  { group: 'Money', name: 'parse quantity', run: () => eq(lib.parseQty('1.5'), 150) },

  // csv
  {
    group: 'CSV',
    name: 'quoted comma',
    run: () => eq(lib.parseCsv('date,payee,amount\n2026-12-01,"Cafe, downtown",-12.50\n')[1], ['2026-12-01', 'Cafe, downtown', '-12.50']),
  },
  {
    group: 'CSV',
    name: 'semicolon file',
    run: () => eq(lib.parseCsv('date;amount\n2026-12-01;-4,50\n')[1], ['2026-12-01', '-4,50']),
  },
  { group: 'CSV', name: 'doubled quotes', run: () => eq(lib.parseCsv('a\n"say ""hi"""\n')[1], ['say "hi"']) },
  { group: 'CSV', name: 'blank lines dropped', run: () => eq(lib.parseCsv('a,b\n1,2\n\n').length, 2) },

  // bank files
  {
    group: 'QIF',
    name: 'record parsed',
    run: () =>
      eq(parseQif('!Type:Bank\nD12/01/2026\nPCafe\nT-12.50\n^\n')[0], {
        date: '2026-12-01',
        payee: 'Cafe',
        amount: -1250,
        memo: '',
      }),
  },
  {
    group: 'QIF',
    name: 'memo and blank lines',
    run: () =>
      eq(
        parseQif('D2026-12-02\nPShop\nT1,234.00\nMGroceries\n^\n\n')[0].memo,
        'Groceries',
      ),
  },
  {
    group: 'OFX',
    name: 'unclosed SGML tags',
    run: () =>
      eq(
        parseOfx(
          '<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201120000<TRNAMT>-42.10<NAME>SHOP</STMTTRN></BANKTRANLIST></OFX>',
        )[0],
        { date: '2026-12-01', payee: 'SHOP', amount: -4210, memo: '' },
      ),
  },
  { group: 'OFX', name: 'format detected', run: () => eq(detectFormat('OFXHEADER:100\nDATA:OFXSGML'), 'ofx') },
  { group: 'QIF', name: 'format detected', run: () => eq(detectFormat('!Type:Bank\nD2026-12-01\n'), 'qif') },
  { group: 'Import', name: 'csv format detected', run: () => eq(detectFormat('date,payee,amount\n2026-12-01,X,1'), 'csv') },
  { group: 'Import', name: 'payee cleanup', run: () => eq(cleanPayee('POS PURCHASE 12345 SQ *COFFEE  '), 'POS PURCHASE SQ *COFFEE') },

  // scheduled items
  { group: 'Scheduled', name: 'monthly clamps to month end', run: () => eq(addPeriod('2026-01-31', 'monthly', 31), '2026-02-28') },
  { group: 'Scheduled', name: 'monthly keeps the anchor day', run: () => eq(addPeriod('2026-02-28', 'monthly', 31), '2026-03-31') },
  { group: 'Scheduled', name: 'quarterly', run: () => eq(addPeriod('2026-01-15', 'quarterly'), '2026-04-15') },
  { group: 'Scheduled', name: 'weekly', run: () => eq(addPeriod('2026-12-29', 'weekly'), '2027-01-05') },
  { group: 'Scheduled', name: 'yearly from 29 Feb', run: () => eq(addPeriod('2024-02-29', 'yearly', 29), '2025-02-28') },
  {
    group: 'Scheduled',
    name: 'plans every missed month',
    run: () =>
      eq(planPosting({ nextDate: '2026-01-31', frequency: 'monthly' }, '2026-04-01').dates, [
        '2026-01-31',
        '2026-02-28',
        '2026-03-31',
      ]),
  },
  {
    group: 'Scheduled',
    name: 'next date after posting',
    run: () => eq(planPosting({ nextDate: '2026-01-31', frequency: 'monthly' }, '2026-04-01').nextDate, '2026-04-30'),
  },
  {
    group: 'Scheduled',
    name: 'nothing due yet',
    run: () => eq(planPosting({ nextDate: '2026-12-01', frequency: 'monthly' }, '2026-11-30').dates, []),
  },
  { group: 'Scheduled', name: 'inactive is never due', run: () => eq(isDue({ nextDate: '2026-01-01', active: false }, '2026-02-01'), false) },

  // reconciliation
  {
    group: 'Reconcile',
    name: 'transfers move balances but are not income or spending',
    run: () => {
      const rows = [
        { accountId: 'a1', amount: -5000, transferId: 'tr1', date: '2026-12-01' },
        { accountId: 'a2', amount: 5000, transferId: 'tr1', date: '2026-12-01' },
      ];
      return eq(
        [
          model.accountBalance({ id: 'a1', openingBalance: 10000 }, rows),
          model.accountBalance({ id: 'a2', openingBalance: 0 }, rows),
          model.incomeOf(rows),
          model.expenseOf(rows),
          model.totalBalance(
            [
              { id: 'a1', openingBalance: 10000 },
              { id: 'a2', openingBalance: 0 },
            ],
            rows,
          ),
        ],
        [5000, 5000, 0, 0, 10000],
      );
    },
  },
  {
    group: 'Reconcile',
    name: 'cleared balance ignores pending',
    run: () =>
      eq(
        model.clearedBalance({ id: 'a1', openingBalance: 10000 }, [
          { accountId: 'a1', amount: -1250, cleared: true, date: '2026-12-01' },
          { accountId: 'a1', amount: -500, cleared: false, date: '2026-12-02' },
        ], '2026-12-31'),
        8750,
      ),
  },
  {
    group: 'Reconcile',
    name: 'book balance includes pending and stops at the date',
    run: () =>
      eq(
        model.bookBalanceTo({ id: 'a1', openingBalance: 10000 }, [
          { accountId: 'a1', amount: -1250, cleared: true, date: '2026-12-01' },
          { accountId: 'a1', amount: -500, cleared: false, date: '2026-12-02' },
          { accountId: 'a1', amount: -9900, cleared: true, date: '2027-01-03' },
        ], '2026-12-31'),
        8250,
      ),
  },

  // inventory and the till
  {
    group: 'Inventory',
    name: 'stock on hand is the sum of its movements',
    run: () =>
      eq(
        model.stockOnHand('p1', [
          { productId: 'p1', quantity: 10, reason: 'opening' },
          { productId: 'p1', quantity: -3, reason: 'sale' },
          { productId: 'p2', quantity: 99, reason: 'opening' },
        ]),
        7,
      ),
  },
  {
    group: 'Inventory',
    name: 'cart totals add tax in basis points',
    run: () =>
      eq(model.cartTotals([{ quantity: 2, unitPrice: 500 }], 1000), {
        subtotal: 1000,
        taxableSubtotal: 1000,
        tax: 100,
        total: 1100,
      }),
  },
  {
    group: 'Inventory',
    name: 'an exempt cart line adds no tax',
    run: () =>
      eq(
        model.cartTotals(
          [
            { quantity: 1, unitPrice: 500 },
            { quantity: 1, unitPrice: 2000, taxable: false },
          ],
          1000,
        ),
        { subtotal: 2500, taxableSubtotal: 500, tax: 50, total: 2550 },
      ),
  },
  {
    group: 'Till',
    name: 'an invoice taxes only its taxable lines',
    run: () => {
      const totals = model.invoiceTotals(
        { id: 'x1', taxBp: 1000 },
        [
          { invoiceId: 'x1', quantity: 100, unitPrice: 500 },
          { invoiceId: 'x1', quantity: 100, unitPrice: 2000, taxable: false },
        ],
        [],
      );
      return eq([totals.subtotal, totals.tax, totals.total], [2500, 50, 2550]);
    },
  },
  {
    group: 'Till',
    name: 'a register day totals sales, cost of goods and profit',
    run: () => {
      const day = model.registerDay(
        [
          { id: 'p1', channel: 'pos', issueDate: '2026-12-04', taxBp: 1000, status: 'sent' },
          { id: 'p2', channel: 'pos', issueDate: '2026-12-04', taxBp: 0, status: 'sent' },
          { id: 'p3', channel: '', issueDate: '2026-12-04', taxBp: 1000, status: 'sent' },
          { id: 'p4', channel: 'pos', issueDate: '2026-12-04', taxBp: 1000, status: 'void' },
        ],
        [
          { invoiceId: 'p1', quantity: 200, unitPrice: 500, position: 0 },
          { invoiceId: 'p2', quantity: 100, unitPrice: 1000, position: 0 },
          { invoiceId: 'p3', quantity: 100, unitPrice: 9999, position: 0 },
          { invoiceId: 'p4', quantity: 100, unitPrice: 5000, position: 0 },
        ],
        [
          { invoiceId: 'p1', amount: 1100, method: 'cash' },
          { invoiceId: 'p2', amount: 1000, method: 'card' },
          { invoiceId: 'p3', amount: 10999, method: 'card' },
          { invoiceId: 'p4', amount: 5500, method: 'cash' },
        ],
        [
          { reason: 'sale', refId: 'p1', quantity: -2, unitCost: 300 },
          { reason: 'sale', refId: 'p2', quantity: -1, unitCost: 400 },
          { reason: 'sale', refId: 'p3', quantity: -1, unitCost: 9000 },
          { reason: 'sale', refId: 'p4', quantity: -1, unitCost: 4000 },
        ],
        '2026-12-04',
      );
      return eq(
        [day.count, day.subtotal, day.tax, day.total, day.cogs, day.profit, day.cash, day.byMethod.card],
        [2, 2000, 100, 2100, 1000, 1000, 1100, 1000],
      );
    },
  },
  {
    group: 'Till',
    name: 'a refunded sale stays in its day',
    run: () => {
      const day = model.registerDay(
        [
          {
            id: 'r1',
            channel: 'pos',
            issueDate: '2026-12-04',
            taxBp: 0,
            status: 'sent',
            refundedAt: '2026-12-05',
          },
        ],
        [{ invoiceId: 'r1', quantity: 100, unitPrice: 1000 }],
        [{ invoiceId: 'r1', amount: 1000, method: 'cash' }],
        [],
        '2026-12-04',
      );
      return eq([day.count, day.total, day.cash], [1, 1000, 1000]);
    },
  },
  {
    group: 'Invoices',
    name: 'a refunded invoice reads refunded',
    run: () =>
      eq(
        model.invoiceState({ status: 'sent', refundedAt: '2026-12-04' }, { total: 1000, paid: 1000, due: 0 }).key,
        'refunded',
      ),
  },
  {
    group: 'Refunds',
    name: 'a partial refund takes line value and its tax share',
    run: () => {
      const refundInvoice = { id: 'r1', number: 'R-1', taxBp: 1500 };
      const lines = [
        { id: 'l1', invoiceId: 'r1', quantity: 200, unitPrice: 1000, taxable: true, description: 'Widget' },
        { id: 'l2', invoiceId: 'r1', quantity: 100, unitPrice: 1000, taxable: false, description: 'Disposal' },
      ];
      const quote = model.refundQuote(refundInvoice, lines, { l1: 100, l2: 100 }, []);
      return eq(
        [quote.subtotal, quote.tax, quote.amount, quote.allReturned],
        [2000, 150, 2150, false],
      );
    },
  },
  {
    group: 'Refunds',
    name: 'the last partial refund closes at the invoice total',
    run: () => {
      const refundInvoice = { id: 'r1', number: 'R-1', taxBp: 1500 };
      const lines = [
        { id: 'l1', invoiceId: 'r1', quantity: 200, unitPrice: 1000, taxable: true, refundedQuantity: 100 },
        { id: 'l2', invoiceId: 'r1', quantity: 100, unitPrice: 1000, taxable: false, refundedQuantity: 100 },
      ];
      const quote = model.refundQuote(
        refundInvoice,
        lines,
        { l1: 100 },
        [{ notes: '[refund] Invoice R-1', amount: -2150, deleted: false }],
      );
      return eq([quote.amount, quote.allReturned], [1150, true]);
    },
  },
  {
    group: 'Refunds',
    name: 'returned quantities leave only the rest refundable',
    run: () => {
      const state = model.refundState(
        { id: 'r1' },
        [
          { id: 'l1', invoiceId: 'r1', quantity: 200, unitPrice: 1000, refundedQuantity: 100 },
          { id: 'l2', invoiceId: 'r1', quantity: 100, unitPrice: 1000 },
        ],
      );
      return eq(
        [state.lines[0].remainingQuantity, state.remaining, state.any, state.complete],
        [100, 200, true, false],
      );
    },
  },
  {
    group: 'Refunds',
    name: 'an invoice with a part refund reads part refunded',
    run: () =>
      eq(
        model.invoiceState(
          { status: 'sent', issueDate: '2026-12-04', dueDate: '2099-01-01' },
          { total: 3300, paid: 3300, due: 0 },
          { any: true },
        ).key,
        'partrefund',
      ),
  },
  {
    group: 'Inventory',
    name: 'margin and reorder warnings',
    run: () =>
      eq(
        [
          Math.round(model.productMargin({ price: 500, cost: 300 }) * 100),
          model.lowStockItems(
            [{ id: 'p1', reorderLevel: 3, trackStock: true, active: true }],
            [{ productId: 'p1', quantity: 2 }],
          ).length,
        ],
        [40, 1],
      ),
  },

  // dates
  { group: 'Dates', name: 'ISO', run: () => eq(lib.parseDate('2026-12-04'), '2026-12-04') },
  { group: 'Dates', name: 'MM/DD/YYYY', run: () => eq(lib.parseDate('12/4/2026'), '2026-12-04') },
  { group: 'Dates', name: 'DD/MM/YYYY', run: () => eq(lib.parseDate('4/12/2026', { dayFirst: true }), '2026-12-04') },
  { group: 'Dates', name: 'two digit year', run: () => eq(lib.parseDate('12/4/26'), '2026-12-04') },
  { group: 'Dates', name: 'junk is null', run: () => eq(lib.parseDate('not a date'), null) },

  // invoices
  {
    group: 'Invoices',
    name: 'subtotal',
    run: () => eq(model.invoiceTotals(invoice, invoiceLines, [{ invoiceId: 'inv1', amount: 1000 }]).subtotal, 8000),
  },
  {
    group: 'Invoices',
    name: 'tax from basis points',
    run: () => eq(model.invoiceTotals(invoice, invoiceLines, []).tax, 1040),
  },
  {
    group: 'Invoices',
    name: 'total',
    run: () => eq(model.invoiceTotals(invoice, invoiceLines, []).total, 9040),
  },
  {
    group: 'Invoices',
    name: 'paid and due',
    run: () => {
      const totals = model.invoiceTotals(invoice, invoiceLines, [{ invoiceId: 'inv1', amount: 1000 }]);
      return eq([totals.paid, totals.due], [1000, 8040]);
    },
  },
  {
    group: 'Invoices',
    name: 'other invoices lines ignored',
    run: () => eq(model.invoiceTotals(invoice, invoiceLines, []).lines.length, 2),
  },
  {
    group: 'Invoices',
    name: 'overdue state',
    run: () => eq(model.invoiceState(invoice, model.invoiceTotals(invoice, invoiceLines, [])).key, 'overdue'),
  },
  {
    group: 'Invoices',
    name: 'paid state',
    run: () => {
      const totals = model.invoiceTotals(invoice, invoiceLines, []);
      return eq(model.invoiceState({ ...invoice, dueDate: '2099-01-01' }, { ...totals, paid: totals.total, due: 0 }).key, 'paid');
    },
  },
  {
    group: 'Invoices',
    name: 'draft state wins',
    run: () => eq(model.invoiceState({ ...invoice, status: 'draft' }, model.invoiceTotals(invoice, invoiceLines, [])).key, 'draft'),
  },
  {
    group: 'Invoices',
    name: 'void state wins',
    run: () => eq(model.invoiceState({ ...invoice, status: 'void' }, model.invoiceTotals(invoice, invoiceLines, [])).key, 'void'),
  },

  // projects
  {
    group: 'Projects',
    name: 'invoiced, received, costs, net',
    run: () => {
      const summary = model.projectSummary(
        { id: 'p1', name: 'Website', clientId: 'c1', budget: 20000 },
        {
          transactions: [
            { projectId: 'p1', amount: 9040, notes: '[payment] Invoice INV-1', deleted: false, date: '2026-11-10' },
            { projectId: 'p1', amount: -500, notes: 'Hosting', deleted: false, date: '2026-11-11' },
            { projectId: 'other', amount: -9999, notes: 'Unrelated', deleted: false, date: '2026-11-11' },
          ],
          invoices: [invoice],
          invoiceLines,
          payments: [{ invoiceId: 'inv1', projectId: 'p1', amount: 9040, deleted: false, date: '2026-11-10' }],
        },
      );
      return eq([summary.invoiced, summary.received, summary.income, summary.costs, summary.net, summary.outstanding], [9040, 9040, 9040, 500, 8540, 0]);
    },
  },

  // balances and budgets
  {
    group: 'Balances',
    name: 'opening plus movement, ignoring tombstones and other accounts',
    run: () => eq(model.accountBalance({ id: 'a1', openingBalance: 100000, deleted: false }, transactions), 148750),
  },
  {
    group: 'Balances',
    name: 'spending by category',
    run: () => {
      const spend = model.spendingByCategory(transactions, categories);
      return eq([spend[0].id, spend[0].value], ['cat1', 11249]);
    },
  },
  {
    group: 'Balances',
    name: 'budget overrun',
    run: () => {
      const budget = model.budgetProgress(
        [{ id: 'b1', categoryId: 'cat1', month: '2026-12', amount: 2000, deleted: false }],
        transactions,
        categories,
        '2026-12',
      );
      return eq([budget[0].spent, budget[0].remaining], [11249, -9249]);
    },
  },
  {
    group: 'Balances',
    name: 'six month trend',
    run: () => {
      const trend = model.monthlyTotals(transactions, 2, '2026-12-15');
      return eq([trend.length, trend[1].income, trend[1].expense], [2, 50000, 11249]);
    },
  },
  {
    group: 'Balances',
    name: 'budget carries what was left forward',
    run: () => {
      const result = model.budgetProgress(
        [
          { id: 'b1', categoryId: 'cat1', month: '2026-11', amount: 10000, rollover: true, deleted: false },
          { id: 'b2', categoryId: 'cat1', month: '2026-12', amount: 5000, rollover: true, deleted: false },
        ],
        [
          { accountId: 'a1', categoryId: 'cat1', amount: -4000, date: '2026-11-10' },
          { accountId: 'a1', categoryId: 'cat1', amount: -2000, date: '2026-12-05' },
        ],
        categories,
        '2026-12',
      );
      return eq(
        [result[0].carry, result[0].available, result[0].remaining],
        [6000, 11000, 9000],
      );
    },
  },
  {
    group: 'Balances',
    name: 'no rollover flag means no carry',
    run: () => {
      const result = model.budgetProgress(
        [
          { id: 'b1', categoryId: 'cat1', month: '2026-11', amount: 10000, deleted: false },
          { id: 'b2', categoryId: 'cat1', month: '2026-12', amount: 5000, deleted: false },
        ],
        [{ accountId: 'a1', categoryId: 'cat1', amount: -4000, date: '2026-11-10' }],
        categories,
        '2026-12',
      );
      return eq([result[0].carry, result[0].available], [0, 5000]);
    },
  },
  {
    group: 'Balances',
    name: 'overspending is not carried as a debt',
    run: () => {
      const result = model.budgetProgress(
        [
          { id: 'b1', categoryId: 'cat1', month: '2026-11', amount: 1000, rollover: true, deleted: false },
          { id: 'b2', categoryId: 'cat1', month: '2026-12', amount: 5000, rollover: true, deleted: false },
        ],
        [{ accountId: 'a1', categoryId: 'cat1', amount: -4000, date: '2026-11-10' }],
        categories,
        '2026-12',
      );
      return eq([result[0].carry, result[0].available], [0, 5000]);
    },
  },

  // profit and loss
  {
    group: 'Reports',
    name: 'profit and loss groups by category and nets',
    run: () => {
      const pl = model.profitAndLoss(transactions, categories, {
        from: '2026-12-01',
        to: '2026-12-31',
      });
      return eq(
        [pl.totalIncome, pl.totalExpenses, pl.net, pl.income[0].label, pl.expenses.length],
        [50000, 11249, 38751, 'Salary', 1],
      );
    },
  },
  {
    group: 'Reports',
    name: 'profit and loss honours the date range',
    run: () => {
      const pl = model.profitAndLoss(transactions, categories, {
        from: '2026-12-02',
        to: '2026-12-31',
      });
      return eq([pl.totalIncome, pl.totalExpenses, pl.count], [50000, 9999, 2]);
    },
  },
  {
    group: 'Reports',
    name: 'this quarter starts on a quarter boundary',
    run: () => eq(model.reportRange('quarter', '2026-11-15'), { from: '2026-10-01', to: '2026-12-31' }),
  },
  {
    group: 'Reports',
    name: 'last month crosses the new year',
    run: () => eq(model.reportRange('last', '2027-01-10'), { from: '2026-12-01', to: '2026-12-31' }),
  },
  {
    group: 'Reports',
    name: 'this month ends on the real last day',
    run: () => eq(model.reportRange('month', '2026-02-10'), { from: '2026-02-01', to: '2026-02-28' }),
  },
  {
    group: 'Reports',
    name: 'tax summary groups by rate and skips drafts',
    run: () => {
      const tax = model.invoiceTaxSummary(
        [invoice, { ...invoice, id: 'inv9', taxBp: 0, status: 'draft' }],
        invoiceLines,
        { from: '2026-11-01', to: '2026-11-30' },
      );
      return eq(
        [tax.count, tax.rates.length, tax.rates[0].taxBp, tax.subtotal, tax.tax, tax.total],
        [1, 1, 1300, 8000, 1040, 9040],
      );
    },
  },
  {
    group: 'Reports',
    name: 'tax summary is empty outside the period',
    run: () => eq(model.invoiceTaxSummary([invoice], invoiceLines, { from: '2026-12-01', to: '2026-12-31' }).count, 0),
  },
  {
    group: 'Reports',
    name: 'project profitability row',
    run: () => {
      const rows = model.projectProfitability([{ id: 'p1', name: 'Website', clientId: 'c1', budget: 20000 }], {
        transactions: [
          { projectId: 'p1', amount: 9040, notes: '[payment] Invoice INV-1', deleted: false, date: '2026-11-10' },
          { projectId: 'p1', amount: -500, notes: 'Hosting', deleted: false, date: '2026-11-11' },
        ],
        invoices: [invoice],
        invoiceLines,
        payments: [{ invoiceId: 'inv1', projectId: 'p1', amount: 9040, deleted: false, date: '2026-11-10' }],
      });
      return eq(
        [rows.length, rows[0].invoiced, rows[0].net, Math.round(rows[0].margin * 100)],
        [1, 9040, 8540, 94],
      );
    },
  },

  // client statements
  {
    group: 'Statements',
    name: 'vendor statement charges bills and credits payments',
    run: () => {
      const statement = model.vendorStatement(
        'v1',
        {
          bills: [
            { id: 'b1', clientId: 'v1', status: 'open', issueDate: '2026-12-01', taxBp: 0 },
            { id: 'b2', clientId: 'v1', status: 'void', issueDate: '2026-12-02', taxBp: 0 },
          ],
          billLines: [
            { billId: 'b1', quantity: 100, unitPrice: 5000, position: 0 },
            { billId: 'b2', quantity: 100, unitPrice: 9000, position: 0 },
          ],
          billPayments: [{ id: 'bp1', billId: 'b1', amount: 2000, date: '2026-12-03' }],
        },
        { from: '2026-12-01', to: '2026-12-31' },
      );
      return eq(
        [statement.charges, statement.paid, statement.closing, statement.rows.length],
        [5000, 2000, 3000, 2],
      );
    },
  },
  {
    group: 'Statements',
    name: 'opening, charges, payments and closing balance',
    run: () => {
      const statement = model.clientStatement(
        'c1',
        {
          invoices: [
            { id: 'i1', clientId: 'c1', issueDate: '2026-01-10', status: 'sent', number: 'INV-1' },
            { id: 'i2', clientId: 'c1', issueDate: '2026-03-10', status: 'sent', number: 'INV-2' },
            { id: 'i3', clientId: 'c1', issueDate: '2026-03-11', status: 'draft', number: 'INV-3' },
          ],
          invoiceLines: [
            { invoiceId: 'i1', quantity: 100, unitPrice: 1000 },
            { invoiceId: 'i2', quantity: 100, unitPrice: 2000 },
            { invoiceId: 'i3', quantity: 100, unitPrice: 9999 },
          ],
          payments: [
            { id: 'p1', invoiceId: 'i1', date: '2026-02-01', amount: 1000 },
            { id: 'p2', projectId: 'pr1', date: '2026-03-15', amount: 500 },
          ],
          projects: [{ id: 'pr1', clientId: 'c1' }],
        },
        { from: '2026-02-01', to: '2026-03-31' },
      );
      return eq(
        [statement.opening, statement.charges, statement.paid, statement.closing, statement.rows.length],
        [1000, 2000, 1500, 1500, 3],
      );
    },
  },
  {
    group: 'Statements',
    name: 'rows run in date order and carry the balance',
    run: () => {
      const statement = model.clientStatement(
        'c1',
        {
          invoices: [
            { id: 'i1', clientId: 'c1', issueDate: '2026-01-10', status: 'sent', number: 'INV-1' },
            { id: 'i2', clientId: 'c1', issueDate: '2026-03-10', status: 'sent', number: 'INV-2' },
          ],
          invoiceLines: [
            { invoiceId: 'i1', quantity: 100, unitPrice: 1000 },
            { invoiceId: 'i2', quantity: 100, unitPrice: 2000 },
          ],
          payments: [
            { id: 'p1', invoiceId: 'i1', date: '2026-02-01', amount: 1000 },
            { id: 'p2', projectId: 'pr1', date: '2026-03-15', amount: 500 },
          ],
          projects: [{ id: 'pr1', clientId: 'c1' }],
        },
        { from: '2026-02-01', to: '2026-03-31' },
      );
      return eq(
        statement.rows.map((row) => [row.kind, row.balance]),
        [
          ['payment', 0],
          ['invoice', 2000],
          ['payment', 1500],
        ],
      );
    },
  },
  // estimates and contacts
  {
    group: 'Estimates',
    name: 'quote totals with tax',
    run: () => {
      const totals = model.estimateTotals(
        { id: 'e1', taxBp: 1000 },
        [
          { estimateId: 'e1', quantity: 200, unitPrice: 5000, position: 0 },
          { estimateId: 'e1', quantity: 100, unitPrice: 2500, position: 1 },
          { estimateId: 'other', quantity: 100, unitPrice: 9999, position: 0 },
        ],
      );
      return eq([totals.subtotal, totals.tax, totals.total, totals.lines.length], [12500, 1250, 13750, 2]);
    },
  },
  {
    group: 'Estimates',
    name: 'converted quote is invoiced, not expired',
    run: () => eq(model.estimateState({ id: 'e1', status: 'converted', expiryDate: '2020-01-01' }).key, 'converted'),
  },
  {
    group: 'Estimates',
    name: 'past its expiry date reads expired',
    run: () => eq(model.estimateState({ id: 'e1', status: 'sent', expiryDate: '2020-01-01' }).key, 'expired'),
  },
  {
    group: 'Estimates',
    name: 'draft stays draft',
    run: () => eq(model.estimateState({ id: 'e1', status: 'draft', expiryDate: '2099-01-01' }).key, 'draft'),
  },
  {
    group: 'Contacts',
    name: 'one contact carries receivables, quotes and payables',
    run: () => {
      const ledger = model.contactLedger('c1', {
        invoices: [{ id: 'i1', clientId: 'c1', issueDate: '2026-01-10', status: 'sent', taxBp: 0 }],
        invoiceLines: [{ invoiceId: 'i1', quantity: 100, unitPrice: 10000 }],
        payments: [{ invoiceId: 'i1', amount: 4000, deleted: false }],
        estimates: [{ id: 'e1', clientId: 'c1', status: 'sent', taxBp: 0 }],
        estimateLines: [{ estimateId: 'e1', quantity: 100, unitPrice: 5000 }],
        transactions: [
          { contactId: 'c1', amount: -2500, deleted: false },
          { contactId: 'other', amount: -9999, deleted: false },
        ],
      });
      return eq(
        [ledger.invoiced, ledger.receivable, ledger.collected, ledger.quoted, ledger.payable, ledger.openEstimates],
        [10000, 6000, 4000, 5000, 2500, 1],
      );
    },
  },
  // vendor bills and aging
  {
    group: 'Bills',
    name: 'bill totals with tax and a part payment',
    run: () => {
      const totals = model.billTotals(
        { id: 'b1', taxBp: 500 },
        [
          { billId: 'b1', quantity: 100, unitPrice: 4000, position: 0 },
          { billId: 'b2', quantity: 100, unitPrice: 9999, position: 0 },
        ],
        [
          { billId: 'b1', amount: 1000 },
          { billId: 'b2', amount: 9999 },
        ],
      );
      return eq(
        [totals.subtotal, totals.tax, totals.total, totals.paid, totals.due, totals.lines.length],
        [4000, 200, 4200, 1000, 3200, 1],
      );
    },
  },
  {
    group: 'Bills',
    name: 'paid and void states win',
    run: () =>
      eq(
        [
          model.billState({ status: 'paid' }, { total: 4200, paid: 4200, due: 0 }).key,
          model.billState({ status: 'void' }).key,
        ],
        ['paid', 'void'],
      ),
  },
  {
    group: 'Bills',
    name: 'part payment reads part paid',
    run: () =>
      eq(
        model.billState({ status: 'open', dueDate: '2099-01-01' }, { total: 4200, paid: 1000, due: 3200 }).key,
        'partial',
      ),
  },
  {
    group: 'Bills',
    name: 'fully paid balance closes the bill',
    run: () =>
      eq(model.billState({ status: 'open' }, { total: 4200, paid: 4200, due: 0 }).key, 'paid'),
  },
  {
    group: 'Bills',
    name: 'open bill past its due date is overdue',
    run: () => eq(model.billState({ status: 'open', dueDate: '2020-01-01' }).key, 'overdue'),
  },
  {
    group: 'Aging',
    name: 'days past due pick the bucket',
    run: () =>
      eq(
        ['2026-12-20', '2026-12-04', '2026-12-03', '2026-11-20', '2026-10-20', '2026-09-20', '2026-01-01'].map(
          (due) => model.agingBucket(due, '2026-12-04'),
        ),
        ['future', 'current', 'd1', 'd1', 'd31', 'd61', 'd90'],
      ),
  },
  {
    group: 'Aging',
    name: 'receivables and payables split by contact and age',
    run: () => {
      const report = model.agingReport(
        {
          invoices: [
            { id: 'i1', clientId: 'c1', issueDate: '2026-10-01', dueDate: '2026-10-01', status: 'sent', taxBp: 0 },
            { id: 'i2', clientId: 'c2', issueDate: '2026-12-01', dueDate: '2026-12-01', status: 'draft', taxBp: 0 },
          ],
          invoiceLines: [
            { invoiceId: 'i1', quantity: 100, unitPrice: 1000 },
            { invoiceId: 'i2', quantity: 100, unitPrice: 9999 },
          ],
          payments: [],
          bills: [
            { id: 'b1', clientId: 'c3', issueDate: '2026-09-01', dueDate: '2026-09-01', status: 'open', taxBp: 0 },
            { id: 'b2', clientId: 'c3', issueDate: '2026-09-01', dueDate: '2026-09-01', status: 'draft', taxBp: 0 },
          ],
          billLines: [
            { billId: 'b1', quantity: 100, unitPrice: 2000 },
            { billId: 'b2', quantity: 100, unitPrice: 5000 },
          ],
        },
        '2026-12-04',
      );
      return eq(
        [
          report.receivable.rows.length,
          report.receivable.total,
          report.receivable.totals.d61,
          report.receivable.totals.current,
          report.payable.total,
          report.payable.totals.d90,
        ],
        [1, 1000, 1000, 0, 2000, 2000],
      );
    },
  },
  {
    group: 'Contacts',
    name: 'ledger counts open bills and ignores the paid ones',
    run: () => {
      const ledger = model.contactLedger('v1', {
        bills: [
          { id: 'b1', clientId: 'v1', status: 'open', taxBp: 0 },
          { id: 'b2', clientId: 'v1', status: 'paid', taxBp: 0 },
        ],
        billLines: [
          { billId: 'b1', quantity: 100, unitPrice: 1500 },
          { billId: 'b2', quantity: 100, unitPrice: 900 },
        ],
        transactions: [
          { contactId: 'v1', amount: -900, notes: '[bill] BILL-1', deleted: false },
          { contactId: 'v1', amount: -300, notes: 'Fuel', deleted: false },
        ],
      });
      return eq([ledger.billed, ledger.payable, ledger.openBills], [2400, 1800, 1]);
    },
  },
  {
    group: 'Contacts',
    name: 'a customer with no history is all zeros',
    run: () => {
      const ledger = model.contactLedger('who', {});
      return eq(
        [ledger.receivable, ledger.quoted, ledger.payable, ledger.collected],
        [0, 0, 0, 0],
      );
    },
  },

  // demo company
  {
    group: 'Demo',
    name: 'every section has data',
    run: () => {
      const { data } = buildDemo();
      return eq(
        [
          data.accounts.length,
          data.clients.length,
          data.products.length,
          data.invoices.length,
          data.bills.length,
          data.estimates.length,
          data.transactions.length > 15,
        ],
        [4, 10, 17, 12, 5, 3, true],
      );
    },
  },
  {
    group: 'Demo',
    name: 'parts and builds add up',
    run: () => {
      const { data } = buildDemo();
      const onHand = (id) => model.stockOnHand(id, data.stockMovements);
      return eq(
        [onHand('prd-ram-16'), onHand('prd-pc-office'), onHand('prd-pc-gamer'), onHand('prd-fan-120')],
        [24, 4, 1, 1],
      );
    },
  },
  {
    group: 'Demo',
    name: 'low stock finds the reorder items',
    run: () => {
      const { data } = buildDemo();
      return eq(
        model.lowStockItems(data.products, data.stockMovements).map((row) => row.id).sort(),
        ['prd-fan-120', 'prd-pc-demo', 'prd-pc-gamer'],
      );
    },
  },
  {
    group: 'Demo',
    name: 'receivables age, and draft and void stay out',
    run: () => {
      const { data } = buildDemo();
      const report = model.agingReport(data);
      return eq(
        [
          report.receivable.total,
          report.receivable.totals.future,
          report.receivable.totals.d1,
          report.receivable.totals.d31,
        ],
        [707670, 377430, 162340, 167900],
      );
    },
  },
  {
    group: 'Demo',
    name: 'payables age',
    run: () => {
      const { data } = buildDemo();
      const report = model.agingReport(data);
      return eq(
        [report.payable.total, report.payable.totals.future, report.payable.totals.d1],
        [360400, 167400, 193000],
      );
    },
  },
  {
    group: 'Demo',
    name: 'today at the till',
    run: () => {
      const { data } = buildDemo();
      const report = model.registerDay(
        data.invoices,
        data.invoiceLines,
        data.payments,
        data.stockMovements,
        lib.todayISO(),
      );
      return eq([report.count, report.total, report.tax, report.cogs, report.profit], [2, 29210, 3810, 14800, 10600]);
    },
  },
  {
    group: 'Demo',
    name: 'every invoice balances and no payment exceeds it',
    run: () => {
      const { data } = buildDemo();
      return eq(
        data.invoices.every((invoice) => {
          const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
          const tax = Math.round((totals.subtotal * invoice.taxBp) / 10000);
          // A credit note owes nothing and takes no payment; everything else
          // must not have been paid beyond its total.
          const settled = invoice.creditOf ? totals.paid === 0 : totals.total >= totals.paid;
          return totals.total === totals.subtotal + tax && settled;
        }),
        true,
      );
    },
  },
  {
    group: 'Demo',
    name: 'the seeded credit note nets against its sale',
    run: () => {
      const { data } = buildDemo();
      const credit = data.invoices.find((invoice) => invoice.number === 'CN-2026-0001');
      const sale = data.invoices.find((invoice) => invoice.id === 'inv-0009');
      const totals = model.invoiceTotals(credit, data.invoiceLines, data.payments);
      return eq(
        [totals.total, model.invoiceState(credit, totals).key, model.refundState(sale, data.invoiceLines).any],
        [-7935, 'credit', true],
      );
    },
  },
  {
    group: 'Demo',
    name: 'one part-paid and one overdue receivable',
    run: () => {
      const { data } = buildDemo();
      const cedar = data.invoices.find((row) => row.id === 'inv-0002');
      const totals = model.invoiceTotals(cedar, data.invoiceLines, data.payments);
      return eq([totals.paid, totals.due, model.invoiceState(cedar, totals).key], [150000, 162340, 'overdue']);
    },
  },
  {
    group: 'Demo',
    name: 'transfers leave income and spending alone',
    run: () => {
      const { data } = buildDemo();
      const transfers = data.transactions.filter((tx) => tx.transferId);
      return eq([transfers.length, model.incomeOf(transfers), model.expenseOf(transfers)], [4, 0, 0]);
    },
  },
];

export function runLogicChecks() {
  return logicChecks.map((check) => {
    let result;
    try {
      result = check.run();
    } catch (err) {
      result = err.message;
    }
    const ok = result === true;
    return {
      group: check.group,
      name: check.name,
      ok,
      detail: ok ? '' : String(result),
    };
  });
}

/* ------------------------------------------------------------- storage */

/** Round-trips a key through a throwaway IndexedDB database. */
export async function storageCheck() {
  const name = 'moneycraft_selftest';
  try {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('rows', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    await new Promise((resolve, reject) => {
      const tx = db.transaction('rows', 'readwrite');
      tx.objectStore('rows').put({ id: 'k', value: 42 });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const row = await new Promise((resolve, reject) => {
      const request = db.transaction('rows').objectStore('rows').get('k');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    db.close();
    indexedDB.deleteDatabase(name);

    return {
      name: 'IndexedDB read/write',
      ok: row?.value === 42,
      detail: row ? JSON.stringify(row) : 'nothing read back',
    };
  } catch (err) {
    return { name: 'IndexedDB read/write', ok: false, detail: err.message };
  }
}

/* -------------------------------------------------------------- server */

/**
 * Full API + database round trip: creates a client, project, invoice, line and
 * payment, pulls them back, then deletes them again. Leaves tombstones only.
 */
export async function serverChecks(base = '') {
  const results = [];
  const add = (name, ok, detail = '') => results.push({ name, ok, detail });
  const uuid = () => crypto.randomUUID();

  let health;
  try {
    const response = await fetch(`${base}/api/health`);
    health = await response.json();
    add('API reachable', response.ok && health.ok, health?.error || `HTTP ${response.status}`);
    if (!response.ok || !health.ok) return results;
  } catch (err) {
    add('API reachable', false, err.message === 'Failed to fetch' ? 'start the server, then reload this page' : err.message);
    return results;
  }

  add('Database reachable', Boolean(health.database), JSON.stringify(health));

  const ids = {
    client: uuid(),
    project: uuid(),
    invoice: uuid(),
    invoiceLine: uuid(),
    payment: uuid(),
    transaction: uuid(),
    stockMovement: uuid(),
  };
  const stockItem = uuid();
  const accountId = uuid();
  const tag = uuid().slice(0, 8);
  const today = lib.todayISO();

  const post = async (body) => {
    const response = await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  };

  try {
    const first = await post({
      since: 0,
      ops: [
        { opId: uuid(), entity: 'client', type: 'create', entityId: ids.client, payload: { name: `Self test ${tag}` } },
        { opId: uuid(), entity: 'project', type: 'create', entityId: ids.project, payload: { name: `Self test project ${tag}`, clientId: ids.client, budget: 250000 } },
        { opId: uuid(), entity: 'invoice', type: 'create', entityId: ids.invoice, payload: { number: `TEST-${tag}`, clientId: ids.client, projectId: ids.project, issueDate: today, dueDate: today, currency: 'USD', taxBp: 1300, status: 'sent', channel: 'pos', refundedAt: today } },
        { opId: uuid(), entity: 'invoiceLine', type: 'create', entityId: ids.invoiceLine, payload: { invoiceId: ids.invoice, description: 'Self test line', quantity: 150, unitPrice: 2000, position: 0, taxable: false, productId: stockItem, refundedQuantity: 100 } },
        { opId: uuid(), entity: 'payment', type: 'create', entityId: ids.payment, payload: { invoiceId: ids.invoice, projectId: ids.project, date: today, amount: 1000, method: 'cash', tendered: 1200, changeCents: 200 } },
        { opId: uuid(), entity: 'transaction', type: 'create', entityId: ids.transaction, payload: { accountId, contactId: ids.client, date: today, payee: 'Walk-in refund', notes: `[refund] Invoice TEST-${tag}`, amount: -1100, cleared: true } },
        { opId: uuid(), entity: 'stockMovement', type: 'create', entityId: ids.stockMovement, payload: { productId: stockItem, quantity: 1, reason: 'return', unitCost: 400, refId: ids.invoice, date: today, notes: `Part refund TEST-${tag}` } },
      ],
    });

    const rejected = (first.applied || []).filter((entry) => !entry.ok);
    add('Seven operations applied', first.applied?.length === 7 && rejected.length === 0, JSON.stringify(rejected[0]));

    const changes = first.changes || {};
    for (const [entity, id] of Object.entries(ids)) {
      add(`${entity} pulled back`, (changes[entity] || []).some((row) => row.id === id), 'row is missing from the pull');
    }

    const line = (changes.invoiceLine || []).find((row) => row.id === ids.invoiceLine);
    add('Cents and hundredths survive', line?.quantity === 150 && line?.unitPrice === 2000, JSON.stringify(line));
    add(
      'Line tax flag and returned quantity survive',
      line?.taxable === false && line?.refundedQuantity === 100,
      JSON.stringify(line),
    );
    add('Line points at its stock item', line?.productId === stockItem, JSON.stringify(line?.productId));

    const payment = (changes.payment || []).find((row) => row.id === ids.payment);
    add(
      'Cash tendered and change survive',
      payment?.tendered === 1200 && payment?.changeCents === 200,
      JSON.stringify(payment),
    );

    const pulledInvoice = (changes.invoice || []).find((row) => row.id === ids.invoice);
    add(
      'Channel and refund date survive',
      pulledInvoice?.channel === 'pos' && pulledInvoice?.refundedAt === today,
      JSON.stringify(pulledInvoice),
    );

    const refundRow = (changes.transaction || []).find((row) => row.id === ids.transaction);
    add(
      'Refund expense survives',
      refundRow?.amount === -1100 &&
        String(refundRow?.notes || '').startsWith(`[refund] Invoice TEST-${tag}`),
      JSON.stringify(refundRow),
    );

    const returnRow = (changes.stockMovement || []).find((row) => row.id === ids.stockMovement);
    add(
      'Return movement survives',
      returnRow?.reason === 'return' && returnRow?.quantity === 1 && returnRow?.refId === ids.invoice,
      JSON.stringify(returnRow),
    );

    const cleanup = await post({
      since: first.rev,
      ops: Object.entries(ids).map(([entity, entityId]) => ({
        opId: uuid(),
        entity,
        type: 'delete',
        entityId,
        payload: {},
      })),
    });
    add('Test rows removed', (cleanup.applied || []).every((entry) => entry.ok), JSON.stringify(cleanup.applied?.find((entry) => !entry.ok)));
  } catch (err) {
    add('Round trip completed', false, err.message);
  }

  return results;
}

// Chart-of-accounts mapping, and the document category a payment posts to.

import { chartOfAccounts, unmappedRows } from '../../../js/chart.js';
import * as payments from '../../../js/payments.js';

export default function chartChecks(check) {
  const accounts = [
    { id: 'a1', name: 'Business chequing', code: '1010', type: 'checking', openingBalance: 100000, currency: 'USD' },
    { id: 'a2', name: 'Visa', code: '2020', type: 'visa', openingBalance: -20000, currency: 'USD' },
    { id: 'a3', name: 'Sales tax payable', code: '2200', type: 'tax-payable', openingBalance: -5000, currency: 'USD' },
  ];
  const categories = [
    { id: 'inc-sales', name: 'Computer sales', code: '4000', kind: 'income', group: 'Sales' },
    { id: 'exp-parts', name: 'Parts & components', code: '5000', kind: 'expense', group: 'Cost of sales' },
    { id: 'exp-rent', name: 'Rent', code: '5100', kind: 'expense', group: 'Operating expenses' },
    { id: 'exp-uncoded', name: 'Sundry', code: '', kind: 'expense', group: '' },
  ];
  const transactions = [
    { id: 't1', accountId: 'a1', categoryId: 'inc-sales', date: '2026-12-01', amount: 50000, deleted: false },
    { id: 't2', accountId: 'a1', categoryId: 'exp-parts', date: '2026-12-02', amount: -10000, deleted: false },
    { id: 't3', accountId: 'a1', categoryId: 'exp-rent', date: '2026-12-03', amount: -2000, deleted: false },
  ];
  const invoices = [
    { id: 'i1', number: 'INV-1', clientId: 'cl1', issueDate: '2026-12-01', dueDate: '2026-12-31', status: 'sent', taxBp: 1000, categoryId: 'inc-sales', currency: 'USD' },
  ];
  const invoiceLines = [
    { id: 'il1', invoiceId: 'i1', description: 'Work', quantity: 100, unitPrice: 10000, deleted: false },
  ];
  const bills = [
    { id: 'b1', number: 'BILL-1', clientId: 'v1', issueDate: '2026-12-02', dueDate: '2026-12-31', status: 'open', taxBp: 0, categoryId: 'exp-parts', currency: 'USD' },
  ];
  const billLines = [
    { id: 'bl1', billId: 'b1', description: 'Stock', quantity: 100, unitPrice: 5000, deleted: false },
  ];
  const data = {
    accounts,
    categories,
    transactions,
    invoices,
    invoiceLines,
    bills,
    billLines,
    clients: [
      { id: 'cl1', name: 'Cedar', kind: 'customer' },
      { id: 'v1', name: 'Pacific', kind: 'vendor' },
    ],
    payments: [],
    billPayments: [],
    products: [],
    stockMovements: [],
  };
  const chart = chartOfAccounts(data, { from: '2026-12-01', to: '2026-12-31' });
  const byKey = Object.fromEntries(chart.sections.map((section) => [section.key, section]));
  const line = (section, label) => byKey[section].lines.find((row) => row.label === label);

  check(
    'chart: balance-sheet lines carry account codes',
    line('assets', 'Business chequing')?.code === '1010' &&
      line('assets', 'Business chequing')?.value === 138000 &&
      line('liabilities', 'Visa')?.code === '2020' &&
      line('liabilities', 'Visa')?.value === 20000 &&
      line('liabilities', 'Sales tax payable')?.code === '2200' &&
      line('liabilities', 'Sales tax payable')?.value === 5000,
    JSON.stringify(byKey.assets.lines),
  );
  check(
    'chart: open invoices and bills map to 1100 and 2100',
    line('assets', 'INV-1')?.code === '1100' &&
      line('assets', 'INV-1')?.value === 11000 &&
      line('liabilities', 'BILL-1')?.code === '2100' &&
      line('liabilities', 'BILL-1')?.value === 5000,
    JSON.stringify({ assets: byKey.assets.lines, liabilities: byKey.liabilities.lines }),
  );
  check(
    'chart: income and expenses keep their category codes',
    line('income', 'Computer sales')?.code === '4000' &&
      line('expenses', 'Parts & components')?.code === '5000' &&
      line('expenses', 'Rent')?.code === '5100' &&
      chart.totals.income === 50000 &&
      chart.totals.expenses === 12000 &&
      chart.totals.net === 38000,
    JSON.stringify({ income: byKey.income, expenses: byKey.expenses }),
  );
  check(
    'chart: totals reconcile and tax stays a memo',
    chart.totals.assets === 149000 &&
      chart.totals.liabilities === 30000 &&
      chart.totals.equity === 119000 &&
      byKey.equity.total === 119000 &&
      byKey.tax.memo === true &&
      chart.tax.collected === 1000 &&
      chart.tax.net === 1000 &&
      byKey.tax.total === 1000,
    JSON.stringify(chart.totals),
  );
  check(
    'chart: mapping coverage finds uncoded categories and unmapped documents',
    chart.mapping.categories.total === 4 &&
      chart.mapping.categories.coded === 3 &&
      chart.mapping.categories.uncoded.length === 1 &&
      chart.mapping.invoices.mapped === 1 &&
      chart.mapping.bills.mapped === 1,
    JSON.stringify(chart.mapping),
  );
  check(
    'chart: mapping coverage reports the document value, not only the count',
    chart.mapping.invoices.value.total === 11000 &&
      chart.mapping.invoices.value.unmapped === 0 &&
      chart.mapping.bills.value.total === 5000 &&
      chart.mapping.bills.value.unmapped === 0,
    JSON.stringify({
      invoices: chart.mapping.invoices.value,
      bills: chart.mapping.bills.value,
    }),
  );

  // The mapped category must win over the first category in the list, or an
  // invoice would quietly post to whichever income account happened to be first.
  const invoice = {
    id: 'i2',
    number: 'INV-2',
    clientId: 'cl1',
    issueDate: '2026-12-04',
    dueDate: '2026-12-31',
    status: 'sent',
    taxBp: 0,
    currency: 'USD',
    categoryId: 'inc-mapped',
  };
  const invoiceData = {
    ...data,
    invoices: [invoice],
    invoiceLines: [
      { id: 'il2', invoiceId: 'i2', description: 'Work', quantity: 100, unitPrice: 10000, deleted: false },
    ],
    categories: [
      { id: 'inc-first', name: 'First income', code: '4100', kind: 'income' },
      { id: 'inc-mapped', name: 'Mapped income', code: '4200', kind: 'income' },
    ],
    payments: [],
  };
  const invoicePlan = payments.invoicePaymentEntries({
    invoice,
    data: invoiceData,
    amountCents: 10000,
    date: '2026-12-05',
    method: 'transfer',
    accountId: 'a1',
  });
  check(
    'chart mapping: an invoice payment posts to its mapped income category',
    invoicePlan.entries.find((entry) => entry.entity === 'transaction')?.row.categoryId === 'inc-mapped',
    JSON.stringify(invoicePlan.entries),
  );

  const bill = {
    id: 'b2',
    number: 'BILL-2',
    clientId: 'v1',
    issueDate: '2026-12-03',
    dueDate: '2026-12-31',
    status: 'open',
    taxBp: 0,
    currency: 'USD',
    categoryId: 'exp-mapped',
  };
  const billData = {
    ...data,
    bills: [bill],
    billLines: [
      { id: 'bl2', billId: 'b2', description: 'Stock', quantity: 100, unitPrice: 5000, deleted: false },
    ],
    categories: [
      { id: 'exp-first', name: 'First expense', code: '5200', kind: 'expense' },
      { id: 'exp-mapped', name: 'Mapped expense', code: '5300', kind: 'expense' },
    ],
    billPayments: [],
  };
  const billPlan = payments.billPaymentEntries({
    bill,
    data: billData,
    amountCents: 5000,
    date: '2026-12-05',
    accountId: 'a1',
  });
  check(
    'chart mapping: a bill payment posts to its mapped expense category',
    billPlan.entries.find((entry) => entry.entity === 'transaction')?.row.categoryId === 'exp-mapped',
    JSON.stringify(billPlan.entries),
  );

  check(
    'chart: section ranges follow the codes actually used',
    byKey.income.range === '4000' && byKey.expenses.range === '5000–5100' && byKey.equity.range === '3000',
    JSON.stringify(chart.sections.map((section) => [section.key, section.range])),
  );

  // A draft is not yet a receivable and a credit note is not a sale, so
  // neither should drag the mapping KPI down.
  const scoped = chartOfAccounts(
    {
      ...data,
      invoices: [
        ...invoices,
        { id: 'i-draft', number: 'DRAFT', clientId: 'cl1', issueDate: '2026-12-01', dueDate: '', status: 'draft', taxBp: 0, currency: 'USD' },
        { id: 'i-credit', number: 'CN-1', creditOf: 'i1', clientId: 'cl1', issueDate: '2026-12-02', dueDate: '', status: 'sent', taxBp: 0, currency: 'USD' },
      ],
    },
    { from: '2026-12-01', to: '2026-12-31' },
  );
  check(
    'chart: drafts and credit notes are outside mapping coverage',
    scoped.mapping.invoices.total === 1 && scoped.mapping.invoices.mapped === 1,
    JSON.stringify(scoped.mapping.invoices),
  );

  /* ------------------------------------------------------- line mapping */

  const lineInvoice = {
    id: 'i3',
    number: 'INV-3',
    clientId: 'cl1',
    issueDate: '2026-12-06',
    dueDate: '2026-12-31',
    status: 'sent',
    taxBp: 0,
    currency: 'USD',
  };
  const lineData = {
    ...data,
    accounts,
    clients: data.clients,
    invoices: [lineInvoice],
    invoiceLines: [
      { id: 'il3', invoiceId: 'i3', description: 'Small', quantity: 100, unitPrice: 1000, deleted: false, categoryId: 'inc-small' },
      { id: 'il4', invoiceId: 'i3', description: 'Large', quantity: 100, unitPrice: 9000, deleted: false, categoryId: 'inc-large' },
    ],
    categories: [
      { id: 'inc-small', name: 'Small sales', code: '4400', kind: 'income' },
      { id: 'inc-large', name: 'Large sales', code: '4410', kind: 'income' },
      { id: 'inc-other', name: 'Other income', code: '4420', kind: 'income' },
    ],
    bills: [],
    billLines: [],
    transactions: [],
    payments: [],
    billPayments: [],
  };
  const lineChart = chartOfAccounts(lineData, { from: '2026-12-01', to: '2026-12-31' });
  check(
    'chart: a document whose lines each name an account counts as mapped',
    lineChart.mapping.invoices.total === 1 &&
      lineChart.mapping.invoices.mapped === 1 &&
      lineChart.mapping.invoices.lines.total === 2 &&
      lineChart.mapping.invoices.lines.mapped === 2,
    JSON.stringify(lineChart.mapping.invoices),
  );
  const linePlan = payments.invoicePaymentEntries({
    invoice: lineInvoice,
    data: lineData,
    amountCents: 10000,
    date: '2026-12-06',
    method: 'transfer',
    accountId: 'a1',
  });
  const lineTransactions = linePlan.entries.filter((entry) => entry.entity === 'transaction');
  check(
    'chart mapping: a mixed invoice writes one register row per line account',
    lineTransactions.length === 2 &&
      lineTransactions[0].row.categoryId === 'inc-small' &&
      lineTransactions[0].row.amount === 1000 &&
      lineTransactions[1].row.categoryId === 'inc-large' &&
      lineTransactions[1].row.amount === 9000 &&
      payments.paymentTransactionIds(linePlan.payment).length === 2 &&
      linePlan.payment.transactionId === lineTransactions[0].row.id,
    JSON.stringify(lineTransactions.map((entry) => entry.row)),
  );
  const splitTransactions = lineTransactions.map((entry) => entry.row);
  const splitShown = payments.paymentSplit(linePlan.payment, {
    ...lineData,
    transactions: splitTransactions,
  });
  check(
    'split display: a split payment names each register row and its account',
    splitShown.length === 2 &&
      splitShown[0].category?.id === 'inc-small' &&
      splitShown[0].amount === 1000 &&
      splitShown[1].category?.id === 'inc-large' &&
      splitShown[1].amount === 9000,
    JSON.stringify(splitShown.map((row) => [row.category?.id, row.amount])),
  );
  check(
    'chart mapping: a split payment never loses a cent',
    payments.splitByWeight(10001, [1, 1]).join(',') === '5001,5000' &&
      payments.splitByWeight(100, [1, 2, 3]).join(',') === '17,33,50',
    JSON.stringify([
      payments.splitByWeight(10001, [1, 1]),
      payments.splitByWeight(100, [1, 2, 3]),
    ]),
  );
  const halfMapped = {
    ...lineData,
    invoiceLines: [lineData.invoiceLines[0], { ...lineData.invoiceLines[1], categoryId: null }],
    categories: [lineData.categories[2], lineData.categories[0], lineData.categories[1]],
  };
  const halfPlan = payments.invoicePaymentEntries({
    invoice: lineInvoice,
    data: halfMapped,
    amountCents: 10000,
    date: '2026-12-06',
    method: 'transfer',
    accountId: 'a1',
  });
  check(
    'chart mapping: an unmapped line splits to the fallback account, not the mapped one',
    halfPlan.entries
      .filter((entry) => entry.entity === 'transaction')
      .map((entry) => `${entry.row.categoryId}:${entry.row.amount}`)
      .join(',') === 'inc-small:1000,inc-other:9000',
    JSON.stringify(halfPlan.entries.map((entry) => entry.row)),
  );

  const partialSplit = payments.invoicePaymentEntries({
    invoice: lineInvoice,
    data: lineData,
    amountCents: 4000,
    date: '2026-12-06',
    method: 'transfer',
    accountId: 'a1',
  });
  check(
    'chart mapping: a partial payment splits by the same line weights',
    partialSplit.entries
      .filter((entry) => entry.entity === 'transaction')
      .map((entry) => `${entry.row.categoryId}:${entry.row.amount}`)
      .join(',') === 'inc-small:400,inc-large:3600',
    JSON.stringify(partialSplit.entries.map((entry) => entry.row)),
  );

  const splitBill = {
    id: 'b3',
    number: 'BILL-3',
    clientId: 'v1',
    issueDate: '2026-12-06',
    dueDate: '2026-12-31',
    status: 'open',
    taxBp: 0,
    currency: 'USD',
  };
  const splitBillData = {
    ...lineData,
    bills: [splitBill],
    billLines: [
      { id: 'bl3', billId: 'b3', description: 'Rent', quantity: 100, unitPrice: 6000, deleted: false, categoryId: 'exp-rent' },
      { id: 'bl4', billId: 'b3', description: 'Parts', quantity: 100, unitPrice: 2000, deleted: false, categoryId: 'exp-parts' },
    ],
    categories: [
      { id: 'exp-rent', name: 'Rent', code: '5100', kind: 'expense' },
      { id: 'exp-parts', name: 'Parts', code: '5000', kind: 'expense' },
    ],
    billPayments: [],
    transactions: [],
  };
  const splitBillPlan = payments.billPaymentEntries({
    bill: splitBill,
    data: splitBillData,
    amountCents: 8000,
    date: '2026-12-06',
    accountId: 'a1',
  });
  check(
    'chart mapping: a mixed bill writes one expense row per line account',
    splitBillPlan.entries
      .filter((entry) => entry.entity === 'transaction')
      .map((entry) => `${entry.row.categoryId}:${entry.row.amount}`)
      .join(',') === 'exp-rent:-6000,exp-parts:-2000' &&
      payments.paymentTransactionIds(splitBillPlan.payment).length === 2,
    JSON.stringify(splitBillPlan.entries.map((entry) => entry.row)),
  );
  const partialChart = chartOfAccounts(
    {
      ...lineData,
      invoiceLines: [lineData.invoiceLines[0], { ...lineData.invoiceLines[1], categoryId: null }],
    },
    { from: '2026-12-01', to: '2026-12-31' },
  );
  check(
    'chart: a document with any unmapped line still needs an account',
    partialChart.mapping.invoices.mapped === 0 &&
      partialChart.mapping.invoices.lines.mapped === 1 &&
      // The $9,000 line is why a count alone is not enough: the whole unmapped
      // document value is reported, tax included.
      partialChart.mapping.invoices.value.total === 10000 &&
      partialChart.mapping.invoices.value.unmapped === 10000,
    JSON.stringify(partialChart.mapping.invoices),
  );
  check(
    'chart: the unmapped drill-down carries each document amount',
    partialChart.mapping.invoices.unmapped[0]?.amount === 10000 &&
      partialChart.mapping.invoices.unmapped[0]?.id === 'i3',
    JSON.stringify(partialChart.mapping.invoices.unmapped),
  );
  // The uncoded-category list is a dollar list too: a category with no code
  // can still hold the period's biggest spend.
  const withSundry = chartOfAccounts(
    {
      ...data,
      transactions: [
        ...transactions,
        {
          id: 't4',
          accountId: 'a1',
          categoryId: 'exp-uncoded',
          date: '2026-12-04',
          amount: -3000,
          deleted: false,
        },
      ],
    },
    { from: '2026-12-01', to: '2026-12-31' },
  );
  check(
    'chart: an uncoded category carries its register total for the list',
    withSundry.mapping.categories.uncoded.length === 1 &&
      withSundry.mapping.categories.uncoded[0].value === 3000 &&
      withSundry.mapping.categories.uncoded[0].name === 'Sundry',
    JSON.stringify(withSundry.mapping.categories.uncoded),
  );

  // The document account wins when both are set: that is the account a payment
  // posts to, so one unmapped line cannot take a mapped document off the KPI.
  const headerWins = {
    ...lineData,
    invoices: [{ ...lineInvoice, categoryId: 'inc-other' }],
    invoiceLines: [lineData.invoiceLines[0], { ...lineData.invoiceLines[1], categoryId: null }],
  };
  const headerWinsChart = chartOfAccounts(headerWins, {
    from: '2026-12-01',
    to: '2026-12-31',
  });
  check(
    'chart: a document account maps the document even with an uncoded line',
    headerWinsChart.mapping.invoices.mapped === 1 &&
      headerWinsChart.mapping.invoices.lines.mapped === 1 &&
      headerWinsChart.mapping.invoices.unmapped.length === 0,
    JSON.stringify(headerWinsChart.mapping.invoices),
  );

  // No lines and no document account is nowhere to post, while a document
  // account alone is enough; an account of the wrong kind is not an account.
  const noLines = {
    ...lineData,
    categories: [...lineData.categories, { id: 'exp-rent', name: 'Rent', code: '5100', kind: 'expense' }],
    invoiceLines: [],
    invoices: [
      { ...lineInvoice, id: 'i-empty' },
      { ...lineInvoice, id: 'i-header', categoryId: 'inc-other' },
      { ...lineInvoice, id: 'i-wrong', categoryId: 'exp-rent' },
    ],
  };
  const noLinesChart = chartOfAccounts(noLines, { from: '2026-12-01', to: '2026-12-31' });
  check(
    'chart: an empty document is unmapped, a document account alone maps it',
    noLinesChart.mapping.invoices.total === 3 &&
      noLinesChart.mapping.invoices.mapped === 1 &&
      noLinesChart.mapping.invoices.unmapped.map((row) => row.id).join(',') === 'i-empty,i-wrong',
    JSON.stringify(noLinesChart.mapping.invoices),
  );

  // A count and a total say a document needs mapping; the reason says what to
  // fix. Each row carries its own explanation instead of one shared sentence.
  check(
    'chart: an unmapped row names the uncoded line',
    partialChart.mapping.invoices.unmapped[0]?.reason === 'no document account, line 2 uncoded',
    JSON.stringify(partialChart.mapping.invoices.unmapped),
  );
  check(
    'chart: an empty or wrongly coded document says which problem it has',
    noLinesChart.mapping.invoices.unmapped.find((row) => row.id === 'i-empty')?.reason ===
      'no document account and no lines' &&
      noLinesChart.mapping.invoices.unmapped.find((row) => row.id === 'i-wrong')?.reason ===
        'document account is not an income category',
    JSON.stringify(noLinesChart.mapping.invoices.unmapped.map((row) => [row.id, row.reason])),
  );
  // The editor shows lines by position; storage returns them by id. A document
  // whose lines were reordered must still say "line 2" for its second line.
  const swapped = chartOfAccounts(
    {
      ...lineData,
      invoiceLines: [
        { ...lineData.invoiceLines[1], position: 1, categoryId: null },
        { ...lineData.invoiceLines[0], position: 0, categoryId: 'inc-small' },
      ],
    },
    { from: '2026-12-01', to: '2026-12-31' },
  );
  check(
    'chart: an uncoded line is numbered by position, not storage order',
    swapped.mapping.invoices.unmapped[0]?.reason === 'no document account, line 2 uncoded',
    JSON.stringify(swapped.mapping.invoices.unmapped),
  );
  check(
    'chart: the document-line drill-down follows the editor line order',
    swapped.documentLines.map((line) => line.description).join(',') === 'Small,Large',
    JSON.stringify(swapped.documentLines.map((line) => [line.description, line.amount])),
  );
  const unmappedExport = unmappedRows(partialChart.mapping);
  check(
    'chart: the unmapped export carries the amount, document and reason',
    unmappedExport.length === 1 &&
      unmappedExport[0].kind === 'invoice' &&
      unmappedExport[0].label === 'INV-3' &&
      unmappedExport[0].amount === 10000 &&
      unmappedExport[0].reason === 'no document account, line 2 uncoded',
    JSON.stringify(unmappedExport),
  );
}

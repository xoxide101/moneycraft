// Planning, personal starter pack and tax summary checks.

import {
  PERSONAL_ACCOUNTS,
  PERSONAL_CATEGORIES,
  starterPlan,
} from '../../../js/personalcatalog.js';
import {
  annualBudgetRows,
  nextPlanDate,
  paymentForPlan,
  planForecast,
  planSummary,
  skipForPlan,
} from '../../../js/planning.js';
import { taxSummary } from '../../../js/taxes.js';

const today = '2026-12-06';

export default function planningChecks(check) {
  check(
    'planning: monthly dates keep the anchor day and clamp to the month',
    nextPlanDate({ dueDate: '2026-01-31', frequency: 'monthly' }) === '2026-02-28' &&
      nextPlanDate({ dueDate: '2026-01-31', frequency: 'quarterly' }) === '2026-04-30' &&
      nextPlanDate({ dueDate: '2026-01-31', frequency: 'yearly' }) === '2027-01-31' &&
      nextPlanDate({ dueDate: '2026-12-30', frequency: 'weekly' }) === '2027-01-06' &&
      nextPlanDate({ dueDate: '2026-12-30', frequency: 'once' }) === null,
  );

  const monthly = {
    id: 'p1',
    name: 'Car payment',
    payee: 'Dealer',
    accountId: 'a1',
    categoryId: 'c1',
    amount: 45000,
    taxCents: 2000,
    dueDate: '2026-12-01',
    frequency: 'monthly',
    status: 'planned',
  };
  const paid = paymentForPlan(monthly, '2026-12-06');
  check(
    'planning: paying a recurring plan writes one expense and advances the date',
    paid.transaction.amount === -45000 &&
      paid.transaction.taxCents === 2000 &&
      paid.transaction.date === '2026-12-06' &&
      paid.transaction.payee === 'Dealer' &&
      paid.transaction.notes.includes('[plan] Car payment') &&
      paid.plan.status === 'planned' &&
      paid.plan.dueDate === '2027-01-01' &&
      paid.plan.lastPaidOn === '2026-12-06',
  );
  const once = paymentForPlan({ ...monthly, frequency: 'once' }, '2026-12-06');
  check(
    'planning: paying a one-time plan closes it',
    once.plan.status === 'paid' && once.plan.dueDate === '2026-12-01',
  );
  const skipped = skipForPlan(monthly);
  check(
    'planning: skipping advances without writing money',
    skipped.status === 'planned' && skipped.dueDate === '2027-01-01' && skipped.lastPaidOn === undefined,
  );

  const forecast = planForecast(
    [
      monthly,
      { ...monthly, id: 'p2', name: 'Laptop', amount: 5000, dueDate: '2027-01-15', frequency: 'once' },
      { ...monthly, id: 'p3', name: 'Paid', status: 'paid' },
    ],
    today,
  );
  check(
    'planning: the 12-month forecast buckets recurring and one-time plans',
    forecast.length === 12 &&
      forecast[0].month === '2026-12' &&
      forecast[0].total === 45000 &&
      forecast[1].month === '2027-01' &&
      forecast[1].total === 50000 &&
      forecast.reduce((sum, row) => sum + row.count, 0) === 13,
    JSON.stringify(forecast.slice(0, 2)),
  );
  const summary = planSummary(
    [
      monthly,
      { ...monthly, id: 'p4', name: 'Hydro', amount: 2500, dueDate: '2026-12-20' },
    ],
    today,
  );
  check(
    'planning: summaries separate overdue, this month and next 30 days',
    summary.overdue === 45000 &&
      summary.overdueCount === 1 &&
      summary.dueThisMonth === 47500 &&
      summary.dueCount === 2 &&
      summary.next30 === 2500,
    JSON.stringify(summary),
  );

  const budget = annualBudgetRows(
    {
      categories: [{ id: 'c1', name: 'Groceries', group: 'Food', kind: 'expense' }],
      budgets: [
        { categoryId: 'c1', month: '2026-01', amount: 1000 },
        { categoryId: 'c1', month: '2026-02', amount: 1000 },
        { categoryId: 'c1', month: '2027-01', amount: 9999 },
      ],
      transactions: [
        { categoryId: 'c1', date: '2026-01-10', amount: -500 },
        { categoryId: 'c1', date: '2026-02-01', amount: 200 },
        { categoryId: 'c1', date: '2027-01-01', amount: -9999 },
      ],
    },
    '2026',
  );
  check(
    'planning: the annual budget adds the year and nets refunds against spending',
    budget.length === 1 &&
      budget[0].budget === 2000 &&
      budget[0].spent === 300 &&
      budget[0].remaining === 1700,
    JSON.stringify(budget),
  );

  const names = PERSONAL_CATEGORIES.map((row) => row.name);
  const codes = PERSONAL_CATEGORIES.map((row) => row.code);
  check(
    'personal pack: categories have unique names and codes and every group',
    names.length > 90 &&
      new Set(names).size === names.length &&
      new Set(codes).size === codes.length &&
      PERSONAL_CATEGORIES.every((row) => row.group && row.name && row.code && row.kind) &&
      PERSONAL_ACCOUNTS.every((row) => row.code && row.type),
  );
  const empty = starterPlan({ categories: [], accounts: [] });
  const again = starterPlan({ categories: empty.categories, accounts: empty.accounts });
  check(
    'personal pack: the starter adds accounts and categories once',
    empty.accounts.length === 2 &&
      empty.categories.length === PERSONAL_CATEGORIES.length &&
      again.accounts.length === 0 &&
      again.categories.length === 0 &&
      again.skippedCategories === PERSONAL_CATEGORIES.length,
  );

  const taxes = taxSummary(
    {
      invoices: [{ id: 'i1', status: 'sent', issueDate: '2026-02-01', taxBp: 1000 }],
      invoiceLines: [
        { invoiceId: 'i1', quantity: 100, unitPrice: 10000, taxBp: null, deleted: false },
      ],
      bills: [{ id: 'b1', status: 'open', issueDate: '2026-04-01', taxBp: 500 }],
      billLines: [{ billId: 'b1', quantity: 100, unitPrice: 2000, taxBp: null, deleted: false }],
      transactions: [
        { id: 't1', date: '2026-07-01', taxCents: 250, amount: -1000, categoryId: 'cat' },
        { id: 't2', date: '2026-07-02', taxCents: 100, amount: 2000, categoryId: 'cat' },
      ],
      categories: [{ id: 'cat', name: 'Groceries' }],
    },
    { from: '2026-01-01', to: '2026-12-31' },
  );
  check(
    'tax summary: collects sales tax and subtracts bill and register tax',
    taxes.collected === 1000 &&
      taxes.billTax === 100 &&
      taxes.registerTax === 350 &&
      taxes.paid === 450 &&
      taxes.net === 550 &&
      taxes.quarters[0].collected === 1000 &&
      taxes.quarters[1].paid === 100 &&
      taxes.quarters[2].paid === 350 &&
      taxes.categories[0].name === 'Groceries',
    JSON.stringify(taxes),
  );
}

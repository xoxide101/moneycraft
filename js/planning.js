// Planning arithmetic: scheduled bills, their next dates, a 12-month outlook
// and the annual budget view. Pure functions, so the browser self-test and the
// check suite can exercise them without a DOM.

import { monthKey, todayISO } from './lib.js';
import { addPeriod } from './recurring.js';

export const PLAN_FREQUENCIES = [
  { value: 'once', label: 'One time' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Every year' },
];

export function frequencyLabel(value) {
  return PLAN_FREQUENCIES.find((row) => row.value === value)?.label || 'One time';
}

/** The date after the current due date, or null for a one-time plan. */
export function nextPlanDate(plan) {
  if (!plan || plan.frequency === 'once') return null;
  const anchor = Number(String(plan.dueDate || '').slice(8, 10)) || undefined;
  return addPeriod(plan.dueDate, plan.frequency, anchor);
}

/** planned / overdue / paid / skipped, without changing the stored status. */
export function planDisplayStatus(plan, today = todayISO()) {
  if (!plan) return 'planned';
  if (['paid', 'skipped'].includes(plan.status)) return plan.status;
  return String(plan.dueDate || '') < String(today) ? 'overdue' : 'planned';
}

/**
 * The transaction and plan update for "Pay now". The payment posts today, and
 * a recurring plan moves to the next due date; a one-time plan is finished.
 */
export function paymentForPlan(plan, paidOn = todayISO()) {
  const amount = Math.abs(Math.round(Number(plan.amount) || 0));
  const next = nextPlanDate(plan);
  return {
    transaction: {
      accountId: plan.accountId,
      categoryId: plan.categoryId || null,
      date: paidOn,
      payee: String(plan.payee || plan.name || '').trim() || 'Planned bill',
      notes: `[plan] ${plan.name}`.trim(),
      amount: -amount,
      taxCents: Math.abs(Math.round(Number(plan.taxCents) || 0)),
      cleared: true,
      transferId: '',
      checkNumber: '',
      contactId: null,
      projectId: null,
    },
    plan: {
      ...plan,
      status: next ? 'planned' : 'paid',
      dueDate: next || plan.dueDate,
      lastPaidOn: paidOn,
    },
  };
}

/** The plan update for "Skip this one": advance without writing a transaction. */
export function skipForPlan(plan) {
  const next = nextPlanDate(plan);
  return {
    ...plan,
    status: next ? 'planned' : 'skipped',
    dueDate: next || plan.dueDate,
  };
}

function monthLabel(month) {
  const date = new Date(`${month}-01T12:00:00`);
  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

/**
 * Planned spending by month for the next `count` months. Overdue plans are
 * included in the current month so the total does not hide them.
 */
export function planForecast(plans, today = todayISO(), count = 12) {
  const start = monthKey(today);
  const months = [];
  for (let index = 0; index < count; index += 1) {
    const [year, month] = start.split('-').map(Number);
    const date = new Date(year, month - 1 + index, 1, 12);
    months.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
  }
  const buckets = new Map(months.map((month) => [month, { month, label: monthLabel(month), total: 0, count: 0 }]));
  const last = `${months[months.length - 1]}-31`;

  for (const plan of plans || []) {
    if (!plan || plan.deleted || plan.status !== 'planned' || !plan.dueDate) continue;
    const amount = Math.abs(Number(plan.amount) || 0);
    let date = String(plan.dueDate).slice(0, 10);
    if (plan.frequency === 'once') {
      const bucket = buckets.get(monthKey(date));
      if (bucket) {
        bucket.total += amount;
        bucket.count += 1;
      }
      continue;
    }
    const anchor = Number(date.slice(8, 10)) || undefined;
    let guard = 0;
    while (date && date <= last && guard < 120) {
      if (date >= `${start}-01`) {
        const bucket = buckets.get(monthKey(date));
        if (bucket) {
          bucket.total += amount;
          bucket.count += 1;
        }
      }
      date = addPeriod(date, plan.frequency, anchor);
      guard += 1;
    }
  }

  return months.map((month) => buckets.get(month));
}

/** What is due this month, what is overdue, and next 30 days. */
export function planSummary(plans, today = todayISO()) {
  const month = monthKey(today);
  const in30 = new Date(`${today}T12:00:00`);
  in30.setDate(in30.getDate() + 30);
  const limit = `${in30.getFullYear()}-${String(in30.getMonth() + 1).padStart(2, '0')}-${String(
    in30.getDate(),
  ).padStart(2, '0')}`;
  const summary = { overdue: 0, overdueCount: 0, dueThisMonth: 0, dueCount: 0, next30: 0, next30Count: 0 };
  for (const plan of plans || []) {
    if (!plan || plan.deleted || plan.status !== 'planned' || !plan.dueDate) continue;
    const date = String(plan.dueDate).slice(0, 10);
    const amount = Math.abs(Number(plan.amount) || 0);
    if (date < today) {
      summary.overdue += amount;
      summary.overdueCount += 1;
    }
    if (monthKey(date) === month) {
      summary.dueThisMonth += amount;
      summary.dueCount += 1;
    }
    if (date >= today && date <= limit) {
      summary.next30 += amount;
      summary.next30Count += 1;
    }
  }
  return summary;
}

/**
 * Annual budget against actual spending, for the budget planner. A category
 * with neither a budget nor spending is left out, so the table stays useful.
 */
export function annualBudgetRows(data, year = todayISO().slice(0, 4)) {
  const categories = new Map(
    (data.categories || [])
      .filter((row) => !row.deleted && row.kind === 'expense')
      .map((row) => [row.id, row]),
  );
  const budgets = new Map();
  for (const row of data.budgets || []) {
    if (row.deleted || !String(row.month || '').startsWith(`${year}-`)) continue;
    budgets.set(row.categoryId, (budgets.get(row.categoryId) || 0) + (Number(row.amount) || 0));
  }
  const spent = new Map();
  for (const row of data.transactions || []) {
    if (row.deleted || !row.categoryId || !String(row.date || '').startsWith(`${year}-`)) continue;
    if (!categories.has(row.categoryId)) continue;
    spent.set(row.categoryId, (spent.get(row.categoryId) || 0) - (Number(row.amount) || 0));
  }
  const ids = new Set([...budgets.keys(), ...spent.keys()]);
  return [...ids]
    .map((id) => {
      const category = categories.get(id);
      if (!category) return null;
      const budget = budgets.get(id) || 0;
      const used = spent.get(id) || 0;
      return {
        categoryId: id,
        name: category.name,
        group: category.group || category.kind || '',
        budget,
        spent: used,
        remaining: budget - used,
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.group).localeCompare(String(b.group)) || String(a.name).localeCompare(String(b.name)));
}

/**
 * Debt payoff over a list of debts and one monthly payment.
 *
 *   debts: [{ id, name, balance (cents, positive), rateBp (APR in basis
 *            points, 1999 = 19.99%) }]
 *   options.monthlyPayment: cents paid every month, split across the debts
 *   options.strategy: 'avalanche' (highest rate first) or 'snowball'
 *            (smallest balance first)
 *
 * Interest accrues monthly at rateBp / 12, the payment is spread in the chosen
 * order, and nothing assumes a minimum payment per debt. Pure arithmetic, so
 * the calculator can be checked without a browser.
 */
export function debtPayoff(
  debts = [],
  { monthlyPayment = 0, strategy = 'avalanche', maxMonths = 600 } = {},
) {
  const list = (debts || [])
    .filter((debt) => debt && Math.round(Number(debt.balance) || 0) > 0)
    .map((debt) => ({
      id: debt.id || '',
      name: String(debt.name || 'Debt'),
      balance: Math.round(Number(debt.balance) || 0),
      rateBp: Math.max(0, Math.round(Number(debt.rateBp) || 0)),
    }));
  const payment = Math.max(0, Math.round(Number(monthlyPayment) || 0));
  const order = [...list].sort((a, b) =>
    strategy === 'snowball'
      ? a.balance - b.balance || b.rateBp - a.rateBp
      : b.rateBp - a.rateBp || a.balance - b.balance,
  );
  const empty = {
    debts: order,
    monthlyPayment: payment,
    strategy: strategy === 'snowball' ? 'snowball' : 'avalanche',
    months: 0,
    totalInterest: 0,
    totalPaid: 0,
    schedule: [],
    problem: '',
  };
  if (!order.length) return empty;
  if (!payment) {
    return { ...empty, months: null, problem: 'Enter the monthly amount you can put towards these debts.' };
  }

  const balances = order.map((debt) => debt.balance);
  let month = 0;
  let totalInterest = 0;
  let totalPaid = 0;
  const schedule = [];
  const limit = Math.max(1, Math.min(1200, Math.round(Number(maxMonths) || 600)));

  while (balances.some((balance) => balance > 0) && month < limit) {
    month += 1;
    let interest = 0;
    for (let index = 0; index < balances.length; index += 1) {
      if (balances[index] <= 0) continue;
      const charge = Math.round((balances[index] * order[index].rateBp) / 10000 / 12);
      balances[index] += charge;
      interest += charge;
    }
    totalInterest += interest;

    let available = payment;
    let paid = 0;
    for (let index = 0; index < balances.length && available > 0; index += 1) {
      if (balances[index] <= 0) continue;
      const part = Math.min(balances[index], available);
      balances[index] -= part;
      available -= part;
      paid += part;
    }
    totalPaid += paid;
    const remaining = balances.reduce((total, balance) => total + Math.max(0, balance), 0);
    schedule.push({
      month,
      interest,
      principal: paid - Math.min(interest, paid),
      paid,
      remaining,
    });
    // No progress: the payment does not even cover this month's interest, so
    // the debt would run forever. Say so instead of pretending to finish.
    if (paid === 0 || (month > 1 && remaining >= schedule[schedule.length - 2].remaining)) {
      return {
        ...empty,
        months: null,
        totalInterest,
        totalPaid,
        schedule,
        problem: 'That payment does not cover the monthly interest, so the balance never falls. Raise the monthly amount.',
      };
    }
  }

  const settled = balances.every((balance) => balance <= 0);
  return {
    debts: order,
    monthlyPayment: payment,
    strategy: strategy === 'snowball' ? 'snowball' : 'avalanche',
    months: settled ? month : null,
    totalInterest,
    totalPaid,
    schedule,
    problem: settled ? '' : `The balance is still open after ${limit} months. Raise the monthly amount or add an extra payment.`,
  };
}

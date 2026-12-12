// Local-first Mint & Monarch-style Financial Health & Spending Insights Engine.
// Pure deterministic analysis (zero cloud APIs) highlighting savings rate,
// month-over-month category spikes, over-budget categories, overdue bills,
// and uncategorised transactions with 1-click jump links.

import { fmtMoney, monthKey, shiftMonth, todayISO } from './lib.js';
import * as model from './model.js';
import { planSummary } from './planning.js';

export function buildFinancialInsights(data = {}) {
  const insights = [];
  const accounts = (data.accounts || []).filter((a) => !a.deleted && !a.archived);
  const currency = accounts[0]?.currency || 'USD';
  const txs = (data.transactions || []).filter((t) => !t.deleted);
  const today = todayISO();
  const thisMonth = monthKey(today);
  const prevMonth = shiftMonth(thisMonth, -1);

  const curRows = model.inMonth(txs, thisMonth);
  const prevRows = model.inMonth(txs, prevMonth);
  const income = model.incomeOf(curRows);
  const expenses = model.expenseOf(curRows);
  const net = income - expenses;

  // 1. Savings Rate / Cash Flow Health
  if (income > 0) {
    const rate = Math.round((net / income) * 100);
    if (rate >= 20) {
      insights.push({
        tone: 'ok',
        icon: '🌿',
        title: `Strong ${rate}% savings rate this month`,
        detail: `You've saved ${fmtMoney(net, currency)} out of ${fmtMoney(income, currency)} earned so far.`,
        route: 'reports',
        cta: 'View Sankey',
      });
    } else if (net < 0) {
      insights.push({
        tone: 'warn',
        icon: '⚠',
        title: `Spending exceeds income by ${fmtMoney(Math.abs(net), currency)}`,
        detail: `Income is ${fmtMoney(income, currency)} vs. ${fmtMoney(expenses, currency)} spent this month.`,
        route: 'reports',
        cta: 'Inspect Cash Flow',
      });
    }
  }

  // 2. Overdue Planned Bills
  const plans = planSummary(data.plans || []);
  if (plans.overdueCount > 0) {
    insights.push({
      tone: 'danger',
      icon: '📅',
      title: `${plans.overdueCount} overdue bill${plans.overdueCount === 1 ? '' : 's'} (${fmtMoney(plans.overdue, currency)})`,
      detail: 'Pay or reschedule overdue bills in Planning to keep your daily cash projection accurate.',
      route: 'planning',
      cta: 'Review Bills',
    });
  }

  // 3. Budget Overages
  const budgets = model.budgetProgress(data.budgets || [], txs, data.categories || [], thisMonth);
  const overBudgets = budgets.filter((b) => (b.available || b.amount) && b.remaining < 0);
  if (overBudgets.length) {
    const worst = [...overBudgets].sort((a, b) => a.remaining - b.remaining)[0];
    insights.push({
      tone: 'danger',
      icon: '🎯',
      title: `${overBudgets.length} budget${overBudgets.length === 1 ? '' : 's'} over limit`,
      detail: `${worst.category?.name || 'Category'} is ${fmtMoney(Math.abs(worst.remaining), currency)} over its monthly limit.`,
      route: 'settings',
      cta: 'Adjust Budgets',
    });
  }

  // 4. Month-over-Month Category Spending Spike (>25% and >$50 increase)
  const curSpend = new Map(model.spendingByCategory(curRows, data.categories || []).map((r) => [r.id, r]));
  const prevSpend = new Map(model.spendingByCategory(prevRows, data.categories || []).map((r) => [r.id, r.value]));
  let topSpike = null;
  for (const [id, cur] of curSpend.entries()) {
    const prev = prevSpend.get(id) || 0;
    if (prev >= 2500 && cur.value - prev >= 5000) {
      const pct = Math.round(((cur.value - prev) / prev) * 100);
      if (pct >= 25 && (!topSpike || pct > topSpike.pct)) {
        topSpike = { label: cur.label, pct, delta: cur.value - prev };
      }
    }
  }
  if (topSpike) {
    insights.push({
      tone: 'warn',
      icon: '📈',
      title: `${topSpike.label} spending up +${topSpike.pct}% vs last month`,
      detail: `Up by ${fmtMoney(topSpike.delta, currency)} compared to last month.`,
      route: 'reports',
      cta: 'See Breakdown',
    });
  }

  // 5. Uncategorised Transactions Cleanup
  const uncat = txs.filter((t) => !t.transferId && !t.categoryId).length;
  if (uncat > 0) {
    insights.push({
      tone: 'info',
      icon: '⚡',
      title: `${uncat} uncategorised transaction${uncat === 1 ? '' : 's'}`,
      detail: 'Run Monarch Auto-Categorisation Rules in Planning or assign categories for cleaner P&L and Tax reports.',
      route: 'planning',
      cta: 'Open Rules',
    });
  }

  // Positive fallback if everything is spotless
  if (!insights.length) {
    insights.push({
      tone: 'ok',
      icon: '✓',
      title: 'Books look healthy and up to date',
      detail: 'No overdue bills, budget overages, or uncategorised transactions detected.',
      route: 'reports',
      cta: 'View Trial Balance',
    });
  }

  return insights.slice(0, 4);
}

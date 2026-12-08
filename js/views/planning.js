// Planning: bills you know are coming (car payment, insurance, rent, a
// one-off purchase), a 12-month outlook, and the annual budget against actual
// spending. Paying a plan writes one ordinary register row, so planning never
// becomes a second set of books.

import { dateProblem, download, el, fmtDate, fmtMoney, parseMoney, todayISO, uid } from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { bars } from '../charts.js';
import { scheduleSync } from '../sync.js';
import { banner, button, card, chip, emptyMessage, field, input, kpi, pageHead, select, table } from '../ui.js';
import {
  PLAN_FREQUENCIES,
  annualBudgetRows,
  frequencyLabel,
  paymentForPlan,
  planDisplayStatus,
  planForecast,
  planSummary,
  skipForPlan,
} from '../planning.js';

const ui = {
  draft: null,
  error: '',
  notice: '',
  whatIfIncomePct: 0,
  whatIfExpensePct: 0,
  whatIfOneOff: 0,
};

function openForm(ctx, plan = null) {
  ui.draft = plan
    ? {
        id: plan.id,
        name: plan.name || '',
        payee: plan.payee || '',
        amount: Math.abs(Number(plan.amount) || 0),
        taxCents: Math.abs(Number(plan.taxCents) || 0),
        categoryId: plan.categoryId || '',
        accountId: plan.accountId || state.data.accounts[0]?.id || '',
        dueDate: plan.dueDate || todayISO(),
        frequency: plan.frequency || 'monthly',
        notes: plan.notes || '',
        status: plan.status || 'planned',
        lastPaidOn: plan.lastPaidOn || null,
        rev: plan.rev ?? 0,
        createdAt: plan.createdAt,
      }
    : {
        id: uid(),
        name: '',
        payee: '',
        amount: 0,
        taxCents: 0,
        categoryId: '',
        accountId:
          state.data.accounts.find((row) => row.type === 'checking')?.id ||
          state.data.accounts[0]?.id ||
          '',
        dueDate: todayISO(),
        frequency: 'monthly',
        notes: '',
        status: 'planned',
        lastPaidOn: null,
        rev: 0,
        createdAt: new Date().toISOString(),
      };
  ui.error = '';
  ui.notice = '';
  ctx.refresh();
}

function closeForm(ctx) {
  ui.draft = null;
  ui.error = '';
  ctx.refresh();
}

function statusChip(plan) {
  const status = planDisplayStatus(plan);
  const tone = status === 'overdue' ? 'danger' : status === 'paid' ? 'ok' : status === 'skipped' ? 'muted' : 'info';
  return chip(status[0].toUpperCase() + status.slice(1), tone);
}

function currencyOf(plan) {
  const account = state.byId(state.data.accounts, plan.accountId);
  return account?.currency || state.data.accounts[0]?.currency || 'USD';
}

function formCard(ctx) {
  const draft = ui.draft;
  const accounts = state.data.accounts.filter((row) => !row.archived);
  const categories = state.data.categories
    .filter((row) => row.kind === 'expense')
    .sort((a, b) => String(a.group).localeCompare(String(b.group)) || String(a.name).localeCompare(String(b.name)));

  const save = async () => {
    if (!draft.name.trim()) {
      ui.error = 'Give the planned bill a name.';
      ctx.refresh();
      return;
    }
    const dateIssue = dateProblem(draft.dueDate, { field: 'Due date' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    if (!draft.amount) {
      ui.error = 'Enter an amount above zero.';
      ctx.refresh();
      return;
    }
    if (!draft.accountId) {
      ui.error = 'Choose the account the payment will come from.';
      ctx.refresh();
      return;
    }
    const existing = state.byId(state.data.plans, draft.id);
    await state.commit(
      'plan',
      {
        id: draft.id,
        name: draft.name.trim(),
        payee: draft.payee.trim(),
        categoryId: draft.categoryId || null,
        accountId: draft.accountId,
        amount: Math.abs(Math.round(draft.amount)),
        taxCents: Math.abs(Math.round(Number(draft.taxCents) || 0)),
        dueDate: draft.dueDate,
        frequency: draft.frequency,
        status: existing?.status || draft.status || 'planned',
        lastPaidOn: existing?.lastPaidOn || draft.lastPaidOn || null,
        notes: draft.notes,
        rev: existing?.rev ?? draft.rev ?? 0,
        createdAt: existing?.createdAt || draft.createdAt || new Date().toISOString(),
      },
      existing ? 'update' : 'create',
    );
    ui.notice = existing ? 'Planned bill updated.' : 'Planned bill added.';
    ui.draft = null;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  return card(
    state.byId(state.data.plans, draft.id) ? 'Edit planned bill' : 'New planned bill',
    ui.error ? banner(ui.error, 'danger') : null,
    el(
      'div',
      { class: 'form-grid' },
      field('Name', input({
        value: draft.name,
        placeholder: 'Car payment, rent, insurance…',
        oninput: (e) => (draft.name = e.target.value),
      })),
      field('Payee', input({
        value: draft.payee,
        placeholder: 'Who is paid',
        oninput: (e) => (draft.payee = e.target.value),
      })),
      field('Amount', input({
        value: draft.amount ? (draft.amount / 100).toFixed(2) : '',
        inputmode: 'decimal',
        placeholder: '0.00',
        oninput: (e) => (draft.amount = Math.abs(parseMoney(e.target.value) || 0)),
      })),
      field('Due date', el('input', {
        type: 'date',
        value: draft.dueDate,
        onchange: (e) => (draft.dueDate = e.target.value || todayISO()),
      })),
      field('Tax paid (included)', input({
        value: draft.taxCents ? (draft.taxCents / 100).toFixed(2) : '',
        inputmode: 'decimal',
        placeholder: '0.00',
        oninput: (e) => (draft.taxCents = Math.abs(parseMoney(e.target.value) || 0)),
      }), 'Goes onto the transaction when the plan is paid'),
      field('Repeats', select(
        PLAN_FREQUENCIES.map((row) => ({ value: row.value, label: row.label })),
        draft.frequency,
        (value) => (draft.frequency = value),
      )),
      field('Category', select(
        [{ value: '', label: 'Uncategorised' }, ...categories.map((row) => ({ value: row.id, label: row.name }))],
        draft.categoryId,
        (value) => (draft.categoryId = value),
      )),
      field('Paid from', select(
        accounts.map((row) => ({ value: row.id, label: `${row.name} (${row.currency || 'USD'})` })),
        draft.accountId,
        (value) => (draft.accountId = value),
      )),
      field('Notes', input({
        value: draft.notes,
        placeholder: 'Optional',
        oninput: (e) => (draft.notes = e.target.value),
      })),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Cancel', () => closeForm(ctx), 'ghost'),
      button('Save planned bill', save, 'primary'),
    ),
  );
}

async function pay(ctx, plan) {
  const account = state.byId(state.data.accounts, plan.accountId);
  if (!account) {
    ui.error = 'That planned bill points at an account that no longer exists. Edit it first.';
    ctx.refresh();
    return;
  }
  const paidOn = todayISO();
  if (account.reconciledThrough && paidOn <= String(account.reconciledThrough).slice(0, 10)) {
    ui.error = `${account.name} is reconciled through ${fmtDate(account.reconciledThrough)}. Open a later date or edit the plan.`;
    ctx.refresh();
    return;
  }
  const funds = model.accountFundsError(
    account,
    state.data.transactions,
    -Math.abs(plan.amount),
    account.currency || 'USD',
  );
  if (funds) {
    ui.error = funds;
    ctx.refresh();
    return;
  }
  if (!confirm(`Record ${fmtMoney(Math.abs(plan.amount), currencyOf(plan))} for ${plan.name} from ${account.name}?`)) return;
  const built = paymentForPlan(plan, paidOn);
  const now = new Date().toISOString();
  await state.commitMany([
    {
      entity: 'transaction',
      type: 'create',
      row: {
        ...built.transaction,
        id: uid(),
        rev: 0,
        createdAt: now,
      },
    },
    {
      entity: 'plan',
      type: 'update',
      row: {
        ...built.plan,
        rev: plan.rev ?? 0,
      },
    },
  ]);
  ui.notice = `Paid ${fmtMoney(Math.abs(plan.amount), currencyOf(plan))} for ${plan.name}.`;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
}

async function skip(ctx, plan) {
  if (!confirm(`Skip ${plan.name} this time? No transaction is written.`)) return;
  await state.commit('plan', skipForPlan(plan), 'update');
  ui.notice = `Skipped ${plan.name}.`;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
}

async function remove(ctx, plan) {
  if (!confirm(`Delete the plan “${plan.name}”? Payments already written stay in the register.`)) return;
  await state.discard('plan', plan);
  scheduleSync();
  ctx.refresh();
}

function plannedCard(ctx) {
  const today = todayISO();
  const planned = state.data.plans
    .filter((plan) => plan.status === 'planned')
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)) || String(a.name).localeCompare(String(b.name)));

  return card(
    'Planned bills and installments',
    el(
      'p',
      { class: 'muted' },
      'Cars, insurance, rent, loans, subscriptions and one-off purchases. Nothing reaches the register until you press Pay.',
    ),
    planned.length
      ? table(
          ['Name', 'Due', 'Repeats', 'Amount', 'Status', ''],
          planned.map((plan) => [
            el(
              'div',
              {},
              plan.name,
              plan.categoryId
                ? el('div', { class: 'muted' }, state.categoryName(plan.categoryId))
                : null,
            ),
            fmtDate(plan.dueDate),
            frequencyLabel(plan.frequency),
            el('span', { class: 'num' }, fmtMoney(Math.abs(plan.amount), currencyOf(plan))),
            statusChip(plan),
            el(
              'div',
              { class: 'row-actions' },
              button('Pay', () => void pay(ctx, plan), 'primary'),
              button('Skip', () => void skip(ctx, plan), 'ghost'),
              button('Edit', () => openForm(ctx, plan), 'ghost'),
              el('button', { class: 'icon-btn', title: 'Delete plan', onclick: () => void remove(ctx, plan) }, '✕'),
            ),
          ]),
        )
      : emptyMessage('No planned bills yet', 'Add the next car payment, insurance renewal or anything else you know is coming.'),
  );
}

function completedCard(ctx) {
  const done = state.data.plans
    .filter((plan) => ['paid', 'skipped'].includes(plan.status))
    .sort((a, b) => String(b.lastPaidOn || b.dueDate).localeCompare(String(a.lastPaidOn || a.dueDate)))
    .slice(0, 8);
  if (!done.length) return null;
  return card(
    'Completed plans',
    table(
      ['Name', 'Last action', 'Amount', 'Status', ''],
      done.map((plan) => [
        plan.name,
        fmtDate(plan.lastPaidOn || plan.dueDate),
        el('span', { class: 'num' }, fmtMoney(Math.abs(plan.amount), currencyOf(plan))),
        statusChip(plan),
        el(
          'div',
          { class: 'row-actions' },
          button('Plan again', () => openForm(ctx, { ...plan, id: uid(), status: 'planned', lastPaidOn: null, dueDate: todayISO(), rev: 0 }), 'ghost'),
          el('button', { class: 'icon-btn', title: 'Delete plan', onclick: () => void remove(ctx, plan) }, '✕'),
        ),
      ]),
    ),
  );
}

function estimateMonthlyIncome(data) {
  const today = todayISO();
  const [y, m] = today.slice(0, 7).split('-').map(Number);
  const start = new Date(y, m - 4, 1, 12).toISOString().slice(0, 10);
  let total = 0;
  for (const tx of data.transactions || []) {
    if (tx.deleted || tx.transferId) continue;
    const d = String(tx.date || '').slice(0, 10);
    if (d >= start && d <= today && Number(tx.amount) > 0) total += Number(tx.amount);
  }
  return Math.round(total / 3);
}

function liquidCashTotal(data) {
  let total = 0;
  for (const acc of data.accounts || []) {
    if (acc.deleted || acc.archived) continue;
    if (['checking', 'savings', 'cash', 'wallet'].includes(acc.type) || !acc.type) {
      total += model.accountBalance(acc, data.transactions);
    }
  }
  return total;
}

function exportPlanMarkdown(currency) {
  const summary = planSummary(state.data.plans);
  const forecast = planForecast(state.data.plans);
  const avgIncome = estimateMonthlyIncome(state.data);
  const liquid = liquidCashTotal(state.data);
  const adjIncome = Math.round(avgIncome * (1 + ui.whatIfIncomePct / 100));
  const yearPlanned = forecast.reduce((s, r) => s + r.total, 0);
  const adjPlanned = Math.round(yearPlanned * (1 + ui.whatIfExpensePct / 100));
  const net12 = adjIncome * 12 - adjPlanned + ui.whatIfOneOff * 100;

  const lines = [
    `# Moneycraft Cashflow & What-If Plan (${todayISO()})`,
    '',
    '## Snapshot',
    `- **Liquid Cash:** ${fmtMoney(liquid, currency)}`,
    `- **Avg Monthly Income (last 3 mo):** ${fmtMoney(avgIncome, currency)}`,
    `- **Overdue Plans:** ${fmtMoney(summary.overdue, currency)} (${summary.overdueCount})`,
    `- **Due Next 30 Days:** ${fmtMoney(summary.next30, currency)} (${summary.next30Count})`,
    `- **12-Month Planned Outflows:** ${fmtMoney(yearPlanned, currency)}`,
    '',
    '## What-If Scenario',
    `- **Income Adjustment:** ${ui.whatIfIncomePct >= 0 ? '+' : ''}${ui.whatIfIncomePct}% (${fmtMoney(adjIncome, currency)}/mo)`,
    `- **Planned Expense Adjustment:** ${ui.whatIfExpensePct >= 0 ? '+' : ''}${ui.whatIfExpensePct}% (${fmtMoney(adjPlanned, currency)}/yr)`,
    `- **One-Time Windfall / Purchase:** ${fmtMoney(ui.whatIfOneOff * 100, currency)}`,
    `- **Projected 12-Month Net Change:** ${net12 >= 0 ? '+' : ''}${fmtMoney(net12, currency)}`,
    `- **Projected Cash in 12 Months:** ${fmtMoney(liquid + net12, currency)}`,
    '',
    '## 12-Month Planned Bills Forecast',
    '| Month | Items | Planned Outflow |',
    '| --- | ---: | ---: |',
    ...forecast.map((r) => `| ${r.label} | ${r.count} | ${fmtMoney(r.total, currency)} |`),
  ];
  download(`moneycraft-plan-${todayISO()}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
}

function whatIfAndChartCard(ctx) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  const forecast = planForecast(state.data.plans);
  const avgIncome = estimateMonthlyIncome(state.data);
  const liquid = liquidCashTotal(state.data);

  const adjMonthlyIncome = Math.round(avgIncome * (1 + ui.whatIfIncomePct / 100));
  const adjForecast = forecast.map((row) => ({
    ...row,
    adjTotal: Math.round(row.total * (1 + ui.whatIfExpensePct / 100)),
  }));
  const yearPlanned = adjForecast.reduce((sum, row) => sum + row.adjTotal, 0);
  const avgMonthlyPlanned = Math.round(yearPlanned / 12);
  const oneOffCents = Math.round(ui.whatIfOneOff * 100);
  const net12 = adjMonthlyIncome * 12 - yearPlanned + oneOffCents;
  const endingCash = liquid + net12;
  const runwayMonths =
    avgMonthlyPlanned > 0 && liquid > 0 ? Math.min(99, Math.round((liquid / avgMonthlyPlanned) * 10) / 10) : null;

  const chart = bars(
    adjForecast.map((r) => r.label.slice(0, 3)),
    [
      { label: 'Est. Income', color: '#4ecb8b', values: adjForecast.map(() => adjMonthlyIncome) },
      { label: 'Planned Outflow', color: '#f0b35b', values: adjForecast.map((r) => r.adjTotal) },
    ],
    { currency, height: 170 },
  );

  const sliderControl = (labelText, valueText, attrs) =>
    el(
      'label',
      { class: 'whatif-slider' },
      el('div', { class: 'whatif-slider-head' }, el('span', {}, labelText), el('strong', { class: 'num' }, valueText)),
      el('input', { type: 'range', ...attrs }),
    );

  return card(
    'Cashflow forecast & What-If simulator',
    el(
      'p',
      { class: 'muted' },
      'Simulate income changes, expense cuts, or a one-time purchase against your next 12 months of planned bills. Nothing here touches your real register.',
    ),
    el(
      'div',
      { class: 'grid cols-4' },
      kpi('Liquid cash now', fmtMoney(liquid, currency), runwayMonths ? `~${runwayMonths} mo planned runway` : 'checking + savings + cash'),
      kpi(
        'Sim. monthly income',
        fmtMoney(adjMonthlyIncome, currency),
        ui.whatIfIncomePct ? `${ui.whatIfIncomePct > 0 ? '+' : ''}${ui.whatIfIncomePct}% vs 3-mo avg` : '3-month average',
      ),
      kpi(
        '12-mo projected net',
        `${net12 >= 0 ? '+' : ''}${fmtMoney(net12, currency)}`,
        'income − planned ± one-off',
        net12 < 0 ? 'danger' : 'ok',
      ),
      kpi(
        'Projected cash (12 mo)',
        fmtMoney(endingCash, currency),
        'estimated ending liquid cash',
        endingCash < 0 ? 'danger' : 'ok',
      ),
    ),
    el(
      'div',
      { class: 'whatif-grid' },
      sliderControl(
        'Monthly income change',
        `${ui.whatIfIncomePct > 0 ? '+' : ''}${ui.whatIfIncomePct}%`,
        {
          min: -50,
          max: 50,
          step: 5,
          value: ui.whatIfIncomePct,
          oninput: (e) => {
            ui.whatIfIncomePct = Number(e.target.value);
            ctx.refresh();
          },
        },
      ),
      sliderControl(
        'Planned expense change',
        `${ui.whatIfExpensePct > 0 ? '+' : ''}${ui.whatIfExpensePct}%`,
        {
          min: -50,
          max: 50,
          step: 5,
          value: ui.whatIfExpensePct,
          oninput: (e) => {
            ui.whatIfExpensePct = Number(e.target.value);
            ctx.refresh();
          },
        },
      ),
      sliderControl(
        'One-time purchase / windfall',
        `${ui.whatIfOneOff > 0 ? '+' : ''}${fmtMoney(oneOffCents, currency)}`,
        {
          min: -10000,
          max: 10000,
          step: 250,
          value: ui.whatIfOneOff,
          oninput: (e) => {
            ui.whatIfOneOff = Number(e.target.value);
            ctx.refresh();
          },
        },
      ),
    ),
    el('div', { class: 'whatif-chart' }, chart),
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Reset scenario',
        () => {
          ui.whatIfIncomePct = 0;
          ui.whatIfExpensePct = 0;
          ui.whatIfOneOff = 0;
          ctx.refresh();
        },
        'ghost',
      ),
      button('Export plan Markdown', () => exportPlanMarkdown(currency), 'ghost'),
    ),
  );
}

function forecastCard() {
  const rows = planForecast(state.data.plans);
  const currency = state.data.accounts[0]?.currency || 'USD';
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return card(
    'Next 12 months',
    table(
      ['Month', 'Planned', 'Total'],
      [
        ...rows.map((row) => [
          row.label,
          String(row.count),
          el('span', { class: 'num' }, fmtMoney(row.total, currency)),
        ]),
        ['Total', '', el('strong', { class: 'num' }, fmtMoney(total, currency))],
      ],
    ),
    el('p', { class: 'muted' }, 'Recurring plans are projected forward; overdue plans count in this month.'),
  );
}

function budgetPlanCard(ctx) {
  const year = todayISO().slice(0, 4);
  const rows = annualBudgetRows(state.data, year);
  const currency = state.data.accounts[0]?.currency || 'USD';
  const totalBudget = rows.reduce((sum, row) => sum + row.budget, 0);
  const totalSpent = rows.reduce((sum, row) => sum + row.spent, 0);
  const totalLeft = totalBudget - totalSpent;

  return card(
    `Annual budget ${year}`,
    rows.length
      ? table(
          ['Category', 'Group', 'Budget', 'Spent', 'Left'],
          [
            ...rows.map((row) => [
              row.name,
              row.group || '—',
              el('span', { class: 'num' }, fmtMoney(row.budget, currency)),
              el('span', { class: 'num' }, fmtMoney(row.spent, currency)),
              el(
                'span',
                { class: `num ${row.budget && row.remaining < 0 ? 'amount-neg' : ''}` },
                row.budget ? fmtMoney(row.remaining, currency) : '—',
              ),
            ]),
            [
              'Total',
              '',
              el('strong', { class: 'num' }, fmtMoney(totalBudget, currency)),
              el('strong', { class: 'num' }, fmtMoney(totalSpent, currency)),
              el('strong', { class: 'num' }, fmtMoney(totalLeft, currency)),
            ],
          ],
        )
      : emptyMessage('No budgets for this year', 'Set monthly budgets in Settings, or add categories from the personal finance pack.'),
    el(
      'div',
      { class: 'row-actions' },
      button('Open monthly budgets', () => ctx.navigate('settings'), 'ghost'),
      button('Tax summary', () => ctx.navigate('reports'), 'ghost'),
    ),
  );
}

export function render(root, ctx) {
  const summary = planSummary(state.data.plans);
  const forecast = planForecast(state.data.plans);
  const yearTotal = forecast.reduce((sum, row) => sum + row.total, 0);
  const currency = state.data.accounts[0]?.currency || 'USD';

  root.append(
    pageHead(
      'Planning',
      button('New planned bill', () => openForm(ctx), 'primary'),
    ),
  );
  if (ui.error) root.append(banner(ui.error, 'danger'));
  if (ui.notice) root.append(banner(ui.notice, 'info'));
  root.append(
    card(
      'What is coming',
      table(
        ['Overdue', 'Due this month', 'Next 30 days', 'Next 12 months'],
        [[
          el('strong', { class: 'num' }, `${fmtMoney(summary.overdue, currency)} (${summary.overdueCount})`),
          el('strong', { class: 'num' }, `${fmtMoney(summary.dueThisMonth, currency)} (${summary.dueCount})`),
          el('strong', { class: 'num' }, `${fmtMoney(summary.next30, currency)} (${summary.next30Count})`),
          el('strong', { class: 'num' }, fmtMoney(yearTotal, currency)),
        ]],
      ),
    ),
  );
  if (ui.draft) root.append(formCard(ctx));
  root.append(whatIfAndChartCard(ctx));
  root.append(plannedCard(ctx));
  const done = completedCard(ctx);
  if (done) root.append(done);
  root.append(forecastCard());
  root.append(budgetPlanCard(ctx));
}

export function commands(ctx) {
  return [
    {
      label: 'Plan',
      items: [
        { label: 'New planned bill', run: () => openForm(ctx) },
        { label: 'Register', run: () => ctx.navigate('transactions') },
        { label: 'Recurring', run: () => ctx.navigate('recurring') },
      ],
    },
    {
      label: 'Reports',
      items: [
        { label: 'Reports and tax', run: () => ctx.navigate('reports') },
        { label: 'Budgets', run: () => ctx.navigate('settings') },
      ],
    },
  ];
}

// Home: the landing page. A configurable set of cards that answers "where does
// the money stand, and what needs a look next?" — every account and its
// balance, the accounts that need attention, this month's numbers, and the
// close, trend, budget, schedule, activity and invoice cards. The layout is
// saved in this browser (see home.js).

import {
  currencyProblem,
  el,
  fmtDate,
  fmtMoney,
  monthKey,
  monthLabel,
  parseMoney,
  todayISO,
  uid,
} from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { bars, donut, meter } from '../charts.js';
import { scheduleSync } from '../sync.js';
import { downloadBackup } from '../backup.js';
import { dueRules } from '../recurring.js';
import * as accounting from '../accounting.js';
import {
  HOME_WIDGETS,
  attentionList,
  loadHomeConfig,
  resetHomeConfig,
  saveHomeConfig,
} from '../home.js';
import { accountTypeClassLabel, accountTypeLabel, isDebtType } from '../accountTypes.js';
import { planDisplayStatus, planSummary } from '../planning.js';
import { buildFinancialInsights } from '../insights.js';
import { TEST_DATA_URL, importTestData } from '../testdata.js';
import { accountFields, accountProblem, accountRow } from '../accountForm.js';
import {
  CONNECTION_MODES,
  getConnection,
  normalizeUrl,
  probeBase,
  saveConnection,
} from '../connection.js';
import {
  banner,
  button,
  card,
  chip,
  emptyMessage,
  field,
  input,
  kpi,
  pageHead,
  select,
  table,
} from '../ui.js';

const MODE_HINTS = {
  auto: 'Uses the server that served this page. With none, everything stays in this browser.',
  server: 'Talks to a Moneycraft server you name, so MariaDB holds the data and other devices see it.',
  local: 'No network at all. Data lives in this browser; a server can be connected later.',
};

// Survives re-renders, so nothing typed here is lost when the view repaints.
const setup = {
  // A create is in flight: a second click must not make two first accounts.
  saving: false,
  mode: null,
  serverUrl: '',
  test: null,
  name: '',
  code: '',
  type: 'checking',
  currency: 'USD',
  openingBalance: 0,
  overdraftLimit: 0,
  error: '',
};

const ui = { customising: false };

const WIDGETS = {
  accounts: accountsCard,
  attention: attentionCard,
  month: monthCard,
  close: closeCard,
  charts: chartsCard,
  budgets: budgetsCard,
  scheduled: scheduledCard,
  recent: recentCard,
  invoices: invoicesCard,
};

export function render(root, ctx) {
  const { data } = state;

  if (!data.accounts.length) {
    root.append(peachtreeNavCenter(ctx));
    root.append(setupPanel(ctx));
    return;
  }

  const config = loadHomeConfig();

  root.append(
    pageHead(
      'Overview',
      button(
        ui.customising ? 'Done' : 'Customise',
        () => {
          ui.customising = !ui.customising;
          ctx.refresh();
        },
        ui.customising ? 'primary' : 'ghost',
      ),
      button('Reports', () => ctx.navigate('reports'), 'ghost'),
    ),
  );
  root.append(mintHeroStrip(ctx));
  root.append(insightsCard(ctx));
  root.append(peachtreeNavCenter(ctx));
  root.append(
    el(
      'div',
      { class: 'row-actions' },
      button('+ New transaction', () => ctx.navigate('transactions?new=1'), 'primary'),
      button('New invoice', () => ctx.navigate('invoices?new=1'), 'ghost'),
      button('Pay / plan bills', () => ctx.navigate('planning'), 'ghost'),
      button('Import statement', () => ctx.navigate('import'), 'ghost'),
      el('span', { class: 'muted' }, `Balances as of ${fmtDate(todayISO())}`),
    ),
  );

  for (const id of config.order) {
    if (config.hidden.includes(id)) continue;
    const widget = WIDGETS[id];
    const node = widget ? widget(ctx) : null;
    if (node) root.append(node);
  }

  if (ui.customising) root.append(customiseCard(ctx, config));
}

/* ------------------------------------------- Mint Hero & Peachtree Hub */

function mintHeroStrip(ctx) {
  const data = state.data;
  const activeAccounts = data.accounts.filter((a) => !a.deleted && !a.archived);
  const currency = activeAccounts[0]?.currency || 'USD';
  let assets = 0;
  let debts = 0;
  let cash = 0;
  for (const acc of activeAccounts) {
    const bal = model.accountBalance(acc, data.transactions);
    if (isDebtType(acc.type) || bal < 0) {
      debts += Math.abs(Math.min(0, bal));
    } else {
      assets += bal;
      if (!acc.type || ['checking', 'savings', 'cash', 'wallet', 'bank'].includes(acc.type)) {
        cash += bal;
      }
    }
  }
  const netWorth = assets - debts;
  const month = monthKey(todayISO());
  const monthRows = model.inMonth(data.transactions, month);
  const income = model.incomeOf(monthRows);
  const expenses = model.expenseOf(monthRows);
  const netFlow = income - expenses;
  const savingsRate = income > 0 ? Math.round((netFlow / income) * 100) : null;
  const plans = planSummary(data.plans || []);

  const heroTile = (tone, label, value, sub, onClick) =>
    el(
      'button',
      {
        type: 'button',
        class: `mint-tile mint-tile-${tone}`,
        onclick: onClick,
      },
      el('span', { class: 'mint-tile-label' }, label),
      el('strong', { class: 'mint-tile-val num' }, value),
      el('span', { class: 'mint-tile-sub' }, sub),
    );

  return el(
    'section',
    { class: 'mint-hero', 'aria-label': 'Financial overview' },
    heroTile(
      netWorth < 0 ? 'coral' : 'emerald',
      'NET WORTH',
      fmtMoney(netWorth, currency),
      `Assets ${fmtMoney(assets, currency)} · Debts ${fmtMoney(debts, currency)}`,
      () => ctx.navigate('reports'),
    ),
    heroTile(
      'blue',
      'CASH AVAILABLE',
      fmtMoney(cash, currency),
      `${activeAccounts.length} active account${activeAccounts.length === 1 ? '' : 's'}`,
      () => ctx.navigate('transactions'),
    ),
    heroTile(
      netFlow < 0 ? 'amber' : 'emerald',
      `${monthLabel(month).toUpperCase()} CASH FLOW`,
      `${netFlow >= 0 ? '+' : ''}${fmtMoney(netFlow, currency)}`,
      `In ${fmtMoney(income, currency)} · Out ${fmtMoney(expenses, currency)}${
        savingsRate !== null ? ` · ${savingsRate}% saved` : ''
      }`,
      () => ctx.navigate('reports'),
    ),
    heroTile(
      plans.overdueCount > 0 ? 'coral' : 'gold',
      'BILLS DUE (30 DAYS)',
      fmtMoney(plans.next30, currency),
      plans.overdueCount > 0
        ? `${plans.overdueCount} overdue · ${plans.next30Count} upcoming`
        : `${plans.next30Count} planned bill${plans.next30Count === 1 ? '' : 's'}`,
      () => ctx.navigate('planning'),
    ),
  );
}

function insightsCard(ctx) {
  const items = buildFinancialInsights(state.data);
  if (!items.length) return null;
  return card(
    'Smart Financial Insights (Mint & Monarch Pulse)',
    el(
      'div',
      { class: 'insights-grid' },
      ...items.map((item) =>
        el(
          'div',
          { class: `insight-item insight-${item.tone}` },
          el('div', { class: 'insight-head' }, el('span', {}, item.icon), el('strong', {}, item.title)),
          el('p', { class: 'muted insight-detail' }, item.detail),
          button(item.cta, () => ctx.navigate(item.route), 'ghost'),
        ),
      ),
    ),
  );
}

function peachtreeNavCenter(ctx) {
  const step = (ico, title, sub, route) =>
    el(
      'button',
      { type: 'button', class: 'pt-node', onclick: () => ctx.navigate(route) },
      el('span', { class: 'pt-node-ico' }, ico),
      el('span', { class: 'pt-node-txt' }, el('strong', {}, title), el('small', {}, sub)),
    );
  const arrow = () => el('span', { class: 'pt-arrow', 'aria-hidden': 'true' }, '→');

  const lane = (badge, tone, nodes) =>
    el(
      'div',
      { class: `pt-lane pt-lane-${tone}` },
      el('div', { class: 'pt-lane-label' }, badge),
      el(
        'div',
        { class: 'pt-lane-flow' },
        ...nodes.flatMap((n, i) => (i ? [arrow(), n] : [n])),
      ),
    );

  return el(
    'details',
    { class: 'card peachtree-hub', open: true },
    el(
      'summary',
      { class: 'pt-hub-head' },
      el('strong', {}, 'Accounting & Money Navigation Center'),
      el('span', { class: 'muted' }, 'Peachtree workflow map · click any step to jump straight in'),
    ),
    el(
      'div',
      { class: 'pt-lanes' },
      lane('Customers & Sales', 'emerald', [
        step('📝', 'Estimates', 'Quotes & bids', 'estimates'),
        step('📄', 'Invoices', 'Bill customers', 'invoices'),
        step('🛒', 'POS / Till', 'Counter sales', 'pos'),
        step('📊', 'P&L & Aging', 'Receivables', 'reports'),
      ]),
      lane('Vendors & Expenses', 'gold', [
        step('🧾', 'Vendor Bills', 'Accounts payable', 'bills'),
        step('📷', 'Scan Receipt', 'Attach & OCR', 'scan'),
        step('📒', 'Checkbook', 'Register & splits', 'transactions'),
        step('✓', 'Reconcile', 'Match bank', 'transactions?reconcile=1'),
      ]),
      lane('Banking & Mint Planning', 'blue', [
        step('📥', 'Import CSV', 'Bank statements', 'import'),
        step('🎯', 'Budgets', 'Monthly limits', 'settings'),
        step('📅', 'What-If Plan', '12-mo cashflow', 'planning'),
        step('🏛', 'Tax & Net Worth', 'Year-end close', 'reports'),
      ]),
    ),
  );
}

/* -------------------------------------------------------------- widgets */

function accountsCard(ctx) {
  const accounts = [...state.data.accounts]
    .filter((account) => !account.deleted)
    .sort(
      (a, b) =>
        Number(Boolean(a.archived)) - Number(Boolean(b.archived)) ||
        String(a.name).localeCompare(String(b.name)),
    );
  if (!accounts.length) {
    return card(
      'Account snapshot',
      emptyMessage('No accounts yet.', 'Add an account', () => ctx.navigate('settings')),
    );
  }

  const totals = new Map();
  for (const account of accounts) {
    if (account.archived) continue;
    const currency = account.currency || 'USD';
    totals.set(
      currency,
      (totals.get(currency) || 0) + model.accountBalance(account, state.data.transactions),
    );
  }
  const totalText =
    [...totals.entries()].map(([currency, value]) => fmtMoney(value, currency)).join(' · ') || '—';
  const active = accounts.filter((account) => !account.archived).length;
  const archived = accounts.length - active;

  return card(
    'Account snapshot',
    el(
      'p',
      { class: 'muted' },
      `Total ${totalText} across ${active} account${active === 1 ? '' : 's'}${
        archived ? ` · ${archived} archived` : ''
      }. Balances include everything cleared and uncleared.`,
    ),
    table(
      ['Account', 'Type', 'Balance', 'Last reconciled', ''],
      accounts.map((account) => {
        const currency = account.currency || 'USD';
        const balance = model.accountBalance(account, state.data.transactions);
        return [
          el(
            'div',
            {},
            el('a', { href: `#/account?account=${account.id}` }, account.name),
            account.archived ? chip('Archived') : null,
            el('div', { class: 'muted' }, account.code ? `Code ${account.code}` : ''),
          ),
          `${accountTypeLabel(account.type)} · ${accountTypeClassLabel(account.type)} · ${currency}`,
          el(
            'span',
            { class: `num ${balance < 0 ? 'amount-neg' : ''}` },
            fmtMoney(balance, currency),
          ),
          account.reconciledThrough
            ? fmtDate(account.reconciledThrough)
            : el('span', { class: 'muted' }, 'Never'),
          button(
            'Reconcile',
            () => ctx.navigate(`transactions?reconcile=1&account=${account.id}`),
            'ghost',
          ),
        ];
      }),
    ),
  );
}

function attentionCard(ctx) {
  const rows = attentionList(state.data);

  if (!rows.length) {
    return card(
      'Needs attention',
      banner(
        'Nothing needs attention: no account is overdrawn, behind on reconciliation or holding old uncleared rows.',
        'info',
      ),
      el(
        'div',
        { class: 'row-actions' },
        button('Open reports', () => ctx.navigate('reports'), 'ghost'),
      ),
    );
  }

  return card(
    'Needs attention',
    el(
      'p',
      { class: 'muted' },
      'The five accounts to look at first, worst first. Open the register for the rows, or reconcile the account against its statement.',
    ),
    table(
      ['Account', 'Balance', 'Why', ''],
      rows.map((row) => [
        el(
          'div',
          {},
          el('strong', {}, row.account.name),
          el(
            'div',
            { class: 'muted' },
            `${accountTypeLabel(row.account.type)} · ${accountTypeClassLabel(row.account.type)} · ${row.currency}`,
          ),
        ),
        el(
          'span',
          { class: `num ${row.balance < 0 ? 'amount-neg' : ''}` },
          fmtMoney(row.balance, row.currency),
        ),
        el(
          'div',
          { class: 'row-actions' },
          ...row.reasons.map((reason) => chip(reason.text, reason.tone)),
        ),
        el(
          'div',
          { class: 'row-actions' },
          button(
            'Register',
            () => ctx.navigate(`transactions?account=${row.account.id}`),
            'ghost',
          ),
          row.reasons.some((reason) => /reconcil/i.test(reason.text))
            ? button(
                'Reconcile',
                () => ctx.navigate(`transactions?reconcile=1&account=${row.account.id}`),
                'ghost',
              )
            : null,
        ),
      ]),
    ),
  );
}

function monthCard() {
  const data = state.data;
  const currency = data.accounts[0]?.currency || 'USD';
  const month = monthKey(todayISO());
  const monthRows = model.inMonth(data.transactions, month);
  const income = model.incomeOf(monthRows);
  const expenses = model.expenseOf(monthRows);

  const openInvoices = data.invoices
    .map((invoice) => ({
      invoice,
      totals: model.invoiceTotals(invoice, data.invoiceLines, data.payments),
    }))
    .map((row) => ({
      ...row,
      state: model.invoiceState(
        row.invoice,
        row.totals,
        model.refundState(row.invoice, data.invoiceLines),
      ),
    }))
    .filter(
      (row) => !['paid', 'void', 'draft', 'refunded', 'partrefund', 'credit'].includes(row.state.key),
    );
  const outstanding = openInvoices.reduce((total, row) => total + Math.max(row.totals.due, 0), 0);

  const openBills = data.bills
    .map((bill) => ({ bill, totals: model.billTotals(bill, data.billLines, data.billPayments) }))
    .map((row) => ({ ...row, state: model.billState(row.bill, row.totals) }))
    .filter((row) => !['draft', 'void', 'paid'].includes(row.state.key));
  const payable = openBills.reduce((total, row) => total + Math.max(row.totals.due, 0), 0);
  // Credit held with vendors can pay those bills, so the KPI shows what is
  // really left to send rather than the gross payable.
  const supplierCredit = model
    .supplierCredits(data)
    .reduce((total, row) => total + row.remaining, 0);
  const payableNet = Math.max(0, payable - supplierCredit);

  return el(
    'div',
    { class: 'grid cols-4' },
    kpi(
      'Total balance',
      fmtMoney(model.totalBalance(data.accounts, data.transactions), currency),
      `${data.accounts.filter((account) => !account.archived).length} accounts`,
    ),
    kpi('Income this month', fmtMoney(income, currency), monthLabel(month), 'ok'),
    kpi('Spending this month', fmtMoney(expenses, currency), monthLabel(month)),
    kpi(
      'Profit this month',
      fmtMoney(income - expenses, currency),
      income - expenses < 0 ? 'Spending is ahead' : 'Income less spending',
      income - expenses < 0 ? 'warn' : 'ok',
    ),
    kpi('Owed to you', fmtMoney(outstanding, currency), `${openInvoices.length} open invoices`, outstanding ? 'warn' : ''),
    kpi(
      'You owe',
      fmtMoney(payableNet, currency),
      supplierCredit
        ? `${openBills.length} open bills · ${fmtMoney(supplierCredit, currency)} credit held`
        : `${openBills.length} open bills`,
      payableNet ? 'warn' : '',
    ),
  );
}

function closeCard(ctx) {
  const data = state.data;
  const close = accounting.closeChecklist(data, todayISO());

  return card(
    'Month-end close',
    close.top.length
      ? table(
          ['Check', 'Status', 'What to do'],
          close.top.map((item) => [
            item.label,
            chip(
              item.status,
              item.severity === 'danger' ? 'danger' : item.severity === 'warn' ? 'warn' : 'info',
            ),
            item.detail,
          ]),
        )
      : el(
          'p',
          { class: 'muted' },
          'No close issues found. Bank rows, drafts, overdue invoices, categories, stock and reconciliations all look clear.',
        ),
    el(
      'div',
      { class: 'row-actions' },
      button('Open reports', () => ctx.navigate('reports'), 'primary'),
      close.issues.length > close.top.length
        ? el('span', { class: 'muted' }, `${close.issues.length - close.top.length} more issues in Reports`)
        : null,
    ),
  );
}

function chartsCard() {
  const data = state.data;
  const currency = data.accounts[0]?.currency || 'USD';
  const month = monthKey(todayISO());
  const spend = model.spendingByCategory(model.inMonth(data.transactions, month), data.categories);
  const trend = model.monthlyTotals(data.transactions, 6);

  return el(
    'div',
    { class: 'grid cols-2' },
    card(`Spending by category · ${monthLabel(month)}`, donut(spend, { currency })),
    card(
      'Last six months',
      bars(
        trend.map((row) => row.month),
        [
          { label: 'Income', color: '#4ecb8b', values: trend.map((row) => row.income) },
          { label: 'Spending', color: '#6aa9ff', values: trend.map((row) => row.expense) },
        ],
        { currency },
      ),
    ),
  );
}

function budgetsCard(ctx) {
  const data = state.data;
  const currency = data.accounts[0]?.currency || 'USD';
  const month = monthKey(todayISO());
  const budgets = model.budgetProgress(data.budgets, data.transactions, data.categories, month);
  const shown = budgets.filter((row) => row.amount || row.carry).slice(0, 8);
  if (!shown.length) return null;

  return card(
    `Mint Budgets · ${monthLabel(month)}`,
    el(
      'div',
      { class: 'mint-budgets' },
      ...shown.map((row) => {
        const limit = row.available || row.amount || 0;
        const pct = limit > 0 ? Math.min(100, Math.round((row.spent / limit) * 100)) : 0;
        const tone = row.ratio > 1 ? 'coral' : row.ratio > 0.78 ? 'amber' : 'emerald';
        const statusText =
          row.remaining < 0
            ? `${fmtMoney(Math.abs(row.remaining), currency)} over`
            : `${fmtMoney(row.remaining, currency)} left`;
        return el(
          'div',
          { class: 'mint-budget-row' },
          el(
            'div',
            { class: 'mint-budget-head' },
            el('strong', {}, row.category?.name || 'Deleted category'),
            el(
              'span',
              { class: 'muted num' },
              `${fmtMoney(row.spent, currency)} of ${fmtMoney(limit, currency)}`,
            ),
            el(
              'strong',
              { class: `mint-budget-rem num mint-tone-${tone}` },
              statusText,
            ),
          ),
          el(
            'div',
            { class: 'mint-budget-track' },
            el('div', { class: `mint-budget-fill mint-fill-${tone}`, style: { width: `${pct}%` } }),
          ),
        );
      }),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Edit budgets', () => ctx.navigate('settings'), 'ghost'),
      button('Annual budget & What-If', () => ctx.navigate('planning'), 'ghost'),
    ),
  );
}

function scheduledCard(ctx) {
  const data = state.data;
  const currency = data.accounts[0]?.currency || 'USD';
  const today = todayISO();

  const planned = (data.plans || [])
    .filter((p) => !p.deleted && p.status === 'planned')
    .map((p) => ({
      kind: 'Bill',
      label: p.name,
      sub: p.payee || p.frequency || '',
      date: String(p.dueDate || '').slice(0, 10),
      amount: -Math.abs(Number(p.amount) || 0),
      status: planDisplayStatus(p),
      route: 'planning',
    }));

  const dueScheduled = dueRules(data.recurring || [], today).map((r) => ({
    kind: 'Scheduled',
    label: r.payee || 'Recurring entry',
    sub: r.frequency || '',
    date: String(r.nextDate || '').slice(0, 10),
    amount: Number(r.amount) || 0,
    status: 'due',
    route: 'recurring',
  }));

  const combined = [...planned, ...dueScheduled]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);

  return card(
    `Upcoming Bills & Scheduled Events${combined.length ? ` · ${combined.length}` : ''}`,
    combined.length
      ? table(
          ['Bill / Event', 'Due Date', 'Status', 'Amount'],
          combined.map((item) => [
            el('div', {}, el('strong', {}, item.label), item.sub ? el('div', { class: 'muted' }, item.sub) : null),
            fmtDate(item.date),
            chip(
              item.status === 'overdue' ? 'Overdue' : item.status === 'due' ? 'Due now' : 'Upcoming',
              item.status === 'overdue' ? 'danger' : item.status === 'due' ? 'warn' : 'info',
            ),
            el(
              'span',
              { class: `num ${item.amount > 0 ? 'amount-pos' : ''}` },
              fmtMoney(item.amount, currency),
            ),
          ]),
        )
      : emptyMessage('No upcoming bills scheduled yet.', '+ Add Rent, Car, Phone, Internet…', () => ctx.navigate('planning')),
    el(
      'div',
      { class: 'row-actions' },
      button('Bills & Calendar', () => ctx.navigate('planning'), 'primary'),
      button('Recurring rules', () => ctx.navigate('recurring'), 'ghost'),
    ),
  );
}

function recentCard(ctx) {
  const data = state.data;
  const currency = data.accounts[0]?.currency || 'USD';
  const recent = data.transactions
    .filter((tx) => !tx.deleted)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 6);

  return card(
    'Recent activity',
    recent.length
      ? table(
          ['Date', 'Payee', 'Category', 'Account', 'Amount'],
          recent.map((tx) => [
            fmtDate(tx.date),
            tx.payee || '—',
            tx.transferId ? 'Transfer' : state.categoryName(tx.categoryId),
            state.accountLabel(tx.accountId),
            el(
              'span',
              { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` },
              fmtMoney(tx.amount, currency),
            ),
          ]),
        )
      : emptyMessage('No transactions yet.', 'Open the register', () => ctx.navigate('transactions')),
    el(
      'div',
      { class: 'row-actions' },
      button('Open register', () => ctx.navigate('transactions'), 'ghost'),
    ),
  );
}

function invoicesCard(ctx) {
  const data = state.data;
  const currency = data.accounts[0]?.currency || 'USD';
  const openInvoices = data.invoices
    .map((invoice) => ({
      invoice,
      totals: model.invoiceTotals(invoice, data.invoiceLines, data.payments),
    }))
    .map((row) => ({
      ...row,
      state: model.invoiceState(
        row.invoice,
        row.totals,
        model.refundState(row.invoice, data.invoiceLines),
      ),
    }))
    .filter(
      (row) => !['paid', 'void', 'draft', 'refunded', 'partrefund', 'credit'].includes(row.state.key),
    );
  if (!openInvoices.length) return null;

  return card(
    'Invoices waiting for payment',
    table(
      ['Number', 'Client', 'Due', 'Status', 'Outstanding'],
      openInvoices.slice(0, 6).map((row) => [
        row.invoice.number,
        state.clientName(row.invoice.clientId) || '—',
        fmtDate(row.invoice.dueDate),
        chip(row.state.label, row.state.tone),
        el('span', { class: 'num' }, fmtMoney(row.totals.due, currency)),
      ]),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Open invoices', () => ctx.navigate('invoices'), 'ghost'),
    ),
  );
}

/* ------------------------------------------------------------ customise */

function move(ctx, config, index, delta) {
  const order = [...config.order];
  const at = index + delta;
  if (at < 0 || at >= order.length) return;
  [order[index], order[at]] = [order[at], order[index]];
  saveHomeConfig({ order, hidden: config.hidden });
  ctx.refresh();
}

function customiseCard(ctx, config) {
  const rows = config.order.map((id, index) => {
    const widget = HOME_WIDGETS.find((row) => row.id === id) || { title: id, description: '' };
    const hidden = config.hidden.includes(id);
    return el(
      'div',
      { class: 'home-widget-row' },
      el(
        'label',
        { class: 'home-widget-toggle' },
        el('input', {
          type: 'checkbox',
          checked: !hidden,
          onchange: (event) => {
            const hiddenNow = new Set(config.hidden);
            if (event.target.checked) hiddenNow.delete(id);
            else hiddenNow.add(id);
            saveHomeConfig({ order: config.order, hidden: [...hiddenNow] });
            ctx.refresh();
          },
        }),
        el(
          'span',
          {},
          el('strong', {}, widget.title),
          el('small', { class: 'muted' }, widget.description),
        ),
      ),
      el(
        'div',
        { class: 'row-actions' },
        button('↑', () => move(ctx, config, index, -1), 'ghost'),
        button('↓', () => move(ctx, config, index, 1), 'ghost'),
      ),
    );
  });

  return card(
    'Customise home',
    el(
      'p',
      { class: 'muted' },
      'Choose what appears on Home and in what order. The layout is saved in this browser only.',
    ),
    el('div', { class: 'home-widgets' }, ...rows),
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Reset to defaults',
        () => {
          resetHomeConfig();
          ctx.refresh();
        },
        'ghost',
      ),
      button(
        'Done',
        () => {
          ui.customising = false;
          ctx.refresh();
        },
        'primary',
      ),
    ),
  );
}

/* ---------------------------------------------------------- first run */

function setupPanel(ctx) {
  if (!setup.mode) {
    const connection = getConnection();
    setup.mode = connection.mode;
    setup.serverUrl = connection.serverUrl;
  }

  return card(
    'Set up Moneycraft',
    el('p', { class: 'muted' }, 'Two things, then you are in. Both can be changed later in Settings.'),
    setup.error ? banner(setup.error, 'danger') : null,
    el(
      'div',
      { class: 'grid cols-2' },
      el(
        'div',
        { class: 'setup-block' },
        el('h3', {}, '1 · Where should the data live?'),
        field(
          'Mode',
          select(CONNECTION_MODES, setup.mode, (value) => {
            setup.mode = value;
            setup.test = null;
            ctx.refresh();
          }),
        ),
        setup.mode === 'server'
          ? field(
              'Server address',
              input({
                value: setup.serverUrl,
                placeholder: '192.168.1.20:3000',
                oninput: (event) => (setup.serverUrl = event.target.value),
              }),
              'http:// is added if you leave it out.',
            )
          : null,
        setup.mode === 'server'
          ? el(
              'div',
              { class: 'row-actions' },
              button('Test connection', async () => {
                const result = await probeBase(normalizeUrl(setup.serverUrl));
                setup.test = { ok: result.ok, error: result.error, database: result.database };
                ctx.refresh();
              }),
            )
          : null,
        setup.test
          ? banner(
              setup.test.ok
                ? `Connected${setup.test.database ? ` to “${setup.test.database}”` : ''}.`
                : `Not connected: ${setup.test.error}`,
              setup.test.ok ? 'info' : 'warn',
            )
          : null,
        el('p', { class: 'muted' }, MODE_HINTS[setup.mode]),
      ),
      el(
        'div',
        { class: 'setup-block' },
        el('h3', {}, '2 · Your first account'),
        // The same form Settings uses: name, code, type, currency, opening
        // balance and overdraft, with one rule for the liability sign.
        el(
          'div',
          { class: 'form-grid setup-grid' },
          ...accountFields(setup, { currency: setup.currency, onRefresh: () => ctx.refresh() }),
        ),
      ),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Create account', () => void createAccount(ctx), 'primary'),
      button('Load sample company (preview Mint & Peachtree)', () => void loadDemoBooks(ctx), 'ghost'),
    ),
  );
}

async function loadDemoBooks(ctx) {
  if (setup.saving) return;
  setup.saving = true;
  try {
    const res = await fetch(TEST_DATA_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not load sample data (HTTP ${res.status})`);
    const text = await res.text();
    await importTestData(text);
    scheduleSync();
    ctx.refresh();
  } catch (err) {
    setup.error = err.message;
    ctx.refresh();
  } finally {
    setup.saving = false;
  }
}

async function createAccount(ctx) {
  const problem = accountProblem(setup);
  if (problem) {
    setup.error = problem;
    ctx.refresh();
    return;
  }

  if (setup.saving) return;
  setup.saving = true;
  saveConnection({ mode: setup.mode, serverUrl: normalizeUrl(setup.serverUrl) });
  try {
    await state.commit('account', accountRow(setup), 'create');
  } finally {
    setup.saving = false;
  }

  setup.error = '';
  scheduleSync();
  ctx.refresh();
}

/* ------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Create',
      items: [
        { label: 'New transaction', run: () => ctx.navigate('transactions?new=1') },
        { label: 'New invoice', run: () => ctx.navigate('invoices?new=1') },
        { label: 'New bill', run: () => ctx.navigate('bills?new=1') },
        { label: 'New estimate', run: () => ctx.navigate('estimates?new=1') },
        { label: 'Import statement', run: () => ctx.navigate('import') },
      ],
    },
    {
      label: 'Home',
      items: [
        {
          label: ui.customising ? 'Finish customising' : 'Customise',
          run: () => {
            ui.customising = !ui.customising;
            ctx.refresh();
          },
        },
        { label: 'Reports', run: () => ctx.navigate('reports') },
        { label: 'Search', run: () => ctx.navigate('search') },
        { label: 'Starting balances', run: () => ctx.navigate('opening') },
      ],
    },
    {
      label: 'Data',
      items: [
        { label: 'Download backup', run: () => downloadBackup() },
        { label: 'Scheduled items', run: () => ctx.navigate('recurring') },
        { label: 'Recently deleted', run: () => ctx.navigate('trash') },
      ],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

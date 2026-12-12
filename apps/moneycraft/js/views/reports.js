// Reports: the period control, four detail reports and the period summaries.
// The cards themselves live in ./reports/ so this file only wires them up.
//
// Every figure comes from model.profitAndLoss, so the page, the CSV and the
// browser self-test all agree on the arithmetic.

import { csvMoney, download, fmtMoney, toCsv, todayISO } from '../lib.js';
import * as accounting from '../accounting.js';
import * as model from '../model.js';
import { planSummary } from '../planning.js';
import * as state from '../state.js';
import { button, pageHead } from '../ui.js';
import { currentRange, periodCard } from './reports/controls.js';
import { statementCard } from './reports/statement.js';
import { reconciliationCard } from './reports/reconciliation.js';
import { categoryCard } from './reports/categories.js';
import { chartCard } from './reports/chart.js';
import { chequeCard } from './reports/cheques.js';
import { summaryCards } from './reports/summary.js';
import { managementCards } from './reports/management.js';
import { netWorthCard } from './reports/networth.js';
import { taxCard } from './reports/tax.js';
import { doubleEntryCards } from './reports/doubleentry.js';
import { sankeyCard } from './reports/sankey.js';
import { taxPacketCard } from './reports/taxpacket.js';

export function render(root, ctx) {
  const { data } = state;
  const currency = data.accounts[0]?.currency || 'USD';
  const range = currentRange();
  const pl = model.profitAndLoss(data.transactions, data.categories, range);

  root.append(
    pageHead(
      'Reports',
      button('Print', () => printReport(), 'primary'),
      button('Export P&L CSV', () => exportCsv(pl), 'ghost'),
      button('Executive Markdown', () => exportExecutiveMarkdown(pl, currency), 'ghost'),
    ),
  );

  // One period control for every report below it.
  root.append(periodCard(ctx));
  root.append(sankeyCard(pl, currency));

  // Detail reports come before the summaries: they answer "what happened on
  // this account, at this reconciliation, in this category, on this cheque".
  const statement = statementCard(ctx, currency);
  if (statement) root.append(statement);
  const recon = reconciliationCard(ctx, currency);
  if (recon) root.append(recon);
  root.append(categoryCard(ctx, currency, range));
  root.append(chartCard(ctx, currency, range));
  root.append(chequeCard(ctx, currency, range));

  summaryCards(root, ctx, currency, range);
  root.append(taxCard(ctx, currency, range));
  root.append(taxPacketCard(ctx, pl, currency, range));
  managementCards(root, ctx, currency, range);
  netWorthCard(root, ctx, currency);
  doubleEntryCards(root, currency, range);
}

function exportCsv(pl) {
  const rows = [['type', 'category', 'amount']];
  for (const row of pl.income) rows.push(['income', row.label, csvMoney(row.amount)]);
  for (const row of pl.expenses) rows.push(['expense', row.label, csvMoney(row.amount)]);
  // Totals carry their own type so a SUM over the amount column does not count
  // the detail rows twice.
  rows.push(['total', 'Total income', csvMoney(pl.totalIncome)]);
  rows.push(['total', 'Total expenses', csvMoney(pl.totalExpenses)]);
  rows.push(['net', 'Net profit', csvMoney(pl.net)]);
  download(
    `moneycraft-profit-loss-${pl.from}-to-${pl.to}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}


function exportExecutiveMarkdown(pl, currency) {
  const { data } = state;
  const trend = accounting.netWorthTrend(data, { months: 12 });
  const plans = planSummary(data.plans || []);
  const activeAccounts = (data.accounts || []).filter((a) => !a.deleted && !a.archived);
  const topExpenses = [...pl.expenses].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 8);

  const lines = [
    `# Moneycraft Executive Report (${pl.from} → ${pl.to})`,
    `Generated: ${todayISO()}`,
    '',
    '## Profit & Loss Summary',
    `- **Total Income:** ${fmtMoney(pl.totalIncome, currency)}`,
    `- **Total Expenses:** ${fmtMoney(pl.totalExpenses, currency)}`,
    `- **Net Profit / Surplus:** ${pl.net >= 0 ? '+' : ''}${fmtMoney(pl.net, currency)}`,
    `- **Current Net Worth:** ${fmtMoney(trend.current, currency)} (12-mo change: ${trend.change >= 0 ? '+' : ''}${fmtMoney(trend.change, currency)})`,
    `- **Upcoming Planned Bills (30 days):** ${fmtMoney(plans.next30, currency)} (${plans.next30Count} items)`,
    '',
    '## Account Balances',
    '| Account | Type | Balance |',
    '| --- | --- | ---: |',
    ...activeAccounts.map((acc) => {
      const bal = model.accountBalance(acc, data.transactions);
      return `| ${acc.name} | ${acc.type || 'account'} | ${fmtMoney(bal, acc.currency || currency)} |`;
    }),
    '',
    '## Top Expense Categories',
    '| Category | Amount |',
    '| --- | ---: |',
    ...(topExpenses.length
      ? topExpenses.map((row) => `| ${row.label} | ${fmtMoney(row.amount, currency)} |`)
      : ['| None recorded | — |']),
  ];

  download(
    `moneycraft-executive-${pl.from}-to-${pl.to}.md`,
    lines.join('\n'),
    'text/markdown;charset=utf-8',
  );
}

function printReport() {
  document.body.dataset.print = 'report';
  const cleanup = () => {
    delete document.body.dataset.print;
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1000);
}


/* ------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Report',
      items: [
        { label: 'Print', run: () => printReport() },
        {
          label: 'Export CSV',
          run: () => {
            const range = currentRange();
            exportCsv(model.profitAndLoss(state.data.transactions, state.data.categories, range));
          },
        },
        {
          label: 'Executive Markdown',
          run: () => {
            const range = currentRange();
            const currency = state.data.accounts[0]?.currency || 'USD';
            exportExecutiveMarkdown(
              model.profitAndLoss(state.data.transactions, state.data.categories, range),
              currency,
            );
          },
        },
      ],
    },
    {
      label: 'Records',
      items: [{ label: 'Register', run: () => ctx.navigate('transactions') }],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}


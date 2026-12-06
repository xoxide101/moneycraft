// The period summaries: profit and loss, sales tax, projects and aging.

import { csvMoney, download, el, fmtDate, fmtMoney, toCsv, todayISO } from '../../lib.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { button, card, kpi, table } from '../../ui.js';
import { agingCard } from './aging.js';

export function summaryCards(root, ctx, currency, range) {
  const { data } = state;
  const pl = model.profitAndLoss(data.transactions, data.categories, range);

  root.append(
    el(
      'div',
      { class: 'grid cols-3' },
      kpi('Income', fmtMoney(pl.totalIncome, currency), 'money in', 'ok'),
      kpi('Expenses', fmtMoney(pl.totalExpenses, currency), 'money out'),
      kpi(
        'Net profit',
        fmtMoney(pl.net, currency),
        pl.net >= 0 ? 'in the black' : 'loss for the period',
        pl.net >= 0 ? 'ok' : 'danger',
      ),
    ),
  );

  root.append(
    card(
      `Profit & loss · ${fmtDate(pl.from)} → ${fmtDate(pl.to)}`,
      el(
        'p',
        { class: 'muted' },
        `${pl.count} transaction${pl.count === 1 ? '' : 's'} in the register. Draft and void invoices are not counted here; only posted transactions are.`,
      ),
      plTable('Income', pl.income, 'Total income', pl.totalIncome, currency),
      plTable('Expenses', pl.expenses, 'Total expenses', pl.totalExpenses, currency),
      el(
        'div',
        { class: 'pl-net' },
        el('strong', {}, 'Net profit'),
        el(
          'strong',
          { class: `num ${pl.net < 0 ? 'amount-neg' : 'amount-pos'}` },
          fmtMoney(pl.net, currency),
        ),
      ),
    ),
  );

  const tax = model.invoiceTaxSummary(data.invoices, data.invoiceLines, range);
  const projects = model.projectProfitability(data.projects, data);

  root.append(
    card(
      `Sales tax · ${fmtDate(tax.from)} → ${fmtDate(tax.to)}`,
      el(
        'p',
        { class: 'muted' },
        'Tax charged on invoices issued in the period, grouped by rate. Draft and void invoices are excluded.',
      ),
      tax.count
        ? table(
            ['Rate', 'Invoices', 'Net', 'Tax', 'Gross'],
            [
              ...tax.rates.map((row) => [
                row.taxBp ? `${(row.taxBp / 100).toFixed(2)}%` : 'No tax',
                el('span', { class: 'num' }, String(row.count)),
                el('span', { class: 'num' }, fmtMoney(row.subtotal, currency)),
                el('span', { class: 'num' }, fmtMoney(row.tax, currency)),
                el('span', { class: 'num' }, fmtMoney(row.total, currency)),
              ]),
              [
                el('strong', {}, 'Total'),
                el('strong', { class: 'num' }, String(tax.count)),
                el('strong', { class: 'num' }, fmtMoney(tax.subtotal, currency)),
                el('strong', { class: 'num' }, fmtMoney(tax.tax, currency)),
                el('strong', { class: 'num' }, fmtMoney(tax.total, currency)),
              ],
            ],
          )
        : el('p', { class: 'muted' }, 'No invoices were issued in this period.'),
      el(
        'div',
        { class: 'row-actions no-print' },
        button('Export tax CSV', () => exportTax(tax), 'ghost'),
      ),
    ),
  );

  root.append(
    card(
      'Project profitability',
      el(
        'p',
        { class: 'muted' },
        'Every project with what was invoiced, received and spent on it. Margin is net over money in; a project with no income yet shows —.',
      ),
      projects.length
        ? table(
            ['Project', 'Client', 'Invoiced', 'Received', 'Costs', 'Net', 'Margin'],
            projects.map((row) => [
              row.project.name,
              state.clientName(row.project.clientId) || '—',
              el('span', { class: 'num' }, fmtMoney(row.invoiced, currency)),
              el('span', { class: 'num' }, fmtMoney(row.received, currency)),
              el('span', { class: 'num' }, fmtMoney(row.costs, currency)),
              el(
                'span',
                { class: `num ${row.net < 0 ? 'amount-neg' : 'amount-pos'}` },
                fmtMoney(row.net, currency),
              ),
              row.margin === null
                ? el('span', { class: 'muted' }, '—')
                : el('span', { class: 'num' }, `${Math.round(row.margin * 100)}%`),
            ]),
          )
        : el('p', { class: 'muted' }, 'No projects yet. Add one under Clients & projects.'),
      el(
        'div',
        { class: 'row-actions no-print' },
        button('Export projects CSV', () => exportProjects(projects), 'ghost'),
      ),
    ),
  );

  const aging = model.agingReport(data, todayISO());
  root.append(
    agingCard(
      'Receivables aging (A/R)',
      aging.receivable,
      currency,
      'Unpaid invoices by how many days past the due date.',
      'receivables',
      aging.asOf,
    ),
  );
  root.append(
    agingCard(
      'Payables aging (A/P)',
      aging.payable,
      currency,
      'Open vendor bills by how many days past the due date. Supplier credits sit in these buckets as negative amounts, so the totals net to what is really owed.',
      'payables',
      aging.asOf,
    ),
  );

}

function exportTax(tax) {
  const rows = [['rate_percent', 'invoices', 'net', 'tax', 'gross']];
  for (const row of tax.rates) {
    rows.push([
      (row.taxBp / 100).toFixed(2),
      String(row.count),
      csvMoney(row.subtotal),
      csvMoney(row.tax),
      csvMoney(row.total),
    ]);
  }
  rows.push([
    'total',
    String(tax.count),
    csvMoney(tax.subtotal),
    csvMoney(tax.tax),
    csvMoney(tax.total),
  ]);
  download(`moneycraft-tax-${tax.from}-to-${tax.to}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

function exportProjects(rows) {
  const data = [['project', 'client', 'invoiced', 'received', 'costs', 'net', 'margin_percent']];
  for (const row of rows) {
    data.push([
      row.project.name,
      state.clientName(row.project.clientId) || '',
      csvMoney(row.invoiced),
      csvMoney(row.received),
      csvMoney(row.costs),
      csvMoney(row.net),
      row.margin === null ? '' : (row.margin * 100).toFixed(1),
    ]);
  }
  download(`moneycraft-projects-${todayISO()}.csv`, toCsv(data), 'text/csv;charset=utf-8');
}

function plTable(title, rows, totalLabel, total, currency) {
  return el(
    'section',
    { class: 'pl-section' },
    el('h3', {}, title),
    rows.length
      ? table(
          ['Category', 'Amount'],
          [
            ...rows.map((row) => [
              row.code ? `${row.code} · ${row.label}` : row.label,
              el('span', { class: 'num' }, fmtMoney(row.amount, currency)),
            ]),
            [
              el('strong', {}, totalLabel),
              el('strong', { class: 'num' }, fmtMoney(total, currency)),
            ],
          ],
        )
      : el('p', { class: 'muted' }, 'Nothing recorded in this period.'),
  );
}

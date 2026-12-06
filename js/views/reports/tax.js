// The tax card on Reports. It gathers sales tax charged, tax on bills and tax
// recorded on register rows for the same period as every other report.

import { csvMoney, download, el, fmtMoney, toCsv } from '../../lib.js';
import * as state from '../../state.js';
import { button, card, table } from '../../ui.js';
import { taxSummary } from '../../taxes.js';

function exportCsv(summary) {
  const rows = [['section', 'label', 'amount']];
  rows.push(['source', 'Sales tax on invoices', csvMoney(summary.collected)]);
  rows.push(['source', 'Tax on vendor bills', csvMoney(summary.billTax)]);
  rows.push(['source', 'Tax on register rows', csvMoney(summary.registerTax)]);
  for (const quarter of summary.quarters) {
    rows.push([`quarter ${quarter.label}`, 'Collected', csvMoney(quarter.collected)]);
    rows.push([`quarter ${quarter.label}`, 'Paid', csvMoney(quarter.paid)]);
    rows.push([`quarter ${quarter.label}`, 'Net', csvMoney(quarter.net)]);
  }
  for (const row of summary.categories) {
    rows.push(['register category', row.name, csvMoney(row.tax)]);
  }
  rows.push(['total', 'Collected', csvMoney(summary.collected)]);
  rows.push(['total', 'Paid', csvMoney(summary.paid)]);
  rows.push(['total', 'Net', csvMoney(summary.net)]);
  const name = summary.from && summary.to ? `${summary.from}-to-${summary.to}` : 'all-dates';
  download(`moneycraft-tax-${name}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

export function taxCard(ctx, currency, range) {
  const summary = taxSummary(state.data, { from: range.from, to: range.to });
  return card(
    'Tax summary',
    table(
      ['', 'Collected on sales', 'Tax paid', 'Net'],
      [[
        el('strong', {}, 'This period'),
        el('span', { class: 'num' }, fmtMoney(summary.collected, currency)),
        el('span', { class: 'num' }, fmtMoney(summary.paid, currency)),
        el('strong', { class: 'num' }, fmtMoney(summary.net, currency)),
      ]],
    ),
    table(
      ['Source', 'Rows', 'Tax'],
      [
        ['Sales invoices (including credit notes)', String(summary.invoiceCount), el('span', { class: 'num' }, fmtMoney(summary.collected, currency))],
        ['Vendor bills', String(summary.billCount), el('span', { class: 'num' }, fmtMoney(summary.billTax, currency))],
        ['Register rows with tax recorded', String(summary.registerCount), el('span', { class: 'num' }, fmtMoney(summary.registerTax, currency))],
      ],
    ),
    table(
      ['Quarter', 'Collected', 'Paid', 'Net'],
      summary.quarters.map((quarter) => [
        quarter.label,
        el('span', { class: 'num' }, fmtMoney(quarter.collected, currency)),
        el('span', { class: 'num' }, fmtMoney(quarter.paid, currency)),
        el('span', { class: 'num' }, fmtMoney(quarter.net, currency)),
      ]),
    ),
    summary.categories.length
      ? table(
          ['Register tax by category', 'Tax'],
          summary.categories.map((row) => [row.name, el('span', { class: 'num' }, fmtMoney(row.tax, currency))]),
        )
      : null,
    el(
      'p',
      { class: 'muted' },
      summary.invoiceCredit
        ? 'Credit notes reduce the collected figure. Register tax is the “Tax paid (included)” amount on transactions. This gathers the year’s numbers; it is not a filed return.'
        : 'Tax on bills and register rows counts as paid; invoice tax counts as collected. This gathers the year’s numbers; it is not a filed return.',
    ),
    el(
      'div',
      { class: 'row-actions no-print' },
      button('Export tax CSV', () => exportCsv(summary), 'ghost'),
    ),
  );
}

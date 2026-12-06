// Category amounts by month, with the empty-month rule its CSV also follows.

import { csvMoney, download, el, fmtDate, fmtMoney, monthLabel, toCsv } from '../../lib.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { button, card, table } from '../../ui.js';
import { ui } from './controls.js';

/**
 * The months a detail report shows: every month in the period, or, by default,
 * only the ones with a row, so a year of empty columns does not bury the
 * figures. Shared by the card and its CSV so both show the same columns.
 */
export function visibleMonths(report) {
  const months = report.months.length ? report.months : [String(report.from).slice(0, 7)];
  if (ui.showEmptyMonths) return months;
  const busy = new Set();
  for (const row of [...report.income, ...report.expenses]) {
    for (const month of months) if (row.byMonth?.[month]) busy.add(month);
  }
  return months.filter((month) => busy.has(month));
}

export function categoryCard(ctx, currency, range) {
  const report = model.categoryReport(state.data.transactions, state.data.categories, range);
  const months = visibleMonths(report);
  const hidden = report.months.length - months.length;
  const money = (value) => fmtMoney(value, currency);
  const amountCell = (value) =>
    value ? el('span', { class: 'num' }, money(value)) : el('span', { class: 'muted' }, '—');
  const section = (title, rows, total) =>
    el(
      'section',
      { class: 'pl-section' },
      el('h3', {}, title),
      rows.length
        ? table(
            ['Category', ...months.map((month) => monthLabel(month)), 'Total'],
            [
              ...rows.map((row) => [
                row.code ? `${row.code} · ${row.label}` : row.label,
                ...months.map((month) => amountCell(row.byMonth[month] || 0)),
                el('span', { class: 'num' }, money(row.amount)),
              ]),
              [
                el('strong', {}, `Total ${title.toLowerCase()}`),
                ...months.map((month) =>
                  el(
                    'strong',
                    { class: 'num' },
                    money(
                      rows.reduce((sum, row) => sum + (row.byMonth[month] || 0), 0),
                    ),
                  ),
                ),
                el('strong', { class: 'num' }, money(total)),
              ],
            ],
          )
        : el('p', { class: 'muted' }, 'Nothing recorded in this period.'),
    );

  return card(
    `Category amounts · ${fmtDate(report.from)} → ${fmtDate(report.to)}`,
    el(
      'p',
      { class: 'muted' },
      `Register amounts by category and month. Transfers move money between accounts and are not income or expense, so they are left out.${
        hidden ? ` ${hidden} month${hidden === 1 ? '' : 's'} without activity ${hidden === 1 ? 'is' : 'are'} hidden; switch on Show months with no activity above to show them.` : ''
      }`,
    ),
    section('Income', report.income, report.totalIncome),
    section('Expenses', report.expenses, report.totalExpenses),
    el(
      'div',
      { class: 'row-actions no-print' },
      button('Export CSV', () => exportCategories(report), 'ghost'),
    ),
  );
}


function exportCategories(report) {
  // The CSV carries the same columns the card shows, empty months included
  // only when the switch is on.
  const months = visibleMonths(report);
  const rows = [['type', 'category', ...months, 'total']];
  for (const row of report.income) {
    rows.push([
      'income',
      row.label,
      ...months.map((month) => csvMoney(row.byMonth[month] || 0)),
      csvMoney(row.amount),
    ]);
  }
  for (const row of report.expenses) {
    rows.push([
      'expense',
      row.label,
      ...months.map((month) => csvMoney(row.byMonth[month] || 0)),
      csvMoney(row.amount),
    ]);
  }
  rows.push(['total', 'Total income', ...months.map(() => ''), csvMoney(report.totalIncome)]);
  rows.push(['total', 'Total expenses', ...months.map(() => ''), csvMoney(report.totalExpenses)]);
  download(
    `moneycraft-categories-${report.from}-to-${report.to}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}


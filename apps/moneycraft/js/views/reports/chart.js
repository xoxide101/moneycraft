// Chart of accounts: the codes and classes behind the reports, with open
// invoices and bills shown as the receivable and payable lines they are.

import { csvMoney, download, el, fmtDate, fmtMoney, toCsv } from '../../lib.js';
import { CHART_SOURCE_LABELS, chartOfAccounts, unmappedRows } from '../../chart.js';
import * as state from '../../state.js';
import { button, card, kpi, table } from '../../ui.js';

export function chartCard(ctx, currency, range) {
  const chart = chartOfAccounts(state.data, range);
  const money = (value) => fmtMoney(value, currency);
  const tone = (value) => (value < 0 ? 'amount-neg' : value > 0 ? 'amount-pos' : '');
  const rows = [];

  for (const section of chart.sections) {
    rows.push([
      el('strong', {}, section.label),
      el('span', { class: 'muted' }, section.range),
      section.memo ? el('span', { class: 'muted' }, 'memo — not added to equity') : '',
      el('span', { class: 'muted' }, `${section.lines.length} line${section.lines.length === 1 ? '' : 's'}`),
      el('strong', { class: `num ${tone(section.total)}` }, money(section.total)),
    ]);
    if (!section.lines.length) {
      rows.push(['', '', el('span', { class: 'muted' }, 'Nothing in this class for the period.'), '', '']);
      continue;
    }
    for (const line of section.lines) {
      rows.push([
        '',
        line.code || '—',
        line.label,
        CHART_SOURCE_LABELS[line.source] || line.source || '—',
        el('span', { class: `num ${tone(line.value)}` }, money(line.value)),
      ]);
    }
  }

  const mapping = chart.mapping;
  // The count alone hides value: one large uncoded document is still one of
  // seven. Show the unmapped dollars next to the line count.
  const coverage = (label, row, hint) =>
    kpi(
      label,
      `${row.mapped}/${row.total}`,
      `${hint} · ${row.lines.mapped}/${row.lines.total} lines${
        row.value?.unmapped
          ? ` · ${money(row.value.unmapped)} of ${money(row.value.total)} unmapped`
          : ''
      }`,
      row.total && row.mapped < row.total ? 'warn' : 'ok',
    );

  return card(
    `Chart of accounts · ${fmtDate(chart.from)} → ${fmtDate(chart.to)}`,
    el(
      'p',
      { class: 'muted' },
      'Every account, category and open document against its chart code. Assets and liabilities are as of the period end; income and expenses are the period’s register. An open invoice is 1100 Accounts receivable and an open bill is 2100 Accounts payable, so a document is counted once rather than again as income or an expense. The tax memo is a reference line and is not added to equity.',
    ),
    chart.previous
      ? el(
          'p',
          { class: 'muted' },
          `Compared with the previous period, ${fmtDate(chart.previous.from)} → ${fmtDate(chart.previous.to)}. The CSV adds the previous amount, the change and every invoice and bill line behind the codes.`,
        )
      : null,
    el(
      'div',
      { class: 'grid cols-3' },
      kpi('Assets', money(chart.totals.assets), `${chart.totals.invoiceCount} invoices`, 'ok'),
      kpi('Liabilities', money(chart.totals.liabilities), `${chart.totals.billCount} bills`),
      kpi('Equity', money(chart.totals.equity), 'assets less liabilities', chart.totals.equity < 0 ? 'danger' : 'ok'),
      kpi('Income', money(chart.totals.income), 'register, in period', 'ok'),
      kpi('Expenses', money(chart.totals.expenses), 'register, in period'),
      kpi('Net', money(chart.totals.net), 'income less expenses', chart.totals.net < 0 ? 'danger' : 'ok'),
    ),
    table(['Class', 'Code', 'Account / category', 'Source', 'Amount'], rows),
    el(
      'div',
      { class: 'grid cols-3' },
      kpi(
        'Categories coded',
        `${mapping.categories.coded}/${mapping.categories.total}`,
        mapping.categories.uncoded.length
          ? `${mapping.categories.uncoded.length} need a code`
          : 'every category has a code',
        mapping.categories.uncoded.length ? 'warn' : 'ok',
      ),
      coverage(
        'Invoices mapped',
        mapping.invoices,
        'income account on the invoice or on every line',
      ),
      coverage(
        'Bills mapped',
        mapping.bills,
        'expense account on the bill or on every line',
      ),
    ),
    el(
      'details',
      {},
      el(
        'summary',
        {},
        `Chart mapping · ${mapping.categories.uncoded.length} uncoded categor${mapping.categories.uncoded.length === 1 ? 'y' : 'ies'}, ${mapping.invoices.unmapped.length} invoice${mapping.invoices.unmapped.length === 1 ? '' : 's'} and ${mapping.bills.unmapped.length} bill${mapping.bills.unmapped.length === 1 ? '' : 's'} unmapped`,
      ),
      el(
        'p',
        { class: 'muted' },
        'A category code is set under Settings → Categories, where a whole code range can be recoded at once and a single category can be edited (a blank code keeps it uncoded). An invoice’s income account, a bill’s expense account and each line’s account are set in the document editor. A document counts as mapped when its own account is set, or when it has lines and every line has one; the document account wins when both are set and is what a payment posts to. With no document account — the default for a new invoice or bill — a payment writes one register row per line account, so a mixed document still lands in the right categories, and a half-mapped one shows here until every line is chosen. The dollars beside the count are the total of the unmapped documents, tax included, so a large uncoded document cannot hide behind the count. Each drill-down list repeats the amount and is sorted largest first, the **Why** column names what is missing, and an uncoded category lists its register total. **Export unmapped CSV** writes every one of these rows with its amount and reason.',
      ),
      mapping.categories.uncoded.length
        ? el(
            'div',
            {},
            el('h4', {}, 'Categories without a code'),
            table(
              ['Category', 'Kind', 'Register'],
              [...mapping.categories.uncoded]
                .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
                .slice(0, 30)
                .map((row) => [
                  row.name,
                  row.kind === 'income' ? 'Income' : 'Expense',
                  el('span', { class: 'num' }, money(row.value)),
                ]),
            ),
          )
        : null,
      mapping.invoices.unmapped.length
        ? el(
            'div',
            {},
            el('h4', {}, 'Invoices with no income account, on the document or on every line'),
            table(
              ['Invoice', 'Issued', 'Status', 'Amount', 'Why unmapped', ''],
              [...mapping.invoices.unmapped]
                .sort((a, b) => b.amount - a.amount)
                .slice(0, 30)
                .map((row) => [
                  row.number || row.id,
                  fmtDate(row.issueDate),
                  row.status || '',
                  el('span', { class: 'num' }, money(row.amount)),
                  el('span', { class: 'muted' }, row.reason || ''),
                  button('Open', () => ctx.navigate(`invoices?id=${row.id}`), 'ghost'),
                ]),
            ),
          )
        : null,
      mapping.bills.unmapped.length
        ? el(
            'div',
            {},
            el('h4', {}, 'Bills with no expense account, on the document or on every line'),
            table(
              ['Bill', 'Issued', 'Status', 'Amount', 'Why unmapped', ''],
              [...mapping.bills.unmapped]
                .sort((a, b) => b.amount - a.amount)
                .slice(0, 30)
                .map((row) => [
                  row.number || row.id,
                  fmtDate(row.issueDate),
                  row.status || '',
                  el('span', { class: 'num' }, money(row.amount)),
                  el('span', { class: 'muted' }, row.reason || ''),
                  button('Open', () => ctx.navigate(`bills?id=${row.id}`), 'ghost'),
                ]),
            ),
          )
        : null,
    ),
    el(
      'div',
      { class: 'row-actions no-print' },
      button('Export chart CSV', () => exportChart(chart), 'ghost'),
      button('Export unmapped CSV', () => exportUnmapped(chart), 'ghost'),
      button('Categories', () => ctx.navigate('settings'), 'ghost'),
      button('Invoices', () => ctx.navigate('invoices'), 'ghost'),
      button('Bills', () => ctx.navigate('bills'), 'ghost'),
    ),
  );
}

/** The assignment list: what is uncoded or unmapped, why, and how much. */
function exportUnmapped(chart) {
  const rows = [['kind', 'document', 'id', 'date', 'status', 'amount', 'why unmapped']];
  for (const row of unmappedRows(chart.mapping)) {
    rows.push([
      row.kind,
      row.label,
      row.id,
      row.date,
      row.status,
      csvMoney(row.amount),
      row.reason,
    ]);
  }
  download(
    `moneycraft-unmapped-${chart.from}-to-${chart.to}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}

function exportChart(chart) {
  const rows = [['class', 'code', 'account', 'source', 'amount', 'previous', 'change', 'memo']];
  for (const section of chart.sections) {
    for (const line of section.lines) {
      rows.push([
        section.label,
        line.code || '',
        line.label,
        CHART_SOURCE_LABELS[line.source] || line.source || '',
        csvMoney(line.value),
        chart.previous ? csvMoney(line.previous || 0) : '',
        chart.previous ? csvMoney(line.change || 0) : '',
        section.memo ? 'yes' : '',
      ]);
    }
    rows.push([
      section.label,
      '',
      `Total ${section.label.toLowerCase()}`,
      '',
      csvMoney(section.total),
      chart.previous ? csvMoney(section.previousTotal || 0) : '',
      chart.previous ? csvMoney(section.change || 0) : '',
      section.memo ? 'yes' : '',
    ]);
  }

  // The paper behind the codes: every invoice and bill line, with the account
  // it posts to, so a chart figure can be followed into the document itself.
  rows.push([]);
  rows.push(['document line', 'code', 'document · description', 'date', 'amount', '', '', '']);
  for (const line of chart.documentLines || []) {
    rows.push([
      line.kind,
      line.code,
      `${line.number} · ${line.description}`,
      line.date,
      csvMoney(line.amount),
      '',
      '',
      '',
    ]);
  }
  download(
    `moneycraft-chart-of-accounts-${chart.from}-to-${chart.to}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}

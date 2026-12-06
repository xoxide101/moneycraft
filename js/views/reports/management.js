// The management cards: gross margin, stock value, the 13-week cash forecast,
// the balance-sheet estimate, tax by rate and the month-end close.

import { el, fmtDate, fmtMoney, monthLabel, todayISO } from '../../lib.js';
import * as accounting from '../../accounting.js';
import * as state from '../../state.js';
import { button, card, chip, kpi, table } from '../../ui.js';
import { ui } from './controls.js';

export function managementCards(root, ctx, currency, range) {
  const { data } = state;

  const margin = accounting.grossMarginReport(data, range);
  // The same empty-month rule as the category card: a year of blank margin
  // rows hides the months that sold something.
  const marginMonths = ui.showEmptyMonths
    ? margin.byMonth
    : margin.byMonth.filter((row) => row.revenue || row.cogs);
  const valuation = accounting.inventoryValuation(data.products, data.stockMovements);
  const forecast = accounting.cashFlowForecast(data, { from: todayISO(), weeks: 13 });
  const balance = accounting.balanceSheet(data, todayISO());
  const breakdown = accounting.taxBreakdown(data.invoices, data.invoiceLines, range);
  const close = accounting.closeChecklist(data, todayISO());

  root.append(
    card(
      `Gross margin · ${fmtDate(margin.from)} → ${fmtDate(margin.to)}`,
      el(
        'p',
        { class: 'muted' },
        'Revenue net of tax against the cost of the stock sold. This is a gross management view: credit notes are not subtracted, so a refunded sale keeps its original revenue.',
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Revenue', fmtMoney(margin.revenue, currency), `${margin.invoiceCount} invoices`),
        kpi('Cost of goods', fmtMoney(margin.cogs, currency), `${margin.movementCount} sale movements`),
        kpi('Gross profit', fmtMoney(margin.grossProfit, currency), margin.grossProfit >= 0 ? 'above cost' : 'below cost', margin.grossProfit >= 0 ? 'ok' : 'danger'),
        kpi('Margin', margin.margin === null ? '—' : `${Math.round(margin.margin * 100)}%`, `${margin.lineCount} revenue lines`),
      ),
      marginMonths.length
        ? table(
            ['Month', 'Revenue', 'COGS', 'Gross profit', 'Margin', 'Source rows'],
            marginMonths.map((row) => [
              monthLabel(row.month),
              el('span', { class: 'num' }, fmtMoney(row.revenue, currency)),
              el('span', { class: 'num' }, fmtMoney(row.cogs, currency)),
              el('span', { class: `num ${row.grossProfit < 0 ? 'amount-neg' : 'amount-pos'}` }, fmtMoney(row.grossProfit, currency)),
              row.margin === null ? '—' : `${Math.round(row.margin * 100)}%`,
              el('span', { class: 'muted' }, `${row.invoices} invoices · ${row.movements} movements`),
            ]),
          )
        : el('p', { class: 'muted' }, 'No sales in this period.'),
      margin.byItem.length
        ? el(
            'details',
            {},
            el('summary', {}, `Item margin · ${margin.byItem.length} items`),
            table(
              ['Item', 'Revenue', 'COGS', 'Gross profit', 'Margin', 'Rows'],
              margin.byItem.slice(0, 40).map((row) => [
                row.name,
                el('span', { class: 'num' }, fmtMoney(row.revenue, currency)),
                el('span', { class: 'num' }, fmtMoney(row.cogs, currency)),
                el('span', { class: `num ${row.grossProfit < 0 ? 'amount-neg' : 'amount-pos'}` }, fmtMoney(row.grossProfit, currency)),
                row.margin === null ? '—' : `${Math.round(row.margin * 100)}%`,
                el('span', { class: 'muted' }, `${row.lines} lines · ${row.movements} movements`),
              ]),
            ),
          )
        : null,
    ),
  );

  root.append(
    card(
      'Inventory value',
      el(
        'p',
        { class: 'muted' },
        'Weighted-average cost from every opening, purchase, sale, return and adjustment. Negative stock still shows its quantity but is valued at zero.',
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('At weighted cost', fmtMoney(valuation.value, currency), `${valuation.itemCount} items`),
        kpi('Units on hand', String(valuation.quantity), 'whole units'),
        kpi('Negative counts', String(valuation.negativeCount), 'quantity below zero', valuation.negativeCount ? 'warn' : ''),
        kpi('Largest value', valuation.rows[0] ? valuation.rows[0].product.name : '—', valuation.rows[0] ? fmtMoney(valuation.rows[0].value, currency) : 'no stock'),
      ),
      valuation.rows.length
        ? table(
            ['Item', 'On hand', 'Weighted cost', 'Current cost', 'Value', 'Movements'],
            valuation.rows.slice(0, 25).map((row) => [
              row.product.name,
              el('span', { class: `num ${row.quantity < 0 ? 'amount-neg' : ''}` }, String(row.quantity)),
              el('span', { class: 'num' }, fmtMoney(row.averageCost, currency)),
              el('span', { class: 'num' }, fmtMoney(row.currentCost, currency)),
              el('span', { class: 'num' }, fmtMoney(row.value, currency)),
              el('span', { class: 'muted' }, `${row.movements} rows`),
            ]),
          )
        : el('p', { class: 'muted' }, 'No stock-tracked items.'),
    ),
  );

  root.append(
    card(
      'Cash flow forecast · 13 weeks',
      el(
        'p',
        { class: 'muted' },
        'Opening cash and bank balances plus open receivables, open bills and active recurring items. Undated rows are placed in the first week and listed below.',
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Opening cash', fmtMoney(forecast.opening, currency), fmtDate(forecast.from)),
        kpi('Expected in', fmtMoney(forecast.totalIn, currency), 'receivables and recurring income', 'ok'),
        kpi('Expected out', fmtMoney(forecast.totalOut, currency), 'bills and recurring expenses'),
        kpi('Week 13 close', fmtMoney(forecast.closing, currency), 'before new sales', forecast.closing < 0 ? 'danger' : ''),
      ),
      table(
        ['Week', 'Opening', 'In', 'Out', 'Closing', 'Rows'],
        forecast.weeks.map((week) => [
          `${fmtDate(week.start)} → ${fmtDate(week.end)}`,
          el('span', { class: 'num' }, fmtMoney(week.opening, currency)),
          el('span', { class: 'num amount-pos' }, fmtMoney(week.inflow, currency)),
          el('span', { class: 'num amount-neg' }, fmtMoney(week.outflow, currency)),
          el('span', { class: `num ${week.closing < 0 ? 'amount-neg' : ''}` }, fmtMoney(week.closing, currency)),
          el('span', { class: 'muted' }, `${week.items.length} items`),
        ]),
      ),
      forecast.undated.length
        ? el(
            'details',
            {},
            el('summary', {}, `${forecast.undated.length} rows without a date`),
            el('ul', {}, ...forecast.undated.map((line) => el('li', {}, line))),
          )
        : null,
    ),
  );

  root.append(
    card(
      `Balance sheet estimate · ${fmtDate(balance.asOf)}`,
      el(
        'p',
        { class: 'muted' },
        'Accounts, open documents and weighted stock. This is a management estimate, not a double-entry balance sheet; payments dated after the report date are not rewound.',
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Assets', fmtMoney(balance.totalAssets, currency), `${balance.assets.length} source rows`, 'ok'),
        kpi('Liabilities', fmtMoney(balance.totalLiabilities, currency), `${balance.liabilities.length} source rows`),
        kpi('Net worth', fmtMoney(balance.equity, currency), 'assets less liabilities', balance.equity < 0 ? 'danger' : 'ok'),
        kpi('Receivable / payable', `${fmtMoney(balance.receivable, currency)} / ${fmtMoney(balance.payable, currency)}`, 'open documents'),
      ),
      table(
        ['Section', 'Source', 'Amount'],
        [
          ...balance.assets.map((row) => ['Assets', row.label, el('span', { class: 'num' }, fmtMoney(row.value, currency))]),
          ['Assets', el('strong', {}, 'Total assets'), el('strong', { class: 'num' }, fmtMoney(balance.totalAssets, currency))],
          ...balance.liabilities.map((row) => ['Liabilities', row.label, el('span', { class: 'num' }, fmtMoney(row.value, currency))]),
          ['Liabilities', el('strong', {}, 'Total liabilities'), el('strong', { class: 'num' }, fmtMoney(balance.totalLiabilities, currency))],
          ['Net worth', el('strong', {}, 'Assets less liabilities'), el('strong', { class: `num ${balance.equity < 0 ? 'amount-neg' : 'amount-pos'}` }, fmtMoney(balance.equity, currency))],
        ],
      ),
    ),
  );

  root.append(
    card(
      `Tax by rate and jurisdiction · ${fmtDate(breakdown.from)} → ${fmtDate(breakdown.to)}`,
      el(
        'p',
        { class: 'muted' },
        'Each line is grouped by its own rate and jurisdiction. The group total is compared with the invoice tax total; any rounding difference is shown separately instead of being hidden in a rate.',
      ),
      el(
        'div',
        { class: 'grid cols-3' },
        kpi('Invoice tax', fmtMoney(breakdown.expectedTax, currency), `${breakdown.count} invoices`),
        kpi('Grouped tax', fmtMoney(breakdown.tax, currency), `${breakdown.lineCount} lines`),
        kpi('Rounding', fmtMoney(breakdown.rounding, currency), Math.abs(breakdown.rounding) <= 1 ? 'within one cent' : 'check line rates', Math.abs(breakdown.rounding) <= 1 ? 'ok' : 'warn'),
      ),
      breakdown.rates.length
        ? table(
            ['Rate', 'Jurisdiction', 'Invoices', 'Net', 'Tax', 'Gross'],
            breakdown.rates.map((row) => [
              row.rate ? `${(row.rate / 100).toFixed(2)}%` : 'No tax',
              row.jurisdiction,
              el('span', { class: 'num' }, String(row.count)),
              el('span', { class: 'num' }, fmtMoney(row.subtotal, currency)),
              el('span', { class: 'num' }, fmtMoney(row.tax, currency)),
              el('span', { class: 'num' }, fmtMoney(row.total, currency)),
            ]),
          )
        : el('p', { class: 'muted' }, 'No tax lines in this period.'),
    ),
  );

  root.append(
    card(
      'Month-end close',
      el(
        'p',
        { class: 'muted' },
        `Checklist as at ${fmtDate(close.asOf)}. Each row counts and links to the screen that fixes it.`,
      ),
      table(
        ['Check', 'Status', 'Detail', 'Rows', ''],
        close.items.map((item) => [
          item.label,
          chip(item.status, item.severity === 'ok' ? 'ok' : item.severity === 'danger' ? 'danger' : item.severity === 'warn' ? 'warn' : 'info'),
          item.detail,
          el(
            'span',
            { class: 'muted' },
            item.rows?.length ? `${item.rows.length} shown` : '—',
          ),
          item.count
            ? el('span', { class: 'no-print' }, button('Open', () => ctx.navigate(item.route), 'ghost'))
            : el('span', { class: 'muted' }, '—'),
        ]),
      ),
      close.issues.length
        ? el(
            'details',
            {},
            el('summary', {}, `Source rows · ${close.issues.reduce((total, item) => total + (item.rows?.length || 0), 0)} shown`),
            ...close.issues.map((item) =>
              el(
                'div',
                {},
                el('h4', {}, item.label),
                item.rows?.length
                  ? table(
                      ['Source', 'Date', 'Amount'],
                      item.rows.map((row) => [
                        row.label,
                        row.date ? fmtDate(row.date) : '—',
                        el('span', { class: 'num' }, fmtMoney(row.value, currency)),
                      ]),
                    )
                  : el('p', { class: 'muted' }, 'No rows.'),
              ),
            ),
          )
        : null,
    ),
  );
}

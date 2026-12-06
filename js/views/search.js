// Search across the app with a small query language, and — when nothing is
// typed — what is trending: spending by category and payee this month against
// last month, with a Search button that runs the matching query.

import { el, fmtMoney, monthKey, monthLabel, todayISO } from '../lib.js';
import * as state from '../state.js';
import {
  banner,
  button,
  card,
  chip,
  emptyMessage,
  field,
  kpi,
  pageHead,
  table,
} from '../ui.js';
import {
  clearRecentSearches,
  compileQuery,
  loadRecentSearches,
  rememberSearch,
  searchAll,
  spendingTrends,
} from '../search.js';

const ui = { query: '', routeQuery: '' };

const EXAMPLES = [
  'amount>100',
  'coffee AND (food OR dining)',
  'category:"Office" AND NOT refund',
  'date>=2026-01-01 AND payee:acme',
];

export function render(root, ctx) {
  applyQueryParam();
  const currency = state.data.accounts[0]?.currency || 'USD';

  root.append(
    pageHead(
      'Search',
      button('Reports', () => ctx.navigate('reports'), 'ghost'),
    ),
  );
  root.append(searchCard(ctx));
  root.append(el('div', { id: 'search-body' }, ...bodyNodes(ctx, currency)));
}

function applyQueryParam() {
  const raw = String(location.hash.split('?')[1] || '');
  if (!raw || raw === ui.routeQuery) return;
  const query = new URLSearchParams(raw).get('q');
  if (query) ui.query = query;
  ui.routeQuery = raw;
}

function searchCard(ctx) {
  return card(
    null,
    el(
      'div',
      { class: 'toolbar' },
      field(
        'Search everything',
        el('input', {
          id: 'search-input',
          type: 'search',
          value: ui.query,
          autofocus: true,
          placeholder: 'coffee AND (food OR dining) NOT refund',
          oninput: (event) => {
            ui.query = event.target.value;
            paintBody(ctx);
          },
          onkeydown: (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            rememberSearch(ui.query);
            paintBody(ctx);
          },
        }),
      ),
      button('Clear', () => clear(ctx), 'ghost'),
    ),
    el(
      'p',
      { class: 'muted' },
      'Words must all match. Use OR for either, NOT (or a leading -) to exclude, and parentheses to group. Quotes keep a phrase together. Field filters: payee:, category:, account:, contact:, number:, amount>50, date>=2026-01-01. Press Enter to keep a search in Recent.',
    ),
    el(
      'div',
      { class: 'row-actions' },
      ...EXAMPLES.map((query) => button(query, () => run(ctx, query), 'ghost')),
    ),
    el(
      'details',
      {},
      el('summary', {}, 'How search works'),
      el(
        'ul',
        {},
        el('li', {}, 'AND (or a space): both sides must match. OR: either side. NOT: the term must not appear.'),
        el('li', {}, 'Parentheses group: (coffee OR tea) AND NOT refund.'),
        el('li', {}, 'Quoted phrases match exactly, e.g. "Acme Ltd".'),
        el('li', {}, 'amount>100, amount<=250 and date>=2026-01-01 compare numbers and dates.'),
        el('li', {}, 'A field limits the match: payee:acme, category:"Office", account:checking, type:expense, cleared:pending.'),
      ),
    ),
  );
}

function bodyNodes(ctx, currency) {
  const query = ui.query.trim();
  if (!query) return [trendingCard(ctx, currency), recentCard(ctx)];

  const compiled = compileQuery(query);
  if (compiled.error) return [banner(compiled.error, 'danger')];

  const result = searchAll(state.data, query);
  if (!result.groups.length) {
    return [
      card(
        'Results',
        emptyMessage(
          `Nothing matches “${query}”. Try fewer words, OR between alternatives, or check a field: prefix.`,
          'Clear search',
          () => clear(ctx),
        ),
      ),
    ];
  }

  return result.groups.map((group) => resultCard(group, ctx, currency));
}

function resultCard(group, ctx, currency) {
  return card(
    `${group.title} · ${group.total}`,
    table(
      ['Result', 'Details', 'Amount', ''],
      group.items.map((item) => [
        el('div', {}, el('strong', {}, item.title)),
        el('span', { class: 'muted' }, item.subtitle || '—'),
        item.amount === undefined
          ? el('span', { class: 'muted' }, '—')
          : el(
              'span',
              { class: `num ${item.amount > 0 ? 'amount-pos' : ''}` },
              fmtMoney(item.amount, currency),
            ),
        el('a', { class: 'btn ghost', href: item.href }, 'Open'),
      ]),
    ),
    group.more
      ? el('p', { class: 'muted' }, `${group.more} more in ${group.title.toLowerCase()}; narrow the search to see them.`)
      : null,
    el(
      'div',
      { class: 'row-actions' },
      el('a', { class: 'btn ghost', href: `#/${group.route}` }, `Open ${group.title.toLowerCase()}`),
    ),
  );
}

/* --------------------------------------------------------------- trends */

function changeCell(row, currency) {
  const percent =
    row.percent === null ? '' : `${row.percent > 0 ? '+' : ''}${row.percent}%`;
  const tone =
    row.direction === 'up' || row.direction === 'new'
      ? 'warn'
      : row.direction === 'down' || row.direction === 'gone'
        ? 'ok'
        : 'muted';
  const label =
    row.direction === 'new'
      ? 'new'
      : row.direction === 'gone'
        ? 'none this month'
        : percent || fmtMoney(row.change, currency);
  return el(
    'span',
    {},
    chip(label, tone),
    el(
      'span',
      { class: 'muted' },
      ` ${row.change > 0 ? '+' : ''}${fmtMoney(row.change, currency)}`,
    ),
  );
}

function movementBlock(title, rows, queryFor, ctx, currency) {
  if (!rows.length) {
    return el('p', { class: 'muted' }, `${title}: no spending in either month.`);
  }
  return el(
    'div',
    { class: 'trend-block' },
    el('h3', {}, title),
    table(
      ['Name', 'This month', 'Last month', 'Change', ''],
      rows.map((row) => [
        row.name,
        el('span', { class: 'num' }, fmtMoney(row.current, currency)),
        el('span', { class: 'num' }, fmtMoney(row.previous, currency)),
        changeCell(row, currency),
        button('Search', () => run(ctx, queryFor(row)), 'ghost'),
      ]),
    ),
  );
}

function trendingCard(ctx, currency) {
  const trends = spendingTrends(state.data, { month: monthKey(todayISO()) });
  const change = trends.currentTotal - trends.previousTotal;
  const percent = trends.previousTotal
    ? `${change >= 0 ? '+' : ''}${Math.round((change / trends.previousTotal) * 100)}%`
    : 'no spending last month';

  return card(
    `Trending · ${monthLabel(trends.month)} vs ${monthLabel(trends.previousMonth)}`,
    el(
      'p',
      { class: 'muted' },
      'Where the money went compared with last month, biggest move first. Search opens the matching rows.',
    ),
    el(
      'div',
      { class: 'grid cols-3' },
      kpi('Spent this month', fmtMoney(trends.currentTotal, currency), monthLabel(trends.month)),
      kpi('Spent last month', fmtMoney(trends.previousTotal, currency), monthLabel(trends.previousMonth)),
      kpi(
        'Change',
        `${change >= 0 ? '+' : ''}${fmtMoney(change, currency)}`,
        percent,
        change > 0 ? 'warn' : change < 0 ? 'ok' : '',
      ),
    ),
    movementBlock(
      'Categories on the move',
      trends.categories,
      (row) => `category:"${String(row.name).replace(/"/g, '')}"`,
      ctx,
      currency,
    ),
    movementBlock(
      'Payees on the move',
      trends.payees,
      (row) => `payee:"${String(row.name).replace(/"/g, '')}"`,
      ctx,
      currency,
    ),
  );
}

function recentCard(ctx) {
  const recent = loadRecentSearches();
  if (!recent.length) {
    return card(
      'Recent searches',
      el('p', { class: 'muted' }, 'Searches you finish with Enter are kept in this browser.'),
    );
  }
  return card(
    'Recent searches',
    el(
      'div',
      { class: 'row-actions' },
      ...recent.map((query) => button(query, () => run(ctx, query), 'ghost')),
      button(
        'Clear history',
        () => {
          clearRecentSearches();
          ctx.refresh();
        },
        'ghost',
      ),
    ),
  );
}

/* ---------------------------------------------------------------- moves */

function paintBody(ctx) {
  const container = document.getElementById('search-body');
  if (!container) return;
  container.replaceChildren(...bodyNodes(ctx, state.data.accounts[0]?.currency || 'USD'));
}

function run(ctx, query) {
  ui.query = query;
  rememberSearch(query);
  const next = `#/search?q=${encodeURIComponent(query)}`;
  if (location.hash !== next) location.hash = next;
  else ctx.refresh();
}

function clear(ctx) {
  ui.query = '';
  ui.routeQuery = '';
  const next = '#/search';
  if (location.hash !== next) location.hash = next;
  else ctx.refresh();
}

/* ------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Search',
      items: [
        {
          label: 'Focus search',
          run: () => document.getElementById('search-input')?.focus(),
        },
        { label: 'Reports', run: () => ctx.navigate('reports') },
      ],
    },
  ];
}

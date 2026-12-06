// Receivables and payables aging, one card each.

import { csvMoney, download, el, fmtDate, fmtMoney, toCsv } from '../../lib.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { button, card, table } from '../../ui.js';

export function agingCard(title, section, currency, note, name, asOf) {
  const buckets = model.AGING_BUCKETS;
  return card(
    title,
    el('p', { class: 'muted' }, `${note} As at ${fmtDate(asOf)}. Draft and void documents are excluded.`),
    el(
      'div',
      { class: 'age-legend' },
      ...buckets.map((bucket) => el('span', { class: `age-${bucket.tone}` }, bucket.label)),
    ),
    section.rows.length
      ? table(
          ['Contact', ...buckets.map((bucket) => bucket.label), 'Total'],
          [
            ...section.rows.map((row) => {
              const max = Math.max(...buckets.map((bucket) => row.buckets[bucket.key]));
              return [
                state.contactName(row.contactId) || '—',
                ...buckets.map((bucket) => ageCell(row.buckets[bucket.key], bucket.tone, max, currency)),
                el('span', { class: 'num' }, fmtMoney(row.total, currency)),
              ];
            }),
            [
              el('strong', {}, 'Total'),
              ...buckets.map((bucket) =>
                el('strong', { class: 'num' }, fmtMoney(section.totals[bucket.key], currency)),
              ),
              el('strong', { class: 'num' }, fmtMoney(section.total, currency)),
            ],
          ],
        )
      : el('p', { class: 'muted' }, 'Nothing outstanding.'),
    el(
      'div',
      { class: 'row-actions no-print' },
      button(`Export ${name} CSV`, () => exportAging(section, name, asOf), 'ghost'),
    ),
  );
}

function ageCell(value, tone, max, currency) {
  if (!value) return el('span', { class: 'num age-zero' }, '—');
  return el(
    'span',
    { class: `num age-cell age-${tone} tint-${model.agingTint(value, max)}` },
    fmtMoney(value, currency),
  );
}

function exportAging(section, name, asOf) {
  const buckets = model.AGING_BUCKETS;
  const rows = [['contact', ...buckets.map((bucket) => bucket.label.toLowerCase()), 'total']];
  for (const row of section.rows) {
    rows.push([
      state.contactName(row.contactId) || '',
      ...buckets.map((bucket) => csvMoney(row.buckets[bucket.key])),
      csvMoney(row.total),
    ]);
  }
  rows.push([
    'Total',
    ...buckets.map((bucket) => csvMoney(section.totals[bucket.key])),
    csvMoney(section.total),
  ]);
  download(
    `moneycraft-aging-${name}-${asOf}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}


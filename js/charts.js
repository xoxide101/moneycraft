// Hand-rolled SVG charts. No chart library, nothing to install, works offline.

import { el, fmtMoney, monthLabel } from './lib.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(width, height, ...children) {
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('viewBox', `0 0 ${width} ${height}`);
  node.setAttribute('width', '100%');
  node.setAttribute('height', String(height));
  node.setAttribute('role', 'img');
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

function shape(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/** Donut + legend. slices: [{ label, value, color }] */
export function donut(slices, { currency = 'USD', total: forcedTotal } = {}) {
  const total = forcedTotal ?? slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;
  const segments = [];
  if (total > 0) {
    for (const slice of slices) {
      if (slice.value <= 0) continue;
      const length = (slice.value / total) * circumference;
      const circle = shape('circle', {
        cx: 70,
        cy: 70,
        r: radius,
        fill: 'none',
        stroke: slice.color,
        'stroke-width': 20,
        'stroke-dasharray': `${Math.max(length - 2, 0)} ${circumference - Math.max(length - 2, 0)}`,
        'stroke-dashoffset': -offset,
        transform: 'rotate(-90 70 70)',
        'stroke-linecap': 'butt',
      });
      segments.push(circle);
      offset += length;
    }
  }

  const ring = svg(
    140,
    140,
    shape('circle', {
      cx: 70,
      cy: 70,
      r: radius,
      fill: 'none',
      stroke: '#22262f',
      'stroke-width': 20,
    }),
    ...segments,
  );

  const centre = el(
    'div',
    { class: 'donut-centre' },
    el('strong', {}, fmtMoney(total, currency)),
    el('span', {}, 'total'),
  );

  const legend = el(
    'ul',
    { class: 'legend' },
    ...slices.slice(0, 8).map((slice) =>
      el(
        'li',
        {},
        el('i', { style: { background: slice.color } }),
        el('span', { class: 'legend-label' }, slice.label),
        el('span', { class: 'legend-value' }, fmtMoney(slice.value, currency)),
      ),
    ),
  );

  if (!slices.length) {
    return el('p', { class: 'muted' }, 'No spending recorded for this period.');
  }

  return el('div', { class: 'donut-wrap' }, el('div', { class: 'donut' }, ring, centre), legend);
}

/**
 * Grouped bars. groups: [{ label, color, values: number[] }], labels: string[]
 */
export function bars(labels, groups, { currency = 'USD', height = 180 } = {}) {
  const padding = { top: 12, right: 8, bottom: 26, left: 8 };
  const width = 640;
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  const slot = innerW / Math.max(labels.length, 1);
  const barW = Math.min(22, (slot - 14) / Math.max(groups.length, 1));

  const max = Math.max(1, ...groups.flatMap((group) => group.values.map((value) => Math.abs(value))));
  const y = (value) => padding.top + innerH - (Math.abs(value) / max) * innerH;
  const base = padding.top + innerH;

  const parts = [];
  parts.push(shape('line', {
    x1: padding.left, y1: base, x2: width - padding.right, y2: base,
    stroke: '#2b303b', 'stroke-width': 1,
  }));

  labels.forEach((label, index) => {
    const centre = padding.left + slot * index + slot / 2;
    const groupWidth = barW * groups.length;
    groups.forEach((group, gi) => {
      const value = group.values[index] || 0;
      const x = centre - groupWidth / 2 + gi * barW;
      const top = y(value);
      parts.push(
        shape('rect', {
          x,
          y: top,
          width: Math.max(barW - 3, 2),
          height: Math.max(base - top, value ? 2 : 0),
          rx: 3,
          fill: group.color,
        }),
      );
    });

    const text = shape('text', {
      x: centre,
      y: height - 8,
      'text-anchor': 'middle',
      fill: '#8b93a3',
      'font-size': 11,
    });
    text.textContent = monthLabel(label).split(' ')[0];
    parts.push(text);
  });

  const legend = el(
    'div',
    { class: 'chart-legend' },
    ...groups.map((group) =>
      el(
        'span',
        {},
        el('i', { style: { background: group.color } }),
        `${group.label} · ${fmtMoney(group.values.reduce((a, b) => a + b, 0), currency)}`,
      ),
    ),
  );

  return el('div', {}, svg(width, height, ...parts), legend);
}

/** Thin progress bar used by budgets and project margins. */
export function meter(ratio, tone = 'accent') {
  const clamped = Math.max(0, Math.min(1, ratio || 0));
  return el(
    'div',
    { class: 'meter' },
    el('span', { class: `meter-fill tone-${tone}`, style: { width: `${clamped * 100}%` } }),
  );
}

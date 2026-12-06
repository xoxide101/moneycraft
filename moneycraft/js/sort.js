// Shared sorting and the A–Z index used by the contact list.

import { el } from './lib.js';
import { select } from './ui.js';

export function compareText(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

export function compareNumber(a, b) {
  return (Number(a) || 0) - (Number(b) || 0);
}

/**
 * Sort rows with one accessor per key. `accessors` maps a sort key to a
 * function returning a string or number; unknown keys fall back to the first.
 */
export function sortRows(rows, sortKey, direction, accessors) {
  const get = accessors[sortKey] || Object.values(accessors)[0] || ((row) => row);
  const sign = direction === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const left = get(a);
    const right = get(b);
    const comparison =
      typeof left === 'number' || typeof right === 'number'
        ? compareNumber(left, right)
        : compareText(left, right);
    return comparison * sign || compareText(a.id || '', b.id || '');
  });
}

/** A labelled sort picker that refreshes the view when it changes. */
export function sortSelect(options, value, onChange, label = 'Sort by') {
  return el(
    'label',
    { class: 'field' },
    el('span', {}, label),
    select(options, value, onChange),
  );
}

/** First character used for the index, uppercase, '#' for anything else. */
export function letterOf(name) {
  const first = String(name || '').trim().charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

/**
 * A–Z buttons with counts. Only letters that actually have contacts appear, so
 * the strip never becomes a row of dead ends.
 */
export function alphaIndex(names, active, onPick) {
  const counts = new Map();
  for (const name of names) {
    const letter = letterOf(name);
    counts.set(letter, (counts.get(letter) || 0) + 1);
  }
  const letters = [...counts.keys()].sort((a, b) => {
    if (a === '#') return 1;
    if (b === '#') return -1;
    return a.localeCompare(b);
  });

  const button = (key, label) =>
    el(
      'button',
      {
        type: 'button',
        class: `alpha-btn${active === key ? ' active' : ''}`,
        title: key === 'all' ? 'All contacts' : `Names starting with ${label}`,
        onclick: () => onPick(key),
      },
      label,
      key === 'all'
        ? el('small', {}, String(names.length))
        : el('small', {}, String(counts.get(key) || 0)),
    );

  return el(
    'div',
    { class: 'alpha-index', role: 'group', 'aria-label': 'Jump to contact letter' },
    button('all', 'All'),
    ...letters.map((letter) => button(letter, letter)),
  );
}

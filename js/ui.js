// Reusable building blocks so every view looks and behaves the same.

import { el } from './lib.js';

export function card(title, ...children) {
  return el('section', { class: 'card' }, title ? el('h2', {}, title) : null, ...children);
}

export function field(label, input, hint) {
  return el(
    'label',
    { class: 'field' },
    el('span', {}, label),
    input,
    hint ? el('small', {}, hint) : null,
  );
}

export function input(props = {}) {
  return el('input', { type: 'text', ...props });
}

function optionNode(option) {
  if (Array.isArray(option.options)) {
    return el(
      'optgroup',
      { label: option.label },
      ...option.options.map((child) => optionNode(child)),
    );
  }
  return el('option', { value: option.value ?? option }, option.label ?? option);
}

export function select(options, value, onChange, props = {}) {
  const node = el(
    'select',
    { ...props, onchange: (event) => onChange?.(event.target.value) },
    ...options.map((option) => optionNode(option)),
  );
  node.value = value ?? '';
  return node;
}

export function chip(text, tone = 'muted') {
  return el('span', { class: `chip ${tone}` }, text);
}

export function kpi(label, value, note, tone = '') {
  return el(
    'div',
    { class: `kpi ${tone}` },
    el('span', { class: 'kpi-label' }, label),
    el('strong', { class: 'kpi-value' }, value),
    note ? el('span', { class: 'kpi-note' }, note) : null,
  );
}

export function table(headers, rows, { compact = false } = {}) {
  return el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: compact ? 'table compact' : 'table' },
      el('thead', {}, el('tr', {}, ...headers.map((head) => el('th', {}, head)))),
      el(
        'tbody',
        {},
        ...rows.map((cells) => el('tr', {}, ...cells.map((cell) => el('td', {}, cell)))),
      ),
    ),
  );
}

export function emptyMessage(text, actionLabel, onAction) {
  return el(
    'div',
    { class: 'empty' },
    el('p', {}, text),
    actionLabel ? el('button', { class: 'btn', onclick: onAction }, actionLabel) : null,
  );
}

export function pageHead(title, ...actions) {
  return el(
    'div',
    { class: 'page-head' },
    el('h2', {}, title),
    el('span', { class: 'spacer' }),
    ...actions,
  );
}

export function button(label, onClick, variant = '') {
  return el('button', { class: `btn ${variant}`.trim(), type: 'button', onclick: onClick }, label);
}

export function banner(text, tone = 'info') {
  return el('div', { class: `banner ${tone}` }, text);
}

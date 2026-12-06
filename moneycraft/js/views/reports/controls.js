// Shared report state, the one period control and the account helpers every
// detail report reads. Keeping them here means a range change in one card is a
// range change everywhere, instead of four inputs drifting apart.

import { el, todayISO } from '../../lib.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { card, field, select } from '../../ui.js';

const PERIODS = [
  { value: 'month', label: 'This month' },
  { value: 'last', label: 'Last month' },
  { value: 'quarter', label: 'This quarter' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom dates' },
];

export function periodCard(ctx) {
  return el(
    'div',
    { class: 'no-print' },
    card(
      'Period',
      el(
        'div',
        { class: 'form-grid' },
        field(
          'Range',
          select(PERIODS, ui.period, (value) => {
            ui.period = value;
            if (value !== 'custom') {
              ui.from = '';
              ui.to = '';
            }
            ctx.refresh();
          }),
        ),
        field(
          'From',
          el('input', {
            type: 'date',
            value: ui.from,
            onchange: (event) => {
              ui.period = 'custom';
              ui.from = event.target.value || ui.from;
              if (ui.to && ui.from > ui.to) ui.to = ui.from;
              ctx.refresh();
            },
          }),
        ),
        field(
          'To',
          el('input', {
            type: 'date',
            value: ui.to,
            onchange: (event) => {
              ui.period = 'custom';
              ui.to = event.target.value || ui.to;
              if (ui.from && ui.to < ui.from) ui.from = ui.to;
              ctx.refresh();
            },
          }),
        ),
        field(
          'Show months with no activity',
          el('input', {
            type: 'checkbox',
            checked: ui.showEmptyMonths,
            onchange: (event) => {
              ui.showEmptyMonths = event.target.checked;
              ctx.refresh();
            },
          }),
          'Adds a column for every month in the period, even when nothing was posted.',
        ),
      ),
    ),
  );
}

export const ui = {
  period: 'month',
  from: '',
  to: '',
  accountId: '',
  statementFrom: '',
  statementTo: '',
  chequeAccountId: '',
  reconAccountId: '',
  reconId: '',
  // A wide period is mostly empty months, so the cards hide them until asked.
  showEmptyMonths: false,
  rebuilt: '',
};

export function currentRange() {
  if (!ui.from || !ui.to) {
    const range = model.reportRange(ui.period, todayISO());
    ui.from = range.from;
    ui.to = range.to;
  }
  return { from: ui.from, to: ui.to };
}

export function openAccounts() {
  return state.data.accounts.filter((account) => !account.deleted && !account.archived);
}

export function accountPicker(value, onChange) {
  return select(
    openAccounts().map((account) => ({ value: account.id, label: account.name })),
    value,
    onChange,
  );
}

export function safeName(value) {
  return String(value || 'account').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
}


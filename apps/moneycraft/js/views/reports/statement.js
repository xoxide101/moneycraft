// One account's statement for the statement's own dates, plus its CSV.

import { download, el, fmtDate, fmtMoney, toCsv } from '../../lib.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { button, card, chip, field, kpi, table } from '../../ui.js';
import { accountPicker, currentRange, openAccounts, safeName, ui } from './controls.js';

export function statementCard(ctx, currency) {
  const accounts = openAccounts();
  if (!accounts.length) return null;
  if (!accounts.some((account) => account.id === ui.accountId)) ui.accountId = accounts[0].id;
  const account = accounts.find((entry) => entry.id === ui.accountId);
  const period = currentRange();
  // The statement keeps its own dates: the period card above moves the other
  // reports, but a statement is usually asked for one bank period.
  if (!ui.statementFrom) ui.statementFrom = period.from;
  if (!ui.statementTo) ui.statementTo = period.to;
  if (ui.statementFrom > ui.statementTo) ui.statementFrom = ui.statementTo;
  const statement = model.accountStatement(
    account,
    state.data.transactions,
    state.data.categories,
    { from: ui.statementFrom, to: ui.statementTo },
  );
  const money = (value) => fmtMoney(value, statement.currency || currency);
  const ownDates = statement.from !== period.from || statement.to !== period.to;

  return card(
    'Account statement',
    el(
      'div',
      { class: 'toolbar no-print' },
      field('Account', accountPicker(ui.accountId, (value) => {
        ui.accountId = value;
        ctx.refresh();
      })),
      field(
        'From',
        el('input', {
          type: 'date',
          value: ui.statementFrom,
          onchange: (event) => {
            ui.statementFrom = event.target.value || ui.statementFrom;
            if (ui.statementFrom > ui.statementTo) ui.statementTo = ui.statementFrom;
            ctx.refresh();
          },
        }),
      ),
      field(
        'To',
        el('input', {
          type: 'date',
          value: ui.statementTo,
          onchange: (event) => {
            ui.statementTo = event.target.value || ui.statementTo;
            if (ui.statementTo < ui.statementFrom) ui.statementFrom = ui.statementTo;
            ctx.refresh();
          },
        }),
      ),
      el('span', { class: 'spacer' }),
      ownDates
        ? button(
            'Use period',
            () => {
              ui.statementFrom = period.from;
              ui.statementTo = period.to;
              ctx.refresh();
            },
            'ghost',
          )
        : null,
      button('Export CSV', () => exportStatement(statement), 'ghost'),
    ),
    el(
      'p',
      { class: 'muted' },
      `${account.name}${account.code ? ` · ${account.code}` : ''} · ${fmtDate(statement.from)} → ${fmtDate(
        statement.to,
      )}. ${statement.count} row${statement.count === 1 ? '' : 's'}${
        statement.uncleared ? `, ${statement.uncleared} uncleared` : ''
      }. These are the statement's own dates; the opening balance includes everything posted before them.`,
    ),
    el(
      'div',
      { class: 'grid cols-4' },
      kpi('Opening', money(statement.opening), 'before the period'),
      kpi('Money in', money(statement.totalIn), 'posted in', 'ok'),
      kpi('Money out', money(statement.totalOut), 'posted out'),
      kpi('Closing', money(statement.closing), 'after the period'),
    ),
    statement.rows.length
      ? table(
          ['Date', 'Payee', 'Category', 'Cleared', 'Amount', 'Balance'],
          [
            ...statement.rows.map((tx) => [
              fmtDate(tx.date),
              el(
                'div',
                {},
                tx.payee || '—',
                tx.notes ? el('div', { class: 'muted' }, tx.notes) : null,
              ),
              tx.category,
              tx.cleared ? chip('Cleared', 'ok') : chip('Pending', 'warn'),
              el(
                'span',
                { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` },
                money(tx.amount),
              ),
              el('span', { class: 'num' }, money(tx.running)),
            ]),
            [
              el('strong', {}, 'Closing'),
              el('strong', {}, ''),
              el('strong', {}, ''),
              el('strong', {}, ''),
              el('strong', { class: 'num' }, money(statement.net)),
              el('strong', { class: 'num' }, money(statement.closing)),
            ],
          ],
        )
      : el('p', { class: 'muted' }, 'No transactions on this account in the period.'),
  );
}


function exportStatement(statement) {
  download(
    `moneycraft-statement-${safeName(statement.account?.name)}-${statement.from}-to-${statement.to}.csv`,
    toCsv(model.statementCsvRows(statement)),
    'text/csv;charset=utf-8',
  );
}


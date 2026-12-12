// The cheque register: every register row that carries a cheque number.

import { csvMoney, download, el, fmtDate, fmtMoney, toCsv } from '../../lib.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { button, card, chip, field, kpi, select, table } from '../../ui.js';
import { historyLink } from '../../audit.js';
import { openAccounts, ui } from './controls.js';

export function chequeCard(ctx, currency, range) {
  const accounts = openAccounts();
  if (!accounts.length) return null;
  const register = model.chequeRegister(state.data.transactions, accounts, {
    from: range.from,
    to: range.to,
    accountId: ui.chequeAccountId,
  });
  const money = (value) => fmtMoney(value, currency);

  return card(
    `Cheque register · ${fmtDate(register.from)} → ${fmtDate(register.to)}`,
    el(
      'div',
      { class: 'toolbar no-print' },
      field(
        'Account',
        select(
          [
            { value: '', label: 'All accounts' },
            ...accounts.map((account) => ({ value: account.id, label: account.name })),
          ],
          ui.chequeAccountId,
          (value) => {
            ui.chequeAccountId = value;
            ctx.refresh();
          },
        ),
      ),
      el('span', { class: 'spacer' }),
      button('Export CSV', () => exportCheques(register), 'ghost'),
    ),
    el(
      'p',
      { class: 'muted' },
      'Register rows with a cheque number, in date order and then by number. Record the number on the transaction form to list a cheque here.',
    ),
    el(
      'div',
      { class: 'grid cols-3' },
      kpi('Cheques', String(register.count), 'in this period'),
      kpi('Cheques out', money(register.out), 'paid by cheque'),
      kpi('Net', money(register.total), 'including any cheques received'),
    ),
    register.rows.length
      ? table(
          ['Date', 'Cheque no.', 'Payee', 'Account', 'Category', 'Cleared', 'Amount', ''],
          register.rows.map((tx) => [
            fmtDate(tx.date),
            el('strong', {}, String(tx.checkNumber)),
            tx.payee || '—',
            tx.account,
            tx.transferId ? 'Transfer' : state.categoryName(tx.categoryId),
            tx.cleared ? chip('Cleared', 'ok') : chip('Pending', 'warn'),
            el(
              'span',
              { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` },
              money(Number(tx.amount) || 0),
            ),
            historyLink('transaction', tx, `Cheque ${tx.checkNumber}`),
          ]),
        )
      : el('p', { class: 'muted' }, 'No cheques recorded in this period.'),
  );
}


function exportCheques(register) {
  const rows = [['date', 'cheque_number', 'payee', 'account', 'category', 'cleared', 'amount']];
  for (const tx of register.rows) {
    rows.push([
      tx.date,
      tx.checkNumber,
      tx.payee || '',
      tx.account,
      tx.transferId ? 'Transfer' : state.categoryName(tx.categoryId),
      tx.cleared ? 'yes' : 'no',
      csvMoney(tx.amount),
    ]);
  }
  rows.push(['total', '', '', '', '', '', csvMoney(register.total)]);
  download(
    `moneycraft-cheques-${register.from}-to-${register.to}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}


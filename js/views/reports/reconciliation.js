// A saved reconciliation as it stands today, with a rebuild that re-saves it
// from the register instead of leaving the drift unexplained.

import { csvMoney, download, el, fmtDate, fmtMoney, toCsv, todayISO } from '../../lib.js';
import * as reconcile from '../../reconcile.js';
import * as state from '../../state.js';
import { scheduleSync } from '../../sync.js';
import { banner, button, card, field, kpi, select, table } from '../../ui.js';
import { accountPicker, openAccounts, safeName, ui } from './controls.js';
import { historyLink } from '../../audit.js';

export function reconciliationCard(ctx, currency) {
  const accounts = openAccounts();
  if (!accounts.length) return null;
  if (!accounts.some((account) => account.id === ui.reconAccountId)) {
    ui.reconAccountId = accounts[0].id;
  }
  const account = accounts.find((entry) => entry.id === ui.reconAccountId);
  const history = reconcile.reconciliationHistory(state.data.reconciliations || [], account.id);
  const saved = history.find((row) => row.id === ui.reconId) || history[0] || null;
  const money = (value) => fmtMoney(value, account.currency || currency);

  const savedView = saved
    ? reconcile.savedRows(saved, account, state.data.transactions)
    : { rows: [], changed: [], closing: 0, drift: 0 };
  const lines = savedView.rows;
  const drift = savedView.drift;
  const changed = savedView.changed;
  const reasonText = Object.entries(
    changed.reduce((all, row) => {
      all[row.reason] = (all[row.reason] || 0) + 1;
      return all;
    }, {}),
  )
    .map(([reason, count]) => `${count} ${reason}`)
    .join(', ');

  return card(
    'Reconciliation detail',
    el(
      'div',
      { class: 'toolbar no-print' },
      field(
        'Account',
        accountPicker(ui.reconAccountId, (value) => {
          ui.reconAccountId = value;
          ui.reconId = '';
          ui.rebuilt = '';
          ctx.refresh();
        }),
      ),
      history.length
        ? field(
            'Saved reconciliation',
            select(
              history.map((row) => ({
                value: row.id,
                label: `${fmtDate(row.statementDate)} · ${money(row.statementBalance)}`,
              })),
              saved?.id || '',
              (value) => {
                ui.reconId = value;
                ui.rebuilt = '';
                ctx.refresh();
              },
            ),
          )
        : el('span'),
      el('span', { class: 'spacer' }),
      saved && (changed.length || drift !== 0)
        ? button(
            'Rebuild this reconciliation',
            () => void rebuildReconciliation(ctx, account, saved),
            'ghost',
          )
        : null,
      saved ? button('Export CSV', () => exportReconciliation(saved, lines, account), 'ghost') : null,
      saved ? historyLink('reconciliation', saved, `Statement ${saved.statementDate}`) : null,
    ),
    ui.rebuilt ? banner(ui.rebuilt, 'ok') : null,
    saved
      ? el(
          'p',
          { class: 'muted' },
          `${account.name} · statement ${fmtDate(saved.statementDate)}. The cleared rows below are the ones this reconciliation locked.`,
        )
      : el(
          'p',
          { class: 'muted' },
          `No reconciliation has been saved for ${account.name} yet. Open Register → Reconcile to close a statement.`,
        ),
    saved
      ? el(
          'div',
          { class: 'grid cols-4' },
          kpi('Statement', money(saved.statementBalance), fmtDate(saved.statementDate)),
          kpi('Cleared balance', money(saved.clearedBalance), 'in the register'),
          kpi(
            'Difference',
            money(saved.difference),
            saved.difference === 0 ? 'balanced' : 'not balanced',
            saved.difference === 0 ? 'ok' : 'danger',
          ),
          kpi('Rows locked', String(lines.length), 'cleared at this date'),
        )
      : null,
    saved && changed.length
      ? el(
          'p',
          { class: 'muted' },
          `${changed.length} row${changed.length === 1 ? '' : 's'} saved with this reconciliation changed since: ${reasonText}. They are not counted in the locked list below; the figures above are the saved ones.`,
        )
      : null,
    saved && drift !== 0
      ? el(
          'p',
          { class: 'muted' },
          `The rows still locked by this reconciliation now run to ${money(
            savedView.closing,
          )}, ${money(Math.abs(drift))} ${drift > 0 ? 'above' : 'below'} the saved cleared balance. The figures above are the saved ones.`,
        )
      : null,
    saved
      ? lines.length
        ? table(
            ['Date', 'Payee', 'Amount', 'Balance'],
            lines.map(({ tx, running: balance }) => [
              fmtDate(tx.date),
              el('div', {}, tx.payee || '—', tx.notes ? el('div', { class: 'muted' }, tx.notes) : null),
              el(
                'span',
                { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` },
                money(tx.amount),
              ),
              el('span', { class: 'num' }, money(balance)),
            ]),
          )
        : el('p', { class: 'muted' }, 'No cleared rows are stored with this reconciliation.')
      : null,
  );
}

/**
 * What re-saving a reconciliation would write: the statement balance and its
 * date stay, the cleared balance and the locked row list are recomputed from
 * the register. Nothing is deleted, so the history keeps the original
 * record's identity and note (a note is added only when the rebuild leaves a
 * difference that the old note did not explain).
 */
export function rebuildPatch(account, saved, transactions = [], now = todayISO()) {
  const summary = reconcile.reconcileSummary(
    account,
    transactions,
    saved.statementDate,
    saved.statementBalance,
  );
  const ids = reconcile.transactionIdsFor(account.id, transactions, saved.statementDate);
  return {
    summary,
    ids,
    patch: {
      ...saved,
      clearedBalance: summary.cleared,
      difference: summary.difference,
      transactionIds: JSON.stringify(ids),
      notes:
        saved.notes ||
        (summary.difference
          ? `Rebuilt on ${now}: the register changed since this reconciliation was saved.`
          : ''),
      rev: saved.rev ?? 0,
      createdAt: saved.createdAt ?? new Date().toISOString(),
    },
  };
}

/** Re-save the reconciliation after asking, then show what was rebuilt. */
async function rebuildReconciliation(ctx, account, saved) {
  const { summary, ids, patch } = rebuildPatch(account, saved, state.data.transactions);
  const ok = confirm(
    `Rebuild the reconciliation for ${account.name} at ${fmtDate(saved.statementDate)}?\n\n` +
      `The statement balance stays ${fmtMoney(saved.statementBalance, account.currency || 'USD')}. ` +
      `The cleared balance and the ${ids.length} locked row${ids.length === 1 ? '' : 's'} are recalculated from the register.`,
  );
  if (!ok) return;

  await state.commit('reconciliation', patch, 'update');
  scheduleSync();
  ui.rebuilt = `Rebuilt the reconciliation at ${fmtDate(saved.statementDate)}: ${ids.length} row${
    ids.length === 1 ? '' : 's'
  }, cleared balance ${fmtMoney(summary.cleared, account.currency || 'USD')}${
    summary.difference ? `, still ${fmtMoney(summary.difference, account.currency || 'USD')} out` : ''
  }.`;
  ctx.refresh();
}


function exportReconciliation(saved, lines, account) {
  const rows = [['account', 'statement_date', 'date', 'payee', 'amount', 'balance']];
  for (const { tx, running } of lines) {
    rows.push([
      account.name,
      saved.statementDate,
      tx.date,
      tx.payee || '',
      csvMoney(tx.amount),
      csvMoney(running),
    ]);
  }
  download(
    `moneycraft-reconciliation-${safeName(account.name)}-${saved.statementDate}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}


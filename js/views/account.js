// One account's own page: the running ledger (balance after every row), the
// cleared/uncleared split, and the reconciliation history that belongs to it.
// Reached from Home and Settings; the Register still lists every account.

import { el, fmtDate, fmtMoney } from '../lib.js';
import * as state from '../state.js';
import * as reconcile from '../reconcile.js';
import { accountLedger } from '../ledger.js';
import { accountTypeClassLabel, accountTypeLabel } from '../accountTypes.js';
import { button, card, chip, emptyMessage, field, kpi, pageHead, select, table } from '../ui.js';

const ui = { accountId: '', sort: 'dateDesc', routeQuery: '' };

export function render(root, ctx) {
  applyRouteParams();

  const accounts = state.data.accounts
    .filter((account) => !account.deleted)
    .sort((a, b) => String(a.code || 'zzz').localeCompare(String(b.code || 'zzz')));

  if (!accounts.length) {
    root.append(
      pageHead('Account ledger'),
    );
    root.append(
      card(
        null,
        emptyMessage('Add an account first.', 'Open settings', () => ctx.navigate('settings')),
      ),
    );
    return;
  }

  const account = accounts.find((row) => row.id === ui.accountId) || accounts[0];
  ui.accountId = account.id;
  const currency = account.currency || 'USD';
  const ledger = accountLedger(account, state.data.transactions, { sort: ui.sort });
  const history = (state.data.reconciliations || [])
    .filter((row) => row.accountId === account.id && !row.deleted)
    .sort((a, b) => String(b.statementDate).localeCompare(String(a.statementDate)));

  root.append(
    pageHead(
      'Account ledger',
      button(
        'Reconcile',
        () => ctx.navigate(`transactions?reconcile=1&account=${account.id}`),
        'primary',
      ),
      button('Register', () => ctx.navigate(`transactions?account=${account.id}`), 'ghost'),
    ),
  );

  root.append(
    card(
      account.name,
      el(
        'p',
        { class: 'muted' },
        `${accountTypeLabel(account.type)} · ${accountTypeClassLabel(account.type)} · ${currency}` +
          (account.code ? ` · code ${account.code}` : ''),
      ),
      accounts.length > 1
        ? field(
            'Account',
            select(
              accounts.map((row) => ({ value: row.id, label: row.name })),
              account.id,
              (value) => {
                ui.accountId = value;
                ctx.refresh();
              },
            ),
          )
        : null,
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Balance', fmtMoney(ledger.balance, currency), `${ledger.total} rows`),
        kpi(
          'Cleared',
          fmtMoney(ledger.clearedBalance, currency),
          `${ledger.total - ledger.unclearedCount} cleared rows`,
        ),
        kpi(
          'Uncleared',
          fmtMoney(ledger.uncleared, currency),
          `${ledger.unclearedCount} pending rows`,
          ledger.unclearedCount ? 'warn' : '',
        ),
        kpi(
          'Last reconciled',
          account.reconciledThrough ? fmtDate(account.reconciledThrough) : 'Never',
          account.reconciledThrough ? 'locked through that date' : 'no statement saved yet',
          account.reconciledThrough ? '' : 'warn',
        ),
      ),
      el(
        'div',
        { class: 'row-actions' },
        el('span', { class: 'muted' }, `In ${fmtMoney(ledger.income, currency)} · out ${fmtMoney(ledger.spending, currency)}`),
      ),
    ),
  );

  root.append(
    card(
      'Ledger',
      el(
        'div',
        { class: 'toolbar' },
        field(
          'Order',
          select(
            [
              { value: 'dateDesc', label: 'Newest first' },
              { value: 'dateAsc', label: 'Oldest first' },
            ],
            ui.sort,
            (value) => {
              ui.sort = value;
              ctx.refresh();
            },
          ),
        ),
        el('span', { class: 'spacer' }),
        el('span', { class: 'kpi-note' }, `${ledger.total} rows · opening ${fmtMoney(ledger.opening, currency)}`),
      ),
      ledger.rows.length
        ? table(
            ['Date', 'Payee', 'Category', 'Status', 'Amount', 'Balance'],
            ledger.rows.map(({ tx, balance }) => [
              fmtDate(tx.date),
              tx.payee || '—',
              tx.transferId ? chip('Transfer', 'info') : state.categoryName(tx.categoryId),
              tx.cleared ? chip('Cleared', 'ok') : chip('Pending', 'warn'),
              el(
                'span',
                { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` },
                fmtMoney(tx.amount, currency),
              ),
              el(
                'span',
                { class: `num ${balance < 0 ? 'amount-neg' : ''}` },
                fmtMoney(balance, currency),
              ),
            ]),
          )
        : emptyMessage('No transactions on this account yet.', 'Open the register', () =>
            ctx.navigate(`transactions?account=${account.id}`),
          ),
      ledger.truncated
        ? el(
            'p',
            { class: 'muted' },
            `Showing the latest ${ledger.rows.length} of ${ledger.total} rows. Open the register for the rest.`,
          )
        : null,
    ),
  );

  root.append(
    card(
      'Reconciliation history',
      history.length
        ? table(
            ['Statement date', 'Closing balance', 'Cleared', 'Difference', 'Rows'],
            history.map((row) => [
              fmtDate(row.statementDate),
              el('span', { class: 'num' }, fmtMoney(row.statementBalance, currency)),
              el('span', { class: 'num' }, fmtMoney(row.clearedBalance, currency)),
              el(
                'span',
                { class: `num ${Number(row.difference) ? 'amount-neg' : 'amount-pos'}` },
                fmtMoney(row.difference, currency),
              ),
              String(reconcile.savedIds(row).length),
            ]),
          )
        : el('p', { class: 'muted' }, 'No saved reconciliations for this account yet.'),
    ),
  );
}

export function commands(ctx) {
  const account =
    state.data.accounts.find((row) => row.id === ui.accountId && !row.deleted) ||
    state.data.accounts.find((row) => !row.deleted);
  const query = account ? `account=${account.id}` : '';

  return [
    {
      label: 'Record',
      items: [
        { label: 'New transaction', run: () => ctx.navigate(`transactions?new=1${query ? `&${query}` : ''}`) },
        { label: 'Transfer', run: () => ctx.navigate('transactions?new=transfer') },
      ],
    },
    {
      label: 'Review',
      items: [
        { label: 'Reconcile', run: () => ctx.navigate(`transactions?reconcile=1${query ? `&${query}` : ''}`) },
        { label: 'Register', run: () => ctx.navigate(`transactions${query ? `?${query}` : ''}`) },
      ],
    },
    {
      label: 'Accounts',
      items: [
        { label: 'All accounts', run: () => ctx.navigate('settings') },
        { label: 'Starting balances', run: () => ctx.navigate('opening') },
        { label: 'Import statement', run: () => ctx.navigate('import') },
      ],
    },
  ];
}

function applyRouteParams() {
  const query = String(location.hash.split('?')[1] || '');
  if (!query || query === ui.routeQuery) return;
  const account = new URLSearchParams(query).get('account');
  if (
    account &&
    state.data.accounts.some((row) => row.id === account && !row.deleted)
  ) {
    ui.accountId = account;
  }
  ui.routeQuery = query;
}

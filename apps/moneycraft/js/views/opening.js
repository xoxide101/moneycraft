// Starting balances: the one place to type the opening figures left by another
// system, with the check that matters — assets must equal liabilities plus
// equity. Receivables, inventory and payables are not here because open
// invoices, bills and stock already calculate them.

import { dateProblem, el, fmtMoney, parseMoney, todayISO } from '../lib.js';
import * as state from '../state.js';
import { scheduleSync } from '../sync.js';
import {
  accountTypeClassLabel,
  accountTypeLabel,
  openingBalanceFor,
  openingBalanceInput,
} from '../accountTypes.js';
import { startingBalances } from '../ledger.js';
import {
  banner,
  button,
  card,
  emptyMessage,
  field,
  input,
  kpi,
  pageHead,
  table,
} from '../ui.js';

const DATE_KEY = 'moneycraft.opening.date';
const CLASS_ORDER = { asset: 0, liability: 1, equity: 2 };

const ui = { draft: {}, date: null, notice: '', error: '' };

export function render(root, ctx) {
  const accounts = state.data.accounts.filter((account) => !account.deleted);
  root.append(
    pageHead('Starting balances', button('Accounts', () => ctx.navigate('settings'), 'ghost')),
  );

  if (!accounts.length) {
    root.append(
      card(
        null,
        emptyMessage('Add your accounts first.', 'Open accounts', () => ctx.navigate('settings')),
      ),
    );
    return;
  }

  if (ui.date === null) {
    try {
      ui.date = localStorage.getItem(DATE_KEY) || todayISO();
    } catch {
      ui.date = todayISO();
    }
  }

  const book = startingBalances(state.data);
  for (const row of book.rows) {
    if (!(row.account.id in ui.draft)) ui.draft[row.account.id] = display(row);
  }

  const rows = [...book.rows].sort(
    (a, b) =>
      CLASS_ORDER[a.classification] - CLASS_ORDER[b.classification] ||
      String(a.account.name).localeCompare(String(b.account.name)),
  );
  const currency = accounts[0]?.currency || 'USD';

  const save = async () => {
    const dateIssue = dateProblem(ui.date, { field: 'Books start date' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    const updates = [];
    for (const row of book.rows) {
      const raw = ui.draft[row.account.id];
      let cents = 0;
      if (String(raw ?? '').trim() !== '') {
        const parsed = parseMoney(raw);
        if (parsed === null) {
          ui.error = `${row.account.name}: enter a number, or leave it blank for zero.`;
          ctx.refresh();
          return;
        }
        cents = parsed;
      }
      // A card or loan is shown as what you owe; store it as a negative balance.
      const next = openingBalanceFor(row.account.type, cents);
      if (next !== (Number(row.account.openingBalance) || 0)) {
        updates.push({
          entity: 'account',
          type: 'update',
          row: { ...row.account, openingBalance: next },
        });
      }
    }

    if (updates.length) await state.commitMany(updates);
    try {
      localStorage.setItem(DATE_KEY, ui.date);
    } catch {
      /* private mode: the date is a note, not part of the books */
    }
    ui.notice = updates.length
      ? `${updates.length} opening balance${updates.length === 1 ? '' : 's'} saved.`
      : 'No opening balances changed.';
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  root.append(
    card(
      'Books start',
      el(
        'p',
        { class: 'muted' },
        'Type the balances your books start with. A card or loan is entered as what you owe (a positive number) and stored as a credit balance. Transactions dated after this point add to these figures; the date itself is a note for you.',
      ),
      ui.notice ? banner(ui.notice, 'info') : null,
      ui.error ? banner(ui.error, 'danger') : null,
      el(
        'div',
        { class: 'form-grid' },
        field(
          'Books start date',
          el('input', {
            type: 'date',
            value: ui.date,
            onchange: (event) => {
              ui.date = event.target.value || todayISO();
              try {
                localStorage.setItem(DATE_KEY, ui.date);
              } catch {
                /* nothing to remember */
              }
            },
          }),
          'A note on this page; opening balances are the starting point either way.',
        ),
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Assets', fmtMoney(book.totalAssets, currency), 'what you own'),
        kpi('Liabilities', fmtMoney(book.totalLiabilities, currency), 'what you owe'),
        kpi('Equity', fmtMoney(book.totalEquity, currency), 'the owner’s stake'),
        kpi(
          'Difference',
          fmtMoney(book.difference, currency),
          book.balanced ? 'assets = liabilities + equity' : 'adjust a balance or equity',
          book.balanced ? 'ok' : 'warn',
        ),
      ),
      !book.balanced
        ? banner(
            `Assets (${fmtMoney(book.totalAssets, currency)}) do not equal liabilities plus equity (${fmtMoney(
              book.totalLiabilities + book.totalEquity,
              currency,
            )}). Adjust an opening balance, or add an equity account for the difference.`,
            'warn',
          )
        : null,
      table(
        ['Account', 'Class', 'Opening balance'],
        rows.map((row) => [
          el(
            'div',
            {},
            row.account.name,
            el('div', { class: 'muted' }, accountTypeLabel(row.account.type)),
          ),
          accountTypeClassLabel(row.account.type),
          el('input', {
            type: 'text',
            inputmode: 'decimal',
            value: ui.draft[row.account.id],
            placeholder: '0.00',
            oninput: (event) => (ui.draft[row.account.id] = event.target.value),
          }),
        ]),
      ),
      book.derived.length
        ? el(
            'p',
            { class: 'muted' },
            `Calculated from documents, so not edited here: ${book.derived
              .map((row) => row.account.name)
              .join(', ')}. Receivables come from open invoices, inventory from stock, and payables from open bills.`,
          )
        : null,
      el(
        'div',
        { class: 'row-actions' },
        button('Save starting balances', save, 'primary'),
        button('Open accounts', () => ctx.navigate('settings'), 'ghost'),
      ),
    ),
  );
}

export function commands(ctx) {
  return [
    {
      label: 'Accounts',
      items: [
        { label: 'All accounts', run: () => ctx.navigate('settings') },
        { label: 'Account ledger', run: () => ctx.navigate('account') },
      ],
    },
    {
      label: 'Records',
      items: [
        { label: 'Register', run: () => ctx.navigate('transactions') },
        { label: 'Recurring', run: () => ctx.navigate('recurring') },
        { label: 'Import statement', run: () => ctx.navigate('import') },
      ],
    },
  ];
}

/** Liabilities read as money owed; everything else keeps its signed balance. */
function display(row) {
  const cents = openingBalanceInput(row.account.type, row.opening);
  return cents ? (cents / 100).toFixed(2) : '';
}

// Accounts card: the account list, the shared account form, the custom-type
// panel, and the reconciliation lock with its unlock action.

import { el, fmtDate, fmtMoney } from '../../lib.js';
import * as state from '../../state.js';
import * as model from '../../model.js';
import { scheduleSync } from '../../sync.js';
import { historyLink } from '../../audit.js';
import { banner, button, card, chip, field, input, select, table } from '../../ui.js';
import {
  ACCOUNT_CLASSES,
  CUSTOM_TYPE_LIMIT,
  CUSTOM_TYPE_NAME_MAX,
  accountClassInfo,
  accountTypeClass,
  accountTypeClassLabel,
  accountTypeDescription,
  accountTypeLabel,
  accountTypeNormal,
  accountTypeReference,
  customTypeValue,
  followTypeCode,
  isCustomType,
} from '../../accountTypes.js';
import { accountDraft, accountFields, accountProblem, accountRow } from '../../accountForm.js';
import { ui } from './shared.js';

export function accountCard(ctx, currency) {
  const editing = ui.accountEdit;
  if (!editing && !ui.accountDraft) ui.accountDraft = accountDraft(currency);
  const draft = editing || ui.accountDraft;
  // Saved custom values plus the one currently picked, so the picker keeps
  // showing a custom type even before this account is saved.
  const customTypes = [
    ...new Set([
      ...state.data.accounts
        .filter((account) => !account.deleted)
        .map((account) => account.type)
        .filter(isCustomType),
      ...(isCustomType(draft.type) ? [draft.type] : []),
    ]),
  ];

  const save = async () => {
    if (ui.saving) return;
    const problem = accountProblem(draft);
    if (problem) {
      ui.error = problem;
      ctx.refresh();
      return;
    }
    ui.saving = true;
    try {
      // The shared form builds the row, so an edit keeps every field it does
      // not show — reconciledThrough above all.
      await state.commit('account', accountRow(draft, editing), editing ? 'update' : 'create');
    } finally {
      ui.saving = false;
    }
    if (editing) ui.accountEdit = null;
    else ui.accountDraft = null;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  const rows = [...state.data.accounts]
    .sort((a, b) => String(a.code || 'zzz').localeCompare(String(b.code || 'zzz')))
    .map((account) => [
      account.code || '—',
      account.name,
      el(
        'div',
        {},
        chip(accountTypeLabel(account.type), 'info'),
        el('div', { class: 'muted' }, accountTypeClassLabel(account.type)),
        account.interestRateBp
          ? el('div', { class: 'muted' }, `${(account.interestRateBp / 100).toFixed(2)}% APR`)
          : null,
      ),
      account.currency,
      el('span', { class: 'num' }, fmtMoney(account.openingBalance, account.currency)),
      el(
        'span',
        { class: 'num' },
        fmtMoney(model.accountBalance(account, state.data.transactions), account.currency),
      ),
      el(
        'span',
        { class: 'num' },
        model.overdraftApplies(account)
          ? fmtMoney(account.overdraftLimit, account.currency)
          : el('span', { class: 'muted' }, '—'),
      ),
      account.reconciledThrough
        ? el(
            'div',
            {},
            fmtDate(account.reconciledThrough),
            el('div', { class: 'muted' }, 'locked'),
          )
        : el('span', { class: 'muted' }, '—'),
      el(
        'div',
        { class: 'row-actions' },
        el('a', { class: 'btn ghost', href: `#/account?account=${account.id}` }, 'Ledger'),
        historyLink('account', account, account.name),
        account.reconciledThrough
          ? button('Unlock', () => void unlockAccount(ctx, account), 'ghost')
          : null,
        button(
          'Edit',
          () => {
            // Edit a copy: typing or Cancel must not change the saved row.
            ui.accountEdit = { ...account };
            ui.accountDraft = null;
            ui.error = '';
            ctx.refresh();
          },
          'ghost',
        ),
        el(
          'button',
          {
            class: 'icon-btn',
            title: 'Delete account',
            onclick: async () => {
              const used = state.data.transactions.some((tx) => tx.accountId === account.id);
              if (used && !confirm(`${account.name} has transactions. Delete the account anyway?`)) return;
              if (!used && !confirm(`Delete ${account.name}?`)) return;
              await state.discard('account', account);
              // A form still holding the deleted row would save it straight back.
              if (ui.accountEdit?.id === account.id) ui.accountEdit = null;
              scheduleSync();
              ctx.refresh();
            },
          },
          '✕',
        ),
      ),
    ]);

  return card(
    'Accounts',
    el(
      'p',
      { class: 'muted' },
      'Codes follow the usual chart of accounts: 1000s cash and bank, 2000s credit and loans. Leave the code empty and it takes the suggested number for the type.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      ...accountFields(draft, { currency, customTypes, onRefresh: () => ctx.refresh() }),
    ),
    customTypePanel(ctx, draft, customTypes),
    el(
      'div',
      { class: 'row-actions' },
      editing
        ? button(
            'Cancel',
            () => {
              ui.accountEdit = null;
              ui.error = '';
              ctx.refresh();
            },
            'ghost',
          )
        : null,
      button(editing ? 'Save account' : 'Add account', save, 'primary'),
      button('Starting balances', () => ctx.navigate('opening'), 'ghost'),
    ),
    accountTypeHelp(),
    rows.length
      ? table(
          ['Code', 'Name', 'Type', 'Currency', 'Opening', 'Current', 'Overdraft', 'Reconciled', ''],
          rows,
        )
      : el('p', { class: 'muted' }, 'No accounts yet.'),
  );
}

/**
 * Remove the edit cut-off but keep the saved reconciliation history. The
 * Reconcile card offers the same action; doing it here saves a trip.
 */
async function unlockAccount(ctx, account) {
  if (
    !confirm(
      `Unlock ${account.name} through ${fmtDate(account.reconciledThrough)}? The saved reconciliation history stays; only the edit lock is removed.`,
    )
  ) {
    return;
  }
  await state.commit('account', { ...account, reconciledThrough: null }, 'update');
  ui.notice = `${account.name} unlocked. You can edit older transactions again.`;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
}

/**
 * Room for one or two named types per class. The name is squeezed into the
 * stored value (x-a-office-equipment), so it syncs with the account and the
 * 24-character type column is not exceeded.
 */
function customTypePanel(ctx, draft, customTypes) {
  const className = accountClassInfo(ui.customDraft.class)?.label || 'Asset';
  const used = customTypes.filter(
    (value) => accountTypeClass(value)?.value === ui.customDraft.class,
  );

  const add = () => {
    const name = ui.customDraft.name.trim();
    const value = customTypeValue(ui.customDraft.class, name);
    if (!name) {
      ui.customDraft.error = 'Give the custom type a name.';
      ctx.refresh();
      return;
    }
    if (!value) {
      ui.customDraft.error = 'Use letters or numbers in the name.';
      ctx.refresh();
      return;
    }
    if (used.includes(value)) {
      ui.customDraft.error = `“${accountTypeLabel(value)}” already exists.`;
      ctx.refresh();
      return;
    }
    if (used.length >= CUSTOM_TYPE_LIMIT) {
      ui.customDraft.error = `${className} already has ${CUSTOM_TYPE_LIMIT} custom types. Change or remove one of those accounts first.`;
      ctx.refresh();
      return;
    }
    // The code follows the type here too. A custom type has no suggested code,
    // so a stale built-in number is cleared instead of mislabelling the account.
    followTypeCode(draft, value);
    ui.customDraft.name = '';
    ui.customDraft.error = '';
    ctx.refresh();
  };

  return el(
    'details',
    { class: 'custom-type' },
    el('summary', {}, `Add a custom type (${CUSTOM_TYPE_LIMIT} per class)`),
    el(
      'p',
      { class: 'muted' },
      'Only the name is yours; it is saved with the account, appears under the class you choose, and does not replace the built-in list.',
    ),
    ui.customDraft.error ? banner(ui.customDraft.error, 'warn') : null,
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Class',
        select(
          [
            { value: 'asset', label: 'Asset' },
            { value: 'liability', label: 'Liability' },
            { value: 'equity', label: 'Equity' },
          ],
          ui.customDraft.class,
          (value) => {
            ui.customDraft.class = value;
            ui.customDraft.error = '';
            ctx.refresh();
          },
        ),
      ),
      field(
        'Name',
        input({
          value: ui.customDraft.name,
          maxlength: CUSTOM_TYPE_NAME_MAX,
          placeholder: 'Office equipment',
          oninput: (event) => (ui.customDraft.name = event.target.value),
        }),
      ),
      el('div', { class: 'row-actions' }, button('Add custom type', add, 'ghost')),
    ),
    el(
      'p',
      { class: 'muted' },
      `${used.length} of ${CUSTOM_TYPE_LIMIT} custom ${className.toLowerCase()} types in use.`,
    ),
  );
}

/**
 * The accounting standard, in the words a non-accountant needs: the five
 * classes, their normal balance, and what every built-in type is for.
 */
function accountTypeHelp() {
  return el(
    'details',
    { class: 'type-reference' },
    el('summary', {}, 'What the account types mean (accounting standard)'),
    el(
      'p',
      { class: 'muted' },
      'Accounting sorts every account into five classes by its normal balance. Assets, liabilities and equity are the balance sheet; income and expenses are the profit and loss. Moneycraft records income and expenses as Categories, so the account list covers the three balance-sheet classes.',
    ),
    table(
      ['Class', 'Normal balance', 'What it covers'],
      ACCOUNT_CLASSES.map((row) => [row.label, row.normal, row.summary]),
    ),
    ...accountTypeReference().map((group) =>
      el(
        'div',
        { class: 'type-reference-block' },
        el('h3', {}, `${group.label} · normal ${group.types[0]?.normal || ''} balance`),
        table(
          ['Type', 'Code', 'What it is'],
          group.types.map((type) => [type.label, type.code, type.description]),
        ),
      ),
    ),
  );
}

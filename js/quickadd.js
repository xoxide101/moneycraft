// Android Fast Companion & Desktop Quick-Add Drawer (Alt+A or floating '+' FAB).
// Lets you record an Expense or Income in 3 taps with instant amount chips,
// Monarch auto-categorization as you type a payee, and an Android bottom dock.

import { el, fmtMoney, parseMoney, todayISO, uid } from './lib.js';
import * as state from './state.js';
import { scheduleSync } from './sync.js';
import { matchRuleForPayee } from './rules.js';
import { trialTransaction, trialTransfer } from './trial.js';

let drawer = null;
let ctxRef = null;
let draft = {
  kind: 'expense',
  amount: '',
  payee: '',
  accountId: '',
  toAccountId: '',
  categoryId: '',
  date: todayISO(),
  notes: '',
  ruleHint: '',
  trialResult: null,
};

function resetDraft() {
  const accounts = (state.data.accounts || []).filter((a) => !a.deleted && !a.archived);
  const fromId = accounts.find((a) => a.type === 'checking')?.id || accounts[0]?.id || '';
  const toId = accounts.find((a) => a.id !== fromId)?.id || '';
  draft = {
    kind: 'expense',
    amount: '',
    payee: '',
    accountId: fromId,
    toAccountId: toId,
    categoryId: '',
    date: todayISO(),
    notes: '',
    ruleHint: '',
    trialResult: null,
  };
}

export function openQuickAdd(presetKind = 'expense') {
  resetDraft();
  draft.kind = ['income', 'transfer'].includes(presetKind) ? presetKind : 'expense';
  renderDrawer();
  if (drawer) {
    drawer.hidden = false;
    drawer.querySelector('#qa-amount')?.focus();
  }
}

export function closeQuickAdd() {
  if (drawer) drawer.hidden = true;
}

async function saveQuickAdd(errEl) {
  const cents = Math.abs(parseMoney(draft.amount) || 0);
  const check =
    draft.kind === 'transfer'
      ? trialTransfer({ ...draft, cents }, state.data)
      : trialTransaction({ ...draft, cents }, state.data);
  if (!check.ok) {
    draft.trialResult = check;
    errEl.textContent = check.errors[0];
    errEl.hidden = false;
    renderDrawer();
    return;
  }
  const now = new Date().toISOString();
  if (draft.kind === 'transfer') {
    const transferId = uid();
    const fromLabel = state.accountLabel(draft.accountId);
    const toLabel = state.accountLabel(draft.toAccountId);
    await state.commitMany([
      {
        entity: 'transaction',
        type: 'create',
        row: {
          id: uid(),
          accountId: draft.accountId,
          categoryId: null,
          date: draft.date || todayISO(),
          payee: `Transfer to ${toLabel}`,
          amount: -cents,
          transferId,
          notes: draft.notes.trim(),
          cleared: false,
          rev: 0,
          createdAt: now,
        },
      },
      {
        entity: 'transaction',
        type: 'create',
        row: {
          id: uid(),
          accountId: draft.toAccountId,
          categoryId: null,
          date: draft.date || todayISO(),
          payee: `Transfer from ${fromLabel}`,
          amount: cents,
          transferId,
          notes: draft.notes.trim(),
          cleared: false,
          rev: 0,
          createdAt: now,
        },
      },
    ]);
    scheduleSync();
    closeQuickAdd();
    await ctxRef?.refresh?.();
    return;
  }

  const signed = draft.kind === 'income' ? cents : -cents;
  await state.commit(
    'transaction',
    {
      id: uid(),
      accountId: draft.accountId,
      categoryId: draft.categoryId || null,
      date: draft.date || todayISO(),
      payee: draft.payee.trim() || (draft.kind === 'income' ? 'Deposit' : 'Quick Expense'),
      amount: signed,
      notes: draft.notes.trim(),
      cleared: false,
      rev: 0,
      createdAt: now,
    },
    'create',
  );
  scheduleSync();
  closeQuickAdd();
  await ctxRef?.refresh?.();
}

function renderDrawer() {
  if (!drawer) return;
  const accounts = (state.data.accounts || []).filter((a) => !a.deleted && !a.archived);
  const categories = (state.data.categories || [])
    .filter((c) => !c.deleted && c.kind === draft.kind)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const currency = accounts[0]?.currency || 'USD';

  const errEl = el('div', { class: 'banner danger', hidden: true });
  const ruleBadge = el('div', { class: 'qa-rule-hint muted', hidden: !draft.ruleHint }, draft.ruleHint);

  const amountInput = el('input', {
    id: 'qa-amount',
    type: 'text',
    inputmode: 'decimal',
    class: 'qa-amount-input num',
    placeholder: '0.00',
    value: draft.amount,
    oninput: (e) => {
      draft.amount = e.target.value;
    },
  });

  const catSelect = el(
    'select',
    {
      id: 'qa-category',
      onchange: (e) => {
        draft.categoryId = e.target.value;
      },
    },
    el('option', { value: '' }, 'Uncategorised'),
    ...categories.map((c) =>
      el('option', { value: c.id, selected: c.id === draft.categoryId }, c.name),
    ),
  );

  const payeeInput = el('input', {
    id: 'qa-payee',
    type: 'text',
    placeholder: draft.kind === 'income' ? 'Client, Employer, Deposit…' : 'Coffee, Groceries, Vendor…',
    value: draft.payee,
    oninput: (e) => {
      draft.payee = e.target.value;
      const rule = matchRuleForPayee(draft.payee);
      if (rule && rule.categoryId) {
        draft.categoryId = rule.categoryId;
        catSelect.value = rule.categoryId;
        const catName = state.categoryName(rule.categoryId);
        draft.ruleHint = `⚡ Rule matched "${rule.match}" → ${catName}`;
        ruleBadge.textContent = draft.ruleHint;
        ruleBadge.hidden = false;
      } else {
        draft.ruleHint = '';
        ruleBadge.hidden = true;
      }
    },
  });

  const chips = [500, 1000, 2500, 5000, 10000].map((c) =>
    el(
      'button',
      {
        type: 'button',
        class: 'qa-chip',
        onclick: () => {
          draft.amount = (c / 100).toFixed(2);
          amountInput.value = draft.amount;
        },
      },
      fmtMoney(c, currency),
    ),
  );

  const form = el(
    'form',
    {
      class: 'qa-sheet',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Quick Add Transaction',
      onsubmit: (e) => {
        e.preventDefault();
        void saveQuickAdd(errEl);
      },
    },
    el(
      'div',
      { class: 'qa-head' },
      el('strong', {}, '⚡ Quick Entry (MS Money / Android Fast Mode)'),
      el('button', { type: 'button', class: 'btn ghost', onclick: () => closeQuickAdd() }, '✕'),
    ),
    el(
      'div',
      { class: 'qa-tabs qa-tabs-3' },
      el(
        'button',
        {
          type: 'button',
          class: `qa-tab${draft.kind === 'expense' ? ' active is-exp' : ''}`,
          onclick: () => {
            draft.kind = 'expense';
            draft.categoryId = '';
            draft.trialResult = null;
            renderDrawer();
          },
        },
        '− Expense',
      ),
      el(
        'button',
        {
          type: 'button',
          class: `qa-tab${draft.kind === 'income' ? ' active is-inc' : ''}`,
          onclick: () => {
            draft.kind = 'income';
            draft.categoryId = '';
            draft.trialResult = null;
            renderDrawer();
          },
        },
        '+ Income',
      ),
      el(
        'button',
        {
          type: 'button',
          class: `qa-tab${draft.kind === 'transfer' ? ' active is-trf' : ''}`,
          onclick: () => {
            draft.kind = 'transfer';
            draft.categoryId = '';
            draft.trialResult = null;
            renderDrawer();
          },
        },
        '⇄ Transfer',
      ),
    ),
    errEl,
    el('div', { class: 'qa-chips' }, ...chips),
    el(
      'div',
      { class: 'qa-grid' },
      el('label', { class: 'field' }, el('span', {}, 'Amount'), amountInput),
      draft.kind === 'transfer'
        ? el(
            'label',
            { class: 'field' },
            el('span', {}, 'To Account'),
            el(
              'select',
              {
                onchange: (e) => {
                  draft.toAccountId = e.target.value;
                },
              },
              ...accounts.map((a) =>
                el('option', { value: a.id, selected: a.id === draft.toAccountId }, a.name),
              ),
            ),
          )
        : el('label', { class: 'field' }, el('span', {}, 'Payee / Merchant'), payeeInput),
      el(
        'label',
        { class: 'field' },
        el('span', {}, draft.kind === 'transfer' ? 'From Account' : 'Account'),
        el(
          'select',
          {
            onchange: (e) => {
              draft.accountId = e.target.value;
            },
          },
          ...accounts.map((a) =>
            el('option', { value: a.id, selected: a.id === draft.accountId }, a.name),
          ),
        ),
      ),
      draft.kind === 'transfer'
        ? el(
            'label',
            { class: 'field' },
            el('span', {}, 'Date'),
            el('input', {
              type: 'date',
              value: draft.date,
              onchange: (e) => {
                draft.date = e.target.value || todayISO();
              },
            }),
          )
        : el('label', { class: 'field' }, el('span', {}, 'Category'), catSelect),
      draft.kind === 'transfer'
        ? null
        : el(
            'label',
            { class: 'field' },
            el('span', {}, 'Date'),
            el('input', {
              type: 'date',
              value: draft.date,
              onchange: (e) => {
                draft.date = e.target.value || todayISO();
              },
            }),
          ),
      el(
        'label',
        { class: 'field' },
        el('span', {}, 'Memo'),
        el('input', {
          type: 'text',
          placeholder: 'Optional note',
          value: draft.notes,
          oninput: (e) => {
            draft.notes = e.target.value;
          },
        }),
      ),
    ),
    ruleBadge,
    draft.trialResult ? renderTrialBox(draft.trialResult) : null,
    el(
      'div',
      { class: 'row-actions qa-actions' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn ghost',
          title: 'Validate double-entry Dr/Cr, account balance, and budget impact before committing',
          onclick: () => {
            const cents = Math.abs(parseMoney(draft.amount) || 0);
            draft.trialResult =
              draft.kind === 'transfer'
                ? trialTransfer({ ...draft, cents }, state.data)
                : trialTransaction({ ...draft, cents }, state.data);
            renderDrawer();
          },
        },
        '⚖ Trial / Validate',
      ),
      el('button', { type: 'button', class: 'btn ghost', onclick: () => closeQuickAdd() }, 'Cancel'),
      el(
        'button',
        { type: 'submit', class: 'btn primary' },
        draft.trialResult?.ok
          ? '✓ Commit & Post'
          : draft.kind === 'transfer'
            ? 'Post Transfer'
            : draft.kind === 'income'
              ? 'Save Income'
              : 'Save Expense',
      ),
    ),
  );

  drawer.replaceChildren(form);
}

function renderTrialBox(res) {
  const c = res.currency;
  return el(
    'div',
    { class: `qa-trial-box ${res.ok ? 'is-ok' : 'is-err'}` },
    el(
      'div',
      { class: 'qa-trial-head' },
      el('strong', {}, res.ok ? '✓ Trial Validation Passed (Dry Run — Not Committed Yet)' : '✕ Trial Validation Blocked'),
      el('span', { class: 'muted num' }, `Dr = Cr (${fmtMoney(res.cents, c)})`),
    ),
    el(
      'div',
      { class: 'qa-trial-grid' },
      el('div', {}, el('span', { class: 'muted' }, 'Debit (Dr): '), el('strong', {}, res.journal.debit)),
      el('div', {}, el('span', { class: 'muted' }, 'Credit (Cr): '), el('strong', {}, res.journal.credit)),
      ...(res.isTransfer
        ? [
            el(
              'div',
              {},
              el('span', { class: 'muted' }, `${res.fromName}: `),
              el('strong', { class: 'num' }, `${fmtMoney(res.fromBefore, c)} → ${fmtMoney(res.fromAfter, c)}`),
            ),
            el(
              'div',
              {},
              el('span', { class: 'muted' }, `${res.toName}: `),
              el('strong', { class: 'num' }, `${fmtMoney(res.toBefore, c)} → ${fmtMoney(res.toAfter, c)}`),
            ),
          ]
        : [
            el(
              'div',
              {},
              el('span', { class: 'muted' }, `${res.accountName}: `),
              el('strong', { class: 'num' }, `${fmtMoney(res.beforeBalance, c)} → ${fmtMoney(res.afterBalance, c)}`),
            ),
            res.budgetImpact
              ? el(
                  'div',
                  {},
                  el('span', { class: 'muted' }, `Budget (${res.budgetImpact.categoryName}): `),
                  el(
                    'strong',
                    { class: `num ${res.budgetImpact.nextRemaining < 0 ? 'amount-neg' : 'amount-pos'}` },
                    `${fmtMoney(res.budgetImpact.afterSpent, c)} / ${fmtMoney(res.budgetImpact.limit, c)}`,
                  ),
                )
              : null,
          ]),
    ),
    ...res.errors.map((e) => el('div', { class: 'qa-trial-msg is-err' }, `✕ ${e}`)),
    ...res.warnings.map((w) => el('div', { class: 'qa-trial-msg is-warn' }, `⚠ ${w}`)),
  );
}

export function initQuickAdd({ ctx }) {
  ctxRef = ctx;

  // Backdrop + drawer
  drawer = el('div', {
    class: 'mc-modal-backdrop no-print',
    id: 'qa-backdrop',
    hidden: true,
    onclick: (e) => {
      if (e.target === drawer) closeQuickAdd();
    },
  });
  document.body.append(drawer);

  // Floating Quick-Add FAB (desktop & Android)
  const fab = el(
    'button',
    {
      type: 'button',
      class: 'qa-fab no-print',
      id: 'qa-fab',
      title: 'Quick Add Expense / Income (Alt+A)',
      'aria-label': 'Quick Add Transaction',
      onclick: () => openQuickAdd('expense'),
    },
    '＋',
  );
  document.body.append(fab);

  // Android / Mobile Fast Companion Bottom Dock (auto-shown on mobile/touch widths)
  const dock = el(
    'nav',
    { class: 'android-dock no-print', id: 'android-dock', 'aria-label': 'Mobile quick navigation' },
    el('a', { href: '#/dashboard', class: 'ad-btn' }, el('span', {}, '🌿'), el('small', {}, 'Home')),
    el('a', { href: '#/transactions', class: 'ad-btn' }, el('span', {}, '📒'), el('small', {}, 'Register')),
    el(
      'button',
      { type: 'button', class: 'ad-btn ad-primary', onclick: () => openQuickAdd('expense') },
      el('span', {}, '＋'),
      el('small', {}, 'Quick'),
    ),
    el('a', { href: '#/planning', class: 'ad-btn' }, el('span', {}, '📅'), el('small', {}, 'Calendar')),
    el('a', { href: '#/scan', class: 'ad-btn' }, el('span', {}, '📷'), el('small', {}, 'Scan')),
  );
  document.body.append(dock);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && !drawer.hidden) {
      closeQuickAdd();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      openQuickAdd('expense');
    }
  });
}

// The planning side of Settings: recoding, the personal pack, budgets, the
// sender identities and the list of future integrations.

import { el, emailProblem, fmtMoney, monthKey, parseMoney, todayISO, uid } from '../../lib.js';
import * as state from '../../state.js';
import * as model from '../../model.js';
import { scheduleSync } from '../../sync.js';
import {
  getActiveIdentityId,
  getIdentities,
  removeIdentity,
  saveIdentity,
  setActiveIdentityId,
} from '../../config.js';
import { INTEGRATIONS } from '../../integrations.js';
import { PERSONAL_GROUP_COUNT, personalIncomeRecodePlan, starterPlan } from '../../personalcatalog.js';
import { recodeEntries, recodePlan } from '../../recoding.js';
import { banner, button, card, chip, field, input, select, table } from '../../ui.js';
import { ui } from './shared.js';

/* ------------------------------------------------------------- recoding */

export function recodeCard(ctx) {
  if (!ui.recodeDraft) ui.recodeDraft = { from: '', to: '', kind: 'all' };
  const draft = ui.recodeDraft;
  const plan = recodePlan(state.data.categories, draft);
  const personal = personalIncomeRecodePlan(state.data.categories);

  const sample = (moves) => {
    const shown = moves.slice(0, 4).map((move) => `${move.from} → ${move.to}`);
    return `${shown.join(', ')}${moves.length > shown.length ? `, +${moves.length - shown.length} more` : ''}`;
  };

  const apply = async (moves, notice) => {
    if (!moves.length) return;
    try {
      // One summary activity entry, not one per category.
      await state.commitMany(recodeEntries(moves), { activity: false });
      ui.notice = notice;
      ui.error = '';
      scheduleSync();
    } catch (err) {
      ui.error = err.message;
    }
    ctx.refresh();
  };

  const summary =
    !draft.from || !draft.to
      ? 'Type a prefix to see which categories would move.'
      : plan.problem ||
        `${plan.moves.length} ${plan.moves.length === 1 ? 'category would move' : 'categories would move'}: ${sample(plan.moves)}.${
          plan.conflicts.length
            ? ` ${plan.conflicts.length} would be skipped because the target code is already in use or longer than 16 characters: ${sample(plan.conflicts)}.`
            : ''
        }`;

  return card(
    'Recode category codes',
    el(
      'p',
      { class: 'muted' },
      'Move every category whose code starts with one prefix to another — 5 → 6 renumbers the overheads — and every code keeps its last digits. A category whose new code is already in use is left alone rather than given a duplicate.',
    ),
    personal.moves.length
      ? banner(
          `${personal.moves.length} personal income ${personal.moves.length === 1 ? 'category is' : 'categories are'} still coded 3xxx (${sample(personal.moves)}). Equity is derived at 3000, so those rows read as equity in the chart; the pack now codes income in 43xx.`,
          'info',
        )
      : null,
    personal.moves.length
      ? el(
          'div',
          { class: 'row-actions' },
          button(
            'Move personal income to 43xx',
            () =>
              void apply(
                personal.moves,
                `Moved ${personal.moves.length} personal income ${personal.moves.length === 1 ? 'category' : 'categories'} into 43xx.`,
              ),
            'primary',
          ),
        )
      : null,
    personal.skipped.length
      ? el(
          'p',
          { class: 'muted' },
          `${personal.skipped.length} personal income ${personal.skipped.length === 1 ? 'category was' : 'categories were'} left alone because the 43xx code is already in use: ${sample(personal.skipped)}.`,
        )
      : null,
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Codes starting with',
        input({
          value: draft.from,
          placeholder: '5100',
          maxlength: 8,
          onchange: (e) => {
            draft.from = e.target.value;
            ctx.refresh();
          },
        }),
      ),
      field(
        'Change to',
        input({
          value: draft.to,
          placeholder: '6100',
          maxlength: 8,
          onchange: (e) => {
            draft.to = e.target.value;
            ctx.refresh();
          },
        }),
      ),
      field(
        'Kind',
        select(
          [
            { value: 'all', label: 'Income and expense' },
            { value: 'income', label: 'Income only' },
            { value: 'expense', label: 'Expenses only' },
          ],
          draft.kind,
          (value) => {
            draft.kind = value;
            ctx.refresh();
          },
        ),
      ),
    ),
    el('p', { class: 'muted' }, summary),
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Recode these codes',
        () =>
          void apply(
            plan.moves,
            `Recoded ${plan.moves.length} ${plan.moves.length === 1 ? 'category' : 'categories'}.${
              plan.conflicts.length ? ` ${plan.conflicts.length} conflicts were left alone.` : ''
            }`,
          ),
        'primary',
      ),
    ),
  );
}

/* ---------------------------------------------------- personal starter */

export function personalStarterCard(ctx) {
  const plan = starterPlan(state.data);
  const missing = plan.categories.length + plan.accounts.length;

  return card(
    'Personal finance pack',
    ui.starterNotice ? banner(ui.starterNotice, 'info') : null,
    el(
      'p',
      { class: 'muted' },
      `${PERSONAL_GROUP_COUNT} groups of everyday categories — housing, food, transport, vehicle, health, insurance, debt, family, travel, taxes and work — coded 3xxx for income and 7xxx–8xxx for expenses, plus Personal chequing (1010) and Personal savings (1020). Existing names and codes are kept, so adding it twice adds nothing.`,
    ),
    el(
      'div',
      { class: 'row-actions' },
      missing
        ? button(
            `Add ${plan.accounts.length ? '2 accounts and ' : ''}${plan.categories.length} categories`,
            async () => {
              try {
                await state.commitMany([
                  ...plan.accounts.map((row) => ({ entity: 'account', type: 'create', row })),
                  ...plan.categories.map((row) => ({ entity: 'category', type: 'create', row })),
                ]);
                ui.starterNotice = `Added ${plan.categories.length} categories and ${plan.accounts.length} accounts. ${plan.skippedCategories + plan.skippedAccounts} entries already existed and were left alone.`;
                scheduleSync();
                ctx.refresh();
              } catch (err) {
                ui.error = err.message;
                ctx.refresh();
              }
            },
            'primary',
          )
        : chip('Pack already added', 'ok'),
    ),
    missing
      ? el(
          'p',
          { class: 'muted' },
          `${plan.categories.length} categories and ${plan.accounts.length} accounts are missing; ${plan.skippedCategories + plan.skippedAccounts} already exist.`,
        )
      : null,
  );
}

/* -------------------------------------------------------------- budgets */

export function budgetCard(ctx, currency) {
  const month = ui.month;
  const expenses = state.data.categories.filter((category) => category.kind === 'expense');
  const progress = new Map(
    model
      .budgetProgress(state.data.budgets, state.data.transactions, state.data.categories, month)
      .map((row) => [row.budget.categoryId, row]),
  );

  // A new month's budget keeps last month's rollover choice, so the user does
  // not have to tick it again every month.
  const previousRollover = (categoryId) => {
    const latest = state.data.budgets
      .filter((budget) => budget.categoryId === categoryId && budget.month !== month)
      .sort((a, b) => String(b.month).localeCompare(String(a.month)))[0];
    return Boolean(latest?.rollover);
  };

  const toggleRollover = async (category, existing, rollover) => {
    if (existing) {
      if (Boolean(existing.rollover) === rollover) return;
      await state.commit('budget', { ...existing, rollover }, 'update');
    } else {
      await state.commit(
        'budget',
        {
          id: uid(),
          categoryId: category.id,
          month,
          amount: 0,
          rollover,
          rev: 0,
          createdAt: new Date().toISOString(),
        },
        'create',
      );
    }
    scheduleSync();
    ctx.refresh();
  };

  const rows = expenses.map((category) => {
    const existing = state.data.budgets.find(
      (budget) => budget.categoryId === category.id && budget.month === month && !budget.deleted,
    );
    const row = progress.get(category.id);
    const carry = row?.carry || 0;
    // Show real spending even when the category has no budget row; only the
    // budget figures below depend on one existing.
    const spent = Math.abs(
      state.data.transactions
        .filter(
          (tx) => tx.categoryId === category.id && monthKey(tx.date) === month && tx.amount < 0,
        )
        .reduce((total, tx) => total + tx.amount, 0),
    );

    return [
      category.name,
      el('span', { class: 'num' }, fmtMoney(spent, currency)),
      el(
        'div',
        { class: 'num' },
        el('input', {
          value: existing ? (existing.amount / 100).toFixed(2) : '',
          placeholder: '0.00',
          inputmode: 'decimal',
          onchange: async (event) => {
            const amount = parseMoney(event.target.value) ?? 0;
            if (existing) {
              if (existing.amount === amount) return;
              await state.commit('budget', { ...existing, amount }, 'update');
            } else {
              await state.commit(
                'budget',
                {
                  id: uid(),
                  categoryId: category.id,
                  month,
                  amount,
                  rollover: previousRollover(category.id),
                  rev: 0,
                  createdAt: new Date().toISOString(),
                },
                'create',
              );
            }
            scheduleSync();
            ctx.refresh();
          },
        }),
      ),
      carry
        ? el('span', { class: 'num amount-pos' }, fmtMoney(carry, currency))
        : el('span', { class: 'muted' }, '—'),
      el('span', { class: 'num' }, fmtMoney(row?.available || 0, currency)),
      el('input', {
        type: 'checkbox',
        checked: Boolean(existing?.rollover),
        title: 'Carry what is left of this budget into later months',
        onchange: (event) => void toggleRollover(category, existing, event.target.checked),
      }),
    ];
  });

  return card(
    'Monthly budgets',
    el(
      'div',
      { class: 'toolbar' },
      field(
        'Month',
        el('input', {
          type: 'month',
          value: month,
          onchange: (event) => {
            ui.month = event.target.value || monthKey(todayISO());
            ctx.refresh();
          },
        }),
      ),
    ),
    expenses.length
      ? table(['Category', 'Spent', 'Budget', 'Carried in', 'Available', 'Carry over'], rows)
      : el('p', { class: 'muted' }, 'Add an expense category first.'),
    el(
      'p',
      { class: 'muted' },
      '“Carried in” is what was left of earlier months’ budgets for that category. Rollover starts with the first month you tick “Carry over” and adds what is left into the months after it. Overspending is not carried forward.',
    ),
  );
}

/* ------------------------------------------------------ business details */

export function identityCard(ctx) {
  const list = getIdentities();
  const activeId = getActiveIdentityId();
  const editingId = ui.identityId;
  const existing =
    list.find((row) => row.id === editingId) ||
    (ui.identityId === 'new' ? null : list.find((row) => row.id === activeId));
  const draft = existing
    ? { ...existing }
    : {
        id: ui.identityId === 'new' ? uid() : activeId,
        label: '',
        name: '',
        email: '',
        phone: '',
        address: '',
        website: '',
        bank: '',
        terms: '',
      };

  const rows = list.map((identity) => [
    identity.id === activeId ? chip('Default', 'ok') : el('span', { class: 'muted' }, '—'),
    identity.label || '—',
    identity.name || '—',
    identity.email || '—',
    identity.address || '—',
    el(
      'div',
      { class: 'row-actions' },
      identity.id === activeId
        ? null
        : button(
            'Use as default',
            () => {
              setActiveIdentityId(identity.id);
              ui.identityId = identity.id;
              ctx.refresh();
            },
            'ghost',
          ),
      button(
        'Edit',
        () => {
          ui.identityId = identity.id;
          ctx.refresh();
        },
        'ghost',
      ),
      list.length > 1
        ? el(
            'button',
            {
              class: 'icon-btn',
              title: 'Delete identity',
              onclick: () => {
                if (
                  !confirm(
                    `Delete ${identity.label || identity.name}? Documents that used it fall back to the default.`,
                  )
                )
                  return;
                removeIdentity(identity.id);
                ui.identityId = null;
                ctx.refresh();
              },
            },
            '✕',
          )
        : null,
    ),
  ]);

  return card(
    'Your details (FROM block)',
    el(
      'p',
      { class: 'muted' },
      'Every invoice, estimate and bill prints one of these as the sender. Keep one per person, company or location and choose which one each document uses. Stored in this browser only.',
    ),
    table(['Default', 'Label', 'Name', 'Email', 'Address', ''], rows),
    el('h2', {}, existing ? `Edit · ${existing.label || existing.name}` : 'New identity'),
    el(
      'div',
      { class: 'form-grid' },
      field('Label', input({ value: draft.label, placeholder: 'Personal, Company A, Warehouse', oninput: (e) => (draft.label = e.target.value) })),
      field('Name', input({ value: draft.name, placeholder: 'Trading or personal name', oninput: (e) => (draft.name = e.target.value) })),
      field('Email', input({ value: draft.email, oninput: (e) => (draft.email = e.target.value) })),
      field('Phone', input({ value: draft.phone, oninput: (e) => (draft.phone = e.target.value) })),
      field('Address', input({ value: draft.address, placeholder: 'Street, city, postcode', oninput: (e) => (draft.address = e.target.value) })),
      field('Website / domain', input({ value: draft.website, placeholder: 'example.com', oninput: (e) => (draft.website = e.target.value) })),
      field('Payment details', input({ value: draft.bank, placeholder: 'Bank, account, reference', oninput: (e) => (draft.bank = e.target.value) })),
      field('Footer terms', input({ value: draft.terms, oninput: (e) => (draft.terms = e.target.value) })),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button(
        'New identity',
        () => {
          ui.identityId = 'new';
          ctx.refresh();
        },
        'ghost',
      ),
      button(
        existing ? 'Save identity' : 'Create identity',
        () => {
          if (!draft.name.trim()) {
            ui.error = 'An identity needs a name.';
            ctx.refresh();
            return;
          }
          const emailIssue = emailProblem(draft.email);
          if (emailIssue) {
            ui.error = emailIssue;
            ctx.refresh();
            return;
          }
          saveIdentity({ ...draft, name: draft.name.trim() });
          ui.identityId = draft.id;
          ui.error = '';
          ctx.refresh();
        },
        'primary',
      ),
    ),
  );
}

/* ------------------------------------------------------- integrations */

/**
 * The features that are deliberately not shipped yet still have a place: what
 * each would add, where it would plug in, and what it needs first. The adapter
 * contract lives in js/integrations.js so a later pass starts from a shape.
 */
export function integrationsCard() {
  return card(
    'Integrations & future',
    el(
      'p',
      { class: 'muted' },
      'Nothing here is connected. These are the connections that make sense next, with the seam each one would use — so a bank feed, card terminal or online shop has a home instead of being left out. Provider keys would live in dev/.env on the optional server, never in the website files.',
    ),
    table(
      ['Connection', 'Status', 'Where it plugs in', 'What it would add'],
      INTEGRATIONS.map((entry) => [
        el(
          'div',
          {},
          el('strong', {}, entry.name),
          el('div', { class: 'muted' }, entry.needs.join(' · ')),
        ),
        chip(entry.status === 'planned' ? 'Planned' : 'Not planned', entry.status === 'planned' ? 'info' : 'muted'),
        entry.slot,
        entry.unlocks,
      ]),
    ),
    el(
      'p',
      { class: 'muted' },
      'Adapter contract: js/integrations.js (configure, pull, push). The schema and sync layer already carry the rows such an adapter would read or write.',
    ),
  );
}

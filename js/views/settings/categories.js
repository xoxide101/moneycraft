// Categories card: the list and the editor, including the warning shown when
// a category with saved rows changes kind.

import { el, uid } from '../../lib.js';
import * as state from '../../state.js';
import * as model from '../../model.js';
import { scheduleSync } from '../../sync.js';
import { historyLink } from '../../audit.js';
import { banner, button, card, chip, field, input, select, table } from '../../ui.js';
import { ui } from './shared.js';

/**
 * `#/settings?category=<id>` opens that category in the form, so a register
 * preview row in a payment form is one click from the account it posts to.
 */
export function applyRouteParams() {
  const query = String(location.hash.split('?')[1] || '');
  if (query === ui.routeQuery) return;
  ui.routeQuery = query;
  if (!query) {
    // Leaving the link closes what it opened; a manual Edit has no query, and
    // the query did not change, so it is left alone.
    ui.categoryEdit = null;
    ui.error = '';
    return;
  }
  const id = new URLSearchParams(query).get('category');
  const category = id ? state.data.categories.find((row) => row.id === id) : null;
  if (category) {
    ui.categoryEdit = { ...category };
    ui.categoryDraft = null;
    ui.error = '';
  }
}

export function categoryCard(ctx) {
  const editing = ui.categoryEdit;
  if (!editing && !ui.categoryDraft) {
    ui.categoryDraft = { name: '', code: '', kind: 'expense', color: '#6aa9ff', group: '' };
  }
  // Editing works on a copy, so a refresh or Cancel leaves the saved row alone.
  const draft = editing || ui.categoryDraft;
  // Changing the kind is allowed, but it moves saved rows to the other side of
  // the profit and loss and invalidates document lines mapped to it. Compare
  // with the saved row, not `editing`: the draft is that same copy, so
  // `draft.kind !== editing.kind` would always be false.
  const saved = editing ? state.byId(state.data.categories, editing.id) : null;
  const kindMove =
    saved && draft.kind !== saved.kind
      ? model.categoryKindMove(state.data, saved.id, draft.kind)
      : null;
  const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

  const save = async () => {
    if (ui.saving) return;
    if (!draft.name.trim()) {
      ui.error = 'A category needs a name.';
      ctx.refresh();
      return;
    }
    const code = (draft.code || '').trim();
    const clash = code
      ? state.data.categories.find(
          (row) => row.id !== editing?.id && String(row.code || '').trim() === code,
        )
      : null;
    if (clash) {
      ui.error = `Code ${code} is already used by ${clash.name}. Leave it blank to keep this category uncoded, or choose another code.`;
      ctx.refresh();
      return;
    }
    const row = {
      ...(editing || {}),
      id: editing?.id || uid(),
      name: draft.name.trim(),
      // Blank is a real state: the chart lists the category as uncoded until a
      // code is chosen, which is how an uncoded category is made and fixed.
      code,
      kind: draft.kind,
      color: draft.color,
      group: draft.group.trim(),
      rev: editing?.rev ?? 0,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    ui.saving = true;
    try {
      await state.commit('category', row, editing ? 'update' : 'create');
    } finally {
      ui.saving = false;
    }
    if (editing) ui.categoryEdit = null;
    else ui.categoryDraft = null;
    ui.error = '';
    ui.notice = editing ? `Saved ${row.name}.` : `Added ${row.name}.`;
    scheduleSync();
    ctx.refresh();
  };

  const rows = [...state.data.categories]
    .sort(
      (a, b) =>
        String(a.kind).localeCompare(String(b.kind)) ||
        String(a.name).localeCompare(String(b.name)),
    )
    .map((category) => [
      el(
        'span',
        {},
        el('i', {
          style: {
            display: 'inline-block',
            width: '9px',
            height: '9px',
            borderRadius: '3px',
            marginRight: '8px',
            background: category.color,
          },
        }),
        category.name,
      ),
      category.code || '—',
      category.group || '—',
      chip(category.kind, category.kind === 'income' ? 'ok' : 'muted'),
      el(
        'div',
        { class: 'row-actions' },
        button(
          'Edit',
          () => {
            ui.categoryEdit = { ...category };
            ui.categoryDraft = null;
            ui.error = '';
            ctx.refresh();
          },
          'ghost',
        ),
        historyLink('category', category, category.name),
        el(
          'button',
          {
            class: 'icon-btn',
            title: 'Delete category',
            onclick: async () => {
              if (!confirm(`Delete ${category.name}? Transactions keep the name but lose the link.`)) return;
              await state.discard('category', category);
              // A form still holding the deleted row would save it straight back.
              if (ui.categoryEdit?.id === category.id) ui.categoryEdit = null;
              scheduleSync();
              ctx.refresh();
            },
          },
          '✕',
        ),
      ),
    ]);

  return card(
    'Categories',
    el(
      'p',
      { class: 'muted' },
      'A code is the category’s chart-of-accounts number. Leave it empty and the category stays uncoded: the chart of accounts lists it under “Categories without a code” until you give it one. Edit changes the name, code, group, kind or colour of an existing category.',
    ),
    kindMove
      ? banner(
          kindMove.total
            ? `Changing this category from ${kindMove.from} to ${kindMove.to} moves ${plural(kindMove.transactions, 'register row')}, ${plural(kindMove.documentLines, 'document line')} and ${plural(kindMove.budgets, 'budget')}. Register totals switch sides in the profit and loss, and document lines mapped to it stop counting as mapped until they are recoded.`
            : `No saved rows use this category yet, so changing it to ${kindMove.to} only affects entries added from now on.`,
          kindMove.total ? 'warn' : 'info',
        )
      : null,
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Name',
        input({
          value: draft.name,
          placeholder: 'Groceries',
          oninput: (e) => (draft.name = e.target.value),
        }),
      ),
      field(
        'Code',
        input({
          value: draft.code || '',
          placeholder: draft.kind === 'income' ? '4000 (optional)' : '5000 (optional)',
          oninput: (e) => (draft.code = e.target.value),
        }),
        'Chart of accounts number. Empty means uncoded, not a suggested number.',
      ),
      field(
        'Group',
        input({
          value: draft.group,
          placeholder: 'Housing, Food, Transport…',
          oninput: (e) => (draft.group = e.target.value),
        }),
        'Plain-English grouping, for planning',
      ),
      field(
        'Kind',
        select(
          [
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
          ],
          draft.kind,
          (value) => {
            draft.kind = value;
            // Repaint so the move warning appears before Save is pressed.
            ctx.refresh();
          },
        ),
      ),
      field(
        'Colour',
        el('input', {
          type: 'color',
          value: draft.color,
          onchange: (e) => (draft.color = e.target.value),
        }),
      ),
    ),
    el(
      'div',
      { class: 'row-actions' },
      editing
        ? button(
            'Cancel',
            () => {
              ui.categoryEdit = null;
              ui.error = '';
              ctx.refresh();
            },
            'ghost',
          )
        : null,
      button(editing ? 'Save category' : 'Add category', save, 'primary'),
    ),
    table(['Name', 'Code', 'Group', 'Kind', ''], rows),
  );
}

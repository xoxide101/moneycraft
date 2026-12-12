import {
  dateProblem,
  download,
  el,
  fmtDate,
  fmtMoney,
  monthKey,
  monthLabel,
  parseMoney,
  todayISO,
  toCsv,
  uid,
} from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import { banner, button, card, chip, emptyMessage, field, input, kpi, pageHead, select, table } from '../ui.js';
import { sortRows, sortSelect } from '../sort.js';
import * as reconcile from '../reconcile.js';
import { paymentTransactionIds } from '../payments.js';
import * as splits from '../splits.js';
import { compileQuery, transactionRecord } from '../search.js';
import { openPrintableCheck } from '../checkprint.js';
import { trialTransaction } from '../trial.js';

const ui = {
  month: '',
  accountId: '',
  search: '',
  editing: null,
  draft: null,
  formOpen: false,
  error: '',
  reconcile: false,
  reconAccountId: '',
  statementDate: '',
  statementBalance: null,
  reconNotes: '',
  reconMessage: '',
  reconViewId: null,
  routeQuery: '',
  sort: 'dateDesc',
};

// The same query is compiled for the rows and for the error notice, so typing
// does not parse it twice per keystroke.
let compiledSearch = { text: null, result: null };
function currentSearch() {
  if (compiledSearch.text !== ui.search) {
    compiledSearch = { text: ui.search, result: compileQuery(ui.search) };
  }
  return compiledSearch.result;
}

const searchLookups = {
  categoryName: (id) => state.categoryName(id),
  accountName: (id) => state.accountLabel(id),
  contactName: (id) => state.clientName(id),
  projectName: (id) => state.byId(state.data.projects, id)?.name || '',
};

const rapid = {
  date: todayISO(),
  accountId: '',
  payee: '',
  categoryId: '',
  outflow: '',
  inflow: '',
  error: '',
};

function rapidCheckbookBar(ctx, currency) {
  const accounts = state.data.accounts.filter((a) => !a.deleted && !a.archived);
  if (!rapid.accountId || !accounts.some((a) => a.id === rapid.accountId)) {
    rapid.accountId = ui.accountId || accounts.find((a) => a.type === 'checking')?.id || accounts[0]?.id || '';
  }
  const categories = [...state.data.categories]
    .filter((c) => !c.deleted)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const postRapid = async () => {
    const outCents = Math.abs(parseMoney(rapid.outflow) || 0);
    const inCents = Math.abs(parseMoney(rapid.inflow) || 0);
    if (!outCents && !inCents) {
      rapid.error = 'Enter an Outflow or Inflow amount.';
      ctx.refresh();
      return;
    }
    const kind = inCents > 0 && !outCents ? 'income' : 'expense';
    const cents = kind === 'income' ? inCents : outCents;
    const check = trialTransaction(
      { kind, cents, accountId: rapid.accountId, categoryId: rapid.categoryId, date: rapid.date, payee: rapid.payee },
      state.data,
    );
    if (!check.ok) {
      rapid.error = check.errors[0];
      ctx.refresh();
      return;
    }
    await state.commit(
      'transaction',
      {
        id: uid(),
        accountId: rapid.accountId,
        categoryId: rapid.categoryId || null,
        date: rapid.date || todayISO(),
        payee: rapid.payee.trim() || (kind === 'income' ? 'Deposit' : 'Checkbook Entry'),
        amount: kind === 'income' ? cents : -cents,
        notes: '',
        cleared: false,
        rev: 0,
        createdAt: new Date().toISOString(),
      },
      'create',
    );
    rapid.payee = '';
    rapid.outflow = '';
    rapid.inflow = '';
    rapid.error = '';
    scheduleSync();
    ctx.refresh();
  };

  return card(
    '⚡ Checkbook Rapid-Entry Line (MS Money / Peachtree — press Enter to post)',
    rapid.error ? banner(rapid.error, 'danger') : null,
    el(
      'form',
      {
        class: 'rapid-row',
        onsubmit: (e) => {
          e.preventDefault();
          void postRapid();
        },
      },
      el('input', { type: 'date', value: rapid.date, title: 'Date', onchange: (e) => (rapid.date = e.target.value || todayISO()) }),
      select(accounts.map((a) => ({ value: a.id, label: a.name })), rapid.accountId, (v) => (rapid.accountId = v)),
      el('input', { type: 'text', placeholder: 'Payee / Merchant', value: rapid.payee, oninput: (e) => (rapid.payee = e.target.value) }),
      select(
        [{ value: '', label: 'Category…' }, ...categories.map((c) => ({ value: c.id, label: c.name }))],
        rapid.categoryId,
        (v) => (rapid.categoryId = v),
      ),
      el('input', { type: 'text', inputmode: 'decimal', class: 'num', placeholder: 'Outflow (-)', value: rapid.outflow, oninput: (e) => (rapid.outflow = e.target.value) }),
      el('input', { type: 'text', inputmode: 'decimal', class: 'num', placeholder: 'Inflow (+)', value: rapid.inflow, oninput: (e) => (rapid.inflow = e.target.value) }),
      el('button', { type: 'submit', class: 'btn primary' }, 'Post'),
    ),
  );
}

export function render(root, ctx) {
  const { data } = state;
  const currency = data.accounts[0]?.currency || 'USD';
  applyRouteParams();
  if (!ui.month) ui.month = monthKey(todayISO());

  if (!data.accounts.length) {
    root.append(
      card(
        'The register',
        banner('Add an account in Settings first — every transaction belongs to one.', 'warn'),
        el('div', { class: 'row-actions' }, el('a', { class: 'btn', href: '#/settings' }, 'Open settings')),
      ),
    );
    return;
  }

  const latestExpense = data.transactions
    .filter((tx) => !tx.deleted && !tx.transferId && Number(tx.amount) < 0)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];

  root.append(
    pageHead(
      'Register',
      button(ui.formOpen ? 'Close form' : 'Add transaction', () => {
        if (ui.formOpen) closeForm(ctx);
        else openForm(ctx, null);
      }, 'primary'),
      latestExpense
        ? button(
            '🖨 Print Check',
            () =>
              openPrintableCheck(latestExpense, {
                accountName: state.accountLabel(latestExpense.accountId),
                currency,
              }),
            'ghost',
          )
        : null,
      button('Export CSV', () => exportCsv(), 'ghost'),
    ),
  );

  root.append(rapidCheckbookBar(ctx, currency));

  if (ui.reconcile) root.append(reconcileCard(ctx, currency));

  const locked = data.accounts.filter((account) => account.reconciledThrough);
  if (locked.length) {
    root.append(
      banner(
        `Locked by reconciliation: ${locked
          .map((account) => `${account.name} through ${account.reconciledThrough}`)
          .join(', ')}. Open Reconcile to unlock a date before editing older rows.`,
        'info',
      ),
    );
  }

  if (ui.formOpen || ui.editing) {
    if (!ui.draft) ui.draft = draftFor(ui.editing);
    root.append(formCard(ctx, currency));
  }

  const rows = filtered();
  const totals = {
    income: rows.filter((tx) => tx.amount > 0 && !tx.transferId).reduce((sum, tx) => sum + tx.amount, 0),
    expense: rows
      .filter((tx) => tx.amount < 0 && !tx.transferId)
      .reduce((sum, tx) => sum + Math.abs(tx.amount), 0),
  };

  const filters = card(
    null,
    el(
      'div',
      { class: 'toolbar' },
      field(
        'Month',
        el('input', {
          type: 'month',
          value: ui.month === 'all' ? monthKey(todayISO()) : ui.month,
          onchange: (event) => {
            ui.month = event.target.value || monthKey(todayISO());
            ctx.refresh();
          },
        }),
      ),
      button(ui.month === 'all' ? 'This month' : 'All months', () => {
        ui.month = ui.month === 'all' ? monthKey(todayISO()) : 'all';
        ctx.refresh();
      }, 'ghost'),
      field(
        'Account',
        select(
          [{ value: '', label: 'All accounts' }, ...data.accounts.map((a) => ({ value: a.id, label: a.name }))],
          ui.accountId,
          (value) => {
            ui.accountId = value;
            ctx.refresh();
          },
        ),
      ),
      field(
        'Search',
        input({
          value: ui.search,
          placeholder: 'coffee AND food, -refund, amount>50',
          oninput: (event) => {
            ui.search = event.target.value;
            renderListOnly(ctx);
          },
        }),
        'AND · OR · NOT · "phrase" · payee: · category: · amount> · date>=',
      ),
      sortSelect(
        [
          { value: 'dateDesc', label: 'Newest first' },
          { value: 'dateAsc', label: 'Oldest first' },
          { value: 'amount', label: 'Largest amount' },
          { value: 'payee', label: 'Payee A–Z' },
        ],
        ui.sort,
        (value) => {
          ui.sort = value;
          ctx.refresh();
        },
      ),
      el('span', { class: 'spacer' }),
      el(
        'div',
        { class: 'kpi-note' },
        `${rows.length} rows · in ${fmtMoney(totals.income, currency)} · out ${fmtMoney(totals.expense, currency)}`,
      ),
    ),
  );
  root.append(filters);

  const search = currentSearch();
  root.append(
    el(
      'div',
      { id: 'tx-search-error' },
      search.error ? banner(`Search: ${search.error}`, 'danger') : null,
    ),
  );

  root.append(el('div', { id: 'tx-list' }, listCard(ctx, currency)));
}

function applyRouteParams() {
  const query = String(location.hash.split('?')[1] || '');
  if (!query || query === ui.routeQuery) return;
  const params = new URLSearchParams(query);
  if (params.get('reconcile') === '1') {
    ui.reconcile = true;
    ui.reconAccountId = params.get('account') || ui.reconAccountId;
    ui.statementDate = params.get('date') || ui.statementDate;
    ui.statementBalance = null;
    ui.month = 'all';
  } else if (params.get('new') === '1' || params.get('new') === 'transfer') {
    // The ribbon's New menu opens the form directly, from any page.
    const account = params.get('account');
    ui.editing = null;
    ui.draft = draftFor(null);
    ui.formOpen = true;
    ui.error = '';
    if (account && state.data.accounts.some((row) => row.id === account && !row.deleted)) {
      ui.draft.accountId = account;
    }
    if (params.get('new') === 'transfer') {
      ui.draft.type = 'transfer';
      ui.draft.toAccountId =
        state.data.accounts.find((row) => row.id !== ui.draft.accountId)?.id || '';
    }
  } else {
    // Home links an account straight to its rows.
    const account = params.get('account');
    if (account && state.data.accounts.some((row) => row.id === account && !row.deleted)) {
      ui.accountId = account;
      ui.month = 'all';
    }
    // Search results can open the register on the query that found them.
    const query = params.get('q');
    if (query !== null && query !== '') {
      ui.search = query;
      ui.month = 'all';
    }
  }
  ui.routeQuery = query;
}

function clearRouteQuery() {
  ui.routeQuery = '';
  const base = location.hash.split('?')[0] || '#/transactions';
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}${base}`);
  } catch {
    /* history is a nicety; the module state still remembers the close */
  }
}

function accountFor(tx) {
  return state.byId(state.data.accounts, tx?.accountId);
}

function lockedRow(tx) {
  return reconcile.isLocked(accountFor(tx), tx?.date);
}

function lockError(account, date) {
  if (!reconcile.isLocked(account, date)) return '';
  return `${account.name} is reconciled through ${account.reconciledThrough}. Unlock that date in Reconcile before changing rows on or before it.`;
}

function filtered() {
  const { data } = state;
  const search = currentSearch();
  const rows = data.transactions
    .filter((tx) => !tx.deleted)
    .filter((tx) => (ui.month === 'all' ? true : monthKey(tx.date) === ui.month))
    .filter((tx) => (ui.accountId ? tx.accountId === ui.accountId : true))
    .filter((tx) => search.test(transactionRecord(tx, searchLookups)));
  const direction = ui.sort === 'dateAsc' ? 'asc' : 'desc';
  return sortRows(rows, ui.sort, direction, {
    dateDesc: (tx) => `${tx.date}T${tx.createdAt || ''}`,
    dateAsc: (tx) => `${tx.date}T${tx.createdAt || ''}`,
    amount: (tx) => Math.abs(Number(tx.amount) || 0),
    payee: (tx) => tx.payee || '',
  });
}

function listCard(ctx, currency) {
  const rows = filtered();
  if (!rows.length) {
    return card(null, emptyMessage('No transactions for this filter.', 'Add one', () => {
      openForm(ctx, null);
    }));
  }

  // A split group is one line in the register: the member rows add up to the
  // figure that left the account, and editing the line opens the whole group.
  const visible = new Set(rows.map((row) => row.id));
  const groups = splits.groupIndex(state.data.transactions);
  const seen = new Set();
  const entries = [];
  for (const row of rows) {
    if (!row.splitGroupId) {
      entries.push({ rows: [row], group: false });
      continue;
    }
    if (seen.has(row.splitGroupId)) continue;
    seen.add(row.splitGroupId);
    const all = groups.get(row.splitGroupId) || [row];
    entries.push({ rows: all.filter((member) => visible.has(member.id)), group: true, total: all });
  }

  return card(
    ui.month === 'all' ? 'All months' : monthLabel(ui.month),
    table(
      ['Date', 'Payee', 'Category', 'Project', 'Account', 'Amount', ''],
      entries.map((entry) => {
        const tx = entry.rows[0] || {};
        const note = creditNoteFor(tx);
        const locked = lockedRow(tx);
        const amount = entry.group
          ? entry.rows.reduce((total, row) => total + (Number(row.amount) || 0), 0)
          : tx.amount;
        return [
          note || locked
            ? fmtDate(tx.date)
            : el('a', {
                href: '#',
                onclick: (e) => {
                  e.preventDefault();
                  edit(ctx, tx);
                },
              }, fmtDate(tx.date)),
          el(
            'td',
            {},
            tx.payee || '—',
            entry.group ? chip(`Split ${entry.total.length}`, 'info') : null,
            entry.group && entry.rows.length < entry.total.length
              ? el(
                  'div',
                  { class: 'muted' },
                  `${entry.rows.length} of ${entry.total.length} parts match this filter`,
                )
              : null,
            contactHint(tx.contactId),
            tx.checkNumber ? el('div', { class: 'muted' }, `Cheque ${tx.checkNumber}`) : null,
          ),
          el(
            'td',
            {},
            tx.transferId
              ? chip('Transfer', 'info')
              : entry.group
                ? el(
                    'div',
                    {},
                    ...entry.rows.map((row) =>
                      el(
                        'div',
                        { class: 'muted' },
                        `${state.categoryName(row.categoryId)} · ${fmtMoney(row.amount, currency)}`,
                      ),
                    ),
                  )
                : state.categoryName(tx.categoryId),
          ),
          el('td', {}, projectLabel(tx.projectId)),
          el('td', {}, state.accountLabel(tx.accountId)),
          el('span', { class: `num ${amount > 0 ? 'amount-pos' : ''}` }, fmtMoney(amount, currency)),
          el(
            'div',
            { class: 'row-actions' },
            note
              ? el('span', { class: 'muted' }, 'Linked')
              : locked
                ? chip('Locked', 'muted')
                : [
                    el('button', { class: 'btn ghost', onclick: () => edit(ctx, tx) }, 'Edit'),
                    el(
                      'button',
                      {
                        class: 'icon-btn',
                        title: entry.group ? 'Delete split transaction' : 'Delete',
                        onclick: () => remove(ctx, tx),
                      },
                      '✕',
                    ),
                  ],
          ),
        ];
      }),
    ),
  );
}

function renderListOnly(ctx) {
  const container = document.getElementById('tx-list');
  if (!container) return;
  container.replaceChildren(listCard(ctx, state.data.accounts[0]?.currency || 'USD'));

  const slot = document.getElementById('tx-search-error');
  if (!slot) return;
  const search = currentSearch();
  slot.replaceChildren(...(search.error ? [banner(`Search: ${search.error}`, 'danger')] : []));
}

function contactHint(id) {
  if (!id) return null;
  const contact = state.byId(state.data.clients, id);
  return contact ? el('div', { class: 'muted' }, contact.name) : null;
}

function projectLabel(id) {
  if (!id) return el('span', { class: 'muted' }, '—');
  const project = state.byId(state.data.projects, id);
  return project ? chip(project.name, 'info') : el('span', { class: 'muted' }, '—');
}

function creditNoteFor(tx) {
  return (
    state.data.invoices.find((row) => row.transactionId === tx.id && !row.deleted) ||
    state.data.bills.find((row) => row.transactionId === tx.id && row.creditOf && !row.deleted) ||
    null
  );
}

function edit(ctx, tx) {
  const note = creditNoteFor(tx);
  if (note) {
    alert(
      `This register row pays credit note ${note.number || ''}. Edit the credit note instead.`,
    );
    return;
  }
  const issue = lockError(accountFor(tx), tx.date);
  if (issue) {
    alert(issue);
    return;
  }
  openForm(ctx, tx);
}

function draftFor(source) {
  // The other side of a transfer, so the form can show both accounts.
  const peer = source?.transferId
    ? state.data.transactions.find(
        (row) => row.transferId === source.transferId && row.id !== source.id && !row.deleted,
      )
    : null;
  // A split opens as one entry: every row of the group becomes a line.
  const group = source?.splitGroupId
    ? splits.groupRows(state.data.transactions, source.splitGroupId)
    : [];
  const amount = group.length
    ? Math.abs(group.reduce((total, row) => total + (Number(row.amount) || 0), 0))
    : source
      ? Math.abs(source.amount)
      : 0;
  return {
    id: source?.id || uid(),
    date: source?.date || todayISO(),
    payee: source?.payee || '',
    amount,
    type: source?.transferId
      ? 'transfer'
      : source
        ? source.amount > 0
          ? 'income'
          : 'expense'
        : 'expense',
    transferId: source?.transferId || '',
    accountId: source?.accountId || state.data.accounts[0]?.id || '',
    toAccountId: peer?.accountId || '',
    categoryId: source?.categoryId || '',
    projectId: source?.projectId || '',
    contactId: source?.contactId || '',
    notes: source?.notes || '',
    checkNumber: source?.checkNumber || '',
    taxCents: Math.abs(Number(source?.taxCents) || 0),
    cleared: source?.cleared ?? true,
    splitMode: group.length > 0,
    splitGroupId: group.length ? source.splitGroupId : '',
    splitRows: group.length ? splits.splitLines(group) : [],
  };
}

/** The form keeps one draft, so a repaint never wipes what has been typed. */
function openForm(ctx, source) {
  ui.editing = source;
  ui.draft = draftFor(source);
  ui.formOpen = true;
  ui.error = '';
  ctx.refresh();
}

function closeForm(ctx) {
  ui.editing = null;
  ui.draft = null;
  ui.formOpen = false;
  ui.error = '';
  ctx.refresh();
}

function formCard(ctx, currency) {
  const { data } = state;
  const source = ui.editing;
  const draft = ui.draft;
  const isTransfer = draft.type === 'transfer';
  const expenseCategories = data.categories.filter((c) => c.kind === 'expense');
  const incomeCategories = data.categories.filter((c) => c.kind === 'income');
  const accountOptions = data.accounts.map((a) => ({ value: a.id, label: a.name }));

  function categoryOptions(list) {
    return [{ value: '', label: 'Uncategorised' }, ...list.map((c) => ({ value: c.id, label: c.name }))];
  }

  // The split's running total is updated in place, not by repainting: a repaint
  // on blur would replace the Save button under the pointer and swallow the
  // click that was meant to save the edit.
  let splitBalance = null;
  const updateSplitBalance = () => {
    if (!splitBalance) return;
    const target = Math.abs(Number(draft.amount) || 0);
    const total = splits.splitTotal(draft.splitRows);
    const difference = total - target;
    splitBalance.textContent =
      difference === 0
        ? `Lines total ${fmtMoney(total, currency)}`
        : `${fmtMoney(Math.abs(difference), currency)} ${difference > 0 ? 'over the amount' : 'still to allocate'}`;
    splitBalance.className = difference === 0 ? 'amount-pos' : 'amount-neg';
  };

  const dateField = field(
    'Date',
    el('input', { type: 'date', value: draft.date, onchange: (e) => (draft.date = e.target.value) }),
  );
  const amountField = field(
    'Amount',
    el('input', {
      type: 'text',
      inputmode: 'decimal',
      value: draft.amount ? (draft.amount / 100).toFixed(2) : '',
      placeholder: '0.00',
      oninput: (e) => {
        draft.amount = parseMoney(e.target.value) || 0;
        updateSplitBalance();
      },
    }),
    currency,
  );
  const taxField = field(
    'Tax paid (included)',
    el('input', {
      type: 'text',
      inputmode: 'decimal',
      value: draft.taxCents ? (draft.taxCents / 100).toFixed(2) : '',
      placeholder: '0.00',
      oninput: (e) => {
        draft.taxCents = Math.abs(parseMoney(e.target.value) || 0);
      },
    }),
    'Sales tax already inside the amount; feeds the year-end tax report',
  );
  const clearedField = field(
    'Cleared',
    select(
      [
        { value: 'yes', label: 'Cleared' },
        { value: 'no', label: 'Pending' },
      ],
      draft.cleared ? 'yes' : 'no',
      (value) => (draft.cleared = value === 'yes'),
    ),
  );
  const notesField = field(
    'Notes',
    input({ value: draft.notes, placeholder: 'Optional note', oninput: (e) => (draft.notes = e.target.value) }),
    null,
  );
  // A cheque number is what lets the cheque register tick rows off against the
  // bank statement, so it is a field of its own rather than part of the note.
  const checkField = field(
    'Cheque no.',
    input({
      value: draft.checkNumber,
      placeholder: 'Optional',
      maxlength: 24,
      oninput: (e) => (draft.checkNumber = e.target.value),
    }),
    'Up to 24 characters',
  );

  // The payee stays free text, but picking a contact links this row to theirs
  // so the vendor side of that contact shows what was paid.
  const payeeInput = input({
    value: draft.payee,
    placeholder: 'Who was paid / who paid',
    oninput: (e) => {
      draft.payee = e.target.value;
    },
  });

  const categorySelect = select(
    categoryOptions(draft.type === 'expense' ? expenseCategories : incomeCategories),
    draft.categoryId,
    (value) => {
      draft.categoryId = value;
    },
  );

  // Switching to a transfer swaps the fields, so the card repaints.
  const typeSelect = select(
    [
      { value: 'expense', label: 'Expense (money out)' },
      { value: 'income', label: 'Income (money in)' },
      { value: 'transfer', label: 'Transfer (between accounts)' },
    ],
    draft.type,
    (value) => {
      if (source?.splitGroupId && value === 'transfer') {
        ui.error = 'A split transaction cannot become a transfer. Delete it and add a transfer instead.';
        ctx.refresh();
        return;
      }
      draft.type = value;
      if (value !== 'transfer') {
        categorySelect.replaceChildren(
          ...categoryOptions(value === 'expense' ? expenseCategories : incomeCategories).map((option) =>
            el('option', { value: option.value }, option.label),
          ),
        );
        draft.categoryId = categorySelect.value;
      }
      ui.error = '';
      ctx.refresh();
    },
  );

  const finish = () => {
    ui.editing = null;
    ui.draft = null;
    ui.formOpen = false;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  const startSplit = () => {
    const shares = splits.splitEvenly(draft.amount, 2);
    draft.splitRows = shares.map((amount, index) => ({
      // Converting a saved single row reuses its id, so the server sees one
      // row become a group rather than a row plus two unrelated new ones.
      id: index === 0 && source && !source.splitGroupId ? source.id : '',
      categoryId: index === 0 ? draft.categoryId : '',
      amount,
    }));
    draft.splitMode = true;
    ui.error = '';
    ctx.refresh();
  };

  const stopSplit = () => {
    draft.categoryId = draft.splitRows[0]?.categoryId || draft.categoryId;
    draft.splitMode = false;
    ui.error = '';
    ctx.refresh();
  };

  const splitEditor = () => {
    splitBalance = el('span', { class: 'amount-pos' }, '');
    // Set after the node exists; the inputs below keep it current as they type.
    queueMicrotask(updateSplitBalance);
    return el(
      'div',
      { class: 'split-editor' },
      el(
        'p',
        { class: 'muted' },
        'Each line gets its own category and posts its own register row. The lines must add up to the amount above; the register still shows one entry for the group, and tax is not split, so leave it off a split.',
      ),
      table(
        ['Category', `Amount (${currency})`, ''],
        draft.splitRows.map((line, index) => [
          select(
            categoryOptions(draft.type === 'expense' ? expenseCategories : incomeCategories),
            line.categoryId,
            (value) => {
              line.categoryId = value;
              ctx.refresh();
            },
          ),
          el('input', {
            type: 'text',
            inputmode: 'decimal',
            value: line.amount ? (line.amount / 100).toFixed(2) : '',
            placeholder: '0.00',
            oninput: (event) => {
              line.amount = Math.abs(parseMoney(event.target.value) || 0);
              updateSplitBalance();
            },
          }),
          el(
            'button',
            {
              class: 'icon-btn',
              title: 'Remove line',
              onclick: () => {
                if (draft.splitRows.length <= 2) {
                  ui.error = 'A split needs at least two lines. Change the amount instead of removing one.';
                  ctx.refresh();
                  return;
                }
                draft.splitRows.splice(index, 1);
                ctx.refresh();
              },
            },
            '✕',
          ),
        ]),
        { compact: true },
      ),
      el(
        'div',
        { class: 'row-actions' },
        button(
          'Add line',
          () => {
            draft.splitRows.push({ id: '', categoryId: '', amount: 0 });
            ctx.refresh();
          },
          'ghost',
        ),
        el('span', { class: 'spacer' }),
        splitBalance,
      ),
    );
  };

  const saveSplit = async () => {
    if (!draft.payee.trim()) {
      ui.error = 'Give the transaction a payee.';
      ctx.refresh();
      return;
    }
    if (!draft.amount) {
      ui.error = 'Enter an amount above zero.';
      ctx.refresh();
      return;
    }
    if (draft.checkNumber.trim().length > 24) {
      ui.error = 'A cheque number is at most 24 characters.';
      ctx.refresh();
      return;
    }
    const problem = splits.splitProblem(draft.splitRows, draft.amount);
    if (problem) {
      ui.error = problem;
      ctx.refresh();
      return;
    }
    const wrongKind = draft.splitRows.some((line) => {
      if (!line.categoryId) return false;
      return state.byId(state.data.categories, line.categoryId)?.kind !== draft.type;
    });
    if (wrongKind) {
      ui.error = `Every split line needs a${draft.type === 'expense' ? 'n expense' : 'n income'} category.`;
      ctx.refresh();
      return;
    }

    // A saved group is replaced line by line; converting a plain row passes
    // that row in so its id survives as the first line.
    const existing = draft.splitGroupId
      ? splits.groupRows(state.data.transactions, draft.splitGroupId)
      : source
        ? [source]
        : [];
    const plan = splits.splitPlan({ existing, lines: draft.splitRows });
    const selectedAccount = state.byId(state.data.accounts, draft.accountId);
    const lockIssue =
      [
        ...existing.map((row) => lockError(accountFor(row), row.date)),
        lockError(selectedAccount, draft.date),
      ].find(Boolean) || '';
    if (lockIssue) {
      ui.error = lockIssue;
      ctx.refresh();
      return;
    }
    const total = Math.abs(draft.amount);
    if (draft.type === 'expense') {
      const replaced = new Set(existing.map((row) => row.id));
      const untouched = state.data.transactions.filter((row) => !replaced.has(row.id));
      const issue = model.accountFundsError(
        selectedAccount,
        untouched,
        -total,
        selectedAccount?.currency || currency,
      );
      if (issue) {
        ui.error = issue;
        ctx.refresh();
        return;
      }
    }

    const now = new Date().toISOString();
    const groupId = draft.splitGroupId || uid();
    const common = {
      splitGroupId: groupId,
      accountId: draft.accountId,
      date: draft.date,
      payee: draft.payee.trim(),
      notes: draft.notes,
      checkNumber: draft.checkNumber.trim(),
      contactId: draft.contactId || null,
      projectId: draft.projectId || null,
      transferId: '',
      cleared: draft.cleared,
      taxCents: 0,
    };
    const entries = [];
    for (const line of plan.keep) {
      const old = existing.find((row) => row.id === line.id);
      entries.push({
        entity: 'transaction',
        type: 'update',
        row: {
          ...(old || {}),
          ...common,
          id: line.id,
          categoryId: line.categoryId,
          amount: splits.signedSplitAmount(line.amount, draft.type),
          rev: old?.rev ?? 0,
          createdAt: old?.createdAt ?? now,
        },
      });
    }
    for (const line of plan.add) {
      entries.push({
        entity: 'transaction',
        type: 'create',
        row: {
          ...common,
          id: uid(),
          categoryId: line.categoryId,
          amount: splits.signedSplitAmount(line.amount, draft.type),
          rev: 0,
          createdAt: now,
        },
      });
    }
    await state.commitMany(entries);
    for (const row of plan.remove) await state.discard('transaction', row);
    finish();
  };

  const saveTransfer = async () => {
    if (!draft.accountId || !draft.toAccountId) {
      ui.error = 'Choose the account the money leaves and the one it lands in.';
      ctx.refresh();
      return;
    }
    if (draft.accountId === draft.toAccountId) {
      ui.error = 'A transfer needs two different accounts.';
      ctx.refresh();
      return;
    }
    if (!draft.amount) {
      ui.error = 'Enter an amount above zero.';
      ctx.refresh();
      return;
    }

    const transferId = draft.transferId || uid();
    // Editing rewrites the rows it replaces rather than adding another pair:
    // both sides of the old transfer, or the plain row becoming one.
    const replaced = model.transferEditRows(state.data.transactions, source);
    for (const row of replaced) {
      if (lockedRow(row)) {
        ui.error = lockError(accountFor(row), row.date);
        ctx.refresh();
        return;
      }
    }

    const now = new Date().toISOString();
    const amount = Math.abs(draft.amount);
    const sourceAccount = state.byId(state.data.accounts, draft.accountId);
    const targetAccount = state.byId(state.data.accounts, draft.toAccountId);
    const lockIssue = lockError(sourceAccount, draft.date) || lockError(targetAccount, draft.date);
    if (lockIssue) {
      ui.error = lockIssue;
      ctx.refresh();
      return;
    }
    // The replaced rows are about to be rewritten or removed, so what they hold
    // today is not money the account can still spend.
    const untouched = state.data.transactions.filter(
      (row) => !replaced.some((old) => old.id === row.id),
    );
    const sourceIssue = sourceAccount
      ? model.accountFundsError(
          sourceAccount,
          untouched,
          -amount,
          sourceAccount.currency || currency,
        )
      : '';
    if (sourceIssue) {
      ui.error = sourceIssue;
      ctx.refresh();
      return;
    }
    const common = {
      transferId,
      date: draft.date,
      payee: 'Transfer',
      notes: draft.notes,
      checkNumber: '',
      cleared: draft.cleared,
      categoryId: null,
      contactId: null,
      projectId: null,
      taxCents: 0,
    };
    // Each side keeps the id of the row it replaces, so an edit updates rows
    // the server already knows and any side the edit drops is tombstoned.
    const spare = replaced.slice();
    const takeRow = (accountId) => {
      const index = spare.findIndex((row) => row.accountId === accountId);
      return index >= 0 ? spare.splice(index, 1)[0] : null;
    };
    const build = (old, accountId, signed) => ({
      entity: 'transaction',
      type: old ? 'update' : 'create',
      row: {
        ...(old || {}),
        ...common,
        id: old?.id || uid(),
        accountId,
        amount: signed,
        rev: old?.rev ?? 0,
        createdAt: old?.createdAt ?? now,
      },
    });
    // Both sides of the transfer are one write: a transfer that leaves one
    // account and never reaches the other is worse than no transfer at all.
    await state.commitMany([
      build(takeRow(draft.accountId), draft.accountId, -amount),
      build(takeRow(draft.toAccountId), draft.toAccountId, amount),
    ]);
    for (const row of spare) await state.discard('transaction', row);
    finish();
  };

  const save = async () => {
    const dateIssue = dateProblem(draft.date, { field: 'Date' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    if (isTransfer) {
      await saveTransfer();
      return;
    }
    if (draft.splitMode) {
      await saveSplit();
      return;
    }
    if (!draft.payee.trim()) {
      ui.error = 'Give the transaction a payee.';
      ctx.refresh();
      return;
    }
    if (!draft.amount) {
      ui.error = 'Enter an amount above zero.';
      ctx.refresh();
      return;
    }
    if (draft.checkNumber.trim().length > 24) {
      ui.error = 'A cheque number is at most 24 characters.';
      ctx.refresh();
      return;
    }

    const amount = draft.type === 'expense' ? -Math.abs(draft.amount) : Math.abs(draft.amount);
    const selectedAccount = state.byId(state.data.accounts, draft.accountId);
    // Turning a transfer into a plain row drops its other side with it, or that
    // side stays behind as a second copy of the money.
    const peers = [
      ...(source?.transferId
        ? state.data.transactions.filter(
            (row) => !row.deleted && row.transferId === source.transferId && row.id !== source.id,
          )
        : []),
      // Splitting off an existing group: the other lines go with the edit.
      ...(source?.splitGroupId
        ? splits
            .groupRows(state.data.transactions, source.splitGroupId)
            .filter((row) => row.id !== source.id)
        : []),
    ];
    const lockIssue =
      [
        ...(source ? [lockError(accountFor(source), source.date)] : []),
        lockError(selectedAccount, draft.date),
        ...peers.map((row) => lockError(accountFor(row), row.date)),
      ].find(Boolean) || '';
    if (lockIssue) {
      ui.error = lockIssue;
      ctx.refresh();
      return;
    }
    if (amount < 0) {
      const account = selectedAccount;
      // Rows this save rewrites or removes must not count as money still there.
      const leaving = [...(source ? [source] : []), ...peers]
        .filter((row) => row.accountId === draft.accountId)
        .reduce((total, row) => total + (Number(row.amount) || 0), 0);
      const issue = model.accountFundsError(
        account,
        state.data.transactions,
        amount - leaving,
        account?.currency || currency,
      );
      if (issue) {
        ui.error = issue;
        ctx.refresh();
        return;
      }
    }
    await state.commit(
      'transaction',
      {
        ...(source || {}),
        id: draft.id,
        accountId: draft.accountId,
        categoryId: draft.categoryId || null,
        projectId: draft.projectId || null,
        contactId: draft.contactId || null,
        transferId: '',
        splitGroupId: '',
        date: draft.date,
        payee: draft.payee.trim(),
        notes: draft.notes,
        checkNumber: draft.checkNumber.trim(),
        amount,
        taxCents: Math.abs(Math.round(Number(draft.taxCents) || 0)),
        cleared: draft.cleared,
        rev: source?.rev ?? 0,
        createdAt: source?.createdAt ?? new Date().toISOString(),
      },
      source ? 'update' : 'create',
    );
    for (const row of peers) await state.discard('transaction', row);
    finish();
  };

  const grid = isTransfer
    ? el(
        'div',
        { class: 'form-grid' },
        dateField,
        field('Type', typeSelect),
        amountField,
        field('From account', select(accountOptions, draft.accountId, (value) => (draft.accountId = value))),
        field('To account', select(accountOptions, draft.toAccountId, (value) => (draft.toAccountId = value))),
        clearedField,
        notesField,
      )
    : el(
        'div',
        { class: 'form-grid' },
        dateField,
        field('Type', typeSelect),
        amountField,
        taxField,
        field('Account', select(accountOptions, draft.accountId, (value) => (draft.accountId = value))),
        field('Payee', payeeInput),
        checkField,
        field(
          'Contact (optional)',
          select(
            [
              { value: '', label: 'Not linked' },
              ...data.clients
                .slice()
                .sort((a, b) => String(a.name).localeCompare(String(b.name)))
                .map((contact) => ({ value: contact.id, label: contact.name })),
            ],
            draft.contactId,
            (value) => {
              draft.contactId = value;
              const contact = state.byId(data.clients, value);
              if (contact && !draft.payee.trim()) {
                draft.payee = contact.name;
                payeeInput.value = contact.name;
              }
            },
          ),
          'Payable or receivable',
        ),
        field(
          'Category',
          draft.splitMode
            ? el(
                'div',
                { class: 'row-actions' },
                chip(`Split · ${draft.splitRows.length} lines`, 'info'),
                button('Stop splitting', stopSplit, 'ghost'),
              )
            : categorySelect,
        ),
        field(
          'Project (optional)',
          select(
            [{ value: '', label: 'None' }, ...data.projects.map((p) => ({ value: p.id, label: p.name }))],
            draft.projectId,
            (value) => (draft.projectId = value),
          ),
        ),
        clearedField,
        notesField,
      );

  return card(
    source
      ? isTransfer
        ? 'Edit transfer'
        : draft.splitMode
          ? 'Edit split transaction'
          : 'Edit transaction'
      : isTransfer
        ? 'New transfer'
        : 'New transaction',
    ui.error ? banner(ui.error, 'danger') : null,
    isTransfer
      ? el(
          'p',
          { class: 'muted' },
          'Moves money between your own accounts. It writes one row in each account and never counts as income or spending.',
        )
      : null,
    grid,
    draft.splitMode ? splitEditor() : null,
    el(
      'div',
      { class: 'row-actions' },
      !isTransfer && !draft.splitMode && !source?.splitGroupId
        ? button('Split across categories', startSplit, 'ghost')
        : null,
      button('Cancel', () => closeForm(ctx), 'ghost'),
      button(source ? 'Save changes' : isTransfer ? 'Add transfer' : 'Add transaction', save, 'primary'),
    ),
  );
}

async function remove(ctx, tx) {
  const issue = lockError(accountFor(tx), tx.date);
  if (issue) {
    alert(issue);
    return;
  }
  // A credit note points at this row; deleting it would leave the refund
  // register, the note and the end-of-day drawer count disagreeing.
  const note = creditNoteFor(tx);
  if (note) {
    alert(`This register row pays credit note ${note.number || ''}. Delete the credit note first.`);
    return;
  }
  // A split group is one bank entry, so deleting any part removes the whole
  // thing rather than leaving the remaining lines short of the statement.
  if (tx.splitGroupId) {
    const group = splits.groupRows(state.data.transactions, tx.splitGroupId);
    if (!confirm(`Delete this split transaction? ${group.length} rows are removed.`)) return;
    for (const row of group) {
      const lockedIssue = lockError(accountFor(row), row.date);
      if (lockedIssue) {
        alert(lockedIssue);
        return;
      }
    }
    for (const row of group) await state.discard('transaction', row);
    scheduleSync();
    ctx.refresh();
    return;
  }
  if (tx.transferId) {
    if (!confirm('Delete this transfer? Both sides are removed.')) return;
    for (const row of state.data.transactions.filter((item) => item.transferId === tx.transferId)) {
      const lockedIssue = lockError(accountFor(row), row.date);
      if (lockedIssue) {
        alert(lockedIssue);
        return;
      }
      await state.discard('transaction', row);
    }
    scheduleSync();
    ctx.refresh();
    return;
  }
  // A split payment wrote one register row per mapped line account. Deleting
  // one part would leave the payment holding money the register no longer has,
  // so the whole payment is removed from its invoice or bill instead.
  const splitOwner = [...state.data.billPayments, ...state.data.payments].find((row) => {
    const ids = paymentTransactionIds(row);
    return ids.length > 1 && ids.includes(tx.id);
  });
  if (splitOwner) {
    alert('This register row is one part of a split payment. Delete the payment from its invoice or bill.');
    return;
  }
  if (!confirm(`Delete the ${fmtMoney(tx.amount)} transaction from ${tx.date}?`)) return;
  // Removing a bill's payment reopens the bill instead of leaving it marked
  // paid with no money behind it.
  for (const payment of state.data.billPayments.filter((row) => row.transactionId === tx.id)) {
    await state.discard('billPayment', payment);
  }
  for (const bill of state.data.bills.filter((row) => row.transactionId === tx.id)) {
    const left = state.data.billPayments.some(
      (row) => row.billId === bill.id && !row.deleted && row.transactionId !== tx.id,
    );
    await state.commit(
      'bill',
      { ...bill, status: 'open', transactionId: left ? bill.transactionId : null, paidDate: left ? bill.paidDate : null },
      'update',
    );
  }
  await state.discard('transaction', tx);
  scheduleSync();
  ctx.refresh();
}

function exportCsv() {
  const rows = filtered();
  const lines = [
    ['date', 'payee', 'notes', 'category', 'project', 'account', 'amount', 'tax', 'cleared'],
    ...rows.map((tx) => [
      tx.date,
      tx.payee || '',
      tx.notes || '',
      state.categoryName(tx.categoryId),
      state.byId(state.data.projects, tx.projectId)?.name || '',
      state.accountLabel(tx.accountId),
      (tx.amount / 100).toFixed(2),
      ((Number(tx.taxCents) || 0) / 100).toFixed(2),
      tx.cleared ? 'yes' : 'no',
    ]),
  ];
  download(`moneycraft-${ui.month || 'all'}.csv`, toCsv(lines), 'text/csv;charset=utf-8');
}

/* ------------------------------------------------------------- ribbon */

function openTransfer(ctx) {
  ui.editing = null;
  ui.draft = draftFor(null);
  ui.draft.type = 'transfer';
  ui.draft.toAccountId =
    state.data.accounts.find((row) => row.id !== ui.draft.accountId)?.id || '';
  ui.formOpen = true;
  ui.error = '';
  ctx.refresh();
}

export function commands(ctx) {
  return [
    {
      label: 'Record',
      items: [
        {
          label: 'New transaction',
          run: () => openForm(ctx, null),
        },
        { label: 'Transfer', run: () => openTransfer(ctx) },
      ],
    },
    {
      label: 'Review',
      items: [
        {
          label: 'Reconcile',
          run: () => {
            ui.reconcile = !ui.reconcile;
            ctx.refresh();
          },
        },
      ],
    },
    {
      label: 'Accounts',
      items: [
        { label: 'Account ledger', run: () => ctx.navigate('account') },
        { label: 'Starting balances', run: () => ctx.navigate('opening') },
        { label: 'Add account', run: () => ctx.navigate('settings') },
      ],
    },
    {
      label: 'Statement',
      items: [
        { label: 'Import', run: () => ctx.navigate('import') },
        { label: 'Export CSV', run: () => exportCsv() },
      ],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

/* --------------------------------------------------------- reconcile */

function reconcileCard(ctx, currency) {
  const { data } = state;
  const account =
    state.byId(data.accounts, ui.reconAccountId || ui.accountId) || data.accounts[0];
  const upTo = ui.statementDate || todayISO();
  ui.statementDate = upTo;

  const summary = reconcile.reconcileSummary(
    account,
    data.transactions,
    upTo,
    ui.statementBalance,
  );
  const history = reconcile.reconciliationHistory(data.reconciliations, account.id);
  const viewed = history.find((row) => row.id === ui.reconViewId) || null;
  const lockedThrough = account.reconciledThrough || '';

  const markCleared = async (tx) => {
    const issue = lockError(account, tx.date);
    if (issue) {
      ui.error = issue;
      ctx.refresh();
      return;
    }
    await state.commit('transaction', { ...tx, cleared: true }, 'update');
    scheduleSync();
    ctx.refresh();
  };

  const save = async () => {
    const dateIssue = dateProblem(upTo, { field: 'Statement date' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    if (!summary.entered) {
      ui.error = 'Enter the closing balance before saving a reconciliation.';
      ctx.refresh();
      return;
    }
    if (!summary.balanced && !ui.reconNotes.trim()) {
      ui.error = 'A reconciliation with a difference needs a note explaining it.';
      ctx.refresh();
      return;
    }

    const existing = history.find((row) => String(row.statementDate).slice(0, 10) === upTo);
    const ids = reconcile.transactionIdsFor(account.id, data.transactions, upTo);
    const now = new Date().toISOString();
    const saved = await state.commit(
      'reconciliation',
      {
        ...(existing || {}),
        id: existing?.id || uid(),
        accountId: account.id,
        statementDate: upTo,
        statementBalance: summary.entered ? Number(ui.statementBalance) : 0,
        clearedBalance: summary.cleared,
        difference: summary.difference,
        transactionIds: JSON.stringify(ids),
        notes: ui.reconNotes.trim(),
        rev: existing?.rev ?? 0,
        createdAt: existing?.createdAt ?? now,
      },
      existing ? 'update' : 'create',
    );

    // Locking keeps the UI from silently rewriting a reconciled period. The
    // history row remains the record; Unlock clears the account cut-off without
    // deleting that history.
    const through = !account.reconciledThrough || upTo > account.reconciledThrough
      ? upTo
      : account.reconciledThrough;
    await state.commit(
      'account',
      { ...account, reconciledThrough: through },
      'update',
    );

    ui.reconViewId = saved.id;
    ui.reconNotes = '';
    ui.reconMessage = `Reconciliation saved for ${upTo}: ${ids.length} cleared row${
      ids.length === 1 ? '' : 's'
    }, difference ${fmtMoney(summary.difference, currency)}. Transactions through ${through} are locked.`;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  const unlock = async () => {
    if (
      !confirm(
        `Unlock ${account.name} through ${account.reconciledThrough}? The saved reconciliation history stays; only the edit lock is removed.`,
      )
    ) {
      return;
    }
    await state.commit(
      'account',
      { ...account, reconciledThrough: null },
      'update',
    );
    ui.reconMessage = `${account.name} unlocked. You can edit older transactions again.`;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  // The summary follows the closing balance as it is typed, so the difference
  // and the save button never wait for the next full repaint.
  const summaryGrid = (view) =>
    el(
      'div',
      { class: 'grid cols-3' },
      kpi('Cleared balance', fmtMoney(view.cleared, currency), `${view.clearedCount} rows`),
      kpi('All posted', fmtMoney(view.book, currency), 'cleared and pending'),
      !view.entered
        ? kpi('Difference', '—', 'enter the closing balance')
        : view.balanced
          ? kpi('Difference', fmtMoney(0, currency), 'balanced', 'ok')
          : kpi(
              'Difference',
              fmtMoney(view.difference, currency),
              view.difference > 0 ? 'statement is higher' : 'statement is lower',
              'warn',
            ),
    );
  const differenceBox = summaryGrid(summary);
  const paintSummary = () => {
    const next = reconcile.reconcileSummary(account, data.transactions, upTo, ui.statementBalance);
    differenceBox.replaceChildren(...summaryGrid(next).childNodes);
    saveButton.disabled = !next.entered;
  };

  const saveButton = button('Save reconciliation', save, 'primary');
  saveButton.disabled = !summary.entered;

  return el(
    'div',
    {},
    card(
      'Reconcile with a statement',
      ui.error ? banner(ui.error, 'danger') : null,
      ui.reconMessage ? banner(ui.reconMessage, 'info') : null,
      el(
        'p',
        { class: 'muted' },
        'Type the closing balance printed by the bank. Cleared rows are compared with it; save the reconciliation to lock the period and keep a history. Pending rows are not changed unless you mark them cleared.',
      ),
      el(
        'div',
        { class: 'form-grid' },
        field(
          'Account',
          select(
            data.accounts.map((item) => ({ value: item.id, label: item.name })),
            account.id,
            (value) => {
              ui.reconAccountId = value;
              ui.statementBalance = null;
              ui.reconViewId = null;
              ui.reconMessage = '';
              ui.error = '';
              ctx.refresh();
            },
          ),
        ),
        field(
          'Statement date',
          el('input', {
            type: 'date',
            value: upTo,
            onchange: (event) => {
              ui.statementDate = event.target.value || todayISO();
              ui.statementBalance = null;
              ui.reconViewId = null;
              ui.reconMessage = '';
              ui.error = '';
              ctx.refresh();
            },
          }),
        ),
        field(
          'Closing balance',
          input({
            value: ui.statementBalance === null ? '' : (ui.statementBalance / 100).toFixed(2),
            placeholder: '0.00',
            inputmode: 'decimal',
            oninput: (event) => {
              ui.statementBalance = parseMoney(event.target.value);
              paintSummary();
            },
          }),
          'As printed by the bank',
        ),
        field(
          'Difference note',
          input({
            value: ui.reconNotes,
            placeholder: 'Required when the difference is not zero',
            oninput: (event) => (ui.reconNotes = event.target.value),
          }),
          null,
        ),
      ),
      differenceBox,
      summary.entered && !summary.balanced
        ? banner(
            `The statement and the cleared register differ by ${fmtMoney(
              summary.difference,
              currency,
            )}. You can save this reconciliation with a note; the rows stay unlocked until you choose Unlock.`,
            'danger',
          )
        : null,
      lockedThrough
        ? el(
            'p',
            { class: 'muted' },
            `🔒 ${account.name} is locked through ${lockedThrough}. Edits and deletes on or before that date are blocked in the register.`,
          )
        : null,
      summary.pending.length
        ? el(
            'div',
            {},
            el(
              'p',
              { class: 'muted' },
              `${summary.pending.length} uncleared transaction${
                summary.pending.length === 1 ? '' : 's'
              } up to ${fmtDate(upTo)}.`,
            ),
            table(
              ['Date', 'Payee', 'Amount', ''],
              summary.pending.slice(0, 25).map((tx) => [
                fmtDate(tx.date),
                tx.payee || '—',
                el('span', { class: 'num' }, fmtMoney(tx.amount, currency)),
                reconcile.isLocked(account, tx.date)
                  ? chip('Locked', 'muted')
                  : button('Mark cleared', () => void markCleared(tx), 'ghost'),
              ]),
            ),
          )
        : el('p', { class: 'muted' }, 'Everything up to that date is already marked cleared.'),
      el(
        'div',
        { class: 'row-actions' },
        saveButton,
        lockedThrough ? button(`Unlock through ${lockedThrough}`, unlock, 'ghost') : null,
        button(
          'Close reconcile',
          () => {
            ui.reconcile = false;
            ui.reconMessage = '';
            ui.error = '';
            clearRouteQuery();
            ctx.refresh();
          },
          'ghost',
        ),
      ),
    ),
    historyCard(ctx, history, currency),
    viewedCard(ctx, viewed, currency),
  );
}

function historyCard(ctx, history, currency) {
  return card(
    'Reconciliation history',
    history.length
      ? table(
          ['Statement date', 'Closing', 'Cleared', 'Difference', 'Rows', 'Note', ''],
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
            row.notes || '—',
            button(
              ui.reconViewId === row.id ? 'Close' : 'Open',
              () => {
                ui.reconViewId = ui.reconViewId === row.id ? null : row.id;
                ctx.refresh();
              },
              'ghost',
            ),
          ]),
        )
      : el('p', { class: 'muted' }, 'No saved reconciliations for this account yet.'),
  );
}

function viewedCard(ctx, reconciliation, currency) {
  if (!reconciliation) return null;
  const ids = new Set(reconcile.savedIds(reconciliation));
  const rows = state.data.transactions
    .filter((tx) => ids.has(tx.id) && !tx.deleted)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  return card(
    `Saved reconciliation · ${fmtDate(reconciliation.statementDate)}`,
    el(
      'p',
      { class: 'muted' },
      'Read-only history. Reopen the statement from Reconcile if you need to change a row; this saved record is not edited by opening it.',
    ),
    el(
      'div',
      { class: 'grid cols-3' },
      kpi('Closing balance', fmtMoney(reconciliation.statementBalance, currency), 'as saved'),
      kpi('Cleared balance', fmtMoney(reconciliation.clearedBalance, currency), `${ids.size} rows`),
      kpi(
        'Difference',
        fmtMoney(reconciliation.difference, currency),
        Number(reconciliation.difference) ? 'explained in the note' : 'balanced',
        Number(reconciliation.difference) ? 'warn' : 'ok',
      ),
    ),
    reconciliation.notes ? el('p', {}, reconciliation.notes) : null,
    rows.length
      ? table(
          ['Date', 'Payee', 'Amount'],
          rows.slice(0, 50).map((tx) => [
            fmtDate(tx.date),
            tx.payee || '—',
            el('span', { class: 'num' }, fmtMoney(tx.amount, currency)),
          ]),
        )
      : el('p', { class: 'muted' }, 'The saved transaction ids no longer resolve to live rows.'),
    rows.length > 50
      ? el('p', { class: 'muted' }, `Showing the first 50 of ${rows.length} rows.`)
      : null,
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Close',
        () => {
          ui.reconViewId = null;
          ctx.refresh();
        },
        'ghost',
      ),
    ),
  );
}

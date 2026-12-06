import { dateProblem, el, fmtDate, fmtMoney, fmtQty, lineTaxProblem, parseMoney, parseQty, taxBpProblem, todayISO, uid } from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { FREQUENCIES, isDue, planPosting, dueRules } from '../recurring.js';
import { scheduleSync } from '../sync.js';
import { getBusiness } from '../config.js';
import { banner, button, card, chip, field, input, pageHead, select, table } from '../ui.js';

const ui = { draft: null, editingId: null, error: '', notice: '', routeQuery: '' };

function blank(kind = 'expense') {
  return {
    kind,
    payee: '',
    amount: 0,
    type: 'expense',
    accountId: state.data.accounts[0]?.id || '',
    categoryId: '',
    clientId: '',
    projectId: '',
    taxBp: 0,
    frequency: 'monthly',
    nextDate: todayISO(),
    notes: '',
    lines: [],
    removedLineIds: [],
  };
}

function fromRule(rule) {
  const kind = rule.kind === 'invoice' ? 'invoice' : 'expense';
  return {
    kind,
    payee: rule.payee || '',
    amount: Math.abs(rule.amount || 0),
    type: (rule.amount || 0) > 0 ? 'income' : 'expense',
    accountId: rule.accountId || state.data.accounts[0]?.id || '',
    categoryId: rule.categoryId || '',
    clientId: rule.clientId || '',
    projectId: rule.projectId || '',
    taxBp: Number(rule.taxBp) || 0,
    frequency: rule.frequency || 'monthly',
    nextDate: rule.nextDate || todayISO(),
    notes: rule.notes || '',
    lines:
      kind === 'invoice'
        ? state.data.recurringLines
            .filter((line) => line.recurringId === rule.id && !line.deleted)
            .sort((a, b) => (a.position || 0) - (b.position || 0))
            .map((line, index) => ({
              id: line.id,
              description: line.description || '',
              quantity: Number(line.quantity) || 0,
              unitPrice: Number(line.unitPrice) || 0,
              taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
              position: index,
              isNew: false,
              rev: line.rev,
              createdAt: line.createdAt,
            }))
        : [],
    removedLineIds: [],
  };
}

function newLine(position) {
  return {
    id: uid(),
    description: '',
    quantity: 100,
    unitPrice: 0,
    taxBp: null,
    position,
    isNew: true,
  };
}

function draftTotals(draft) {
  return model.invoiceTotals(
    {
      id: draft.id || 'recurring-draft',
      taxBp: Number(draft.taxBp) || 0,
      discountType: '',
      discountValue: 0,
    },
    draft.lines.map((line, index) => ({
      ...line,
      invoiceId: draft.id || 'recurring-draft',
      position: index,
      taxable: true,
      deleted: false,
    })),
    [],
  );
}

function customerOptions(currentId = '') {
  const customers = state.data.clients.filter(
    (contact) => contact.kind !== 'vendor' || contact.id === currentId,
  );
  return customers.length ? customers : state.data.clients;
}

export function render(root, ctx) {
  const { data } = state;
  const currency = data.accounts[0]?.currency || 'USD';

  root.append(pageHead('Recurring & scheduled'));
  if (ui.error) root.append(banner(ui.error, 'danger'));
  if (ui.notice) root.append(banner(ui.notice, 'info'));

  if (!data.accounts.length) {
    root.append(
      card(
        'An account comes first',
        banner('Scheduled items post into an account, so add one before setting them up.', 'warn'),
        el('div', { class: 'row-actions' }, el('a', { class: 'btn', href: '#/settings' }, 'Open settings')),
      ),
    );
    return;
  }

  applyRouteParams();

  const due = dueRules(data.recurring, todayISO());

  root.append(
    card(
      'Due now',
      el(
        'p',
        { class: 'muted' },
        due.length
          ? `${due.length} scheduled item${due.length === 1 ? '' : 's'} should have posted by today. Expense rules write a pending register row; invoice rules create a draft invoice. Both move the schedule forward.`
          : 'Nothing is due. Rules post on their own date when you press Post due items.',
      ),
      el(
        'div',
        { class: 'row-actions' },
        button(due.length ? `Post ${due.length} due item${due.length === 1 ? '' : 's'}` : 'Post due items', () => void postAllDue(ctx), due.length ? 'primary' : ''),
      ),
    ),
  );

  root.append(editorCard(ctx, currency));
  root.append(listCard(ctx, currency));
}

function applyRouteParams() {
  const query = String(location.hash.split('?')[1] || '');
  if (!query || query === ui.routeQuery) return;
  ui.routeQuery = query;
  if (new URLSearchParams(query).get('new') === '1') {
    ui.draft = blank();
    ui.editingId = null;
    ui.error = '';
    ui.notice = '';
  }
}

export function commands(ctx) {
  return [
    {
      label: 'Schedule',
      items: [
        {
          label: 'New schedule',
          run: () => {
            ui.draft = blank();
            ui.editingId = null;
            ui.error = '';
            ctx.refresh();
          },
        },
        {
          label: 'New recurring invoice',
          run: () => {
            ui.draft = blank('invoice');
            ui.editingId = null;
            ui.error = '';
            ui.notice = '';
            ctx.refresh();
          },
        },
        { label: 'Post due items', run: () => void postAllDue(ctx) },
      ],
    },
    {
      label: 'Records',
      items: [
        { label: 'Register', run: () => ctx.navigate('transactions') },
        { label: 'Invoices', run: () => ctx.navigate('invoices') },
      ],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

/* ------------------------------------------------------------- editor */

function editorCard(ctx, currency) {
  const { data } = state;
  const editing = ui.editingId ? state.byId(data.recurring, ui.editingId) : null;
  if (!ui.draft) ui.draft = editing ? fromRule(editing) : blank();
  const draft = ui.draft;
  const isInvoice = draft.kind === 'invoice';

  const expenseCategories = data.categories.filter((category) => category.kind === 'expense');
  const incomeCategories = data.categories.filter((category) => category.kind === 'income');
  const categoryOptions = (kind) => [
    { value: '', label: 'Uncategorised' },
    ...(kind === 'income' ? incomeCategories : expenseCategories).map((category) => ({
      value: category.id,
      label: category.name,
    })),
  ];

  const setKind = (kind) => {
    draft.kind = kind;
    if (kind === 'invoice') {
      draft.lines = draft.lines.length ? draft.lines : [newLine(0)];
      draft.clientId = draft.clientId || customerOptions()[0]?.id || '';
    }
    ctx.refresh();
  };

  const save = async () => {
    const dateIssue = dateProblem(draft.nextDate, { field: 'Next date' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    const taxIssue = isInvoice
      ? taxBpProblem(draft.taxBp) || lineTaxProblem(draft.lines)
      : '';
    if (taxIssue) {
      ui.error = taxIssue;
      ctx.refresh();
      return;
    }
    if (isInvoice) {
      if (!draft.clientId) {
        ui.error = 'Pick the customer this recurring invoice is for.';
        ctx.refresh();
        return;
      }
      const lines = draft.lines.filter((line) => line.description.trim());
      if (!lines.length) {
        ui.error = 'Add at least one line with a description.';
        ctx.refresh();
        return;
      }
      draft.lines = lines;
    } else {
      if (!draft.payee.trim()) {
        ui.error = 'Give the schedule a payee.';
        ctx.refresh();
        return;
      }
      if (!draft.amount) {
        ui.error = 'Enter an amount above zero.';
        ctx.refresh();
        return;
      }
    }

    const now = new Date().toISOString();
    const total = isInvoice ? draftTotals(draft).total : 0;
    if (isInvoice && total <= 0) {
      ui.error = 'The invoice lines need a value above zero.';
      ctx.refresh();
      return;
    }
    const amount = isInvoice
      ? total
      : draft.type === 'expense'
        ? -Math.abs(draft.amount)
        : Math.abs(draft.amount);
    const clientId = isInvoice ? draft.clientId : null;
    const client = state.byId(state.data.clients, clientId);

    const saved = await state.commit(
      'recurring',
      {
        ...(editing || {}),
        id: editing?.id || uid(),
        kind: draft.kind,
        accountId: draft.accountId || state.data.accounts[0]?.id || '',
        categoryId: isInvoice ? null : draft.categoryId || null,
        clientId,
        projectId: draft.projectId || null,
        payee: isInvoice ? client?.name || '' : draft.payee.trim(),
        notes: draft.notes,
        amount,
        taxBp: isInvoice ? Number(draft.taxBp) || 0 : 0,
        frequency: draft.frequency,
        nextDate: draft.nextDate,
        active: true,
        rev: editing?.rev ?? 0,
        createdAt: editing?.createdAt ?? now,
      },
      editing ? 'update' : 'create',
    );

    if (isInvoice) {
      for (const [index, line] of draft.lines.entries()) {
        await state.commit(
          'recurringLine',
          {
            id: line.id,
            recurringId: saved.id,
            description: line.description.trim(),
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
            position: index,
            rev: line.rev ?? 0,
            createdAt: line.createdAt ?? now,
          },
          line.isNew ? 'create' : 'update',
        );
      }
      for (const id of draft.removedLineIds) {
        const row = state.data.recurringLines.find((line) => line.id === id);
        if (row) await state.discard('recurringLine', row);
      }
    } else if (editing) {
      // A template that changed from invoice to expense no longer owns lines.
      for (const line of state.data.recurringLines.filter((row) => row.recurringId === editing.id)) {
        await state.discard('recurringLine', line);
      }
    }

    ui.draft = null;
    ui.editingId = null;
    ui.error = '';
    ui.notice = isInvoice
      ? 'Recurring invoice saved. Press Create draft when it is due.'
      : editing
        ? 'Schedule updated.'
        : 'Schedule saved. It posts when its date arrives.';
    scheduleSync();
    ctx.refresh();
  };

  return card(
    editing ? 'Edit schedule' : isInvoice ? 'New recurring invoice' : 'New schedule',
    ui.error ? banner(ui.error, 'danger') : null,
    el(
      'div',
      { class: 'form-grid' },
      field('Type', select(
        [
          { value: 'expense', label: 'Expense or income schedule' },
          { value: 'invoice', label: 'Recurring customer invoice' },
        ],
        draft.kind,
        setKind,
      )),
      isInvoice
        ? field('Customer', select(
            customerOptions(draft.clientId).map((contact) => ({ value: contact.id, label: contact.name })),
            draft.clientId,
            (value) => {
              draft.clientId = value;
              ctx.refresh();
            },
          ))
        : field('Payee', input({
            value: draft.payee,
            placeholder: 'Rent, salary, insurance…',
            oninput: (event) => (draft.payee = event.target.value),
          })),
      !isInvoice
        ? field('Type', select(
            [
              { value: 'expense', label: 'Expense (money out)' },
              { value: 'income', label: 'Income (money in)' },
            ],
            draft.type,
            (value) => {
              draft.type = value;
              draft.categoryId = '';
              ctx.refresh();
            },
          ))
        : null,
      !isInvoice
        ? field('Amount', input({
            value: draft.amount ? (draft.amount / 100).toFixed(2) : '',
            placeholder: '0.00',
            inputmode: 'decimal',
            oninput: (event) => (draft.amount = parseMoney(event.target.value) || 0),
          }), currency)
        : null,
      field('Repeats', select(FREQUENCIES, draft.frequency, (value) => {
        draft.frequency = value;
        ctx.refresh();
      })),
      field('Next date', el('input', {
        type: 'date',
        value: draft.nextDate,
        onchange: (event) => {
          draft.nextDate = event.target.value || todayISO();
          ctx.refresh();
        },
      })),
      !isInvoice
        ? field('Account', select(
            state.data.accounts.map((account) => ({ value: account.id, label: account.name })),
            draft.accountId,
            (value) => {
              draft.accountId = value;
              ctx.refresh();
            },
          ))
        : null,
      !isInvoice
        ? field('Category', select(categoryOptions(draft.type), draft.categoryId, (value) => {
            draft.categoryId = value;
            ctx.refresh();
          }))
        : null,
      isInvoice
        ? field('Tax %', input({
            value: (Number(draft.taxBp) / 100).toFixed(2),
            inputmode: 'decimal',
            oninput: (event) => {
              draft.taxBp = Math.round((Number(String(event.target.value).replace(',', '.')) || 0) * 100);
              ctx.refresh();
            },
          }), 'Fallback for lines with no rate of their own')
        : null,
      field('Project (optional)', select(
        [{ value: '', label: 'None' }, ...state.data.projects.map((project) => ({ value: project.id, label: project.name }))],
        draft.projectId,
        (value) => {
          draft.projectId = value;
          ctx.refresh();
        },
      )),
      field('Notes', input({
        value: draft.notes,
        placeholder: 'Optional',
        oninput: (event) => (draft.notes = event.target.value),
      })),
    ),
    isInvoice ? recurringLineEditor(ctx, draft, currency) : null,
    el(
      'div',
      { class: 'row-actions' },
      editing || ui.draft
        ? button('Cancel', () => {
            ui.draft = null;
            ui.editingId = null;
            ui.error = '';
            ctx.refresh();
          }, 'ghost')
        : null,
      button(editing ? 'Save schedule' : isInvoice ? 'Save recurring invoice' : 'Add schedule', save, 'primary'),
    ),
  );
}

function recurringLineEditor(ctx, draft, currency) {
  const lines = draft.lines;
  const totalsEl = el('span', { class: 'muted' });
  const syncTotals = () => {
    const next = draftTotals(draft);
    totalsEl.textContent = `${next.lines.length} lines · subtotal ${fmtMoney(next.subtotal, currency)} · total ${fmtMoney(next.total, currency)}`;
  };
  syncTotals();
  return el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: 'table' },
      el('thead', {}, el('tr', {},
        el('th', {}, 'Description'),
        el('th', { class: 'num' }, 'Qty'),
        el('th', { class: 'num' }, 'Unit price'),
        el('th', { class: 'num' }, 'Tax %'),
        el('th', { class: 'num' }, 'Line total'),
        el('th', {}, ''),
      )),
      el('tbody', {}, ...lines.map((line) => {
        const rowTotal = el('span', { class: 'num' });
        const syncRow = () => {
          rowTotal.textContent = fmtMoney(Math.round((line.quantity * line.unitPrice) / 100), currency);
          syncTotals();
        };
        syncRow();
        return el(
        'tr',
        {},
        el('td', {}, input({
          value: line.description,
          placeholder: 'What is being billed',
          oninput: (event) => (line.description = event.target.value),
        })),
        el('td', { class: 'num' }, input({
          value: fmtQty(line.quantity),
          inputmode: 'decimal',
          oninput: (event) => {
            line.quantity = parseQty(event.target.value) || 0;
            syncRow();
          },
        })),
        el('td', { class: 'num' }, input({
          value: (Number(line.unitPrice) / 100).toFixed(2),
          inputmode: 'decimal',
          oninput: (event) => {
            line.unitPrice = parseMoney(event.target.value) || 0;
            syncRow();
          },
        })),
        el('td', { class: 'num' }, input({
          value: line.taxBp === null || line.taxBp === undefined ? '' : (Number(line.taxBp) / 100).toFixed(2),
          placeholder: (Number(draft.taxBp) / 100).toFixed(2),
          inputmode: 'decimal',
          oninput: (event) => {
            const text = String(event.target.value).trim();
            line.taxBp = text ? Math.round((Number(text.replace(',', '.')) || 0) * 100) : null;
            syncRow();
          },
        })),
        el('td', { class: 'num' }, rowTotal),
        el('td', {}, el('button', {
          type: 'button',
          class: 'icon-btn',
          title: 'Remove line',
          onclick: () => {
            draft.lines = draft.lines.filter((row) => row.id !== line.id);
            if (!line.isNew) draft.removedLineIds.push(line.id);
            ctx.refresh();
          },
        }, '✕')),
      );
      })),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Add line', () => {
        draft.lines.push(newLine(draft.lines.length));
        ctx.refresh();
      }, 'ghost'),
      totalsEl,
    ),
  );
}

/* --------------------------------------------------------------- list */

function listCard(ctx, currency) {
  const rules = [...state.data.recurring].sort((a, b) =>
    String(a.nextDate).localeCompare(String(b.nextDate)),
  );

  if (!rules.length) {
    return card(
      'Scheduled items',
      el('p', { class: 'muted' }, 'Nothing scheduled yet. Rent, subscriptions, salary and recurring customer invoices are the usual first ones.'),
    );
  }

  const today = todayISO();

  return card(
    `Scheduled items · ${rules.length}`,
    table(
      ['Payee / customer', 'Type', 'Amount', 'Repeats', 'Next date', 'Status', ''],
      rules.map((rule) => [
        rule.kind === 'invoice'
          ? state.clientName(rule.clientId) || rule.payee || '—'
          : rule.payee || '—',
        rule.kind === 'invoice' ? chip('Invoice', 'info') : chip('Register', 'muted'),
        el(
          'span',
          { class: `num ${rule.amount > 0 ? 'amount-pos' : ''}` },
          fmtMoney(rule.amount, currency),
        ),
        FREQUENCIES.find((item) => item.value === rule.frequency)?.label || rule.frequency,
        fmtDate(rule.nextDate),
        isDue(rule, today) ? chip('Due', 'warn') : chip('Scheduled', 'muted'),
        el(
          'div',
          { class: 'row-actions' },
          button(rule.kind === 'invoice' ? 'Create draft' : 'Post', () => void postRule(rule, ctx, false), 'ghost'),
          button('Edit', () => {
            ui.editingId = rule.id;
            ui.draft = fromRule(rule);
            ui.error = '';
            ctx.refresh();
          }, 'ghost'),
          el('button', {
            class: 'icon-btn',
            title: 'Delete schedule',
            onclick: () => void removeRule(rule, ctx),
          }, '✕'),
        ),
      ]),
    ),
  );
}

/* ------------------------------------------------------------ posting */

async function postRule(rule, ctx, allDue = true) {
  if (rule.kind === 'invoice') return postInvoice(rule, ctx, allDue);

  const today = todayISO();
  const plan = planPosting(rule, allDue ? today : rule.nextDate);
  if (!plan.dates.length) {
    ui.notice = `“${rule.payee}” is not due until ${fmtDate(rule.nextDate)}.`;
    ctx.refresh();
    return 0;
  }

  if (rule.amount < 0) {
    const account = state.byId(state.data.accounts, rule.accountId);
    const issue = account
      ? model.accountFundsError(
          account,
          state.data.transactions,
          rule.amount * plan.dates.length,
          account.currency || 'USD',
        )
      : '';
    if (issue) {
      ui.error = issue;
      ctx.refresh();
      return 0;
    }
  }

  for (const date of plan.dates) {
    await state.commit(
      'transaction',
      {
        id: uid(),
        accountId: rule.accountId,
        categoryId: rule.categoryId || null,
        projectId: rule.projectId || null,
        date,
        payee: rule.payee,
        notes: rule.notes || 'Scheduled',
        amount: rule.amount,
        cleared: false,
        rev: 0,
        createdAt: new Date().toISOString(),
      },
      'create',
    );
  }

  await state.commit('recurring', { ...rule, nextDate: plan.nextDate }, 'update');
  ui.notice = `${plan.dates.length} transaction${plan.dates.length === 1 ? '' : 's'} posted from “${rule.payee}”.`;
  scheduleSync();
  return plan.dates.length;
}

async function postInvoice(rule, ctx, allDue = true) {
  const contact = state.byId(state.data.clients, rule.clientId);
  if (!contact) {
    ui.error = 'The customer on this recurring invoice no longer exists.';
    ctx.refresh();
    return 0;
  }
  const lines = state.data.recurringLines
    .filter((line) => line.recurringId === rule.id && !line.deleted)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  if (!lines.length) {
    ui.error = 'This recurring invoice has no lines. Edit it and add what should be billed.';
    ctx.refresh();
    return 0;
  }

  const today = todayISO();
  const plan = planPosting(rule, allDue ? today : rule.nextDate);
  if (!plan.dates.length) {
    ui.notice = `“${contact.name}” is not due until ${fmtDate(rule.nextDate)}.`;
    ctx.refresh();
    return 0;
  }

  const now = new Date().toISOString();
  const created = [];
  for (const date of plan.dates) {
    const invoiceId = uid();
    const number = state.nextInvoiceNumber();
    await state.commit(
      'invoice',
      {
        id: invoiceId,
        number,
        clientId: contact.id,
        projectId: rule.projectId || null,
        issueDate: date,
        dueDate: addDays(date, 30),
        currency: state.data.accounts[0]?.currency || 'USD',
        taxBp: Number(rule.taxBp) || 0,
        status: 'draft',
        issuerId: getBusiness().id,
        notes: rule.notes || `Recurring invoice from ${rule.payee || contact.name}`,
        rev: 0,
        createdAt: now,
      },
      'create',
    );
    for (const [position, line] of lines.entries()) {
      await state.commit(
        'invoiceLine',
        {
          id: uid(),
          invoiceId,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxable: true,
          taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
          position,
          refundedQuantity: 0,
          rev: 0,
          createdAt: now,
        },
        'create',
      );
    }
    created.push(number);
  }

  await state.commit('recurring', { ...rule, nextDate: plan.nextDate }, 'update');
  ui.notice = `${created.length} draft invoice${created.length === 1 ? '' : 's'} created: ${created.join(', ')}.`;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
  return created.length;
}

async function postAllDue(ctx) {
  const due = dueRules(state.data.recurring, todayISO());
  let total = 0;
  for (const rule of due) total += await postRule(rule, ctx, true);
  if (!total) ui.notice = 'Nothing was due.';
  ui.error = '';
  ctx.refresh();
}

async function removeRule(rule, ctx) {
  if (
    !confirm(
      `Delete the schedule for “${
        rule.kind === 'invoice' ? state.clientName(rule.clientId) || rule.payee : rule.payee
      }”? Transactions and invoices already created stay.`,
    )
  ) {
    return;
  }
  for (const line of state.data.recurringLines.filter((row) => row.recurringId === rule.id)) {
    await state.discard('recurringLine', line);
  }
  await state.discard('recurring', rule);
  if (ui.editingId === rule.id) {
    ui.editingId = null;
    ui.draft = null;
  }
  scheduleSync();
  ctx.refresh();
}

function addDays(iso, days) {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  date.setDate(date.getDate() + Number(days || 0));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

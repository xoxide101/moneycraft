import { el, fmtDate, fmtMoney, fmtQty, parseMoney, parseQty, todayISO, uid } from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import { getBusiness } from '../config.js';
import { banner, button, card, chip, emptyMessage, field, input, pageHead, select, table } from '../ui.js';
import { documentEditor, dateLine, documentSheet } from '../documents.js';

const ui = { draft: null, openId: null, error: '', message: '', converting: false };

function addDays(iso, days) {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  // Local parts, so a timezone ahead of UTC does not shift the day.
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function currencyOf(estimate) {
  return estimate?.currency || state.data.accounts[0]?.currency || 'USD';
}

/** Estimate lines use the invoice tax engine so line-level rates agree. */
function totalsFor(estimate, lines = state.data.estimateLines) {
  const mapped = lines
    .filter((line) => line.estimateId === estimate.id && !line.deleted)
    .sort((a, b) => (a.position || 0) - (b.position || 0))
    .map((line) => ({ ...line, invoiceId: estimate.id }));
  return model.invoiceTotals(
    { ...estimate, id: estimate.id, discountType: '', discountValue: 0 },
    mapped,
    [],
  );
}

/**
 * Contacts you quote: anyone who is not a pure vendor. The estimate's current
 * contact is always kept, so an old quote whose contact later became a vendor
 * still shows who it was for instead of a blank select.
 */
function customerOptions(currentId = '') {
  const customers = state.data.clients.filter(
    (contact) => contact.kind !== 'vendor' || contact.id === currentId,
  );
  return customers.length ? customers : state.data.clients;
}

export function render(root, ctx) {
  if (!state.data.clients.length) {
    root.append(
      pageHead('Estimates'),
      card(
        'Estimates need a contact first',
        banner('Add the person or company you are quoting, then come back and write the first estimate.', 'info'),
        el('div', { class: 'row-actions' }, el('a', { class: 'btn primary', href: '#/business' }, 'Add a contact')),
      ),
    );
    return;
  }

  applyRouteParams(ctx);

  if (ui.draft) {
    root.append(editor(ctx));
    return;
  }

  if (ui.openId) {
    const estimate = state.byId(state.data.estimates, ui.openId);
    if (estimate) {
      root.append(detail(ctx, estimate));
      return;
    }
    ui.openId = null;
  }

  root.append(listView(ctx));
}

/* --------------------------------------------------------------- list */

function listView(ctx) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  const rows = state.data.estimates
    .map((estimate) => ({
      estimate,
      totals: totalsFor(estimate),
    }))
    .map((row) => ({ ...row, view: model.estimateState(row.estimate, row.totals) }))
    .sort(
      (a, b) =>
        String(b.estimate.issueDate).localeCompare(String(a.estimate.issueDate)) ||
        String(b.estimate.number).localeCompare(String(a.estimate.number)),
    );

  const openRows = rows.filter((row) => ['draft', 'sent', 'accepted'].includes(row.view.key));
  const openTotals = {
    count: openRows.length,
    value: openRows.reduce((total, row) => total + row.totals.total, 0),
  };
  const won = rows
    .filter((row) => ['accepted', 'converted'].includes(row.view.key))
    .reduce((total, row) => total + row.totals.total, 0);
  const converted = rows.filter((row) => row.view.key === 'converted').length;

  return el(
    'div',
    { class: 'view' },
    pageHead('Estimates', button('New estimate', () => newDraft(ctx), 'primary')),
    el(
      'div',
      { class: 'grid cols-3' },
      stat('Open quotes', fmtMoney(openTotals.value, currency), `${openTotals.count} awaiting an answer`),
      stat('Accepted', fmtMoney(won, currency), 'accepted or invoiced', 'ok'),
      stat('Invoiced', String(converted), `${rows.length} estimates in total`),
    ),
    card(
      'All estimates',
      rows.length
        ? table(
            ['Number', 'Contact', 'Issued', 'Valid until', 'Total', 'Status'],
            rows.map((row) => [
              el(
                'a',
                {
                  href: '#',
                  onclick: (event) => {
                    event.preventDefault();
                    open(ctx, row.estimate.id);
                  },
                },
                row.estimate.number || '—',
              ),
              state.contactName(row.estimate.clientId) || '—',
              fmtDate(row.estimate.issueDate),
              fmtDate(row.estimate.expiryDate, 'No expiry'),
              el('span', { class: 'num' }, fmtMoney(row.totals.total, currencyOf(row.estimate))),
              chip(row.view.label, row.view.tone),
            ]),
          )
        : emptyMessage('No estimates yet.', 'Write the first one', () => newDraft(ctx)),
    ),
  );
}

function stat(label, value, note, tone = '') {
  return el(
    'div',
    { class: `kpi ${tone}` },
    el('span', { class: 'kpi-label' }, label),
    el('strong', { class: 'kpi-value' }, value),
    el('span', { class: 'kpi-note' }, note),
  );
}

function open(ctx, id) {
  ui.openId = id;
  ui.message = '';
  ctx.refresh();
}

/* -------------------------------------------------------------- editor */

function newDraft(ctx) {
  const today = todayISO();
  ui.error = '';
  ui.message = '';
  ui.openId = null;
  ui.draft = {
    isNew: true,
    id: uid(),
    number: state.nextEstimateNumber(),
    clientId: customerOptions()[0]?.id || '',
    projectId: '',
    issueDate: today,
    expiryDate: addDays(today, 30),
    currency: state.data.accounts[0]?.currency || 'USD',
    taxBp: 0,
    status: 'draft',
    issuerId: getBusiness().id,
    notes: '',
    rev: 0,
    createdAt: new Date().toISOString(),
    lines: [newLine(0)],
    removedLineIds: [],
  };
  ctx.refresh();
}

function newLine(position) {
  return {
    id: uid(),
    description: '',
    quantity: 100,
    unitPrice: 0,
    taxBp: null,
    taxJurisdiction: '',
    position,
    isNew: true,
  };
}

function editDraft(ctx, estimate) {
  ui.error = '';
  ui.message = '';
  ui.openId = null;
  ui.draft = {
    isNew: false,
    id: estimate.id,
    number: estimate.number || '',
    clientId: estimate.clientId || '',
    projectId: estimate.projectId || '',
    issueDate: estimate.issueDate || todayISO(),
    expiryDate: estimate.expiryDate || '',
    currency: currencyOf(estimate),
    taxBp: Number(estimate.taxBp) || 0,
    status: estimate.status || 'draft',
    invoiceId: estimate.invoiceId || null,
    issuerId: estimate.issuerId || getBusiness().id,
    notes: estimate.notes || '',
    rev: estimate.rev,
    createdAt: estimate.createdAt,
    lines: totalsFor(estimate).lines.map((line, index) => ({
      id: line.id,
      description: line.description || '',
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
      taxJurisdiction: line.taxJurisdiction || '',
      position: index,
      isNew: false,
      rev: line.rev,
      createdAt: line.createdAt,
    })),
    removedLineIds: [],
  };
  ctx.refresh();
}

function editor(ctx) {
  return documentEditor(ctx, {
    ui,
    draft: ui.draft,
    documentName: 'estimate',
    partyLabel: 'Contact',
    partyOptions: customerOptions(ui.draft.clientId).map((contact) => ({ value: contact.id, label: contact.name })),
    statusOptions: [
      { value: 'draft', label: 'Draft' },
      { value: 'sent', label: 'Sent' },
      { value: 'accepted', label: 'Accepted' },
      { value: 'declined', label: 'Declined' },
      { value: 'void', label: 'Void' },
    ],
    secondDate: { key: 'expiryDate', label: 'Valid until' },
    taxableLines: true,
    taxableFlags: false,
    saveLabel: ui.draft.isNew ? 'Create estimate' : 'Save estimate',
    onSave: () => save(ctx),
  });
}

async function save(ctx) {
  const draft = ui.draft;
  if (!draft.number.trim()) {
    ui.error = 'Give the estimate a number.';
    ctx.refresh();
    return;
  }
  if (!draft.clientId) {
    ui.error = 'Pick a contact for this estimate.';
    ctx.refresh();
    return;
  }
  if (!draft.lines.some((line) => line.description.trim())) {
    ui.error = 'Add at least one line with a description.';
    ctx.refresh();
    return;
  }

  const now = new Date().toISOString();
  const entries = [
    {
      entity: 'estimate',
      type: draft.isNew ? 'create' : 'update',
      row: {
        // Keep fields the editor does not show, so an edit cannot drop one.
        ...(state.byId(state.data.estimates, draft.id) || {}),
        id: draft.id,
        number: draft.number.trim(),
        clientId: draft.clientId,
        projectId: draft.projectId || null,
        issueDate: draft.issueDate,
        expiryDate: draft.expiryDate || null,
        currency: draft.currency || 'USD',
        taxBp: draft.taxBp,
        status: draft.status,
        invoiceId: draft.invoiceId || null,
        issuerId: draft.issuerId || null,
        notes: draft.notes,
        rev: draft.rev ?? 0,
        createdAt: draft.createdAt ?? now,
      },
    },
  ];

  for (const [index, line] of draft.lines.entries()) {
    if (!line.description.trim()) continue;
    entries.push({
      entity: 'estimateLine',
      type: line.isNew ? 'create' : 'update',
      row: {
        ...(state.byId(state.data.estimateLines, line.id) || {}),
        id: line.id,
        estimateId: draft.id,
        description: line.description.trim(),
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
        taxJurisdiction: line.taxJurisdiction || '',
        position: index,
        rev: line.rev ?? 0,
        createdAt: line.createdAt ?? now,
      },
    });
  }

  // The quote and its lines are written together.
  await state.commitMany(entries);

  for (const id of draft.removedLineIds) {
    const row = state.data.estimateLines.find((line) => line.id === id);
    if (row) await state.discard('estimateLine', row);
  }

  ui.openId = draft.id;
  ui.draft = null;
  ui.error = '';
  ui.message = '';
  scheduleSync();
  ctx.refresh();
}

/* -------------------------------------------------------------- detail */

function detail(ctx, estimate) {
  const totals = totalsFor(estimate);
  const view = model.estimateState(estimate, totals);
  const currency = currencyOf(estimate);
  const contact = state.byId(state.data.clients, estimate.clientId);
  const project = state.byId(state.data.projects, estimate.projectId);
  const invoice = state.byId(state.data.invoices, estimate.invoiceId);

  const sheet = documentSheet({
    title: 'Estimate',
    totalLabel: 'Estimate total',
    number: estimate.number,
    dateLines: [
      dateLine('Issued', estimate.issueDate),
      estimate.expiryDate ? dateLine('Valid until', estimate.expiryDate) : { label: 'No expiry date', value: '' },
    ],
    partyLabel: 'Prepared for',
    party: {
      name: contact?.name || 'Contact',
      accountNumber: contact?.accountNumber,
      address: contact?.address,
      email: contact?.email,
      phone: contact?.phone,
    },
    meta: [
      { label: 'Project', value: project?.name || '—' },
      { label: 'Status', value: view.label },
      ...(invoice ? [{ label: 'Invoice', value: invoice.number }] : []),
    ],
    totals,
    taxBp: Number(estimate.taxBp) || 0,
    taxLabel: totals.lines.some((line) => line.taxBp !== null && line.taxBp !== undefined)
      ? 'Tax (line rates)'
      : '',
    currency,
    notes: estimate.notes,
    issuerId: estimate.issuerId,
  });

  const actions = el(
    'div',
    { class: 'row-actions no-print' },
    button('Back', () => {
      ui.openId = null;
      ui.message = '';
      ctx.refresh();
    }, 'ghost'),
    button('Edit', () => editDraft(ctx, estimate)),
    button('Print / PDF', () => printSheet(), 'primary'),
    estimate.status === 'draft' ? button('Mark sent', () => setStatus(ctx, estimate, 'sent')) : null,
    ['draft', 'sent'].includes(estimate.status)
      ? button('Accept', () => setStatus(ctx, estimate, 'accepted'))
      : null,
    ['draft', 'sent', 'accepted'].includes(estimate.status) && !estimate.invoiceId
      ? button('Convert to invoice', () => convert(ctx, estimate), 'primary')
      : null,
    estimate.status !== 'void' ? button('Void', () => setStatus(ctx, estimate, 'void'), 'ghost') : null,
    button('Delete', () => remove(ctx, estimate), 'danger'),
  );

  return el(
    'div',
    { class: 'view' },
    pageHead(
      `Estimate ${estimate.number}`,
      chip(view.label, view.tone),
      invoice ? button(`Open ${invoice.number}`, () => ctx.navigate('invoices')) : null,
    ),
    ui.message ? banner(ui.message, 'info') : null,
    sheet,
    el('div', { class: 'card no-print' }, actions),
  );
}

async function setStatus(ctx, estimate, status) {
  await state.commit('estimate', { ...estimate, status }, 'update');
  scheduleSync();
  ctx.refresh();
}

/**
 * Copy the quote into a draft invoice. The estimate keeps its own record and
 * points at the invoice, so converting twice is impossible.
 */
async function convert(ctx, estimate) {
  // Two fast clicks used to create two invoices with the same number, because
  // the guard read the snapshot taken before the first commit resolved.
  if (ui.converting) return;
  const live = state.byId(state.data.estimates, estimate.id) || estimate;
  if (live.invoiceId) {
    ui.message = 'That estimate already has an invoice.';
    ctx.refresh();
    return;
  }
  if (!confirm(`Turn ${estimate.number} into a draft invoice?`)) return;

  ui.converting = true;
  try {
    const totals = totalsFor(live);
    const today = todayISO();
    const now = new Date().toISOString();
    const invoiceId = uid();
    const number = state.nextInvoiceNumber();

    await state.commit(
      'invoice',
      {
        id: invoiceId,
        number,
        clientId: live.clientId,
        projectId: live.projectId || null,
        issueDate: today,
        dueDate: addDays(today, 30),
        currency: currencyOf(live),
        taxBp: Number(live.taxBp) || 0,
        status: 'draft',
        issuerId: live.issuerId || null,
        notes: live.notes || '',
        rev: 0,
        createdAt: now,
      },
      'create',
    );

    for (const [index, line] of totals.lines.entries()) {
      await state.commit(
        'invoiceLine',
        {
          id: uid(),
          invoiceId,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
          taxJurisdiction: line.taxJurisdiction || '',
          position: index,
          rev: 0,
          createdAt: now,
        },
        'create',
      );
    }

    await state.commit('estimate', { ...live, status: 'converted', invoiceId }, 'update');

    ui.message = `Draft invoice ${number} created from ${live.number}. Review it on the Invoices page.`;
    scheduleSync();
  } finally {
    ui.converting = false;
  }
  ctx.refresh();
}

async function remove(ctx, estimate) {
  if (!confirm(`Delete estimate ${estimate.number}? Its lines go too.`)) return;
  for (const line of state.data.estimateLines.filter((row) => row.estimateId === estimate.id)) {
    await state.discard('estimateLine', line);
  }
  await state.discard('estimate', estimate);
  ui.openId = null;
  ui.message = '';
  scheduleSync();
  ctx.refresh();
}

function printSheet() {
  document.body.dataset.print = 'estimate';
  const cleanup = () => {
    delete document.body.dataset.print;
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1000);
}

/* ------------------------------------------------------------- ribbon */

function applyRouteParams(ctx) {
  const query = String(location.hash.split('?')[1] || '');
  if (!query || query === ui.routeQuery) return;
  ui.routeQuery = query;
  if (new URLSearchParams(query).get('new') === '1') newDraft(ctx);
}

export function commands(ctx) {
  return [
    {
      label: 'Estimate',
      items: [
        { label: 'New estimate', run: () => newDraft(ctx) },
        { label: 'New invoice', run: () => ctx.navigate('invoices?new=1') },
      ],
    },
    {
      label: 'Records',
      items: [
        { label: 'Invoices', run: () => ctx.navigate('invoices') },
        { label: 'Contacts & projects', run: () => ctx.navigate('business') },
      ],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

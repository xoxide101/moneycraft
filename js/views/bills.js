import {
  currencyProblem,
  dateProblem,
  el,
  fmtDate,
  fmtMoney,
  fmtQty,
  lineTaxProblem,
  parseMoney,
  parseQty,
  taxBpProblem,
  todayISO,
  uid,
} from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import { getBusiness } from '../config.js';
import { banner, button, card, chip, emptyMessage, field, input, pageHead, select, table } from '../ui.js';
import {
  documentEditor,
  dateLine,
  documentSheet,
  mergeSplitControl,
  registerPreview,
} from '../documents.js';
import { BILL_STATUS_OPTIONS, PO_STATUS, PO_STATUS_OPTIONS } from '../codes.js';
import {
  billPaymentEntries,
  paymentSplit,
  paymentTransactionIds,
} from '../payments.js';
import * as reconcile from '../reconcile.js';
import { historyLink } from '../audit.js';
import { sortRows, sortSelect } from '../sort.js';
import * as purchases from '../purchases.js';
import * as purchasing from '../purchasing.js';
import { assertBillMath } from '../validate.js';
import { attachmentCard } from '../attachments.js';

const ui = {
  draft: null,
  openId: null,
  paying: false,
  returning: false,
  poDraft: null,
  receiving: null,
  applyOpen: false,
  applyBillId: '',
  applyAmount: 0,
  sort: 'dateDesc',
  error: '',
  message: '',
  mergePaymentId: null,
  mergeCategoryId: '',
  saving: false,
  routeQuery: '',
};

function currencyOf(bill) {
  return bill?.currency || state.data.accounts[0]?.currency || 'USD';
}

/** Bills come from vendors; a *both* contact can bill you too. */
function vendorOptions(currentId = '') {
  const vendors = state.data.clients.filter(
    (contact) => contact.kind === 'vendor' || contact.kind === 'both' || contact.id === currentId,
  );
  return vendors.length ? vendors : state.data.clients;
}

export function render(root, ctx) {
  if (!state.data.clients.length) {
    root.append(
      pageHead('Bills'),
      card(
        'Bills need a vendor first',
        banner('Add the supplier you owe, then come back and enter the bill.', 'info'),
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
    const bill = state.byId(state.data.bills, ui.openId);
    if (bill) {
      root.append(detail(ctx, bill));
      return;
    }
    ui.openId = null;
  }

  root.append(listView(ctx));
}

/* --------------------------------------------------------------- list */

function listView(ctx) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  const rows = sortRows(
    state.data.bills
      .map((bill) => ({
        bill,
        totals: model.billTotals(bill, state.data.billLines, state.data.billPayments),
      }))
      .map((row) => ({ ...row, view: model.billState(row.bill, row.totals) })),
    ui.sort,
    ui.sort === 'dateDesc' ? 'desc' : 'asc',
    {
      dateDesc: (row) => row.bill.issueDate,
      vendor: (row) => state.contactName(row.bill.clientId) || '',
      number: (row) => row.bill.number || '',
      amount: (row) => row.totals.total,
    },
  );

  const openRows = rows.filter((row) => ['open', 'overdue', 'partial'].includes(row.view.key));
  const openValue = openRows.reduce((total, row) => total + Math.max(row.totals.due, 0), 0);
  const overdue = rows.filter((row) => row.view.key === 'overdue');
  const overdueValue = overdue.reduce((total, row) => total + row.totals.total, 0);
  const paid = rows
    .filter((row) => row.view.key === 'paid')
    .reduce((total, row) => total + row.totals.total, 0);

  return el(
    'div',
    { class: 'view' },
    pageHead('Bills', button('New bill', () => newDraft(ctx), 'primary')),
    el(
      'div',
      { class: 'grid cols-3' },
      stat('Open', fmtMoney(openValue, currency), `${openRows.length} unpaid bills`),
      stat('Overdue', fmtMoney(overdueValue, currency), `${overdue.length} past the due date`, overdue.length ? 'danger' : ''),
      stat('Paid', fmtMoney(paid, currency), 'settled bills', 'ok'),
    ),
    card(
      'All bills',
      el(
        'div',
        { class: 'toolbar no-print' },
        sortSelect(
          [
            { value: 'dateDesc', label: 'Newest first' },
            { value: 'vendor', label: 'Vendor A–Z' },
            { value: 'number', label: 'Number' },
            { value: 'amount', label: 'Largest total' },
          ],
          ui.sort,
          (value) => {
            ui.sort = value;
            ctx.refresh();
          },
        ),
      ),
      rows.length
        ? table(
            ['Number', 'Vendor', 'Issued', 'Due', 'Total', 'Status'],
            rows.map((row) => [
              el(
                'a',
                {
                  href: '#',
                  onclick: (event) => {
                    event.preventDefault();
                    open(ctx, row.bill.id);
                  },
                },
                row.bill.number || '—',
              ),
              state.contactName(row.bill.clientId) || '—',
              fmtDate(row.bill.issueDate),
              fmtDate(row.bill.dueDate, 'No due date'),
              el('span', { class: 'num' }, fmtMoney(row.totals.total, currencyOf(row.bill))),
              chip(row.view.label, row.view.tone),
            ]),
          )
        : emptyMessage('No bills yet.', 'Enter the first one', () => newDraft(ctx)),
    ),
    supplierCreditCard(ctx),
    poCard(ctx),
  );
}

/* ------------------------------------------------------ supplier credits */

/** Every supplier credit, what it paid and what is left. */
function supplierCreditCard(ctx) {
  const rows = model.supplierCredits(state.data);
  const currency = state.data.accounts[0]?.currency || 'USD';
  const available = rows.reduce((total, row) => total + row.remaining, 0);

  return card(
    'Supplier credits',
    el(
      'p',
      { class: 'muted' },
      'A return kept on account is money the vendor owes you. Apply it to one of their open bills; the credit falls and the bill falls by the same amount.',
    ),
    el(
      'div',
      { class: 'kpi-note' },
      `${rows.length} credits · ${fmtMoney(available, currency)} available to apply`,
    ),
    rows.length
      ? table(
          ['Date', 'Credit', 'Vendor', 'Original bill', 'Credit', 'Applied', 'Available', 'Status'],
          rows.map((row) => [
            fmtDate(row.credit.issueDate),
            el(
              'a',
              {
                href: '#',
                onclick: (event) => {
                  event.preventDefault();
                  open(ctx, row.credit.id);
                },
              },
              row.credit.number || '—',
            ),
            state.contactName(row.credit.clientId) || '—',
            row.original?.number || '—',
            el('span', { class: 'num' }, fmtMoney(row.total, row.credit.currency || currency)),
            el('span', { class: 'num' }, fmtMoney(row.applied, row.credit.currency || currency)),
            el('span', { class: 'num' }, fmtMoney(row.remaining, row.credit.currency || currency)),
            chip(row.view.label, row.view.tone),
          ]),
        )
      : el('p', { class: 'muted' }, 'No supplier credits yet. Record a return on a paid bill and keep it on account.'),
  );
}

/* ------------------------------------------------------- purchase orders */

function newPoLine(position) {
  return {
    id: uid(),
    description: '',
    productId: '',
    quantity: 100,
    quantityReceived: 0,
    unitCost: 0,
    taxBp: null,
    position,
    isNew: true,
  };
}

function poProductOptions(currentId = '') {
  return [
    { value: '', label: 'No stock item' },
    ...state.data.products
      .filter((product) => !product.deleted && (product.active !== false || product.id === currentId))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map((product) => ({
        value: product.id,
        label: `${product.sku || '—'} · ${product.name}`,
      })),
  ];
}

function newPoDraft(ctx) {
  const today = todayISO();
  ui.error = '';
  ui.receiving = null;
  ui.poDraft = {
    isNew: true,
    id: uid(),
    number: state.nextPurchaseOrderNumber(),
    clientId: vendorOptions()[0]?.id || '',
    projectId: '',
    issueDate: today,
    expectedDate: addDays(today, 14),
    currency: state.data.accounts[0]?.currency || 'USD',
    taxBp: 0,
    amount: 0,
    description: '',
    status: PO_STATUS.OPEN,
    billId: null,
    notes: '',
    rev: 0,
    createdAt: new Date().toISOString(),
    lines: [newPoLine(0)],
    removedLineIds: [],
  };
  ctx.refresh();
}

function editPoDraft(ctx, po) {
  ui.error = '';
  ui.receiving = null;
  const lines = purchasing.poLines(po.id, state.data.purchaseOrderLines);
  ui.poDraft = {
    ...po,
    isNew: false,
    lines: (lines.length ? lines : [newPoLine(0)]).map((line, index) => ({
      id: line.id || uid(),
      description: line.description || '',
      productId: line.productId || '',
      quantity: Number(line.quantity) || 0,
      quantityReceived: Number(line.quantityReceived) || 0,
      unitCost: Number(line.unitCost) || 0,
      taxBp: line.taxBp ?? null,
      position: index,
      isNew: !line.id,
      rev: line.rev ?? 0,
      createdAt: line.createdAt || null,
    })),
    removedLineIds: [],
  };
  ctx.refresh();
}

function poDraftTotal(draft) {
  return purchasing.poTotals(draft, draft.lines.map((line) => ({ ...line, poId: draft.id })));
}

async function savePo(ctx) {
  const draft = ui.poDraft;
  if (!draft.number.trim()) {
    ui.error = 'Give the purchase order a number.';
    ctx.refresh();
    return;
  }
  if (!draft.clientId) {
    ui.error = 'Pick the vendor this order is for.';
    ctx.refresh();
    return;
  }
  const dateIssue =
    dateProblem(draft.issueDate, { field: 'Ordered date' }) ||
    dateProblem(draft.expectedDate, { field: 'Expected date', required: false }) ||
    taxBpProblem(draft.taxBp) ||
    lineTaxProblem(draft.lines);
  if (dateIssue) {
    ui.error = dateIssue;
    ctx.refresh();
    return;
  }

  const lines = draft.lines.filter((line) => line.description.trim());
  const overReceived = lines.find(
    (line) => (Number(line.quantityReceived) || 0) > (Number(line.quantity) || 0),
  );
  if (overReceived) {
    ui.error = `${overReceived.description || 'A line'} has more received than ordered. Receive the difference by raising the ordered quantity.`;
    ctx.refresh();
    return;
  }
  const tempLines = lines.map((line, index) => ({
    ...line,
    poId: draft.id,
    position: index,
    deleted: false,
  }));
  const totals = purchasing.poTotals(
    { ...draft, amount: draft.amount, status: draft.status },
    tempLines,
  );
  if (!lines.length && !(Number(draft.amount) > 0)) {
    ui.error = 'Add at least one line, or enter a legacy approved amount.';
    ctx.refresh();
    return;
  }

  const now = new Date().toISOString();
  const header = {
    id: draft.id,
    number: draft.number.trim(),
    clientId: draft.clientId,
    projectId: draft.projectId || null,
    issueDate: draft.issueDate,
    expectedDate: draft.expectedDate || null,
    currency: draft.currency || 'USD',
    taxBp: Math.max(0, Math.round(Number(draft.taxBp) || 0)),
    amount: totals.total,
    description: draft.description || lines[0]?.description || '',
    status: draft.status || PO_STATUS.OPEN,
    billId: draft.billId || null,
    receivedDate: draft.receivedDate || null,
    notes: draft.notes || '',
    rev: draft.rev ?? 0,
    createdAt: draft.createdAt ?? now,
  };

  // Header and lines go in together, so a failure cannot leave a PO without
  // its lines.
  const entries = [
    { entity: 'purchaseOrder', row: header, type: draft.isNew ? 'create' : 'update' },
  ];
  for (const [index, line] of lines.entries()) {
    entries.push({
      entity: 'purchaseOrderLine',
      type: line.isNew ? 'create' : 'update',
      row: {
        id: line.id,
        poId: draft.id,
        productId: line.productId || null,
        description: line.description.trim(),
        quantity: Math.max(0, Math.round(Number(line.quantity) || 0)),
        quantityReceived: Math.max(0, Math.round(Number(line.quantityReceived) || 0)),
        unitCost: Math.max(0, Math.round(Number(line.unitCost) || 0)),
        taxBp: line.taxBp === null || line.taxBp === '' ? null : Math.round(Number(line.taxBp) || 0),
        position: index,
        rev: line.rev ?? 0,
        createdAt: line.createdAt ?? now,
      },
    });
  }
  await state.commitMany(entries);

  for (const id of draft.removedLineIds) {
    const row = state.data.purchaseOrderLines.find((line) => line.id === id);
    if (row) await state.discard('purchaseOrderLine', row);
  }

  ui.poDraft = null;
  ui.error = '';
  ui.message = `${header.number} saved.`;
  scheduleSync();
  ctx.refresh();
}

async function removePo(ctx, po) {
  if (!confirm(`Delete purchase order ${po.number}? Bills already raised against it keep their link.`)) {
    return;
  }
  for (const line of purchasing.poLines(po.id, state.data.purchaseOrderLines)) {
    await state.discard('purchaseOrderLine', line);
  }
  await state.discard('purchaseOrder', po);
  scheduleSync();
  ctx.refresh();
}

function billFromPo(ctx, po) {
  const today = todayISO();
  ui.error = '';
  ui.message = '';
  ui.openId = null;
  ui.poDraft = null;
  ui.receiving = null;
  ui.draft = purchasing.billDraftFromPo(po, state.data.purchaseOrderLines, {
    number: state.nextBillNumber(),
    issueDate: today,
    dueDate: addDays(today, 30),
    issuerId: getBusiness().id,
    products: state.data.products,
  });
  ctx.refresh();
}

function poStatusChip(po) {
  const view = purchasing.poState(po, state.data.purchaseOrderLines);
  return chip(view.label, view.tone);
}

function poLineRow(ctx, draft, line, index, onChange = () => {}) {
  const total = el('span', { class: 'num' }, '');
  const sync = () => {
    total.textContent = fmtMoney(
      Math.round(((Number(line.quantity) || 0) * (Number(line.unitCost) || 0)) / 100),
      draft.currency || 'USD',
    );
    onChange();
  };
  sync();

  return el(
    'tr',
    {},
    el('td', {}, input({
      value: line.description,
      placeholder: `Line ${index + 1}`,
      oninput: (event) => (line.description = event.target.value),
    })),
    el('td', {}, select(
      poProductOptions(line.productId),
      line.productId || '',
      (value) => {
        line.productId = value;
        const product = state.byId(state.data.products, value);
        if (product) {
          if (!line.description) line.description = product.name;
          if (!line.unitCost) line.unitCost = Number(product.cost) || 0;
        }
        ctx.refresh();
      },
    )),
    el('td', { class: 'num' }, input({
      value: fmtQty(line.quantity),
      inputmode: 'decimal',
      oninput: (event) => {
        line.quantity = parseQty(event.target.value) ?? 0;
        sync();
      },
    })),
    el('td', { class: 'num' }, input({
      value: (Number(line.unitCost) / 100).toFixed(2),
      inputmode: 'decimal',
      oninput: (event) => {
        line.unitCost = parseMoney(event.target.value) ?? 0;
        sync();
      },
    })),
    el('td', { class: 'num' }, input({
      value: line.taxBp === null || line.taxBp === undefined ? '' : (Number(line.taxBp) / 100).toFixed(2),
      placeholder: 'header',
      inputmode: 'decimal',
      oninput: (event) => {
        const typed = String(event.target.value).trim();
        line.taxBp = typed ? Math.round((Number(typed.replace(',', '.')) || 0) * 100) : null;
      },
    })),
    el('td', { class: 'num' }, total),
    el('td', { class: 'row-actions' }, el('button', {
      class: 'icon-btn',
      title: 'Remove line',
      onclick: () => {
        draft.lines = draft.lines.filter((row) => row.id !== line.id);
        if (!line.isNew) draft.removedLineIds.push(line.id);
        ctx.refresh();
      },
    }, '✕')),
  );
}

function poEditor(ctx, draft) {
  const subtotalEl = el('span', {}, '');
  const taxEl = el('span', {}, '');
  const totalEl = el('span', {}, '');
  const recalc = () => {
    const totals = poDraftTotal(draft);
    subtotalEl.textContent = fmtMoney(totals.subtotal, draft.currency || 'USD');
    taxEl.textContent = fmtMoney(totals.tax, draft.currency || 'USD');
    totalEl.textContent = fmtMoney(totals.total, draft.currency || 'USD');
  };
  recalc();
  return el(
    'div',
    {},
    el(
      'div',
      { class: 'form-grid' },
      field('Number', input({ value: draft.number, oninput: (e) => (draft.number = e.target.value) })),
      field('Vendor', select(
        vendorOptions(draft.clientId).map((vendor) => ({ value: vendor.id, label: vendor.name })),
        draft.clientId,
        (value) => (draft.clientId = value),
      )),
      field('Ordered', el('input', { type: 'date', value: draft.issueDate, onchange: (e) => (draft.issueDate = e.target.value) })),
      field('Expected', el('input', { type: 'date', value: draft.expectedDate || '', onchange: (e) => (draft.expectedDate = e.target.value) })),
      field('Tax %', input({
        value: (Number(draft.taxBp) / 100).toFixed(2),
        inputmode: 'decimal',
        oninput: (e) => {
          draft.taxBp = Math.round((Number(String(e.target.value).replace(',', '.')) || 0) * 100);
          recalc();
        },
      }), 'Used when a line has no rate of its own'),
      field('Status', select(
        [...PO_STATUS_OPTIONS, { value: 'partial', label: 'Part received' }],
        draft.status,
        (value) => (draft.status = value),
      )),
      field('Description', input({ value: draft.description, placeholder: 'Header note for older POs', oninput: (e) => (draft.description = e.target.value) })),
      field('Legacy approved amount', input({
        value: draft.amount ? (draft.amount / 100).toFixed(2) : '',
        inputmode: 'decimal',
        oninput: (e) => (draft.amount = parseMoney(e.target.value) || 0),
      }), 'Only used when the PO has no lines'),
    ),
    el(
      'div',
      { class: 'table-wrap' },
      el(
        'table',
        { class: 'table' },
        el('thead', {}, el('tr', {},
          el('th', {}, 'Description'),
          el('th', {}, 'Stock item'),
          el('th', { class: 'num' }, 'Qty'),
          el('th', { class: 'num' }, 'Unit cost'),
          el('th', { class: 'num' }, 'Tax %'),
          el('th', { class: 'num' }, 'Line total'),
          el('th', {}, ''),
        )),
        el('tbody', {}, ...draft.lines.map((line, index) => poLineRow(ctx, draft, line, index, recalc))),
      ),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Add line', () => {
        draft.lines.push(newPoLine(draft.lines.length));
        ctx.refresh();
      }, 'ghost'),
    ),
    el(
      'div',
      { class: 'invoice-totals' },
      el('div', {}, el('span', { class: 'muted' }, 'Subtotal'), subtotalEl),
      el('div', {}, el('span', { class: 'muted' }, 'Tax'), taxEl),
      el('div', { class: 'grand' }, el('span', {}, 'Total'), totalEl),
    ),
  );
}

function startReceiving(ctx, po) {
  const lines = purchasing.poLines(po.id, state.data.purchaseOrderLines).filter(
    (line) => purchasing.remainingQuantity(line) > 0,
  );
  if (!lines.length) {
    ui.error = 'This PO has no lines or everything has already been received. Edit it to add lines.';
    ctx.refresh();
    return;
  }
  ui.error = '';
  ui.message = '';
  ui.poDraft = null;
  ui.receiving = {
    poId: po.id,
    date: todayISO(),
    location: state.data.products.find((p) => p.id === lines[0].productId)?.location || 'Main',
    quantities: Object.fromEntries(lines.map((line) => [line.id, 0])),
  };
  ctx.refresh();
}

function receiveForm(ctx, po) {
  const draft = ui.receiving;
  const lines = purchasing.poLines(po.id, state.data.purchaseOrderLines);
  const active = lines.filter((line) => purchasing.remainingQuantity(line) > 0);

  const save = async () => {
    const posting = active
      .map((line) => ({
        line,
        quantity: Math.max(0, Math.round(Number(draft.quantities[line.id]) || 0)),
      }))
      .filter((row) => row.quantity > 0);
    if (!posting.length) {
      ui.error = 'Enter at least one quantity being received.';
      ctx.refresh();
      return;
    }
    const dateIssue = dateProblem(draft.date, { field: 'Received on' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    if (!String(draft.location).trim()) {
      ui.error = 'Name the location the goods went to.';
      ctx.refresh();
      return;
    }
    try {
      // Stock, line counters, item costs and the PO status land together, in
      // the same service the scan inbox uses.
      const plan = purchasing.receiveEntries(po, lines, posting, {
        date: draft.date,
        location: draft.location,
        products: state.data.products,
      });
      await state.commitMany(plan.entries);
      ui.receiving = null;
      ui.error = '';
      ui.message = plan.skippedStock?.length
        ? `${po.number} received${plan.remaining ? ' in part' : ''}. No stock was added for ${plan.skippedStock
            .map((row) => row.description)
            .join(', ')}: the inventory item is deleted or missing.`
        : `${po.number} received${plan.remaining ? ' in part' : ''}. Stock and item costs updated.`;
      scheduleSync();
      ctx.refresh();
    } catch (err) {
      ui.error = `Receiving failed: ${err.message}`;
      ctx.refresh();
    }
  };

  return card(
    `Receive goods · ${po.number}`,
    el(
      'p',
      { class: 'muted' },
      'Quantities are added to stock and to each line. A tracked item updates its unit cost to the latest receipt cost; a partly received PO stays open for the rest.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field('Received on', el('input', {
        type: 'date',
        value: draft.date,
        onchange: (event) => (draft.date = event.target.value),
      })),
      field('Location', input({
        value: draft.location,
        placeholder: 'Main',
        oninput: (event) => (draft.location = event.target.value),
      }), 'Stock movements and on-hand counts use this location'),
    ),
    table(
      ['Line', 'Ordered', 'Received', 'Remaining', 'Unit cost', 'Receive now'],
      active.map((line) => [
        line.description || '—',
        el('span', { class: 'num' }, fmtQty(line.quantity)),
        el('span', { class: 'num' }, fmtQty(line.quantityReceived)),
        el('span', { class: 'num' }, fmtQty(purchasing.remainingQuantity(line))),
        el('span', { class: 'num' }, fmtMoney(line.unitCost, po.currency || 'USD')),
        input({
          value: draft.quantities[line.id] ? fmtQty(draft.quantities[line.id]) : '',
          placeholder: '0',
          inputmode: 'decimal',
          oninput: (event) => {
            draft.quantities[line.id] = Math.min(
              purchasing.remainingQuantity(line),
              Math.max(0, parseQty(event.target.value) || 0),
            );
          },
        }),
      ]),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Receive all remaining', () => {
        for (const line of active) draft.quantities[line.id] = purchasing.remainingQuantity(line);
        ctx.refresh();
      }, 'ghost'),
      button('Cancel', () => {
        ui.receiving = null;
        ui.error = '';
        ctx.refresh();
      }, 'ghost'),
      button('Post receipt', save, 'primary'),
    ),
  );
}

function poCard(ctx) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  const draft = ui.poDraft;
  const receiving = ui.receiving
    ? state.byId(state.data.purchaseOrders, ui.receiving.poId)
    : null;
  const rows = state.data.purchaseOrders
    .filter((po) => !po.deleted)
    .slice()
    .sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)));

  return card(
    'Purchase orders',
    el(
      'p',
      { class: 'muted' },
      'An approved order to a vendor. Add lines for what is coming, receive it in one or more deliveries, and create the bill when it arrives. Header-only orders from older versions still work.',
    ),
    receiving ? receiveForm(ctx, receiving) : null,
    draft
      ? poEditor(ctx, draft)
      : null,
    el(
      'div',
      { class: 'row-actions' },
      draft
        ? [
            button('Cancel', () => { ui.poDraft = null; ui.error = ''; ctx.refresh(); }, 'ghost'),
            button(draft.isNew ? 'Create PO' : 'Save PO', () => void savePo(ctx), 'primary'),
          ]
        : button('New purchase order', () => newPoDraft(ctx), 'ghost'),
    ),
    rows.length
      ? table(
          ['Number', 'Vendor', 'Ordered', 'Expected', 'Total', 'Received', 'Status', 'Bill', ''],
          rows.map((po) => {
            const totals = purchasing.poTotals(po, state.data.purchaseOrderLines);
            const view = purchasing.poState(po, state.data.purchaseOrderLines);
            const received = totals.lines.reduce(
              (total, line) => total + (Number(line.quantityReceived) || 0),
              0,
            );
            const ordered = totals.lines.reduce(
              (total, line) => total + (Number(line.quantity) || 0),
              0,
            );
            return [
              po.number || '—',
              state.contactName(po.clientId) || '—',
              fmtDate(po.issueDate),
              fmtDate(po.expectedDate, '—'),
              el('span', { class: 'num' }, fmtMoney(totals.total, po.currency || currency)),
              totals.lines.length
                ? el('span', { class: 'num' }, `${fmtQty(received)} / ${fmtQty(ordered)}`)
                : po.status === 'received' ? 'All' : '—',
              poStatusChip(po),
              po.billId
                ? el('a', {
                    href: '#',
                    onclick: (event) => {
                      event.preventDefault();
                      open(ctx, po.billId);
                    },
                  }, state.byId(state.data.bills, po.billId)?.number || 'Bill')
                : '—',
              el(
                'div',
                { class: 'row-actions' },
                view.key !== 'cancelled' &&
                totals.lines.some((line) => purchasing.remainingQuantity(line) > 0)
                  ? button('Receive', () => startReceiving(ctx, po), 'ghost')
                  : null,
                po.billId ? null : button('Add bill', () => billFromPo(ctx, po), 'ghost'),
                view.key !== 'cancelled'
                  ? button(
                      'Scan',
                      () =>
                        ctx.navigate(
                          `scan?po=${po.id}&mode=${
                            totals.lines.some((line) => purchasing.remainingQuantity(line) > 0)
                              ? 'delivery'
                              : 'invoice'
                          }`,
                        ),
                      'ghost',
                    )
                  : null,
                button('Edit', () => editPoDraft(ctx, po), 'ghost'),
                el('button', { class: 'icon-btn', title: 'Delete PO', onclick: () => void removePo(ctx, po) }, '✕'),
              ),
            ];
          }),
        )
      : el('p', { class: 'muted' }, 'No purchase orders yet.'),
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
  ui.poDraft = null;
  ui.receiving = null;
  ui.paying = false;
  ui.applyOpen = false;
  ui.applyBillId = '';
  ui.applyAmount = 0;
  ui.message = '';
  ui.error = '';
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
    number: state.nextBillNumber(),
    // Blank on purpose: a line (or the item it came from) carries its own
    // account, and a document account here would override every one of them.
    categoryId: '',
    clientId: vendorOptions()[0]?.id || '',
    projectId: '',
    issueDate: today,
    dueDate: addDays(today, 30),
    currency: state.data.accounts[0]?.currency || 'USD',
    taxBp: 0,
    status: 'draft',
    issuerId: getBusiness().id,
    poId: '',
    notes: '',
    rev: 0,
    createdAt: new Date().toISOString(),
    lines: [newLine(0)],
    removedLineIds: [],
  };
  ctx.refresh();
}

function addDays(iso, days) {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function newLine(position) {
  return {
    id: uid(),
    description: '',
    quantity: 100,
    unitPrice: 0,
    categoryId: '',
    productId: null,
    position,
    isNew: true,
  };
}

function editDraft(ctx, bill) {
  ui.error = '';
  ui.message = '';
  ui.openId = null;
  ui.draft = {
    isNew: false,
    id: bill.id,
    number: bill.number || '',
    categoryId: bill.categoryId || '',
    clientId: bill.clientId || '',
    projectId: bill.projectId || '',
    issueDate: bill.issueDate || todayISO(),
    dueDate: bill.dueDate || '',
    currency: currencyOf(bill),
    taxBp: Number(bill.taxBp) || 0,
    status: bill.status || 'draft',
    issuerId: bill.issuerId || getBusiness().id,
    paidDate: bill.paidDate || null,
    accountId: bill.accountId || null,
    transactionId: bill.transactionId || null,
    poId: bill.poId || '',
    notes: bill.notes || '',
    rev: bill.rev,
    createdAt: bill.createdAt,
    lines: model.billTotals(bill, state.data.billLines).lines.map((line, index) => ({
      id: line.id,
      description: line.description || '',
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      categoryId: line.categoryId || '',
      productId: line.productId || null,
      taxBp: line.taxBp ?? null,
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
  const expenseAccounts = state.data.categories
    .filter((category) => !category.deleted && category.kind === 'expense')
    .sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
    .map((category) => ({
      value: category.id,
      label: category.code ? `${category.code} · ${category.name}` : category.name,
    }));

  return documentEditor(ctx, {
    ui,
    draft: ui.draft,
    documentName: 'bill',
    partyLabel: 'Vendor',
    partyOptions: vendorOptions(ui.draft.clientId).map((contact) => ({ value: contact.id, label: contact.name })),
    statusOptions: BILL_STATUS_OPTIONS,
    secondDate: { key: 'dueDate', label: 'Due date' },
    saveLabel: ui.draft.isNew ? 'Create bill' : 'Save bill',
    taxableLines: true,
    taxableFlags: false,
    mapping: {
      label: 'Expense account',
      key: 'categoryId',
      hint: 'A payment posts here. Leave it blank and each mapped line gets its own register row; with no line accounts, your first expense category is used.',
      options: [{ value: '', label: 'Default expense category' }, ...expenseAccounts],
    },
    lineMapping: {
      label: 'Line account',
      hint: 'Blank posts to the bill account',
      options: expenseAccounts,
    },
    products: state.data.products.filter((product) => !product.deleted),
    productPrice: 'cost',
    productAccount: 'expenseCategoryId',
    productTax: false,
    paymentSplit: { foreignKey: 'billId', kind: 'expense' },
    onSave: () => save(ctx),
  });
}

async function save(ctx) {
  const draft = ui.draft;
  if (!draft.number.trim()) {
    ui.error = 'Give the bill a number.';
    ctx.refresh();
    return;
  }
  if (!draft.clientId) {
    ui.error = 'Pick the vendor this bill is from.';
    ctx.refresh();
    return;
  }
  if (!draft.lines.some((line) => line.description.trim())) {
    ui.error = 'Add at least one line with a description.';
    ctx.refresh();
    return;
  }
  const formatIssue =
    dateProblem(draft.issueDate, { field: 'Issue date' }) ||
    dateProblem(draft.dueDate, { field: 'Due date', required: false }) ||
    taxBpProblem(draft.taxBp) ||
    lineTaxProblem(draft.lines) ||
    currencyProblem(draft.currency, { required: false });
  if (formatIssue) {
    ui.error = formatIssue;
    ctx.refresh();
    return;
  }

  // The totals the editor is about to save are recomputed independently. A
  // disagreement is a bug in one of the two calculations, so refuse the save
  // rather than store a number the rest of the app will contradict.
  const tempLines = draft.lines.map((line, index) => ({
    billId: draft.id,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    position: index,
    deleted: false,
  }));
  const tempBill = { id: draft.id, taxBp: draft.taxBp, status: 'open' };
  try {
    assertBillMath(tempBill, model.billTotals(tempBill, tempLines, []), tempLines);
  } catch (error) {
    ui.error = error.message;
    ctx.refresh();
    return;
  }

  if (draft.status !== 'draft' && draft.clientId) {
    const vendor = state.byId(state.data.clients, draft.clientId);
    if (vendor) {
      const existing = state.byId(state.data.bills, draft.id);
      // A draft bill is not counted against the limit yet, so it has nothing
      // for the new version to replace.
      const counted = Boolean(existing) && !['draft', 'void'].includes(existing.status);
      const oldDue = counted
        ? Math.max(model.billTotals(existing, state.data.billLines, state.data.billPayments).due, 0)
        : 0;
      const newDue = Math.max(
        model.billTotals(tempBill, tempLines, state.data.billPayments).due,
        0,
      );
      const limit = model.creditCheck(vendor, state.data, { total: newDue, replaces: oldDue });
      if (!limit.fits) {
        ui.error = `Account paused: ${vendor.name} would go over the approved credit limit of ${fmtMoney(
          limit.limit,
          draft.currency || 'USD',
        )}.`;
        ctx.refresh();
        return;
      }
    }
  }

  const now = new Date().toISOString();
  const entries = [
    {
      entity: 'bill',
      type: draft.isNew ? 'create' : 'update',
      row: {
        // Keep the fields the editor does not show; a status change made
        // elsewhere must survive saving the bill.
        ...(state.byId(state.data.bills, draft.id) || {}),
        id: draft.id,
        number: draft.number.trim(),
        categoryId: draft.categoryId || null,
        clientId: draft.clientId,
        projectId: draft.projectId || null,
        issueDate: draft.issueDate,
        dueDate: draft.dueDate || null,
        currency: draft.currency || 'USD',
        taxBp: draft.taxBp,
        status: draft.status,
        issuerId: draft.issuerId || null,
        paidDate: draft.paidDate || null,
        accountId: draft.accountId || null,
        transactionId: draft.transactionId || null,
        poId: draft.poId || null,
        notes: draft.notes,
        rev: draft.rev ?? 0,
        createdAt: draft.createdAt ?? now,
      },
    },
  ];

  for (const [index, line] of draft.lines.entries()) {
    if (!line.description.trim()) continue;
    entries.push({
      entity: 'billLine',
      type: line.isNew ? 'create' : 'update',
      row: {
        ...(state.byId(state.data.billLines, line.id) || {}),
        id: line.id,
        billId: draft.id,
        description: line.description.trim(),
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        categoryId: line.categoryId || null,
        productId: line.productId || null,
        taxBp: line.taxBp === null || line.taxBp === undefined || line.taxBp === ''
          ? null
          : Math.round(Number(line.taxBp) || 0),
        taxJurisdiction: line.taxJurisdiction || '',
        position: index,
        rev: line.rev ?? 0,
        createdAt: line.createdAt ?? now,
      },
    });
  }

  // The bill and every line are written in one transaction.
  await state.commitMany(entries);

  for (const id of draft.removedLineIds) {
    const row = state.data.billLines.find((line) => line.id === id);
    if (row) await state.discard('billLine', row);
  }

  if (draft.poId) {
    const po = state.byId(state.data.purchaseOrders, draft.poId);
    if (po) {
      const lines = purchasing.poLines(po.id, state.data.purchaseOrderLines);
      const remaining = lines.reduce(
        (total, line) => total + purchasing.remainingQuantity(line),
        0,
      );
      await state.commit(
        'purchaseOrder',
        {
          ...po,
          billId: draft.id,
          status:
            po.status === 'cancelled'
              ? po.status
              : !lines.length || remaining === 0
                ? 'received'
                : 'partial',
        },
        'update',
      );
    }
  }

  ui.openId = draft.id;
  ui.draft = null;
  ui.error = '';
  ui.message = '';
  scheduleSync();
  ctx.refresh();
}

/* -------------------------------------------------------------- detail */

function detail(ctx, bill) {
  const totals = model.billTotals(bill, state.data.billLines, state.data.billPayments);
  const view = model.billState(bill, totals);
  const currency = currencyOf(bill);
  const contact = state.byId(state.data.clients, bill.clientId);
  const project = state.byId(state.data.projects, bill.projectId);
  const po = bill.poId ? state.byId(state.data.purchaseOrders, bill.poId) : null;
  const isCredit = Boolean(bill.creditOf);
  const applications = isCredit
    ? model.supplierCreditApplications(bill.id, state.data.billPayments)
    : [];
  const supplierCredits = state.data.bills.filter(
    (row) => row.creditOf === bill.id && !row.deleted && row.status !== 'void',
  );
  const returned = supplierCredits.reduce(
    (total, row) => total + (Number(row.creditTotal) || 0),
    0,
  );

  const sheet = documentSheet({
    title: isCredit ? 'Supplier credit' : 'Vendor bill',
    totalLabel: isCredit ? 'Credit amount' : 'Bill total',
    number: bill.number,
    dateLines: [
      dateLine('Issued', bill.issueDate),
      bill.dueDate ? dateLine('Due', bill.dueDate) : { label: 'No due date', value: '' },
    ],
    partyLabel: 'Bill from',
    party: {
      name: contact?.name || 'Vendor',
      accountNumber: contact?.accountNumber,
      address: contact?.address,
      email: contact?.email,
      phone: contact?.phone,
    },
    meta: [
      { label: 'Project', value: project?.name || '—' },
      ...(po ? [{ label: 'PO', value: po.number || '—' }] : []),
      ...(bill.creditOf
        ? [{ label: 'For bill', value: state.byId(state.data.bills, bill.creditOf)?.number || '—' }]
        : []),
      { label: 'Status', value: view.label },
      ...(bill.paidDate ? [{ label: 'Last paid', value: fmtDate(bill.paidDate) }] : []),
      ...(isCredit
        ? [
            { label: 'Applied', value: fmtMoney(totals.creditApplied, currency) },
            { label: 'Available', value: fmtMoney(totals.creditRemaining, currency) },
          ]
        : []),
    ],
    totals,
    taxBp: Number(bill.taxBp) || 0,
    currency,
    extraRows: isCredit
      ? [
          { label: 'Credit', value: fmtMoney(totals.total, currency) },
          { label: 'Applied', value: fmtMoney(totals.creditApplied, currency) },
          { label: 'Available', value: fmtMoney(totals.creditRemaining, currency) },
        ]
      : [
          { label: 'Paid', value: fmtMoney(totals.paid, currency), hide: !totals.paid },
          { label: 'Balance due', value: fmtMoney(totals.due, currency) },
        ],
    notes: bill.notes,
    issuerId: bill.issuerId,
  });

  const payments = state.data.billPayments
    .filter((payment) => payment.billId === bill.id && !payment.deleted)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const actions = el(
    'div',
    { class: 'row-actions no-print' },
    button('Back', () => {
      ui.openId = null;
      ui.paying = false;
      ui.message = '';
      ctx.refresh();
    }, 'ghost'),
    historyLink('bill', bill, bill.number),
    isCredit || payments.some((payment) => payment.creditBillId)
      ? null
      : button('Edit', () => editDraft(ctx, bill)),
    button('Print / PDF', () => printSheet(), 'primary'),
    !isCredit &&
    totals.total > 0 &&
    totals.due <= 0 &&
    returned < totals.total &&
    !payments.some((payment) => payment.creditBillId)
      ? button(ui.returning ? 'Cancel return' : 'Record return', () => {
          ui.returning = !ui.returning;
          ui.error = '';
          ctx.refresh();
        }, 'ghost')
      : null,
    isCredit && !bill.transactionId && totals.creditRemaining > 0
      ? button(ui.applyOpen ? 'Cancel apply' : 'Apply to bill', () => {
          ui.applyOpen = !ui.applyOpen;
          ui.applyBillId = '';
          ui.applyAmount = 0;
          ui.error = '';
          ctx.refresh();
        }, 'primary')
      : null,
    !isCredit && bill.status === 'draft' ? button('Mark open', () => setStatus(ctx, bill, 'open')) : null,
    !isCredit && totals.due > 0 && !['draft', 'void'].includes(bill.status)
      ? button(ui.paying ? 'Cancel payment' : totals.paid ? 'Add payment' : 'Record payment', () => {
          ui.paying = !ui.paying;
          ui.error = '';
          ctx.refresh();
        }, 'primary')
      : null,
    !isCredit &&
    !payments.some((payment) => payment.creditBillId) &&
    !['void', 'paid'].includes(bill.status)
      ? button('Void', () => setStatus(ctx, bill, 'void'), 'ghost')
      : null,
    isCredit || supplierCredits.length || payments.some((payment) => payment.creditBillId)
      ? null
      : button('Delete', () => remove(ctx, bill), 'danger'),
  );

  return el(
    'div',
    { class: 'view' },
    pageHead(`Bill ${bill.number}`, chip(view.label, view.tone)),
    ui.error ? banner(ui.error, 'danger') : null,
    ui.message ? banner(ui.message, 'info') : null,
    ui.returning ? returnForm(ctx, bill, totals, returned, currency) : null,
    ui.paying ? payForm(ctx, bill, totals, currency) : null,
    isCredit && ui.applyOpen
      ? applyCreditForm(ctx, bill, totals, currency)
      : null,
    sheet,
    attachmentCard(ctx, 'bill', bill.id),
    isCredit
      ? creditLedgerCard(ctx, bill, totals, applications, currency)
      : supplierCreditsOnBill(ctx, supplierCredits, currency),
    po ? threeWayCard(bill, po, currency) : null,
    paymentsCard(ctx, bill, payments, currency, supplierCredits),
    el('div', { class: 'card no-print' }, actions),
  );
}

function threeWayCard(bill, po, currency) {
  const match = purchasing.threeWayMatch(
    bill,
    state.data.billLines,
    po,
    state.data.purchaseOrderLines,
  );
  if (!match.rows.length) return null;
  return card(
    'Three-way match',
    el(
      'p',
      { class: 'muted' },
      `This bill is against ${po.number}. Quantities and prices are compared with what was ordered and received; a difference is flagged for review but does not block the bill.`,
    ),
    table(
      ['Line', 'Ordered', 'Received', 'Billed', 'PO cost', 'Bill cost', 'Difference', 'Check'],
      match.rows.map((row) => [
        row.description || '—',
        el('span', { class: 'num' }, fmtQty(row.ordered)),
        el('span', { class: 'num' }, fmtQty(row.received)),
        el('span', { class: 'num' }, fmtQty(row.billed)),
        el('span', { class: 'num' }, fmtMoney(row.orderedCost, currency)),
        el('span', { class: 'num' }, fmtMoney(row.billedCost, currency)),
        el(
          'span',
          { class: `num ${row.priceDifference ? 'amount-neg' : ''}` },
          fmtMoney(row.priceDifference, currency),
        ),
        row.issues.length
          ? chip(row.issues.join(' · '), 'warn')
          : chip('Matches', 'ok'),
      ]),
    ),
    el(
      'div',
      { class: 'invoice-totals' },
      el('div', {}, el('span', {}, 'Ordered quantity'), el('span', {}, fmtQty(match.totals.ordered))),
      el('div', {}, el('span', {}, 'Received quantity'), el('span', {}, fmtQty(match.totals.received))),
      el('div', {}, el('span', {}, 'Billed quantity'), el('span', {}, fmtQty(match.totals.billed))),
      el(
        'div',
        { class: 'grand' },
        el('span', {}, 'Price difference'),
        el('span', {}, fmtMoney(match.totals.priceDifference, currency)),
      ),
    ),
  );
}

function supplierCreditsOnBill(ctx, credits, currency) {
  if (!credits.length) return null;
  return card(
    'Returns against this bill',
    table(
      ['Date', 'Credit', 'Amount', 'Applied', 'Available', 'Status'],
      credits.map((credit) => {
        const totals = model.billTotals(credit, state.data.billLines, state.data.billPayments);
        const view = model.billState(credit, totals);
        return [
          fmtDate(credit.issueDate),
          el(
            'a',
            {
              href: '#',
              onclick: (event) => {
                event.preventDefault();
                open(ctx, credit.id);
              },
            },
            credit.number || '—',
          ),
          el('span', { class: 'num' }, fmtMoney(credit.creditTotal, credit.currency || currency)),
          el('span', { class: 'num' }, fmtMoney(totals.creditApplied, credit.currency || currency)),
          el('span', { class: 'num' }, fmtMoney(totals.creditRemaining, credit.currency || currency)),
          chip(credit.transactionId ? 'Refunded in cash' : view.label, credit.transactionId ? 'muted' : view.tone),
        ];
      }),
    ),
  );
}

function paymentsCard(ctx, bill, payments, currency, supplierCredits = []) {
  return el(
    'div',
    { class: 'card no-print' },
    el('h2', {}, 'Payments and credit applications'),
    payments.length
      ? table(
          ['Date', 'Method', 'Account', 'Register', 'Note', 'Amount', ''],
          payments.map((payment) => {
            const split = paymentSplit(payment, state.data);
            return [
              fmtDate(payment.date),
              payment.creditBillId
                ? '—'
                : payment.method === 'cheque'
                  ? `Cheque ${payment.checkNumber || ''}`.trim()
                  : payment.method === 'transfer'
                    ? 'Bank transfer'
                    : '—',
              payment.creditBillId
                ? `Credit ${state.byId(state.data.bills, payment.creditBillId)?.number || 'applied'}`
                : payment.accountId
                  ? state.accountLabel(payment.accountId)
                  : '—',
              split.length
                ? el(
                    'div',
                    {},
                    chip(`${split.length} rows`, 'info'),
                    el(
                      'div',
                      { class: 'muted' },
                      split
                        .map(
                          (row) =>
                            `${row.category?.name || 'Uncoded'} ${fmtMoney(Math.abs(row.amount), currency)}`,
                        )
                        .join(' · '),
                    ),
                  )
                : el('span', { class: 'muted' }, '—'),
              payment.notes || '—',
              el('span', { class: 'num' }, fmtMoney(payment.amount, currency)),
              payment.creditBillId
                ? chip('Applied', 'info')
                : supplierCredits.length
                  ? el('span', { class: 'muted' }, '—')
                  : el(
                      'div',
                      { class: 'row-actions' },
                      split.length > 1
                        ? mergeSplitControl({
                            ctx,
                            ui,
                            document: bill,
                            entity: 'billPayment',
                            payment,
                            split,
                          })
                        : null,
                      el('button', {
                        class: 'icon-btn',
                        title: 'Delete payment',
                        onclick: () => void removePayment(ctx, bill, payment),
                      }, '✕'),
                    ),
            ];
          }),
        )
      : el('p', { class: 'muted' }, 'No payments recorded against this bill yet.'),
  );
}

function returnForm(ctx, bill, totals, returned, currency) {
  const lines = totals.lines.map((line) => {
    const remaining = Math.max(
      0,
      (Number(line.quantity) || 0) - (Number(line.refundedQuantity) || 0),
    );
    return { ...line, remaining };
  });
  const draft = {
    lines: Object.fromEntries(lines.map((line) => [line.id, line.remaining])),
    date: todayISO(),
    why: '',
    accountCredit: true,
  };
  const quote = model.supplierReturnQuote(
    bill,
    state.data.billLines,
    state.data.billPayments,
    draft.lines,
    returned,
  );

  return card(
    'Record a supplier return',
    el(
      'p',
      { class: 'muted' },
      `The vendor takes goods back. Pick how many units of each line are coming back; stock is restocked and the credit is valued at the line price plus its share of tax. This writes a negative bill linked to ${bill.number} and either a supplier credit you can apply to a later bill, or a positive register row if the money came back now. ${fmtMoney(
        Math.max(0, totals.total - returned),
        currency,
      )} is still returnable.`,
    ),
    lines.length
      ? el(
          'div',
          { class: 'form-grid' },
          ...lines.map((line) =>
            field(
              `${line.description || 'Line'} — return qty`,
              input({
                type: 'number',
                min: 0,
                max: line.remaining / 100,
                step: 0.01,
                value: fmtQty(draft.lines[line.id]),
                oninput: (e) => {
                  draft.lines[line.id] = Math.min(
                    line.remaining,
                    Math.max(0, parseQty(e.target.value) || 0),
                  );
                },
              }),
              `${fmtMoney(line.unitPrice, currency)} each · ${fmtQty(line.remaining)} left of ${fmtQty(
                line.quantity,
              )}`,
            ),
          ),
        )
      : el('p', { class: 'muted' }, 'This bill has no lines to return.'),
    el(
      'div',
      { class: 'form-grid' },
      field('Returned on', el('input', {
        type: 'date',
        value: draft.date,
        min: bill.issueDate,
        max: todayISO(),
        onchange: (e) => (draft.date = e.target.value),
      })),
      field('Why', input({
        value: draft.why,
        placeholder: 'e.g. damaged on arrival',
        oninput: (e) => (draft.why = e.target.value),
      })),
      field(
        'Keep as supplier credit',
        el('input', {
          type: 'checkbox',
          checked: true,
          onchange: (e) => (draft.accountCredit = e.target.checked),
        }),
        'No register row is written. Apply the credit to one of this vendor’s open bills later.',
      ),
    ),
    el(
      'p',
      { class: 'muted' },
      `Returning everything now is worth ${fmtMoney(quote.amount, currency)} including tax.`,
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Save return', () => recordSupplierReturn(ctx, bill, totals, returned, draft), 'primary'),
    ),
  );
}

async function recordSupplierReturn(ctx, bill, totals, returned, draft) {
  ui.error = '';
  try {
    const result = await purchases.recordSupplierReturn(bill, {
      lines: draft.lines,
      date: draft.date,
      reason: draft.why,
      accountCredit: draft.accountCredit !== false,
    });
    ui.returning = false;
    ui.message = result.accountCredit
      ? `Supplier credit ${result.number} for ${fmtMoney(result.amount, currencyOf(bill))} kept on account. Apply it to one of this vendor’s bills.`
      : `Supplier credit ${result.number} recorded and ${fmtMoney(result.amount, currencyOf(bill))} refunded to the account.`;
    scheduleSync();
  } catch (error) {
    ui.error = error.message || 'The return could not be recorded.';
  }
  ctx.refresh();
}

/* ------------------------------------------------------- apply credit */

function applyCreditForm(ctx, credit, totals, currency) {
  const targets = purchases.supplierCreditTargets(credit.clientId);
  if (!targets.length) {
    return card(
      'Apply supplier credit',
      el('p', { class: 'muted' }, 'This vendor has no open bills to apply the credit to.'),
    );
  }

  const selected =
    targets.find((row) => row.bill.id === ui.applyBillId) || targets[0];
  if (!ui.applyBillId) ui.applyBillId = selected.bill.id;
  if (!ui.applyAmount) {
    ui.applyAmount = Math.min(totals.creditRemaining, selected.totals.due);
  }

  return card(
    'Apply supplier credit',
    el(
      'p',
      { class: 'muted' },
      `${fmtMoney(totals.creditRemaining, currency)} is available on ${credit.number}. Applying it pays the chosen bill without moving money out of an account or writing a register row.`,
    ),
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Bill',
        select(
          targets.map((row) => ({
            value: row.bill.id,
            label: `${row.bill.number} · ${fmtMoney(row.totals.due, currency)} due`,
          })),
          ui.applyBillId,
          (value) => {
            ui.applyBillId = value;
            const target = targets.find((row) => row.bill.id === value);
            ui.applyAmount = Math.min(totals.creditRemaining, target?.totals.due || 0);
            ctx.refresh();
          },
        ),
      ),
      field(
        'Amount',
        input({
          value: ui.applyAmount ? (ui.applyAmount / 100).toFixed(2) : '',
          inputmode: 'decimal',
          oninput: (e) => (ui.applyAmount = parseMoney(e.target.value) || 0),
        }),
        `Available ${fmtMoney(totals.creditRemaining, currency)} · ${fmtMoney(
          selected.totals.due,
          currency,
        )} due on ${selected.bill.number}`,
      ),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Cancel', () => {
        ui.applyOpen = false;
        ctx.refresh();
      }, 'ghost'),
      button('Apply credit', () => void applyCredit(ctx, credit), 'primary'),
    ),
  );
}

async function applyCredit(ctx, credit) {
  ui.error = '';
  try {
    const result = await purchases.applySupplierCredit(
      credit,
      ui.applyBillId,
      ui.applyAmount,
    );
    ui.applyOpen = false;
    ui.applyBillId = '';
    ui.applyAmount = 0;
    ui.message = `Applied ${fmtMoney(result.amount, currencyOf(credit))} to ${
      result.target.number
    }.${result.remaining > 0 ? ` ${fmtMoney(result.remaining, currencyOf(credit))} is still due.` : ' That bill is now paid.'}`;
    scheduleSync();
  } catch (error) {
    ui.error = error.message || 'The credit could not be applied.';
  }
  ctx.refresh();
}

function creditLedgerCard(ctx, credit, totals, applications, currency) {
  return card(
    'Credit ledger',
    el(
      'p',
      { class: 'muted' },
      credit.transactionId
        ? 'This credit was refunded in cash when the return was recorded, so there is nothing left to apply.'
        : 'Each row below spent part of this credit against another bill. Undo returns that part to the credit.',
    ),
    el(
      'div',
      { class: 'grid cols-3' },
      stat('Credit', fmtMoney(totals.total, currency), credit.number || 'supplier return'),
      stat('Applied', fmtMoney(totals.creditApplied, currency), `${applications.length} bill${applications.length === 1 ? '' : 's'}`),
      stat('Available', fmtMoney(totals.creditRemaining, currency), credit.transactionId ? 'refunded in cash' : 'ready to apply'),
    ),
    applications.length
      ? table(
          ['Date', 'Bill', 'Note', 'Amount', ''],
          applications.map((payment) => {
            const target = state.byId(state.data.bills, payment.billId);
            return [
              fmtDate(payment.date),
              target
                ? el(
                    'a',
                    {
                      href: '#',
                      onclick: (event) => {
                        event.preventDefault();
                        open(ctx, target.id);
                      },
                    },
                    target.number || '—',
                  )
                : '—',
              payment.notes || '—',
              el('span', { class: 'num' }, fmtMoney(payment.amount, currency)),
              el(
                'button',
                {
                  class: 'btn ghost',
                  onclick: () => void undoApplication(ctx, payment),
                },
                'Undo',
              ),
            ];
          }),
        )
      : el('p', { class: 'muted' }, 'Nothing has been applied yet.'),
  );
}

async function undoApplication(ctx, payment) {
  try {
    await purchases.removeSupplierCreditApplication(payment);
    ui.message = `Returned ${fmtMoney(payment.amount)} to the supplier credit.`;
    scheduleSync();
  } catch (error) {
    ui.error = error.message || 'The application could not be undone.';
  }
  ctx.refresh();
}

function payForm(ctx, bill, totals, currency) {
  const draft = {
    date: todayISO(),
    amount: Math.max(totals.due, 0),
    accountId: bill.accountId || state.data.accounts[0]?.id || '',
    method: 'transfer',
    checkNumber: '',
    notes: '',
  };

  // Show the expense rows the payment will write before it is saved.
  const preview = registerPreview({
    data: state.data,
    document: bill,
    lines: state.data.billLines,
    foreignKey: 'billId',
    kind: 'expense',
    currency,
    accountId: draft.accountId,
    amountCents: Math.round(Number(draft.amount) || 0),
  });
  const refreshPreview = () =>
    preview.update({
      accountId: draft.accountId,
      amountCents: Math.round(Number(draft.amount) || 0),
    });

  // A cheque number only belongs to a cheque, so the field follows the method.
  // It is kept in the draft as well as on the payment row, because that is what
  // the register's cheque list reads.
  const checkField = field(
    'Cheque no.',
    input({
      value: draft.checkNumber,
      placeholder: 'Number on the cheque',
      maxlength: 24,
      oninput: (e) => (draft.checkNumber = e.target.value),
    }),
    'Up to 24 characters',
  );
  // The .field class sets display, so the hidden attribute alone would not
  // hide it; the method switch shows and hides the field directly.
  checkField.style.display = 'none';

  return card(
    'Record a payment',
    el(
      'p',
      { class: 'muted' },
      `Enter part or all of the ${fmtMoney(totals.due, currency)} still owed. Each payment writes one expense into the register, tagged to the vendor, and the bill's balance drops by that amount.`,
    ),
    el(
      'div',
      { class: 'form-grid' },
      field('Paid on', el('input', { type: 'date', value: draft.date, onchange: (e) => (draft.date = e.target.value) })),
      field('Amount', input({
        value: draft.amount ? (draft.amount / 100).toFixed(2) : '',
        inputmode: 'decimal',
        oninput: (e) => {
          draft.amount = parseMoney(e.target.value) || 0;
          refreshPreview();
        },
      }), `Balance ${fmtMoney(totals.due, currency)}`),
      field('From account', select(
        state.data.accounts.map((account) => ({ value: account.id, label: account.name })),
        draft.accountId,
        (value) => (draft.accountId = value),
      )),
      field('Method', select(
        [
          { value: 'transfer', label: 'Bank transfer' },
          { value: 'cheque', label: 'Cheque' },
        ],
        draft.method,
        (value) => {
          draft.method = value;
          checkField.style.display = value === 'cheque' ? '' : 'none';
        },
      )),
      checkField,
      field('Note', input({ value: draft.notes, placeholder: 'Reference', oninput: (e) => (draft.notes = e.target.value) })),
    ),
    preview.node,
    el(
      'div',
      { class: 'row-actions' },
      button('Save payment', () => markPaid(ctx, bill, totals, draft), 'primary'),
    ),
  );
}

async function markPaid(ctx, bill, totals, draft) {
  if (ui.saving) return;
  const amount = Math.round(Number(draft.amount) || 0);
  if (!amount) {
    ui.error = 'Enter an amount above zero.';
    ctx.refresh();
    return;
  }
  const dateIssue = dateProblem(draft.date, { field: 'Paid on' });
  if (dateIssue) {
    ui.error = dateIssue;
    ctx.refresh();
    return;
  }
  const method = draft.method === 'cheque' ? 'cheque' : 'transfer';
  const checkNumber = method === 'cheque' ? String(draft.checkNumber || '').trim() : '';

  ui.saving = true;
  try {
    const plan = billPaymentEntries({
      bill,
      data: state.data,
      amountCents: amount,
      date: draft.date,
      accountId: draft.accountId,
      method,
      checkNumber,
      notes: draft.notes,
    });
    await state.commitMany(plan.entries);

    const remaining = plan.remaining;
    ui.error = '';
    ui.paying = false;
    ui.message = `Recorded ${fmtMoney(amount, currencyOf(bill))}.${
      remaining > 0 ? ` ${fmtMoney(remaining, currencyOf(bill))} still due.` : ' The bill is paid.'
    }`;
    scheduleSync();
  } catch (error) {
    if (error.name !== 'PaymentError') throw error;
    ui.error = error.message;
  } finally {
    ui.saving = false;
  }
  ctx.refresh();
}

async function removePayment(ctx, bill, payment) {
  if (payment.creditBillId) {
    await undoApplication(ctx, payment);
    return;
  }
  if (!confirm(`Delete the ${fmtMoney(payment.amount)} payment? Its register rows go too.`)) return;
  for (const id of paymentTransactionIds(payment)) {
    const tx = state.byId(state.data.transactions, id);
    if (tx) await state.discard('transaction', tx);
  }
  await state.discard('billPayment', payment);

  const live = state.byId(state.data.bills, bill.id) || bill;
  const left = state.data.billPayments.filter((row) => row.billId === bill.id && !row.deleted);
  // The bill points at the register row of a payment that still exists; after
  // removing a split payment its old first row may be gone.
  const remainingTransactionId = left.length
    ? paymentTransactionIds(left[0])[0] || null
    : null;
  await state.commit(
    'bill',
    {
      ...live,
      status: 'open',
      paidDate: left.length ? live.paidDate : null,
      transactionId: remainingTransactionId,
    },
    'update',
  );
  scheduleSync();
  ctx.refresh();
}

async function setStatus(ctx, bill, status) {
  if (status === 'open' && bill.clientId) {
    const vendor = state.byId(state.data.clients, bill.clientId);
    const totals = model.billTotals(bill, state.data.billLines, state.data.billPayments);
    // Opening the bill puts its balance on the account, so it is added whole.
    const limit = model.creditCheck(vendor, state.data, { total: Math.max(totals.due, 0) });
    if (!limit.fits) {
      ui.error = `Account paused: ${vendor.name} would go over the approved credit limit of ${fmtMoney(
        limit.limit,
        currencyOf(bill),
      )}.`;
      ctx.refresh();
      return;
    }
  }
  await state.commit('bill', { ...bill, status }, 'update');
  // A refusal belongs to the status that raised it. Once the bill moves on,
  // leaving "still a draft" on screen describes a bill that no longer is.
  ui.error = '';
  ui.message = '';
  scheduleSync();
  ctx.refresh();
}

async function remove(ctx, bill) {
  if (bill.creditOf) {
    ui.error = 'Supplier credits are part of the return history and cannot be deleted. Undo any bill it paid instead.';
    ctx.refresh();
    return;
  }
  if (
    state.data.billPayments.some(
      (payment) => payment.billId === bill.id && !payment.deleted && payment.creditBillId,
    )
  ) {
    ui.error = 'This bill was paid with supplier credit. Undo that application before deleting it.';
    ctx.refresh();
    return;
  }
  const credits = state.data.bills.filter(
    (row) => row.creditOf === bill.id && !row.deleted && row.status !== 'void',
  );
  if (credits.length) {
    ui.error = `This bill has supplier credit ${credits[0].number}. Delete the credit first.`;
    ctx.refresh();
    return;
  }
  if (
    !confirm(
      `Delete bill ${bill.number}? Its lines and payment records go too. The expenses already in the register stay.`,
    )
  ) {
    return;
  }
  for (const line of state.data.billLines.filter((row) => row.billId === bill.id)) {
    await state.discard('billLine', line);
  }
  for (const payment of state.data.billPayments.filter((row) => row.billId === bill.id)) {
    await state.discard('billPayment', payment);
  }
  await state.discard('bill', bill);
  ui.openId = null;
  ui.paying = false;
  ui.message = '';
  scheduleSync();
  ctx.refresh();
}

function printSheet() {
  // The sheet is the same shape as an invoice, so it reuses that print mode.
  document.body.dataset.print = 'invoice';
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
  if (!query) return;
  const params = new URLSearchParams(query);
  const id = params.get('id');
  // Editing the document this link points at: a refresh from inside the editor
  // must not close it back to the detail view.
  if (id && ui.draft && !ui.draft.isNew && ui.draft.id === id) return;
  // A drill-down link re-opens its document even when the hash has not changed
  // since the last visit; a plain "new" link only runs once.
  if (query === ui.routeQuery && (!id || ui.openId === id)) return;
  ui.routeQuery = query;
  if (params.get('new') === '1') {
    newDraft(ctx);
    return;
  }
  // A drill-down link from the chart opens this bill straight away.
  if (id && state.data.bills.some((row) => row.id === id && !row.deleted)) {
    ui.draft = null;
    ui.openId = id;
  }
}

export function commands(ctx) {
  return [
    {
      label: 'Bill',
      items: [
        { label: 'New bill', run: () => newDraft(ctx) },
        { label: 'New purchase order', run: () => newPoDraft(ctx) },
      ],
    },
    {
      label: 'Records',
      items: [
        { label: 'Invoices', run: () => ctx.navigate('invoices') },
        { label: 'Contacts & projects', run: () => ctx.navigate('business') },
        { label: 'Aging report', run: () => ctx.navigate('reports') },
      ],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

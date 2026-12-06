import {
  dateProblem,
  el,
  fmtDate,
  fmtMoney,
  fmtQty,
  parseMoney,
  parseQty,
  percentProblem,
  todayISO,
  uid,
} from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import { getBusiness } from '../config.js';
import * as sales from '../sales.js';
import { assertInvoiceMath } from '../validate.js';
import { INVOICE_STATUS_OPTIONS, TX_TAG } from '../codes.js';
import * as refunds from '../refunds.js';
import {
  invoicePaymentEntries,
  paymentSplit,
  paymentTransactionIds,
} from '../payments.js';
import * as reconcile from '../reconcile.js';
import { historyLink } from '../audit.js';
import * as delivery from '../delivery.js';
import { banner, button, card, chip, emptyMessage, field, input, pageHead, select, table } from '../ui.js';
import {
  documentEditor,
  dateLine,
  documentSheet,
  mergeSplitControl,
  registerPreview,
} from '../documents.js';
import { sortRows, sortSelect } from '../sort.js';
import { attachmentCard } from '../attachments.js';

const ui = {
  draft: null,
  openId: null,
  paying: false,
  error: '',
  message: '',
  paymentError: '',
  mergePaymentId: null,
  mergeCategoryId: '',
  deliveryNotice: null,
  filter: 'all',
  query: '',
  sort: 'dateDesc',
  routeQuery: '',
};

const STATUS_FILTERS = [
  { value: 'all', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent (unpaid)' },
  { value: 'partial', label: 'Part paid' },
  { value: 'paid', label: 'Paid' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'partrefund', label: 'Part refunded' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'credit', label: 'Credit notes' },
  { value: 'void', label: 'Void' },
];

function currencyOf(invoice) {
  return invoice?.currency || state.data.accounts[0]?.currency || 'USD';
}

/**
 * A contact can be a vendor only; you bill the rest. The invoice's current
 * contact is always kept so an old invoice never shows a blank picker.
 */
function billableContacts(currentId = '') {
  const customers = state.data.clients.filter(
    (contact) => contact.kind !== 'vendor' || contact.id === currentId,
  );
  return customers.length ? customers : state.data.clients;
}

function addDays(iso, days) {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  // Format from the local parts: toISOString() would shift the day in
  // timezones far enough ahead of UTC.
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

export function render(root, ctx) {
  if (!state.data.clients.length) {
    root.append(
      pageHead('Invoices'),
      card(
        'Invoices need a client first',
        banner('Add the person or company you invoice, then come back and create your first invoice.', 'info'),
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
    const invoice = state.byId(state.data.invoices, ui.openId);
    if (invoice) {
      root.append(detail(ctx, invoice));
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
    state.data.invoices
      .map((invoice) => ({
        invoice,
        totals: model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments),
      }))
      .map((row) => ({
        ...row,
        view: model.invoiceState(
          row.invoice,
          row.totals,
          model.refundState(row.invoice, state.data.invoiceLines),
        ),
      })),
    ui.sort,
    ui.sort === 'dateDesc' ? 'desc' : 'asc',
    {
      dateDesc: (row) => row.invoice.issueDate,
      contact: (row) => state.clientName(row.invoice.clientId) || '',
      number: (row) => row.invoice.number || '',
      amount: (row) => row.totals.total,
    },
  );

  const invoiced = rows.reduce((total, row) => total + row.totals.total, 0);
  const received = rows.reduce((total, row) => total + row.totals.paid, 0);
  const outstanding = rows.reduce(
    (total, row) => total + (['void', 'draft'].includes(row.view.key) ? 0 : Math.max(row.totals.due, 0)),
    0,
  );

  const body = el('tbody');
  const noMatch = el('tr', {}, el('td', { colspan: 7, class: 'muted' }, 'No invoices match this filter.'));
  const tableRows = rows.map((row) => {
    const tr = el(
      'tr',
      {},
      el('td', {}, el('a', {
        href: '#',
        onclick: (event) => { event.preventDefault(); open(ctx, row.invoice.id); },
      }, row.invoice.number || '—')),
      el('td', {}, state.clientName(row.invoice.clientId) || '—'),
      el('td', {}, fmtDate(row.invoice.issueDate)),
      el('td', {}, fmtDate(row.invoice.dueDate)),
      el('td', { class: 'num' }, fmtMoney(row.totals.total, currencyOf(row.invoice))),
      el('td', { class: 'num' }, fmtMoney(row.totals.paid, currencyOf(row.invoice))),
      el('td', {}, chip(row.view.label, row.view.tone)),
    );
    tr.dataset.status = row.view.key;
    tr.dataset.search = [
      row.invoice.number,
      state.clientName(row.invoice.clientId),
      row.invoice.notes,
    ].join(' ').toLowerCase();
    return tr;
  });
  body.append(...tableRows, noMatch);

  // Filtering hides rows in place so typing in the search box never loses focus.
  const applyFilter = () => {
    const status = ui.filter || 'all';
    const query = String(ui.query || '').trim().toLowerCase();
    let shown = 0;
    for (const tr of tableRows) {
      const matches =
        (status === 'all' || tr.dataset.status === status) &&
        (!query || tr.dataset.search.includes(query));
      tr.hidden = !matches;
      if (matches) shown += 1;
    }
    noMatch.hidden = shown > 0;
  };
  applyFilter();

  return el(
    'div',
    { class: 'view' },
    pageHead('Invoices', button('New invoice', () => newDraft(ctx), 'primary')),
    el(
      'div',
      { class: 'grid cols-3' },
      stat('Invoiced', fmtMoney(invoiced, currency), `${rows.length} invoices`),
      stat('Received', fmtMoney(received, currency), 'payments recorded', 'ok'),
      stat('Outstanding', fmtMoney(outstanding, currency), 'unpaid or part paid', outstanding ? 'warn' : ''),
    ),
    card(
      'All invoices',
      rows.length
        ? [
            el(
              'div',
              { class: 'toolbar' },
              field('Status', select(STATUS_FILTERS, ui.filter || 'all', (value) => {
                ui.filter = value;
                applyFilter();
              })),
              field('Search', input({
                value: ui.query || '',
                placeholder: 'Number, contact or note',
                oninput: (event) => {
                  ui.query = event.target.value;
                  applyFilter();
                },
              })),
              sortSelect(
                [
                  { value: 'dateDesc', label: 'Newest first' },
                  { value: 'contact', label: 'Contact A–Z' },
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
            el(
              'div',
              { class: 'table-wrap' },
              el(
                'table',
                { class: 'table' },
                el('thead', {}, el('tr', {},
                  ...['Number', 'Contact', 'Issued', 'Due', 'Total', 'Paid', 'Status']
                    .map((head) => el('th', {}, head)),
                )),
                body,
              ),
            ),
          ]
        : emptyMessage('No invoices yet.', 'Create the first one', () => newDraft(ctx)),
    ),
    reminderCard(ctx),
    deliverySettingsCard(ctx),
  );
}

function deliverySettingsCard(ctx) {
  const settings = delivery.getSettings();
  const subject = el('input', { value: settings.subject });
  const body = el('textarea', { rows: 4 });
  body.value = settings.body;
  const before = el('input', {
    type: 'number',
    min: '0',
    value: String(settings.reminderBeforeDays),
  });
  const after = el('input', {
    type: 'number',
    min: '0',
    value: String(settings.reminderAfterDays),
  });
  const repeat = el('input', {
    type: 'number',
    min: '1',
    value: String(settings.repeatDays),
  });
  const feeOn = el('input', { type: 'checkbox', checked: Boolean(settings.lateFeeEnabled) });
  const feeBp = el('input', {
    type: 'number',
    min: '0',
    step: '0.01',
    value: (Number(settings.lateFeeBp) / 100).toFixed(2),
  });

  return card(
    'Delivery settings',
    ui.deliveryNotice ? banner(ui.deliveryNotice.text, ui.deliveryNotice.tone) : null,
    el(
      'p',
      { class: 'muted' },
      'Templates use {{number}}, {{contact}}, {{business}}, {{total}}, {{due}}, {{dueDate}} and {{link}}. Settings stay in this browser.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field('Warn before due (days)', before),
      field('Overdue after (days)', after),
      field('Repeat reminder every (days)', repeat),
      field('Late fee', feeOn, 'Suggest a fee on overdue invoices; it is never posted automatically'),
      field('Late fee %', feeBp),
      field('Subject', subject),
      field('Message', body),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Save reminders', () => {
        const feeIssue = percentProblem(feeBp.value, { field: 'Late fee %' });
        if (feeIssue) {
          ui.deliveryNotice = { tone: 'danger', text: feeIssue };
          ctx.refresh();
          return;
        }
        delivery.saveSettings({
          reminderBeforeDays: Math.max(0, Number(before.value) || 0),
          reminderAfterDays: Math.max(0, Number(after.value) || 0),
          repeatDays: Math.max(1, Number(repeat.value) || 7),
          lateFeeEnabled: feeOn.checked,
          lateFeeBp: Math.max(0, Math.round((Number(feeBp.value) || 0) * 100)),
          subject: subject.value || delivery.DEFAULT_SETTINGS.subject,
          body: body.value || delivery.DEFAULT_SETTINGS.body,
        });
        ui.deliveryNotice = { tone: 'info', text: 'Delivery settings saved.' };
        ui.error = '';
        ctx.refresh();
      }, 'primary'),
    ),
  );
}

/* ---------------------------------------------------------- reminders */

function reminderCard(ctx) {
  const rows = delivery.reminderQueue(state.data);
  if (!rows.length) return null;
  const currency = state.data.accounts[0]?.currency || 'USD';
  return card(
    'Reminder queue',
    el(
      'p',
      { class: 'muted' },
      'Overdue invoices and ones due soon. Sending records the date on the invoice and appends a note; it never changes the amount.',
    ),
    table(
      ['Invoice', 'Contact', 'Due', 'Balance', 'Last reminder', ''],
      rows.slice(0, 12).map((row) => [
        el(
          'a',
          {
            href: '#',
            onclick: (event) => {
              event.preventDefault();
              open(ctx, row.invoice.id);
            },
          },
          row.invoice.number || '—',
        ),
        state.clientName(row.invoice.clientId) || '—',
        row.overdue
          ? `${Math.abs(row.days)} day${Math.abs(row.days) === 1 ? '' : 's'} overdue`
          : `due in ${Math.abs(row.days)} day${Math.abs(row.days) === 1 ? '' : 's'}`,
        el('span', { class: 'num' }, fmtMoney(row.totals.due, row.invoice.currency || currency)),
        row.lastReminderOn ? fmtDate(row.lastReminderOn) : '—',
        el(
          'div',
          { class: 'row-actions' },
          button('Send reminder', () => void sendInvoice(ctx, row.invoice, { reminder: true }), 'ghost'),
          button('Copy', () => void copyReminder(ctx, row.invoice), 'ghost'),
        ),
      ]),
    ),
  );
}

async function copyReminder(ctx, invoice) {
  const contact = state.byId(state.data.clients, invoice.clientId);
  const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
  const email = delivery.invoiceEmail(invoice, contact, totals);
  const copied = await delivery.copyText(`${email.subject}\n\n${email.text}`);
  ui.message = copied ? `Reminder for ${invoice.number} copied.` : 'Could not copy — open the invoice and use its email link.';
  ctx.refresh();
}

async function sendInvoice(ctx, invoice, { reminder = false } = {}) {
  const contact = state.byId(state.data.clients, invoice.clientId);
  if (!contact?.email) {
    ui.error = 'That contact has no email address. Add one under Contacts & projects.';
    ctx.refresh();
    return;
  }
  const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
  if (totals.due <= 0) {
    ui.error = `${invoice.number} has nothing left to collect.`;
    ctx.refresh();
    return;
  }
  if (invoice.status === 'draft' && invoice.clientId) {
    // Sending puts the balance on the account, so the whole due is added.
    const limit = model.creditCheck(contact, state.data, { total: Math.max(totals.due, 0) });
    if (!limit.fits) {
      ui.error = `Account paused: ${contact.name} would go over the approved credit limit of ${fmtMoney(
        limit.limit,
        invoice.currency || 'USD',
      )}.`;
      ctx.refresh();
      return;
    }
  }
  const email = delivery.invoiceEmail(invoice, contact, totals);
  if (reminder) {
    email.subject = `Reminder: ${email.subject}`;
    email.text = `A reminder about the balance still due.\n\n${email.text}`;
    email.html = `<p><strong>A reminder about the balance still due.</strong></p>${email.html}`;
  }
  const status = await delivery.emailStatus();
  if (status.configured) {
    try {
      await delivery.sendEmail({
        to: email.to,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
      if (reminder) await delivery.markReminder(invoice);
      else await delivery.markSent(invoice);
      ui.message = `${reminder ? 'Reminder' : 'Invoice'} sent to ${email.to}.`;
      ui.error = '';
      scheduleSync();
      ctx.refresh();
      return;
    } catch (err) {
      ui.error = `${err.message} The message was not recorded as sent.`;
      ui.message = '';
      ctx.refresh();
      return;
    }
  }

  // No SMTP: hand the same message to the mail client. The browser cannot
  // confirm delivery, so the record is only marked when the user returns and
  // presses Mark sent / Mark reminded.
  window.location.href = email.mailto;
  ui.message = `${reminder ? 'Reminder' : 'Invoice'} opened in your mail app. Press “Mark ${reminder ? 'reminded' : 'sent'}” after sending.`;
  ui.error = '';
  ctx.refresh();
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
  ui.paying = false;
  ui.error = '';
  ui.message = '';
  ctx.refresh();
}

/* -------------------------------------------------------------- editor */

function newDraft(ctx) {
  const today = todayISO();
  ui.error = '';
  ui.openId = null;
  ui.draft = {
    isNew: true,
    id: uid(),
    number: state.nextInvoiceNumber(),
    // Blank on purpose: a line (or the item it came from) carries its own
    // account, and a document account here would override every one of them.
    categoryId: '',
    supplementOf: null,
    clientId: billableContacts()[0]?.id || '',
    projectId: '',
    issueDate: today,
    dueDate: addDays(today, 30),
    currency: state.data.accounts[0]?.currency || 'USD',
    taxBp: 0,
    pricesIncludeTax: false,
    paymentUrl: '',
    discountType: '',
    discountValue: 0,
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
    taxable: true,
    categoryId: '',
    productId: null,
    taxBp: null,
    taxJurisdiction: '',
    position,
    isNew: true,
  };
}

function editDraft(ctx, invoice) {
  ui.error = '';
  ui.openId = null;
  ui.draft = {
    isNew: false,
    id: invoice.id,
    number: invoice.number || '',
    categoryId: invoice.categoryId || '',
    supplementOf: invoice.supplementOf || null,
    clientId: invoice.clientId || '',
    projectId: invoice.projectId || '',
    issueDate: invoice.issueDate || todayISO(),
    dueDate: invoice.dueDate || '',
    currency: currencyOf(invoice),
    taxBp: Number(invoice.taxBp) || 0,
    pricesIncludeTax: invoice.pricesIncludeTax === true,
    paymentUrl: invoice.paymentUrl || '',
    sentOn: invoice.sentOn || null,
    lastReminderOn: invoice.lastReminderOn || null,
    lateFeeBp: Number(invoice.lateFeeBp) || 0,
    discountType: invoice.discountType || '',
    discountValue: Number(invoice.discountValue) || 0,
    status: invoice.status || 'draft',
    issuerId: invoice.issuerId || getBusiness().id,
    notes: invoice.notes || '',
    rev: invoice.rev,
    createdAt: invoice.createdAt,
    lines: model.invoiceLinesFor(invoice.id, state.data.invoiceLines).map((line, index) => ({
      id: line.id,
      description: line.description || '',
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      taxable: line.taxable !== false,
      categoryId: line.categoryId || '',
      taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
      taxJurisdiction: line.taxJurisdiction || '',
      productId: line.productId || null,
      refundedQuantity: Number(line.refundedQuantity) || 0,
      position: index,
      isNew: false,
      rev: line.rev,
      createdAt: line.createdAt,
    })),
    removedLineIds: [],
  };
  ctx.refresh();
}

/**
 * Additional billing for work that came up after an invoice went out. The
 * original document stays as the customer received it; the supplement is a new
 * invoice that points back at it, so both are visible and printable.
 */
function supplement(ctx, invoice) {
  const today = todayISO();
  ui.error = '';
  ui.openId = null;
  ui.paying = false;
  ui.draft = {
    isNew: true,
    id: uid(),
    number: state.nextSupplementNumber(),
    categoryId: invoice.categoryId || '',
    supplementOf: invoice.id,
    clientId: invoice.clientId || '',
    projectId: invoice.projectId || '',
    issueDate: today,
    dueDate: addDays(today, 30),
    currency: currencyOf(invoice),
    taxBp: Number(invoice.taxBp) || 0,
    pricesIncludeTax: invoice.pricesIncludeTax === true,
    paymentUrl: '',
    discountType: '',
    discountValue: 0,
    status: 'draft',
    issuerId: invoice.issuerId || getBusiness().id,
    notes: `Additional charges for ${invoice.number}`,
    rev: 0,
    createdAt: new Date().toISOString(),
    lines: [newLine(0)],
    removedLineIds: [],
  };
  ctx.refresh();
}

/** A new draft with the same contact, lines and terms, dated today. */
function duplicate(ctx, invoice) {
  const today = todayISO();
  ui.error = '';
  ui.openId = null;
  ui.paying = false;
  ui.draft = {
    isNew: true,
    id: uid(),
    number: state.nextInvoiceNumber(),
    categoryId: invoice.categoryId || '',
    supplementOf: null,
    clientId: invoice.clientId || '',
    projectId: invoice.projectId || '',
    issueDate: today,
    dueDate: addDays(today, 30),
    currency: currencyOf(invoice),
    taxBp: Number(invoice.taxBp) || 0,
    pricesIncludeTax: invoice.pricesIncludeTax === true,
    paymentUrl: invoice.paymentUrl || '',
    discountType: invoice.discountType || '',
    discountValue: Number(invoice.discountValue) || 0,
    status: 'draft',
    issuerId: invoice.issuerId || getBusiness().id,
    notes: invoice.notes || '',
    rev: 0,
    createdAt: new Date().toISOString(),
    lines: model.invoiceLinesFor(invoice.id, state.data.invoiceLines).map((line, index) => ({
      id: uid(),
      description: line.description || '',
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      taxable: line.taxable !== false,
      categoryId: line.categoryId || '',
      taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
      taxJurisdiction: line.taxJurisdiction || '',
      productId: line.productId || null,
      refundedQuantity: 0,
      position: index,
      isNew: true,
    })),
    removedLineIds: [],
  };
  ctx.refresh();
}

function editor(ctx) {
  const incomeAccounts = state.data.categories
    .filter((category) => !category.deleted && category.kind === 'income')
    .sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
    .map((category) => ({
      value: category.id,
      label: category.code ? `${category.code} · ${category.name}` : category.name,
    }));

  return documentEditor(ctx, {
    ui,
    draft: ui.draft,
    documentName: ui.draft.supplementOf ? 'supplementary invoice' : 'invoice',
    partyLabel: 'Contact',
    partyOptions: billableContacts(ui.draft.clientId).map((contact) => ({ value: contact.id, label: contact.name })),
    statusOptions: INVOICE_STATUS_OPTIONS,
    secondDate: { key: 'dueDate', label: 'Due date' },
    taxableLines: true,
    pricesIncludeTax: true,
    discount: true,
    duePresets: [
      { days: 0, label: 'On receipt' },
      { days: 7, label: 'Net 7' },
      { days: 14, label: 'Net 14' },
      { days: 30, label: 'Net 30' },
      { days: 60, label: 'Net 60' },
    ],
    saveLabel: ui.draft.isNew ? 'Create invoice' : 'Save invoice',
    mapping: {
      label: 'Income account',
      key: 'categoryId',
      hint: 'A payment posts here. Leave it blank and each mapped line gets its own register row; with no line accounts, your first income category is used.',
      options: [{ value: '', label: 'Default income category' }, ...incomeAccounts],
    },
    lineMapping: {
      label: 'Line account',
      hint: 'Blank posts to the invoice account',
      options: incomeAccounts,
    },
    products: state.data.products.filter((product) => !product.deleted),
    productPrice: 'price',
    productAccount: 'incomeCategoryId',
    paymentSplit: { foreignKey: 'invoiceId', kind: 'income' },
    onSave: () => save(ctx),
  });
}

async function save(ctx) {
  const draft = ui.draft;
  if (!draft.number.trim()) {
    ui.error = 'Give the invoice a number.';
    ctx.refresh();
    return;
  }
  if (!draft.clientId) {
    ui.error = 'Pick a client for this invoice.';
    ctx.refresh();
    return;
  }
  if (!draft.lines.some((line) => line.description.trim())) {
    ui.error = 'Add at least one line with a description.';
    ctx.refresh();
    return;
  }

  // Double-check the totals with an independent calculation before writing.
  const checkLines = draft.lines.map((line, index) => ({
    invoiceId: draft.id,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    taxable: line.taxable !== false,
    taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
    taxJurisdiction: line.taxJurisdiction || '',
    position: index,
    deleted: false,
  }));
  const checkInvoice = {
    id: draft.id,
    creditOf: null,
    taxBp: draft.taxBp,
    pricesIncludeTax: Boolean(draft.pricesIncludeTax),
    discountType: draft.discountType || '',
    discountValue: draft.discountValue || 0,
  };
  // The independent validator still models the original single-rate,
  // tax-exclusive document. Mixed line rates and tax-inclusive prices are
  // checked by model.invoiceTotals itself; keeping the assertion for the plain
  // case avoids two arithmetic paths disagreeing in normal use.
  const hasOverrides = checkLines.some(
    (line) => line.taxBp !== null && line.taxBp !== undefined,
  );
  if (!hasOverrides && !draft.pricesIncludeTax) {
    try {
      assertInvoiceMath(
        checkInvoice,
        model.invoiceTotals(checkInvoice, checkLines, []),
        checkLines,
      );
    } catch (error) {
      ui.error = error.message;
      ctx.refresh();
      return;
    }
  }

  // A contact over the credit you approved is paused: no new money on their
  // account until the balance comes back under the limit.
  if (draft.status !== 'draft' && draft.clientId) {
    const contact = state.byId(state.data.clients, draft.clientId);
    if (contact) {
      const existing = state.byId(state.data.invoices, draft.id);
      // A draft invoice is not counted against the limit yet, so it has nothing
      // for the new version to replace.
      const counted = Boolean(existing) && !['draft', 'void'].includes(existing.status);
      const oldDue = counted
        ? Math.max(model.invoiceTotals(existing, state.data.invoiceLines, state.data.payments).due, 0)
        : 0;
      const tempLines = draft.lines.map((line, index) => ({
        invoiceId: draft.id,
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxable: line.taxable !== false,
        taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
        taxJurisdiction: line.taxJurisdiction || '',
        position: index,
        deleted: false,
      }));
      const newDue = Math.max(
        model.invoiceTotals(
          {
            id: draft.id,
            creditOf: null,
            taxBp: draft.taxBp,
            pricesIncludeTax: Boolean(draft.pricesIncludeTax),
            discountType: draft.discountType || '',
            discountValue: Number(draft.discountValue) || 0,
          },
          tempLines,
          state.data.payments,
        ).due,
        0,
      );
      const limit = model.creditCheck(contact, state.data, { total: newDue, replaces: oldDue });
      if (!limit.fits) {
        ui.error = `Account paused: ${contact.name} would go over the approved credit limit of ${fmtMoney(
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
      entity: 'invoice',
      type: draft.isNew ? 'create' : 'update',
      row: {
        // Keep fields the editor does not show: channel, creditOf, refundedAt
        // and anything a later version adds. Only the form's fields change.
        ...(state.byId(state.data.invoices, draft.id) || {}),
        id: draft.id,
        number: draft.number.trim(),
        categoryId: draft.categoryId || null,
        supplementOf: draft.supplementOf || null,
        clientId: draft.clientId,
        projectId: draft.projectId || null,
        issueDate: draft.issueDate,
        dueDate: draft.dueDate || null,
        currency: draft.currency || 'USD',
        taxBp: draft.taxBp,
        pricesIncludeTax: Boolean(draft.pricesIncludeTax),
        paymentUrl: draft.paymentUrl || '',
        sentOn: draft.sentOn || null,
        lastReminderOn: draft.lastReminderOn || null,
        lateFeeBp: Number(draft.lateFeeBp) || 0,
        discountType: draft.discountType || '',
        discountValue: draft.discountType ? Number(draft.discountValue) || 0 : 0,
        status: draft.status,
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
      entity: 'invoiceLine',
      type: line.isNew ? 'create' : 'update',
      row: {
        ...(state.byId(state.data.invoiceLines, line.id) || {}),
        id: line.id,
        invoiceId: draft.id,
        description: line.description.trim(),
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxable: line.taxable !== false,
        categoryId: line.categoryId || null,
        taxBp: line.taxBp === null || line.taxBp === undefined ? null : Number(line.taxBp),
        taxJurisdiction: line.taxJurisdiction || '',
        productId: line.productId || null,
        refundedQuantity: Number(line.refundedQuantity) || 0,
        position: index,
        rev: line.rev ?? 0,
        createdAt: line.createdAt ?? now,
      },
    });
  }

  // The invoice and every line are written together.
  await state.commitMany(entries);

  for (const id of draft.removedLineIds) {
    const row = state.data.invoiceLines.find((line) => line.id === id);
    if (row) await state.discard('invoiceLine', row);
  }

  ui.openId = draft.id;
  ui.draft = null;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
}

/* -------------------------------------------------------------- detail */

function detail(ctx, invoice) {
  const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
  const refund = model.refundState(invoice, state.data.invoiceLines);
  const view = model.invoiceState(invoice, totals, refund);
  const currency = currencyOf(invoice);
  const client = state.byId(state.data.clients, invoice.clientId);
  const project = state.byId(state.data.projects, invoice.projectId);
  const payments = state.data.payments.filter((payment) => payment.invoiceId === invoice.id);
  const isCredit = Boolean(invoice.creditOf);
  const creditOf = isCredit ? state.byId(state.data.invoices, invoice.creditOf) : null;
  const creditNotes = isCredit ? [] : model.creditNotesFor(invoice.id, state.data.invoices);
  const isSupplement = Boolean(invoice.supplementOf);
  const supplementOf = isSupplement
    ? state.byId(state.data.invoices, invoice.supplementOf)
    : null;
  const supplements = isCredit || isSupplement
    ? []
    : state.data.invoices.filter((row) => row.supplementOf === invoice.id && !row.deleted);
  const refundRow = isCredit && invoice.transactionId
    ? state.byId(state.data.transactions, invoice.transactionId)
    : null;
  const creditPool = !isCredit && invoice.clientId
    ? model.availableCredit(invoice.clientId, state.data)
    : { total: 0, rows: [] };
  const lateFee = isCredit ? 0 : delivery.lateFeeCents(invoice, totals);
  const hasLineRates = totals.lines.some(
    (line) => line.taxBp !== null && line.taxBp !== undefined,
  );

  const sheet = documentSheet({
    title: isCredit ? 'Credit note' : isSupplement ? 'Supplementary invoice' : 'Invoice',
    totalLabel: isCredit ? 'Total credited' : isSupplement ? 'Additional charges' : 'Total',
    number: invoice.number,
    dateLines: isCredit
      ? [dateLine('Issued', invoice.issueDate)]
      : [
          dateLine('Issued', invoice.issueDate),
          invoice.dueDate ? dateLine('Due', invoice.dueDate) : { label: 'No due date', value: '' },
        ],
    partyLabel: 'Bill to',
    party: {
      name: client?.name || 'Contact',
      accountNumber: client?.accountNumber,
      address: client?.address,
      email: client?.email,
      phone: client?.phone,
    },
    meta: isCredit
      ? [
          { label: 'For invoice', value: creditOf?.number || '—' },
          { label: 'Why', value: invoice.refundReason || '—' },
          { label: 'Status', value: view.label },
        ]
      : isSupplement
        ? [
            { label: 'Additional to', value: supplementOf?.number || '—' },
            { label: 'Status', value: view.label },
          ]
        : [
            { label: 'Project', value: project?.name || '—' },
            { label: 'Status', value: view.label },
          ],
    totals,
    taxBp: Number(invoice.taxBp) || 0,
    taxLabel: hasLineRates
      ? `Tax (${invoice.pricesIncludeTax ? 'included' : 'line rates'})`
      : '',
    pricesIncludeTax: invoice.pricesIncludeTax === true,
    paymentUrl: invoice.paymentUrl || '',
    discount: totals.discount,
    discountLabel: invoice.discountType === 'percent'
      ? `Discount ${(Number(invoice.discountValue) / 100).toFixed(2)}%`
      : 'Discount',
    currency,
    sign: isCredit ? -1 : 1,
    extraRows: isCredit
      ? [
          {
            label: 'Refund row',
            value: refundRow
              ? `${fmtDate(refundRow.date)} · ${state.accountLabel(refundRow.accountId)}`
              : '—',
            hide: !refundRow,
          },
        ]
      : [
          { label: 'Paid', value: fmtMoney(totals.paid, currency), hide: !totals.paid },
          { label: 'Balance due', value: fmtMoney(totals.due, currency) },
          {
            label: 'Late fee (suggested, not included)',
            value: fmtMoney(lateFee, currency),
            hide: !lateFee,
          },
        ],
    notes: invoice.notes,
    issuerId: invoice.issuerId,
  });

  const mailto = isCredit && client?.email
    ? `mailto:${encodeURIComponent(client.email)}?subject=${encodeURIComponent(
        `Credit note ${invoice.number}`,
      )}&body=${encodeURIComponent(
        `Credit note ${invoice.number} for ${creditOf?.number || 'your invoice'}: ${fmtMoney(
          Math.abs(totals.total),
          currency,
        )}.`,
      )}`
    : null;

  const actions = el(
    'div',
    { class: 'row-actions no-print' },
    button('Back', () => {
      ui.openId = null;
      ui.paying = false;
      ui.error = '';
      ui.message = '';
      ctx.refresh();
    }, 'ghost'),
    historyLink('invoice', invoice, invoice.number),
    isCredit || invoice.channel === 'pos' || refund.any || invoice.refundedAt
      ? null
      : button('Edit', () => editDraft(ctx, invoice)),
    isCredit || invoice.channel === 'pos' ? null : button('Duplicate', () => duplicate(ctx, invoice), 'ghost'),
    button('Print / PDF', () => printSheet(), 'primary'),
    mailto ? el('a', { class: 'btn ghost', href: mailto }, 'Email credit note') : null,
    !isCredit && invoice.status !== 'void' && client?.email
      ? button('Email invoice', () => void sendInvoice(ctx, invoice), 'ghost')
      : null,
    !isCredit && invoice.status !== 'void' && client?.email
      ? button('Send reminder', () => void sendInvoice(ctx, invoice, { reminder: true }), 'ghost')
      : null,
    isCredit
      ? null
      : invoice.channel === 'pos'
        ? invoice.status === 'void' || invoice.refundedAt || refund.complete
          ? null
          : [
              button('Refund items', () => {
                refunds.toggle(invoice);
                ctx.refresh();
              }, 'ghost'),
              refund.any
                ? null
                : button('Void sale', () => void voidInvoice(ctx, invoice), 'danger'),
            ]
        : [
            invoice.status === 'draft' || invoice.status === 'void' || invoice.refundedAt || refund.complete || totals.due > 0
              ? null
              : button('Refund items', () => {
                  refunds.toggle(invoice);
                  ctx.refresh();
                }, 'ghost'),
            totals.due > 0 && creditPool.total > 0
              ? button(
                  `Apply credit (${fmtMoney(Math.min(creditPool.total, totals.due), currency)})`,
                  () => void applyCredit(ctx, invoice),
                  'ghost',
                )
              : null,
            invoice.status === 'draft' || invoice.status === 'void'
              ? null
              : button('Add charges', () => supplement(ctx, invoice), 'ghost'),
            invoice.status === 'draft' ? button('Mark sent', () => setStatus(ctx, invoice, 'sent')) : null,
            invoice.status !== 'void' && !refund.any && !invoice.refundedAt
              ? button('Void', () => setStatus(ctx, invoice, 'void'), 'ghost')
              : null,
            refund.any || invoice.refundedAt
              ? null
              : button('Delete', () => remove(ctx, invoice), 'danger'),
          ],
  );

  return el(
    'div',
    { class: 'view' },
    pageHead(
      `${isCredit ? 'Credit note' : 'Invoice'} ${invoice.number}`,
      chip(view.label, view.tone),
      isCredit || invoice.status === 'void' || invoice.refundedAt || refund.any
        ? null
        : button(ui.paying ? 'Cancel payment' : 'Record payment', () => {
            ui.paying = !ui.paying;
            ui.paymentError = '';
            ctx.refresh();
          }, 'primary'),
    ),
    ui.error ? banner(ui.error, 'danger') : null,
    ui.message ? banner(ui.message, 'info') : null,
    ui.paying ? paymentForm(ctx, invoice, totals, currency) : null,
    !isCredit ? deliveryCard(ctx, invoice, totals, currency, lateFee) : null,
    sheet,
    creditNotes.length
      ? el(
          'div',
          { class: 'card no-print' },
          el('h2', {}, 'Refund ledger · oldest first'),
          table(
            ['When', 'Why', 'Credit note', 'Credited', 'Register'],
            creditNotes.map((note) => {
              const register =
                note.transactionId && state.byId(state.data.transactions, note.transactionId);
              return [
                fmtDate(note.issueDate),
                note.refundReason || '—',
                el('a', {
                  href: '#',
                  onclick: (event) => {
                    event.preventDefault();
                    open(ctx, note.id);
                  },
                }, note.number || '—'),
                el('span', { class: 'num' }, fmtMoney(
                  model.invoiceTotals(note, state.data.invoiceLines, []).total,
                  currencyOf(note),
                )),
                register
                  ? `${fmtDate(register.date)} · ${state.accountLabel(register.accountId)}`
                  : '—',
              ];
            }),
          ),
        )
      : null,
    supplements.length
      ? el(
          'div',
          { class: 'card no-print' },
          el('h2', {}, 'Supplementary invoices'),
          table(
            ['Number', 'Issued', 'Additional', 'Status'],
            supplements.map((note) => {
              const noteTotals = model.invoiceTotals(
                note,
                state.data.invoiceLines,
                state.data.payments,
              );
              const noteView = model.invoiceState(
                note,
                noteTotals,
                model.refundState(note, state.data.invoiceLines),
              );
              return [
                el('a', {
                  href: '#',
                  onclick: (event) => {
                    event.preventDefault();
                    open(ctx, note.id);
                  },
                }, note.number || '—'),
                fmtDate(note.issueDate),
                el('span', { class: 'num' }, fmtMoney(noteTotals.total, currencyOf(note))),
                chip(noteView.label, noteView.tone),
              ];
            }),
          ),
        )
      : null,
    attachmentCard(ctx, 'invoice', invoice.id),
    isSupplement
      ? el(
          'div',
          { class: 'card no-print' },
          el('h2', {}, 'Additional billing'),
          el(
            'p',
            { class: 'muted' },
            'This invoice bills work added after ',
            supplementOf
              ? el('a', {
                  href: '#',
                  onclick: (event) => {
                    event.preventDefault();
                    open(ctx, supplementOf.id);
                  },
                }, supplementOf.number || 'the original invoice')
              : 'the original invoice',
            ' was issued. The original document is unchanged.',
          ),
        )
      : null,
    refunds.isOpen(invoice)
      ? el('section', { class: 'card no-print' }, refunds.editor(ctx, invoice, currency))
      : null,
    isCredit
      ? el(
          'div',
          { class: 'card no-print' },
          el('h2', {}, 'Reconciliation'),
          el(
            'p',
            { class: 'muted' },
            refundRow
              ? `Refunded ${fmtMoney(Math.abs(totals.total), currency)} from ${state.accountLabel(
                  refundRow.accountId,
                )} on ${fmtDate(refundRow.date)} — the register row tagged “[refund] Invoice ${
                  creditOf?.number || ''
                }”.`
              : 'No cash was paid back: this note credits the invoice and is not linked to a refund register row.',
          ),
          creditOf
            ? el(
                'p',
                {},
                'Against ',
                el('a', {
                  href: '#',
                  onclick: (event) => {
                    event.preventDefault();
                    open(ctx, creditOf.id);
                  },
                }, creditOf.number || 'the original invoice'),
              )
            : null,
          actions,
        )
      : el(
          'div',
          { class: 'card no-print' },
          el('h2', {}, 'Payments received'),
          payments.length
            ? table(
                ['Date', 'Method', 'Account', 'Register', 'Note', 'Amount', ''],
                payments.map((payment) => {
                  const split = paymentSplit(payment, state.data);
                  return [
                    fmtDate(payment.date),
                    payment.method,
                    payment.accountId ? state.accountLabel(payment.accountId) : '—',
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
                                  `${row.category?.name || 'Uncoded'} ${fmtMoney(row.amount, currency)}`,
                              )
                              .join(' · '),
                          ),
                        )
                      : el('span', { class: 'muted' }, '—'),
                    payment.notes || '—',
                    el('span', { class: 'num' }, fmtMoney(payment.amount, currency)),
                    invoice.channel === 'pos' ||
                    invoice.refundedAt ||
                    model.creditNotesFor(invoice.id, state.data.invoices).length
                      ? el('span', { class: 'muted' }, '—')
                      : el(
                          'div',
                          { class: 'row-actions' },
                          split.length > 1
                            ? mergeSplitControl({
                                ctx,
                                ui,
                                document: invoice,
                                entity: 'payment',
                                payment,
                                split,
                              })
                            : null,
                          el('button', {
                            class: 'icon-btn',
                            title: 'Delete payment',
                            onclick: () => void removePayment(ctx, invoice, payment),
                          }, '✕'),
                        ),
                  ];
                }),
              )
            : el('p', { class: 'muted' }, 'No payments recorded yet.'),
          actions,
        ),
  );
}

function deliveryCard(ctx, invoice, totals, currency, lateFee) {
  const contact = state.byId(state.data.clients, invoice.clientId);
  const url = el('input', {
    type: 'url',
    value: invoice.paymentUrl || '',
    placeholder: 'https://pay.example.com/…',
  });
  const saveUrl = async () => {
    const value = String(url.value || '').trim();
    if (value && !/^https?:\/\//i.test(value)) {
      ui.error = 'A payment link must start with http:// or https://.';
      ctx.refresh();
      return;
    }
    await state.commit(
      'invoice',
      { ...invoice, paymentUrl: value },
      'update',
    );
    ui.message = value ? 'Payment link saved.' : 'Payment link removed.';
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  return card(
    'Delivery & payment',
    el(
      'p',
      { class: 'muted' },
      contact?.email
        ? `Sent to ${contact.email}. A successful server send is recorded automatically; a mail-app send can be marked below.`
        : 'This contact has no email address, so only printing and copying are available.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field('Payment link', url, 'Printed on the invoice and included in the email'),
      field(
        'Last sent',
        el('span', {}, invoice.sentOn ? fmtDate(invoice.sentOn) : 'Never marked sent'),
        invoice.lastReminderOn ? `Last reminder ${fmtDate(invoice.lastReminderOn)}` : 'No reminder sent',
      ),
      field(
        'Late fee',
        el('span', { class: 'num' }, lateFee ? fmtMoney(lateFee, currency) : '—'),
        'Suggested only; it is not added to the invoice automatically',
      ),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Save link', saveUrl, 'ghost'),
      contact?.email
        ? button('Email invoice', () => void sendInvoice(ctx, invoice), 'primary')
        : null,
      contact?.email
        ? button('Send reminder', () => void sendInvoice(ctx, invoice, { reminder: true }), 'ghost')
        : null,
      button('Copy reminder', () => void copyReminder(ctx, invoice), 'ghost'),
      button('Mark sent', () => void setStatus(ctx, invoice, 'sent'), 'ghost'),
      button('Mark reminded', async () => {
        await delivery.markReminder(invoice);
        ui.message = `Reminder recorded for ${invoice.number}.`;
        scheduleSync();
        ctx.refresh();
      }, 'ghost'),
    ),
  );
}

function paymentForm(ctx, invoice, totals, currency) {
  const draft = {
    date: todayISO(),
    amount: Math.max(totals.due, 0) / 100,
    method: 'transfer',
    accountId: state.data.accounts[0]?.id || '',
    notes: '',
  };

  // The rows this payment would write, updated as the amount changes, so a
  // split is visible before it is saved instead of only afterwards.
  const preview = registerPreview({
    data: state.data,
    document: invoice,
    lines: state.data.invoiceLines,
    foreignKey: 'invoiceId',
    kind: 'income',
    currency,
    accountId: draft.accountId,
    amountCents: Math.round((Number(draft.amount) || 0) * 100),
  });
  const refreshPreview = () =>
    preview.update({
      accountId: draft.accountId,
      amountCents: Math.round((Number(draft.amount) || 0) * 100),
    });

  return card(
    'Record a payment',
    ui.paymentError ? banner(ui.paymentError, 'danger') : null,
    el(
      'div',
      { class: 'form-grid' },
      field('Date', el('input', { type: 'date', value: draft.date, onchange: (e) => (draft.date = e.target.value) })),
      field('Amount received', input({
        value: draft.amount ? draft.amount.toFixed(2) : '',
        inputmode: 'decimal',
        oninput: (e) => {
          draft.amount = (parseMoney(e.target.value) || 0) / 100;
          refreshPreview();
        },
      }), currency),
      field('Method', select(
        [
          { value: 'transfer', label: 'Bank transfer' },
          { value: 'cash', label: 'Cash' },
          { value: 'card', label: 'Card' },
          { value: 'other', label: 'Other' },
        ],
        draft.method,
        (value) => (draft.method = value),
      )),
      field('Into account', select(
        [{ value: '', label: 'None' }, ...state.data.accounts.map((a) => ({ value: a.id, label: a.name }))],
        draft.accountId,
        (value) => {
          draft.accountId = value;
          refreshPreview();
        },
      )),
      field('Note', input({ value: draft.notes, placeholder: 'Reference', oninput: (e) => (draft.notes = e.target.value) }), null),
    ),
    preview.node,
    el(
      'div',
      { class: 'row-actions' },
      button('Save payment', async () => {
        if (
          invoice.status === 'void' ||
          invoice.refundedAt ||
          model.refundState(invoice, state.data.invoiceLines).any
        ) {
          ui.paymentError = 'This invoice is closed — no further payments.';
          ctx.refresh();
          return;
        }
        const cents = Math.round(draft.amount * 100);
        if (!cents) {
          ui.paymentError = 'Enter an amount. To record money in without an invoice, use a project deposit.';
          ctx.refresh();
          return;
        }
        const dateIssue = dateProblem(draft.date, { field: 'Payment date' });
        if (dateIssue) {
          ui.paymentError = dateIssue;
          ctx.refresh();
          return;
        }

        let plan;
        try {
          plan = invoicePaymentEntries({
            invoice,
            data: state.data,
            amountCents: cents,
            date: draft.date,
            method: draft.method,
            accountId: draft.accountId || null,
            notes: draft.notes,
          });
        } catch (error) {
          ui.paymentError = error.message;
          ctx.refresh();
          return;
        }
        await state.commitMany(plan.entries);

        ui.paying = false;
        ui.paymentError = '';
        scheduleSync();
        ctx.refresh();
      }, 'primary'),
    ),
  );
}

async function voidInvoice(ctx, invoice) {
  if (!confirm(`Void ${invoice.number}? This removes its payment and register row and restocks the items.`)) {
    return;
  }
  try {
    await sales.voidSale(invoice);
    ui.error = '';
    scheduleSync();
  } catch (err) {
    ui.error = err.message;
  }
  ctx.refresh();
}

async function removePayment(ctx, invoice, payment) {
  if (invoice.refundedAt || model.creditNotesFor(invoice.id, state.data.invoices).length) {
    ui.error = 'This payment funded a refund. Reconcile the credit note before deleting it.';
    ctx.refresh();
    return;
  }
  if (!confirm('Delete this payment? Its register rows go too.')) return;
  const transactionIds = paymentTransactionIds(payment);
  if (transactionIds.length) {
    for (const id of transactionIds) {
      const tx = state.byId(state.data.transactions, id);
      if (tx) await state.discard('transaction', tx);
    }
  } else {
    // Payments recorded before the link existed: find the row they wrote.
    const mirror = state.data.transactions.find(
      (tx) =>
        !tx.deleted &&
        String(tx.notes || '').startsWith(`${TX_TAG.PAYMENT} Invoice ${invoice.number}`) &&
        tx.date === payment.date &&
        tx.amount === payment.amount,
    );
    if (mirror) await state.discard('transaction', mirror);
  }
  await state.discard('payment', payment);
  scheduleSync();
  ctx.refresh();
}

async function applyCredit(ctx, invoice) {
  ui.error = '';
  ui.message = '';
  try {
    const applied = await sales.applyAccountCredit(invoice);
    ui.message = `${fmtMoney(applied, currencyOf(invoice))} account credit applied to ${invoice.number}.`;
    scheduleSync();
  } catch (err) {
    ui.error = err.message;
  }
  ctx.refresh();
}

async function setStatus(ctx, invoice, status) {
  if (status === 'sent' && invoice.clientId) {
    const contact = state.byId(state.data.clients, invoice.clientId);
    const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
    const due = Math.max(totals.due, 0);
    // A draft is not counted yet; re-sending a live invoice replaces its own due.
    const counted = !['draft', 'void'].includes(invoice.status);
    const limit = model.creditCheck(contact, state.data, {
      total: due,
      replaces: counted ? due : 0,
    });
    if (!limit.fits) {
      ui.error = `Account paused: ${contact.name} would go over the approved credit limit of ${fmtMoney(
        limit.limit,
        currencyOf(invoice),
      )}.`;
      ctx.refresh();
      return;
    }
  }
  // A void after a refund would leave the credit note and refund row behind.
  if (
    status === 'void' &&
    (model.refundState(invoice, state.data.invoiceLines).any || invoice.refundedAt)
  ) {
    ui.error = 'This invoice has a refund and a credit note — it cannot be voided.';
    ctx.refresh();
    return;
  }
  await state.commit(
    'invoice',
    {
      ...invoice,
      status,
      sentOn: status === 'sent' ? invoice.sentOn || todayISO() : invoice.sentOn,
    },
    'update',
  );
  // A refusal belongs to the status that raised it. Once the invoice moves on,
  // leaving "still a draft" on screen describes a document that no longer is.
  ui.error = '';
  ui.message = '';
  ui.paymentError = '';
  scheduleSync();
  ctx.refresh();
}

async function remove(ctx, invoice) {
  if (model.refundState(invoice, state.data.invoiceLines).any || invoice.refundedAt) {
    ui.error = 'This invoice has a refund and a credit note — it cannot be deleted.';
    ctx.refresh();
    return;
  }
  if (!confirm(`Delete invoice ${invoice.number}? Its lines go too; recorded payments stay.`)) return;
  // A quote that became this invoice must not stay "Invoiced" pointing at a
  // row that no longer exists, or it can never be converted again.
  for (const estimate of state.data.estimates.filter((row) => row.invoiceId === invoice.id)) {
    await state.commit('estimate', { ...estimate, status: 'accepted', invoiceId: null }, 'update');
  }
  for (const line of state.data.invoiceLines.filter((row) => row.invoiceId === invoice.id)) {
    await state.discard('invoiceLine', line);
  }
  await state.discard('invoice', invoice);
  ui.openId = null;
  scheduleSync();
  ctx.refresh();
}

function printSheet() {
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
  // A drill-down link from the chart opens this invoice straight away.
  if (id && state.data.invoices.some((row) => row.id === id && !row.deleted)) {
    ui.draft = null;
    ui.openId = id;
  }
}

export function commands(ctx) {
  return [
    {
      label: 'Invoice',
      items: [
        { label: 'New invoice', run: () => newDraft(ctx) },
        { label: 'New estimate', run: () => ctx.navigate('estimates?new=1') },
        { label: 'New bill', run: () => ctx.navigate('bills?new=1') },
      ],
    },
    {
      label: 'Show',
      items: [
        { label: 'All invoices', run: () => { ui.filter = 'all'; ctx.refresh(); } },
        { label: 'Unpaid', run: () => { ui.filter = 'sent'; ctx.refresh(); } },
        { label: 'Overdue', run: () => { ui.filter = 'overdue'; ctx.refresh(); } },
        { label: 'Drafts', run: () => { ui.filter = 'draft'; ctx.refresh(); } },
        { label: 'Paid', run: () => { ui.filter = 'paid'; ctx.refresh(); } },
      ],
    },
    {
      label: 'Records',
      items: [
        { label: 'Contacts & projects', run: () => ctx.navigate('business') },
        { label: 'Estimates', run: () => ctx.navigate('estimates') },
      ],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

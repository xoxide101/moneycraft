// Scan & match: bring a photographed or PDF vendor invoice, receipt or delivery
// note into the books, match its lines to inventory items, and check an invoice
// against a purchase order before a draft bill or a receipt is posted.
//
// The file is stored with the record it created. A digital PDF carries its own
// text, which is read in this browser as a starting point for the lines; a photo
// (or a PDF that is only a picture) is proof, and its figures are the ones
// confirmed here. Moneycraft never posts a total it guessed from pixels.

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
import * as purchasing from '../purchasing.js';
import * as scandocs from '../scandocs.js';
import { pdfTextFromFile } from '../pdftext.js';
import { attachmentProblem, attachFile, duplicateAttachmentFor } from '../attachments.js';
import { fileFingerprint } from '../fingerprint.js';
import { billPaymentEntries, receiptMatchCandidates } from '../payments.js';
import { scheduleSync } from '../sync.js';
import { getBusiness } from '../config.js';
import { banner, button, card, chip, field, input, pageHead, select, table } from '../ui.js';

const MODES = [
  { value: 'invoice', label: 'Vendor invoice' },
  { value: 'receipt', label: 'Receipt (already paid)' },
  { value: 'delivery', label: 'Delivery note / packing slip' },
];

const ui = {
  mode: 'invoice',
  file: null,
  preview: '',
  vendorId: '',
  poId: '',
  number: '',
  issueDate: '',
  dueDate: '',
  taxPct: '0',
  notes: '',
  lines: [],
  quantities: {},
  location: 'Main',
  accountId: '',
  method: 'card',
  stockIn: true,
  stockLocation: 'Main',
  categoryId: '',
  matchTransactionId: '',
  fingerprint: null,
  fingerprintBusy: false,
  duplicate: null,
  documentTotal: null,
  text: '',
  textNote: '',
  textBusy: false,
  saving: false,
  preparing: false,
  error: '',
  notice: '',
  ready: false,
};

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function sizeText(bytes) {
  const value = Number(bytes) || 0;
  return value < 1024 * 1024 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function isPdf(file) {
  return Boolean(file) && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''));
}

function revokePreview() {
  if (ui.preview) URL.revokeObjectURL(ui.preview);
  ui.preview = '';
}

function blankLine() {
  return { key: uid(), description: '', quantity: 100, unitPrice: 0, productId: null, taxBp: null };
}

function poById(id = ui.poId) {
  return state.data.purchaseOrders.find((po) => po.id === id && !po.deleted) || null;
}

function linesFor(po) {
  return po ? purchasing.poLines(po.id, state.data.purchaseOrderLines) : [];
}

function linesFromPo(po) {
  const rows = linesFor(po);
  return rows.length
    ? rows.map((line) => ({
        key: uid(),
        description: line.description || '',
        quantity: Number(line.quantity) || 0,
        unitPrice: Number(line.unitCost) || 0,
        productId: line.productId || null,
        taxBp: line.taxBp ?? null,
      }))
    : [blankLine()];
}

function reset({ keepDelivery = false } = {}) {
  revokePreview();
  ui.file = null;
  ui.error = '';
  ui.number = state.nextBillNumber();
  ui.issueDate = todayISO();
  ui.dueDate = addDays(ui.issueDate, 30);
  ui.taxPct = '0';
  ui.notes = '';
  ui.lines = [blankLine()];
  ui.text = '';
  ui.textNote = '';
  ui.textBusy = false;
  ui.accountId = state.data.accounts[0]?.id || '';
  ui.categoryId = '';
  ui.method = 'card';
  ui.stockIn = true;
  ui.stockLocation = 'Main';
  ui.matchTransactionId = '';
  ui.fingerprint = null;
  ui.fingerprintBusy = false;
  ui.duplicate = null;
  ui.documentTotal = null;
  ui.location = 'Main';
  if (!keepDelivery) ui.poId = '';
  ui.quantities = Object.fromEntries(linesFor(poById()).map((line) => [line.id, 0]));
}

function vendors() {
  return state.data.clients
    .filter((client) => !client.deleted && client.kind !== 'customer')
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function vendorOptions() {
  return [
    { value: '', label: 'Choose a vendor' },
    ...vendors().map((client) => ({ value: client.id, label: client.name })),
  ];
}

function poOptions() {
  return [
    { value: '', label: 'No purchase order' },
    ...state.data.purchaseOrders
      .filter((po) => !po.deleted && po.status !== 'cancelled')
      .sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)))
      .map((po) => ({
        value: po.id,
        label: `${po.number} · ${state.clientName(po.clientId) || 'No vendor'} · ${purchasing.poState(po, state.data.purchaseOrderLines).label}`,
      })),
  ];
}

function productList() {
  return state.data.products
    .filter((product) => !product.deleted)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function productOptions() {
  return [
    { value: '', label: 'Not an inventory item' },
    ...productList().map((product) => ({
      value: product.id,
      label: product.sku ? `${product.name} · ${product.sku}` : product.name,
    })),
  ];
}

function accountOptions() {
  return state.data.accounts
    .filter((account) => !account.deleted)
    .map((account) => ({ value: account.id, label: `${account.name} (${account.currency || 'USD'})` }));
}

function checkField(label, checked, onChange, hint) {
  return el(
    'label',
    { class: 'field' },
    el('span', {}, label),
    el('input', { type: 'checkbox', checked: Boolean(checked), onchange: (event) => onChange(event.target.checked) }),
    hint ? el('small', {}, hint) : null,
  );
}

function expenseCategories() {
  return state.data.categories
    .filter((category) => !category.deleted && category.kind === 'expense')
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function categoryOptions() {
  return [
    { value: '', label: 'Choose a category' },
    ...expenseCategories().map((category) => ({ value: category.id, label: category.name })),
  ];
}

function matchedTransaction() {
  if (!ui.matchTransactionId) return null;
  return state.data.transactions.find((row) => row.id === ui.matchTransactionId && !row.deleted) || null;
}

function matchOptions(totals, currency) {
  const rows = receiptMatchCandidates({
    data: state.data,
    accountId: ui.accountId,
    amountCents: totals.total,
    date: ui.issueDate,
  });
  return {
    rows,
    selected: rows.find((row) => row.transaction.id === ui.matchTransactionId)?.transaction || null,
    options: [
      { value: '', label: 'Record a new expense' },
      ...rows.map(({ transaction, daysAway }) => ({
        value: transaction.id,
        label: `${fmtDate(transaction.date)} · ${transaction.payee || 'Bank row'} · ${fmtMoney(
          transaction.amount,
          currency,
        )}${daysAway ? ` · ${daysAway}d away` : ''}`,
      })),
    ],
  };
}

const ATTACHMENT_LABELS = {
  bill: 'bill',
  purchaseOrder: 'purchase order',
  invoice: 'invoice',
  estimate: 'estimate',
  client: 'contact',
  project: 'project',
  transaction: 'register row',
  expense: 'expense',
};

function attachmentWhere(row) {
  if (!row) return 'another record';
  const lists = {
    bill: state.data.bills,
    purchaseOrder: state.data.purchaseOrders,
    invoice: state.data.invoices,
    estimate: state.data.estimates,
    client: state.data.clients,
    project: state.data.projects,
    transaction: state.data.transactions,
  };
  const target = (lists[row.entityType] || []).find((item) => item.id === row.entityId);
  const label = ATTACHMENT_LABELS[row.entityType] || 'record';
  const name = target?.number || target?.name || target?.payee || '';
  return `${label}${name ? ` ${name}` : ''}`;
}

function duplicateBanner() {
  if (!ui.duplicate) return null;
  return banner(
    `This exact file is already attached to ${attachmentWhere(ui.duplicate)}. Recording it again would file the same document twice.`,
    'warn',
  );
}

function duplicateProblem() {
  if (!ui.duplicate) return '';
  return `That document is already attached to ${attachmentWhere(
    ui.duplicate,
  )}. Open that record instead, or choose a different file.`;
}

function totalsBanner(totals, currency) {
  if (ui.mode === 'delivery') return null;
  const gap = scandocs.totalGap(ui.documentTotal, totals.total);
  if (!gap) return null;
  return banner(
    `The document says ${fmtMoney(ui.documentTotal, currency)}, but these lines and tax add up to ${fmtMoney(
      totals.total,
      currency,
    )} — ${fmtMoney(Math.abs(gap), currency)} ${
      gap > 0 ? 'more' : 'less'
    }. Check for a missed line: shipping, discounts and fees are not read as item lines.`,
    'warn',
  );
}

async function prepareImage(file) {
  if (!String(file.type).startsWith('image/')) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) return file;
    const name = `${String(file.name || 'scan').replace(/\.[^.]+$/, '')}.jpg`;
    return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
}

async function pickFile(event, ctx) {
  const original = event.target.files?.[0];
  event.target.value = '';
  if (!original) return;
  const pdf = isPdf(original);
  ui.preparing = true;
  ui.error = '';
  ui.textNote = '';
  ctx.refresh();

  const file = pdf ? original : await prepareImage(original);
  ui.preparing = false;
  const problem = attachmentProblem(file);
  if (problem) {
    ui.error = problem;
    ctx.refresh();
    return;
  }

  revokePreview();
  ui.file = file;
  if (String(file.type).startsWith('image/')) ui.preview = URL.createObjectURL(file);
  ui.documentTotal = null;
  ui.duplicate = null;
  ui.fingerprintBusy = true;
  ctx.refresh();

  try {
    ui.fingerprint = await fileFingerprint(file);
    ui.duplicate = duplicateAttachmentFor(state.data.attachments, ui.fingerprint, {
      data: state.data,
    });
  } catch {
    ui.fingerprint = null;
    ui.duplicate = null;
  }
  ui.fingerprintBusy = false;

  if (pdf) {
    ui.textBusy = true;
    ctx.refresh();
    const result = await pdfTextFromFile(file);
    ui.textBusy = false;
    ui.text = result.text;
    ui.textNote =
      result.note ||
      `Read ${result.text.length.toLocaleString()} characters of text from the PDF. Press “Fill the form from this text”, then check every value.`;
  }
  ui.error = '';
  ctx.refresh();
}

function chooseMode(value, ctx) {
  ui.mode = value;
  ui.error = '';
  ui.matchTransactionId = '';
  ui.documentTotal = null;
  if (value === 'delivery') {
    ui.quantities = Object.fromEntries(linesFor(poById()).map((line) => [line.id, 0]));
  } else if (value === 'receipt') {
    // A receipt is bought outright; the purchase-order check belongs to an
    // invoice or a delivery note.
    ui.poId = '';
    ui.quantities = {};
  } else if (!ui.lines.length) {
    ui.lines = linesFromPo(poById());
  }
  ctx.refresh();
}

function applyRouteParams() {
  const query = String(location.hash.split('?')[1] || '');
  if (!query) return;
  const params = new URLSearchParams(query);
  const po = poById(params.get('po'));
  if (po) {
    ui.poId = po.id;
    ui.vendorId = po.clientId || ui.vendorId;
    ui.taxPct = String(Number(((Number(po.taxBp) || 0) / 100).toFixed(2)));
    ui.mode = params.get('mode') === 'delivery' ? 'delivery' : 'invoice';
    ui.lines = linesFromPo(po);
    ui.quantities = Object.fromEntries(linesFor(po).map((line) => [line.id, 0]));
    ui.notice = '';
    ui.error = '';
  }
  // The PO is now part of the draft, so a repaint must not apply it again and
  // wipe a quantity or line the person has since typed.
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}#/scan`);
  } catch {
    /* the draft is already filled even if the address cannot be tidied */
  }
}

function choosePo(value, ctx) {
  ui.poId = value;
  const po = poById(value);
  if (po) {
    ui.vendorId = po.clientId || ui.vendorId;
    ui.taxPct = String(Number(((Number(po.taxBp) || 0) / 100).toFixed(2)));
    if (ui.mode === 'invoice') ui.lines = linesFromPo(po);
    ui.quantities = Object.fromEntries(linesFor(po).map((line) => [line.id, 0]));
  } else if (ui.mode === 'invoice') {
    ui.lines = [blankLine()];
    ui.quantities = {};
  }
  ctx.refresh();
}

function totals() {
  const lines = ui.lines
    .filter((line) => String(line.description).trim())
    .map((line, index) => ({
      id: line.key,
      billId: 'scan-preview',
      description: line.description,
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      position: index,
      taxBp: line.taxBp,
    }));
  return model.billTotals({ id: 'scan-preview', taxBp: Math.round((Number(ui.taxPct) || 0) * 100) }, lines, []);
}

function currencyFor() {
  if (ui.mode === 'receipt') {
    return state.data.accounts.find((account) => account.id === ui.accountId)?.currency || 'USD';
  }
  return poById()?.currency || state.data.accounts[0]?.currency || 'USD';
}

function documentCard(ctx) {
  const picker = el('input', {
    type: 'file',
    accept: 'image/*,application/pdf',
    capture: 'environment',
    style: { display: 'none' },
    onchange: (event) => pickFile(event, ctx),
  });
  const po = poById();

  return card(
    'Scan a document',
    el(
      'p',
      { class: 'muted' },
      'Photograph the paperwork, or choose its PDF (up to 8 MB). A digital PDF — an Amazon order, a vendor portal invoice, a receipt emailed to you — is read for its text below. The file is kept with whatever this creates; nothing is posted until you confirm it.',
    ),
    el(
      'div',
      { class: 'row-actions' },
      button(ui.file ? 'Replace file' : 'Choose photo or PDF', () => picker.click(), 'ghost'),
      picker,
      ui.preparing
        ? chip('Preparing file…', 'info')
        : ui.file
          ? chip(`${ui.file.name || 'scan'} · ${sizeText(ui.file.size)}`)
          : chip('No file chosen', 'warn'),
      ui.file
        ? button(
            'Remove',
            () => {
              reset({ keepDelivery: ui.mode === 'delivery' });
              ctx.refresh();
            },
            'ghost',
          )
        : null,
    ),
    ui.preview
      ? el('img', {
          src: ui.preview,
          alt: 'Selected document',
          style: { maxWidth: '100%', maxHeight: '240px', borderRadius: '8px', border: '1px solid var(--line)' },
        })
      : null,
    duplicateBanner(),
    el(
      'div',
      { class: 'form-grid' },
      field('Document type', select(MODES, ui.mode, (value) => chooseMode(value, ctx))),
      ui.mode === 'receipt'
        ? field('Paid from', select(accountOptions(), ui.accountId, (value) => { ui.accountId = value; ctx.refresh(); }), 'The expense is posted out of this account.')
        : field('Purchase order', select(poOptions(), ui.poId, (value) => choosePo(value, ctx)), 'Optional for an invoice; required for a delivery note.'),
    ),
    ui.mode === 'receipt' && !ui.accountId
      ? banner('Add an account in Settings first: a receipt is recorded as a paid bill, and that needs an account to take the money from.', 'warn')
      : null,
    ui.mode === 'receipt' && po
      ? banner(`${po.number} is linked as the purchase order for these lines.`, 'info')
      : null,
  );
}

function textCard(ctx) {
  const filled = Boolean(String(ui.text).trim());
  const area = el('textarea', {
    rows: 9,
    spellcheck: false,
    placeholder:
      'Paste the text from an order confirmation, an emailed invoice or a vendor page. On a PDF the text is read automatically.',
    style: {
      width: '100%',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: '12px',
      lineHeight: '1.45',
      resize: 'vertical',
    },
    oninput: (event) => {
      ui.text = event.target.value;
    },
  });
  area.value = ui.text;

  return card(
    'Text from the document',
    el(
      'p',
      { class: 'muted' },
      'A PDF from Amazon, a supplier portal or an emailed receipt carries its own text. Moneycraft reads it here, in this browser, and turns it into suggested lines matched to your inventory items. Copying the text from a web page works the same way. Confirm every line: this is a shortcut, not a guarantee.',
    ),
    ui.textBusy ? chip('Reading the PDF…', 'info') : null,
    ui.textNote ? banner(ui.textNote, 'warn') : null,
    area,
    el(
      'div',
      { class: 'row-actions' },
      button('Fill the form from this text', () => applyText(ctx), 'ghost'),
      filled
        ? button(
            'Clear text',
            () => {
              ui.text = '';
              ui.textNote = '';
              ctx.refresh();
            },
            'ghost',
          )
        : null,
      chip(filled ? `${ui.text.length.toLocaleString()} characters` : 'No text yet'),
      chip(`${productList().length} inventory item${productList().length === 1 ? '' : 's'} to match against`),
    ),
    el(
      'p',
      { class: 'muted' },
      'Only lines and details it can see are filled. Vendor names are matched against your contacts; an unknown vendor is named in the note so you can add it. If the words come out garbled, the PDF uses an embedded font encoding: paste the text from the email instead.',
    ),
  );
}

function linesTable(ctx, currency) {
  const products = productList();
  const options = productOptions();
  return table(
    ['Description', 'Inventory item', 'Qty', 'Unit cost', 'Line total', ''],
    ui.lines.map((line, index) => {
      const suggestion = line.productId ? null : scandocs.bestProduct(line.description, products);
      return [
        input({
          value: line.description,
          placeholder: 'What was supplied',
          oninput: (event) => (line.description = event.target.value),
        }),
        el(
          'div',
          {},
          select(
            options,
            line.productId || '',
            (value) => {
              line.productId = value || null;
              const product = products.find((item) => item.id === value);
              if (product) {
                if (!String(line.description).trim()) line.description = product.name;
                if (!Number(line.unitPrice)) line.unitPrice = Number(product.cost) || 0;
              }
              ctx.refresh();
            },
            { style: { maxWidth: '210px' } },
          ),
          suggestion && suggestion.score >= 0.4
            ? el('small', { class: 'muted' }, `Probably ${suggestion.product.name}`)
            : null,
        ),
        input({
          value: fmtQty(line.quantity),
          inputmode: 'decimal',
          style: { width: '90px' },
          oninput: (event) => (line.quantity = parseQty(event.target.value) ?? 0),
        }),
        input({
          value: (Number(line.unitPrice) / 100).toFixed(2),
          inputmode: 'decimal',
          style: { width: '110px' },
          oninput: (event) => (line.unitPrice = parseMoney(event.target.value) ?? 0),
        }),
        el(
          'span',
          { class: 'num' },
          fmtMoney(Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100), currency),
        ),
        button(
          'Remove',
          () => {
            if (ui.lines.length === 1) ui.lines = [blankLine()];
            else ui.lines.splice(index, 1);
            ctx.refresh();
          },
          'ghost',
        ),
      ];
    }),
  );
}

function linesFooter(ctx, currentTotals, currency) {
  return el(
    'div',
    { class: 'row-actions' },
    button(
      'Add line',
      () => {
        ui.lines.push(blankLine());
        ctx.refresh();
      },
      'ghost',
    ),
    chip(`Subtotal ${fmtMoney(currentTotals.subtotal, currency)}`),
    chip(`Tax ${fmtMoney(currentTotals.tax, currency)}`),
    chip(`Total ${fmtMoney(currentTotals.total, currency)}`, 'info'),
  );
}

function invoiceFields(ctx, po, currentTotals) {
  const currency = currencyFor();
  return el(
    'div',
    {},
    el(
      'div',
      { class: 'form-grid' },
      field('Vendor', select(vendorOptions(), ui.vendorId, (value) => { ui.vendorId = value; ctx.refresh(); })),
      field('Invoice number', input({ value: ui.number, oninput: (event) => (ui.number = event.target.value) })),
      field('Invoice date', input({ type: 'date', value: ui.issueDate, onchange: (event) => (ui.issueDate = event.target.value) })),
      field('Due date', input({ type: 'date', value: ui.dueDate, onchange: (event) => (ui.dueDate = event.target.value) })),
      field('Tax %', input({ value: ui.taxPct, inputmode: 'decimal', oninput: (event) => (ui.taxPct = event.target.value) }), 'Use the rate printed on the invoice.'),
      field('Note', input({ value: ui.notes, placeholder: 'Reference or scanned note', oninput: (event) => (ui.notes = event.target.value) })),
    ),
    linesTable(ctx, currency),
    linesFooter(ctx, currentTotals, currency),
    el('p', { class: 'muted' }, 'Linking a line to an inventory item lets the PO check compare it by item, and puts the item on the bill line for later stock work.'),
  );
}

function receiptFields(ctx, currentTotals) {
  const currency = currencyFor();
  const match = matchOptions(currentTotals, currency);
  return el(
    'div',
    {},
    banner(
      'A receipt is already paid: saving records a paid bill, posts the expense out of the chosen account, and can add matched items to stock.',
      'info',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field('Vendor or shop', select(vendorOptions(), ui.vendorId, (value) => { ui.vendorId = value; ctx.refresh(); })),
      field('Receipt number', input({ value: ui.number, oninput: (event) => (ui.number = event.target.value) }), 'Printed on the receipt; this becomes the bill number.'),
      field('Purchase date', input({ type: 'date', value: ui.issueDate, onchange: (event) => (ui.issueDate = event.target.value) })),
      field('Tax %', input({ value: ui.taxPct, inputmode: 'decimal', oninput: (event) => (ui.taxPct = event.target.value) })),
      field('Paid with', select(
        [
          { value: 'card', label: 'Card' },
          { value: 'cash', label: 'Cash' },
          { value: 'transfer', label: 'Bank transfer' },
        ],
        ui.method,
        (value) => (ui.method = value),
      )),
      field('Note', input({ value: ui.notes, placeholder: 'What it was for', oninput: (event) => (ui.notes = event.target.value) })),
      field(
        'Expense category',
        select(categoryOptions(), ui.categoryId, (value) => {
          ui.categoryId = value;
          ctx.refresh();
        }),
        'The register row is filed here. The first expense category is used when this is blank.',
      ),
      field(
        'Match a bank transaction',
        select(match.options, ui.matchTransactionId, (value) => {
          ui.matchTransactionId = value;
          ctx.refresh();
        }),
        'A register row for the same amount and account is linked instead of recording the expense twice.',
      ),
    ),
    ui.matchTransactionId && !match.selected
      ? banner(
          'That register row no longer matches this amount, account or date. Choose another, or record a new expense.',
          'warn',
        )
      : null,
    linesTable(ctx, currency),
    linesFooter(ctx, currentTotals, currency),
    el(
      'div',
      { class: 'form-grid' },
      checkField(
        'Add matched items to stock',
        ui.stockIn,
        (checked) => {
          ui.stockIn = checked;
          ctx.refresh();
        },
        'One purchase movement per stocked item, and the item cost follows the receipt.',
      ),
      field(
        'Stock location',
        input({ value: ui.stockLocation, placeholder: 'Main', oninput: (event) => (ui.stockLocation = event.target.value) }),
        'Used by the movements and on-hand counts.',
      ),
    ),
    el(
      'p',
      { class: 'muted' },
      'Only lines linked to an inventory item are added to stock. A line that is not stocked — delivery, a service, a one-off — stays on the bill and changes no count.',
    ),
  );
}

function deliveryFields(ctx, po) {
  if (!po) {
    return banner('Choose the purchase order this delivery belongs to. A delivery note cannot be posted without one.', 'warn');
  }
  const active = linesFor(po).filter((line) => purchasing.remainingQuantity(line) > 0);
  if (!active.length) return banner(`${po.number} is fully received; there is nothing left to check in.`, 'info');

  const fill = () => {
    for (const line of active) ui.quantities[line.id] = purchasing.remainingQuantity(line);
    ctx.refresh();
  };

  return el(
    'div',
    {},
    el(
      'div',
      { class: 'form-grid' },
      field('Received on', input({ type: 'date', value: ui.issueDate, onchange: (event) => (ui.issueDate = event.target.value) })),
      field('Location', input({ value: ui.location, placeholder: 'Main', oninput: (event) => (ui.location = event.target.value) }), 'Stock movements and on-hand counts use this location.'),
    ),
    table(
      ['Line', 'Ordered', 'Already received', 'Remaining', 'Receive now'],
      active.map((line) => [
        line.description || '—',
        el('span', { class: 'num' }, fmtQty(line.quantity)),
        el('span', { class: 'num' }, fmtQty(line.quantityReceived)),
        el('span', { class: 'num' }, fmtQty(purchasing.remainingQuantity(line))),
        input({
          value: fmtQty(ui.quantities[line.id] || 0),
          inputmode: 'decimal',
          style: { width: '100px' },
          oninput: (event) => {
            ui.quantities[line.id] = parseQty(event.target.value) ?? 0;
          },
        }),
      ]),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Receive all remaining', fill, 'ghost'),
      String(ui.text).trim()
        ? button('Fill quantities from the text', () => fillQuantities(ctx), 'ghost')
        : null,
      chip('Quantities are this delivery, not the PO total.'),
    ),
  );
}

function fillQuantities(ctx) {
  const po = poById();
  if (!po) {
    ui.error = 'Choose the purchase order first.';
    ctx.refresh();
    return;
  }
  const active = linesFor(po).filter((line) => purchasing.remainingQuantity(line) > 0);
  const matches = scandocs.matchQuantities(ui.text, active, { products: productList() });
  if (!matches.length) {
    ui.error = 'No line in that text matched a line on this purchase order. Enter the quantities by hand.';
    ctx.refresh();
    return;
  }
  let filled = 0;
  for (const match of matches) {
    const line = active.find((row) => row.id === match.id);
    if (!line) continue;
    const quantity = Math.min(Number(match.quantity) || 0, purchasing.remainingQuantity(line));
    if (quantity > 0) {
      ui.quantities[line.id] = quantity;
      filled += 1;
    }
  }
  ui.error = '';
  ui.notice = `Filled ${filled} of ${active.length} line${active.length === 1 ? '' : 's'} from the text${
    filled < active.length ? '; check the rest by hand' : ''
  }. Nothing is posted until you press Post delivery.`;
  ctx.refresh();
}

function formCard(ctx) {
  const po = poById();
  const currentTotals = totals();
  const title =
    ui.mode === 'receipt' ? 'Receipt details' : ui.mode === 'delivery' ? 'Delivery details' : 'Invoice details';
  return card(
    title,
    ui.mode === 'invoice'
      ? invoiceFields(ctx, po, currentTotals)
      : ui.mode === 'receipt'
        ? receiptFields(ctx, currentTotals)
        : deliveryFields(ctx, po),
    totalsBanner(currentTotals, currencyFor()),
    ui.error ? banner(ui.error, 'danger') : null,
    el(
      'div',
      { class: 'row-actions' },
      button(
        ui.saving
          ? 'Saving…'
          : ui.mode === 'invoice'
            ? 'Create draft bill'
            : ui.mode === 'receipt'
              ? 'Record receipt'
              : 'Post delivery',
        () => {
          if (ui.mode === 'invoice') void saveInvoice(ctx);
          else if (ui.mode === 'receipt') void saveReceipt(ctx);
          else void saveDelivery(ctx);
        },
        'primary',
      ),
      button(
        'Clear form',
        () => {
          ui.notice = '';
          reset({ keepDelivery: ui.mode === 'delivery' });
          ctx.refresh();
        },
        'ghost',
      ),
    ),
  );
}

function poCheckCard() {
  if (ui.mode === 'receipt') return null;
  const po = poById();
  if (!po) return null;
  const currency = po.currency || state.data.accounts[0]?.currency || 'USD';

  if (ui.mode === 'delivery') {
    const active = linesFor(po);
    return card(
      'Check against the purchase order',
      el('p', { class: 'muted' }, `What ${po.number} ordered, what has arrived already, and what this delivery would add.`),
      table(
        ['Line', 'Ordered', 'Received', 'Remaining', 'This delivery'],
        active.map((line) => [
          line.description || '—',
          el('span', { class: 'num' }, fmtQty(line.quantity)),
          el('span', { class: 'num' }, fmtQty(line.quantityReceived)),
          el('span', { class: 'num' }, fmtQty(purchasing.remainingQuantity(line))),
          el('span', { class: 'num' }, fmtQty(ui.quantities[line.id] || 0)),
        ]),
      ),
    );
  }

  const tempLines = ui.lines
    .filter((line) => String(line.description).trim())
    .map((line, index) => ({
      id: line.key,
      billId: 'scan-preview',
      description: line.description,
      quantity: Number(line.quantity) || 0,
      unitPrice: Number(line.unitPrice) || 0,
      productId: line.productId || null,
      position: index,
    }));
  const match = purchasing.threeWayMatch({ id: 'scan-preview' }, tempLines, po, state.data.purchaseOrderLines);
  if (!match.rows.length) return null;

  return card(
    'Check against the purchase order',
    banner(
      match.ok
        ? `${po.number} agrees with this scan on every line.`
        : 'Differences are highlighted for review. They do not block creating the draft bill; fix the scan or the PO before paying it.',
      match.ok ? 'info' : 'warn',
    ),
    table(
      ['Line', 'Ordered', 'Received', 'This invoice', 'PO cost', 'Invoice cost', 'Difference', 'Check'],
      match.rows.map((row) => [
        row.description || '—',
        el('span', { class: 'num' }, fmtQty(row.ordered)),
        el('span', { class: 'num' }, fmtQty(row.received)),
        el('span', { class: 'num' }, fmtQty(row.billed)),
        el('span', { class: 'num' }, fmtMoney(row.orderedCost, currency)),
        el('span', { class: 'num' }, fmtMoney(row.billedCost, currency)),
        el('span', { class: `num ${row.priceDifference ? 'amount-neg' : ''}` }, fmtMoney(row.priceDifference, currency)),
        row.issues.length ? chip(row.issues.join(', '), 'warn') : chip('Matches', 'ok'),
      ]),
    ),
    el(
      'div',
      { class: 'row-actions' },
      chip(`Ordered ${fmtQty(match.totals.ordered)}`),
      chip(`Received ${fmtQty(match.totals.received)}`),
      chip(`This invoice ${fmtQty(match.totals.billed)}`),
      chip(`Price difference ${fmtMoney(match.totals.priceDifference, currency)}`, match.totals.priceDifference ? 'warn' : 'ok'),
    ),
  );
}

function applyText(ctx) {
  if (ui.mode === 'delivery') {
    ui.error = 'Text filling is for invoices and receipts. A delivery note is checked line by line against its purchase order.';
    ctx.refresh();
    return;
  }
  const result = scandocs.readDocument(ui.text, { products: productList(), clients: state.data.clients });
  if (!result.lines.length && !result.number && !result.vendorId && !result.issueDate) {
    ui.error = 'No item lines, vendor, number or date were found in that text. Add the lines by hand.';
    ctx.refresh();
    return;
  }

  if (result.lines.length) {
    ui.lines = result.lines.map((line) => ({
      key: uid(),
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      productId: line.productId,
      taxBp: null,
    }));
  }
  if (result.vendorId) ui.vendorId = result.vendorId;
  if (result.number) ui.number = result.number;
  if (result.issueDate) {
    ui.issueDate = result.issueDate;
    if (!result.dueDate) ui.dueDate = addDays(ui.issueDate, 30);
  }
  if (result.dueDate) ui.dueDate = result.dueDate;
  if (result.taxPct !== null && result.taxPct !== undefined) ui.taxPct = String(result.taxPct);
  ui.documentTotal = result.total || null;

  const parts = [];
  if (result.lines.length) parts.push(`${result.lines.length} line${result.lines.length === 1 ? '' : 's'}`);
  if (result.matched) parts.push(`${result.matched} matched to an inventory item`);
  if (result.vendorId) parts.push(`vendor ${state.clientName(result.vendorId)}`);
  if (result.total) parts.push(`total ${fmtMoney(result.total, result.currency || currencyFor())}`);
  ui.notice = parts.length
    ? `Filled ${parts.join(', ')} from the text. Check every value against the document before saving.`
    : 'Filled the document details from the text. Check every value before saving.';
  ui.error =
    result.vendorName && !result.vendorId
      ? `The text names “${result.vendorName}”, which is not in contacts. Add it as a vendor in Contacts, then choose it here.`
      : '';
  ctx.refresh();
}

async function saveInvoice(ctx) {
  if (ui.saving || ui.preparing || ui.textBusy || ui.fingerprintBusy) return;
  const problem = attachmentProblem(ui.file);
  if (problem) {
    ui.error = problem;
    ctx.refresh();
    return;
  }
  const duplicateScan = duplicateProblem();
  if (duplicateScan) {
    ui.error = duplicateScan;
    ctx.refresh();
    return;
  }
  const dateIssue = dateProblem(ui.issueDate, { field: 'Invoice date' });
  if (dateIssue) {
    ui.error = dateIssue;
    ctx.refresh();
    return;
  }
  const taxIssue = percentProblem(ui.taxPct);
  if (taxIssue) {
    ui.error = taxIssue;
    ctx.refresh();
    return;
  }
  if (ui.dueDate && ui.dueDate < ui.issueDate) {
    ui.error = 'The due date cannot be before the invoice date.';
    ctx.refresh();
    return;
  }
  if (!ui.vendorId) {
    ui.error = 'Choose the vendor the invoice is from.';
    ctx.refresh();
    return;
  }
  if (!String(ui.number).trim()) {
    ui.error = 'Enter the invoice number printed on the scan.';
    ctx.refresh();
    return;
  }
  const duplicate = purchasing.duplicateBillFor(state.data.bills, {
    clientId: ui.vendorId,
    number: ui.number,
  });
  if (duplicate) {
    ui.error = `Invoice ${duplicate.number} from ${state.clientName(ui.vendorId) || 'this vendor'} is already recorded as bill ${duplicate.number} (${duplicate.status}). Open Bills to review it.`;
    ctx.refresh();
    return;
  }
  const lines = ui.lines
    .filter((line) => String(line.description).trim())
    .map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      productId: line.productId,
      taxBp: line.taxBp,
    }));
  if (!lines.length) {
    ui.error = 'Add at least one line from the invoice.';
    ctx.refresh();
    return;
  }

  const po = poById();
  ui.saving = true;
  ui.error = '';
  try {
    const plan = purchasing.scannedBillEntries({
      po,
      clientId: ui.vendorId,
      projectId: po?.projectId || null,
      number: String(ui.number).trim(),
      issueDate: ui.issueDate,
      dueDate: ui.dueDate || null,
      currency: po?.currency || state.data.accounts[0]?.currency || 'USD',
      taxBp: Math.round((Number(ui.taxPct) || 0) * 100),
      issuerId: getBusiness().id,
      lines,
      products: state.data.products,
      notes: ui.notes.trim(),
    });
    await state.commitMany(plan.entries);
    let warning = '';
    try {
      await attachFile('bill', plan.bill.id, ui.file, 'Scanned vendor invoice', {
        fingerprint: ui.fingerprint,
      });
    } catch (err) {
      warning = ` The scan could not be attached: ${err.message}`;
    }
    scheduleSync();
    const number = plan.bill.number;
    reset();
    ui.notice = `Draft bill ${number} created${po ? ` against ${po.number}` : ''}. Open Bills to review, edit or mark it open.${warning}`;
  } catch (err) {
    ui.error = `Draft bill not created: ${err.message}`;
  } finally {
    ui.saving = false;
    ctx.refresh();
  }
}

async function saveReceipt(ctx) {
  if (ui.saving || ui.preparing || ui.textBusy || ui.fingerprintBusy) return;
  const problem = attachmentProblem(ui.file);
  if (problem) {
    ui.error = problem;
    ctx.refresh();
    return;
  }
  const duplicateScan = duplicateProblem();
  if (duplicateScan) {
    ui.error = duplicateScan;
    ctx.refresh();
    return;
  }
  const dateIssue = dateProblem(ui.issueDate, { field: 'Purchase date' });
  if (dateIssue) {
    ui.error = dateIssue;
    ctx.refresh();
    return;
  }
  const taxIssue = percentProblem(ui.taxPct);
  if (taxIssue) {
    ui.error = taxIssue;
    ctx.refresh();
    return;
  }
  if (ui.stockIn && !String(ui.stockLocation).trim()) {
    ui.error = 'Name the stock location for the items on this receipt.';
    ctx.refresh();
    return;
  }
  if (!ui.vendorId) {
    ui.error = 'Choose the vendor or shop the receipt is from.';
    ctx.refresh();
    return;
  }
  if (!String(ui.number).trim()) {
    ui.error = 'Enter the receipt number printed on the scan.';
    ctx.refresh();
    return;
  }
  const duplicate = purchasing.duplicateBillFor(state.data.bills, {
    clientId: ui.vendorId,
    number: ui.number,
  });
  if (duplicate) {
    ui.error = `Bill ${duplicate.number} from ${state.clientName(ui.vendorId) || 'this vendor'} is already recorded (${duplicate.status}). Open Bills to review it.`;
    ctx.refresh();
    return;
  }
  const lines = ui.lines
    .filter((line) => String(line.description).trim())
    .map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      productId: line.productId,
      taxBp: line.taxBp,
    }));
  if (!lines.length) {
    ui.error = 'Add at least one line from the receipt.';
    ctx.refresh();
    return;
  }
  const account = state.data.accounts.find((row) => row.id === ui.accountId && !row.deleted);
  if (!account) {
    ui.error = 'Choose the account the money was paid from, so the expense reaches the register.';
    ctx.refresh();
    return;
  }

  const currency = account.currency || 'USD';
  ui.saving = true;
  ui.error = '';
  let number = '';
  try {
    const plan = purchasing.scannedBillEntries({
      status: 'open',
      clientId: ui.vendorId,
      number: String(ui.number).trim(),
      issueDate: ui.issueDate,
      dueDate: ui.issueDate,
      currency,
      taxBp: Math.round((Number(ui.taxPct) || 0) * 100),
      issuerId: getBusiness().id,
      lines,
      products: state.data.products,
      notes: ui.notes.trim() || 'Scanned receipt, paid on the spot',
    });
    const expected = model.billTotals(plan.bill, plan.lines, []);
    if (expected.total <= 0) throw new Error('The lines on this receipt add up to zero.');
    const matched = matchedTransaction();
    if (ui.matchTransactionId && !matched) {
      throw new Error('That bank row is no longer in the register. Choose another, or record a new expense.');
    }
    if (matched) {
      const stillMatches = receiptMatchCandidates({
        data: state.data,
        accountId: account.id,
        amountCents: expected.total,
        date: ui.issueDate,
      }).some((row) => row.transaction.id === matched.id);
      if (!stillMatches) {
        throw new Error('That bank row no longer matches this receipt’s amount, account or date.');
      }
    }
    if (!matched) {
      const funds = model.accountFundsError(account, state.data.transactions, -Math.abs(expected.total), currency);
      if (funds) throw new Error(funds);
    }

    await state.commitMany(plan.entries);
    number = plan.bill.number;

    let warning = '';
    try {
      await attachFile('bill', plan.bill.id, ui.file, 'Scanned receipt', {
        fingerprint: ui.fingerprint,
      });
    } catch (err) {
      warning = ` The scan could not be attached: ${err.message}`;
    }

    const bill = state.byId(state.data.bills, plan.bill.id) || plan.bill;
    const payment = billPaymentEntries({
      bill,
      data: state.data,
      amountCents: expected.total,
      date: matched ? matched.date : ui.issueDate,
      accountId: account.id,
      method: ui.method,
      notes: 'Scanned receipt',
      categoryId: ui.categoryId || null,
      transactionId: matched?.id || null,
    });
    const stock = ui.stockIn
      ? purchasing.receiptStockEntries({
          bill,
          lines: plan.lines,
          products: state.data.products,
          date: ui.issueDate,
          location: ui.stockLocation || 'Main',
        })
      : [];
    await state.commitMany([...payment.entries, ...stock]);
    scheduleSync();

    const stocked = stock.filter((entry) => entry.entity === 'stockMovement').length;
    const skipped = ui.stockIn ? purchasing.stockGaps(plan.lines, state.data.products) : [];
    const parts = [
      `Receipt ${number} recorded: ${fmtMoney(expected.total, currency)} paid from ${account.name}`,
    ];
    if (matched) parts.push(`matched to the register row from ${fmtDate(matched.date)}`);
    if (stocked) parts.push(`${stocked} item${stocked === 1 ? '' : 's'} added to stock`);
    if (skipped.length) {
      parts.push(
        `no stock for ${skipped
          .map((row) => row.description)
          .join(', ')} (the item is deleted or missing)`,
      );
    }
    reset();
    ui.notice = `${parts.join(', ')}.${warning}`;
  } catch (err) {
    ui.error = number
      ? `Bill ${number} was saved as open, but the payment did not post: ${err.message} Open Bills to finish it.`
      : `Receipt not recorded: ${err.message}`;
  } finally {
    ui.saving = false;
    ctx.refresh();
  }
}

async function saveDelivery(ctx) {
  if (ui.saving || ui.preparing || ui.textBusy || ui.fingerprintBusy) return;
  const problem = attachmentProblem(ui.file);
  if (problem) {
    ui.error = problem;
    ctx.refresh();
    return;
  }
  const duplicateScan = duplicateProblem();
  if (duplicateScan) {
    ui.error = duplicateScan;
    ctx.refresh();
    return;
  }
  const dateIssue = dateProblem(ui.issueDate, { field: 'Received date' });
  if (dateIssue) {
    ui.error = dateIssue;
    ctx.refresh();
    return;
  }
  if (!String(ui.location).trim()) {
    ui.error = 'Name the location the goods went to.';
    ctx.refresh();
    return;
  }
  const po = poById();
  if (!po) {
    ui.error = 'Choose the purchase order this delivery belongs to.';
    ctx.refresh();
    return;
  }
  const lines = linesFor(po);
  const posting = lines
    .filter((line) => purchasing.remainingQuantity(line) > 0)
    .map((line) => ({ line, quantity: Number(ui.quantities[line.id]) || 0 }))
    .filter((row) => row.quantity > 0);
  if (!posting.length) {
    ui.error = 'Enter at least one quantity on the delivery note.';
    ctx.refresh();
    return;
  }

  ui.saving = true;
  ui.error = '';
  try {
    const plan = purchasing.receiveEntries(po, lines, posting, {
      date: ui.issueDate,
      location: ui.location,
      products: state.data.products,
    });
    await state.commitMany(plan.entries);
    let warning = '';
    try {
      await attachFile('purchaseOrder', po.id, ui.file, 'Scanned delivery note', {
        fingerprint: ui.fingerprint,
      });
    } catch (err) {
      warning = ` The scan could not be attached: ${err.message}`;
    }
    scheduleSync();
    const message = plan.skippedStock?.length
      ? `${po.number} received${plan.remaining ? ' in part' : ''}. No stock was added for ${plan.skippedStock
          .map((row) => row.description)
          .join(', ')}: the inventory item is deleted or missing.${warning}`
      : `${po.number} received${plan.remaining ? ' in part' : ''}. Stock and item costs updated.${warning}`;
    revokePreview();
    ui.file = null;
    ui.quantities = Object.fromEntries(linesFor(po).map((line) => [line.id, 0]));
    ui.notice = message;
  } catch (err) {
    ui.error = `Delivery not posted: ${err.message}`;
  } finally {
    ui.saving = false;
    ctx.refresh();
  }
}

export function render(root, ctx) {
  if (!ui.ready) {
    ui.ready = true;
    reset();
  }
  if (!ui.issueDate) reset();
  applyRouteParams();

  root.append(pageHead('Scan & match', button('Open bills & POs', () => ctx.navigate('bills'), 'ghost')));
  if (ui.notice) root.append(banner(ui.notice, 'info'));
  root.append(documentCard(ctx));
  root.append(textCard(ctx));
  root.append(formCard(ctx));
  const check = poCheckCard();
  if (check) root.append(check);
  root.append(
    card(
      'How scanning works',
      el(
        'p',
        { class: 'muted' },
        'Use the camera on a phone, or choose a photo or PDF of the paperwork. The file stays with the bill or purchase order it created, in the same attachment store as any other proof. A digital PDF is also read for its text here, which fills suggested lines and matches them to your items; the figures are still the ones you confirm.',
      ),
      el(
        'p',
        { class: 'muted' },
        'An invoice becomes a draft bill; review it in Bills before marking it open or paying it. A receipt becomes a paid bill, posts its expense out of the account you choose, and adds matched items to stock. A delivery note posts a goods receipt against the PO, adds tracked items to stock and updates the PO line counters.',
      ),
      el(
        'p',
        { class: 'muted' },
        'A photo, or a PDF that is only a picture of a page, has no text to read. Those lines are typed or pasted, and the file remains proof of what was received.',
      ),
    ),
  );
}

export function commands(ctx) {
  return [
    {
      label: 'Scan',
      items: [
        {
          label: 'Scan document',
          run: () => {
            ui.notice = '';
            reset();
            ctx.refresh();
          },
        },
        { label: 'Bills & POs', run: () => ctx.navigate('bills') },
      ],
    },
  ];
}

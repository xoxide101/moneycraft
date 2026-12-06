import { download, el, fmtDate, fmtMoney, fmtQty, parseMoney, toCsv, todayISO } from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import { getBusiness } from '../config.js';
import * as sales from '../sales.js';
import * as refunds from '../refunds.js';
import { displayName, findByCode, onHandAt, tillTotals } from '../inventory.js';
import { TX_TAG } from '../codes.js';
import { banner, button, card, chip, emptyMessage, field, input, pageHead, select, table } from '../ui.js';

const ui = {
  search: '',
  group: '',
  cart: [],
  taxRate: 0,
  clientId: '',
  method: 'card',
  accountId: '',
  cash: 0,
  split: false,
  tenders: [],
  roundCash: false,
  message: '',
  error: '',
  receiptId: null,
  eod: false,
  eodDate: '',
  float: 0,
  counted: 0,
  touch: null,
  busy: false,
};

// The contact book only changes when the app reloads its rows, so the option
// list is built once and reused across every repaint of the till.
let customerBook = { rows: null, options: [] };

function customerOptions() {
  if (customerBook.rows === state.data.clients) return customerBook.options;
  customerBook = {
    rows: state.data.clients,
    options: [
      { value: '', label: 'Walk-in' },
      ...state.data.clients
        .filter((contact) => contact.kind !== 'vendor')
        .map((contact) => ({ value: contact.id, label: contact.name })),
    ],
  };
  return customerBook.options;
}

function touchMode() {
  if (ui.touch === null) {
    let saved = false;
    try {
      saved = localStorage.getItem('moneycraft.till.touch') === '1';
    } catch {
      saved = false;
    }
    // A phone or tablet gets the touch layout without being asked.
    const small = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches;
    ui.touch = saved || small;
  }
  return ui.touch;
}

async function setTouch(ctx, on) {
  ui.touch = on;
  try {
    localStorage.setItem('moneycraft.till.touch', on ? '1' : '0');
  } catch {
    /* private mode: the session still works */
  }
  try {
    if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    } else if (!on && document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch {
    /* full screen is a nicety; the layout is the point */
  }
  ctx.refresh();
}

function currency() {
  const account = state.byId(state.data.accounts, ui.accountId) || state.data.accounts[0];
  return account?.currency || 'USD';
}

/** Local wall-clock time for a stored ISO timestamp. */
function timeOf(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(11, 16);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function activeProducts() {
  return state.data.products
    .filter((product) => !product.deleted && product.active !== false)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function groups(products) {
  return [...new Set(products.map((product) => product.group).filter(Boolean))].sort();
}

function productById(id) {
  return state.byId(state.data.products, id);
}

/** Round only the cash the customer handles; the invoice total never changes. */
function roundCashCents(cents) {
  return Math.round((Number(cents) || 0) / 5) * 5;
}

function liveCash(totals) {
  const cash = Number(ui.cash) || 0;
  return ui.roundCash && ui.method === 'cash' && cash >= totals.total ? roundCashCents(cash) : cash;
}

function newTender(total) {
  return {
    id: `tender-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    method: ui.method || 'card',
    accountId: ui.accountId || state.data.accounts[0]?.id || '',
    amount: Math.max(0, Number(total) || 0),
    tendered: 0,
  };
}

function splitAmount(tenders) {
  return tenders.reduce((total, tender) => total + (Number(tender.amount) || 0), 0);
}

function splitChange(tenders) {
  return tenders.reduce((total, tender) => {
    if (tender.method !== 'cash') return total;
    const amount = Number(tender.amount) || 0;
    const received = ui.roundCash
      ? Math.max(amount, roundCashCents(tender.tendered || amount))
      : Number(tender.tendered) || amount;
    return total + Math.max(0, received - amount);
  }, 0);
}

function lineFor(productId) {
  return ui.cart.find((line) => line.productId === productId);
}

function addToCart(product) {
  const line = lineFor(product.id);
  if (line) line.quantity += 1;
  else
    ui.cart.push({
      productId: product.id,
      quantity: 1,
      unitPrice: Number(product.price) || 0,
      taxable: product.taxable !== false,
      taxBp: product.taxBp === null || product.taxBp === undefined ? null : Number(product.taxBp),
    });
  ui.error = '';
}

function changeQuantity(productId, delta) {
  const line = lineFor(productId);
  if (!line) return;
  line.quantity += delta;
  ui.cart = ui.cart.filter((row) => row.quantity > 0);
}

function removeLine(productId) {
  ui.cart = ui.cart.filter((line) => line.productId !== productId);
}

export function render(root, ctx) {
  const products = activeProducts();
  const code = currency();
  const touch = touchMode();
  const view = el('div', { class: `view ${touch ? 'till-touch' : ''}`.trim() });

  if (touch) document.body.dataset.till = 'touch';
  else delete document.body.dataset.till;

  root.append(view);

  if (!state.data.accounts.length) {
    view.append(
      pageHead('Point of sale'),
      card(
        'The till needs an account first',
        banner('Sales are paid into an account. Add a cash or chequing account in Settings, then come back.', 'warn'),
        el('div', { class: 'row-actions' }, el('a', { class: 'btn primary', href: '#/settings' }, 'Open settings')),
      ),
    );
    return;
  }

  view.append(
    pageHead(
      'Point of sale',
      button(ui.eod ? 'Back to the till' : 'End of day', () => {
        ui.eod = !ui.eod;
        ui.eodDate = ui.eodDate || todayISO();
        ui.error = '';
        ctx.refresh();
      }, 'ghost'),
      el('a', { class: 'btn ghost', href: '#/items' }, 'Items'),
      button(touch ? 'Exit touch mode' : 'Touch mode', () => void setTouch(ctx, !touch), 'ghost'),
    ),
  );
  if (ui.error) view.append(banner(ui.error, 'danger'));
  if (ui.message) view.append(banner(ui.message, 'info'));

  if (ui.receiptId) {
    const receipt = receiptCard(ctx, code);
    if (receipt) view.append(receipt);
  }

  if (ui.eod) {
    view.append(eodCard(ctx, code));
    return;
  }

  if (!products.length) {
    view.append(
      card(
        'No items to sell yet',
        emptyMessage(
          'Add what you sell — a SKU, a price and an opening count — and it appears here as a key.',
          'Add an item',
          () => ctx.navigate('items'),
        ),
      ),
    );
    return;
  }

  view.append(
    el(
      'div',
      { class: `pos-layout ${touch ? 'is-touch' : ''}`.trim() },
      productPanel(ctx, products, code),
      cartPanel(ctx, products, code),
    ),
  );

  if (touch) view.append(touchBar(ctx, products, code));
}

/**
 * On a tablet the cart can be below the keys, so the running total and the
 * charge button stay within thumb reach.
 */
function touchBar(ctx, products, code) {
  const totals = tillTotals(ui.cart, Math.round((Number(ui.taxRate) || 0) * 100));
  const chargeButton = button(ui.busy ? 'Charging…' : 'Charge', () => void charge(ctx, code), 'primary');
  chargeButton.disabled = ui.busy;
  return el(
    'div',
    { class: 'till-bar' },
    el(
      'div',
      { class: 'till-bar-total' },
      el('span', {}, `${ui.cart.reduce((count, line) => count + line.quantity, 0)} items`),
      el('strong', {}, fmtMoney(totals.total, code)),
    ),
    chargeButton,
  );
}

/* ---------------------------------------------------------------- keys */

function shownProducts(products) {
  const search = ui.search.trim().toLowerCase();
  return products
    .filter((product) => (ui.group ? product.group === ui.group : true))
    .filter((product) =>
      search
        ? `${product.sku || ''} ${product.barcode || ''} ${product.name || ''} ${product.variantLabel || ''} ${product.group || ''}`
            .toLowerCase()
            .includes(search)
        : true,
    );
}

function productGrid(ctx, products, code) {
  const shown = shownProducts(products);
  if (!shown.length) return emptyMessage('No items match that search.', null);
  return el(
    'div',
    { class: 'pos-grid' },
    ...shown.map((product) => {
      const onHand = product.trackStock === false ? null : onHandAt(product.id, state.data.stockMovements, product.location);
      const soldOut = onHand !== null && onHand <= 0;
      return el(
        'button',
        {
          type: 'button',
          class: `product-key ${soldOut ? 'is-out' : ''}`.trim(),
          title: `${product.sku || ''} ${product.barcode || ''} ${displayName(product, products)}`.trim(),
          onclick: () => {
            addToCart(product);
            ctx.refresh();
          },
        },
        el('span', { class: 'product-name' }, displayName(product, products)),
        el('span', { class: 'product-price' }, fmtMoney(product.price || 0, code)),
        el(
          'span',
          { class: 'product-stock' },
          onHand === null ? 'Service' : soldOut ? 'Out of stock' : `${onHand} on hand`,
        ),
      );
    }),
  );
}

function repaintProductGrid(ctx, products, code) {
  const container = document.getElementById('pos-product-grid');
  if (container) container.replaceChildren(productGrid(ctx, products, code));
}

function productPanel(ctx, products, code) {
  const groupList = groups(products);
  return el(
    'div',
    { class: 'pos-products' },
    el(
      'div',
      { class: 'toolbar' },
      field(
        'Find',
        input({
          value: ui.search,
          placeholder: 'Name, SKU or barcode',
          oninput: (event) => {
            ui.search = event.target.value;
            // Repaint only the keys so a barcode scanner keeps its focus.
            repaintProductGrid(ctx, products, code);
          },
          onkeydown: (event) => {
            if (event.key !== 'Enter') return;
            const product = findByCode(products, event.target.value);
            if (!product) return;
            event.preventDefault();
            addToCart(product);
            ui.search = '';
            ctx.refresh();
          },
        }),
      ),
      field(
        'Group',
        select(
          [{ value: '', label: 'All groups' }, ...groupList.map((group) => ({ value: group, label: group }))],
          ui.group,
          (value) => {
            ui.group = value;
            ctx.refresh();
          },
        ),
      ),
    ),
    el('div', { id: 'pos-product-grid' }, productGrid(ctx, products, code)),
  );
}

/* ---------------------------------------------------------------- cart */

function depositLine(clientId, code) {
  if (!clientId) return null;
  const projectIds = new Set(
    state.data.projects.filter((project) => project.clientId === clientId && !project.deleted).map((project) => project.id),
  );
  const deposits = state.data.payments.filter(
    (payment) =>
      !payment.deleted &&
      payment.projectId &&
      projectIds.has(payment.projectId) &&
      !payment.invoiceId &&
      Number(payment.amount) > 0,
  );
  if (!deposits.length) return null;
  const total = deposits.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  return el(
    'p',
    { class: 'muted' },
    `${fmtMoney(total, code)} of project deposits is already on this customer’s account. Apply it from the project or invoice, not as a second till payment.`,
  );
}

function cartPanel(ctx, products, code) {
  const taxBp = Math.round((Number(ui.taxRate) || 0) * 100);
  const totals = tillTotals(ui.cart, taxBp);
  const chargeButton = button(ui.busy ? 'Charging…' : 'Charge & receipt', () => void charge(ctx, code), 'primary');
  chargeButton.disabled = ui.busy;

  if (ui.split && !ui.tenders.length) ui.tenders = [newTender(totals.total)];
  const applied = ui.split ? splitAmount(ui.tenders) : 0;
  const remaining = totals.total - applied;
  const singleCash = liveCash(totals);
  const singleChange = ui.method === 'cash' ? Math.max(0, singleCash - totals.total) : 0;
  const singleShort = ui.method === 'cash' && singleCash < totals.total;
  const splitHandled = ui.split ? splitChange(ui.tenders) : singleChange;

  const tenderEditor = (tender, index) => {
    const amount = Number(tender.amount) || 0;
    const received = ui.roundCash && tender.method === 'cash'
      ? Math.max(amount, roundCashCents(tender.tendered))
      : Number(tender.tendered) || 0;
    const change = tender.method === 'cash' ? Math.max(0, received - amount) : 0;
    return el(
      'div',
      { class: 'tender-row', style: { display: 'grid', gap: '6px', gridTemplateColumns: '1fr 1fr' } },
      field(
        `Method ${index + 1}`,
        select(
          [
            { value: 'card', label: 'Card' },
            { value: 'cash', label: 'Cash' },
            { value: 'transfer', label: 'Bank transfer' },
            { value: 'other', label: 'Other' },
          ],
          tender.method,
          (value) => {
            tender.method = value;
            if (value === 'cash' && !tender.tendered) tender.tendered = amount;
            ctx.refresh();
          },
        ),
      ),
      field(
        'Into account',
        select(
          state.data.accounts.map((account) => ({ value: account.id, label: account.name })),
          tender.accountId || state.data.accounts[0]?.id || '',
          (value) => (tender.accountId = value),
        ),
      ),
      field(
        'Amount',
        input({
          value: amount ? (amount / 100).toFixed(2) : '',
          placeholder: '0.00',
          inputmode: 'decimal',
          oninput: (event) => {
            tender.amount = parseMoney(event.target.value) || 0;
            ctx.refresh();
          },
        }),
        code,
      ),
      tender.method === 'cash'
        ? field(
            'Cash received',
            el(
              'div',
              {},
              input({
                value: tender.tendered ? (tender.tendered / 100).toFixed(2) : '',
                placeholder: '0.00',
                inputmode: 'decimal',
                oninput: (event) => {
                  tender.tendered = parseMoney(event.target.value) || 0;
                  ctx.refresh();
                },
              }),
              tenderCashKeys(tender, ctx, code),
            ),
            `Change ${fmtMoney(change, code)}`,
          )
        : null,
      el(
        'div',
        { class: 'row-actions' },
        ui.tenders.length > 1
          ? button('Remove', () => {
              ui.tenders = ui.tenders.filter((row) => row.id !== tender.id);
              ctx.refresh();
            }, 'ghost')
          : null,
      ),
    );
  };

  return el(
    'div',
    { class: 'pos-cart' },
    card(
      'This sale',
      ui.cart.length
        ? table(
            ['Item', 'Qty', 'Price', 'Total', ''],
            ui.cart.map((line) => {
              const product = productById(line.productId);
              return [
                el(
                  'div',
                  {},
                  el('strong', {}, displayName(product, state.data.products)),
                  product?.sku ? el('div', { class: 'muted' }, product.sku) : null,
                ),
                el(
                  'div',
                  { class: 'qty-stepper' },
                  el('button', { type: 'button', class: 'icon-btn', title: 'One fewer', onclick: () => { changeQuantity(line.productId, -1); ctx.refresh(); } }, '−'),
                  el('span', {}, String(line.quantity)),
                  el('button', { type: 'button', class: 'icon-btn', title: 'One more', onclick: () => { changeQuantity(line.productId, 1); ctx.refresh(); } }, '+'),
                ),
                el('span', { class: 'num' }, fmtMoney(line.unitPrice, code)),
                el('span', { class: 'num' }, fmtMoney(line.unitPrice * line.quantity, code)),
                el('button', { type: 'button', class: 'icon-btn', title: 'Remove', onclick: () => { removeLine(line.productId); ctx.refresh(); } }, '✕'),
              ];
            }),
          )
        : el('p', { class: 'muted' }, 'Tap a key to start the sale.'),

      el(
        'div',
        { class: 'pos-totals' },
        el('div', {}, el('span', {}, 'Subtotal'), el('span', { class: 'num' }, fmtMoney(totals.subtotal, code))),
        el(
          'div',
          {},
          el('span', {}, 'Tax'),
          el(
            'span',
            { class: 'pos-tax' },
            el('input', {
              type: 'text',
              inputmode: 'decimal',
              value: ui.taxRate ? String(ui.taxRate) : '',
              placeholder: '0',
              oninput: (event) => {
                ui.taxRate = parseFloat(event.target.value) || 0;
                ctx.refresh();
              },
            }),
            '% ',
            el('span', { class: 'num' }, fmtMoney(totals.tax, code)),
          ),
        ),
        el('div', { class: 'grand' }, el('span', {}, 'Total'), el('span', { class: 'num' }, fmtMoney(totals.total, code))),
      ),

      el(
        'div',
        { class: 'toolbar' },
        button(ui.split ? 'Single payment' : 'Split payment', () => {
          ui.split = !ui.split;
          ui.tenders = ui.split ? [newTender(totals.total)] : [];
          ui.error = '';
          ctx.refresh();
        }, 'ghost'),
        field(
          'Cash rounding',
          select(
            [
              { value: 'off', label: 'No rounding' },
              { value: 'on', label: 'Round cash to 5¢' },
            ],
            ui.roundCash ? 'on' : 'off',
            (value) => {
              ui.roundCash = value === 'on';
              ctx.refresh();
            },
          ),
          'Only the cash tender changes; the invoice total does not.',
        ),
      ),

      ui.split
        ? el(
            'div',
            { class: 'form-grid' },
            field(
              'Customer (optional)',
              select(
                customerOptions(),
                ui.clientId,
                (value) => (ui.clientId = value),
              ),
            ),
            ...ui.tenders.map(tenderEditor),
            el(
              'div',
              { class: 'row-actions' },
              button('Add tender', () => {
                ui.tenders.push(newTender(Math.max(0, remaining)));
                ctx.refresh();
              }, 'ghost'),
              button('Clear tenders', () => {
                ui.tenders = [newTender(totals.total)];
                ctx.refresh();
              }, 'ghost'),
            ),
          )
        : el(
            'div',
            { class: 'form-grid' },
            field(
              'Payment',
              select(
                [
                  { value: 'card', label: 'Card' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'transfer', label: 'Bank transfer' },
                ],
                ui.method,
                (value) => {
                  ui.method = value;
                  ctx.refresh();
                },
              ),
            ),
            field(
              'Into account',
              select(
                state.data.accounts.map((account) => ({ value: account.id, label: account.name })),
                ui.accountId || state.data.accounts[0]?.id || '',
                (value) => (ui.accountId = value),
              ),
            ),
            field(
              'Customer (optional)',
              select(
                customerOptions(),
                ui.clientId,
                (value) => (ui.clientId = value),
              ),
            ),
            ui.method === 'cash'
              ? field(
                  'Cash received',
                  input({
                    value: singleCash ? (singleCash / 100).toFixed(2) : '',
                    placeholder: '0.00',
                    inputmode: 'decimal',
                    oninput: (event) => {
                      ui.cash = parseMoney(event.target.value) || 0;
                      ctx.refresh();
                    },
                  }),
                  `Change ${fmtMoney(singleChange, code)}`,
                )
              : null,
            ui.method === 'cash' ? cashKeys(ctx, totals, code) : null,
          ),

      depositLine(ui.clientId, code),
      ui.split && remaining > 0
        ? banner(`Tenders are ${fmtMoney(remaining, code)} short of the total.`, 'warn')
        : null,
      ui.split && remaining < 0
        ? banner(`Tenders are ${fmtMoney(-remaining, code)} over the total; the last row will be reduced.`, 'warn')
        : null,
      !ui.split && singleShort
        ? banner(`Cash received is ${fmtMoney(totals.total - singleCash, code)} short of the total.`, 'warn')
        : null,
      ui.split
        ? el(
            'p',
            { class: 'muted' },
            `Remaining ${fmtMoney(Math.max(0, remaining), code)} · change ${fmtMoney(splitHandled, code)}`,
          )
        : null,
      !ui.split && splitHandled
        ? el('p', { class: 'muted' }, `Change due ${fmtMoney(splitHandled, code)}.`)
        : null,
      el(
        'div',
        { class: 'row-actions' },
        ui.cart.length
          ? button('Clear sale', () => {
              ui.cart = [];
              ui.cash = 0;
              ui.tenders = [];
              ui.error = '';
              ctx.refresh();
            }, 'ghost')
          : null,
        chargeButton,
      ),
    ),
  );
}

/**
 * Quick cash keys: the common notes, the exact total and a clear. The text
 * field stays there for anything else.
 */
function tenderCashKeys(tender, ctx, code) {
  const set = (cents) => {
    tender.tendered = Math.max(0, Math.round(Number(cents) || 0));
    ctx.refresh();
  };
  return el(
    'div',
    { class: 'cash-keys' },
    button('Exact', () => {
      const amount = Number(tender.amount) || 0;
      set(ui.roundCash ? Math.max(amount, roundCashCents(amount)) : amount);
    }, 'ghost'),
    ...[500, 1000, 2000, 5000].map((cents) =>
      button(`+${fmtMoney(cents, code)}`, () => set((Number(tender.tendered) || 0) + cents), 'ghost'),
    ),
    button('Clear', () => set(0), 'ghost'),
  );
}

function cashKeys(ctx, totals, code) {
  const add = (cents) => {
    ui.cash = Math.max(0, (Number(ui.cash) || 0) + cents);
    ctx.refresh();
  };
  return el(
    'div',
    { class: 'cash-keys' },
    button('Exact', () => {
      ui.cash = ui.roundCash ? roundCashCents(totals.total) : totals.total;
      ctx.refresh();
    }, 'ghost'),
    ...[500, 1000, 2000, 5000].map((cents) =>
      button(`+${fmtMoney(cents, code)}`, () => add(cents), 'ghost'),
    ),
    button('Clear', () => {
      ui.cash = 0;
      ctx.refresh();
    }, 'ghost'),
  );
}

/* --------------------------------------------------------------- charge */

async function charge(ctx, code) {
  if (ui.busy) return;
  if (!ui.cart.length) {
    ui.error = 'The sale is empty.';
    ctx.refresh();
    return;
  }

  ui.busy = true;
  try {
    // Validation, numbering and the row-by-row write with rollback all live in
    // sales.chargeSale, so this view only owns the form and the receipt.
    const totals = tillTotals(ui.cart, Math.round((Number(ui.taxRate) || 0) * 100));
    const result = await sales.chargeSale({
      cart: ui.cart,
      taxBp: Math.round((Number(ui.taxRate) || 0) * 100),
      method: ui.method,
      accountId: ui.accountId,
      clientId: ui.clientId,
      issuerId: getBusiness().id,
      roundCash: ui.roundCash,
      ...(ui.split
        ? {
            tenders: ui.tenders.map((tender) => ({
              method: tender.method,
              accountId: tender.accountId,
              amount: tender.amount,
              tendered: tender.method === 'cash' ? tender.tendered || tender.amount : 0,
            })),
          }
        : { cash: liveCash(totals) }),
    });

    ui.cart = [];
    ui.cash = 0;
    ui.tenders = [];
    ui.clientId = '';
    ui.error = '';
    ui.receiptId = result.invoice.id;
    ui.message = `${result.number} charged: ${fmtMoney(result.totals.total, code)}${
      result.change ? `, change ${fmtMoney(result.change, code)}` : ''
    }. Stock updated.`;
    scheduleSync();
  } catch (err) {
    ui.error = `The sale was not completed (${err.message}). Nothing was kept.`;
  } finally {
    ui.busy = false;
    ctx.refresh();
  }
}

async function voidReceipt(ctx, invoice) {
  if (!confirm(`Void ${invoice.number}? This removes its payment and register row and puts the items back in stock.`)) {
    return;
  }
  try {
    const result = await sales.voidSale(invoice);
    ui.message = `${invoice.number} voided — ${result.payments} payment(s) removed, ${result.restocked} item line(s) restocked.`;
    ui.error = '';
    scheduleSync();
  } catch (err) {
    ui.error = err.message;
  }
  ctx.refresh();
}

/* -------------------------------------------------------------- receipt */

function receiptData(invoiceId) {
  const invoice = state.byId(state.data.invoices, invoiceId);
  if (!invoice) return null;
  const lines = model.invoiceLinesFor(invoiceId, state.data.invoiceLines);
  const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
  const payments = state.data.payments
    .filter((row) => row.invoiceId === invoiceId && !row.deleted)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const payment = payments[0] || null;
  // New payments store the change; older rows are read back from the note.
  const change = payments.reduce((total, row) => {
    const stored = row.changeCents;
    if (stored !== null && stored !== undefined) return total + (Number(stored) || 0);
    const match = /change (?:\$|€|£)?([\d.,]+)/.exec(row.notes || '');
    return total + (match ? Math.round(Number(match[1].replace(/,/g, '')) * 100) : 0);
  }, 0);
  const refund = model.refundState(invoice, state.data.invoiceLines);
  const refunded = model.refundedCents(invoice, state.data.transactions);
  return { invoice, lines, totals, payments, payment, change, refund, refunded };
}

function receiptCard(ctx, code) {
  const data = receiptData(ui.receiptId);
  if (!data) {
    ui.receiptId = null;
    return null;
  }
  const { invoice, refund } = data;
  const client = state.byId(state.data.clients, invoice.clientId);
  const closed = invoice.status === 'void' || Boolean(invoice.refundedAt);
  const text = receiptText(data, code);
  const mailto = `mailto:${encodeURIComponent(client?.email || '')}?subject=${encodeURIComponent(
    `Receipt ${invoice.number}`,
  )}&body=${encodeURIComponent(text)}`;

  return el(
    'div',
    { class: 'receipt-wrap' },
    card(
    `Receipt ${invoice.number}`,
    el(
      'div',
      { class: 'row-actions no-print' },
      button('Print receipt', () => {
        document.body.dataset.print = 'receipt';
        const cleanup = () => {
          delete document.body.dataset.print;
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        window.print();
        setTimeout(cleanup, 1200);
      }, 'primary'),
      el('a', { class: 'btn ghost', href: mailto }, 'Email receipt'),
      button('Download .txt', () => download(`receipt-${invoice.number}.txt`, text, 'text/plain'), 'ghost'),
      closed || refund.complete
        ? null
        : button('Refund items', () => {
            refunds.toggle(invoice);
            ctx.refresh();
          }, 'ghost'),
      closed || refund.any
        ? null
        : button('Void sale', () => void voidReceipt(ctx, invoice), 'danger'),
      button('New sale', () => {
        ui.receiptId = null;
        ui.message = '';
        ctx.refresh();
      }, 'ghost'),
    ),
    !closed && refunds.isOpen(invoice)
      ? refunds.editor(ctx, invoice, code, (text) => {
          ui.message = text;
        })
      : null,
    receiptSheet(data, code),
    ),
  );
}

function receiptSheet({ invoice, lines, totals, payments, change, refund, refunded }, code) {
  const business = getBusiness();
  return el(
    'section',
    { class: 'receipt-sheet' },
    el('h3', {}, business.name || 'Your business'),
    business.address ? el('div', {}, business.address) : null,
    business.phone ? el('div', {}, business.phone) : null,
    business.website ? el('div', {}, business.website) : null,
    el('hr'),
    el('div', { class: 'receipt-meta' }, el('strong', {}, `Receipt ${invoice.number}`), el('span', {}, fmtDate(invoice.issueDate))),
    invoice.refundedAt
      ? el('div', { class: 'receipt-refund' }, `Refunded ${fmtDate(invoice.refundedAt)}`)
      : refund.any
        ? el('div', { class: 'receipt-refund' }, `Part refunded · ${fmtMoney(refunded, code)}`)
        : null,
    el(
      'table',
      {},
      el('tbody', {}, ...lines.map((line) => el(
        'tr',
        {},
        el(
          'td',
          {},
          `${line.quantity / 100} × ${line.description}${
            line.refundedQuantity ? ` (${fmtQty(line.refundedQuantity)} returned)` : ''
          }`,
        ),
        el('td', { style: { textAlign: 'right' } }, fmtMoney(Math.round((line.quantity * line.unitPrice) / 100), code)),
      ))),
    ),
    el(
      'div',
      { class: 'receipt-totals' },
      el('div', {}, el('span', {}, 'Subtotal'), el('span', {}, fmtMoney(totals.subtotal, code))),
      totals.tax ? el('div', {}, el('span', {}, `Tax ${invoice.taxBp / 100}%`), el('span', {}, fmtMoney(totals.tax, code))) : null,
      el('div', { class: 'grand' }, el('span', {}, 'Total'), el('span', {}, fmtMoney(totals.total, code))),
      payments.length
        ? payments.map((payment) => el(
            'div',
            {},
            el('span', {}, `Paid · ${payment.method}`),
            el('span', {}, fmtMoney(payment.amount, code)),
          ))
        : el('div', {}, el('span', {}, 'Paid by'), el('span', {}, '—')),
      change
        ? el(
            'div',
            {},
            el(
              'span',
              {},
              payments.some((payment) => /\brounded\b/.test(payment.notes || ''))
                ? 'Cash rounding / change'
                : 'Change',
            ),
            el('span', {}, fmtMoney(change, code)),
          )
        : null,
    ),
    el('p', { class: 'receipt-thanks' }, 'Thank you.'),
  );
}

function receiptText({ invoice, lines, totals, payments, change, refund, refunded }, code) {
  const business = getBusiness();
  const width = 44;
  const line = (left, right) => `${String(left).slice(0, width - 12).padEnd(width - 12)}${String(right).padStart(12)}`;
  const rule = '-'.repeat(width);
  return [
    business.name || 'Receipt',
    business.address || '',
    business.phone || '',
    rule,
    `Receipt ${invoice.number}`,
    String(invoice.issueDate || invoice.createdAt).slice(0, 10),
    invoice.refundedAt
      ? `REFUNDED ${invoice.refundedAt}`
      : refund.any
        ? `PART REFUNDED ${(refunded / 100).toFixed(2)}`
        : '',
    rule,
    ...lines.map((row) => line(`${row.quantity / 100} x ${row.description}`, (Math.round((row.quantity * row.unitPrice) / 100) / 100).toFixed(2))),
    rule,
    line('Subtotal', (totals.subtotal / 100).toFixed(2)),
    totals.tax ? line(`Tax ${invoice.taxBp / 100}%`, (totals.tax / 100).toFixed(2)) : '',
    line('TOTAL', (totals.total / 100).toFixed(2)),
    ...(payments.length
      ? payments.map((payment) => line(`Paid (${payment.method})`, (payment.amount / 100).toFixed(2)))
      : []),
    change
      ? line(
          payments.some((payment) => /\brounded\b/.test(payment.notes || ''))
            ? 'Cash rounding / change'
            : 'Change',
          (change / 100).toFixed(2),
        )
      : '',
    rule,
    'Thank you.',
  ]
    .filter((row) => row !== '')
    .join('\n');
}

/* ----------------------------------------------------------------- EOD */

function eodCard(ctx, code) {
  const date = ui.eodDate || todayISO();
  const report = model.registerDay(
    state.data.invoices,
    state.data.invoiceLines,
    state.data.payments,
    state.data.stockMovements,
    date,
  );
  // Refunds are posted on the day they are paid out, not the sale's day. Only
  // cash refunds move the drawer; card refunds never entered it.
  let cashRefunds = 0;
  const refundTag = `${TX_TAG.REFUND} Invoice `;
  for (const tx of state.data.transactions) {
    if (tx.deleted || String(tx.date).slice(0, 10) !== date) continue;
    if (!String(tx.notes || '').startsWith(refundTag)) continue;
    // The tag is followed by " · CN-… — reason", so take the first segment.
    const number = String(tx.notes)
      .slice(refundTag.length)
      .split(' · ')[0]
      .trim();
    const invoice = state.data.invoices.find((row) => row.number === number && !row.deleted);
    const payment = invoice && state.data.payments.find((row) => row.invoiceId === invoice.id && !row.deleted);
    if (payment?.method === 'cash') cashRefunds += Math.abs(Number(tx.amount) || 0);
  }
  const expected = (Number(ui.float) || 0) + report.cash - cashRefunds;
  const variance = (Number(ui.counted) || 0) - expected;
  const countedEntered = Boolean(ui.counted);

  return el(
    'div',
    { class: 'view' },
    card(
      `End of day · ${fmtDate(date)}`,
      el(
        'div',
        { class: 'toolbar no-print' },
        field('Day', el('input', {
          type: 'date',
          value: date,
          onchange: (event) => {
            ui.eodDate = event.target.value || todayISO();
            ui.counted = 0;
            ctx.refresh();
          },
        })),
        el('span', { class: 'spacer' }),
        button('Export sales CSV', () => exportDay(report, date), 'ghost'),
        button('Print Z-report', () => {
          document.body.dataset.print = 'report';
          const cleanup = () => {
            delete document.body.dataset.print;
            window.removeEventListener('afterprint', cleanup);
          };
          window.addEventListener('afterprint', cleanup);
          window.print();
          setTimeout(cleanup, 1200);
        }, 'primary'),
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        eodKpi('Sales', fmtMoney(report.total, code), `${report.count} sales`),
        eodKpi('Tax collected', fmtMoney(report.tax, code), 'included in sales'),
        eodKpi('Cost of goods', fmtMoney(report.cogs, code), 'from stock sold'),
        eodKpi('Gross profit', fmtMoney(report.profit, code), 'sales − tax − cost', report.profit >= 0 ? 'ok' : 'danger'),
      ),
      el(
        'div',
        { class: 'grid cols-2' },
        el(
          'div',
          {},
          el('h3', {}, 'Takings by method'),
          Object.keys(report.byMethod).length
            ? table(
                ['Method', 'Amount'],
                Object.entries(report.byMethod).map(([method, amount]) => [method, el('span', { class: 'num' }, fmtMoney(amount, code))]),
              )
            : el('p', { class: 'muted' }, 'No sales were recorded on this day.'),
        ),
        el(
          'div',
          {},
          el('h3', {}, 'Cash drawer'),
          el(
            'div',
            { class: 'form-grid' },
            field('Opening float', input({
              value: ui.float ? (ui.float / 100).toFixed(2) : '',
              placeholder: '0.00',
              inputmode: 'decimal',
              oninput: (event) => {
                ui.float = parseMoney(event.target.value) || 0;
                ctx.refresh();
              },
            }), code),
            field('Counted cash', input({
              value: ui.counted ? (ui.counted / 100).toFixed(2) : '',
              placeholder: '0.00',
              inputmode: 'decimal',
              oninput: (event) => {
                ui.counted = parseMoney(event.target.value) || 0;
                ctx.refresh();
              },
            }), code),
          ),
          el(
            'div',
            { class: 'pos-totals' },
            cashRefunds
              ? el(
                  'div',
                  {},
                  el('span', {}, 'Cash refunds'),
                  el('span', { class: 'num amount-neg' }, fmtMoney(-cashRefunds, code)),
                )
              : null,
            el('div', {}, el('span', {}, 'Expected in drawer'), el('span', { class: 'num' }, fmtMoney(expected, code))),
            el(
              'div',
              { class: 'grand' },
              el('span', {}, 'Over / short'),
              el(
                'span',
                { class: `num ${variance < 0 ? 'amount-neg' : variance > 0 ? 'amount-pos' : ''}` },
                countedEntered ? fmtMoney(variance, code) : '—',
              ),
            ),
          ),
        ),
      ),
    ),
    card(
      'Sales today',
      report.sales.length
        ? table(
            ['Time', 'Receipt', 'Items', 'Method', 'Total', ''],
            report.sales.map((row) => [
              timeOf(row.invoice.createdAt),
              row.invoice.number,
              String(
                model
                  .invoiceLinesFor(row.invoice.id, state.data.invoiceLines)
                  .reduce((count, line) => count + line.quantity / 100, 0),
              ),
              state.data.payments
                .filter((payment) => payment.invoiceId === row.invoice.id && !payment.deleted)
                .map((payment) => payment.method)
                .join(' + ') || '—',
              el('span', { class: 'num' }, fmtMoney(row.totals.total, code)),
              button('Receipt', () => {
                ui.receiptId = row.invoice.id;
                ui.eod = false;
                ctx.refresh();
              }, 'ghost'),
            ]),
          )
        : el('p', { class: 'muted' }, 'Nothing sold on this day yet.'),
    ),
  );
}

function eodKpi(label, value, note, tone = '') {
  return el(
    'div',
    { class: `kpi ${tone}` },
    el('span', { class: 'kpi-label' }, label),
    el('strong', { class: 'kpi-value' }, value),
    el('span', { class: 'kpi-note' }, note),
  );
}

function exportDay(report, date) {
  const rows = [
    ['date', 'time', 'receipt', 'method', 'subtotal', 'tax', 'total', 'paid'],
    ...report.sales.map((row) => [
      date,
      timeOf(row.invoice.createdAt),
      row.invoice.number,
      state.data.payments
        .filter((payment) => payment.invoiceId === row.invoice.id && !payment.deleted)
        .map((payment) => payment.method)
        .join(' + ') || '',
      (row.totals.subtotal / 100).toFixed(2),
      (row.totals.tax / 100).toFixed(2),
      (row.totals.total / 100).toFixed(2),
      (row.paid / 100).toFixed(2),
    ]),
    ['', '', '', 'TOTAL', (report.subtotal / 100).toFixed(2), (report.tax / 100).toFixed(2), (report.total / 100).toFixed(2), ''],
    ['', '', '', 'cost of goods', (report.cogs / 100).toFixed(2), '', '', ''],
    ['', '', '', 'gross profit', (report.profit / 100).toFixed(2), '', '', ''],
  ];
  download(`moneycraft-till-${date}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

/* ---------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Till',
      items: [
        {
          label: 'End of day',
          run: () => {
            ui.eod = !ui.eod;
            ui.eodDate = ui.eodDate || todayISO();
            ctx.refresh();
          },
        },
        { label: 'Items', run: () => ctx.navigate('items') },
      ],
    },
    {
      label: 'Sale',
      items: [
        {
          label: 'Clear sale',
          run: () => {
            ui.cart = [];
            ui.cash = 0;
            ui.error = '';
            ctx.refresh();
          },
        },
      ],
    },
  ];
}

import { dateProblem, download, el, fmtDate, fmtMoney, parseMoney, taxBpFieldProblem, toCsv, todayISO, uid } from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import {
  DEFAULT_LOCATION,
  displayName,
  locations,
  normalizeLocation,
  onHandAt,
  reorderSuggestions,
} from '../inventory.js';
import { banner, button, card, chip, emptyMessage, field, input, pageHead, select, table } from '../ui.js';

// Counts are whole units; money fields are the only ones that use cents.
function parseCount(input, allowNegative = false) {
  const value = Number(String(input ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(value)) return 0;
  const whole = Math.round(value);
  return allowNegative ? whole : Math.max(0, whole);
}

/** An item always reads as something: a missing name must never print "null". */
function productLabel(product) {
  const name = String(product?.name || '').trim() || 'Unnamed item';
  return `${product?.sku || '—'} · ${name}`;
}

const ui = {
  query: '',
  draft: null,
  stock: null,
  stockProductId: '',
  location: '',
  stocktake: null,
  error: '',
  notice: '',
  routeQuery: '',
};

/** New item, or a copy of one so typing never edits the saved row. */
function draftFor(product) {
  return {
    id: product?.id || null,
    sku: product?.sku || '',
    name: product?.name || '',
    barcode: product?.barcode || '',
    group: product?.group || '',
    variantOf: product?.variantOf || '',
    variantLabel: product?.variantLabel || '',
    location: normalizeLocation(product?.location),
    taxBp: product?.taxBp ?? null,
    price: product?.price || 0,
    cost: product?.cost || 0,
    incomeCategoryId: product?.incomeCategoryId || '',
    expenseCategoryId: product?.expenseCategoryId || '',
    opening: 0,
    reorderLevel: product?.reorderLevel || 0,
    taxable: product?.taxable !== false,
    trackStock: product?.trackStock !== false,
    active: product?.active !== false,
    notes: product?.notes || '',
    rev: product?.rev ?? 0,
    createdAt: product?.createdAt || null,
  };
}

export function render(root, ctx) {
  applyRouteParams();
  const currency = state.data.accounts[0]?.currency || 'USD';
  const products = state.data.products.filter((product) => !product.deleted);
  const allLocations = locations(products, state.data.stockMovements);
  const stockAt = (product) =>
    product.trackStock === false ? null : onHandAt(product.id, state.data.stockMovements, ui.location);
  const stockCost = products.reduce((total, product) => {
    const onHand = stockAt(product);
    return total + (onHand === null ? 0 : Math.max(onHand, 0) * (Number(product.cost) || 0));
  }, 0);
  const stockRetail = products.reduce((total, product) => {
    const onHand = stockAt(product);
    return total + (onHand === null ? 0 : Math.max(onHand, 0) * (Number(product.price) || 0));
  }, 0);
  const low = products.filter((product) => {
    const onHand = stockAt(product);
    return (
      product.active !== false &&
      onHand !== null &&
      onHand <= (Number(product.reorderLevel) || 0)
    );
  });
  const suggestions = reorderSuggestions(products, state.data.stockMovements, {
    location: ui.location,
  });

  root.append(
    pageHead(
      'Items',
      button('New item', () => {
        ui.draft = draftFor(null);
        ui.stock = null;
        ui.error = '';
        ctx.refresh();
      }, 'primary'),
      button('Export CSV', () => exportCsv(), 'ghost'),
    ),
  );
  if (ui.error) root.append(banner(ui.error, 'danger'));
  if (ui.notice) root.append(banner(ui.notice, 'info'));

  root.append(
    el(
      'div',
      { class: 'grid cols-4' },
      stat('Items', String(products.filter((product) => product.active !== false).length), 'active'),
      stat('Stock at cost', fmtMoney(stockCost, currency), ui.location ? `${ui.location} shelves` : 'all locations'),
      stat('Stock at retail', fmtMoney(stockRetail, currency), 'at the charge price'),
      stat(
        'Low stock',
        String(low.length),
        'at or under the reorder level',
        low.length ? 'warn' : '',
      ),
    ),
  );

  if (ui.draft) root.append(productForm(ctx, currency));
  if (ui.stock) root.append(stockForm(ctx, currency));
  if (ui.stocktake) root.append(stocktakeCard(ctx));

  root.append(
    card(
      'Stock list',
      el(
        'div',
        { class: 'toolbar' },
        field(
          'Search',
          input({
            value: ui.query,
            placeholder: 'SKU, barcode, name or group',
            oninput: (event) => {
              ui.query = event.target.value;
              renderListOnly(ctx, currency);
            },
          }),
        ),
        field(
          'Location',
          select(
            [
              { value: '', label: 'All locations' },
              ...allLocations.map((name) => ({ value: name, label: name })),
            ],
            ui.location,
            (value) => {
              ui.location = value;
              ctx.refresh();
            },
          ),
        ),
        button(
          ui.stocktake ? 'Cancel stocktake' : 'Start stocktake',
          () => {
            if (ui.stocktake) {
              ui.stocktake = null;
            } else {
              const location = normalizeLocation(ui.location || DEFAULT_LOCATION);
              const counts = {};
              for (const product of products) {
                if (product.trackStock === false) continue;
                counts[product.id] = onHandAt(product.id, state.data.stockMovements, location);
              }
              ui.stocktake = { location, counts, summary: null };
            }
            ctx.refresh();
          },
          'ghost',
        ),
      ),
      el('div', { id: 'items-list' }, listTable(ctx, currency)),
    ),
  );

  // The reorder card is null when nothing needs reordering, and appending null
  // would print the word "null" into the page.
  const reorder = reorderCard(suggestions, currency);
  if (reorder) root.append(reorder);
  root.append(movementsCard(currency));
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

function filtered() {
  const search = ui.query.trim().toLowerCase();
  return state.data.products
    .filter((product) => !product.deleted)
    .filter((product) =>
      search
        ? `${product.sku || ''} ${product.barcode || ''} ${product.name || ''} ${product.variantLabel || ''} ${product.group || ''}`
            .toLowerCase()
            .includes(search)
        : true,
    )
    .sort(
      (a, b) =>
        String(a.group || '').localeCompare(String(b.group || '')) ||
        String(a.name || '').localeCompare(String(b.name || '')),
    );
}

function listTable(ctx, currency) {
  const rows = filtered();
  if (!rows.length) {
    return emptyMessage(
      ui.query ? 'No items match that search.' : 'No items yet — add what you sell and the till picks it up.',
      'Add an item',
      () => {
        ui.draft = draftFor(null);
        ui.error = '';
        ctx.refresh();
      },
    );
  }

  return table(
    ['SKU', 'Item', 'Location', 'Group', 'On hand', 'Reorder at', 'Cost', 'Price', 'Margin', 'Value', ''],
    rows.map((product) => {
      const onHand = product.trackStock === false ? null : onHandAt(product.id, state.data.stockMovements, ui.location);
      const low = onHand !== null && onHand <= (Number(product.reorderLevel) || 0);
      const margin = model.productMargin(product);
      return [
        product.sku || '—',
        el(
          'div',
          {},
          el('strong', {}, displayName(product, state.data.products)),
          product.barcode ? el('div', { class: 'muted' }, product.barcode) : null,
          product.active === false ? el('div', { class: 'muted' }, 'Archived') : null,
        ),
        normalizeLocation(product.location),
        product.group || '—',
        onHand === null
          ? el('span', { class: 'muted' }, 'Not tracked')
          : el('span', { class: `num ${low ? 'amount-neg' : ''}` }, String(onHand)),
        product.trackStock === false ? '—' : String(product.reorderLevel || 0),
        el('span', { class: 'num' }, fmtMoney(product.cost || 0, currency)),
        el('span', { class: 'num' }, fmtMoney(product.price || 0, currency)),
        margin === null ? '—' : `${Math.round(margin * 100)}%`,
        onHand === null
          ? '—'
          : el('span', { class: 'num' }, fmtMoney(Math.max(onHand, 0) * (Number(product.cost) || 0), currency)),
        el(
          'div',
          { class: 'row-actions' },
          button('Edit', () => {
            ui.draft = draftFor(product);
            ui.error = '';
            ctx.refresh();
          }, 'ghost'),
          button('Stock', () => {
            ui.stock = {
              productId: product.id,
              reason: 'purchase',
              quantity: 0,
              unitCost: product.cost || 0,
              location: normalizeLocation(product.location),
              date: todayISO(),
              notes: '',
            };
            ui.error = '';
            ctx.refresh();
          }, 'ghost'),
        ),
      ];
    }),
  );
}

function renderListOnly(ctx, currency) {
  const container = document.getElementById('items-list');
  if (container) container.replaceChildren(listTable(ctx, currency));
}

function productForm(ctx, currency) {
  const draft = ui.draft;
  const isNew = !draft.id;

  const save = async () => {
    if (!draft.sku.trim() || !draft.name.trim()) {
      ui.error = 'An item needs a SKU and a name.';
      ctx.refresh();
      return;
    }
    const taxIssue = taxBpFieldProblem(draft.taxBp, { field: 'Tax override %' });
    if (taxIssue) {
      ui.error = taxIssue;
      ctx.refresh();
      return;
    }
    const now = new Date().toISOString();
    const product = {
      id: draft.id || uid(),
      sku: draft.sku.trim(),
      name: draft.name.trim(),
      barcode: String(draft.barcode || '').trim(),
      group: draft.group.trim(),
      variantOf: draft.variantOf || null,
      variantLabel: String(draft.variantLabel || '').trim(),
      location: normalizeLocation(draft.location),
      taxBp: draft.taxBp === '' || draft.taxBp === null ? null : Math.max(0, Math.round(Number(draft.taxBp) || 0)),
      price: Math.max(0, Math.round(draft.price || 0)),
      cost: Math.max(0, Math.round(draft.cost || 0)),
      incomeCategoryId: draft.incomeCategoryId || null,
      expenseCategoryId: draft.expenseCategoryId || null,
      reorderLevel: Math.max(0, Math.round(draft.reorderLevel || 0)),
      taxable: draft.taxable,
      trackStock: draft.trackStock,
      active: draft.active,
      notes: draft.notes,
      rev: draft.rev ?? 0,
      createdAt: draft.createdAt || now,
    };
    await state.commit('product', product, isNew ? 'create' : 'update');

    // The opening count is a movement like any other, so on-hand stays derived.
    const opening = Math.max(0, Math.round(draft.opening || 0));
    if (isNew && product.trackStock && opening > 0) {
      await state.commit(
        'stockMovement',
        {
          id: uid(),
          productId: product.id,
          quantity: opening,
          reason: 'opening',
          unitCost: product.cost,
          refId: '',
          location: product.location,
          date: todayISO(),
          notes: 'Opening count',
          rev: 0,
          createdAt: now,
        },
        'create',
      );
    }

    ui.draft = null;
    ui.error = '';
    ui.notice = `${String(product.name || 'Item')} saved.`;
    scheduleSync();
    ctx.refresh();
  };

  const parentOptions = [
    { value: '', label: 'Not a variant' },
    ...state.data.products
      .filter((product) => !product.deleted && product.id !== draft.id)
      .map((product) => ({ value: product.id, label: productLabel(product) })),
  ];
  const accountOptions = (kind) => [
    {
      value: '',
      label: kind === 'income' ? 'Uncoded — till default' : 'Uncoded — first expense account',
    },
    ...state.data.categories
      .filter((category) => !category.deleted && category.kind === kind)
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
      .map((category) => ({
        value: category.id,
        label: category.code ? `${category.code} · ${category.name}` : category.name,
      })),
  ];

  return card(
    isNew ? 'New item' : `Edit ${draft.name || 'item'}`,
    el(
      'div',
      { class: 'form-grid' },
      field('SKU / product ID', input({ value: draft.sku, placeholder: 'SKU-001', oninput: (e) => (draft.sku = e.target.value) })),
      field('Name', input({ value: draft.name, placeholder: 'What it is', oninput: (e) => (draft.name = e.target.value) })),
      field('Barcode', input({ value: draft.barcode, placeholder: 'Scan or type a barcode', oninput: (e) => (draft.barcode = e.target.value) }), 'Pressing Enter with this code at the till adds the item'),
      field('Group', input({ value: draft.group, placeholder: 'Drinks, parts…', oninput: (e) => (draft.group = e.target.value) })),
      field('Variant of', select(parentOptions, draft.variantOf || '', (value) => (draft.variantOf = value))),
      field('Variant label', input({ value: draft.variantLabel, placeholder: 'Large, red, 2-pack…', oninput: (e) => (draft.variantLabel = e.target.value) })),
      field(
        'Default location',
        el(
          'div',
          {},
          input({ value: draft.location, placeholder: 'Main', list: 'item-locations', oninput: (e) => (draft.location = e.target.value) }),
          el('datalist', { id: 'item-locations' }, ...locations(state.data.products, state.data.stockMovements).map((name) => el('option', { value: name }))),
        ),
      ),
      field(
        'Default income account',
        select(
          accountOptions('income'),
          draft.incomeCategoryId || '',
          (value) => (draft.incomeCategoryId = value),
        ),
        'A sale of this item posts here, so two items can land on two ledgers',
      ),
      field(
        'Default expense account',
        select(
          accountOptions('expense'),
          draft.expenseCategoryId || '',
          (value) => (draft.expenseCategoryId = value),
        ),
        'A purchase of this item posts here',
      ),
      field(
        'Tax override %',
        input({
          value: draft.taxBp === null || draft.taxBp === undefined ? '' : (Number(draft.taxBp) / 100).toFixed(2),
          placeholder: 'Use till tax',
          inputmode: 'decimal',
          oninput: (e) => {
            const raw = String(e.target.value).trim();
            draft.taxBp = raw === '' ? null : Math.round((Number(raw.replace(',', '.')) || 0) * 100);
          },
        }),
        'Blank uses the till/document rate',
      ),
      field(
        'Charge price',
        input({
          value: draft.price ? (draft.price / 100).toFixed(2) : '',
          placeholder: '0.00',
          inputmode: 'decimal',
          oninput: (e) => (draft.price = parseMoney(e.target.value) || 0),
        }),
        currency,
      ),
      field(
        'Unit cost',
        input({
          value: draft.cost ? (draft.cost / 100).toFixed(2) : '',
          placeholder: '0.00',
          inputmode: 'decimal',
          oninput: (e) => (draft.cost = parseMoney(e.target.value) || 0),
        }),
        'Used for the margin and cost of goods sold',
      ),
      isNew
        ? field(
            'Opening stock',
            input({
              value: draft.opening === null || draft.opening === undefined ? '' : String(draft.opening),
              placeholder: '0',
              inputmode: 'numeric',
              oninput: (e) => (draft.opening = parseCount(e.target.value)),
            }),
            'What is on the shelf now',
          )
        : null,
      field(
        'Reorder at',
        input({
          value:
            draft.reorderLevel === null || draft.reorderLevel === undefined
              ? ''
              : String(draft.reorderLevel),
          placeholder: '0',
          inputmode: 'numeric',
          oninput: (e) => (draft.reorderLevel = parseCount(e.target.value)),
        }),
        'Flag the item at or under this count',
      ),
      field('Taxable', select([{ value: 'yes', label: 'Tax applies' }, { value: 'no', label: 'Tax exempt' }], draft.taxable ? 'yes' : 'no', (value) => (draft.taxable = value === 'yes'))),
      field('Stock', select([{ value: 'yes', label: 'Track stock' }, { value: 'no', label: 'Service, no stock' }], draft.trackStock ? 'yes' : 'no', (value) => (draft.trackStock = value === 'yes'))),
      field('State', select([{ value: 'yes', label: 'Active' }, { value: 'no', label: 'Archived' }], draft.active ? 'yes' : 'no', (value) => (draft.active = value === 'yes'))),
      field('Notes', input({ value: draft.notes, placeholder: 'Optional', oninput: (e) => (draft.notes = e.target.value) }), null),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Cancel', () => {
        ui.draft = null;
        ui.error = '';
        ctx.refresh();
      }, 'ghost'),
      button(isNew ? 'Add item' : 'Save item', save, 'primary'),
    ),
  );
}

function stockForm(ctx, currency) {
  const draft = ui.stock;
  const product = state.byId(state.data.products, draft.productId);

  const save = async () => {
    const quantity = Math.round(Number(draft.quantity) || 0);
    if (!draft.productId || !product) {
      ui.error = 'Choose the item you are receiving.';
      ctx.refresh();
      return;
    }
    if (!quantity) {
      ui.error = 'Enter a quantity above or below zero.';
      ctx.refresh();
      return;
    }
    const dateIssue = dateProblem(draft.date, { field: 'Date' });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }

    const now = new Date().toISOString();
    const unitCost = Math.max(0, Math.round(draft.unitCost || 0));
    await state.commit(
      'stockMovement',
      {
        id: uid(),
        productId: draft.productId,
        quantity,
        reason: draft.reason,
        unitCost,
        refId: '',
        location: normalizeLocation(draft.location),
        date: draft.date,
        notes: draft.notes,
        rev: 0,
        createdAt: now,
      },
      'create',
    );

    // A purchase at a new price updates the item's cost, so the next sale's
    // cost of goods sold follows the latest price paid.
    if (draft.reason === 'purchase' && unitCost > 0) {
      await state.commit('product', { ...product, cost: unitCost }, 'update');
    }

    ui.stock = null;
    ui.error = '';
    ui.notice = `${quantity > 0 ? 'Received' : 'Removed'} ${Math.abs(quantity)} × ${String(
      product.name || 'item',
    )}.`;
    scheduleSync();
    ctx.refresh();
  };

  return card(
    'Receive or adjust stock',
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Item',
        select(
          state.data.products
            .filter((row) => !row.deleted)
            .map((row) => ({ value: row.id, label: productLabel(row) })),
          draft.productId,
          (value) => {
            draft.productId = value;
            draft.unitCost = state.byId(state.data.products, value)?.cost || 0;
            ctx.refresh();
          },
        ),
      ),
      field(
        'Reason',
        select(
          [
            { value: 'purchase', label: 'Purchase (stock in)' },
            { value: 'adjustment', label: 'Adjustment / count' },
            { value: 'return', label: 'Customer return' },
          ],
          draft.reason,
          (value) => (draft.reason = value),
        ),
      ),
      field(
        'Quantity',
        input({
          value: draft.quantity ? String(draft.quantity) : '',
          placeholder: 'e.g. 24 or -2',
          inputmode: 'numeric',
          oninput: (e) => (draft.quantity = parseCount(e.target.value, true)),
        }),
        'Positive comes in, negative goes out',
      ),
      field(
        'Unit cost',
        input({
          value: draft.unitCost ? (draft.unitCost / 100).toFixed(2) : '',
          placeholder: '0.00',
          inputmode: 'decimal',
          oninput: (e) => (draft.unitCost = parseMoney(e.target.value) || 0),
        }),
        currency,
      ),
      field(
        'Location',
        el(
          'div',
          {},
          input({ value: draft.location, placeholder: 'Main', list: 'movement-locations', oninput: (e) => (draft.location = e.target.value) }),
          el('datalist', { id: 'movement-locations' }, ...locations(state.data.products, state.data.stockMovements).map((name) => el('option', { value: name }))),
        ),
      ),
      field('Date', el('input', { type: 'date', value: draft.date, onchange: (e) => (draft.date = e.target.value) })),
      field('Note', input({ value: draft.notes, placeholder: 'Supplier, invoice…', oninput: (e) => (draft.notes = e.target.value) }), null),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Cancel', () => {
        ui.stock = null;
        ui.error = '';
        ctx.refresh();
      }, 'ghost'),
      button('Post movement', save, 'primary'),
    ),
  );
}

function stocktakeCard(ctx) {
  const stateTake = ui.stocktake;
  const rows = state.data.products.filter(
    (product) => !product.deleted && product.trackStock !== false,
  );
  const post = async () => {
    const summary = { changed: 0, added: 0, removed: 0 };
    for (const product of rows) {
      const counted = Math.max(0, Math.round(Number(stateTake.counts[product.id]) || 0));
      const onHand = onHandAt(product.id, state.data.stockMovements, stateTake.location);
      const difference = counted - onHand;
      if (!difference) continue;
      await state.commit(
        'stockMovement',
        {
          id: uid(),
          productId: product.id,
          quantity: difference,
          reason: 'adjustment',
          unitCost: Number(product.cost) || 0,
          refId: '',
          location: stateTake.location,
          date: todayISO(),
          notes: `Stocktake ${stateTake.location}`,
          rev: 0,
          createdAt: new Date().toISOString(),
        },
        'create',
      );
      summary.changed += 1;
      if (difference > 0) summary.added += difference;
      else summary.removed += Math.abs(difference);
      stateTake.counts[product.id] = counted;
    }
    stateTake.summary = summary;
    ui.notice = summary.changed
      ? `Stocktake posted: ${summary.changed} item(s), +${summary.added} / -${summary.removed}.`
      : 'Stocktake posted: every count already matched.';
    scheduleSync();
    ctx.refresh();
  };

  return card(
    `Stocktake · ${stateTake.location}`,
    el(
      'p',
      { class: 'muted' },
      'Count what is physically on the shelf. Posting writes one adjustment movement per difference; nothing changes until you post.',
    ),
    rows.length
      ? table(
          ['SKU', 'Item', 'Expected', 'Counted'],
          rows.map((product) => [
            product.sku || '—',
            displayName(product, state.data.products),
            el(
              'span',
              { class: 'num' },
              String(onHandAt(product.id, state.data.stockMovements, stateTake.location)),
            ),
            el('span', { class: 'num' }, input({
              type: 'number',
              min: 0,
              value: String(stateTake.counts[product.id] ?? 0),
              oninput: (event) => {
                stateTake.counts[product.id] = Math.max(0, Math.round(Number(event.target.value) || 0));
              },
            })),
          ]),
        )
      : el('p', { class: 'muted' }, 'No tracked items at this location.'),
    stateTake.summary
      ? banner(
          `Posted ${stateTake.summary.changed} change(s): +${stateTake.summary.added} in, -${stateTake.summary.removed} out.`,
          'info',
        )
      : null,
    el(
      'div',
      { class: 'row-actions' },
      button('Post stocktake', post, 'primary'),
      button('Cancel', () => {
        ui.stocktake = null;
        ctx.refresh();
      }, 'ghost'),
    ),
  );
}

function reorderCard(suggestions, currency) {
  if (!suggestions.length) return null;
  return card(
    'Reorder suggestions',
    el(
      'p',
      { class: 'muted' },
      'Based on the last 30 days of sales, a 14-day lead time and each item’s reorder level. Adjust counts after a stocktake.',
    ),
    table(
      ['SKU', 'Item', 'On hand', 'Sold 30d', 'Suggested'],
      suggestions.map((row) => [
        row.product.sku || '—',
        displayName(row.product, state.data.products),
        el('span', { class: 'num' }, String(row.onHand)),
        el('span', { class: 'num' }, String(row.sold)),
        el('strong', { class: 'num' }, String(row.suggested)),
      ]),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Export reorder CSV', () => {
        const data = [
          ['sku', 'name', 'location', 'on_hand', 'sold_30d', 'suggested_order'],
          ...suggestions.map((row) => [
            row.product.sku || '',
            row.product.name || '',
            normalizeLocation(row.product.location),
            String(row.onHand),
            String(row.sold),
            String(row.suggested),
          ]),
        ];
        download(`moneycraft-reorder-${todayISO()}.csv`, toCsv(data), 'text/csv;charset=utf-8');
      }, 'ghost'),
    ),
  );
}

function movementsCard(currency) {
  const rows = state.data.stockMovements
    .filter((movement) => !movement.deleted)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 25);

  return card(
    'Recent stock movements',
    rows.length
              ? table(
          ['Date', 'Item', 'Location', 'Reason', 'Qty', 'Unit cost', 'Value', 'Note'],
          rows.map((movement) => {
            const product = state.byId(state.data.products, movement.productId);
            return [
              fmtDate(movement.date),
              product ? productLabel(product) : 'Deleted item',
              normalizeLocation(movement.location),
              movement.reason,
              el(
                'span',
                { class: `num ${movement.quantity > 0 ? 'amount-pos' : 'amount-neg'}` },
                `${movement.quantity > 0 ? '+' : ''}${movement.quantity}`,
              ),
              el('span', { class: 'num' }, fmtMoney(movement.unitCost || 0, currency)),
              el('span', { class: 'num' }, fmtMoney(Math.abs(movement.quantity) * (Number(movement.unitCost) || 0), currency)),
              movement.refId ? chip('Sale', 'info') : movement.notes || '—',
            ];
          }),
        )
      : el('p', { class: 'muted' }, 'No stock has moved yet. Receiving an item or selling it at the till writes the first row.'),
  );
}

function exportCsv() {
  const rows = [
    ['sku', 'barcode', 'name', 'variant_of', 'variant_label', 'location', 'group', 'on_hand', 'reorder_level', 'unit_cost', 'price', 'stock_value', 'retail_value'],
    ...filtered().map((product) => {
      const onHand = product.trackStock === false ? '' : onHandAt(product.id, state.data.stockMovements, ui.location);
      const parent = product.variantOf
        ? state.byId(state.data.products, product.variantOf)
        : null;
      return [
        product.sku || '',
        product.barcode || '',
        product.name || '',
        parent?.sku || '',
        product.variantLabel || '',
        normalizeLocation(product.location),
        product.group || '',
        onHand,
        product.reorderLevel || 0,
        (Number(product.cost) / 100).toFixed(2),
        (Number(product.price) / 100).toFixed(2),
        onHand === '' ? '' : (Math.max(onHand, 0) * (Number(product.cost) || 0) / 100).toFixed(2),
        onHand === '' ? '' : (Math.max(onHand, 0) * (Number(product.price) || 0) / 100).toFixed(2),
      ];
    }),
  ];
  download(`moneycraft-items-${todayISO()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

function applyRouteParams() {
  const query = String(location.hash.split('?')[1] || '');
  if (!query || query === ui.routeQuery) return;
  ui.routeQuery = query;
  if (new URLSearchParams(query).get('new') === '1') {
    ui.draft = draftFor(null);
    ui.stock = null;
    ui.error = '';
  }
}

export function commands(ctx) {
  return [
    {
      label: 'Items',
      items: [
        {
          label: 'New item',
          run: () => {
            ui.draft = draftFor(null);
            ui.stock = null;
            ui.error = '';
            ctx.refresh();
          },
        },
        {
          label: 'Receive stock',
          run: () => {
            ui.stock = {
              productId: state.data.products[0]?.id || '',
              reason: 'purchase',
              quantity: 0,
              unitCost: state.data.products[0]?.cost || 0,
              location: normalizeLocation(state.data.products[0]?.location),
              date: todayISO(),
              notes: '',
            };
            ui.draft = null;
            ui.error = '';
            ctx.refresh();
          },
        },
      ],
    },
    {
      label: 'Export',
      items: [{ label: 'Export CSV', run: () => exportCsv() }],
    },
  ];
}

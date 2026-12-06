// One editor and one printed sheet shared by invoices, estimates and vendor
// bills. The three differ in labels, status list, totals rows and where the
// saved row goes — not in shape — so the form lives here once.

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
} from './lib.js';
import * as state from './state.js';
import { invoiceTotals } from './model.js';
import { mergeSplitEntries, paymentPreview } from './payments.js';
import * as reconcile from './reconcile.js';
import { scheduleSync } from './sync.js';
import { getBusiness, getIdentity, identityOptions } from './config.js';
import { banner, button, card, field, input, pageHead, select } from './ui.js';

/**
 * options: {
 *   ui, draft, documentName, partyLabel, partyOptions, statusOptions,
 *   secondDate: { key, label }, saveLabel, onSave
 * }
 */
export function documentEditor(ctx, options) {
  const {
    ui,
    draft,
    documentName,
    partyLabel,
    partyOptions,
    statusOptions,
    secondDate,
    saveLabel,
    onSave,
    taxableLines = false,
    // Bills and estimates show a line rate but do not store a separate
    // taxable flag; 0% is their exempt line.
    taxableFlags = true,
    pricesIncludeTax = false,
    discount = false,
    duePresets = null,
    // Optional chart mapping for invoices and bills: the category a payment
    // posts to. `key` lets each document use its own draft field.
    mapping = null,
    // Optional per-line chart mapping. Lines with no account of their own use
    // the document's account.
    lineMapping = null,
    // Optional item picker for a line. Choosing an item fills its description,
    // price and its own chart account, so two items can post to two ledgers.
    products = null,
    productPrice = 'price',
    productAccount = 'incomeCategoryId',
    // A product's tax rate is a sales override. A bill is taxed by its own
    // rate, so only invoices copy it.
    productTax = true,
    // Optional: the register rows a payment in full would write, shown under
    // the totals so a mixed-account document flags itself before payment.
    paymentSplit = null,
  } = options;
  const currency = draft.currency;

  // A line with no account of its own posts to the document account, so the
  // empty option names that account instead of saying nothing.
  const mappingKey = mapping ? mapping.key || 'categoryId' : 'categoryId';
  const documentAccount = mapping
    ? (mapping.options || []).find(
        (option) => option.value && option.value === (draft[mappingKey] || ''),
      ) || null
    : null;
  const inheritLabel = documentAccount
    ? `Document account · ${documentAccount.label}`
    : 'Document account (no account chosen)';

  const subtotalEl = el('span', {}, '');
  const discountEl = el('span', {}, '');
  const discountRow = el('div', {}, el('span', { class: 'muted' }, 'Discount'), discountEl);
  const taxEl = el('span', {}, '');
  const totalEl = el('span', {}, '');
  const splitPreview = paymentSplit && mapping && lineMapping
    ? el('div', { class: 'payment-preview' })
    : null;

  const recalc = () => {
    // One arithmetic path for the editor and the saved document. The draft is
    // shaped like an invoice for the calculation only; nothing is written.
    const pricedInvoice = {
      id: draft.id,
      taxBp: Number(draft.taxBp) || 0,
      discountType: discount ? draft.discountType || '' : '',
      discountValue: discount ? draft.discountValue || 0 : 0,
      pricesIncludeTax: Boolean(draft.pricesIncludeTax),
    };
    const pricedLines = draft.lines.map((line, index) => ({
      ...line,
      invoiceId: draft.id,
      position: index,
      taxable: line.taxable !== false,
      taxBp: line.taxBp === '' || line.taxBp === undefined ? null : line.taxBp,
      deleted: false,
    }));
    const totals = invoiceTotals(pricedInvoice, pricedLines, []);
    subtotalEl.textContent = fmtMoney(totals.subtotal, currency);
    discountEl.textContent = totals.discount
      ? `-${fmtMoney(totals.discount, currency)}`
      : '';
    taxEl.textContent = fmtMoney(totals.tax, currency);
    totalEl.textContent = fmtMoney(totals.total, currency);
    discountRow.hidden = !totals.discount;

    if (splitPreview) {
      // The same preview the payment form shows, computed from the draft line
      // accounts, so the split is visible while the document is edited.
      const rows = paymentPreview({
        data: state.data,
        document: { id: draft.id, categoryId: draft[mappingKey] || null },
        lines: pricedLines.map((line) => ({ ...line, [paymentSplit.foreignKey]: draft.id })),
        foreignKey: paymentSplit.foreignKey,
        kind: paymentSplit.kind,
        amountCents: totals.total,
      });
      splitPreview.replaceChildren(
        el(
          'strong',
          {},
          rows.length > 1
            ? `Register rows for a payment in full (${rows.length})`
            : 'Register row for a payment in full',
        ),
        rows.length
          ? el(
              'div',
              { class: 'muted' },
              rows.map((row) => `${row.category} · ${fmtMoney(row.amount, currency)}`).join(' · '),
            )
          : el('span', { class: 'muted' }, 'Add a line and an account to preview where a payment posts.'),
      );
    }
  };

  const productChoices = products
    ? products
        .filter((product) => !product.deleted)
        .map((product) => ({
          value: product.id,
          label: `${product.sku || '—'} · ${product.name || 'Item'}`,
          product,
        }))
    : null;

  const lineRow = (line, index) => {
    const lineTotal = el('span', { class: 'num' }, '');
    const syncLine = () => {
      lineTotal.textContent = fmtMoney(Math.round((line.quantity * line.unitPrice) / 100), currency);
      recalc();
    };
    syncLine();

    return el(
      'tr',
      null,
      productChoices
        ? el('td', {}, select(
            [{ value: '', label: '— item —' }, ...productChoices.map(({ value, label }) => ({ value, label }))],
            line.productId || '',
            (value) => {
              const product = productChoices.find((choice) => choice.value === value)?.product;
              line.productId = value || null;
              if (product) {
                line.description = product.name || line.description;
                line.unitPrice = Math.max(0, Math.round(Number(product[productPrice]) || 0));
                line.categoryId = product[productAccount] || '';
                if (productTax) {
                  line.taxBp = product.taxBp === null || product.taxBp === undefined
                    ? null
                    : Number(product.taxBp);
                  line.taxable = product.taxable !== false;
                }
              } else if (!value) {
                // Clearing the item must not leave its account or tax override
                // behind. The description and price stay, because they may have
                // been typed over.
                line.categoryId = '';
                line.taxBp = null;
              }
              ctx.refresh();
            },
            { title: 'Item this line came from' },
          ))
        : null,
      el('td', {}, input({
        value: line.description,
        placeholder: `Line ${index + 1} description`,
        oninput: (event) => (line.description = event.target.value),
      })),
      lineMapping
        ? el('td', {}, select(
            [
              { value: '', label: inheritLabel },
              ...(lineMapping.options || []),
            ],
            line.categoryId || '',
            (value) => {
              line.categoryId = value;
              // The split preview follows the line account too, not only money.
              recalc();
            },
            { title: lineMapping.hint || 'Account this line posts to' },
          ))
        : null,
      el('td', { class: 'num' }, input({
        value: fmtQty(line.quantity),
        inputmode: 'decimal',
        oninput: (event) => {
          line.quantity = parseQty(event.target.value) ?? 0;
          syncLine();
        },
      })),
      el('td', { class: 'num' }, input({
        value: (line.unitPrice / 100).toFixed(2),
        inputmode: 'decimal',
        oninput: (event) => {
          line.unitPrice = parseMoney(event.target.value) ?? 0;
          syncLine();
        },
      })),
      taxableLines && taxableFlags
        ? el('td', { class: 'num' }, input({
            type: 'checkbox',
            checked: line.taxable !== false,
            title: 'Charge tax on this line',
            onchange: (event) => {
              line.taxable = event.target.checked;
              syncLine();
            },
          }))
        : null,
      taxableLines
        ? el('td', { class: 'num' }, input({
            value: line.taxBp === null || line.taxBp === undefined
              ? ''
              : (Number(line.taxBp) / 100).toFixed(2),
            placeholder: (Number(draft.taxBp) / 100).toFixed(2),
            inputmode: 'decimal',
            title: 'Blank uses the document tax rate',
            oninput: (event) => {
              const text = String(event.target.value).trim();
              line.taxBp = text
                ? Math.round((Number(text.replace(',', '.')) || 0) * 100)
                : null;
              syncLine();
            },
          }))
        : null,
      taxableLines
        ? el('td', {}, input({
            value: line.taxJurisdiction || '',
            placeholder: 'e.g. NS',
            title: 'Tax jurisdiction printed on the document',
            oninput: (event) => (line.taxJurisdiction = event.target.value),
          }))
        : null,
      el('td', { class: 'num' }, lineTotal),
      el('td', { class: 'row-actions' }, el('button', {
        class: 'icon-btn',
        title: 'Remove line',
        onclick: () => {
          draft.lines = draft.lines.filter((item) => item.id !== line.id);
          if (!line.isNew) draft.removedLineIds.push(line.id);
          ctx.refresh();
        },
      }, '✕')),
    );
  };

  recalc();

  return el(
    'div',
    { class: 'view' },
    pageHead(
      draft.isNew ? `New ${documentName}` : `Edit ${draft.number}`,
      button('Cancel', () => {
        ui.draft = null;
        ctx.refresh();
      }, 'ghost'),
    ),
    ui.error ? banner(ui.error, 'danger') : null,
    card(
      'Details',
      el(
        'div',
        { class: 'form-grid' },
        field('Number', input({ value: draft.number, oninput: (e) => (draft.number = e.target.value) })),
        field(partyLabel, select(partyOptions, draft.clientId, (value) => (draft.clientId = value))),
        field(
          'From (your details)',
          select(
            identityOptions(),
            draft.issuerId || getBusiness().id,
            (value) => (draft.issuerId = value),
          ),
          'Change this in Settings → Your details.',
        ),
        field('Project (optional)', select(
          [{ value: '', label: 'None' }, ...state.data.projects.map((p) => ({ value: p.id, label: p.name }))],
          draft.projectId,
          (value) => (draft.projectId = value),
        )),
        mapping
          ? field(
              mapping.label || 'Category',
              select(
                mapping.options || [],
                draft[mapping.key || 'categoryId'] || '',
                (value) => {
                  draft[mapping.key || 'categoryId'] = value;
                  ctx.refresh();
                },
              ),
              mapping.hint || null,
            )
          : null,
        field('Status', select(statusOptions, draft.status, (value) => (draft.status = value))),
        field('Issue date', el('input', {
          type: 'date',
          value: draft.issueDate,
          onchange: (e) => (draft.issueDate = e.target.value),
        })),
        field(secondDate.label, el(
          'div',
          {},
          el('input', {
            type: 'date',
            value: draft[secondDate.key] || '',
            onchange: (e) => (draft[secondDate.key] = e.target.value),
          }),
          duePresets
            ? el(
                'div',
                { class: 'row-actions', style: { justifyContent: 'flex-start', marginTop: '6px' } },
                ...duePresets.map((preset) => el(
                  'button',
                  {
                    class: 'btn ghost',
                    type: 'button',
                    onclick: () => {
                      draft[secondDate.key] = addDays(draft.issueDate || todayISO(), preset.days);
                      ctx.refresh();
                    },
                  },
                  preset.label,
                )),
              )
            : null,
        )),
        field('Tax %', input({
          value: (draft.taxBp / 100).toFixed(2),
          inputmode: 'decimal',
          oninput: (event) => {
            const value = Number(String(event.target.value).replace(',', '.')) || 0;
            draft.taxBp = Math.round(value * 100);
            recalc();
          },
        }), taxableLines ? 'Fallback for lines with no tax rate of their own' : null),
        pricesIncludeTax
          ? field(
              'Tax pricing',
              select(
                [
                  { value: 'no', label: 'Prices exclude tax' },
                  { value: 'yes', label: 'Prices include tax' },
                ],
                draft.pricesIncludeTax ? 'yes' : 'no',
                (value) => {
                  draft.pricesIncludeTax = value === 'yes';
                  recalc();
                },
              ),
            )
          : null,
        discount
          ? field('Discount', select(
              [
                { value: '', label: 'None' },
                { value: 'percent', label: 'Percent' },
                { value: 'amount', label: 'Fixed amount' },
              ],
              draft.discountType || '',
              (value) => {
                draft.discountType = value;
                if (!value) draft.discountValue = 0;
                ctx.refresh();
              },
            ))
          : null,
        discount && draft.discountType
          ? field(
              'Discount value',
              input({
                value: (Number(draft.discountValue) / 100).toFixed(2),
                inputmode: 'decimal',
                oninput: (event) => {
                  const value = Number(String(event.target.value).replace(',', '.')) || 0;
                  draft.discountValue = Math.round(value * 100);
                  recalc();
                },
              }),
              draft.discountType === 'percent'
                ? 'Percent off the subtotal, before tax'
                : 'Amount off the subtotal, before tax',
            )
          : null,
        field('Currency', input({
          value: draft.currency,
          maxlength: 3,
          oninput: (e) => (draft.currency = e.target.value.toUpperCase()),
        })),
      ),
    ),
    card(
      'Line items',
      el(
        'div',
        { class: 'table-wrap' },
        el(
          'table',
          { class: 'table' },
          el('thead', {}, el('tr', {},
            productChoices ? el('th', {}, 'Item') : null,
            el('th', {}, 'Description'),
            lineMapping ? el('th', {}, lineMapping.label || 'Account') : null,
            el('th', { class: 'num' }, 'Qty'),
            taxableLines && taxableFlags ? el('th', { class: 'num' }, 'Tax') : null,
            taxableLines ? el('th', { class: 'num' }, 'Tax %') : null,
            taxableLines ? el('th', {}, 'Jurisdiction') : null,
            el('th', { class: 'num' }, 'Unit price'),
            el('th', { class: 'num' }, 'Line total'),
            el('th', {}, ''),
          )),
          el('tbody', {}, ...draft.lines.map(lineRow)),
        ),
      ),
      el(
        'div',
        { class: 'row-actions' },
        button('Add line', () => {
          draft.lines.push({
            id: uid(),
            description: '',
            quantity: 100,
            unitPrice: 0,
            taxable: true,
            position: draft.lines.length,
            isNew: true,
            ...(lineMapping ? { categoryId: '' } : {}),
            ...(productChoices ? { productId: null } : {}),
          });
          ctx.refresh();
        }),
        // One click to stop a long document from mixing accounts line by line.
        mapping && lineMapping
          ? button('Apply document account to all lines', () => {
              for (const line of draft.lines) line.categoryId = draft[mappingKey] || '';
              ctx.refresh();
            }, 'ghost')
          : null,
      ),
      el(
        'div',
        { class: 'invoice-totals' },
        el('div', {}, el('span', { class: 'muted' }, 'Subtotal'), subtotalEl),
        discountRow,
        el('div', {}, el('span', { class: 'muted' }, 'Tax'), taxEl),
        el('div', { class: 'grand' }, el('span', {}, 'Total'), totalEl),
      ),
      splitPreview,
    ),
    card(
      'Notes',
      el('textarea', {
        value: draft.notes,
        placeholder: 'Anything that should appear on the document (reference, thank you note…)',
        oninput: (event) => (draft.notes = event.target.value),
      }),
      el('div', { class: 'row-actions' }, button(saveLabel, () => {
        const problem =
          dateProblem(draft.issueDate, { field: 'Issue date' }) ||
          (draft[secondDate.key]
            ? dateProblem(draft[secondDate.key], { field: secondDate.label })
            : '') ||
          taxBpProblem(draft.taxBp) ||
          lineTaxProblem(draft.lines) ||
          currencyProblem(draft.currency, { required: true }) ||
          (draft.discountType === 'percent' && Number(draft.discountValue) > 10000
            ? 'Discount percent must be between 0 and 100.'
            : '');
        if (problem) {
          ui.error = problem;
          ctx.refresh();
          return;
        }
        onSave();
      }, 'primary')),
    ),
  );
}

/**
 * The sheet every document prints. `totals` comes from the entity's own
 * totals function, so invoice, estimate and bill never disagree on tax.
 */
export function documentSheet({
  title,
  totalLabel = 'Total',
  number,
  dateLines = [],
  partyLabel = 'Bill to',
  party = {},
  meta = [],
  totals = { subtotal: 0, tax: 0, total: 0, lines: [] },
  taxBp = 0,
  taxLabel = '',
  pricesIncludeTax = false,
  paymentUrl = '',
  discount = 0,
  discountLabel = 'Discount',
  sign = 1,
  currency = 'USD',
  extraRows = [],
  notes = '',
  issuerId = null,
}) {
  const issuer = getIdentity(issuerId) || getBusiness();

  return el(
    'div',
    { class: 'invoice-sheet' },
    el(
      'div',
      { class: 'invoice-head' },
      el(
        'div',
        {},
        el('h3', {}, issuer.name || 'Your business'),
        issuer.address ? el('div', {}, issuer.address) : null,
        issuer.email ? el('div', {}, issuer.email) : null,
        issuer.phone ? el('div', {}, issuer.phone) : null,
        issuer.website ? el('div', {}, issuer.website) : null,
      ),
      el(
        'div',
        { class: 'invoice-title' },
        el('h4', {}, title),
        el('strong', {}, number || '—'),
        ...dateLines
          .filter((line) => line.label)
          .map((line) => el('div', {}, line.value ? `${line.label} ${line.value}` : line.label)),
      ),
    ),
    el(
      'div',
      { class: 'invoice-meta' },
      el(
        'div',
        {},
        el('h5', {}, partyLabel),
        el('strong', {}, party.name || '—'),
        party.accountNumber ? el('div', {}, `Account ${party.accountNumber}`) : null,
        party.address ? el('div', {}, party.address) : null,
        party.email ? el('div', {}, party.email) : null,
        party.phone ? el('div', {}, party.phone) : null,
      ),
      el(
        'div',
        {},
        ...meta.flatMap((item, index) => [
          el('h5', index ? { style: { marginTop: '12px' } } : {}, item.label),
          el('div', {}, item.value || '—'),
        ]),
      ),
    ),
    el(
      'table',
      {},
      el('thead', {}, el('tr', {},
        el('th', {}, 'Description'),
        el('th', { style: { textAlign: 'right' } }, 'Qty'),
        el('th', { style: { textAlign: 'right' } }, 'Unit price'),
        el('th', { style: { textAlign: 'right' } }, 'Amount'),
      )),
      el('tbody', {}, ...totals.lines.map((line) =>
        el('tr', {},
          el('td', {}, line.description || '—'),
          el('td', { style: { textAlign: 'right' } }, fmtQty(line.quantity)),
          el('td', { style: { textAlign: 'right' } }, fmtMoney(line.unitPrice, currency)),
          el('td', { style: { textAlign: 'right' } }, fmtMoney(sign * Math.round((line.quantity * line.unitPrice) / 100), currency)),
        ),
      )),
    ),
    el(
      'div',
      { class: 'invoice-totals' },
      el('div', {}, el('span', {}, 'Subtotal'), el('span', {}, fmtMoney(totals.subtotal, currency))),
      // Signed: on an invoice the discount is negative money, on a credit note
      // it is positive (it adds back the discount to the gross returned value).
      discount
        ? el('div', {}, el('span', {}, discountLabel), el('span', {}, fmtMoney(-discount, currency)))
        : null,
      taxBp || totals.tax
        ? el(
            'div',
            {},
            el(
              'span',
              {},
              taxLabel || `${pricesIncludeTax ? 'Tax included' : 'Tax'} ${(taxBp / 100).toFixed(2)}%`,
            ),
            el('span', {}, fmtMoney(totals.tax, currency)),
          )
        : null,
      el('div', { class: 'grand' }, el('span', {}, totalLabel), el('span', {}, fmtMoney(totals.total, currency))),
      ...extraRows
        .filter((row) => !row.hide)
        .map((row) => el('div', {}, el('span', {}, row.label), el('span', {}, row.value))),
    ),
    notes ? el('div', { class: 'invoice-note' }, notes) : null,
    paymentUrl
      ? el(
          'div',
          { class: 'invoice-note' },
          el('strong', {}, 'Pay online'),
          el('div', {}, el('a', { href: paymentUrl }, paymentUrl)),
        )
      : null,
    issuer.bank
      ? el('div', { class: 'invoice-note' }, el('strong', {}, 'Payment details'), el('div', {}, issuer.bank))
      : null,
    issuer.terms ? el('div', { class: 'invoice-note' }, issuer.terms) : null,
  );
}

const PREVIEW_NO_ACCOUNT =
  'No account chosen: this payment writes no register row.';

/**
 * The register rows a payment form is about to write. The invoice and bill
 * forms share this one block, so both previews look and behave the same.
 */
export function registerPreview({
  data,
  document: documentRow,
  lines = [],
  foreignKey = '',
  kind = 'income',
  currency = 'USD',
  accountId = '',
  amountCents = 0,
}) {
  const node = el('div', { class: 'payment-preview' });
  const update = ({ accountId: account = accountId, amountCents: amount = 0 } = {}) => {
    if (!account) {
      node.replaceChildren(el('span', { class: 'muted' }, PREVIEW_NO_ACCOUNT));
      return;
    }
    const rows = paymentPreview({
      data,
      document: documentRow,
      lines,
      foreignKey,
      kind,
      amountCents: amount,
    });
    node.replaceChildren(
      el('strong', {}, rows.length > 1 ? `Register rows (${rows.length})` : 'Register row'),
      rows.length
        ? el(
            'div',
            { class: 'muted' },
            // Each split row links to the category it posts to, so a wrong
            // account is one click from the editor that fixes it.
            ...rows.flatMap((row, index) => [
              index ? ' · ' : '',
              row.categoryId
                ? el(
                    'a',
                    {
                      // A nonce makes every click a new hash, so returning to
                      // the same category link opens the editor again instead
                      // of matching the previous route query and doing nothing.
                      href: `#/settings?category=${row.categoryId}&open=${Date.now().toString(36)}`,
                      title: 'Open this category',
                    },
                    row.category,
                  )
                : row.category,
              ` ${fmtMoney(row.amount, currency)}`,
            ]),
          )
        : el('span', { class: 'muted' }, 'Enter an amount to preview the register rows.'),
    );
  };
  update({ accountId, amountCents });
  return { node, update };
}

/**
 * The merge picker: the split's own accounts and the document account, and
 * nothing else. Folding the rows into whichever was biggest recoded money
 * without asking, so the target is now a deliberate choice.
 */
export function mergeSplitControl({
  ctx,
  ui,
  document: documentRow = null,
  entity,
  payment,
  split = [],
}) {
  const documentAccount = state.byId(state.data.categories, documentRow?.categoryId);
  const options = [];
  if (documentAccount) {
    options.push({ value: documentAccount.id, label: `${documentAccount.name} (document account)` });
  }
  for (const row of split) {
    const category = row.category || state.byId(state.data.categories, row.transaction?.categoryId);
    if (category && !options.some((option) => option.value === category.id)) {
      options.push({ value: category.id, label: category.name });
    }
  }
  // Deleted or missing accounts leave nothing honest to merge into; keeping
  // the old (now unknown) category would quietly recode the money.
  if (!options.length) {
    return el('span', { class: 'muted' }, 'No mapped account to merge into');
  }

  if (ui.mergePaymentId !== payment.id) {
    return button(
      'Merge rows',
      () => {
        ui.mergePaymentId = payment.id;
        ui.mergeCategoryId = options[0].value;
        ui.error = '';
        ctx.refresh();
      },
      'ghost',
    );
  }

  const chosen = options.some((option) => option.value === ui.mergeCategoryId)
    ? ui.mergeCategoryId
    : options[0].value;
  return el(
    'div',
    { class: 'merge-picker' },
    el('span', { class: 'muted' }, 'Merge into'),
    select(
      options,
      chosen,
      (value) => {
        ui.mergeCategoryId = value;
        ctx.refresh();
      },
      { title: 'Account the merged register row keeps' },
    ),
    button(
      'Merge',
      () =>
        void mergeSplitPayment({
          ctx,
          ui,
          document: documentRow,
          entity,
          payment,
          split,
          categoryId: chosen,
        }),
      'primary',
    ),
    button(
      'Cancel',
      () => {
        ui.mergePaymentId = null;
        ui.mergeCategoryId = '';
        ctx.refresh();
      },
      'ghost',
    ),
  );
}

/**
 * Collapse a split payment into one register row, with the checks the invoice
 * and bill views would otherwise each have to remember: a reconciled account
 * blocks the change, and only one of the split's own accounts can be the
 * target. `entity` is the document's payment entity ('payment' or
 * 'billPayment'), which is what names the rows to keep.
 */
export async function mergeSplitPayment({
  ctx,
  ui,
  document: documentRow = null,
  entity,
  payment,
  split = [],
  // The account the person picked in mergeSplitControl; nothing recodes
  // without it.
  categoryId = null,
}) {
  // Two fast clicks on Merge would commit the same batch twice.
  if (ui.merging) return;
  const account = state.byId(state.data.accounts, payment.accountId);
  if (account && reconcile.isLocked(account, payment.date)) {
    ui.error = `${account.name} is reconciled through ${account.reconciledThrough}; unlock it before changing this payment.`;
    ctx.refresh();
    return;
  }
  const documentAccount = state.byId(state.data.categories, documentRow?.categoryId);
  const target = categoryId ? state.byId(state.data.categories, categoryId) || null : null;
  if (categoryId && !target) {
    ui.error = 'That account no longer exists — choose another target.';
    ctx.refresh();
    return;
  }
  const offered = [
    ...(documentAccount ? [documentAccount] : []),
    ...split.map((row) => row.category).filter(Boolean),
  ];
  if (target && !offered.some((category) => category.id === target.id)) {
    ui.error = 'Merge into one of the payment’s own accounts, not an unrelated one.';
    ctx.refresh();
    return;
  }

  ui.merging = true;
  try {
    await state.commitMany(
      mergeSplitEntries({ entity, payment, split, categoryId: target?.id || null }),
    );
  } finally {
    ui.merging = false;
  }
  ui.mergePaymentId = null;
  ui.mergeCategoryId = '';
  ui.message = `Merged the split into one register row on ${target?.name || 'the same account'}.`;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
}

/** Date line helper so each view formats its own labels consistently. */
export function dateLine(label, value) {
  return { label, value: value ? fmtDate(value) : '' };
}

/** Add days to an ISO date using local parts, so timezones cannot shift it. */
function addDays(iso, days) {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  date.setDate(date.getDate() + Number(days || 0));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

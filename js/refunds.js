// The refund form, shared by the till receipt and the invoice detail.
//
// Refunds are per line: the customer can bring back one of three cables. The
// form starts at every remaining unit and lets the user lower it, shows the
// exact money that comes back (including the line's share of tax), and hands
// the request to sales.refundSale, which owns the locking and the posting.

import { el, fmtMoney, fmtQty, todayISO } from './lib.js';
import * as state from './state.js';
import * as model from './model.js';
import * as sales from './sales.js';
import { scheduleSync } from './sync.js';
import { banner, button, field, input, table } from './ui.js';

let openId = null;
const quantities = {};
let error = '';
let refundDate = '';
let refundReason = '';
let holdOnAccount = false;

export function isOpen(invoice) {
  return openId === invoice.id;
}

export function toggle(invoice) {
  openId = isOpen(invoice) ? null : invoice.id;
  error = '';
  refundDate = '';
  refundReason = '';
  holdOnAccount = false;
  for (const key of Object.keys(quantities)) delete quantities[key];
}

function close() {
  openId = null;
  error = '';
  refundDate = '';
  refundReason = '';
  holdOnAccount = false;
  for (const key of Object.keys(quantities)) delete quantities[key];
}

/** Current units per line, defaulting to everything still outstanding. */
function requested(refund) {
  const map = {};
  for (const line of refund.lines) {
    const raw = quantities[line.id];
    const units =
      raw === undefined || raw === '' ? line.remainingQuantity / 100 : Number(raw) || 0;
    map[line.id] = Math.min(
      line.remainingQuantity,
      Math.max(0, Math.round(units * 100)),
    );
  }
  return map;
}

export function editor(ctx, invoice, currency, onRefunded) {
  const refund = model.refundState(invoice, state.data.invoiceLines);
  if (refund.complete) {
    close();
    return null;
  }

  const request = requested(refund);
  const quote = model.refundQuote(invoice, state.data.invoiceLines, request);

  const submit = async () => {
    const asked = requested(refund);
    const latest = model.refundQuote(invoice, state.data.invoiceLines, asked);
    if (!latest.returning.length) {
      error = 'Choose at least one item to refund.';
      ctx.refresh();
      return;
    }
    const amount = fmtMoney(latest.amount, currency);
    const label = holdOnAccount
      ? `Credit ${amount} to the contact's account (no money paid out) and put any stock items back?`
      : latest.allReturned
        ? `Refund ${amount} — the whole document — and put any stock items back?`
        : `Refund ${amount} for the returned items and put any stock items back?`;
    if (!confirm(label)) return;

    try {
      const result = await sales.refundSale(invoice, asked, {
        date: refundDate || todayISO(),
        reason: refundReason,
        accountCredit: holdOnAccount,
      });
      close();
      scheduleSync();
      const credited = fmtMoney(result.refunded, currency);
      const paidBack = fmtMoney(result.cash || 0, currency);
      const note = result.creditNote
        ? result.accountCredit
          ? ` ${result.creditNote.number} held on account.`
          : ` Credit note ${result.creditNote.number} created.`
        : '';
      onRefunded?.(
        result.accountCredit
          ? `${invoice.number} credited ${credited} — held on account for the next invoice, ` +
            `${result.restocked} item line(s) restocked${result.complete ? '' : ' (part refund)'}.${note}`
          : result.cash > 0 && result.cash === result.refunded
          ? `${invoice.number} refunded — ${credited} recorded, ` +
            `${result.restocked} item line(s) restocked${result.complete ? '' : ' (part refund)'}.${note}`
          : `${invoice.number} credited ${credited} — ${paidBack} paid back, ` +
            `${result.restocked} item line(s) restocked${result.complete ? '' : ' (part refund)'}.${note}`,
      );
    } catch (err) {
      error = err.message;
    }
    ctx.refresh();
  };

  return el(
    'div',
    { class: 'refund-form' },
    el('h3', {}, 'Refund items'),
    el(
      'div',
      { class: 'toolbar' },
      field('Refund date', el('input', {
        type: 'date',
        value: refundDate || todayISO(),
        min: invoice.issueDate,
        max: todayISO(),
        onchange: (event) => {
          refundDate = event.target.value;
        },
      })),
      field('Why', input({
        value: refundReason,
        placeholder: 'e.g. faulty part, wrong order',
        oninput: (event) => {
          refundReason = event.target.value;
        },
      })),
      field('No payout', el('label', { class: 'check' },
        el('input', {
          type: 'checkbox',
          checked: holdOnAccount,
          onchange: (event) => {
            holdOnAccount = event.target.checked;
            ctx.refresh();
          },
        }),
        ' Keep as account credit',
      )),
    ),
    table(
      ['Item', 'Sold', 'Already returned', 'Return now'],
      refund.lines.map((line) => [
        line.description,
        fmtQty(line.quantity),
        line.refundedQuantity ? fmtQty(line.refundedQuantity) : '—',
        el('input', {
          type: 'number',
          min: '0',
          max: String(line.remainingQuantity / 100),
          step: '1',
          value: String(
            Math.min(line.remainingQuantity / 100, Math.max(0, Number(quantities[line.id] ?? line.remainingQuantity / 100) || 0)),
          ),
          onchange: (event) => {
            quantities[line.id] = event.target.value;
            ctx.refresh();
          },
        }),
      ]),
    ),
    el(
      'div',
      { class: 'pos-totals' },
      el(
        'div',
        { class: 'grand' },
        el('span', {}, quote.allReturned ? 'Refund (whole sale)' : 'Refund total'),
        el('span', { class: 'num' }, fmtMoney(quote.amount, currency)),
      ),
      quote.alreadyRefunded
        ? el(
            'div',
            {},
            el('span', {}, 'Already refunded'),
            el('span', { class: 'num' }, fmtMoney(quote.alreadyRefunded, currency)),
          )
        : null,
    ),
    error ? banner(error, 'danger') : null,
    el(
      'div',
      { class: 'row-actions' },
      button('Cancel', () => {
        close();
        ctx.refresh();
      }, 'ghost'),
      button('Refund selected', () => void submit(), 'primary'),
    ),
  );
}

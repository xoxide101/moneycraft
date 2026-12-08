// Classic Peachtree / MS Money Printable Check & Amount-in-Words engine.
// Converts integer cents to legal check-writing prose and opens a clean
// printable Bank Check & Remittance Voucher preview modal.

import { el, fmtDate, fmtMoney, todayISO } from './lib.js';

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function underThousand(n) {
  let out = [];
  if (n >= 100) {
    out.push(`${ONES[Math.floor(n / 100)]} Hundred`);
    n %= 100;
  }
  if (n >= 20) {
    const t = TENS[Math.floor(n / 10)];
    const o = ONES[n % 10];
    out.push(o ? `${t}-${o}` : t);
  } else if (n > 0) {
    out.push(ONES[n]);
  }
  return out.join(' ');
}

/** Convert integer cents to legal check wording, e.g. 220050 -> "Two Thousand Two Hundred and 50/100 Dollars". */
export function amountToWords(cents) {
  const abs = Math.abs(Math.round(Number(cents) || 0));
  const dollars = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  if (dollars === 0) return `Zero and ${rem}/100 Dollars`;

  const scales = [
    [1_000_000_000, 'Billion'],
    [1_000_000, 'Million'],
    [1_000, 'Thousand'],
    [1, ''],
  ];
  let n = dollars;
  const parts = [];
  for (const [unit, label] of scales) {
    if (n >= unit) {
      const chunk = Math.floor(n / unit);
      n %= unit;
      parts.push(label ? `${underThousand(chunk)} ${label}` : underThousand(chunk));
    }
  }
  return `${parts.join(' ')} and ${rem}/100 Dollars`;
}

let checkModal = null;

export function openPrintableCheck(tx, { accountName = 'Checking', companyName = 'MoneyCraft Account', currency = 'USD' } = {}) {
  const abs = Math.abs(Math.round(Number(tx?.amount) || 0));
  const checkNo = tx?.reference || tx?.chequeNumber || String(Math.floor(1000 + (Date.now() % 9000)));
  const dateStr = fmtDate(tx?.date || todayISO());
  const payee = tx?.payee || 'Payee';
  const memo = tx?.notes || tx?.description || '';
  const words = amountToWords(abs);

  if (!checkModal) {
    checkModal = el('div', {
      class: 'mc-modal-backdrop no-print',
      id: 'mc-check-modal',
      onclick: (e) => {
        if (e.target === checkModal) checkModal.hidden = true;
      },
    });
    document.body.append(checkModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && checkModal && !checkModal.hidden) checkModal.hidden = true;
    });
  }

  const sheet = el(
    'div',
    { class: 'mc-modal check-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Printable Check Voucher' },
    el(
      'div',
      { class: 'mc-modal-head no-print' },
      el('strong', {}, '🖨 Printable Check & Voucher (Peachtree / MS Money)'),
      el(
        'div',
        { class: 'row-actions' },
        el(
          'button',
          {
            type: 'button',
            class: 'btn primary',
            onclick: () => window.print(),
          },
          'Print Check',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            onclick: () => (checkModal.hidden = true),
          },
          '✕',
        ),
      ),
    ),
    el(
      'div',
      { class: 'check-face' },
      el(
        'div',
        { class: 'check-top' },
        el('div', {}, el('strong', { class: 'check-issuer' }, companyName), el('div', { class: 'check-acct' }, accountName)),
        el('div', { class: 'check-meta' }, el('strong', { class: 'num' }, `NO. ${checkNo}`), el('div', {}, `DATE: ${dateStr}`)),
      ),
      el(
        'div',
        { class: 'check-pay-row' },
        el('span', { class: 'check-lbl' }, 'PAY TO THE ORDER OF'),
        el('span', { class: 'check-payee' }, payee),
        el('span', { class: 'check-box num' }, fmtMoney(abs, currency)),
      ),
      el('div', { class: 'check-words' }, `${words} ********************`),
      el(
        'div',
        { class: 'check-bottom' },
        el('div', { class: 'check-memo' }, el('span', { class: 'check-lbl' }, 'MEMO '), el('span', {}, memo || '—')),
        el('div', { class: 'check-sig' }, el('span', { class: 'check-sig-line' }, 'Authorized Signature')),
      ),
    ),
  );

  checkModal.replaceChildren(sheet);
  checkModal.hidden = false;
}

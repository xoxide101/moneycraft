// Microsoft Money & Mint-style persistent left Accounts & Navigation Rail.
// Shows live Net Worth (Assets vs. Debts), grouped account balances with
// 1-click jump to each account register, and Peachtree Navigation Centers.

import { el, fmtMoney } from './lib.js';
import * as state from './state.js';
import * as model from './model.js';
import { isDebtType } from './accountTypes.js';

const COLLAPSE_KEY = 'moneycraft.rail.collapsed';

const GROUPS = [
  {
    id: 'cash',
    icon: '🏦',
    label: 'Cash & Bank',
    match: (t) => !t || ['checking', 'savings', 'cash', 'wallet', 'bank'].includes(t),
  },
  {
    id: 'credit',
    icon: '💳',
    label: 'Credit Cards',
    match: (t) => ['credit', 'card', 'credit_card'].includes(t),
  },
  {
    id: 'invest',
    icon: '📈',
    label: 'Investments & Assets',
    match: (t) => ['investment', 'brokerage', 'retirement', 'asset', 'property'].includes(t),
  },
  {
    id: 'debt',
    icon: '🏛',
    label: 'Loans & Debts',
    match: (t) => ['loan', 'mortgage', 'liability', 'debt'].includes(t),
  },
];

const CENTERS = [
  { route: 'dashboard', icon: '🌿', label: 'Overview (Mint)' },
  { route: 'transactions', icon: '📒', label: 'Checkbook Register' },
  { route: 'invoices', icon: '🧾', label: 'Customers & Sales' },
  { route: 'bills', icon: '📦', label: 'Vendors & Bills' },
  { route: 'planning', icon: '📅', label: 'Bills & What-If' },
  { route: 'reports', icon: '📊', label: 'Financial Reports' },
];

export function isRailCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function toggleRail() {
  const next = !document.body.classList.contains('rail-collapsed');
  document.body.classList.toggle('rail-collapsed', next);
  try {
    localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
  } catch {
    /* ignore */
  }
  const btn = document.getElementById('rail-toggle');
  if (btn) btn.setAttribute('aria-pressed', String(!next));
}

export function initRailChrome() {
  const collapsed = isRailCollapsed();
  document.body.classList.toggle('rail-collapsed', collapsed);
  const btn = document.getElementById('rail-toggle');
  if (btn) {
    btn.setAttribute('aria-pressed', String(!collapsed));
    btn.addEventListener('click', () => toggleRail());
  }
}

function activeAccountId() {
  const hash = location.hash || '';
  const q = hash.includes('?') ? new URLSearchParams(hash.split('?')[1]) : null;
  return q?.get('account') || '';
}

export function paintRail(railEl, { route, ctx }) {
  if (!railEl) return;
  const data = state.data;
  const accounts = (data.accounts || []).filter((a) => !a.deleted && !a.archived);
  const currency = accounts[0]?.currency || 'USD';
  const selectedAcc = activeAccountId();

  let assets = 0;
  let debts = 0;
  const balances = new Map();
  for (const acc of accounts) {
    const bal = model.accountBalance(acc, data.transactions);
    balances.set(acc.id, bal);
    if (isDebtType(acc.type) || bal < 0) {
      debts += Math.abs(Math.min(0, bal));
      if (bal > 0 && !isDebtType(acc.type)) assets += bal;
    } else {
      assets += bal;
    }
  }
  const netWorth = assets - debts;
  const totalVol = assets + debts;
  const assetPct = totalVol > 0 ? Math.round((assets / totalVol) * 100) : 100;

  // Mint Net Worth hero block
  const nwBlock = el(
    'div',
    { class: 'rail-networth' },
    el(
      'div',
      { class: 'rail-nw-head' },
      el('span', { class: 'rail-nw-label' }, 'NET WORTH'),
      el(
        'button',
        {
          type: 'button',
          class: 'rail-collapse-btn',
          title: 'Collapse Accounts Rail',
          onclick: () => toggleRail(),
        },
        '✕',
      ),
    ),
    el(
      'div',
      { class: `rail-nw-value num ${netWorth < 0 ? 'amount-neg' : 'amount-pos'}` },
      fmtMoney(netWorth, currency),
    ),
    el(
      'div',
      { class: 'rail-nw-bar', title: `Assets ${assetPct}% · Debts ${100 - assetPct}%` },
      el('span', { class: 'rail-nw-bar-assets', style: { width: `${assetPct}%` } }),
    ),
    el(
      'div',
      { class: 'rail-nw-split' },
      el('span', {}, 'Assets ', el('strong', { class: 'num' }, fmtMoney(assets, currency))),
      el('span', {}, 'Debts ', el('strong', { class: 'num' }, fmtMoney(debts, currency))),
    ),
  );

  // Microsoft Money grouped accounts list
  const assigned = new Set();
  const groupNodes = [];
  for (const grp of GROUPS) {
    const members = accounts.filter((a) => !assigned.has(a.id) && grp.match(a.type));
    if (!members.length) continue;
    members.forEach((a) => assigned.add(a.id));
    const subtotal = members.reduce((s, a) => s + (balances.get(a.id) || 0), 0);

    groupNodes.push(
      el(
        'details',
        { class: 'rail-group', open: true },
        el(
          'summary',
          { class: 'rail-group-head' },
          el('span', { class: 'rail-group-title' }, `${grp.icon} ${grp.label}`),
          el(
            'span',
            { class: `rail-group-sum num ${subtotal < 0 ? 'amount-neg' : ''}` },
            fmtMoney(subtotal, currency),
          ),
        ),
        el(
          'ul',
          { class: 'rail-acc-list' },
          ...members.map((acc) => {
            const bal = balances.get(acc.id) || 0;
            const isActive = (route === 'account' || route === 'transactions') && selectedAcc === acc.id;
            return el(
              'li',
              {},
              el(
                'a',
                {
                  href: `#/account?account=${acc.id}`,
                  class: `rail-acc-item${isActive ? ' active' : ''}`,
                },
                el('span', { class: 'rail-acc-name' }, acc.name),
                el(
                  'span',
                  { class: `rail-acc-bal num ${bal < 0 ? 'amount-neg' : ''}` },
                  fmtMoney(bal, acc.currency || currency),
                ),
              ),
            );
          }),
        ),
      ),
    );
  }

  // Catch-all for any custom account types
  const leftovers = accounts.filter((a) => !assigned.has(a.id));
  if (leftovers.length) {
    const subtotal = leftovers.reduce((s, a) => s + (balances.get(a.id) || 0), 0);
    groupNodes.push(
      el(
        'details',
        { class: 'rail-group', open: true },
        el(
          'summary',
          { class: 'rail-group-head' },
          el('span', { class: 'rail-group-title' }, '💼 Other Accounts'),
          el('span', { class: 'rail-group-sum num' }, fmtMoney(subtotal, currency)),
        ),
        el(
          'ul',
          { class: 'rail-acc-list' },
          ...leftovers.map((acc) => {
            const bal = balances.get(acc.id) || 0;
            return el(
              'li',
              {},
              el(
                'a',
                { href: `#/account?account=${acc.id}`, class: 'rail-acc-item' },
                el('span', { class: 'rail-acc-name' }, acc.name),
                el('span', { class: 'rail-acc-bal num' }, fmtMoney(bal, acc.currency || currency)),
              ),
            );
          }),
        ),
      ),
    );
  }

  const accountsSection = el(
    'div',
    { class: 'rail-section' },
    el(
      'div',
      { class: 'rail-section-head' },
      el('span', {}, 'ACCOUNTS'),
      el(
        'button',
        {
          type: 'button',
          class: 'rail-add-btn',
          title: 'Add or manage accounts',
          onclick: () => ctx.navigate('settings'),
        },
        '+ Add',
      ),
    ),
    ...(groupNodes.length
      ? groupNodes
      : [
          el(
            'div',
            { class: 'rail-empty' },
            'No accounts yet. Create one or load sample books to see your balances here.',
          ),
        ]),
  );

  // Peachtree Navigation Centers
  const centersSection = el(
    'div',
    { class: 'rail-section rail-centers' },
    el('div', { class: 'rail-section-head' }, el('span', {}, 'NAVIGATION CENTERS')),
    el(
      'nav',
      { class: 'rail-nav', 'aria-label': 'Navigation Centers' },
      ...CENTERS.map((c) =>
        el(
          'a',
          {
            href: `#/${c.route}`,
            class: `rail-nav-item${route === c.route ? ' active' : ''}`,
          },
          el('span', { class: 'rail-nav-ico' }, c.icon),
          el('span', {}, c.label),
        ),
      ),
    ),
  );

  railEl.replaceChildren(nwBlock, accountsSection, centersSection);
}

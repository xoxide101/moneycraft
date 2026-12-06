// The Home page's pieces: which widgets exist, which order the browser saved,
// and which accounts need a look first. Pure data, so it can be checked without
// a DOM; the view lives in views/dashboard.js.

import { daysBetween, fmtMoney, todayISO } from './lib.js';
import * as model from './model.js';

const CONFIG_KEY = 'moneycraft.home.widgets';

export const HOME_WIDGETS = [
  {
    id: 'accounts',
    title: 'Account snapshot',
    description: 'Every account, what it holds today and when it was last reconciled.',
  },
  {
    id: 'attention',
    title: 'Needs attention',
    description: 'The five accounts that need a look first, with the reason.',
  },
  {
    id: 'month',
    title: 'This month',
    description: 'Income, spending, profit and what is owed each way.',
  },
  {
    id: 'close',
    title: 'Month-end close',
    description: 'What is still open before the month can be closed.',
  },
  {
    id: 'charts',
    title: 'Spending and trend',
    description: 'This month by category and the last six months.',
  },
  {
    id: 'budgets',
    title: 'Budgets',
    description: 'Monthly budgets and how much is left.',
  },
  {
    id: 'scheduled',
    title: 'Scheduled',
    description: 'Recurring items that are due now.',
  },
  {
    id: 'recent',
    title: 'Recent activity',
    description: 'The latest rows in the register.',
  },
  {
    id: 'invoices',
    title: 'Waiting for payment',
    description: 'Open invoices, who owes them and for how long.',
  },
];

export const DEFAULT_ORDER = HOME_WIDGETS.map((widget) => widget.id);

const KNOWN = new Set(DEFAULT_ORDER);

/**
 * Keep only widgets this version knows, remove duplicates, and append any
 * widget added since the layout was saved (so a new card is not invisible).
 */
export function normaliseHomeConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const order = [];
  const add = (id) => {
    if (KNOWN.has(id) && !order.includes(id)) order.push(id);
  };
  for (const id of Array.isArray(source.order) ? source.order : []) add(id);
  for (const id of DEFAULT_ORDER) add(id);
  const hidden = (Array.isArray(source.hidden) ? source.hidden : []).filter(
    (id, index, list) => KNOWN.has(id) && list.indexOf(id) === index,
  );
  return { order, hidden };
}

export function loadHomeConfig(storage = globalThis.localStorage) {
  try {
    return normaliseHomeConfig(JSON.parse(storage?.getItem(CONFIG_KEY) || 'null'));
  } catch {
    return normaliseHomeConfig(null);
  }
}

export function saveHomeConfig(config, storage = globalThis.localStorage) {
  const next = normaliseHomeConfig(config);
  try {
    storage?.setItem(CONFIG_KEY, JSON.stringify({ order: next.order, hidden: next.hidden }));
  } catch {
    /* private mode: the page still works, it just forgets the layout */
  }
  return next;
}

export function resetHomeConfig(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(CONFIG_KEY);
  } catch {
    /* nothing to clear */
  }
  return normaliseHomeConfig(null);
}

/**
 * Why an account needs a look: overdrawn, past its limit, not reconciled for a
 * while, or holding old uncleared rows. Each reason carries a severity tone and
 * a weight, so the list can be ordered.
 */
export function accountAttention(account, data = {}, today = todayISO()) {
  const currency = account?.currency || 'USD';
  const transactions = data.transactions || [];
  const rows = transactions.filter((tx) => tx.accountId === account.id && !tx.deleted);
  const balance = model.accountBalance(account, transactions);
  const reasons = [];
  let score = 0;

  // A credit card or loan is expected to be negative; calling that overdrawn
  // would put every card at the top of the list.
  if (model.overdraftApplies(account)) {
    const limit = Math.max(0, Number(account.overdraftLimit) || 0);
    // With no limit set, "$50 past its $0 limit" is noise; say overdrawn.
    if (limit > 0 && balance < -limit) {
      reasons.push({
        text: `${fmtMoney(-limit - balance, currency)} past its ${fmtMoney(limit, currency)} limit`,
        tone: 'danger',
      });
      score += 100 + Math.min(50, Math.round((-limit - balance) / 10000));
    } else if (balance < 0) {
      reasons.push({ text: `Overdrawn by ${fmtMoney(-balance, currency)}`, tone: 'danger' });
      score += 80 + Math.min(40, Math.round(-balance / 10000));
    }
  }

  const last = account.reconciledThrough
    ? daysBetween(String(account.reconciledThrough).slice(0, 10), today)
    : null;
  if (last === null) {
    const oldest = rows.map((tx) => String(tx.date || '')).filter(Boolean).sort()[0];
    if (oldest && daysBetween(oldest, today) > 30) {
      reasons.push({ text: 'Never reconciled', tone: 'warn' });
      score += 40;
    }
  } else if (last > 30) {
    reasons.push({ text: `Not reconciled in ${last} days`, tone: 'warn' });
    score += 30 + Math.min(30, last - 30);
  }

  const uncleared = rows.filter(
    (tx) => tx.cleared === false && daysBetween(String(tx.date || '').slice(0, 10), today) > 30,
  ).length;
  if (uncleared) {
    reasons.push({
      text: `${uncleared} uncleared row${uncleared === 1 ? '' : 's'} older than 30 days`,
      tone: 'warn',
    });
    score += 20 + Math.min(20, uncleared);
  }

  return { account, balance, currency, reasons, score };
}

/** The accounts that need attention, worst first, capped at `limit`. */
export function attentionList(data = {}, limit = 5, today = todayISO()) {
  return (data.accounts || [])
    .filter((account) => !account.deleted && !account.archived)
    .map((account) => accountAttention(account, data, today))
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || String(a.account.name).localeCompare(String(b.account.name)),
    )
    .slice(0, Math.max(1, limit));
}

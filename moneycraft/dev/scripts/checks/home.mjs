// Home page logic: the saved widget layout and the account attention list.
// No DOM or database needed.

import {
  DEFAULT_ORDER,
  HOME_WIDGETS,
  accountAttention,
  attentionList,
  loadHomeConfig,
  normaliseHomeConfig,
  resetHomeConfig,
  saveHomeConfig,
} from '../../../js/home.js';

const TODAY = '2026-12-05';

function account(overrides = {}) {
  return {
    id: 'a1',
    name: 'Chequing',
    type: 'checking',
    currency: 'USD',
    openingBalance: 0,
    ...overrides,
  };
}

function tx(overrides = {}) {
  return {
    id: `t-${Math.random().toString(16).slice(2)}`,
    accountId: 'a1',
    date: '2026-12-01',
    amount: 0,
    cleared: true,
    ...overrides,
  };
}

export default async function homeChecks(check) {
  /* --------------------------------------------------------------- layout */

  const config = normaliseHomeConfig({
    order: ['recent', 'accounts', 'recent', 'nope'],
    hidden: ['budgets', 'nope', 'budgets'],
  });
  check(
    'home: a saved order is kept and unknown widgets dropped',
    config.order.slice(0, 2).join(',') === 'recent,accounts' && !config.order.includes('nope'),
    JSON.stringify(config.order),
  );
  check(
    'home: every widget appears exactly once',
    config.order.length === HOME_WIDGETS.length &&
      new Set(config.order).size === HOME_WIDGETS.length,
    `${config.order.length} / ${HOME_WIDGETS.length}`,
  );
  check(
    'home: unknown hidden ids are dropped',
    config.hidden.length === 1 && config.hidden[0] === 'budgets',
    JSON.stringify(config.hidden),
  );
  check(
    'home: accounts and attention lead the default order',
    DEFAULT_ORDER[0] === 'accounts' && DEFAULT_ORDER[1] === 'attention',
    DEFAULT_ORDER.join(','),
  );
  check(
    'home: everything is visible by default',
    normaliseHomeConfig(null).hidden.length === 0,
  );

  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  };
  saveHomeConfig({ order: ['attention', 'accounts'], hidden: ['charts'] }, storage);
  const saved = loadHomeConfig(storage);
  check(
    'home: the layout survives a reload',
    saved.order[0] === 'attention' && saved.hidden.includes('charts'),
    JSON.stringify(saved),
  );
  resetHomeConfig(storage);
  check(
    'home: reset restores the defaults',
    loadHomeConfig(storage).order.join(',') === DEFAULT_ORDER.join(','),
  );

  /* ------------------------------------------------------------ attention */

  const overdrawn = accountAttention(account({ openingBalance: -5000 }), { transactions: [] }, TODAY);
  check(
    'home: an overdrawn account is flagged',
    overdrawn.reasons.some((reason) => /Overdrawn/.test(reason.text)) && overdrawn.score > 0,
    JSON.stringify(overdrawn.reasons),
  );

  const credit = accountAttention(
    account({ type: 'credit', openingBalance: -50000 }),
    { transactions: [] },
    TODAY,
  );
  check(
    'home: a credit card balance is not called overdrawn',
    credit.score === 0,
    JSON.stringify(credit.reasons),
  );

  const overLimit = accountAttention(
    account({ openingBalance: -12000, overdraftLimit: 10000 }),
    { transactions: [] },
    TODAY,
  );
  check(
    'home: going past the overdraft limit says by how much',
    /past its/.test(overLimit.reasons[0]?.text || '') && overLimit.reasons[0]?.tone === 'danger',
    JSON.stringify(overLimit.reasons),
  );

  const never = accountAttention(
    account({}),
    { transactions: [tx({ date: '2026-10-01' })] },
    TODAY,
  );
  check(
    'home: an old account never reconciled is flagged',
    never.reasons.some((reason) => reason.text === 'Never reconciled'),
    JSON.stringify(never.reasons),
  );

  const fresh = accountAttention(
    account({}),
    { transactions: [tx({ date: '2026-12-01' })] },
    TODAY,
  );
  check(
    'home: a new account with recent rows is not flagged',
    fresh.score === 0,
    JSON.stringify(fresh.reasons),
  );

  const stale = accountAttention(
    account({}),
    {
      transactions: [
        tx({ date: '2026-09-01', cleared: false }),
        tx({ date: '2026-09-02', cleared: false }),
      ],
    },
    TODAY,
  );
  check(
    'home: old uncleared rows are flagged with a count',
    stale.reasons.some((reason) => /2 uncleared rows older than 30 days/.test(reason.text)),
    JSON.stringify(stale.reasons),
  );

  const recentUncleared = accountAttention(
    account({}),
    { transactions: [tx({ date: '2026-12-01', cleared: false })] },
    TODAY,
  );
  check(
    'home: recent uncleared rows are not flagged',
    recentUncleared.score === 0,
    JSON.stringify(recentUncleared.reasons),
  );

  const list = attentionList(
    {
      accounts: [
        account({ id: 'a1', name: 'Overdrawn', openingBalance: -10000 }),
        account({ id: 'a2', name: 'Past limit', openingBalance: -60000, overdraftLimit: 50000 }),
        account({ id: 'a3', name: 'Unreconciled' }),
        account({ id: 'a4', name: 'Fine', openingBalance: 10000 }),
        account({ id: 'a5', name: 'Uncleared' }),
        account({ id: 'a6', name: 'Archived', openingBalance: -90000, archived: true }),
        account({ id: 'a7', name: 'Small overdraft', openingBalance: -2000 }),
      ],
      transactions: [
        tx({ accountId: 'a3', date: '2026-10-01' }),
        tx({ accountId: 'a5', date: '2026-09-01', cleared: false }),
        tx({ accountId: 'a6', date: '2026-09-01', cleared: false }),
      ],
    },
    5,
    TODAY,
  );
  check('home: the attention list is capped at five', list.length === 5, String(list.length));
  check(
    'home: the worst account comes first',
    list[0]?.account.id === 'a2',
    JSON.stringify(list.map((row) => `${row.account.id}:${row.score}`)),
  );
  check(
    'home: archived accounts are left out',
    !list.some((row) => row.account.id === 'a6'),
    JSON.stringify(list.map((row) => row.account.id)),
  );
  check(
    'home: a healthy account is left out',
    !list.some((row) => row.account.id === 'a4'),
    JSON.stringify(list.map((row) => row.account.id)),
  );
}

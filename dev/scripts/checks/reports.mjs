// Checks for the Reports view: the shared CSV money format, the empty-month
// rule, the reconciliation rebuild, and a render pass over a small fake DOM so
// a card cannot reference something the split modules forgot to import.
import * as accounting from '../../../js/accounting.js';
import { csvMoney, todayISO } from '../../../js/lib.js';
import * as model from '../../../js/model.js';
import * as state from '../../../js/state.js';
import { render } from '../../../js/views/reports.js';
import { ui } from '../../../js/views/reports/controls.js';
import { visibleMonths } from '../../../js/views/reports/categories.js';
import { rebuildPatch } from '../../../js/views/reports/reconciliation.js';

/* A DOM stub good enough for el(): nodes, text nodes and properties. */
function fakeNode(tag) {
  const node = {
    tagName: tag,
    nodeType: 1,
    children: [],
    dataset: {},
    style: {},
    className: '',
    value: '',
    checked: false,
    append(...children) {
      node.children.push(...children);
    },
    replaceChildren(...children) {
      node.children = children;
    },
    setAttribute(name, value) {
      node[name] = value;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return node;
}

function fakeDom() {
  globalThis.document = {
    createElement: fakeNode,
    createTextNode: (text) => ({ nodeType: 3, text: String(text) }),
    getElementById: () => null,
    body: { dataset: {} },
  };
  globalThis.window = {
    print() {},
    addEventListener() {},
    removeEventListener() {},
  };
}

function textOf(node, out = []) {
  if (!node) return out;
  if (node.nodeType === 3) out.push(node.text);
  for (const child of node.children || []) textOf(child, out);
  return out;
}

function nodesOf(node, out = []) {
  if (!node) return out;
  if (node.nodeType === 1) out.push(node);
  for (const child of node.children || []) nodesOf(child, out);
  return out;
}

export default function reportsChecks(check) {
  check(
    'CSV money keeps two decimals and no currency symbol',
    csvMoney(123456) === '1234.56' &&
      csvMoney(-5) === '-0.05' &&
      csvMoney(0) === '0.00' &&
      csvMoney(null) === '0.00',
    JSON.stringify([csvMoney(123456), csvMoney(-5), csvMoney(null)]),
  );

  const report = {
    from: '2026-01-01',
    to: '2026-03-31',
    months: ['2026-01', '2026-02', '2026-03'],
    income: [{ byMonth: { '2026-01': 500, '2026-03': 700 } }],
    expenses: [{ byMonth: { '2026-02': 250 } }],
  };
  const before = ui.showEmptyMonths;
  ui.showEmptyMonths = false;
  const busyMonths = visibleMonths(report);
  ui.showEmptyMonths = true;
  const everyMonth = visibleMonths(report);
  ui.showEmptyMonths = before;
  check(
    'empty months are hidden until the switch is on',
    busyMonths.join(',') === '2026-01,2026-02,2026-03' &&
      everyMonth.length === 3 &&
      visibleMonths({ ...report, income: [], expenses: [] }).length === 0,
    JSON.stringify({ busyMonths, everyMonth }),
  );

  const rebuildAccount = { id: 'acc-r', name: 'Checking', openingBalance: 100000, currency: 'USD' };
  const saved = {
    id: 'recon-1',
    accountId: 'acc-r',
    statementDate: '2026-02-28',
    statementBalance: 90000,
    clearedBalance: 90000,
    difference: 0,
    transactionIds: JSON.stringify(['tx-old']),
    notes: '',
    rev: 2,
    createdAt: '2026-03-01T00:00:00.000Z',
  };
  const rebuildRows = [
    { id: 'tx-old', accountId: 'acc-r', date: '2026-02-10', amount: -10000, cleared: true },
    { id: 'tx-new', accountId: 'acc-r', date: '2026-02-20', amount: -5000, cleared: true },
    { id: 'tx-pending', accountId: 'acc-r', date: '2026-02-21', amount: -100, cleared: false },
    { id: 'tx-later', accountId: 'acc-r', date: '2026-03-05', amount: -1, cleared: true },
  ];
  const { summary, ids, patch } = rebuildPatch(rebuildAccount, saved, rebuildRows, '2026-06-01');
  check(
    "the rebuild re-reads the register and keeps the saved statement's identity",
    summary.cleared === 85000 &&
      summary.difference === 5000 &&
      ids.join(',') === 'tx-old,tx-new' &&
      JSON.parse(patch.transactionIds).join(',') === 'tx-old,tx-new' &&
      patch.id === 'recon-1' &&
      patch.statementBalance === 90000 &&
      patch.clearedBalance === 85000 &&
      patch.difference === 5000 &&
      patch.rev === 2 &&
      patch.createdAt === saved.createdAt &&
      patch.notes.startsWith('Rebuilt on 2026-06-01'),
    JSON.stringify({ summary, ids, patch }),
  );
  const withNote = rebuildPatch(rebuildAccount, { ...saved, notes: 'bank charge pending' }, rebuildRows);
  check(
    'a rebuilt reconciliation keeps the note that was written with it',
    withNote.patch.notes === 'bank charge pending' && withNote.patch.difference === 5000,
    JSON.stringify(withNote.patch.notes),
  );

  // Render the whole page against the stub DOM: every card runs, so a missing
  // import in a split module throws here instead of in the browser.
  fakeDom();
  const savedData = { ...state.data };
  // The page opens on the current period, so seed rows inside it.
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const root = fakeNode('main');
  const ctx = { refresh() {}, navigate() {}, sync() {} };
  state.data.accounts = [
    { id: 'acc-1', name: 'Checking', openingBalance: 250000, currency: 'USD' },
  ];
  state.data.categories = [
    { id: 'cat-1', name: 'Sales', kind: 'income' },
    { id: 'cat-2', name: 'Rent', kind: 'expense' },
  ];
  state.data.clients = [{ id: 'cli-1', name: 'Acme', kind: 'customer' }];
  state.data.transactions = [
    {
      id: 'tx-1',
      accountId: 'acc-1',
      date: monthStart,
      amount: 50000,
      payee: 'Acme',
      categoryId: 'cat-1',
      checkNumber: '1001',
      cleared: true,
    },
    {
      id: 'tx-2',
      accountId: 'acc-1',
      date: today,
      amount: -20000,
      payee: 'Landlord',
      categoryId: 'cat-2',
      cleared: true,
    },
  ];
  state.data.reconciliations = [
    {
      id: 'recon-ui',
      accountId: 'acc-1',
      statementDate: today,
      statementBalance: 250000,
      clearedBalance: 250000,
      difference: 0,
      transactionIds: JSON.stringify(['tx-1', 'tx-2']),
      notes: '',
    },
  ];
  let error = '';
  try {
    render(root, ctx);
  } catch (thrown) {
    error = thrown.message;
  }
  const text = textOf(root).join(' ');
  const checkboxes = nodesOf(root).filter((node) => node.type === 'checkbox');
  check(
    'the reports page renders every card',
    error === '' &&
      text.includes('Reports') &&
      text.includes('Period') &&
      text.includes('Account statement') &&
      text.includes('Reconciliation detail') &&
      text.includes('Category amounts') &&
      text.includes('Cheque register') &&
      text.includes('Profit & loss') &&
      text.includes('Gross margin'),
    error || text.slice(0, 300),
  );
  check(
    'the period card carries the empty-month switch',
    checkboxes.length === 1 && checkboxes[0].checked === false,
    `${checkboxes.length} checkboxes`,
  );
  check(
    'the statement and the cheque register show the seeded cheque',
    text.includes('1001') && text.includes('Cheque register'),
    text.slice(0, 200),
  );

  // 'This year' must not be twelve blank month columns: the switch only adds
  // the empty ones back. Month headers read like "Feb 2026".
  const monthHeaders = (tree) =>
    nodesOf(tree)
      .filter((node) => node.tagName === 'th')
      .filter((node) => /^[A-Z][a-z]{2} \d{4}$/.test(textOf(node).join('')));
  const renderYear = (showEmpty) => {
    ui.period = 'year';
    ui.from = '';
    ui.to = '';
    ui.showEmptyMonths = showEmpty;
    const tree = fakeNode('main');
    render(tree, ctx);
    return tree;
  };
  const distinctMonths = (tree) =>
    new Set(monthHeaders(tree).map((node) => textOf(node).join(''))).size;
  const quietYear = distinctMonths(renderYear(false));
  const fullYear = distinctMonths(renderYear(true));
  ui.period = 'month';
  ui.from = '';
  ui.to = '';
  ui.showEmptyMonths = false;
  check(
    'the empty-month switch decides how many month columns a year shows',
    quietYear === 1 && fullYear === 12,
    `${quietYear} busy / ${fullYear} shown`,
  );

  // A saved reconciliation whose rows have moved on offers the rebuild.
  state.data.reconciliations = [
    {
      id: 'recon-stale',
      accountId: 'acc-1',
      statementDate: today,
      statementBalance: 230000,
      clearedBalance: 230000,
      difference: 0,
      transactionIds: JSON.stringify(['tx-1']),
      notes: '',
    },
  ];
  const staleTree = fakeNode('main');
  render(staleTree, ctx);
  const staleText = textOf(staleTree).join(' ');
  check(
    'a drifted reconciliation offers a rebuild next to the explanation',
    staleText.includes('saved cleared balance') &&
      staleText.includes('Rebuild this reconciliation'),
    staleText.slice(0, 240),
  );

  state.data.accounts = savedData.accounts;
  state.data.categories = savedData.categories;
  state.data.clients = savedData.clients;
  state.data.transactions = savedData.transactions;
  state.data.reconciliations = savedData.reconciliations;
}

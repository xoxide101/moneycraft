// Item ledgers, split previews and matching one deposit to several rows:
// the helpers that decide where money lands, without a browser.

import {
  apportionByWeight,
  categoryAllocations,
  invoicePaymentEntries,
  mergeSplitEntries,
  paymentPreview,
  splitByWeight,
} from '../../../js/payments.js';
import { matchGroups } from '../../../js/reconcile.js';

const categories = [
  { id: 'cat-a', name: 'A', kind: 'income', deleted: false },
  { id: 'cat-b', name: 'B', kind: 'income', deleted: false },
  { id: 'cat-exp', name: 'Expense', kind: 'expense', deleted: false },
];

function day(offset) {
  const date = new Date('2026-03-10T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export default function splitChecks(check) {
  const weights = splitByWeight(1000, [1, 1, 1]);
  check(
    'split: three equal shares keep every cent',
    weights.length === 3 && weights.reduce((a, b) => a + b, 0) === 1000,
    JSON.stringify(weights),
  );

  const alloc = categoryAllocations(
    [
      { categoryId: 'cat-a', amount: 300 },
      { categoryId: 'cat-b', amount: 700 },
    ],
    1000,
    'cat-a',
  );
  check(
    'item ledgers: two item accounts split a till sale',
    alloc.length === 2 &&
      alloc[0].categoryId === 'cat-a' &&
      alloc[0].amount === 300 &&
      alloc[1].amount === 700,
    JSON.stringify(alloc),
  );

  const invalid = categoryAllocations(
    [{ categoryId: 'deleted-cat', amount: 500 }],
    500,
    'cat-a',
    ['cat-a', 'cat-b'],
  );
  check(
    'item ledgers: a deleted or wrong-kind account falls back instead of posting',
    invalid.length === 1 && invalid[0].categoryId === 'cat-a' && invalid[0].amount === 500,
    JSON.stringify(invalid),
  );

  const fallback = categoryAllocations(
    [
      { categoryId: null, amount: 400 },
      { categoryId: 'cat-b', amount: 600 },
    ],
    1000,
    'cat-a',
  );
  check(
    'item ledgers: an uncoded item joins the fallback account',
    fallback.length === 2 &&
      fallback.find((row) => row.categoryId === 'cat-a')?.amount === 400 &&
      fallback.find((row) => row.categoryId === 'cat-b')?.amount === 600,
    JSON.stringify(fallback),
  );

  // The till and a document both go through apportionByWeight. Give each entry
  // point the same weights and the cents must match, which is the guarantee the
  // shared core exists for; comparing the two wrappers would prove nothing.
  const buckets = apportionByWeight(
    [
      { categoryId: null, weight: 400 },
      { categoryId: 'cat-b', weight: 600 },
    ],
    1000,
    'cat-a',
  );
  const parityData = {
    categories,
    invoiceLines: [
      { id: 'p1', invoiceId: 'p-inv', categoryId: 'cat-a', quantity: 100, unitPrice: 400 },
      { id: 'p2', invoiceId: 'p-inv', categoryId: 'cat-b', quantity: 100, unitPrice: 600 },
    ],
  };
  // Order follows the bucket map, not the invoice, so compare the sets.
  const shapeOf = (rows) =>
    rows.map((row) => `${row.categoryId}:${row.amount}`).sort().join(',');
  const parityPreview = paymentPreview({
    data: parityData,
    document: { id: 'p-inv', categoryId: null },
    lines: parityData.invoiceLines,
    foreignKey: 'invoiceId',
    kind: 'income',
    amountCents: 1000,
  });
  check(
    'one allocation core: weighted buckets apportion like item lines',
    buckets.length === 2 &&
      buckets.find((row) => row.categoryId === 'cat-a')?.amount === 400 &&
      buckets.find((row) => row.categoryId === 'cat-b')?.amount === 600 &&
      buckets.reduce((total, row) => total + row.amount, 0) === 1000 &&
      shapeOf(buckets) === shapeOf(parityPreview),
    JSON.stringify({ buckets, preview: parityPreview }),
  );

  const data = {
    categories,
    clients: [{ id: 'cli-1', name: 'Acme' }],
    accounts: [{ id: 'acc-1', name: 'Bank', currency: 'USD' }],
    transactions: [],
    payments: [],
    invoiceLines: [
      { id: 'l1', invoiceId: 'inv-1', categoryId: 'cat-a', quantity: 100, unitPrice: 3000 },
      { id: 'l2', invoiceId: 'inv-1', categoryId: 'cat-b', quantity: 100, unitPrice: 7000 },
    ],
  };
  const invoice = {
    id: 'inv-1',
    number: 'INV-1',
    clientId: 'cli-1',
    status: 'sent',
    currency: 'USD',
    taxBp: 0,
    categoryId: null,
    issueDate: '2026-03-01',
  };
  const preview = paymentPreview({
    data,
    document: invoice,
    lines: data.invoiceLines,
    foreignKey: 'invoiceId',
    kind: 'income',
    amountCents: 10000,
  });
  check(
    'split preview: the form shows the same two rows the payment writes',
    preview.length === 2 &&
      preview[0].category === 'A' &&
      preview[0].amount === 3000 &&
      preview[1].amount === 7000,
    JSON.stringify(preview),
  );

  const posted = invoicePaymentEntries({
    invoice,
    data,
    amountCents: 10000,
    date: day(0),
    accountId: 'acc-1',
  });
  check(
    'split preview: posted rows agree with the preview',
    posted.transactionIds.length === 2 &&
      posted.entries
        .filter((entry) => entry.entity === 'transaction')
        .map((entry) => entry.row.amount)
        .join(',') === preview.map((row) => row.amount).join(','),
    JSON.stringify(posted.transactionIds),
  );

  const deposit = [
    { id: 'tx-1', date: day(0), amount: 3000, payee: 'Acme', cleared: true },
    { id: 'tx-2', date: day(0), amount: 7000, payee: 'Acme', cleared: true },
    { id: 'tx-3', date: day(0), amount: 500, payee: 'Other', cleared: true },
    { id: 'tx-4', date: day(-5), amount: 1000, payee: 'Acme', cleared: true },
  ];
  const groups = matchGroups(
    { date: day(0), amount: 10000, payee: 'Acme Deposit' },
    deposit,
  );
  check(
    'split deposits: two register rows that add up are a group',
    groups.length > 0 &&
      groups[0].transactions.length === 2 &&
      groups[0].confident &&
      groups[0].transactions.every((tx) => ['tx-1', 'tx-2'].includes(tx.id)),
    JSON.stringify(groups.map((group) => [group.transactions.map((tx) => tx.id), group.confident])),
  );

  const unrelated = matchGroups(
    { date: day(0), amount: 10000, payee: 'Totally Unrelated Ltd' },
    deposit,
  );
  check(
    'split deposits: same-day rows with no payee match are not auto-linked',
    unrelated.length > 0 && unrelated.every((group) => !group.confident),
    JSON.stringify(unrelated.map((group) => group.confident)),
  );

  const reused = matchGroups(
    { date: day(0), amount: 10000, payee: 'Acme Deposit' },
    deposit,
    { exclude: new Set(['tx-1', 'tx-2']) },
  );
  check(
    'split deposits: one set of register rows cannot clear twice',
    reused.length === 0,
    JSON.stringify(reused.map((group) => group.transactions.map((tx) => tx.id))),
  );

  const single = matchGroups({ date: day(0), amount: 3000, payee: 'Acme' }, deposit);
  check('split deposits: one row is not a group', single.length === 0, JSON.stringify(single));

  const opposite = matchGroups(
    { date: day(0), amount: -10000, payee: 'Acme' },
    deposit,
  );
  check(
    'split deposits: a deposit is not matched to outgoing rows',
    opposite.length === 0,
    JSON.stringify(opposite),
  );

  const merged = mergeSplitEntries({
    entity: 'payment',
    payment: {
      id: 'pay-1',
      amount: 10000,
      transactionId: 'tx-1',
      transactionIds: JSON.stringify(['tx-1', 'tx-2']),
    },
    categoryId: 'cat-a',
    split: [
      { transaction: { id: 'tx-1', amount: 3000, categoryId: 'cat-b' }, amount: 3000 },
      { transaction: { id: 'tx-2', amount: 7000, categoryId: 'cat-b' }, amount: 7000 },
    ],
  });
  check(
    'merge split: one update, one delete and the payment id list in one batch',
    merged.length === 3 &&
      merged[0].type === 'update' &&
      merged[0].row.amount === 10000 &&
      merged[0].row.categoryId === 'cat-a' &&
      merged[1].type === 'delete' &&
      merged[1].row.id === 'tx-2' &&
      merged[2].entity === 'payment' &&
      merged[2].row.transactionIds === '[]',
    JSON.stringify(merged),
  );

  const mergedBill = mergeSplitEntries({
    entity: 'billPayment',
    payment: { id: 'bp-1', amount: 1000, transactionId: 'b1' },
    split: [
      { transaction: { id: 'b1', amount: -400 } },
      { transaction: { id: 'b2', amount: -600 } },
    ],
  });
  check(
    'merge split: a bill payment keeps its negative sign',
    mergedBill[0].row.amount === -1000 && mergedBill[2].entity === 'billPayment',
    JSON.stringify(mergedBill.map((entry) => [entry.entity, entry.type, entry.row.amount])),
  );

  const ambiguous = matchGroups(
    { date: day(3), amount: 10000, payee: 'Unknown' },
    deposit,
  );
  check(
    'split deposits: a distant group is offered but not auto-linked',
    ambiguous.length > 0 && ambiguous.every((group) => !group.confident),
    JSON.stringify(ambiguous.map((group) => group.confident)),
  );
}

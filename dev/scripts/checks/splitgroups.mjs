// Split transactions: even shares, the sum rule, and the plan that decides
// which saved rows an edit updates, adds or removes.
import {
  groupRows,
  signedSplitAmount,
  splitEvenly,
  splitLines,
  splitPlan,
  splitProblem,
  splitTotal,
} from '../../../js/splits.js';

export default function splitGroupChecks(check) {
  const shares = splitEvenly(1000, 3);
  check(
    'split: three even shares keep every cent',
    shares.join(',') === '333,333,334' && splitTotal(shares.map((amount) => ({ amount }))) === 1000,
    JSON.stringify(shares),
  );

  const lines = [
    { id: 'a', categoryId: 'food', amount: 700 },
    { id: '', categoryId: 'home', amount: 300 },
  ];
  check(
    'split: the lines must add up to the transaction amount',
    splitProblem(lines, 1000) === '' &&
      splitProblem(lines, 1200).includes('add to 10.00') &&
      splitProblem([{ amount: 1000 }], 1000).includes('at least two') &&
      splitProblem([...lines, { amount: 0 }], 1000).includes('above zero'),
    JSON.stringify([splitProblem(lines, 1200), splitProblem(lines, 1000)]),
  );

  const plan = splitPlan({
    existing: [
      { id: 'a', categoryId: 'food', amount: -700 },
      { id: 'b', categoryId: 'home', amount: -300 },
      { id: 'c', categoryId: 'misc', amount: -50 },
    ],
    lines: [
      { id: 'b', categoryId: 'home', amount: 400 },
      { id: '', categoryId: 'car', amount: 600 },
    ],
  });
  check(
    'split: an edit keeps saved ids, adds new lines and drops what was removed',
    plan.keep.length === 1 &&
      plan.keep[0].id === 'b' &&
      plan.keep[0].categoryId === 'home' &&
      plan.add.length === 1 &&
      plan.add[0].amount === 600 &&
      plan.remove.length === 2 &&
      plan.remove.map((row) => row.id).sort().join(',') === 'a,c',
    JSON.stringify(plan),
  );

  const rows = [
    { id: 'a', splitGroupId: 'g1', amount: -700, categoryId: 'food' },
    { id: 'b', splitGroupId: 'g1', amount: -300, categoryId: 'home' },
    { id: 'c', splitGroupId: 'g2', amount: -50, categoryId: 'misc', deleted: true },
    { id: 'd', amount: -10 },
  ];
  const group = groupRows(rows, 'g1');
  check(
    'split: a group reads only its live rows',
    group.length === 2 &&
      groupRows(rows, 'g2').length === 0 &&
      groupRows(rows, '').length === 0 &&
      splitLines(group)[0].amount === 700 &&
      signedSplitAmount(700, 'expense') === -700 &&
      signedSplitAmount(700, 'income') === 700,
    JSON.stringify({ group, lines: splitLines(group) }),
  );

  const converting = splitPlan({
    existing: [{ id: 'single', categoryId: 'food', amount: -1000 }],
    lines: [
      { id: 'single', categoryId: 'food', amount: 600 },
      { id: '', categoryId: 'home', amount: 400 },
    ],
  });
  check(
    'split: turning one row into a group reuses the row it came from',
    converting.keep.length === 1 &&
      converting.keep[0].id === 'single' &&
      converting.add.length === 1 &&
      converting.remove.length === 0,
    JSON.stringify(converting),
  );
}

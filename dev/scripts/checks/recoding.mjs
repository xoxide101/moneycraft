// Bulk category recoding: prefix moves, conflicts, and the personal income
// migration from the old 3xxx codes into the pack's 43xx range.

import { recodeEntries, recodePlan } from '../../../js/recoding.js';
import { personalIncomeRecodePlan } from '../../../js/personalcatalog.js';

export default function recodingChecks(check) {
  const categories = [
    { id: 'c1', name: 'Rent', code: '5100', kind: 'expense' },
    { id: 'c2', name: 'Utilities', code: '5110', kind: 'expense' },
    { id: 'c3', name: 'Office', code: '6100', kind: 'expense' },
    { id: 'c4', name: 'Sales', code: '4000', kind: 'income' },
  ];

  const plan = recodePlan(categories, { from: '51', to: '61' });
  check(
    'recoding: a prefix move keeps the rest of the code',
    plan.moves.length === 1 &&
      plan.moves[0].from === '5110' &&
      plan.moves[0].to === '6110' &&
      plan.moves[0].category.id === 'c2',
    JSON.stringify(plan.moves.map((move) => [move.from, move.to])),
  );
  check(
    'recoding: a target code already in use is a conflict, not a duplicate',
    plan.conflicts.length === 1 &&
      plan.conflicts[0].from === '5100' &&
      plan.conflicts[0].to === '6100' &&
      plan.conflicts[0].holder.id === 'c3',
    JSON.stringify(plan.conflicts.map((row) => [row.from, row.to])),
  );
  check(
    'recoding: the kind filter leaves the other kind alone',
    recodePlan(categories, { from: '4', to: '8', kind: 'expense' }).moves.length === 0,
    JSON.stringify(recodePlan(categories, { from: '4', to: '8', kind: 'expense' })),
  );
  check(
    'recoding: an empty prefix explains itself instead of moving everything',
    recodePlan(categories, { from: '', to: '9' }).moves.length === 0 &&
      Boolean(recodePlan(categories, { from: '', to: '9' }).problem),
    JSON.stringify(recodePlan(categories, { from: '', to: '9' })),
  );
  check(
    'recoding: a plan becomes one update row per category',
    recodeEntries(plan.moves).length === 1 &&
      recodeEntries(plan.moves)[0].entity === 'category' &&
      recodeEntries(plan.moves)[0].type === 'update' &&
      recodeEntries(plan.moves)[0].row.code === '6110',
    JSON.stringify(recodeEntries(plan.moves)),
  );
  const tooLong = recodePlan(
    [{ id: 'c6', name: 'Long code', code: '5100', kind: 'expense' }],
    { from: '51', to: '123456789012345' },
  );
  check(
    'recoding: a target longer than 16 characters is a conflict, not a write',
    tooLong.moves.length === 0 &&
      tooLong.conflicts.length === 1 &&
      tooLong.conflicts[0].reason === 'too long',
    JSON.stringify(tooLong.conflicts.map((row) => [row.from, row.to, row.reason])),
  );
  check(
    'recoding: a deleted category keeps its old code',
    recodePlan(
      [...categories, { id: 'c5', name: 'Old', code: '5120', kind: 'expense', deleted: true }],
      { from: '512', to: '612' },
    ).moves.length === 0,
  );

  const personal = [
    { id: 'p1', name: 'Salary & wages', code: '3100', kind: 'income' },
    { id: 'p2', name: 'Groceries', code: '7200', kind: 'expense' },
    { id: 'p3', name: 'Consulting', code: '3900', kind: 'income' },
  ];
  const income = personalIncomeRecodePlan(personal);
  check(
    'recoding: old personal income codes move to their 43xx code',
    income.moves.length === 1 &&
      income.moves[0].from === '3100' &&
      income.moves[0].to === '4300' &&
      income.skipped.length === 0,
    JSON.stringify(income.moves.map((move) => [move.from, move.to])),
  );
  const blocked = personalIncomeRecodePlan([
    ...personal,
    { id: 'p4', name: 'Already new', code: '4300', kind: 'income' },
  ]);
  check(
    'recoding: a taken 43xx code is skipped, not overwritten',
    blocked.moves.length === 0 &&
      blocked.skipped.length === 1 &&
      blocked.skipped[0].from === '3100',
    JSON.stringify(blocked.skipped.map((row) => [row.from, row.to])),
  );
  check(
    'recoding: a personal income name outside the pack is left alone',
    personalIncomeRecodePlan([{ id: 'x', name: 'Consulting', code: '3900', kind: 'income' }])
      .moves.length === 0,
  );
}

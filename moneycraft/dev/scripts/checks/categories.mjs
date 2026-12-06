// Changing a category's kind is allowed, but the form has to say how much
// already-saved data changes side with it.

import { categoryKindMove } from '../../../js/model.js';

export default async function categoryChecks(check) {
  const data = {
    categories: [{ id: 'c1', name: 'Sales', kind: 'income' }],
    transactions: [
      { id: 't1', categoryId: 'c1' },
      { id: 't2', categoryId: 'c2' },
      { id: 't3', categoryId: 'c1', deleted: true },
    ],
    invoiceLines: [
      { id: 'l1', categoryId: 'c1' },
      { id: 'l2', categoryId: 'c1' },
    ],
    billLines: [{ id: 'b1', categoryId: 'c1' }],
    estimateLines: [],
    purchaseOrderLines: [],
    recurringLines: [{ id: 'r1', categoryId: 'c1' }],
    budgets: [{ id: 'budget', categoryId: 'c1' }],
  };

  const move = categoryKindMove(data, 'c1', 'expense');
  check(
    'categories: a kind change counts the rows that move',
    move &&
      move.from === 'income' &&
      move.to === 'expense' &&
      move.transactions === 1 &&
      move.documentLines === 4 &&
      move.budgets === 1 &&
      move.total === 6,
    JSON.stringify(move),
  );
  check(
    'categories: no warning when the kind is unchanged',
    categoryKindMove(data, 'c1', 'income') === null,
  );
  check(
    'categories: an unknown category has nothing to move',
    categoryKindMove(data, 'missing', 'expense') === null,
  );
}

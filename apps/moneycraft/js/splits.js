// Split transactions: one payment or deposit, several categories.
//
// A split is stored as ordinary register rows that share a splitGroupId. That
// keeps every report, the reconciliation matcher and the import pipeline
// working on plain rows; only the editor and the register list know to treat
// the group as one entry. All arithmetic here is pure so the check suite can
// run it without a browser.

/** The group's live rows, in register order. */
export function groupRows(transactions = [], groupId = '') {
  if (!groupId) return [];
  return transactions.filter((row) => !row.deleted && row.splitGroupId === groupId);
}

/** Every split group in the book, keyed by its id. */
export function groupIndex(transactions = []) {
  const index = new Map();
  for (const row of transactions) {
    if (row.deleted || !row.splitGroupId) continue;
    if (!index.has(row.splitGroupId)) index.set(row.splitGroupId, []);
    index.get(row.splitGroupId).push(row);
  }
  return index;
}

/** The editor's lines for a saved group: positive amounts, category per line. */
export function splitLines(rows = []) {
  return rows.map((row) => ({
    id: row.id || '',
    categoryId: row.categoryId || '',
    amount: Math.abs(Math.round(Number(row.amount) || 0)),
  }));
}

export function splitTotal(lines = []) {
  return lines.reduce((total, line) => total + Math.abs(Math.round(Number(line.amount) || 0)), 0);
}

/** Split an amount into `count` whole-cent lines, the last taking the remainder. */
export function splitEvenly(amount, count = 2) {
  const cents = Math.abs(Math.round(Number(amount) || 0));
  const parts = Math.max(1, Math.round(Number(count) || 1));
  const each = Math.floor(cents / parts);
  return Array.from({ length: parts }, (_, index) =>
    index === parts - 1 ? cents - each * (parts - 1) : each,
  );
}

/**
 * The first problem with a split, or '' when it can be saved. The lines must
 * add up exactly to the transaction amount: a split may not create or hide a
 * cent, because the bank statement only has the one figure.
 */
export function splitProblem(lines = [], amount = 0) {
  if (!Array.isArray(lines) || lines.length < 2) return 'A split needs at least two lines.';
  if (lines.some((line) => !(Math.round(Number(line.amount) || 0) > 0))) {
    return 'Every split line needs an amount above zero.';
  }
  const total = splitTotal(lines);
  const target = Math.abs(Math.round(Number(amount) || 0));
  if (total !== target) {
    return `The split lines add to ${(total / 100).toFixed(2)} but the transaction is ${(target / 100).toFixed(2)}.`;
  }
  return '';
}

/**
 * How a save should treat the group: which saved rows to update in place,
 * which lines are new, and which rows the edit dropped. Reusing ids keeps the
 * server's history for a line that only changed amount or category.
 */
export function splitPlan({ existing = [], lines = [] } = {}) {
  const ids = new Set(existing.map((row) => row.id));
  const used = new Set();
  const keep = [];
  const add = [];
  for (const line of lines) {
    const id = line.id && ids.has(line.id) && !used.has(line.id) ? line.id : '';
    if (id) {
      used.add(id);
      keep.push({ id, categoryId: line.categoryId || null, amount: Math.abs(Math.round(Number(line.amount) || 0)) });
    } else {
      add.push({ categoryId: line.categoryId || null, amount: Math.abs(Math.round(Number(line.amount) || 0)) });
    }
  }
  const remove = existing.filter((row) => !used.has(row.id));
  return { keep, add, remove };
}

/** The signed amount for a line, in the direction of the transaction. */
export function signedSplitAmount(amount, type) {
  const cents = Math.abs(Math.round(Number(amount) || 0));
  return type === 'income' ? cents : -cents;
}

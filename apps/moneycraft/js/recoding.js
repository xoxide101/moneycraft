// Recoding chart codes in bulk, as a plan first. Settings previews exactly
// which categories would change, then writes the same rows, so a renumber is
// never a surprise edit to a code someone else already read off a report.

const norm = (value) => String(value || '').trim();
const upper = (value) => norm(value).toUpperCase();

/**
 * Categories whose code starts with `from`, and what they would become. The
 * rest of the code is kept: 5100 → 6100, 5110 → 6110. A target code another
 * category already uses is a conflict, not a guess — two categories on one
 * code would make every report ambiguous — and so is a code longer than the
 * 16 characters storage allows. Both are left alone and reported.
 */
export function recodePlan(categories = [], { from = '', to = '', kind = 'all' } = {}) {
  const prefix = norm(from);
  const target = norm(to);
  if (!prefix || !target) {
    return {
      moves: [],
      conflicts: [],
      problem: 'Give both the code prefix to change and the prefix to change it to.',
    };
  }
  if (upper(prefix) === upper(target)) {
    return {
      moves: [],
      conflicts: [],
      problem: 'Those two prefixes are the same, so nothing would change.',
    };
  }

  const live = (categories || []).filter((row) => row && !row.deleted);
  const taken = new Map(live.map((row) => [upper(row.code), row]));
  const moves = [];
  const conflicts = [];
  for (const category of live) {
    const code = norm(category.code);
    if (!upper(code).startsWith(upper(prefix))) continue;
    if (kind !== 'all' && category.kind !== kind) continue;
    const next = `${target}${code.slice(prefix.length)}`;
    if (next === code) continue;
    // Category codes are at most 16 characters in storage.
    if (next.length > 16) {
      conflicts.push({ category, from: code, to: next, holder: null, reason: 'too long' });
      continue;
    }
    const holder = taken.get(upper(next));
    if (holder && holder.id !== category.id) {
      conflicts.push({ category, from: code, to: next, holder });
      continue;
    }
    moves.push({ category, from: code, to: next });
  }

  return {
    moves,
    conflicts,
    problem:
      moves.length || conflicts.length ? '' : 'No category code starts with that prefix.',
  };
}

/** The rows state.commitMany writes for a plan. */
export function recodeEntries(moves = []) {
  return moves.map(({ category, to }) => ({
    entity: 'category',
    type: 'update',
    row: { ...category, code: to },
  }));
}

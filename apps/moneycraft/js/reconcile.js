// Bank reconciliation helpers.
//
// Imported statement rows and register rows are ordinary data, so matching is
// deliberately conservative: the amount must be identical, the date within a
// few days, and the payee either similar or the candidate still uncleared.
// A confident match is linked by hash instead of copied, which makes importing
// overlapping statements idempotent.

const DAY_MS = 24 * 60 * 60 * 1000;

export const MATCH_DAYS = 3;
export const MATCH_SCORE = 90;

/** Lowercase words only, so "ACME  COFFEE #12" and "Acme Coffee" compare. */
export function normalizePayee(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function dayNumber(value) {
  const text = String(value || '').slice(0, 10);
  const date = new Date(`${text}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : Math.floor(date.getTime() / DAY_MS);
}

/** FNV-1a over the normalised bank identity, as a short stable string. */
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value.toString(16).padStart(8, '0');
}

/**
 * Stable fingerprint of a statement row. It never includes the row id, because
 * the same bank row imported twice has a different id but must match itself.
 */
export function fingerprint(row) {
  const date = String(row?.date || '').slice(0, 10);
  const amount = Math.round(Number(row?.amount) || 0);
  const payee = normalizePayee(row?.payee);
  return `mc1-${hash(`${date}|${amount}|${payee}`)}`;
}

function tokens(value) {
  return new Set(normalizePayee(value).split(' ').filter(Boolean));
}

function payeeScore(left, right) {
  const a = normalizePayee(left);
  const b = normalizePayee(right);
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (a.includes(b) || b.includes(a)) return 2;
  const one = tokens(a);
  const two = tokens(b);
  for (const token of one) if (token.length > 2 && two.has(token)) return 1;
  return 0;
}

function dateDistance(left, right) {
  const a = dayNumber(left);
  const b = dayNumber(right);
  if (a === null || b === null) return Infinity;
  return Math.abs(a - b);
}

/**
 * Best register rows for one imported row. Same amount is mandatory; date and
 * payee only rank the candidates. `confident` is the only signal the importer
 * uses to auto-link, so an ambiguous same-amount row is left for a person.
 */
export function matchCandidates(imported, existingTransactions = [], { days = MATCH_DAYS } = {}) {
  const amount = Math.round(Number(imported?.amount) || 0);
  const candidates = [];

  for (const tx of existingTransactions) {
    if (!tx || tx.deleted) continue;
    if (Math.round(Number(tx.amount) || 0) !== amount) continue;
    const distance = dateDistance(imported?.date, tx.date);
    if (distance > days) continue;
    const payee = payeeScore(imported?.payee, tx.payee);
    const score = 100 - distance * 12 + payee * 15;
    candidates.push({
      transaction: tx,
      score,
      dayDiff: distance,
      payeeScore: payee,
      // Exact day + same payee, or an uncleared row on the same day, is safe to
      // link. A cleared row with a different payee stays only "possible".
      confident: (payee >= 1 && score >= MATCH_SCORE) || (distance === 0 && !tx.cleared),
      reason:
        distance === 0
          ? payee
            ? 'same day and payee'
            : 'same day'
          : `${distance} day${distance === 1 ? '' : 's'} apart${payee ? ' and similar payee' : ''}`,
    });
  }

  return candidates.sort((a, b) => b.score - a.score || String(a.transaction.date).localeCompare(String(b.transaction.date)));
}

/**
 * One statement row that is really several register rows: a split payment, or a
 * deposit made of two invoices. Same amount is mandatory (they must add up),
 * each row is on the same side, and the group has to be close to the statement
 * date. Only groups marked confident are linked automatically; the rest are
 * left for a person, exactly like an ambiguous single row.
 */
export function matchGroups(
  imported,
  existingTransactions = [],
  { days = MATCH_DAYS, maxRows = 3, limit = 18, exclude = null } = {},
) {
  const target = Math.round(Number(imported?.amount) || 0);
  if (!target) return [];
  const wanted = Math.abs(target);
  const sign = Math.sign(target);
  // Ids already linked to an earlier statement row in the same file; one set of
  // register rows must never clear twice.
  const skip = exclude instanceof Set ? exclude : new Set(exclude || []);
  const pool = [];
  for (const tx of existingTransactions) {
    if (!tx || tx.deleted || skip.has(tx.id)) continue;
    const amount = Math.round(Number(tx.amount) || 0);
    if (Math.sign(amount) !== sign) continue;
    const value = Math.abs(amount);
    if (value >= wanted) continue;
    const distance = dateDistance(imported?.date, tx.date);
    if (distance > days) continue;
    pool.push({
      transaction: tx,
      value,
      dayDiff: distance,
      payee: payeeScore(imported?.payee, tx.payee),
    });
  }
  if (pool.length < 2) return [];
  pool.sort((a, b) => b.value - a.value);

  const found = [];
  const walk = (start, chosen, total) => {
    if (found.length >= 6) return;
    if (chosen.length >= 2 && total === wanted) {
      const dayDiff = Math.max(...chosen.map((row) => row.dayDiff));
      const payee = Math.max(...chosen.map((row) => row.payee));
      // Being on the same day is not enough: two unrelated rows that happen to
      // add up must not swallow a real deposit. Require a payee match, or an
      // uncleared row, so a person can still confirm the rest.
      const anyUncleared = chosen.some((row) => !row.transaction.cleared);
      found.push({
        transactions: chosen.map((row) => row.transaction),
        total: target,
        dayDiff,
        payee,
        confident: dayDiff <= 1 && (payee >= 1 || anyUncleared),
        reason: `${chosen.length} register rows add to this deposit`,
      });
      return;
    }
    if (chosen.length >= maxRows || start >= pool.length) return;
    for (let index = start; index < Math.min(pool.length, limit); index += 1) {
      const row = pool[index];
      if (total + row.value > wanted) continue;
      chosen.push(row);
      walk(index + 1, chosen, total + row.value);
      chosen.pop();
      if (found.length >= 6) return;
    }
  };
  walk(0, [], 0);
  return found.sort((a, b) => a.dayDiff - b.dayDiff || b.payee - a.payee);
}

/** An exact row already in the register, by hash or by bank identity. */
export function findDuplicate(imported, existingTransactions = []) {
  const hashValue = imported?.importHash || fingerprint(imported);
  const date = String(imported?.date || '').slice(0, 10);
  const amount = Math.round(Number(imported?.amount) || 0);
  const payee = normalizePayee(imported?.payee);

  for (const tx of existingTransactions) {
    if (!tx || tx.deleted) continue;
    if (tx.importHash && tx.importHash === hashValue) return tx;
    if (String(tx.date || '').slice(0, 10) !== date) continue;
    if (Math.round(Number(tx.amount) || 0) !== amount) continue;
    const other = normalizePayee(tx.payee);
    // Bank descriptions often add a store number or punctuation. Same day and
    // amount plus an exact/contained payee is the same statement row.
    if (!payee || !other || payee === other || payee.includes(other) || other.includes(payee)) {
      return tx;
    }
  }
  return null;
}

/** Cleared, posted, and pending totals for a statement cut-off. */
export function reconcileSummary(account, transactions = [], upTo, statementBalance = null) {
  const limit = String(upTo || '9999-12-31').slice(0, 10);
  const own = transactions.filter(
    (tx) => tx && !tx.deleted && tx.accountId === account?.id && String(tx.date).slice(0, 10) <= limit,
  );
  const clearedRows = own.filter((tx) => tx.cleared);
  const pending = own
    .filter((tx) => !tx.cleared)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const cleared = (Number(account?.openingBalance) || 0) + clearedRows.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const book = (Number(account?.openingBalance) || 0) + own.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const entered = statementBalance !== null && statementBalance !== undefined && statementBalance !== '';
  const difference = entered ? Number(statementBalance) - cleared : 0;

  return {
    accountId: account?.id || '',
    upTo: limit,
    cleared,
    book,
    difference,
    entered,
    balanced: entered && difference === 0,
    clearedRows,
    pending,
    clearedCount: clearedRows.length,
    pendingCount: pending.length,
  };
}

/** Ids saved with a reconciliation: the rows that were cleared at that cut-off. */
export function transactionIdsFor(accountId, transactions = [], upTo) {
  const limit = String(upTo || '9999-12-31').slice(0, 10);
  return transactions
    .filter(
      (tx) =>
        tx &&
        !tx.deleted &&
        tx.accountId === accountId &&
        tx.cleared &&
        String(tx.date).slice(0, 10) <= limit,
    )
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)))
    .map((tx) => tx.id);
}

/** True when the row is inside a saved reconciliation's locked period. */
export function isLocked(account, date) {
  const through = String(account?.reconciledThrough || '').slice(0, 10);
  if (!through) return false;
  return String(date || '').slice(0, 10) <= through;
}

/** Saved reconciliations for one account, newest statement first. */
export function reconciliationHistory(reconciliations = [], accountId) {
  return reconciliations
    .filter((row) => row && !row.deleted && row.accountId === accountId)
    .sort((a, b) => String(b.statementDate).localeCompare(String(a.statementDate)));
}

/** Parse the saved id list without letting a bad row break the page. */
export function savedIds(reconciliation) {
  try {
    const parsed = JSON.parse(reconciliation?.transactionIds || '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The rows a saved reconciliation still controls: live rows on the same
 * account, cleared, on or before its statement date. Rows deleted, moved to
 * another account, uncleared or redated since are reported as changed instead
 * of being silently counted, so a detail view cannot show "balanced" while
 * displaying rows it no longer locks.
 */
export function savedRows(reconciliation, account, transactions = []) {
  const cutoff = String(reconciliation?.statementDate || '').slice(0, 10);
  const rows = [];
  const changed = [];
  for (const id of savedIds(reconciliation)) {
    const tx = transactions.find((row) => row && row.id === id);
    if (!tx || tx.deleted) {
      changed.push({ id, reason: 'deleted' });
      continue;
    }
    if (tx.accountId !== account?.id) {
      changed.push({ id, reason: 'moved to another account' });
      continue;
    }
    if (!tx.cleared) {
      changed.push({ id, reason: 'no longer cleared' });
      continue;
    }
    if (cutoff && String(tx.date || '').slice(0, 10) > cutoff) {
      changed.push({ id, reason: 'dated after the statement' });
      continue;
    }
    rows.push(tx);
  }
  rows.sort(
    (a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id).localeCompare(String(b.id)),
  );
  let running = Number(account?.openingBalance) || 0;
  const lines = rows.map((tx) => {
    running += Number(tx.amount) || 0;
    return { tx, running };
  });
  return {
    rows: lines,
    changed,
    closing: running,
    drift: reconciliation ? running - (Number(reconciliation.clearedBalance) || 0) : 0,
  };
}

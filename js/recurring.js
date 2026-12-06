// Recurring rules: date arithmetic only, so it can be tested without a DOM.
//
// A rule stores the next date it should post on. Advancing keeps the original
// day of the month ("rent on the 31st" stays the 31st, clamped to the month's
// last day), rather than drifting to the 28th for ever.

export const FREQUENCIES = [
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Every year' },
];

const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };

function pad(value) {
  return String(value).padStart(2, '0');
}

function isoOf(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addPeriod(iso, frequency, anchorDay) {
  const text = String(iso || '').slice(0, 10);
  const base = new Date(`${text}T12:00:00`);
  if (Number.isNaN(base.getTime())) return null;

  if (frequency === 'weekly') {
    base.setDate(base.getDate() + 7);
    return isoOf(base);
  }

  const months = MONTHS[frequency] ?? 0;
  if (!months) return null;

  const day = Number(anchorDay) || base.getDate();
  const target = new Date(base.getFullYear(), base.getMonth() + months, 1, 12);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return isoOf(target);
}

export function isDue(rule, today) {
  if (!rule || rule.deleted || rule.active === false) return false;
  if (!rule.nextDate) return false;
  return String(rule.nextDate).slice(0, 10) <= String(today).slice(0, 10);
}

export function dueRules(rules, today) {
  return (rules || []).filter((rule) => isDue(rule, today));
}

/**
 * Every date to post for one rule up to `today`, plus the rule's next date.
 * Capped so a rule left dormant for years cannot post hundreds of rows.
 */
export function planPosting(rule, today, limit = 60) {
  const stop = String(today || '').slice(0, 10);
  const anchor = Number(String(rule?.nextDate || '').slice(8, 10)) || undefined;
  const dates = [];
  let nextDate = rule?.nextDate;

  let guard = 0;
  while (nextDate && nextDate <= stop && guard < limit) {
    dates.push(nextDate);
    nextDate = addPeriod(nextDate, rule.frequency, anchor);
    guard += 1;
  }

  return { dates, nextDate: nextDate || rule?.nextDate || null };
}

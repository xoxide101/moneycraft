// Small dependency-free helpers shared by every view.

/* ---------------------------------------------------------------- DOM */

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function')
      node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

/* -------------------------------------------------------------- money */

export function fmtMoney(cents, currency = 'USD') {
  const value = (Number(cents) || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency || ''} ${value.toFixed(2)}`.trim();
  }
}

/** "1,234.56", "$12", "-8.5" -> cents. Returns null when unparseable. */
export function parseMoney(input) {
  if (typeof input === 'number') return Math.round(input * 100);
  let text = String(input ?? '').trim();
  if (!text) return null;
  const negative = /^\(.*\)$/.test(text) || text.startsWith('-');
  text = text.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!text) return null;
  const hasDot = text.includes('.');
  const hasComma = text.includes(',');
  if (hasDot && hasComma) {
    // Whichever separator comes last is the decimal one.
    if (text.lastIndexOf(',') > text.lastIndexOf('.')) text = text.replace(/\./g, '').replace(',', '.');
    else text = text.replace(/,/g, '');
  } else if (hasComma) {
    // "1,234" is thousands; "12,5" is a decimal comma.
    text = /,\d{1,2}$/.test(text) && text.length <= 6 ? text.replace(',', '.') : text.replace(/,/g, '');
  }
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return Math.round((negative ? -value : value) * 100);
}

/** Quantity is stored in hundredths: 150 -> "1.5". */
export function fmtQty(hundredths) {
  const value = (Number(hundredths) || 0) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, '');
}

export function parseQty(input) {
  const text = String(input ?? '').trim().replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/* -------------------------------------------------------------- dates */

/**
 * One date format for everything that is stored: YYYY-MM-DD, and a real day.
 * `2026-02-30` looks like ISO but is not a date, so it is rejected here rather
 * than stored and quietly rolled into March by whichever code reads it next.
 */
export function isIsoDate(value) {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T12:00:00`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** Normalises a year/month/day to ISO, or null when that day does not exist. */
function isoDay(year, month, day) {
  const text = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
    day,
  ).padStart(2, '0')}`;
  return isIsoDate(text) ? text : null;
}

/**
 * A message for a date field on a form, or '' when it is fine. `required`
 * separates a blank optional date (due date, expiry) from a missing one.
 */
export function dateProblem(value, { field = 'Date', required = true } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return required ? `${field} is required.` : '';
  return isIsoDate(text) ? '' : `${field} must be a real date (YYYY-MM-DD).`;
}

/** The date-shaped fields on any stored row, for the write-time check. */
export const DATE_FIELD_LABELS = {
  date: 'Date',
  issueDate: 'Issue date',
  dueDate: 'Due date',
  expectedDate: 'Expected date',
  nextDate: 'Next date',
  expiryDate: 'Expiry date',
  startDate: 'Start date',
  endDate: 'End date',
  statementDate: 'Statement date',
  paidDate: 'Paid date',
  receivedDate: 'Received date',
  refundDate: 'Refund date',
  refundedAt: 'Refund date',
  sentOn: 'Sent date',
  lastReminderOn: 'Reminder date',
  reconciledThrough: 'Reconciled through',
};

/**
 * A malformed date anywhere on a row, named for the person, or ''. This is the
 * last line of defence: every save goes through it, so a form that forgets a
 * check still cannot store `12/04/2026` or `2026-02-30`.
 */
export function dateFieldsProblem(row) {
  for (const [key, label] of Object.entries(DATE_FIELD_LABELS)) {
    const value = row?.[key];
    if (value === null || value === undefined || value === '') continue;
    if (!isIsoDate(value)) return `${label} must be a real date (YYYY-MM-DD).`;
  }
  return '';
}

/** A percentage typed as text, such as a tax rate: 0–100, or blank. */
export function percentProblem(value, { field = 'Tax %', min = 0, max = 100 } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const number = Number(text.replace(',', '.'));
  if (!Number.isFinite(number) || number < min || number > max) {
    return `${field} must be between ${min} and ${max}.`;
  }
  return '';
}

/** A tax rate already stored in basis points: integer, 0–10000. */
export function taxBpProblem(value, { field = 'Tax %' } = {}) {
  const basisPoints = Number(value);
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) {
    return `${field} must be between 0 and 100.`;
  }
  return '';
}

/** A stored tax rate where null/blank means "use the header rate". */
export function taxBpFieldProblem(value, { field = 'Tax %' } = {}) {
  if (value === null || value === undefined || value === '') return '';
  return taxBpProblem(value, { field });
}

/** Line 1, line 2 … so a bad rate points at the row the person typed it in. */
export function lineTaxProblem(lines, { field = 'Line' } = {}) {
  for (const [index, line] of (lines || []).entries()) {
    const problem = taxBpFieldProblem(line?.taxBp, { field: `${field} ${index + 1} tax %` });
    if (problem) return problem;
  }
  return '';
}

/** A stored budget month: YYYY-MM, 01–12. */
export function monthProblem(value, { field = 'Month', required = false } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return required ? `${field} is required.` : '';
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(text) ? '' : `${field} must be a month (YYYY-MM).`;
}

/**
 * Everything the storage layer insists on, whatever form produced the row: a
 * real date, a real month, a tax rate that is whole basis points in range.
 */
export function rowFormatProblem(row) {
  return (
    dateFieldsProblem(row) ||
    monthProblem(row?.month, { required: false }) ||
    taxBpFieldProblem(row?.taxBp)
  );
}

/** A currency code as the documents and accounts store it. */
export function currencyProblem(value, { field = 'Currency', required = false } = {}) {
  const text = String(value ?? '').trim().toUpperCase();
  if (!text) return required ? `${field} is required.` : '';
  return /^[A-Z]{3}$/.test(text) ? '' : `${field} must be a three-letter code such as USD.`;
}

/** An email address, or '' when it is blank (most of them are optional). */
export function emailProblem(value, { field = 'Email' } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)
    ? ''
    : `${field} must look like name@example.com.`;
}

export function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function monthKey(iso = todayISO()) {
  return String(iso).slice(0, 7);
}

export function monthLabel(key) {
  const [year, month] = String(key).split('-').map(Number);
  if (!year || !month) return key;
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
}

export function shiftMonth(key, delta) {
  const [year, month] = String(key).split('-').map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function fmtDate(iso, fallback = '—') {
  if (!iso) return fallback;
  const date = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function daysBetween(fromISO, toISO = todayISO()) {
  const a = new Date(`${fromISO}T12:00:00`);
  const b = new Date(`${toISO}T12:00:00`);
  return Math.round((b - a) / 86400000);
}

/** Accepts 2026-12-04, 12/4/2026, 4/12/2026 (dayFirst) and 2026-12-04T... */
export function parseDate(input, { dayFirst = false } = {}) {
  const text = String(input ?? '').trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const [, y, m, d] = iso;
    return isoDay(Number(y), Number(m), Number(d));
  }

  const slash = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/);
  if (slash) {
    let [, a, b, y] = slash;
    if (y.length === 2) y = String(2000 + Number(y));
    const first = Number(a);
    const second = Number(b);
    const month = dayFirst ? second : first;
    const day = dayFirst ? first : second;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return isoDay(Number(y), month, day);
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    const offset = parsed.getTimezoneOffset() * 60000;
    return new Date(parsed.getTime() - offset).toISOString().slice(0, 10);
  }
  return null;
}

/* ---------------------------------------------------------------- CSV */

function sniffDelimiter(text) {
  const line = text.split(/\r?\n/, 1)[0] || '';
  const commas = (line.match(/,/g) || []).length;
  const semis = (line.match(/;/g) || []).length;
  const tabs = (line.match(/\t/g) || []).length;
  if (tabs > commas && tabs > semis) return '\t';
  return semis > commas ? ';' : ',';
}

/** RFC4180-ish parser: quoted fields, doubled quotes, embedded newlines. */
export function parseCsv(text) {
  const delimiter = sniffDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/** Cents as a plain decimal string for a CSV cell, with no currency symbol. */
export function csvMoney(cents) {
  return ((Number(cents) || 0) / 100).toFixed(2);
}

export function toCsv(rows) {
  return rows
    .map((cells) =>
      cells
        .map((cell) => {
          const text = String(cell ?? '');
          return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(','),
    )
    .join('\r\n');
}

/* --------------------------------------------------------------- misc */

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function download(name, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function debounce(fn, wait = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function sum(rows, pick) {
  return rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);
}

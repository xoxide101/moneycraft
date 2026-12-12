// Bank statement parsing, with no dependencies.
//
//   CSV  – most banks; parsed with column mapping (see views/import.js)
//   QIF  – Quicken / MS Money exports, also written by many banks
//   OFX  – Open Financial Exchange (.ofx, .qfx), used by banks and Quicken
//
// Every parser returns the same shape: [{ date: 'YYYY-MM-DD', payee, amount, memo }]
// where amount is signed integer cents (negative = money out).

import { parseDate, parseMoney } from './lib.js';

export function detectFormat(text, fileName = '') {
  const extension = String(fileName).toLowerCase().split('.').pop();
  const head = text.slice(0, 2000);

  if (/OFXHEADER|<OFX[ >]/i.test(head)) return 'ofx';
  if (/^!Type:/im.test(text)) return 'qif';
  if (extension === 'ofx' || extension === 'qfx' || extension === 'qbo') return 'ofx';
  if (extension === 'qif') return 'qif';
  return 'csv';
}

/** QIF: single-letter fields, '^' ends a record. Amounts are signed. */
export function parseQif(text) {
  const bookings = [];
  let current = null;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    const code = line[0];
    const value = line.slice(1).trim();

    if (code === 'D') {
      current = { date: parseDate(value), payee: '', amount: 0, memo: '' };
      bookings.push(current);
    } else if (code === '^') {
      current = null;
    } else if (current) {
      if (code === 'P') current.payee = value;
      else if (code === 'T') current.amount = parseMoney(value) ?? 0;
      else if (code === 'M') current.memo = value;
    }
  }

  return bookings
    .filter((row) => row.date && row.amount)
    .map((row) => ({ ...row, payee: row.payee || 'Imported' }));
}

function ofxDate(value) {
  const digits = String(value || '').replace(/[^0-9]/g, '');
  if (digits.length >= 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return parseDate(value);
}

/**
 * OFX 2.x is XML; OFX 1.x is SGML where closing tags are optional, so each
 * record is read up to the next <STMTTRN> or the end of the list.
 */
export function parseOfx(text) {
  const blocks = text.match(/<STMTTRN>[\s\S]*?(?=<STMTTRN>|<\/BANKTRANLIST>|<\/STMTTRN>|$)/gi) || [];

  return blocks
    .map((block) => {
      const tag = (name) => {
        const match = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'));
        return match ? match[1].trim() : '';
      };
      return {
        date: ofxDate(tag('DTPOSTED') || tag('DTUSER') || tag('DTAVAIL')),
        payee: tag('NAME') || tag('PAYEE') || tag('TRNTYPE') || 'Imported',
        amount: parseMoney(tag('TRNAMT')) ?? 0,
        memo: tag('MEMO'),
      };
    })
    .filter((row) => row.date && row.amount);
}

/** Normalise whatever the file produced into the import pipeline's shape. */
export function rowsForFormat(text, fileName = '') {
  const format = detectFormat(text, fileName);
  if (format === 'qif') return { format, rows: parseQif(text) };
  if (format === 'ofx') return { format, rows: parseOfx(text) };
  return { format, rows: [] };
}

/** Bank payees are noisy: "POS PURCHASE 1234 SQ *COFFEE  " -> "POS PURCHASE SQ *COFFEE" */
export function cleanPayee(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+#?\d{3,}\s*/g, ' ')
    .trim()
    .slice(0, 160);
}

export const SUPPORTED_FORMATS = ['csv', 'qif', 'ofx'];

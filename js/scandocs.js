// Turn the text of an invoice, receipt or order into suggested lines, and match
// those lines to the items already in inventory.
//
// Everything here is a suggestion: the scan page fills its fields with these
// values and the person confirms or corrects them before anything is posted.
// The parser is deliberately simple — a line with a price at the end, a leading
// "2 x", a "Qty: 2" on the next line — because real invoices vary more than any
// parser can cover, and a wrong quiet guess is worse than an empty field.

import { parseDate, parseMoney, todayISO } from './lib.js';

const NOISE =
  /^(sub\s?-?total|item subtotal|items? total|order total|grand total|total|tax|sales tax|vat|gst|estimated tax|shipping|shipping & handling|delivery|freight|postage|handling|discount|coupon|promotion|balance|amount due|balance due|payment|paid|change|tip|refund|credited|gift card)/i;

const META =
  /^(sold by|seller|ship(?:ped|ping)? (?:to|from)|bill(?:ed)? to|order (?:date|placed|number|no\.?|#|id|summary|details)|invoice (?:date|number|no\.?|#|id)|due date|payment (?:method|date)|asin|sku|upc|ean|tracking|condition|unit price|qty|quantity|description|item|price|amount)\b/i;

const MONEY = /(?:[$\u00a3\u20ac]\s?\d[\d.,]*|\d[\d.,]*\s?(?:USD|EUR|GBP|CAD|AUD)|\d{1,3}(?:[.,]\d{3})*[.,]\d{2})/gi;

const STOP = new Set(['the', 'and', 'with', 'for', 'of', 'to', 'a', 'an', 'in', 'on', 'x']);

const MAX_LINES = 30;

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function words(value) {
  return new Set(
    normalize(value)
      .split(' ')
      .filter((word) => word.length > 1 && !STOP.has(word) && !/^\d+$/.test(word)),
  );
}

/** The last money amount on a line, in cents, or null. */
export function lastAmount(line) {
  const text = String(line || '');
  let found = null;
  for (const match of text.matchAll(MONEY)) {
    if (/%/.test(text[match.index + match[0].length] || '')) continue;
    const cents = parseMoney(match[0]);
    if (cents !== null) found = cents;
  }
  return found;
}

function stripAmounts(line) {
  return String(line || '')
    .replace(MONEY, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lineQuantity(line) {
  const explicit = String(line || '').match(/(?:qty|quantity)\s*[:#]?\s*(\d{1,4})\b/i);
  if (explicit) return Number(explicit[1]);
  const prefixed = String(line || '').match(/^(\d{1,4})\s*(?:of|pcs?|x|\u00d7)\s*[:#-]?\s+/i);
  if (prefixed) return Number(prefixed[1]);
  const inline = String(line || '').match(/(\d{1,3})\s*[x\u00d7]\s*(?:[$\u00a3\u20ac]|\d)/i);
  if (inline) return Number(inline[1]);
  return 1;
}

function cleanDescription(line) {
  return String(line || '')
    .replace(/^\d{1,4}\s*(?:of|pcs?|x|\u00d7)\s*[:#-]?\s+/i, '')
    .replace(/\s*[-–—]\s*(?:qty|quantity)\s*[:#]?\s*\d+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:•*|-]+|[\s.,;:•*|-]+$/g, '')
    .trim();
}

function usableDescription(value) {
  const text = String(value || '').trim();
  if (text.length < 3 || text.length > 160) return false;
  if (!/[a-z]{2}/i.test(text)) return false;
  if (/^[\d.,\s$€£-]+$/.test(text)) return false;
  return true;
}

/**
 * The best inventory item for a description. Score is how much of the item's
 * name is present plus how much of the description it explains; an SKU or
 * barcode in the text wins outright. This links a line, it never changes a total.
 */
export function bestProduct(description, products = []) {
  const wanted = words(description);
  if (!wanted.size) return null;
  const haystack = ` ${normalize(description)} `;
  let best = null;

  for (const product of products || []) {
    if (!product || product.deleted) continue;
    const name = words(`${product.name || ''} ${product.variantLabel || ''}`);
    const sku = normalize(product.sku);
    const barcode = normalize(product.barcode);
    const codeHit =
      (sku.length >= 3 && haystack.includes(` ${sku} `)) ||
      (barcode.length >= 6 && haystack.includes(barcode));
    if (!name.size && !codeHit) continue;

    let shared = 0;
    for (const word of name) if (wanted.has(word)) shared += 1;
    const coverage = name.size ? shared / name.size : 0;
    const precision = shared / wanted.size;
    let score = Math.min(1, coverage * 0.75 + precision * 0.25);
    if (codeHit) score = 1;
    if (!shared && !codeHit) continue;
    if (!best || score > best.score) {
      best = { product, score: Math.round(score * 100) / 100, reason: codeHit ? 'code' : 'name' };
    }
  }
  return best;
}

/** Items to offer for a line, best first. */
export function suggestProducts(description, products = [], limit = 3) {
  const wanted = words(description);
  if (!wanted.size) return [];
  const rows = [];
  for (const product of products || []) {
    if (!product || product.deleted) continue;
    const match = bestProduct(description, [product]);
    if (match && match.score >= 0.3) rows.push(match);
  }
  return rows.sort((a, b) => b.score - a.score).slice(0, limit);
}

function candidate(description, quantity, amountCents, products, raw) {
  const qty = Math.max(1, Math.round(Number(quantity) || 1));
  const unitPrice = Math.max(0, Math.round((Number(amountCents) || 0) / qty));
  const match = bestProduct(description, products);
  return {
    description,
    quantity: qty * 100,
    unitPrice,
    productId: match && match.score >= 0.6 ? match.product.id : null,
    match: match && match.score >= 0.35 ? match : null,
    raw: raw || '',
  };
}

/**
 * Item lines from document text. A price at the end of a line is the line
 * total; a price alone on the next line belongs to the description above it.
 */
export function parseItemLines(text, { products = [] } = {}) {
  const rows = [];
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  let pending = null;

  const push = (row) => {
    if (!row) return;
    const key = `${normalize(row.description)}|${row.unitPrice}|${row.quantity}`;
    if (rows.some((existing) => existing.key === key)) return;
    rows.push({ ...row, key });
  };

  for (const line of lines) {
    const quantityOnly = line.match(/^(?:qty|quantity)\s*[:#]?\s*(\d{1,5})\b/i);
    if (quantityOnly) {
      const target = rows[rows.length - 1];
      if (target) {
        const qty = Math.max(1, Number(quantityOnly[1]));
        const oldQty = Math.max(1, target.quantity / 100);
        target.quantity = qty * 100;
        target.unitPrice = Math.round((target.unitPrice * oldQty) / qty);
      }
      pending = null;
      continue;
    }

    if (NOISE.test(line) || META.test(line)) {
      pending = null;
      continue;
    }

    const amount = lastAmount(line);
    const description = cleanDescription(stripAmounts(line));
    const onlyMoney = amount !== null && /^[\s$\u00a3\u20ac\d.,]+$/.test(line);

    if (onlyMoney && pending) {
      push(candidate(pending.description, pending.quantity, amount, products, line));
      pending = null;
      continue;
    }

    if (amount !== null && description) {
      push(candidate(description, lineQuantity(line), amount, products, line));
      pending = null;
      continue;
    }

    if (usableDescription(description)) pending = { description, quantity: lineQuantity(line) };
    else pending = null;
  }

  return rows.slice(0, MAX_LINES);
}

/** How much two descriptions share, 0–1. Used to line a packing slip up to a PO. */
export function nameScore(left, right) {
  const a = words(left);
  const b = words(right);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / Math.max(a.size, b.size);
}

/**
 * Quantities on a packing slip, which carries no prices: a "Qty: 2" after the
 * description, "2 x Description", a description then a bare quantity, or a
 * quantity after two spaces. A trailing model number ("Ryzen 5 5600") is never
 * read as a quantity.
 */
export function parseQuantityLines(text, { products = [] } = {}) {
  const rows = [];
  let pending = '';
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const add = (description, quantity) => {
    if (!usableDescription(description) || !(Number(quantity) > 0)) return;
    const match = bestProduct(description, products);
    rows.push({
      description,
      quantity: Math.round(Number(quantity)) * 100,
      productId: match && match.score >= 0.6 ? match.product.id : null,
    });
  };

  for (const line of lines) {
    const quantityOnly = line.match(/^(?:qty|quantity|received|qty received)\s*[:#]?\s*(\d{1,5})\b/i);
    if (quantityOnly) {
      if (pending) add(pending, quantityOnly[1]);
      pending = '';
      continue;
    }
    if (NOISE.test(line)) {
      pending = '';
      continue;
    }
    const trailing = line.match(/^(.*\S)\s{2,}(?:qty\s*[:#]?\s*)?(\d{1,5})\s*(?:pcs|units|ea|each)?$/i);
    if (trailing) {
      add(cleanDescription(trailing[1]), trailing[2]);
      pending = '';
      continue;
    }
    const leading = line.match(/^(\d{1,5})\s*(?:x|\u00d7)\s+(.+)$/i);
    if (leading) {
      add(cleanDescription(leading[2]), leading[1]);
      pending = '';
      continue;
    }
    if (/^\d{1,5}$/.test(line)) {
      if (pending && !/\d\s*$/.test(pending)) add(pending, line);
      pending = '';
      continue;
    }
    if (META.test(line)) {
      pending = '';
      continue;
    }
    const description = cleanDescription(stripAmounts(line));
    pending = usableDescription(description) ? description : '';
  }
  return rows.slice(0, MAX_LINES);
}

/** Which PO lines a packing slip mentions, with the quantity it shows. */
export function matchQuantities(text, targets = [], { products = [] } = {}) {
  const parsed = parseQuantityLines(text, { products });
  if (!parsed.length) return [];
  const matches = [];
  for (const target of targets) {
    let best = null;
    for (const row of parsed) {
      const score =
        target.productId && row.productId === target.productId
          ? 1
          : nameScore(target.description, row.description);
      if (!best || score > best.score) best = { row, score };
    }
    if (best && best.score >= 0.6) {
      matches.push({
        id: target.id,
        quantity: best.row.quantity,
        description: best.row.description,
        score: Math.round(best.score * 100) / 100,
      });
    }
  }
  return matches;
}

function labelledDate(lines, pattern) {
  for (let index = 0; index < lines.length; index += 1) {
    if (!pattern.test(lines[index])) continue;
    const candidates = [lines[index], lines[index + 1] || ''];
    for (const candidateLine of candidates) {
      const iso = findDate(candidateLine);
      if (iso) return iso;
    }
  }
  return '';
}

const DATE_PATTERN =
  /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b/i;

export function findDate(text) {
  const match = String(text || '').match(DATE_PATTERN);
  if (!match) return '';
  const parsed = parseDate(match[1]);
  return parsed || '';
}

function amountFor(lines, pattern) {
  for (const line of lines) {
    if (!pattern.test(line)) continue;
    if (pattern !== TOTAL_PATTERN && TOTAL_PATTERN.test(line)) continue;
    const cents = lastAmount(line);
    if (cents !== null) return cents;
  }
  return null;
}

const TOTAL_PATTERN = /(?<!sub)(?<!sub-)(?<!sub\s)\b(order total|grand total|total due|amount due|balance due|total)\b/i;
const SUBTOTAL_PATTERN = /(?<!sub)\b(?:sub\s?-?total|item subtotal|items? total|merchandise total)\b|(?<!sub)\bsubtotal\b/i;

/** Invoice number, order number or receipt number printed in the text. */
export function guessNumber(text) {
  const source = String(text || '');
  const patterns = [
    /\b(?:invoice|receipt)\s*(?:no\.?|number|#|id)\s*[:#]?\s*([A-Z0-9][A-Z0-9._/-]{2,})/i,
    /\b(?:order|confirmation)\s*(?:no\.?|number|#|id)\s*[:#]?\s*([A-Z0-9][A-Z0-9._/-]{2,})/i,
    /\b(\d{3}-\d{7}-\d{7})\b/,
    /\b(INV[-/ ]?[A-Z0-9][A-Z0-9-]{2,})\b/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (!match) continue;
    const value = String(match[1]).trim().replace(/[.,;:]+$/, '');
    if (!value || /^(date|no|number|total|number|id)$/i.test(value)) continue;
    return value;
  }
  return '';
}

/** The vendor already in contacts whose name appears in the text. */
export function guessVendor(text, clients = []) {
  const haystack = ` ${normalize(text)} `;
  let best = null;
  for (const client of clients || []) {
    if (!client || client.deleted) continue;
    const name = normalize(client.name);
    if (name.length < 3) continue;
    if (!haystack.includes(name)) continue;
    const vendorSide = client.kind !== 'customer';
    if (
      !best ||
      (vendorSide && best.client.kind === 'customer') ||
      (vendorSide === (best.client.kind !== 'customer') && name.length > best.name.length)
    ) {
      best = { client, name, vendorSide };
    }
  }
  const soldBy = String(text || '').match(/\bsold by\s*:?\s*([^\n]{2,60})/i);
  return {
    vendorId: best?.client.id || '',
    vendorName: soldBy ? soldBy[1].trim().replace(/[.,;:]+$/, '') : '',
  };
}

/**
 * How far the form's total is from the total printed on the document, in cents,
 * or 0 when they agree within rounding. A positive gap means the form is over.
 * Missing sides produce 0: only a printed total can contradict the lines.
 */
export function totalGap(documentTotal, computedTotal, tolerance = 2) {
  if (documentTotal === null || documentTotal === undefined) return 0;
  if (computedTotal === null || computedTotal === undefined) return 0;
  const printed = Math.round(Number(documentTotal) || 0);
  const computed = Math.round(Number(computedTotal) || 0);
  if (printed <= 0) return 0;
  const difference = computed - printed;
  return Math.abs(difference) > Math.max(0, Number(tolerance) || 0) ? difference : 0;
}

/**
 * Everything the text suggests: lines, vendor, number, dates, tax rate and
 * totals. Any field can be empty, and the caller shows all of them for review.
 */
export function readDocument(text, { products = [], clients = [] } = {}) {
  const source = String(text || '');
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const items = parseItemLines(source, { products });
  const vendor = guessVendor(source, clients);

  const subtotal = amountFor(lines, SUBTOTAL_PATTERN);
  const tax = amountFor(lines, /(?<!sub)\b(?:sales tax|vat|gst|tax)\b/i);
  const total = amountFor(lines, TOTAL_PATTERN);
  let taxPct = null;
  if (tax !== null && subtotal && subtotal > 0) taxPct = Math.round((tax / subtotal) * 10000) / 100;
  else if (tax !== null && total && total > tax) taxPct = Math.round((tax / (total - tax)) * 10000) / 100;
  if (taxPct !== null && (taxPct < 0 || taxPct > 40)) taxPct = null;

  const currency = /\bUSD\b|\bUS\$/i.test(source)
    ? 'USD'
    : /\u00a3|\bGBP\b/i.test(source)
      ? 'GBP'
      : /\u20ac|\bEUR\b/i.test(source)
        ? 'EUR'
        : '';

  return {
    lines: items,
    vendorId: vendor.vendorId,
    vendorName: vendor.vendorName,
    number: guessNumber(source),
    issueDate:
      labelledDate(lines, /(?:invoice|order|receipt|purchase)\s*date|date of (?:invoice|order|purchase)|\bissued\b/i) ||
      labelledDate(lines, /\bdate\b/i),
    dueDate: labelledDate(lines, /\bdue date\b|\bpayment due\b/i) || '',
    subtotal,
    tax,
    total,
    taxPct,
    currency,
    matched: items.filter((line) => line.productId).length,
    today: todayISO(),
  };
}

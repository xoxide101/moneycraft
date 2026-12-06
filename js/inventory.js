// Inventory helpers shared by the item list, stocktake and till.
//
// On-hand is always derived from stock movements. A movement without a
// location is legacy data and belongs to Main, so existing databases keep the
// same counts after locations arrive.

import { todayISO } from './lib.js';

export const DEFAULT_LOCATION = 'Main';

export function normalizeLocation(value) {
  return String(value || '').trim() || DEFAULT_LOCATION;
}

export function movementLocation(movement) {
  return normalizeLocation(movement?.location);
}

/** Units on hand, optionally for one location. Empty location means all. */
export function onHandAt(productId, movements = [], location = '') {
  const wanted = location ? normalizeLocation(location) : '';
  let total = 0;
  for (const movement of movements) {
    if (movement.deleted || movement.productId !== productId) continue;
    if (wanted && movementLocation(movement) !== wanted) continue;
    total += Number(movement.quantity) || 0;
  }
  return total;
}

/** Every location named by an item or a movement, Main first. */
export function locations(products = [], movements = []) {
  const names = new Set([DEFAULT_LOCATION]);
  for (const product of products) {
    if (!product.deleted) names.add(normalizeLocation(product.location));
  }
  for (const movement of movements) {
    if (!movement.deleted) names.add(movementLocation(movement));
  }
  return [DEFAULT_LOCATION, ...[...names].filter((name) => name !== DEFAULT_LOCATION).sort()];
}

/** Units sold in the last `days`, using sale movements only. */
export function unitsSoldRecently(productId, movements = [], days = 30, asOf = todayISO()) {
  const end = String(asOf).slice(0, 10);
  const startDate = new Date(`${end}T12:00:00`);
  startDate.setDate(startDate.getDate() - Math.max(1, days));
  const start = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(
    startDate.getDate(),
  ).padStart(2, '0')}`;
  let sold = 0;
  for (const movement of movements) {
    if (movement.deleted || movement.productId !== productId || movement.reason !== 'sale') continue;
    const date = String(movement.date || '').slice(0, 10);
    if (date < start || date > end) continue;
    sold += Math.abs(Number(movement.quantity) || 0);
  }
  return sold;
}

/**
 * Suggested purchase quantity: enough for the lead time, plus the reorder
 * level as a safety stock. Only tracked, active items with a positive idea are
 * returned, largest need first.
 */
export function reorderSuggestions(
  products = [],
  movements = [],
  { days = 30, leadDays = 14, location = '', asOf = todayISO() } = {},
) {
  return products
    .filter(
      (product) =>
        !product.deleted && product.active !== false && product.trackStock !== false,
    )
    .map((product) => {
      const onHand = onHandAt(product.id, movements, location);
      const sold = unitsSoldRecently(product.id, movements, days, asOf);
      const velocity = sold / Math.max(1, days);
      const target = Math.ceil(velocity * leadDays) + Math.max(0, Number(product.reorderLevel) || 0);
      const suggested = Math.max(0, target - onHand);
      return { product, onHand, sold, velocity, target, suggested };
    })
    .filter((row) => row.suggested > 0)
    .sort((a, b) => b.suggested - a.suggested || String(a.product.name).localeCompare(String(b.product.name)));
}

/**
 * Cart totals that also honour a product-level tax override. With no line
 * override this is exactly model.cartTotals: one rounding on the taxable
 * subtotal. The till uses this so its display and the saved invoice agree.
 */
export function tillTotals(lines = [], taxBp = 0) {
  const lineTotal = (line) => Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 1);
  const subtotal = lines.reduce((total, line) => total + lineTotal(line), 0);
  const taxableSubtotal = lines
    .filter((line) => line.taxable !== false)
    .reduce((total, line) => total + lineTotal(line), 0);
  const explicit = lines.some((line) => line.taxBp !== null && line.taxBp !== undefined);
  const tax = explicit
    ? lines.reduce((total, line) => {
        if (line.taxable === false) return total;
        const rate = Number(line.taxBp ?? taxBp) || 0;
        return total + Math.round((lineTotal(line) * rate) / 10000);
      }, 0)
    : Math.round((taxableSubtotal * (Number(taxBp) || 0)) / 10000);
  return { subtotal, taxableSubtotal, tax, total: subtotal + tax };
}

/** Exact barcode or SKU match for a scanner or a typed code. */
export function findByCode(products = [], code = '') {
  const value = String(code || '').trim().toLowerCase();
  if (!value) return null;
  return (
    products.find(
      (product) =>
        !product.deleted &&
        (String(product.barcode || '').trim().toLowerCase() === value ||
          String(product.sku || '').trim().toLowerCase() === value),
    ) || null
  );
}

/** The label the till and item list show for a variant. */
export function displayName(product, products = []) {
  const parent = product?.variantOf
    ? products.find((row) => row.id === product.variantOf && !row.deleted)
    : null;
  const label = String(product?.variantLabel || '').trim();
  if (parent && label) return `${parent.name} — ${label}`;
  return product?.name || 'Item';
}

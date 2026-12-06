// The starter catalogue a new database gets, so Items and the till are not
// empty. The database path itself is checked against a throwaway database; these
// checks only guard the plan: unique SKUs, sane money and stock.

import { STARTER_PRODUCTS } from '../../server/seed.js';

export default function (check) {
  const skus = STARTER_PRODUCTS.map((product) => product.sku);
  check(
    'the starter catalogue has items with unique SKUs and names',
    STARTER_PRODUCTS.length >= 5 &&
      STARTER_PRODUCTS.length <= 8 &&
      new Set(skus).size === skus.length &&
      new Set(STARTER_PRODUCTS.map((product) => product.name)).size === STARTER_PRODUCTS.length &&
      skus.every((sku) => /^[A-Z0-9-]{3,40}$/.test(sku)),
    skus.join(','),
  );
  check(
    'every starter item has whole-cent prices and costs',
    STARTER_PRODUCTS.every(
      (product) =>
        Number.isInteger(product.price) &&
        product.price > 0 &&
        Number.isInteger(product.cost) &&
        product.cost >= 0 &&
        Number.isInteger(product.reorderLevel) &&
        product.reorderLevel >= 0,
    ),
    JSON.stringify(STARTER_PRODUCTS.map((product) => [product.sku, product.price, product.cost])),
  );

  const stocked = STARTER_PRODUCTS.filter((product) => product.trackStock !== false);
  const services = STARTER_PRODUCTS.filter((product) => product.trackStock === false);
  check(
    'the catalogue mixes stocked items with at least one service',
    stocked.length >= 4 &&
      services.length >= 1 &&
      services.every((product) => !product.opening) &&
      stocked.every((product) => Number.isInteger(product.opening) && product.opening >= 0),
    JSON.stringify({ stocked: stocked.length, services: services.length }),
  );
  check(
    'stocked starter items open with a count, and one opens below its reorder level',
    stocked.every((product) => product.opening > 0) &&
      stocked.some((product) => product.opening <= product.reorderLevel),
    JSON.stringify(stocked.map((product) => [product.sku, product.opening, product.reorderLevel])),
  );
}

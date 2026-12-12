// Regenerate test-data.json from the demo builder.
//
// The JSON is the dataset the app imports; buildDemo() stays as the readable
// source that keeps dates relative to the day it runs. Run this after changing
// the demo company (or on a new day if you want a fresh asOf), then commit the
// JSON. Importing rebases its dates, so it does not go stale.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDemo } from '../../js/demo.js';
import { todayISO } from '../../js/lib.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteRoot = path.resolve(here, '..', '..');

const demo = buildDemo();

// Tie every invoice line to the item it came from when the names match, so the
// imported test data can partial-refund a till sale and restock the right shelf.
const productIdByName = new Map(demo.data.products.map((row) => [row.name, row.id]));
for (const line of demo.data.invoiceLines) {
  line.productId = productIdByName.get(line.description) || null;
  // Keep a seeded return: the demo ships one part-refunded till sale.
  line.refundedQuantity = Number(line.refundedQuantity) || 0;
}

const payload = {
  app: 'moneycraft-test-data',
  version: 1,
  asOf: todayISO(),
  name: 'Northline Computer Co.',
  identities: demo.identities,
  data: demo.data,
};

const rows = Object.values(demo.data).reduce((total, list) => total + list.length, 0);
const target = path.join(siteRoot, 'test-data.json');
await fs.writeFile(target, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`test-data.json written — ${rows} rows across ${Object.keys(demo.data).length} stores, asOf ${payload.asOf}`);

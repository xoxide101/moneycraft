// Starter data for a new database: bookkeeping categories and a small item
// catalogue with opening stock, so Items and the till are not empty on a fresh
// install. Each row gets a real revision so connected clients pull it on their
// next sync.

import { randomUUID } from 'node:crypto';
import { pool } from './db.js';
import { mysqlNow } from './repo.js';

const STARTER_CATEGORIES = [
  { name: 'Groceries', kind: 'expense', color: '#5fbf8f' },
  { name: 'Rent / Mortgage', kind: 'expense', color: '#8c7ae6' },
  { name: 'Utilities', kind: 'expense', color: '#e6b45a' },
  { name: 'Transport', kind: 'expense', color: '#5aa9d6' },
  { name: 'Dining out', kind: 'expense', color: '#e07a5f' },
  { name: 'Health', kind: 'expense', color: '#d4708f' },
  { name: 'Shopping', kind: 'expense', color: '#b07ac6' },
  { name: 'Entertainment', kind: 'expense', color: '#c9a227' },
  { name: 'Subscriptions', kind: 'expense', color: '#7f8fa6' },
  { name: 'Materials', kind: 'expense', color: '#9c8b6b' },
  { name: 'Salary', kind: 'expense', color: '#4ecb8b' },
  { name: 'Other income', kind: 'income', color: '#6aa9ff' },
];

// Prices and costs are cents. `opening` is the count on the shelf at the start;
// services are not tracked and have no stock. One item (the organiser) is
// deliberately below its reorder level so the low-stock view has something in it.
export const STARTER_PRODUCTS = [
  {
    sku: 'STAT-A5',
    name: 'A5 Notebook',
    group: 'Stationery',
    barcode: '4006381333931',
    price: 899,
    cost: 420,
    reorderLevel: 12,
    opening: 40,
  },
  {
    sku: 'STAT-PEN',
    name: 'Gel Pen (black)',
    group: 'Stationery',
    barcode: '4006381333948',
    price: 349,
    cost: 120,
    reorderLevel: 24,
    opening: 120,
  },
  {
    sku: 'OFF-DESK',
    name: 'Desk Organiser',
    group: 'Office',
    barcode: '',
    price: 2499,
    cost: 1350,
    reorderLevel: 4,
    opening: 3,
  },
  {
    sku: 'ACC-USBC',
    name: 'USB-C Cable 1 m',
    group: 'Accessories',
    barcode: '4006381333955',
    price: 1499,
    cost: 650,
    reorderLevel: 10,
    opening: 25,
  },
  {
    sku: 'OFF-MARK',
    name: 'Whiteboard Marker Set',
    group: 'Office',
    barcode: '',
    price: 1199,
    cost: 500,
    reorderLevel: 6,
    opening: 14,
  },
  {
    sku: 'SVC-PRINT',
    name: 'Printing (per 100 pages)',
    group: 'Services',
    barcode: '',
    price: 1200,
    cost: 0,
    reorderLevel: 0,
    opening: 0,
    trackStock: false,
  },
  {
    sku: 'SVC-SETUP',
    name: 'On-site setup',
    group: 'Services',
    barcode: '',
    price: 4500,
    cost: 0,
    reorderLevel: 0,
    opening: 0,
    trackStock: false,
  },
];

export async function seedIfEmpty() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [counterRows] = await conn.query('SELECT value FROM sync_counter WHERE id = 1 FOR UPDATE');
    let rev = Number(counterRows[0]?.value ?? 0);
    const now = mysqlNow();
    const today = now.slice(0, 10);
    let seeded = 0;

    const [categoryRows] = await conn.query('SELECT COUNT(*) AS n FROM categories');
    if (Number(categoryRows[0]?.n ?? 0) === 0) {
      for (const category of STARTER_CATEGORIES) {
        rev += 1;
        await conn.execute(
          `INSERT INTO categories (id, name, kind, color, rev, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [randomUUID(), category.name, category.kind, category.color, rev, now, now],
        );
      }
      seeded = STARTER_CATEGORIES.length;
    }

    // Items are seeded once per database. A tombstoned item still counts as a
    // row, so a shop that deleted its starter items does not get them back.
    const [productRows] = await conn.query('SELECT COUNT(*) AS n FROM products');
    if (Number(productRows[0]?.n ?? 0) === 0) {
      for (const product of STARTER_PRODUCTS) {
        rev += 1;
        const id = randomUUID();
        await conn.execute(
          `INSERT INTO products
             (id, sku, name, product_group, barcode, location, price, cost,
              reorder_level, taxable, track_stock, active, rev, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            product.sku,
            product.name,
            product.group,
            product.barcode,
            'Main',
            product.price,
            product.cost,
            product.reorderLevel,
            1,
            product.trackStock === false ? 0 : 1,
            1,
            rev,
            now,
            now,
          ],
        );

        if (!product.opening) continue;
        rev += 1;
        await conn.execute(
          `INSERT INTO stock_movements
             (id, product_id, quantity, reason, unit_cost, ref_id, location,
              move_date, notes, rev, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            id,
            product.opening,
            'opening',
            product.cost,
            '',
            'Main',
            today,
            'Opening count',
            rev,
            now,
            now,
          ],
        );
      }
    }

    await conn.execute('UPDATE sync_counter SET value = ? WHERE id = 1', [rev]);
    await conn.commit();
    return seeded;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

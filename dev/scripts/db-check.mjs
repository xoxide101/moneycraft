// Exercise the real schema and migrations against a disposable MariaDB.
//
// The connection comes from the same DB_HOST / DB_PORT / DB_USER / DB_PASSWORD
// settings as the server, but the database is a new, uniquely named one that is
// dropped at the end. It does not touch the configured moneycraft database.
//
//   cd dev && npm run db:check
//
// Steps: create a fresh database, run ensureSchema, verify every ADDED_COLUMNS
// and ADDED_INDEXES entry exists, drop them all, verify they are gone, run
// ensureSchema again and verify every entry comes back.

import mysql from 'mysql2/promise';

const suffix = `${Date.now().toString(36)}_${process.pid}`;
const database = `moneycraft_check_${suffix}`;

// db.js reads DB_NAME when it is imported, so set it before the dynamic import.
process.env.DB_NAME = database;
const db = await import('../server/db.js');

const adminConfig = {
  host: db.dbConfig.host,
  port: db.dbConfig.port,
  user: db.dbConfig.user,
  password: db.dbConfig.password,
};
const admin = await mysql.createConnection(adminConfig);
const pool = db.pool;

const id = (name) => `\`${name}\``;
const pairs = (rows, tableKey, nameKey) =>
  new Set(rows.map((row) => `${row[tableKey]}.${row[nameKey]}`));
const nameOf = (entry) => `${entry.table}.${entry.column || entry.index}`;

async function state(conn) {
  const [columns] = await conn.query(
    'SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ?',
    [database],
  );
  const [indexes] = await conn.query(
    'SELECT DISTINCT TABLE_NAME, INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?',
    [database],
  );
  return {
    columns: pairs(columns, 'TABLE_NAME', 'COLUMN_NAME'),
    indexes: pairs(indexes, 'TABLE_NAME', 'INDEX_NAME'),
  };
}

function report(label, present) {
  const missing = [
    ...db.ADDED_COLUMNS.filter((entry) => !present.columns.has(nameOf(entry))),
    ...db.ADDED_INDEXES.filter((entry) => !present.indexes.has(nameOf(entry))),
  ];
  if (missing.length) {
    throw new Error(`${label}: missing ${missing.map(nameOf).join(', ')}`);
  }
  console.log(
    `PASS  ${label} — ${db.ADDED_COLUMNS.length} columns and ${db.ADDED_INDEXES.length} indexes present`,
  );
}

async function assertAbsent(conn) {
  const present = await state(conn);
  const left = [
    ...db.ADDED_COLUMNS.filter((entry) => present.columns.has(nameOf(entry))),
    ...db.ADDED_INDEXES.filter((entry) => present.indexes.has(nameOf(entry))),
  ];
  if (left.length) {
    throw new Error(`drop left ${left.map(nameOf).join(', ')}`);
  }
  console.log(
    `PASS  dropped — ${db.ADDED_COLUMNS.length} columns and ${db.ADDED_INDEXES.length} indexes removed`,
  );
}

try {
  await db.ensureSchema();
  const [tables] = await pool.query(
    'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
    [database],
  );
  console.log(`PASS  fresh schema created — ${Number(tables[0].n)} tables in ${database}`);
  report('fresh schema has every migration', await state(pool));

  // Indexes first: dropping a column can silently drop its index, and the next
  // DROP INDEX would then fail.
  for (const entry of db.ADDED_INDEXES) {
    await pool.query(`ALTER TABLE ${id(entry.table)} DROP INDEX ${id(entry.index)}`);
  }
  for (const entry of db.ADDED_COLUMNS) {
    await pool.query(`ALTER TABLE ${id(entry.table)} DROP COLUMN ${id(entry.column)}`);
  }
  await assertAbsent(pool);

  await db.ensureSchema();
  report('migrations restored every column and index', await state(pool));
} catch (error) {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => {});
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${id(database)}`);
    console.log(`Database ${database} dropped.`);
  } catch (error) {
    console.error(`FAIL  could not drop ${database}: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await admin.end().catch(() => {});
  }
}

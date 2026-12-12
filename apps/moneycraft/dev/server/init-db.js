import { ensureSchema, dbConfig } from './db.js';

try {
  const name = await ensureSchema();
  console.log(`Database "${name}" is ready on ${dbConfig.host}:${dbConfig.port} (${dbConfig.user}).`);
} catch (err) {
  console.error(`Failed: ${err.code || err.name}: ${err.message}`);
  process.exit(1);
} finally {
  const { pool } = await import('./db.js');
  await pool.end();
}

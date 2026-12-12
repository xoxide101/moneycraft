// Export every live sync table to a JSON backup that Settings → Restore can
// read. This is a portable snapshot, not a binary MariaDB dump: it contains
// rows, not indexes or grants. Run it from cron for scheduled backups.
//
//   cd dev && npm run db:backup
//   BACKUP_DIR=/srv/backups npm run db:backup

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENTITIES } from '../server/entities.js';
import { pool } from '../server/db.js';
import { serializeRow } from '../server/repo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const devRoot = path.resolve(here, '..');
const outDir = process.env.BACKUP_DIR || path.join(devRoot, 'backups');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.join(outDir, `moneycraft-backup-${stamp}.json`);

const data = {};
const counts = {};
try {
  for (const [name, spec] of Object.entries(ENTITIES)) {
    const [rows] = await pool.query(`SELECT * FROM ${spec.table} ORDER BY updated_at ASC`);
    data[name] = rows.map((row) => serializeRow(spec, row));
    counts[name] = data[name].length;
  }
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    target,
    `${JSON.stringify({ app: 'moneycraft', version: 1, exportedAt: new Date().toISOString(), counts, data }, null, 2)}\n`,
  );
  console.log(`Backup written: ${target}`);
  console.log(`${Object.values(counts).reduce((total, value) => total + value, 0)} rows across ${Object.keys(counts).length} stores.`);
} catch (err) {
  console.error(`Backup failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}

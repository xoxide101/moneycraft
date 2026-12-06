// POST /api/command — run the app's command language on the server.
//
// The same js/commands.js used by the command bar is loaded here, so an AI or
// another service resolves names against the same accounts, invoices and bills
// and gets the same dry-run and validation rules. Writes go through the sync
// applier, in one transaction, and are recorded in the audit trail.

import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { runCommand, COMMAND_HELP } from '../../../js/commands.js';
import { pool } from '../db.js';
import { ENTITIES, ENTITY_NAMES } from '../entities.js';
import { applyOp, mysqlNow, serializeRow } from '../repo.js';
import { auditDetail } from '../audit.js';

const router = Router();

// Entity name -> the collection name js/commands.js reads.
export const COLLECTIONS = {
  account: 'accounts',
  category: 'categories',
  transaction: 'transactions',
  budget: 'budgets',
  plan: 'plans',
  recurring: 'recurring',
  recurringLine: 'recurringLines',
  client: 'clients',
  project: 'projects',
  estimate: 'estimates',
  estimateLine: 'estimateLines',
  bill: 'bills',
  billLine: 'billLines',
  billPayment: 'billPayments',
  purchaseOrder: 'purchaseOrders',
  purchaseOrderLine: 'purchaseOrderLines',
  invoice: 'invoices',
  invoiceLine: 'invoiceLines',
  payment: 'payments',
  product: 'products',
  stockMovement: 'stockMovements',
  attachment: 'attachments',
  staff: 'staff',
  reconciliation: 'reconciliations',
};

/** Every live row in the shape the browser engine reads. */
async function loadBooks(conn) {
  const books = {};
  for (const entity of ENTITY_NAMES) {
    const spec = ENTITIES[entity];
    const [rows] = await conn.query(`SELECT * FROM ${spec.table} WHERE deleted_at IS NULL`);
    books[COLLECTIONS[entity]] = rows.map((row) => serializeRow(spec, row));
  }
  return books;
}

router.get('/command', (req, res) => {
  res.json({
    ok: true,
    usage: 'POST /api/command with { "command": "balance", "dryRun": true }',
    commands: COMMAND_HELP,
  });
});

/**
 * body: { command: "text" | { command: "...", ... }, dryRun?: boolean }
 * reply: { ok, command, summary, lines, data, records, rev, writes }
 */
router.post('/command', async (req, res, next) => {
  const input = req.body?.command ?? req.body?.input;
  if (input === undefined || input === null || input === '') {
    res.status(400).json({ ok: false, error: 'Send a command string or object in "command".' });
    return;
  }

  const idempotencyKey = String(
    req.headers['idempotency-key'] || req.body?.idempotencyKey || '',
  )
    .trim()
    .slice(0, 60);
  const opId = idempotencyKey ? `cmd:${idempotencyKey}` : '';

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    if (opId) {
      const [seen] = await conn.query('SELECT rev FROM sync_ops WHERE op_id = ? LIMIT 1', [opId]);
      if (seen.length) {
        await conn.rollback();
        res.status(409).json({
          ok: false,
          replayed: true,
          rev: Number(seen[0].rev),
          error: 'This idempotency key has already been applied; the retry was not run again.',
        });
        return;
      }
    }

    const [counterRows] = await conn.query('SELECT value FROM sync_counter WHERE id = 1 FOR UPDATE');
    let rev = Number(counterRows[0]?.value ?? 0);
    const now = mysqlNow();
    const actor = String(req.headers['x-moneycraft-actor'] || '').trim().slice(0, 120) || 'API';
    const books = await loadBooks(conn);

    let writes = 0;
    const write = async (entity, row, type) => {
      const candidate = rev + 1;
      const op = { entity, entityId: row.id, type: type || (row.rev ? 'update' : 'create'), payload: row };
      const outcome = await applyOp(conn, op, candidate, now);
      rev = candidate;
      writes += 1;
      const detail = auditDetail(outcome?.before, outcome?.after);
      await conn.execute(
        `INSERT INTO audit_log (rev, actor, entity, entity_id, action, summary, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          candidate,
          actor,
          String(entity).slice(0, 40),
          String(row.id).slice(0, 36) || null,
          String(op.type).slice(0, 16),
          String(row.number || row.name || row.description || '').slice(0, 300),
          detail ? JSON.stringify(detail) : null,
          now,
        ],
      );
      return { ...row, rev: candidate };
    };

    const adapter = {
      data: books,
      commit: async (entity, row, type) => write(entity, row, type),
      commitMany: async (entries) => {
        const saved = [];
        for (const entry of entries) saved.push(await write(entry.entity, entry.row, entry.type));
        return saved;
      },
      schedule: () => {},
    };

    const result = await runCommand(input, adapter, {
      dryRun: Boolean(req.body?.dryRun || req.body?.preview),
      label: 'HTTP API',
    });

    if (!result.ok) {
      await conn.rollback();
      res.status(400).json({ ...result, rev });
      return;
    }

    if (req.body?.dryRun || req.body?.preview || result.dryRun) {
      await conn.rollback();
      res.json({ ...result, rev, writes: 0, requestId: randomUUID() });
      return;
    }

    await conn.execute('UPDATE sync_counter SET value = ? WHERE id = 1', [rev]);
    if (opId) {
      await conn.execute('INSERT INTO sync_ops (op_id, rev, applied_at) VALUES (?, ?, ?)', [opId, rev, now]);
    }
    await conn.commit();
    res.json({ ...result, rev, writes, requestId: randomUUID() });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    next(err);
  } finally {
    if (conn) conn.release();
  }
});

export default router;

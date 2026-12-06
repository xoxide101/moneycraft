import { Router } from 'express';
import { pool } from '../db.js';
import { ENTITIES, ENTITY_NAMES } from '../entities.js';
import { applyOp, listSince, mysqlNow, serializeRow } from '../repo.js';
import {
  auditDetail,
  buildAuditWhere,
  clampAuditLimit,
  parseAuditRow,
} from '../audit.js';

const router = Router();

const PAGE = 1000;

/**
 * POST /api/sync
 * body: { since: number, ops: [{ entity, type, entityId, payload }] }
 * reply: { rev, applied: [...], changes: { account: [...], ... }, hasMore }
 *
 * One round trip pushes the offline queue and pulls every entity newer than
 * `since`, so a device that was offline for a week catches up at once.
 */
router.post('/sync', async (req, res, next) => {
  const sinceRaw = Number(req.body?.since ?? 0);
  const since = Number.isFinite(sinceRaw) && sinceRaw > 0 ? sinceRaw : 0;
  const ops = Array.isArray(req.body?.ops) ? req.body.ops.slice(0, 500) : [];

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [counterRows] = await conn.query('SELECT value FROM sync_counter WHERE id = 1 FOR UPDATE');
    let rev = Number(counterRows[0]?.value ?? 0);
    const now = mysqlNow();

    const applied = [];
    const actor = String(req.headers['x-moneycraft-actor'] || '').trim().slice(0, 120);
    for (const op of ops) {
      try {
        // The outbox can retry after a response was lost. The operation id makes
        // that retry a no-op instead of a second write.
        if (op?.opId) {
          const [seen] = await conn.query('SELECT rev FROM sync_ops WHERE op_id = ? LIMIT 1', [op.opId]);
          if (seen.length) {
            applied.push({ opId: op.opId, ok: true, replayed: true });
            continue;
          }
        }
        const candidate = rev + 1;
        const outcome = await applyOp(conn, op, candidate, now);
        rev = candidate;
        if (op?.opId) {
          await conn.execute(
            'INSERT INTO sync_ops (op_id, rev, applied_at) VALUES (?, ?, ?)',
            [op.opId, candidate, now],
          );
        }
        if (op?.entity) {
          // Every accepted write is recorded, with the browser owner as the
          // fallback name when no staff profile is selected.
          const detail = auditDetail(outcome?.before, outcome?.after);
          await conn.execute(
            `INSERT INTO audit_log (rev, actor, entity, entity_id, action, summary, detail_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              candidate,
              actor || 'Owner',
              String(op.entity).slice(0, 40),
              String(op.entityId || '').slice(0, 36) || null,
              String(op.type || '').slice(0, 16),
              String(op.payload?.number || op.payload?.name || op.payload?.description || '').slice(0, 300),
              detail ? JSON.stringify(detail) : null,
              now,
            ],
          );
        }
        applied.push({ opId: op?.opId ?? null, ok: true });
      } catch (err) {
        // One bad row must not block the rest of the queue.
        applied.push({ opId: op?.opId ?? null, ok: false, error: err.message });
      }
    }
    await conn.execute('UPDATE sync_counter SET value = ? WHERE id = 1', [rev]);

    const changes = {};
    const truncatedAt = [];
    for (const entity of ENTITY_NAMES) {
      const rows = await listSince(conn, ENTITIES[entity], since, PAGE);
      changes[entity] = rows.map((row) => serializeRow(ENTITIES[entity], row));
      if (rows.length === PAGE) truncatedAt.push(Number(rows[rows.length - 1].rev));
    }

    // When a page is truncated, hand back a cursor that is safe for every
    // entity; the client keeps pulling while hasMore is true.
    const hasMore = truncatedAt.length > 0;
    const cursor = hasMore ? Math.min(...truncatedAt) : rev;

    await conn.commit();
    res.json({ rev: cursor, applied, changes, hasMore });
  } catch (err) {
    // A failed connection gets here before any transaction started.
    if (conn) await conn.rollback().catch(() => {});
    next(err);
  } finally {
    if (conn) conn.release();
  }
});

// Read-only endpoints for curl, phpMyAdmin cross-checks and the smoke test.

function reader(route, entity, table, orderBy, limit = 2000) {
  router.get(route, async (req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY ${orderBy} LIMIT ?`,
        [limit],
      );
      res.json({ [entity]: rows.map((row) => serializeRow(ENTITIES[entity], row)) });
    } catch (err) {
      next(err);
    }
  });
}

reader('/accounts', 'account', 'accounts', 'updated_at DESC');
reader('/categories', 'category', 'categories', 'name ASC');
reader('/transactions', 'transaction', 'transactions', 'tx_date DESC, created_at DESC', 2000);
reader('/budgets', 'budget', 'budgets', 'month DESC');
reader('/clients', 'client', 'clients', 'name ASC');
reader('/projects', 'project', 'projects', 'name ASC');
reader('/estimates', 'estimate', 'estimates', 'issue_date DESC');
reader('/estimate-lines', 'estimateLine', 'estimate_lines', 'position ASC, created_at ASC', 5000);
reader('/bills', 'bill', 'bills', 'issue_date DESC');
reader('/bill-lines', 'billLine', 'bill_lines', 'position ASC, created_at ASC', 5000);
reader('/bill-payments', 'billPayment', 'bill_payments', 'pay_date DESC');
reader('/invoices', 'invoice', 'invoices', 'issue_date DESC');
reader('/invoice-lines', 'invoiceLine', 'invoice_lines', 'position ASC, created_at ASC', 5000);
reader('/payments', 'payment', 'payments', 'pay_date DESC');
reader('/purchase-orders', 'purchaseOrder', 'purchase_orders', 'issue_date DESC');
reader('/purchase-order-lines', 'purchaseOrderLine', 'purchase_order_lines', 'position ASC, created_at ASC', 5000);
reader('/recurring-lines', 'recurringLine', 'recurring_lines', 'position ASC, created_at ASC', 5000);
reader('/attachments', 'attachment', 'attachments', 'created_at DESC');
reader('/staff', 'staff', 'staff', 'name ASC');
reader('/reconciliations', 'reconciliation', 'reconciliations', 'statement_date DESC');

// Append-only audit trail. The client sends the display name of the active
// staff member; this is a record, not an authentication check.
//
// Filters: actor, entity, action, q (summary/id/staff), from, to (YYYY-MM-DD),
// before (id cursor for older pages), facets=1 for the filter drop-downs.
router.get('/audit', async (req, res, next) => {
  try {
    const limit = clampAuditLimit(req.query.limit);
    const { clause, params } = buildAuditWhere(req.query);
    const [rows] = await pool.query(
      `SELECT * FROM audit_log ${clause} ORDER BY id DESC LIMIT ?`,
      [...params, limit],
    );
    const [counts] = await pool.query(
      `SELECT COUNT(*) AS total FROM audit_log ${clause}`,
      params,
    );
    res.json({
      audit: rows.map(parseAuditRow),
      total: Number(counts[0]?.total || 0),
      nextBefore: rows.length ? Number(rows[rows.length - 1].id) : null,
      more: rows.length === limit,
      facets: String(req.query.facets || '') === '1' ? await auditFacets() : null,
    });
  } catch (err) {
    next(err);
  }
});

/** The values already in the log, so the viewer's filters are real choices. */
async function auditFacets() {
  const one = async (column) => {
    const [rows] = await pool.query(
      `SELECT ${column} AS value, COUNT(*) AS count FROM audit_log
        WHERE ${column} IS NOT NULL AND ${column} <> ''
        GROUP BY ${column} ORDER BY count DESC, value ASC LIMIT 50`,
    );
    return rows.map((row) => ({ value: String(row.value), count: Number(row.count) }));
  };
  const [actors, entities, actions] = await Promise.all([
    one('actor'),
    one('entity'),
    one('action'),
  ]);
  return { actors, entities, actions };
}

export default router;

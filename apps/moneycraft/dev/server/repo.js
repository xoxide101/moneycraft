import { pool } from './db.js';
import { ENTITIES } from './entities.js';
import { enforceRules } from './rules.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BadRequest extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/** 'YYYY-MM-DD HH:MM:SS.mmm' in UTC, the format MariaDB stores for DATETIME(3). */
export function mysqlNow(date = new Date()) {
  return date.toISOString().slice(0, 23).replace('T', ' ');
}

function isoFromMysql(value) {
  if (!value) return null;
  return new Date(`${String(value).replace(' ', 'T')}Z`).toISOString();
}

function coerce(field, name, raw) {
  const empty = raw === undefined || raw === null || raw === '';
  if (empty) {
    if (field.required) throw new BadRequest(`${name} is required`);
    return field.nullable ? null : (field.default ?? null);
  }

  switch (field.type) {
    case 'string': {
      // Refuse, never trim. A silently shortened value (a cut-off attachment
      // data URL, a chopped note) is stored as if it were the real thing.
      const value = String(raw).trim();
      const max = field.max ?? 255;
      if (value.length > max) {
        throw new BadRequest(`${name} is longer than ${max} characters`);
      }
      return value;
    }
    case 'enum':
      // values are the built-in list; pattern leaves room for the few
      // user-named types (custom account types carry their class and name).
      if (!field.values.includes(raw) && !(field.pattern && field.pattern.test(String(raw)))) {
        throw new BadRequest(
          `${name} must be one of: ${field.values.join(', ')}${field.pattern ? ', or a custom type' : ''}`,
        );
      }
      return raw;
    case 'uuid':
      if (!UUID_RE.test(String(raw))) throw new BadRequest(`${name} must be a UUID`);
      return String(raw);
    case 'cents': {
      const n = Math.round(Number(raw));
      if (!Number.isFinite(n)) throw new BadRequest(`${name} must be a whole number of cents`);
      return n;
    }
    case 'date': {
      const s = String(raw).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequest(`${name} must be YYYY-MM-DD`);
      return s;
    }
    case 'month': {
      const s = String(raw).slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(s)) throw new BadRequest(`${name} must be YYYY-MM`);
      return s;
    }
    case 'int': {
      const n = Math.round(Number(raw));
      if (!Number.isFinite(n)) throw new BadRequest(`${name} must be an integer`);
      if (field.min !== undefined && n < field.min) throw new BadRequest(`${name} must be >= ${field.min}`);
      if (field.max !== undefined && n > field.max) throw new BadRequest(`${name} must be <= ${field.max}`);
      return n;
    }
    case 'bool':
      return raw === true || raw === 1 || raw === '1' || raw === 'true' ? 1 : 0;
    default:
      throw new BadRequest(`unsupported field type for ${name}`);
  }
}

function serializeRow(spec, row) {
  const out = {
    id: row.id,
    rev: Number(row.rev),
    createdAt: isoFromMysql(row.created_at),
    updatedAt: isoFromMysql(row.updated_at),
    deleted: row.deleted_at !== null && row.deleted_at !== undefined,
  };
  for (const [name, field] of Object.entries(spec.fields)) {
    const raw = row[field.column];
    if (field.type === 'bool') out[name] = raw === null || raw === undefined ? null : Boolean(raw);
    else if (field.type === 'cents' || field.type === 'int')
      out[name] = raw === null || raw === undefined ? null : Number(raw);
    else if (field.type === 'date') out[name] = raw ? String(raw).slice(0, 10) : null;
    else out[name] = raw ?? (field.nullable ? null : '');
  }
  return out;
}

export { serializeRow };

async function getRow(conn, spec, id) {
  const [rows] = await conn.query(`SELECT * FROM ${spec.table} WHERE id = ? LIMIT 1`, [id]);
  return rows[0] ?? null;
}

/**
 * Apply one operation at revision `rev`.
 * Update payloads are partial: missing fields keep the stored value.
 */
export async function applyOp(conn, op, rev, now) {
  if (!op || typeof op !== 'object') throw new BadRequest('op must be an object');
  const spec = ENTITIES[op.entity];
  if (!spec) throw new BadRequest(`unknown entity "${op.entity}"`);

  const id = String(op.entityId ?? op.id ?? '');
  if (!UUID_RE.test(id)) throw new BadRequest(`entityId "${id}" is not a UUID`);

  if (op.type === 'delete') {
    // Read the row first so the audit trail can say what the delete removed.
    const removed = await getRow(conn, spec, id);
    await conn.execute(
      `INSERT INTO ${spec.table} (id, rev, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE rev = VALUES(rev), updated_at = VALUES(updated_at),
         deleted_at = VALUES(deleted_at)`,
      [id, rev, now, now, now],
    );
    return { before: removed ? serializeRow(spec, removed) : null, after: null };
  }

  if (op.type !== 'create' && op.type !== 'update') {
    throw new BadRequest(`unknown op type "${op.type}"`);
  }

  const payload = op.payload && typeof op.payload === 'object' ? op.payload : {};
  const existing = await getRow(conn, spec, id);
  await enforceRules(conn, op.entity, id, existing, payload);

  const columns = [];
  const placeholders = [];
  const values = [];
  const updates = [];

  columns.push('id');
  placeholders.push('?');
  values.push(id);

  for (const [name, field] of Object.entries(spec.fields)) {
    if (payload[name] === undefined && existing) continue; // keep what is stored
    const value = payload[name] === undefined ? coerce(field, name, undefined) : coerce(field, name, payload[name]);
    if (value === undefined) continue;
    columns.push(field.column);
    placeholders.push('?');
    values.push(value);
    updates.push(`${field.column} = VALUES(${field.column})`);
  }

  columns.push('rev', 'created_at', 'updated_at');
  placeholders.push('?', '?', '?');
  values.push(rev, now, now);
  updates.push('rev = VALUES(rev)', 'updated_at = VALUES(updated_at)', 'deleted_at = NULL');

  await conn.execute(
    `INSERT INTO ${spec.table} (${columns.join(', ')})
     VALUES (${placeholders.join(', ')})
     ON DUPLICATE KEY UPDATE ${updates.join(', ')}`,
    values,
  );

  // The audit trail keeps the stored row before the change and the payload the
  // client sent; auditDetail() turns that into the fields that actually changed.
  return {
    before: existing ? serializeRow(spec, existing) : null,
    after: payload,
  };
}

/** Rows for one entity that the client has not seen yet, oldest revision first. */
export async function listSince(conn, spec, since, limit) {
  const [rows] = await conn.query(
    `SELECT * FROM ${spec.table} WHERE rev > ? ORDER BY rev ASC LIMIT ?`,
    [since, limit],
  );
  return rows;
}

export async function liveRows(table, limit = 500) {
  const [rows] = await pool.query(
    `SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?`,
    [limit],
  );
  return rows;
}

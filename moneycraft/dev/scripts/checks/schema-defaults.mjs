// Schema defaults for columns added after the first release. A create applies
// the entity default in repo.coerce(), but an ALTER TABLE that adds a column to
// a table that already has rows needs the same value as a SQL DEFAULT, or the
// older rows read as NULL until they are written again.

import { ENTITIES } from '../../server/entities.js';
import { ADDED_COLUMNS } from '../../server/db.js';

function fieldFor(table, column) {
  for (const spec of Object.values(ENTITIES)) {
    if (spec.table !== table) continue;
    for (const field of Object.values(spec.fields)) {
      if (field.column === column) return field;
    }
  }
  return null;
}

function defaultText(ddl) {
  const match = /DEFAULT\s+('(?:[^']*)'|[^\s]+)/i.exec(ddl || '');
  return match ? match[1].replace(/^'|'$/g, '') : '';
}

function matches(field, text) {
  if (String(field.default) === text) return true;
  // A bool is stored as 0/1 by MariaDB, so true/false and 1/0 are the same.
  if (field.type === 'bool') {
    if (field.default === false && text === '0') return true;
    if (field.default === true && text === '1') return true;
  }
  return false;
}

export default function schemaDefaultChecks(check) {
  const mismatches = [];
  for (const row of ADDED_COLUMNS) {
    const field = fieldFor(row.table, row.column);
    if (!field) continue;
    if (field.default === undefined || field.default === null || field.default === '') continue;
    const text = defaultText(row.ddl);
    if (!matches(field, text)) {
      mismatches.push(
        `${row.table}.${row.column} entity=${field.default} ddl=${text || '(none)'}`,
      );
    }
  }
  check(
    'schema defaults: every added column backfills its entity default',
    mismatches.length === 0,
    mismatches.join(', '),
  );

  const splitColumns = ADDED_COLUMNS.filter((row) => row.column === 'transaction_ids');
  check(
    'schema defaults: split payments default to an empty id list',
    splitColumns.length === 2 &&
      splitColumns.every((row) => defaultText(row.ddl) === '[]'),
    JSON.stringify(splitColumns.map((row) => [row.table, row.ddl])),
  );
}

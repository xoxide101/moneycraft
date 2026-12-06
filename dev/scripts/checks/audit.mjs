// Record history: the links, and reading one record's changes out of the
// local activity log without the records around it.

import { auditHref, recordHistory } from '../../../js/audit.js';
import { recordActivity } from '../../../js/store.js';
import { buildAuditWhere } from '../../server/audit.js';

export default async function auditChecks(check) {
  check(
    'audit: a record link carries the entity, id and label',
    auditHref('invoice', 'inv-1', 'INV-1') === 'audit?entity=invoice&id=inv-1&label=INV-1',
    auditHref('invoice', 'inv-1', 'INV-1'),
  );
  check(
    'audit: a link without a label still names the entity and id',
    auditHref('category', 'cat-1') === 'audit?entity=category&id=cat-1',
    auditHref('category', 'cat-1'),
  );

  await recordActivity([
    {
      entity: 'auditTest',
      entityId: 'rec-1',
      action: 'update',
      summary: 'Rec 1',
      before: { code: '5000', name: 'Rent' },
      after: { code: '5100' },
    },
  ]);
  await recordActivity([
    { entity: 'auditTest', entityId: 'rec-2', action: 'create', summary: 'Rec 2' },
  ]);
  await recordActivity([
    { entity: 'otherEntity', entityId: 'rec-1', action: 'update', summary: 'Not this one' },
  ]);

  const history = await recordHistory('auditTest', 'rec-1', { server: false });
  check(
    'audit: one record’s history keeps only that record',
    history.rows.length === 1 &&
      history.rows[0].entityId === 'rec-1' &&
      history.rows[0].summary === 'Rec 1',
    JSON.stringify(history.rows.map((row) => [row.entity, row.entityId, row.summary])),
  );
  check(
    'audit: the change detail keeps the before and after value',
    history.rows[0]?.detail?.code?.before === '5000' &&
      history.rows[0]?.detail?.code?.after === '5100' &&
      !('name' in (history.rows[0]?.detail || {})),
    JSON.stringify(history.rows[0]?.detail),
  );

  const exact = buildAuditWhere({ entity: 'invoice', entityId: 'inv-9' });
  check(
    'audit: a record id filter is exact, not a text search',
    exact.clause === 'WHERE entity = ? AND entity_id = ?' &&
      exact.params.join('|') === 'invoice|inv-9',
    JSON.stringify(exact),
  );
  const like = buildAuditWhere({ q: 'INV-9' });
  check(
    'audit: free search stays a LIKE over the reference and id',
    like.clause.includes('summary LIKE ?') && like.params.length === 3,
    JSON.stringify(like),
  );

  const missing = await recordHistory('auditTest', 'rec-404', { server: false });
  check(
    'audit: a record with no changes reads as empty, not as an error',
    missing.rows.length === 0 && missing.error === '',
    JSON.stringify(missing),
  );
}

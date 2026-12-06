// Offline robustness: atomic multi-row writes, no outbox growth in browser-only
// mode, the bounded local activity log, attachment bytes kept outside rows, and
// backup validation. Uses the fake IndexedDB the other checks already load.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTIVITY_LIMIT,
  getAttachmentFile,
  getAll,
  localRowCounts,
  pendingOps,
  putAttachmentFile,
  queueSeed,
  recentActivity,
  recordActivity,
  resetLocal,
  saveMany,
  shouldQueue,
} from '../../../js/store.js';
import { saveConnection } from '../../../js/connection.js';
import * as state from '../../../js/state.js';
import { changeDetail } from '../../../js/activity.js';
import { previewRestore, readBackup, restoreBackup } from '../../../js/backup.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteRoot = path.resolve(here, '../../..');

export default async function offlineChecks(check) {
  // A real localStorage so the connection mode and the shared number counter
  // can be exercised; Node has none.
  const memory = new Map();
  globalThis.localStorage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  };

  await resetLocal();
  state.data.accounts = [];
  state.data.invoices = [];

  /* -------------------------------------------------------- atomic writes */

  await saveMany([
    { entity: 'account', row: { id: 'off-a', name: 'Cash', rev: 0 }, type: 'create' },
    { entity: 'account', row: { id: 'off-b', name: 'Bank', rev: 0 }, type: 'create' },
  ]);
  const written = await getAll('accounts');
  check(
    'storage: one transaction writes every row of a sale',
    written.length === 2 && written.every((row) => row.updatedAt),
    String(written.length),
  );
  const queued = await pendingOps();
  check(
    'storage: every row is queued exactly once',
    queued.filter((op) => ['off-a', 'off-b'].includes(op.entityId)).length === 2,
    JSON.stringify(queued.map((op) => op.entityId)),
  );

  let refused = false;
  try {
    await saveMany([
      { entity: 'account', row: { id: 'off-c' } },
      { entity: 'nonsense', row: { id: 'off-d' } },
    ]);
  } catch {
    refused = true;
  }
  const afterRefusal = await getAll('accounts');
  check(
    'storage: one bad row refuses the whole batch',
    refused && !afterRefusal.some((row) => row.id === 'off-c'),
    JSON.stringify(afterRefusal.map((row) => row.id)),
  );

  /* --------------------------------------------------------- browser only */

  saveConnection({ mode: 'local' });
  check('storage: browser-only mode knows it has nothing to send', shouldQueue() === false);
  await saveMany([{ entity: 'account', row: { id: 'off-local', name: 'Local' }, type: 'create' }]);
  check(
    'storage: a browser-only write never touches the outbox',
    !(await pendingOps()).some((op) => op.entityId === 'off-local'),
  );

  saveConnection({ mode: 'auto' });
  check('storage: connecting a server starts queueing again', shouldQueue() === true);
  const seeded = await queueSeed();
  const seededOps = await pendingOps();
  check(
    'storage: connecting seeds the server from the local rows',
    seeded === seededOps.length && seeded >= 3 && seededOps.every((op) => op.entityId && op.payload),
    `${seeded} / ${seededOps.length}`,
  );
  const localCounts = await localRowCounts();
  check(
    'storage: the row count sizes what switching to a server would queue',
    localCounts.rows === 3 &&
      localCounts.stores === 1 &&
      localCounts.byStore.accounts === 3 &&
      localCounts.queued === localCounts.rows,
    JSON.stringify(localCounts),
  );

  /* ------------------------------------------------------- local activity */

  await recordActivity([
    {
      entity: 'account',
      entityId: 'off-a',
      action: 'update',
      summary: 'Cash',
      before: { name: 'Cash', notes: '' },
      after: { name: 'Cash box', notes: '' },
    },
  ]);
  const activity = await recentActivity(10);
  const changed = activity.find((row) => row.entityId === 'off-a' && row.action === 'update');
  check(
    'activity: a change records the field before and after',
    changed?.detail?.name?.before === 'Cash' && changed?.detail?.name?.after === 'Cash box',
    JSON.stringify(changed?.detail),
  );
  check(
    'activity: an untouched field is not listed',
    changed?.detail && !('notes' in changed.detail),
    JSON.stringify(changed?.detail),
  );
  check('activity: the log is bounded', ACTIVITY_LIMIT === 2000, String(ACTIVITY_LIMIT));

  /* -------------------------------------------------------------- numbers */

  memory.set('moneycraft.series.INV', '7');
  const numbered = state.nextInvoiceNumber();
  const year = new Date().getFullYear();
  check(
    'storage: another tab’s number is honoured',
    numbered === `INV-${year}-0008`,
    numbered,
  );

  /* ------------------------------------------------------------ attachments */

  await putAttachmentFile('off-file', new Uint8Array([1, 2, 3]));
  const bytes = await getAttachmentFile('off-file');
  check(
    'storage: attachment bytes live outside the synced row',
    bytes && bytes.byteLength === 3,
    JSON.stringify(bytes && bytes.byteLength),
  );

  /* --------------------------------------------------------------- backups */

  let future = '';
  try {
    readBackup(JSON.stringify({ app: 'moneycraft', version: 99, data: {} }));
  } catch (err) {
    future = err.message;
  }
  check('backup: a newer file version is refused', /newer version/i.test(future), future);

  let truncated = '';
  try {
    readBackup(
      JSON.stringify({ app: 'moneycraft', version: 2, counts: { accounts: 3 }, data: { accounts: [{ id: 'x' }] } }),
    );
  } catch (err) {
    truncated = err.message;
  }
  check('backup: a truncated file is refused', /incomplete/i.test(truncated), truncated);

  const payload = {
    app: 'moneycraft',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      accounts: [{ id: 'off-restore', name: 'Restored' }],
      invoiceLines: [{ id: 'off-line', invoiceId: 'off-missing' }],
    },
  };
  const preview = previewRestore(payload);
  check(
    'backup: a preview counts what is added and replaced',
    preview.total === 2 && preview.adding === 2 && preview.replacing === 0,
    JSON.stringify(preview),
  );
  const restored = await restoreBackup(payload);
  check(
    'backup: a restore writes every row',
    restored.restored === 2 && state.data.accounts.some((row) => row.id === 'off-restore'),
    JSON.stringify(restored),
  );
  const second = previewRestore(payload);
  check(
    'backup: a second preview sees the rows as replacements',
    second.replacing === 2 && second.adding === 0,
    JSON.stringify(second),
  );

  const detail = changeDetail({ name: 'A', email: 'a@b.test' }, { name: 'B' });
  check(
    'activity: a partial update lists only the changed field',
    detail.name.after === 'B' && !('email' in detail),
    JSON.stringify(detail),
  );
  const secret = changeDetail({ pinHash: 'old' }, { pinHash: 'new' });
  check(
    'activity: secrets are marked, not copied',
    secret.pinHash.after === '[not recorded]',
    JSON.stringify(secret),
  );

  /* ----------------------------------------------------------------- wiring */

  const sw = await fs.readFile(path.join(siteRoot, 'sw.js'), 'utf8');
  check(
    'offline shell: install records files it could not cache',
    sw.includes('__shell-status') && sw.includes('SKIP_WAITING'),
  );
  // A module missing from SHELL loads from the network once and then fails
  // offline, which is how the planning and chart views slipped through.
  const shellBlock = sw.match(/const SHELL = \[([\s\S]*?)\];/)?.[1] || '';
  const modules = (await fs.readdir(path.join(siteRoot, 'js'), { recursive: true }))
    .filter((file) => String(file).endsWith('.js'))
    .map((file) => `./js/${String(file).split(path.sep).join('/')}`);
  const missingModules = modules.filter((file) => !shellBlock.includes(`'${file}'`));
  check(
    'offline shell: every module is precached',
    modules.length > 40 && missingModules.length === 0,
    missingModules.join(', ') || `${modules.length} modules`,
  );
  const app = await fs.readFile(path.join(siteRoot, 'js/app.js'), 'utf8');
  check(
    'offline shell: the app watches for updates and checks the data',
    app.includes('initPwa') && app.includes('runHealthCheck') && app.includes('onOtherTabChange'),
  );
  const storeSource = await fs.readFile(path.join(siteRoot, 'js/store.js'), 'utf8');
  check(
    'storage: quota errors are explained, not surfaced raw',
    storeSource.includes('QuotaExceededError') && storeSource.includes('browser storage is full'),
  );

  // Leave the shared state as the other checks expect it.
  saveConnection({ mode: 'auto' });
  await resetLocal();
  state.data.accounts = [];
}

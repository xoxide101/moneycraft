// Data cards: the test company, the integrity check, and backup/restore of the
// browser copy.

import { download, el } from '../../lib.js';
import * as state from '../../state.js';
import * as store from '../../store.js';
import { scheduleSync, syncNow } from '../../sync.js';
import { getConnection, saveConnection } from '../../connection.js';
import {
  downloadBackup,
  downloadCsvBundle,
  previewRestore,
  readBackup,
  restoreBackup,
} from '../../backup.js';
import { snapshotNow } from '../../snapshots.js';
import * as testData from '../../testdata.js';
import { integrityIssues } from '../../validate.js';
import { banner, button, card, chip, field, input, table } from '../../ui.js';
import { ui } from './shared.js';

/* ------------------------------------------------------------ test data */

/**
 * The whole test company lives in test-data.json. Importing replaces this
 * browser's copy and rebases every date to today; clearing removes only the
 * rows listed in that file, so anything added after importing survives.
 */
export function testDataCard(ctx) {
  const localOnly = getConnection().mode === 'local';
  const requireLocal = () => {
    if (getConnection().mode === 'local') return true;
    ui.error = 'Switch Connection to “This browser only” before importing or clearing test data.';
    ui.notice = '';
    ctx.refresh();
    return false;
  };

  const run = async (working, work) => {
    ui.error = '';
    ui.notice = working;
    ctx.refresh();
    try {
      ui.notice = await work();
    } catch (err) {
      ui.error = `Test data: ${err.message}`;
      ui.notice = '';
    }
    ctx.refresh();
  };

  const fileImport = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!requireLocal()) return;
    if (
      !confirm(
        `Import ${file.name}? This replaces everything in this browser. MariaDB is not touched.`,
      )
    ) {
      return;
    }
    await run(`Reading ${file.name}…`, async () => {
      await snapshotNow('Before edited test-data import');
      const payload = testData.readTestData(await file.text());
      const result = await testData.importTestData(payload);
      return `Test data imported from ${file.name} — ${result.restored} rows, dates set to ${result.asOf}.`;
    });
  };

  const importButton = button(
    'Import test data',
    async () => {
      if (!requireLocal()) return;
      if (
        !confirm(
          'Import the Northline test data? This replaces everything in this browser (not MariaDB). Download a backup first if you need your current data.',
        )
      ) {
        return;
      }
      await run('Fetching test-data.json…', async () => {
        await snapshotNow('Before test data import');
        const payload = await testData.fetchTestData();
        const result = await testData.importTestData(payload);
        return `Test data imported — ${result.restored} rows, dates set to ${result.asOf}. Try Dashboard, Till, Items, Invoices, Bills and Reports.`;
      });
    },
    'primary',
  );
  importButton.disabled = !localOnly;

  const clearButton = button(
    'Clear test data',
    async () => {
      if (!requireLocal()) return;
      if (
        !confirm(
          'Remove the rows that came from test-data.json? Rows you added yourself stay, and MariaDB is not touched. The test identities are removed too.',
        )
      ) {
        return;
      }
      await run('Clearing test data…', async () => {
        await snapshotNow('Before test data clear');
        const result = await testData.clearTestData(await testData.fetchTestData());
        return `Test data cleared — ${result.removed} rows and ${result.identitiesRemoved} identities removed.`;
      });
    },
    'danger',
  );
  clearButton.disabled = !localOnly;

  return card(
    'Test data',
    el(
      'p',
      { class: 'muted' },
      'The Northline Computer Co. test company is stored in test-data.json: a Halifax shop that stocks parts, builds PCs and sells at the counter. Ten customers and vendors, four accounts, a part-paid invoice, an overdue invoice, a draft and a void, five vendor bills, seventeen items with builds and low stock, three months of register history, and till sales from today. Everything is ordinary data, so every section has something to show.',
    ),
    localOnly
      ? null
      : banner(
          'Test data is blocked while a server connection is selected, because its rows would sync into the real books. Switch to browser-only first; a snapshot is taken automatically before import or clear.',
          'warn',
        ),
    !localOnly
      ? el(
          'div',
          { class: 'row-actions' },
          button(
            'Switch to this browser only',
            () => {
              saveConnection({ mode: 'local' });
              ui.error = '';
              ui.notice = 'Connection set to this browser only. Import or clear test data when ready.';
              ctx.refresh();
            },
            'ghost',
          ),
        )
      : null,
    el(
      'div',
      { class: 'row-actions' },
      importButton,
      button(
        'Download test data',
        async () => {
          await run('Fetching test-data.json…', async () => {
            const payload = await testData.fetchTestData();
            download('test-data.json', `${JSON.stringify(payload, null, 2)}\n`, 'application/json');
            return `test-data.json downloaded (${payload.data.invoices.length} invoices, ${payload.data.products.length} items, asOf ${payload.asOf}).`;
          });
        },
        'ghost',
      ),
      clearButton,
    ),
    field(
      'Import an edited JSON file',
      el('input', {
        type: 'file',
        accept: 'application/json,.json',
        disabled: !localOnly,
        onchange: (event) => void fileImport(event),
      }),
      'Same format as test-data.json; dates are rebased to today on import.',
    ),
    el(
      'p',
      { class: 'muted' },
      'The dataset is fetched from the site root, so open the app over http:// (the Node server or a static server), not file://. Importing replaces the browser copy only. If sync is on, set Connection to “This browser only” first, or the server copy wins on the next sync.',
    ),
  );
}

/* --------------------------------------------------------- data health */

export function integrityCard(ctx) {
  const audit = ui.audit;
  return card(
    'Check data',
    el(
      'p',
      { class: 'muted' },
      'Recomputes every invoice and bill total a second way, checks whole-cent amounts, links between rows and that no credit is spent twice. Run it after restoring a backup or importing data.',
    ),
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Run check',
        () => {
          ui.audit = integrityIssues(state.data);
          ctx.refresh();
        },
        'primary',
      ),
      audit
        ? chip(
            audit.ok ? 'No errors' : `${audit.errors.length} error${audit.errors.length === 1 ? '' : 's'}`,
            audit.ok ? 'ok' : 'danger',
          )
        : null,
      audit?.warnings.length
        ? chip(`${audit.warnings.length} warning${audit.warnings.length === 1 ? '' : 's'}`, 'warn')
        : null,
    ),
    audit
      ? audit.issues.length
        ? table(
            ['Level', 'Record', 'Problem'],
            audit.issues.slice(0, 25).map((issue) => [
              chip(issue.level === 'error' ? 'Error' : 'Warning', issue.level === 'error' ? 'danger' : 'warn'),
              `${issue.entity} ${issue.id || ''}`.trim(),
              issue.message,
            ]),
          )
        : el('p', { class: 'muted' }, 'Everything checks out: totals, links and credit balances all agree.')
      : null,
    audit && audit.issues.length > 25
      ? el('p', { class: 'muted' }, `Showing the first 25 of ${audit.issues.length} issues.`)
      : null,
  );
}

/* ----------------------------------------------------------- local data */

export function dataCard(ctx) {
  const counts = [
    ['accounts', state.data.accounts.length],
    ['transactions', state.data.transactions.length],
    ['invoices', state.data.invoices.length],
    ['estimates', state.data.estimates.length],
    ['contacts', state.data.clients.length],
    ['projects', state.data.projects.length],
  ];

  return card(
    'Local data',
    el('p', { class: 'muted' }, counts.map(([label, value]) => `${value} ${label}`).join(' · ')),
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Download backup',
        async () => {
          try {
            const payload = await downloadBackup();
            const total = Object.values(payload.counts).reduce((sum, count) => sum + count, 0);
            ui.notice = `Backup downloaded: ${total} rows, attachments included. Keep it somewhere MariaDB does not live.`;
            ui.error = '';
          } catch (err) {
            ui.error = `Backup failed: ${err.message}`;
            ui.notice = '';
          }
          ctx.refresh();
        },
        'primary',
      ),
      button('Restore backup', () => pickRestoreFile(ctx)),
      button('Export transactions CSV', () => downloadCsvBundle(), 'ghost'),
      el('a', { class: 'btn ghost', href: '#/office' }, 'Office'),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Sync now', () => void syncNow().then(() => ctx.refresh())),
      button('Recently deleted', () => ctx.navigate('trash'), 'ghost'),
      button(
        'Clear browser cache and re-download',
        async () => {
          if (!confirm('Clear the browser copy? MariaDB keeps everything; the app downloads it again.')) return;
          await store.resetLocal();
          await ctx.refresh();
        },
        'danger',
      ),
    ),
    el(
      'p',
      { class: 'muted' },
      'The JSON backup holds every row and can be restored here or on another device. For MariaDB itself, use mysqldump — see README.md.',
    ),
  );
}

export function pickRestoreFile(ctx) {
  const picker = el('input', { type: 'file', accept: '.json,application/json' });
  picker.addEventListener('change', async () => {
    const file = picker.files?.[0];
    if (file) await restoreFile(file, ctx);
  });
  picker.click();
}

async function restoreFile(file, ctx) {
  try {
    const payload = readBackup(await file.text());
    const preview = previewRestore(payload);
    if (!preview.total) throw new Error('That backup has no rows to restore.');
    const when = payload.exportedAt ? String(payload.exportedAt).slice(0, 10) : 'that file';
    if (
      !confirm(
        `Restore ${preview.total} rows from ${when}?\n\n${preview.replacing} replace rows already in this browser and ${preview.adding} are new. Nothing is deleted.`,
      )
    ) {
      return;
    }
    const { restored, skipped } = await restoreBackup(payload);
    const audit = integrityIssues(state.data);
    ui.audit = audit;
    ui.notice = `Restored ${restored} rows${skipped.length ? `, skipped ${skipped.length}` : ''}.${
      audit.ok ? ' The data check found no errors.' : ` The data check found ${audit.errors.length} error(s).`
    }`;
    ui.error = '';
    scheduleSync();
  } catch (err) {
    ui.error = err.message;
    ui.notice = '';
  }
  ctx.refresh();
}

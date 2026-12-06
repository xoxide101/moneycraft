// Connection card: where the data lives, the storage test, and what switching
// to a server will queue.

import { el } from '../../lib.js';
import * as store from '../../store.js';
import { scheduleSync, syncNow } from '../../sync.js';
import {
  CONNECTION_MODES,
  getConnection,
  normalizeUrl,
  probeBase,
  saveConnection,
} from '../../connection.js';
import { banner, button, card, field, input, select } from '../../ui.js';
import { ui } from './shared.js';

// Survives re-renders, so picking a mode is not undone by the repaint that
// shows the server fields. Reseeded when the saved connection changes
// elsewhere, such as the test-data card's browser-only shortcut.
let connectionDraft = null;
let connectionDraftBase = '';

export function connectionCard(ctx) {
  const current = getConnection();
  const signature = `${current.mode}\n${current.serverUrl}\n${current.token}`;
  if (!connectionDraft || connectionDraftBase !== signature) {
    connectionDraft = { mode: current.mode, serverUrl: current.serverUrl, token: current.token };
    connectionDraftBase = signature;
  }
  const draft = connectionDraft;
  const test = ui.connectionTest;
  const manual = draft.mode === 'server';
  const local = draft.mode === 'local';
  // Leaving browser-only mode seeds the outbox from the local rows, so say how
  // much will move before the switch is saved.
  const leavingLocal = current.mode === 'local' && draft.mode !== 'local';

  return card(
    'Connection',
    el(
      'p',
      { class: 'muted' },
      'Moneycraft is a static site: it always works in this browser. Point it at a Moneycraft server to also keep the data in MariaDB and share it with other devices.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field(
        'Mode',
        select(CONNECTION_MODES, draft.mode, (value) => {
          draft.mode = value;
          ui.connectionTest = null;
          if (value !== 'local' && getConnection().mode === 'local') {
            ui.queuePlan = null;
            void store
              .localRowCounts()
              .then((counts) => {
                ui.queuePlan = counts;
                ctx.refresh();
              })
              .catch((err) => {
                ui.queuePlan = { error: err.message };
                ctx.refresh();
              });
          }
          ctx.refresh();
        }),
      ),
      field(
        'Server address',
        input({
          value: draft.serverUrl,
          placeholder: '192.168.1.20:3000',
          disabled: !manual,
          oninput: (event) => (draft.serverUrl = event.target.value),
        }),
        manual
          ? 'Include the port. http:// is added if you leave it out.'
          : 'Only used in “Connect to a server” mode.',
      ),
      field(
        'Access token',
        input({
          type: 'password',
          value: draft.token,
          placeholder: 'Leave empty if the server has none',
          oninput: (event) => (draft.token = event.target.value),
        }),
        'Matches API_TOKEN in dev/.env. Kept in this browser only.',
      ),
    ),
    test
      ? banner(
          test.ok
            ? test.local
              ? `Browser storage works: ${test.rows} ${test.rows === 1 ? 'row' : 'rows'} in ${test.stores} ${test.stores === 1 ? 'store' : 'stores'}. In this mode nothing is sent anywhere.`
              : `Connected${test.database ? ` to database “${test.database}”` : ''}.`
            : test.local
              ? `Browser storage is not available: ${test.error}`
              : `Not connected: ${test.error}`,
          test.ok ? 'info' : 'warn',
        )
      : null,
    leavingLocal
      ? el(
          'p',
          { class: 'muted' },
          ui.queuePlan
            ? ui.queuePlan.error
              ? `Could not count the rows held in this browser: ${ui.queuePlan.error}`
              : `${ui.queuePlan.rows} ${ui.queuePlan.rows === 1 ? 'row' : 'rows'} in ${ui.queuePlan.stores} ${ui.queuePlan.stores === 1 ? 'store' : 'stores'} will be queued for the server when you save. Nothing is replaced; the server starts from what is here.`
            : 'Counting the rows held in this browser…',
        )
      : null,
    el(
      'div',
      { class: 'row-actions' },
      manual
        ? button('Test', async () => {
            const result = await probeBase(normalizeUrl(draft.serverUrl));
            ui.connectionTest = { ok: result.ok, error: result.error, database: result.database };
            ctx.refresh();
          })
        : local
          ? button('Test storage', async () => {
              try {
                const counts = await store.localRowCounts();
                ui.connectionTest = {
                  ok: true,
                  local: true,
                  rows: counts.rows,
                  stores: counts.stores,
                };
              } catch (err) {
                ui.connectionTest = { ok: false, local: true, error: err.message };
              }
              ctx.refresh();
            })
          : null,
      button(
        'Save connection',
        async () => {
          const previous = getConnection();
          saveConnection({
            mode: draft.mode,
            serverUrl: normalizeUrl(draft.serverUrl),
            token: draft.token.trim(),
          });
          // The card now reads the saved connection, not the draft that led here.
          connectionDraft = null;
          connectionDraftBase = '';
          ui.connectionTest = null;
          ui.queuePlan = null;
          // Rows written while there was no server were never queued; the local
          // copy is the truth, so seed the outbox from it once on connect.
          if (previous.mode === 'local' && draft.mode !== 'local') {
            try {
              const queued = await store.queueSeed();
              ui.notice = `${queued} rows queued for the server.`;
            } catch (err) {
              ui.error = `Could not queue the rows held in this browser: ${err.message}`;
            }
          }
          await syncNow();
          ctx.refresh();
        },
        'primary',
      ),
    ),
  );
}

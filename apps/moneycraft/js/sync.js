// Sync engine: push the outbox in batches, then pull every entity page by page.
//
//  - in "browser only" mode nothing is sent anywhere: the app is a normal
//    website backed by IndexedDB
//  - in "automatic" mode it uses the server that served the page, and quietly
//    falls back to browser-only when there is none (a static folder, file://,
//    or a server that is down)
//  - operations are sent in batches the server accepts, so a 2,000-row CSV
//    import cannot clear rows it never uploaded
//  - the outbox is immutable and keyed by opId, so clearing exactly the batch we
//    sent cannot lose an edit made while the request was in flight
//  - an operation the server refuses leaves the outbox but is not thrown away:
//    it waits in a rejected list the banner can show, retry or dismiss

import { apiUrl, authHeaders, getConnection } from './connection.js';
import { ENTITY_STORE, clearOps, enqueue, getMeta, pendingOps, putMany, setMeta } from './store.js';
import { actorHeaders } from './staff.js';

export const PUSH_BATCH = 400;

const REJECTED_KEY = 'rejectedOps';

const listeners = new Set();
let running = false;
let timer = null;
// Once automatic mode confirms this static host has no /api/sync endpoint,
// stop polling every 15s until the user explicitly clicks Sync now.
let autoNoServer = false;

export let status = {
  state: 'idle',
  message: '',
  pending: 0,
  syncedAt: null,
  mode: 'auto',
  rejected: [],
};

export function onStatus(fn) {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

function emit(patch) {
  status = { ...status, ...patch };
  for (const fn of listeners) fn(status);
}

async function errorText(response) {
  try {
    const body = await response.json();
    return body.error || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

/** Changes the server refused, kept with the error so they can be retried. */
export async function rejectedOps() {
  return (await getMeta(REJECTED_KEY, [])) || [];
}

async function recordRejected(entries) {
  const existing = await rejectedOps();
  const known = new Set(existing.map((row) => row.op?.opId));
  const added = entries.filter((entry) => !known.has(entry.op.opId));
  if (!added.length) return existing;
  const next = [...existing, ...added];
  await setMeta(REJECTED_KEY, next);
  return next;
}

/**
 * Put every refused change back in the outbox and try again. The operation ids
 * are unchanged, so anything the server already applied stays a no-op.
 * Dismissed refusals are left alone: the user already said not to send them.
 */
export async function retryRejectedOps() {
  const failed = await rejectedOps();
  const retryable = failed.filter((row) => !row.dismissed);
  if (!retryable.length) return;
  const queued = new Set((await pendingOps()).map((op) => op.opId));
  for (const row of retryable) {
    const op = row?.op;
    if (!op?.opId || queued.has(op.opId)) continue;
    await enqueue({ ...op, queuedAt: new Date().toISOString() });
    queued.add(op.opId);
  }
  const kept = failed.filter((row) => row.dismissed);
  await setMeta(REJECTED_KEY, kept);
  emit({ rejected: kept, state: 'idle', message: '' });
  await syncNow();
}

/**
 * Stop asking about refused changes the user does not want to fix. The entry is
 * kept (marked dismissed) so the pill can still say, honestly, that this row
 * exists only in this browser: the local store keeps the edit, nothing is sent.
 * Editing the same row again clears it, because that write gets its own chance.
 */
export async function dismissRejectedOps() {
  const entries = await rejectedOps();
  if (!entries.length) return;
  const next = entries.map((row) => ({ ...row, dismissed: true }));
  await setMeta(REJECTED_KEY, next);
  emit({ rejected: next, state: 'idle', message: '' });
  await syncNow();
}

/** A row was written again and accepted, so nothing about it is unsent. */
async function forgetAccepted(ops) {
  if (!ops.length) return;
  const entries = await rejectedOps();
  if (!entries.length) return;
  const solved = new Set(ops.map((op) => `${op.entity}:${op.entityId}`));
  const next = entries.filter(
    (row) => !solved.has(`${row.op?.entity}:${row.op?.entityId}`),
  );
  if (next.length !== entries.length) await setMeta(REJECTED_KEY, next);
}

export async function syncNow({ force = false } = {}) {
  if (running) return;

  const { mode } = getConnection();
  if (force) autoNoServer = false;
  if (mode === 'auto' && autoNoServer && !force) return;
  const quarantined = await rejectedOps().catch(() => []);
  emit({ mode, rejected: quarantined });

  if (mode === 'local') {
    emit({ state: 'local', message: 'Stored in this browser', pending: (await pendingOps()).length });
    return;
  }

  if (!navigator.onLine) {
    emit({ state: 'offline', message: 'No network — changes are queued locally.' });
    return;
  }

  running = true;
  try {
    emit({ state: 'syncing', message: '' });

    const queued = await pendingOps();
    let since = Number(await getMeta('cursor', 0)) || 0;
    let index = 0;
    let guard = 0;

    while (guard < 80) {
      guard += 1;

      const batch = queued.slice(index, index + PUSH_BATCH);
      const ops = batch.map(({ opId, entity, type, entityId, payload }) => ({
        opId,
        entity,
        type,
        entityId,
        payload,
      }));

      const response = await fetch(apiUrl('/api/sync'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaders(), ...actorHeaders() },
        body: JSON.stringify({ since, ops }),
      });
      if (!response.ok) {
        const error = new Error(
          response.status === 401
            ? 'Server rejected the access token — check Settings → Connection.'
            : await errorText(response),
        );
        error.status = response.status;
        throw error;
      }
      const raw = await response.text();
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        // A static host with an SPA fallback answers with an HTML page and 200.
        // That is "no API here", not a JSON error to show the user.
        const error = new Error('The web server answered with a page, not the Moneycraft API.');
        error.noApi = true;
        throw error;
      }

      if (batch.length) {
        const results = new Map(
          (data.applied || [])
            .filter((entry) => entry && entry.opId)
            .map((entry) => [entry.opId, entry]),
        );
        const accepted = [];
        const refused = [];
        for (const op of batch) {
          const result = results.get(op.opId);
          // No answer for this operation: leave it queued for the next sync.
          if (!result) continue;
          if (result.ok) {
            accepted.push(op);
          } else {
            refused.push({
              op: {
                opId: op.opId,
                entity: op.entity,
                type: op.type,
                entityId: op.entityId,
                payload: op.payload,
              },
              error: result.error || 'That change was refused.',
              at: new Date().toISOString(),
            });
          }
        }
        // Only accepted operations leave the outbox quietly. Refused ones are
        // recorded first (so a storage error cannot lose them), then moved to
        // the rejected list, where they survive a reload and can be retried.
        if (refused.length) await recordRejected(refused);
        await clearOps([
          ...accepted.map((op) => op.opId),
          ...refused.map((entry) => entry.op.opId),
        ]);
        await forgetAccepted(accepted);
        index += batch.length;
      }

      for (const [entity, rows] of Object.entries(data.changes || {})) {
        const storeName = ENTITY_STORE[entity];
        if (storeName && rows?.length) await putMany(storeName, rows);
      }

      since = Number(data.rev ?? since);

      const moreToPull = Boolean(data.hasMore);
      const moreToPush = index < queued.length;
      if (!moreToPull && !moreToPush) break;
    }

    await setMeta('cursor', since);

    const refused = await rejectedOps();
    if (refused.length) {
      emit({
        state: 'error',
        message: `${refused.length} change${refused.length > 1 ? 's' : ''} refused by the server`,
        pending: (await pendingOps()).length,
        rejected: refused,
      });
      return;
    }

    emit({
      state: 'synced',
      message: '',
      pending: (await pendingOps()).length,
      syncedAt: new Date(),
      rejected: [],
    });
  } catch (err) {
    const pending = (await pendingOps().catch(() => [])).length;
    // A static host answers the API with 404/405 and a network failure throws a
    // TypeError: both mean "no server here", so automatic mode stays local.
    // A 401 or 500 means a server did answer, and hiding that would leave the
    // user believing their data syncs when it does not.
    const noServer =
      err instanceof TypeError || err.noApi || err.status === 404 || err.status === 405;

    if (mode === 'auto' && noServer) {
      autoNoServer = true;
      emit({
        state: 'local',
        message: 'No server found — data stays in this browser',
        pending,
      });
    } else {
      emit({
        state: 'error',
        message: noServer ? 'Server is not running' : err.message,
        pending,
      });
    }
  } finally {
    running = false;
  }
}

/** Queue a sync shortly after a local change (coalesces bursts of edits). */
export function scheduleSync(delay = 250) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    void syncNow();
  }, delay);
}

export function startAutoSync() {
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => emit({ state: 'offline', message: 'Offline.' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  setInterval(() => {
    // Browser-only mode (or a static host already detected as having no API)
    // has nothing to send; avoid polling /api/sync every 15 seconds.
    const { mode } = getConnection();
    if (document.visibilityState === 'visible' && mode !== 'local' && !(mode === 'auto' && autoNoServer)) {
      void syncNow();
    }
  }, 15000);
  void pendingOps().then((rows) => emit({ pending: rows.length }));
}

// Syncraft Core: the optional server copy.
//
// It is off by default. With no setting there is no network call at all, so
// the app stays guest-only: localStorage and the IndexedDB copy hold the work.
//
// To turn it on, save one setting in this browser:
//   localStorage.setItem('syncraft.sync', JSON.stringify({
//     url: 'https://example.com/api/syncraft',
//     token: '<session token>',
//     boardId: 'main'
//   }));
//
// Server contract (the adapter expects this shape):
//   GET  {url}/boards/{boardId}
//        -> 200 { board: <the saved document>, revision: <number> }
//        -> 404 when the board is new
//   PUT  {url}/boards/{boardId}
//        body: { board: <the saved document> }
//        header: If-Match: <revision>
//        -> 200 { revision: <new number> }
//        -> 409 or 412 when another copy got there first
// A board id is one page. The same document shape goes up and down, so the
// server needs no knowledge of cards, strings or views.

const SETTING_KEY = 'syncraft.sync';

export function syncConfig() {
  let raw = null;
  try {
    raw = localStorage.getItem(SETTING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const cfg = JSON.parse(raw);
    if (!cfg || !/^https?:\/\//.test(String(cfg.url || ''))) return null;
    return {
      url: String(cfg.url).replace(/\/+$/, ''),
      token: String(cfg.token || ''),
      boardId: String(cfg.boardId || 'main'),
    };
  } catch {
    return null;
  }
}

export function syncOn() {
  return !!syncConfig();
}

function headers(cfg, extra) {
  const out = { Accept: 'application/json' };
  if (cfg.token) out.Authorization = 'Bearer ' + cfg.token;
  return Object.assign(out, extra || {});
}

function boardUrl(cfg) {
  return cfg.url + '/boards/' + encodeURIComponent(cfg.boardId);
}

// The latest snapshot and its revision. A new board answers 404.
export async function pullBoard(cfg) {
  const res = await fetch(boardUrl(cfg), { headers: headers(cfg), cache: 'no-store' });
  if (res.status === 404) return { board: null, revision: 0 };
  if (!res.ok) throw new Error('Pull failed with ' + res.status + '.');
  const body = await res.json();
  return { board: body && body.board ? body.board : null, revision: Number(body && body.revision) || 0 };
}

// Send the whole document. If-Match stops one copy from overwriting another.
export async function pushBoard(cfg, doc, revision) {
  const res = await fetch(boardUrl(cfg), {
    method: 'PUT',
    headers: headers(cfg, { 'Content-Type': 'application/json', 'If-Match': String(revision) }),
    body: JSON.stringify({ board: doc }),
  });
  if (res.status === 409 || res.status === 412) return { conflict: true, revision };
  if (!res.ok) throw new Error('Push failed with ' + res.status + '.');
  const body = await res.json().catch(() => ({}));
  return { conflict: false, revision: Number(body && body.revision) || revision + 1 };
}

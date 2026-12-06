// Where the app keeps its data. Stored in localStorage, changed from the UI.
//
//   auto   – use whatever server served this page (relative /api)
//   server – a Moneycraft server at an address you type (works for a static
//            copy of the app pointed at a server on your LAN)
//   local  – no server at all: everything stays in this browser's IndexedDB

const KEY = 'moneycraft.connection';

export const CONNECTION_MODES = [
  { value: 'auto', label: 'Automatic — use the server that served this page' },
  { value: 'server', label: 'Connect to a server (any address)' },
  { value: 'local', label: 'This browser only (no server)' },
];

export function getConnection() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || '{}');
    const mode = CONNECTION_MODES.some((option) => option.value === stored.mode)
      ? stored.mode
      : 'auto';
    return {
      mode,
      serverUrl: stored.serverUrl || '',
      token: stored.token || '',
    };
  } catch {
    return { mode: 'auto', serverUrl: '', token: '' };
  }
}

/** Headers for API calls. Empty when no token is configured. */
export function authHeaders() {
  const { token } = getConnection();
  return token ? { authorization: `Bearer ${token}` } : {};
}

export function saveConnection(patch) {
  const next = { ...getConnection(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function normalizeUrl(value) {
  let url = String(value || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

/** Empty string means "same origin as the page". */
export function apiBase() {
  const { mode, serverUrl } = getConnection();
  return mode === 'server' ? normalizeUrl(serverUrl) : '';
}

export function apiUrl(path) {
  return `${apiBase()}${path}`;
}

/** Health-check any base URL ('' = same origin) without saving it first. */
export async function probeBase(base, timeout = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${base}/api/health`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: authHeaders(),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) {
      return { ok: false, base, error: data.error || `HTTP ${response.status}` };
    }
    return { ok: true, base, database: data.database };
  } catch (err) {
    const reason =
      err.name === 'AbortError'
        ? 'no answer within 2.5s'
        : err.message === 'Failed to fetch'
          ? 'no server answered (wrong address, or not started)'
          : err.message;
    return { ok: false, base, error: reason };
  } finally {
    clearTimeout(timer);
  }
}

/** Health-check the currently configured connection. */
export async function probeServer(timeout = 2500) {
  const { mode } = getConnection();
  if (mode === 'local') {
    return { ok: false, local: true, error: 'Browser-only mode is selected.' };
  }
  return probeBase(apiBase(), timeout);
}

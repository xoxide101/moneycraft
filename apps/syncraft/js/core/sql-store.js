// Syncraft Core: the work in a small SQL database that lives in this browser.
//
// SQLite runs in this page as WebAssembly (js/vendor/sql-wasm.js, MIT). The
// database file sits in IndexedDB, so the work is no longer held to the 5
// million letters that localStorage allows. One page is written on its own,
// and a query can ask which page takes the most room.
//
// The shape the app knows stays the same. Each row holds the JSON of one part:
//
//   binders   (id, sort, json)
//   notebooks (id, sort, json)              a notebook without its sections
//   sections  (id, notebook, sort, json)    a section without its pages
//   pages     (id, notebook, section, sort, json)
//   inbox     (key, json)                   notes, ink, frames, links
//   meta      (key, value)                  format, version, savedAt

const DB_NAME = 'syncraft-sql';
const DB_STORE = 'files';
const FILE_KEY = 'work.db';
const APP_FORMAT = 'syncraft';

let sql = null; // the sql.js module, once its WebAssembly file is loaded
let db = null; // the open database
let tried = false; // the open step runs once
let written = new Map(); // "table:id" -> last JSON written, so one page is enough
let saveTimer = 0;
let flushTimer = 0;
let pending = null; // the newest document that is not written yet
let lastSize = 0;
let needsVacuum = false; // a save deleted a row, so the file has room to give back
let onFail = null;

// ------------------------------------------------------------ the file on disk

function openIDB() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const opened = req.result;
        if (!opened.objectStoreNames.contains(DB_STORE)) opened.createObjectStore(DB_STORE, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function readFile() {
  const idb = await openIDB();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const req = idb.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(FILE_KEY);
      req.onsuccess = () => {
        const row = req.result;
        const bytes = row && row.bytes;
        resolve(bytes instanceof Uint8Array ? bytes : bytes ? new Uint8Array(bytes) : null);
      };
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function writeFile(bytes) {
  const idb = await openIDB();
  if (!idb) return false;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put({ key: FILE_KEY, bytes, savedAt: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (e) {
      resolve(false);
    }
  });
}

// ---------------------------------------------------------------- the database

function rows(statement, params) {
  const out = [];
  if (!db) return out;
  const stmt = db.prepare(statement);
  try {
    if (params) stmt.bind(params);
    while (stmt.step()) out.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return out;
}

function run(statement, params) {
  db.run(statement, params || []);
}

// Open the database. A false answer means this browser cannot run it, and the
// app keeps the localStorage copy it had before.
export async function openStore() {
  if (tried) return Boolean(db);
  tried = true;
  if (typeof window === 'undefined' || typeof window.initSqlJs !== 'function' || typeof indexedDB === 'undefined') return false;
  try {
    sql = await window.initSqlJs({ locateFile: (file) => `./js/vendor/${file}` });
  } catch (e) {
    return false;
  }
  const bytes = await readFile();
  try {
    db = bytes && bytes.length ? new sql.Database(bytes) : new sql.Database();
  } catch (e) {
    try {
      db = new sql.Database();
    } catch (inner) {
      return false;
    }
  }
  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS binders (id TEXT PRIMARY KEY, sort INTEGER, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notebooks (id TEXT PRIMARY KEY, sort INTEGER, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sections (id TEXT PRIMARY KEY, notebook TEXT, sort INTEGER, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, notebook TEXT, section TEXT, sort INTEGER, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS inbox (key TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  } catch (e) {
    db = null;
    return false;
  }
  lastSize = bytes ? bytes.length : 0;
  return true;
}

export function storeReady() {
  return Boolean(db);
}

export function setStoreError(handler) {
  onFail = typeof handler === 'function' ? handler : null;
}

function failed() {
  if (onFail) onFail();
}

// The whole work, put back together from its rows. A null answer means the
// database holds no work yet.
export function loadStore() {
  if (!db) return null;
  try {
    const meta = new Map(rows('SELECT key, value FROM meta').map((row) => [row.key, row.value]));
    if (meta.get('format') !== APP_FORMAT) return null;
    const data = { binders: [], notebooks: [], deleted: [], activity: [], inbox: { notes: [], ink: [], frames: [], links: [], deleted: [], createdAt: '', updatedAt: '', history: [] } };
    for (const row of rows('SELECT json FROM binders ORDER BY sort')) data.binders.push(JSON.parse(row.json));
    for (const book of rows('SELECT id, json FROM notebooks ORDER BY sort')) {
      const notebook = JSON.parse(book.json);
      notebook.sections = [];
      for (const part of rows('SELECT id, json FROM sections WHERE notebook = ? ORDER BY sort', [book.id])) {
        const section = JSON.parse(part.json);
        section.pages = rows('SELECT json FROM pages WHERE section = ? ORDER BY sort', [part.id])
          .map((page) => JSON.parse(page.json));
        notebook.sections.push(section);
      }
      data.notebooks.push(notebook);
    }
    for (const row of rows('SELECT key, json FROM inbox')) {
      if (Object.prototype.hasOwnProperty.call(data.inbox, row.key)) data.inbox[row.key] = JSON.parse(row.json);
    }
    if (meta.has('deleted')) {
      try {
        const deleted = JSON.parse(meta.get('deleted'));
        if (Array.isArray(deleted)) data.deleted = deleted;
      } catch (e) {
        data.deleted = [];
      }
    }
    if (meta.has('activity')) {
      try {
        const activity = JSON.parse(meta.get('activity'));
        if (Array.isArray(activity)) data.activity = activity;
      } catch (e) {
        data.activity = [];
      }
    }
    return {
      format: APP_FORMAT,
      version: 1,
      data,
      savedAt: Number(meta.get('savedAt')) || 0,
      ui: null,
    };
  } catch (e) {
    return null;
  }
}

// Write one part of the work, one row. A row that did not change is skipped, so
// a move on one board writes one page, not the whole library.
function writeRows(table, wanted, extra = {}) {
  const seen = new Set();
  let dropped = 0;
  const exists = new Set(rows(`SELECT id FROM ${table}`).map((row) => row.id));
  for (const [id, json] of wanted) {
    seen.add(id);
    const key = `${table}:${id}`;
    if (written.get(key) === json) continue;
    const sort = extra.sort ? extra.sort(id) : 0;
    const owner = extra.owner ? extra.owner(id) : {};
    const cols = ['id', 'sort', ...Object.keys(owner), 'json'];
    const vals = [id, sort, ...Object.values(owner), json];
    run(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);
    written.set(key, json);
  }
  // A row for a part that is gone leaves the database too.
  const drop = [...exists].filter((id) => !seen.has(id));
  if (drop.length) {
    run(`DELETE FROM ${table} WHERE id IN (${drop.map(() => '?').join(', ')})`, drop);
    for (const id of drop) written.delete(`${table}:${id}`);
  }
  dropped = drop.length;
  return dropped;
}

function writeNow() {
  if (!db || !pending) return;
  const doc = pending;
  pending = null;
  const notebooks = Array.isArray(doc.data && doc.data.notebooks) ? doc.data.notebooks : [];
  const binders = Array.isArray(doc.data && doc.data.binders) ? doc.data.binders : [];
  try {
    let dropped = 0;
    db.run('BEGIN');
    run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', ['format', APP_FORMAT]);
    run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', ['version', '1']);
    run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', ['savedAt', String(Number(doc.savedAt) || Date.now())]);
    const deletedValue = JSON.stringify(Array.isArray(doc.data && doc.data.deleted) ? doc.data.deleted : []);
    if (written.get('meta:deleted') !== deletedValue) {
      run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', ['deleted', deletedValue]);
      written.set('meta:deleted', deletedValue);
    }
    const activityValue = JSON.stringify(Array.isArray(doc.data && doc.data.activity) ? doc.data.activity : []);
    if (written.get('meta:activity') !== activityValue) {
      run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', ['activity', activityValue]);
      written.set('meta:activity', activityValue);
    }

    const binderRows = new Map();
    binders.forEach((binder, at) => binderRows.set(String(binder.id), JSON.stringify(binder)));
    dropped += writeRows('binders', binderRows, { sort: (id) => binders.findIndex((b) => String(b.id) === id) });

    const bookRows = new Map();
    const partRows = new Map();
    const ownerOfPart = new Map();
    const pageRows = new Map();
    const ownerOfPage = new Map();
    notebooks.forEach((notebook, bookAt) => {
      const book = { ...notebook };
      book.sections = [];
      bookRows.set(String(notebook.id), JSON.stringify(book));
      const sections = Array.isArray(notebook.sections) ? notebook.sections : [];
      sections.forEach((section, partAt) => {
        const kept = { ...section };
        kept.pages = [];
        partRows.set(String(section.id), JSON.stringify(kept));
        ownerOfPart.set(String(section.id), { notebook: String(notebook.id), partAt });
        const pages = Array.isArray(section.pages) ? section.pages : [];
        pages.forEach((page, pageAt) => {
          pageRows.set(String(page.id), JSON.stringify(page));
          ownerOfPage.set(String(page.id), { notebook: String(notebook.id), section: String(section.id), pageAt });
        });
      });
    });
    dropped += writeRows('notebooks', bookRows, { sort: (id) => notebooks.findIndex((n) => String(n.id) === id) });
    dropped += writeRows('sections', partRows, {
      sort: (id) => (ownerOfPart.get(id) || {}).partAt || 0,
      owner: (id) => ({ notebook: (ownerOfPart.get(id) || {}).notebook || '' }),
    });
    dropped += writeRows('pages', pageRows, {
      sort: (id) => (ownerOfPage.get(id) || {}).pageAt || 0,
      owner: (id) => {
        const where = ownerOfPage.get(id) || {};
        return { notebook: where.notebook || '', section: where.section || '' };
      },
    });

    const inbox = (doc.data && doc.data.inbox) || {};
    for (const key of ['notes', 'ink', 'frames', 'links', 'deleted', 'createdAt', 'updatedAt', 'history']) {
      const empty = key === 'createdAt' || key === 'updatedAt' ? '' : [];
      const value = JSON.stringify(inbox[key] === undefined ? empty : inbox[key]);
      if (written.get(`inbox:${key}`) === value) continue;
      run('INSERT OR REPLACE INTO inbox (key, json) VALUES (?, ?)', [key, value]);
      written.set(`inbox:${key}`, value);
    }
    db.run('COMMIT');
    // A deleted page leaves its room in the file. VACUUM gives that room back,
    // so the meter drops when a big page goes. It waits for the file write, so
    // the save stays quick and the rebuild happens once, on the quiet timer.
    if (dropped) needsVacuum = true;
    scheduleFlush();
  } catch (e) {
    try {
      db.run('ROLLBACK');
    } catch (inner) {
      /* the next save starts again */
    }
    failed();
  }
}

// A save waits a moment, so a drag that fires many times writes once.
export function saveStore(doc) {
  if (!db || !doc) return false;
  pending = doc;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeNow, 500);
  return true;
}

function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushStore().catch(() => failed());
  }, 2000);
}

// Put the database file on disk. This runs a moment after the last change, so a
// burst of typing writes the file once.
export async function flushStore() {
  if (!db) return false;
  clearTimeout(flushTimer);
  try {
    if (pending) writeNow();
    if (needsVacuum) {
      needsVacuum = false;
      try {
        db.run('VACUUM');
      } catch (e) {
        needsVacuum = true; // the next quiet write tries again
      }
    }
    const bytes = db.export();
    lastSize = bytes.length;
    const ok = await writeFile(bytes);
    if (!ok) failed();
    return ok;
  } catch (e) {
    failed();
    return false;
  }
}

// The size of the file, in bytes. It is the number the meter shows.
export function storeSize() {
  return lastSize;
}

// The pages that take the most room, biggest first. This is what SQL is for.
export function biggestPages(limit = 12) {
  if (!db) return [];
  try {
    return rows('SELECT id, json FROM pages ORDER BY length(json) DESC LIMIT ?', [limit]).map((row) => {
      let page = {};
      try {
        page = JSON.parse(row.json);
      } catch (e) {
        page = {};
      }
      return { id: row.id, name: String(page.name || 'Untitled page'), size: row.json.length };
    });
  } catch (e) {
    return [];
  }
}

// A small report of what the database holds, for the meter box.
export function storeReport() {
  if (!db) return null;
  try {
    const one = (statement) => Number((rows(statement)[0] || {}).n) || 0;
    return {
      pages: one('SELECT COUNT(*) AS n FROM pages'),
      notebooks: one('SELECT COUNT(*) AS n FROM notebooks'),
      bytes: lastSize,
    };
  } catch (e) {
    return null;
  }
}

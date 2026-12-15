// Syncraft data model: the saved document, checked and made safe on load.
// Every function here is pure, so a test can call it with a plain object.
// normalize takes the sample document and the string cleaner as arguments,
// so this module has no link back to the app.

import { fixBoardParents } from './boards.js?v=1';
import { cleanSpot, nearestSpot } from './strings.js?v=2';

export const LINK_COLORS = ['#c2410c', '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#1f2228'];

export const LINK_WEIGHTS = [
  { key: 'thread', name: 'Thread', width: 1.5, dash: '' },
  { key: 'string', name: 'String', width: 2.5, dash: '' },
  { key: 'yarn', name: 'Yarn', width: 3.5, dash: '7 3' },
  { key: 'rope', name: 'Rope', width: 5, dash: '' },
];

// A pin head twice as wide shows four times the area. The pins stay small
// next to a card, but each one is easy to see.
export const LINK_PINS = [
  { key: 'little', name: 'Little pin', size: 9, needle: 16 },
  { key: 'push', name: 'Push pin', size: 13, needle: 20 },
  { key: 'large', name: 'Large push pin', size: 18, needle: 24 },
];

// Old boards saved round, red and blue pins. They all become push pins.
const PIN_LEGACY = { round: 'push', red: 'push', blue: 'push' };

export function normalizePin(key) {
  const next = PIN_LEGACY[key] || key;
  return LINK_PINS.some((pin) => pin.key === next) ? next : 'little';
}

export const TITLE_MAX = 128;

// Every object keeps its birth time, its last change time and a short log of
// changes. The log is oldest first; the screen shows newest first.
export const HISTORY_MAX = 40;
export const HISTORY_SNAPSHOT_MAX = 120000;
export const DELETED_MAX = 80;
export const ACTIVITY_MAX = 200;

export function isoTime(value, fallback = '') {
  if (value == null || value === '') return fallback;
  const at = new Date(typeof value === 'number' ? value : String(value));
  return Number.isFinite(at.getTime()) ? at.toISOString() : fallback;
}

export function cleanHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(-HISTORY_MAX)) {
    if (!item || typeof item !== 'object') continue;
    const at = isoTime(item.at, '');
    if (!at) continue;
    let snapshot = null;
    if (item.snapshot && typeof item.snapshot === 'object') {
      try {
        const text = JSON.stringify(item.snapshot);
        if (text && text.length <= HISTORY_SNAPSHOT_MAX) snapshot = JSON.parse(text);
      } catch {
        snapshot = null;
      }
    }
    const event = {
      id: item.id ? String(item.id).slice(0, 64) : uid(),
      at,
      action: String(item.action || 'updated').slice(0, 24),
      label: String(item.label || '').slice(0, 160),
      fields: Array.isArray(item.fields) ? item.fields.filter((f) => typeof f === 'string').slice(0, 20) : [],
    };
    if (snapshot) event.snapshot = snapshot;
    out.push(event);
  }
  return out;
}

function stampFields(raw, now) {
  const created = isoTime(raw && raw.createdAt, now);
  const changed = isoTime(raw && raw.updatedAt, created);
  return {
    createdAt: created,
    updatedAt: changed && changed < created ? created : changed,
    history: cleanHistory(raw && raw.history),
  };
}

// The most a list, a document or a note can hold. The app stops at these
// limits and says so, so a save never cuts work away.
export const LIST_ITEMS_MAX = 60;

export const DOC_SECTIONS_MAX = 600;

export const NOTE_TEXT_MAX = 20000;

export const CHART_COLORS = ['#e8590c', '#1864ab', '#2b8a3e', '#c2255c', '#7048e8', '#0c8599', '#f08c00', '#5c940d', '#a61e4d', '#495057'];

export const INLINE_COLORS = { red: '#c92a2a', green: '#2b8a3e', blue: '#1864ab', orange: '#d9480f', purple: '#7048e8', grey: '#6b6b6b' };

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function number(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// An inline mark: a colour, a link, code, a strike, bold or italic. Marks can
// sit inside other marks, so the parser walks the text and builds a small tree.
const COLOR_START = /^\{(red|green|blue|orange|purple|grey)\}/;
const LINK_MARK = /^\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/;
const MARK_KINDS = { '~~': 'strike', '**': 'bold', __: 'bold' };

function plainOf(parts) {
  return parts.map((part) => (part.parts ? plainOf(part.parts) : part.text)).join('');
}

// The closing mark after `from`. A bold run of three closes italic then bold,
// so the last two stars belong to the bold.
function closeMark(raw, from, token) {
  let i = from;
  while (i < raw.length) {
    if (token.length === 2) {
      if (raw.startsWith(token, i)) {
        let run = 0;
        while (raw[i + run] === token[0]) run += 1;
        return run % 2 === 1 ? i + run - 2 : i;
      }
    } else if (raw[i] === token) {
      if (raw[i + 1] === token) {
        i += 2;
        continue;
      }
      if (i + 1 >= raw.length || !/\w/.test(raw[i + 1])) return i;
    }
    i += 1;
  }
  return -1;
}

function parseMarks(raw) {
  const out = [];
  let text = '';
  const flush = () => {
    if (text) {
      out.push({ type: 'text', text });
      text = '';
    }
  };
  const marked = (type, inner) => {
    const parts = parseMarks(inner);
    flush();
    out.push({ type, text: plainOf(parts), parts });
  };
  let i = 0;
  while (i < raw.length) {
    const rest = raw.slice(i);
    if (rest[0] === '\\' && rest.length > 1 && '*_~`[]{}'.includes(rest[1])) {
      text += rest[1];
      i += 2;
      continue;
    }
    const color = COLOR_START.exec(rest);
    if (color) {
      const start = i + color[0].length;
      const end = raw.indexOf('{/}', start);
      if (end > start) {
        const parts = parseMarks(raw.slice(start, end));
        flush();
        out.push({ type: 'color', color: color[1], text: plainOf(parts), parts });
        i = end + 3;
        continue;
      }
    }
    const link = LINK_MARK.exec(rest);
    if (link) {
      flush();
      out.push({ type: 'link', text: link[1], href: link[2] });
      i += link[0].length;
      continue;
    }
    if (rest[0] === '`') {
      const end = raw.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: 'code', text: raw.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    const pair = rest.startsWith('~~') ? '~~' : rest.startsWith('**') ? '**' : rest.startsWith('__') ? '__' : '';
    if (pair) {
      const end = closeMark(raw, i + 2, pair);
      if (end > i + 1) {
        marked(MARK_KINDS[pair], raw.slice(i + 2, end));
        i = end + 2;
        continue;
      }
    }
    const ch = rest[0];
    if ((ch === '*' || ch === '_') && (i === 0 || !/[\w*_]/.test(raw[i - 1]))) {
      const end = closeMark(raw, i + 1, ch);
      if (end > i + 1) {
        marked('italic', raw.slice(i + 1, end));
        i = end + 1;
        continue;
      }
    }
    text += raw[i];
    i += 1;
  }
  flush();
  return out;
}

export function inlineParts(value) {
  return parseMarks(String(value == null ? '' : value));
}

// A title shows the words, not the marks around them.
export function plainMarks(value) {
  return plainOf(parseMarks(String(value || '')));
}

export function truncateTitle(value) {
  const text = plainMarks(String(value || '')).replace(/\s+/g, ' ').trim();
  if (text.length <= TITLE_MAX) return text;
  return [...text].slice(0, TITLE_MAX - 1).join('').trimEnd() + '…';
}

function cleanShelf(raw, now) {
  return {
    id: String(raw.id),
    name: truncateTitle(raw.name),
    color: /^#[0-9a-f]{6}$/i.test(String(raw.color)) ? raw.color : '#ffd166',
    note: truncateTitle(raw.note),
    ...stampFields(raw, now),
  };
}

function cleanPage(raw, now, cleanLinks) {
  const notes = cleanNotes(raw.notes);
  return {
    id: String(raw.id),
    name: truncateTitle(raw.name),
    ...stampFields(raw, now),
    parentId: raw.parentId ? String(raw.parentId) : null,
    notes,
    ink: cleanInk(raw.ink),
    links: cleanLinks ? cleanLinks(raw.links, notes) : [],
    tree: cleanTree(raw.tree),
    frames: cleanFrames(raw.frames, notes),
    deleted: cleanDeleted(raw.deleted),
    // The book a page came from, so a newer export finds it again.
    trillium: raw.trillium && raw.trillium.noteId
      ? {
        noteId: String(raw.trillium.noteId).slice(0, 32),
        app: 'trillium',
        version: String(raw.trillium.version || '').slice(0, 16),
        title: String(raw.trillium.title || '').slice(0, 200),
      }
      : undefined,
  };
}

function cleanSection(raw, now, cleanLinks) {
  return {
    id: String(raw.id),
    name: truncateTitle(raw.name),
    ...stampFields(raw, now),
    pages: (Array.isArray(raw.pages) ? raw.pages : [])
      .filter((p) => p && p.id && p.name)
      .map((p) => cleanPage(p, now, cleanLinks)),
  };
}

function cleanNotebook(raw, now, cleanLinks) {
  return {
    id: String(raw.id),
    name: truncateTitle(raw.name),
    color: /^#[0-9a-f]{6}$/i.test(String(raw.color)) ? raw.color : '#6fb3ff',
    binderId: raw.binderId ? String(raw.binderId) : null,
    ...stampFields(raw, now),
    sections: (Array.isArray(raw.sections) ? raw.sections : [])
      .filter((s) => s && s.id && s.name)
      .map((s) => cleanSection(s, now, cleanLinks)),
  };
}

// A deleted shelf, binder, folder or board waits in the library's deleted list
// with everything inside it, so Put back restores the whole branch.
export function cleanOrgDeleted(raw, now = new Date().toISOString(), cleanLinks = null) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const entry of raw.slice(-DELETED_MAX)) {
    if (!entry || typeof entry !== 'object' || !entry.id) continue;
    const at = isoTime(entry.at, '');
    if (!at) continue;
    const kind = String(entry.kind || '');
    if (!['shelf', 'binder', 'folder', 'board'].includes(kind)) continue;
    const source = entry.item;
    if (!source || typeof source !== 'object' || !source.id) continue;
    const item = kind === 'shelf' ? cleanShelf(source, now)
      : kind === 'binder' ? cleanNotebook(source, now, cleanLinks)
        : kind === 'folder' ? cleanSection(source, now, cleanLinks)
          : cleanPage(source, now, cleanLinks);
    const row = {
      id: String(entry.id).slice(0, 64),
      at,
      kind,
      label: String(entry.label || 'Deleted item').slice(0, 160),
      item,
      index: Number.isFinite(Number(entry.index)) ? Math.max(0, Math.floor(Number(entry.index))) : 0,
    };
    if (kind === 'shelf') row.binderIds = Array.isArray(entry.binderIds) ? entry.binderIds.map(String).slice(0, 200) : [];
    if (kind === 'binder') row.binderId = entry.binderId ? String(entry.binderId) : null;
    if (kind === 'folder') row.notebookId = String(entry.notebookId || '');
    if (kind === 'board') {
      row.notebookId = String(entry.notebookId || '');
      row.sectionId = String(entry.sectionId || '');
    }
    out.push(row);
  }
  return out;
}

// The library's recent deletes and restores. The Calendar reads this log, so a
// delete stays on the calendar after the item leaves the Deleted list.
export function cleanOrgActivity(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(-ACTIVITY_MAX)) {
    if (!item || typeof item !== 'object') continue;
    const at = isoTime(item.at, '');
    if (!at) continue;
    const kind = String(item.kind || '');
    if (!['shelf', 'binder', 'folder', 'board'].includes(kind)) continue;
    const action = item.action === 'deleted' || item.action === 'restored' ? item.action : '';
    if (!action) continue;
    out.push({
      id: item.id ? String(item.id).slice(0, 64) : uid(),
      at,
      action,
      kind,
      name: truncateTitle(item.name) || 'Untitled',
      itemId: String(item.itemId || '').slice(0, 64),
      entryId: String(item.entryId || '').slice(0, 64),
    });
  }
  return out;
}

export function normalize(raw, deps) {
  const makeSample = (deps && deps.sample) || null;
  const cleanLinks = (deps && deps.cleanLinks) || null;
  const out = { binders: [], notebooks: [], inbox: { notes: [] }, deleted: [], activity: [] };
  if (!raw || typeof raw !== 'object') return makeSample ? makeSample() : { binders: [], notebooks: [], inbox: { notes: [] }, deleted: [], activity: [] };
  const now = new Date().toISOString();
  out.binders = (Array.isArray(raw.binders) ? raw.binders : [])
    .filter((b) => b && b.id && b.name)
    .map((b) => cleanShelf(b, now));
  const binderIds = new Set(out.binders.map((b) => b.id));
  out.notebooks = (Array.isArray(raw.notebooks) ? raw.notebooks : [])
    .filter((n) => n && n.id && n.name)
    .map((n) => {
      const book = cleanNotebook(n, now, cleanLinks);
      if (book.binderId && !binderIds.has(book.binderId)) book.binderId = null;
      return book;
    });
  out.inbox.notes = cleanNotes(raw.inbox && raw.inbox.notes);
  out.inbox.ink = cleanInk(raw.inbox && raw.inbox.ink);
  out.inbox.frames = cleanFrames(raw.inbox && raw.inbox.frames, out.inbox.notes);
  out.inbox.links = cleanLinks ? cleanLinks(raw.inbox && raw.inbox.links, out.inbox.notes) : [];
  Object.assign(out.inbox, stampFields(raw.inbox || {}, now), {
    deleted: cleanDeleted(raw.inbox && raw.inbox.deleted),
  });
  out.deleted = cleanOrgDeleted(raw.deleted, now, cleanLinks);
  out.activity = cleanOrgActivity(raw.activity);
      if (!out.notebooks.length) {
    out.binders = [];
  }
  fixBoardParents(out);
  return out;
}

export function cleanInk(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let left = 60000;
  for (const stroke of raw.slice(0, 300)) {
    if (left <= 0) break;
    if (!stroke || !Array.isArray(stroke.points)) continue;
    const points = stroke.points
      .filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
      .slice(0, 1200)
      .map((p) => [Math.round(Number(p[0]) * 10) / 10, Math.round(Number(p[1]) * 10) / 10]);
    if (points.length < 2) continue;
    left -= points.length;
    const color = COLOR_HEX_RE.test(String(stroke.color)) ? String(stroke.color) : '#1f2228';
    const width = Math.min(12, Math.max(1, Number(stroke.width) || 3));
    out.push({ color, width, points });
  }
  return out;
}


export function cleanList(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter((item) => item && typeof item === 'object')
    .slice(0, LIST_ITEMS_MAX)
    .map((item) => {
      const row = {
        id: item.id ? String(item.id) : uid(),
        text: String(item.text == null ? '' : item.text).slice(0, 300),
      };
      // A heading row holds the title of a list that was combined into this one.
      if (item.heading) row.heading = true;
      return row;
    });
  return {
    title: truncateTitle(raw.title) || '',
    ...(raw.folded ? { folded: true } : {}),
    items,
  };
}

export function cleanChart(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = CHART_TYPES.some((item) => item.v === raw.type) ? raw.type : 'bar';
  const data = (Array.isArray(raw.data) ? raw.data : [])
    .filter((item) => item && typeof item === 'object')
    .slice(0, 12)
    .map((item) => ({ label: String(item.label == null ? '' : item.label).slice(0, 24), value: Number(item.value) || 0 }));
  const opts = raw.opts && typeof raw.opts === 'object' ? raw.opts : {};
  // Four choices for how the drawing looks. All off is the plain chart.
  const clean = { values: Boolean(opts.values), grid: Boolean(opts.grid), legend: Boolean(opts.legend), sort: Boolean(opts.sort) };
  return { type, data, opts: clean };
}

export function cleanDoc(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kinds = DOC_KINDS.map((kind) => kind.v);
  const sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .filter((sec) => sec && typeof sec === 'object')
    .slice(0, DOC_SECTIONS_MAX)
    .map((sec) => ({
      id: sec.id ? String(sec.id) : uid(),
      kind: kinds.includes(sec.kind) ? sec.kind : 'p',
      text: String(sec.text == null ? '' : sec.text).slice(0, 400),
      checked: !!sec.checked,
      ...(Number.isInteger(sec.depth) && sec.depth > 0 ? { depth: Math.min(5, sec.depth) } : {}),
      collapsed: sec.collapsed ? true : undefined,
      hl: sec.hl ? true : undefined,
      file: sec.file && sec.file.data
        ? {
          name: String(sec.file.name || 'file').slice(0, 120),
          type: String(sec.file.type || '').slice(0, 80),
          data: String(sec.file.data).slice(0, 700000),
        }
        : null,
    }));
  return { sections };
}

export function cleanAnchor(value, note) {
  const raw = String(value || '');
  if (raw === 'group' && note && note.list) return 'group';
  if (!note || !raw.includes(':')) return '';
  const [kind, id, side] = raw.split(':');
  if (!id || (side !== 'left' && side !== 'right')) return '';
  if (kind === 'item' && note.list) {
    return note.list.items.some((item) => item.id === id) ? raw : '';
  }
  if (kind === 'sec' && note.doc) {
    return note.doc.sections.some((sec) => sec.id === id) ? raw : '';
  }
  if (kind === 'hl' && Array.isArray(note.marks)) {
    return note.marks.some((mark) => mark.id === id) ? raw : '';
  }
  return '';
}

// Text that the user highlighted on a card. The card keeps the words, so the
// highlight shows again after a render and a string can start at it.
export function cleanMarks(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((mark) => mark && mark.id && String(mark.quote || '').trim())
    .filter((mark) => !seen.has(String(mark.id)) && seen.add(String(mark.id)))
    .slice(0, 40)
    .map((mark) => ({
      id: String(mark.id),
      quote: String(mark.quote).slice(0, 400),
      prefix: String(mark.prefix == null ? '' : mark.prefix).slice(0, 40),
      suffix: String(mark.suffix == null ? '' : mark.suffix).slice(0, 40),
    }));
}

// A string and its reverse are one two-way string. It is drawn thicker.
function mergeReverseLinks(links) {
  const out = [];
  for (const link of links) {
    const twin = out.find((item) => item.from === link.to && item.to === link.from);
    if (twin) {
      twin.two = true;
      continue;
    }
    out.push(link);
  }
  return out;
}

// A string that closes a loop of one-way strings is kept, and marked with
// `loop`. The flow numbers leave it out, so the chain still reads down from the
// first card. The mark shows as a small ↺ beside the string.
function markLinkLoops(links, notes) {
  const byFrom = new Map();
  for (const link of links) {
    if (!byFrom.has(link.from)) byFrom.set(link.from, []);
    byFrom.get(link.from).push(link);
  }
  const state = new Map();
  const visit = (id) => {
    state.set(id, 1);
    for (const link of byFrom.get(id) || []) {
      if (link.loop) continue;
      const seen = state.get(link.to) || 0;
      if (seen === 1) link.loop = true;
      else if (seen === 0) visit(link.to);
    }
    state.set(id, 2);
  };
  for (const note of notes) if (!state.get(note.id)) visit(note.id);
  return links;
}

// Read the strings of one board. A string stays when both ends are on the
// board, a loop is dropped, and every string gets its own number.
// The rectangle of a card comes from the caller, so this module stays pure.
export function cleanLinks(rawLinks, notes, deps) {
  const rect = (deps && deps.rect) || ((note) => ({ x: note.x, y: note.y, w: note.w, h: note.h }));
  const ids = new Set(notes.map((note) => note.id));
  const noteById = new Map(notes.map((note) => [note.id, note]));
  const seen = new Set();
  const out = [];
  const add = (from, to, style) => {
    if (!from || !to || from === to || !ids.has(from) || !ids.has(to)) return;
    const key = from + '>' + to;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: style && style.id ? String(style.id) : key,
      from,
      to,
      color: LINK_COLORS.includes(style && style.color) ? style.color : LINK_COLORS[0],
      weight: LINK_WEIGHTS.some((w) => w.key === (style && style.weight)) ? style.weight : 'string',
      pin: normalizePin(style && style.pin),
      pinColor: COLOR_HEX_RE.test(String((style && style.pinColor) || '')) ? style.pinColor : '',
      two: !!(style && style.two),
      loop: !!(style && style.loop),
      no: Number(style && style.no) || 0,
      fromSpot: style && style.fromSpot,
      toSpot: style && style.toSpot,
      // Drop an end that points at a list item or a line that is gone.
      fromAnchor: cleanAnchor(style && style.fromAnchor, noteById.get(from)),
      toAnchor: cleanAnchor(style && style.toAnchor, noteById.get(to)),
      ...stampFields(style, new Date().toISOString()),
    });
  };
  for (const link of Array.isArray(rawLinks) ? rawLinks : []) {
    if (!link || !link.from || !link.to) continue;
    add(String(link.from), String(link.to), link);
  }
  // An older copy kept one parent on the card. Turn it into a string.
  for (const note of notes) {
    if (!note.flowParentId) continue;
    add(note.id, note.flowParentId, {});
    note.flowParentId = null;
  }
  const mergedOut = mergeReverseLinks(out);
  // Keep a number on every string, so a badge at each end shows which string
  // it is. The number only goes up. A copy can hold one link twice, so keep
  // one copy and one number for each link.
  const pruned = markLinkLoops(mergedOut, notes);
  const seenIds = new Set();
  const kept = [];
  for (const link of pruned) {
    if (seenIds.has(link.id)) continue;
    seenIds.add(link.id);
    kept.push(link);
  }
  const byId = new Map(notes.map((note) => [note.id, note]));
  const taken = new Set();
  for (const link of kept) {
    const no = Number(link.no);
    link.no = Number.isInteger(no) && no > 0 && no < 1000000 && !taken.has(no) ? no : 0;
    if (link.no) taken.add(link.no);
  }
  let next = 1;
  for (const link of kept) {
    if (!link.no) {
      while (taken.has(next)) next += 1;
      link.no = next;
      taken.add(next);
    }
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    link.fromSpot = cleanSpot(link.fromSpot, nearestSpot(rect(from), rect(to)));
    link.toSpot = cleanSpot(link.toSpot, nearestSpot(rect(to), rect(from)));
    link.fromAnchor = cleanAnchor(link.fromAnchor, from);
    link.toAnchor = cleanAnchor(link.toAnchor, to);
  }
  return kept;
}

// Read an attached document as lines. A markdown heading is a heading, a
// bullet is a bullet, and every other line is text. A heading, a nested bullet
// and a code line keep their depth, so the card can show the branches.
export function sectionsFromText(text) {
  const out = [];
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  let inCode = false;
  let tableRows = null;
  // The level of the last heading. The lines under it sit one step deeper, so
  // a heading can close its branch.
  let headingDepth = -1;
  const childDepth = (extra) => Math.min(3, Math.max(0, headingDepth + 1) + (extra || 0));
  const push = (sec) => {
    if (out.length >= DOC_SECTIONS_MAX) return false;
    out.push(sec);
    return true;
  };
  const flushTable = () => {
    if (tableRows && tableRows.length) {
      push({ id: uid(), kind: 'table', text: tableRows.join(';').slice(0, 400), checked: false, ...(headingDepth >= 0 ? { depth: childDepth(0) } : {}) });
    }
    tableRows = null;
  };
  for (const raw of lines) {
    const line = raw.replace(/\t/g, '  ').trimEnd();
    if (!line.trim() && !inCode) {
      flushTable();
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushTable();
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      // Code keeps its indentation.
      if (!push({ id: uid(), kind: 'code', text: line.slice(0, 400), checked: false, ...(headingDepth >= 0 ? { depth: childDepth(0) } : {}) })) break;
      continue;
    }
    const indent = Math.min(6, (line.match(/^\s*/) || [''])[0].length);
    const body0 = line.trim();
    if (/^\|/.test(body0)) {
      // A row of a table. The line of dashes is the rule under the head row.
      if (/^\|?[\s:|-]+\|?$/.test(body0)) continue;
      if (!tableRows) tableRows = [];
      tableRows.push(body0.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()).join('|'));
      continue;
    }
    flushTable();
    let kind = 'p';
    let body = body0;
    let depth = 0;
    let checked = false;
    const head = /^(#{1,6})\s+(.*)$/.exec(body0);
    if (head) {
      depth = Math.min(5, head[1].length - 1);
      kind = head[1].length === 1 ? 'h1' : 'h2';
      body = head[2].replace(/\s+#+\s*$/, '');
    } else if (/^[-*+]\s+\[[ xX]\]\s+/.test(body0)) {
      kind = 'check';
      checked = /\[[xX]\]/.test(body0.slice(0, 6));
      body = body0.replace(/^[-*+]\s+\[[ xX]\]\s+/, '');
      depth = Math.min(3, Math.floor(indent / 2));
    } else if (/^[-*+\u2022]\s+/.test(body0)) {
      kind = 'bullet';
      body = body0.replace(/^[-*+\u2022]\s+/, '');
      depth = Math.min(3, Math.floor(indent / 2));
    } else if (/^\d+[.)]\s+/.test(body0)) {
      kind = 'num';
      body = body0.replace(/^\d+[.)]\s+/, '');
      depth = Math.min(3, Math.floor(indent / 2));
    } else if (/^>\s?/.test(body0)) {
      kind = 'quote';
      body = body0.replace(/^(>\s?)+/, '');
    } else if (/^==(.+)==$/.test(body0)) {
      kind = 'mark';
      body = body0.replace(/^==|==$/g, '');
    } else {
      // A plain line keeps the indent it came with, as a branch level.
      depth = Math.min(3, Math.floor(indent / 2));
    }
    if (head) headingDepth = depth;
    else depth = childDepth(Math.floor(indent / 2));
    const sec = { id: uid(), kind, text: body.slice(0, 400), checked };
    if (depth) sec.depth = depth;
    if (!push(sec)) break;
  }
  flushTable();
  return out;
}

// Read a Word document.xml as markdown lines. A heading, a list and an indented
// paragraph keep their depth. Bold, italic and a table come through too.
export function wordText(xml) {
  const decode = (value) => String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
  const rawOf = (chunk) => decode(String(chunk)
    .replace(/<w:tab\b[^>]*\/>/g, ' ')
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/\s*\n\s*/g, ' ');
  const textOf = (chunk) => rawOf(chunk).trim();
  const runsOf = (para) => {
    let out = '';
    const re = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
    let hit = re.exec(para);
    while (hit) {
      const text = rawOf(hit[1]);
      if (text) {
        const props = (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(hit[1]) || ['', ''])[1];
        const off = (tag) => new RegExp(`<w:${tag}\\b[^>]*w:val="(?:0|false|off)"`).test(props);
        const bold = /<w:b\b/.test(props) && !off('b');
        const italic = /<w:i\b/.test(props) && !off('i');
        let piece = text;
        if (italic && /\S/.test(piece)) piece = '*' + piece + '*';
        if (bold && /\S/.test(piece)) piece = '**' + piece + '**';
        out += piece;
      }
      hit = re.exec(para);
    }
    return out.trim() || textOf(para);
  };
  const lines = [];
  const source = String(xml == null ? '' : xml);
  const block = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let hit = block.exec(source);
  while (hit) {
    if (hit[1] != null) {
      // A Word table becomes table rows, the same shape an md table gives.
      const rows = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let tr = rows.exec(hit[1]);
      while (tr) {
        const cells = [];
        const cell = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        let tc = cell.exec(tr[1]);
        while (tc) {
          cells.push(runsOf(tc[1]));
          tc = cell.exec(tr[1]);
        }
        if (cells.some(Boolean)) lines.push('| ' + cells.join(' | ') + ' |');
        tr = rows.exec(hit[1]);
      }
      hit = block.exec(source);
      continue;
    }
    const para = hit[2];
    const body = runsOf(para);
    if (body) {
      const style = (/<w:pStyle\b[^>]*w:val="([^"]+)"/i.exec(para) || ['', ''])[1];
      const head = /^Heading([1-6])$/i.exec(style);
      const lvl = /<w:ilvl\b[^>]*w:val="(\d+)"/.exec(para);
      const ind = /<w:ind\b[^>]*w:left="(\d+)"/.exec(para);
      let depth = lvl ? Number(lvl[1]) : ind ? Math.floor(Number(ind[1]) / 720) : 0;
      depth = Math.max(0, Math.min(3, Number.isFinite(depth) ? depth : 0));
      const pad = '  '.repeat(depth);
      if (head) lines.push('#'.repeat(Number(head[1])) + ' ' + body);
      else if (/^Title$/i.test(style)) lines.push('# ' + body);
      else if (/<w:numPr\b/.test(para)) lines.push(pad + '- ' + body);
      else if (/^(Intense ?)?Quote$/i.test(style)) lines.push('> ' + body);
      else lines.push(pad + body);
    }
    hit = block.exec(source);
  }
  return lines.join('\n');
}

// A number for a picture's place and size, kept inside its limits.
function clampPlace(value, fallback, low, high) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(low, Math.min(high, Math.round(number * 10) / 10));
}

export function cleanCapture(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = CAPTURE_TYPES.includes(raw.type) ? raw.type : 'Note';
  const rawImage = typeof raw.image === 'string' ? raw.image : '';
  const webImage = /^https?:\/\/[^\s"'<>]{1,2000}$/i.test(rawImage) ? rawImage : '';
  const image = rawImage.startsWith('data:image/') && rawImage.length <= 1800000
    ? rawImage
    : /^img\/[a-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(rawImage) ? rawImage : webImage;
  return {
    type,
    form: FORM_NAMES.includes(raw.form) ? raw.form : CAPTURE_FORM[type],
    linkId: raw.linkId ? String(raw.linkId).slice(0, 80) : null,
    linkLabel: raw.linkLabel ? truncateTitle(raw.linkLabel) : '',
    linkKind: raw.linkKind ? String(raw.linkKind).slice(0, 20) : '',
    fileName: raw.fileName ? truncateTitle(raw.fileName) : '',
    mime: raw.mime ? String(raw.mime).slice(0, 80) : '',
    image,
    picX: clampPlace(raw.picX, 50, 0, 100),
    picY: clampPlace(raw.picY, 50, 0, 100),
    picZoom: clampPlace(raw.picZoom, 1, 1, 4),
    picGrow: Boolean(raw.picGrow),
    picOnly: Boolean(raw.picOnly),
    picFit: Boolean(raw.picFit),
    alt: raw.alt ? String(raw.alt).replace(/\s+/g, ' ').trim().slice(0, 200) : '',
  };
}

export function cleanRichHtml(value) {
  const html = String(value == null ? '' : value);
  return html.length <= 700000 ? html : '';
}

export function cleanTodos(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const item of list) {
    const text = String(item && item.text != null ? item.text : item == null ? '' : item)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, TODO_TEXT_MAX);
    if (!text) continue;
    out.push({ text, done: !!(item && item.done) });
    if (out.length >= TODOS_MAX) break;
  }
  return out;
}

export function cleanTags(raw) {
  const list = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(',');
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const tag = String(item == null ? '' : item).trim().replace(/\s+/g, ' ').slice(0, TAG_MAX);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= TAGS_MAX) break;
  }
  return out;
}

export function cleanStage(value, noteClass) {
  const raw = String(value || '').toLowerCase();
  if (STAGES.includes(raw)) return raw;
  return noteClass === 'index' ? 'group' : 'idea';
}

export function cleanTree(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ignored = (Array.isArray(raw.ignored) ? raw.ignored : [])
    .filter((key) => typeof key === 'string' && key.includes('>'))
    .slice(0, 200);
  const order = {};
  if (raw.order && typeof raw.order === 'object') {
    for (const [parent, list] of Object.entries(raw.order)) {
      if (!Array.isArray(list)) continue;
      const ids = list.filter((id) => typeof id === 'string').slice(0, 200);
      if (ids.length) order[parent] = ids;
    }
  }
  return { ignored, order };
}

export function cleanExcerpt(raw) {
  if (!raw) return undefined;
  const docId = raw.docId || raw.cardId;
  const sectionId = raw.sectionId;
  if (!docId || !sectionId) return undefined;
  const text = (value, max) => String(value == null ? '' : value).slice(0, max);
  return {
    pinId: text(raw.pinId, 24) || 'p-' + String(sectionId).slice(0, 6),
    docId: String(docId),
    sectionId: String(sectionId),
    quoteText: text(raw.quoteText, 600),
    index: Number.isFinite(Number(raw.index)) ? Number(raw.index) : -1,
    headingPath: Array.isArray(raw.headingPath) ? raw.headingPath.slice(0, 6).map((h) => text(h, 120)) : [],
    charStart: Number(raw.charStart) >= 0 ? Number(raw.charStart) : 0,
    charEnd: Number(raw.charEnd) >= 0 ? Number(raw.charEnd) : 0,
    prefix: text(raw.prefix, 80),
    suffix: text(raw.suffix, 80),
  };
}

// Where a card came from in a Trillium export. The note id goes back out in a
// Trillium zip, so a round trip keeps the same note. The path shows the place
// of the note in the Trillium tree.
export function cleanTrillium(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const noteId = String(raw.noteId == null ? '' : raw.noteId).slice(0, 32);
  if (!noteId) return undefined;
  return {
    noteId,
    app: String(raw.app || 'trillium').slice(0, 16),
    version: String(raw.version || '').slice(0, 16),
    title: String(raw.title || '').slice(0, 200),
    path: Array.isArray(raw.path) ? raw.path.slice(0, 8).map((part) => String(part).slice(0, 200)) : [],
    position: Number.isFinite(Number(raw.position)) ? Number(raw.position) : 0,
    type: String(raw.type || '').slice(0, 12),
    mime: String(raw.mime || '').slice(0, 60),
    // The name of the file line that holds the whole note, when the note was
    // too long or was code.
    whole: String(raw.whole || '').slice(0, 120),
    // A note too long for one card is a group (split) of parts (part 1, 2…).
    ...(raw.split ? { split: true } : {}),
    ...(Number.isInteger(raw.part) && raw.part > 0 ? { part: raw.part } : {}),
    // The words at the last import, and at the last load. An update reads both
    // to tell a change in the export from a change on the board.
    ...(raw.stamp ? { stamp: String(raw.stamp).slice(0, 24) } : {}),
    ...(raw.saved ? { saved: String(raw.saved).slice(0, 24) } : {}),
  };
}

// Files that sit with a note: a document, an image, a PDF. They are stored
// with the note, so the browser keeps them without a server.
export function cleanAttachments(list) {
  return (Array.isArray(list) ? list : [])
    .filter((item) => item && typeof item.name === 'string' && typeof item.data === 'string' && item.data.startsWith('data:'))
    .slice(0, 6)
    .map((item, i) => ({
      id: item.id ? String(item.id).slice(0, 64) : 'att-' + i,
      name: String(item.name).slice(0, 120),
      type: String(item.type || '').slice(0, 80),
      size: Number(item.size) > 0 ? Number(item.size) : 0,
      data: item.data.slice(0, 600 * 1024),
    }));
}

// A frame round a set of cards: a box on the board that holds the cards inside it. A
// frame with no card inside is dropped, so a card that goes away leaves no band behind.
export function cleanFrames(list, notes = []) {
  const held = (Array.isArray(notes) ? notes : []).map((n) => ({
    x: number(n.x, 0) + number(n.w, 0) / 2,
    y: number(n.y, 0) + number(n.h, 0) / 2,
  }));
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((f) => f && f.id && !seen.has(String(f.id)) && seen.add(String(f.id)))
    .slice(0, 40)
    .map((f) => ({ id: String(f.id), x: number(f.x, 0), y: number(f.y, 0), w: number(f.w, 0), h: number(f.h, 0) }))
    .filter((f) => f.w > 20 && f.h > 20
      && held.some((p) => p.x > f.x && p.x < f.x + f.w && p.y > f.y && p.y < f.y + f.h));
}

// A saved copy of a string inside the deleted list of a board.
function cleanArchivedLink(raw) {
  if (!raw || typeof raw !== 'object' || !raw.from || !raw.to) return null;
  return {
    id: raw.id ? String(raw.id) : uid(),
    no: Number(raw.no) || 0,
    from: String(raw.from),
    to: String(raw.to),
    color: LINK_COLORS.includes(raw.color) ? raw.color : LINK_COLORS[0],
    weight: LINK_WEIGHTS.some((w) => w.key === raw.weight) ? raw.weight : 'string',
    pin: normalizePin(raw.pin),
    pinColor: COLOR_HEX_RE.test(String(raw.pinColor || '')) ? raw.pinColor : '',
    two: !!raw.two,
    loop: !!raw.loop,
    fromSpot: raw.fromSpot,
    toSpot: raw.toSpot,
    fromAnchor: raw.fromAnchor ? String(raw.fromAnchor).slice(0, 80) : '',
    toAnchor: raw.toAnchor ? String(raw.toAnchor).slice(0, 80) : '',
    ...stampFields(raw, new Date().toISOString()),
  };
}

// Cards and strings that left a board stay here, newest last, so a person can
// read what was deleted and put it back.
export function cleanDeleted(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const entry of raw.slice(-DELETED_MAX)) {
    if (!entry || typeof entry !== 'object' || !entry.id) continue;
    const at = isoTime(entry.at, '');
    if (!at) continue;
    const label = String(entry.label || 'Deleted item').slice(0, 160);
    if (entry.kind === 'card') {
      const item = cleanNotes([entry.item])[0];
      if (!item) continue;
      const links = (Array.isArray(entry.links) ? entry.links : [])
        .map(cleanArchivedLink).filter(Boolean).slice(0, 20);
      out.push({ id: String(entry.id).slice(0, 64), at, kind: 'card', label, item, links });
    } else if (entry.kind === 'string' && entry.item) {
      const item = cleanArchivedLink(entry.item);
      if (!item) continue;
      out.push({
        id: String(entry.id).slice(0, 64), at, kind: 'string', label, item,
        fromLabel: String(entry.fromLabel || '').slice(0, 160),
        toLabel: String(entry.toLabel || '').slice(0, 160),
      });
    }
  }
  return out;
}

export function cleanNotes(list) {
  const notes = (Array.isArray(list) ? list : []).filter((n) => n && n.id)
    .map((n) => ({
      id: String(n.id),
      ...stampFields(n, new Date().toISOString()),
      class: n.class === 'index' ? 'index' : 'note',
      text: String(n.text == null ? '' : n.text).slice(0, NOTE_TEXT_MAX),
      title: truncateTitle(n.title),
      subcategory: truncateTitle(n.subcategory) || 'General',
      info: String(n.info == null ? '' : n.info).slice(0, 2000),
      noteKind: n.noteKind === 'fleeting' || n.noteKind === 'literature' || n.noteKind === 'permanent' ? n.noteKind : '',
      source: n.source && typeof n.source === 'object'
        ? {
          author: String(n.source.author == null ? '' : n.source.author).slice(0, 120),
          title: String(n.source.title == null ? '' : n.source.title).slice(0, 200),
          page: String(n.source.page == null ? '' : n.source.page).slice(0, 40),
        }
        : null,
      tags: cleanTags(n.tags),
      todos: cleanTodos(n.todos),
      stage: cleanStage(n.stage, n.class === 'index' ? 'index' : 'note'),
      num: Number.isInteger(Number(n.num)) && Number(n.num) > 0 ? Number(n.num) : 0,
      kind: n.kind === 'list' ? 'list' : n.kind === 'doc' ? 'doc' : 'note',
      loose: n.loose === 'text' || n.loose === 'box' || n.loose === 'circle' ? n.loose : undefined,
      excerpt: cleanExcerpt(n.excerpt),
      chart: cleanChart(n.chart),
      list: cleanList(n.list),
      doc: cleanDoc(n.doc),
      order: Array.isArray(n.order) ? n.order.filter((id) => typeof id === 'string').slice(0, 200) : undefined,
      trillium: cleanTrillium(n.trillium),
      restedAt: Number.isFinite(Number(n.restedAt)) && Number(n.restedAt) > 0 ? Number(n.restedAt) : null,
      flowParentId: n.flowParentId ? String(n.flowParentId) : null,
      html: cleanRichHtml(n.html),
      parentId: n.parentId ? String(n.parentId) : null,
      x: number(n.x, 100),
      y: number(n.y, 100),
      w: Math.min(900, Math.max(130, number(n.w, 230))),
      h: Math.min(1400, Math.max(70, number(n.h, 150))),
      // A box the person dragged or set by hand keeps its size, so its words
      // scroll inside it.
      sized: n.sized === true ? true : undefined,
      color: isColor(n.color) ? n.color : 'yellow',
      capture: cleanCapture(n.capture),
      ink: cleanInk(n.ink),
      marks: cleanMarks(n.marks),
      attachments: cleanAttachments(n.attachments),
      frame: n.frame === 'puzzle' || n.frame === 'border' ? n.frame : n.puzzle === true ? 'puzzle' : null,
      frameGroup: n.frameGroup ? String(n.frameGroup) : null,
    }));
  const ids = new Set(notes.map((n) => n.id));
  const byId = new Map(notes.map((n) => [n.id, n]));
  // A snapped piece belongs to a framed card that is still here.
  for (const n of notes) {
    const host = n.frameGroup ? byId.get(n.frameGroup) : null;
    n.frameGroup = n.frame && host && host.frame && host.id !== n.id ? host.id : null;
  }
  for (const n of notes) {
    // A flow link stays on one board, and it never makes a loop.
    if (n.flowParentId && (!ids.has(n.flowParentId) || n.flowParentId === n.id)) n.flowParentId = null;
    let flowCursor = n.flowParentId;
    const flowSeen = new Set([n.id]);
    while (flowCursor) {
      if (flowSeen.has(flowCursor)) {
        n.flowParentId = null;
        break;
      }
      flowSeen.add(flowCursor);
      const holder = byId.get(flowCursor);
      flowCursor = holder ? holder.flowParentId : null;
    }
  }
  for (const n of notes) {
    if (n.parentId && !ids.has(n.parentId)) n.parentId = null;
    if (n.parentId === n.id) n.parentId = null;
    let cursor = n.parentId;
    const seen = new Set([n.id]);
    while (cursor && byId.has(cursor)) {
      if (seen.has(cursor)) {
        n.parentId = null;
        break;
      }
      seen.add(cursor);
      cursor = byId.get(cursor).parentId;
    }
    // An order list holds the cards that sit in this group now, and nothing else.
    if (Array.isArray(n.order)) {
      const kept = [];
      for (const id of n.order) {
        const kid = byId.get(id);
        if (kid && kid.parentId === n.id && !kept.includes(id)) kept.push(id);
      }
      if (kept.length) n.order = kept;
      else delete n.order;
    }
    if (n.class === 'index' && !n.title.trim()) n.title = 'Untitled group';
    if (n.class === 'note' && !n.title.trim()) n.title = truncateTitle(contentTitle(n));
  }
  return notes;
}

export const COLORS = ['yellow', 'amber', 'orange', 'coral', 'red', 'rose', 'pink', 'magenta', 'purple', 'violet', 'blue', 'sky', 'teal', 'green', 'lime', 'slate'];

export const NOTE_HEX = {
  yellow: '#ffd166',
  amber: '#ffa94d',
  orange: '#ff922b',
  coral: '#ef6f6c',
  red: '#e03131',
  rose: '#e64980',
  pink: '#f4a7b9',
  magenta: '#d6336c',
  purple: '#9c6ade',
  violet: '#7048e8',
  blue: '#6fb3ff',
  sky: '#22b8cf',
  teal: '#20c997',
  green: '#8ad07a',
  lime: '#a9e34b',
  slate: '#868e96',
};

export const COLOR_HEX_RE = /^#[0-9a-f]{6}$/i;

export function isColor(value) {
  return COLORS.includes(value) || COLOR_HEX_RE.test(String(value || ''));
}

export function firstLine(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '';
}

export function htmlText(html) {
  const src = String(html || '');
  if (!src) return '';
  try {
    const spaced = src
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|td|th)>/gi, ' ');
    return new DOMParser().parseFromString(spaced, 'text/html').body.textContent || '';
  } catch {
    return '';
  }
}

export function contentTitle(note) {
  const line = firstLine(note.text);
  if (line) return line;
  const fromHtml = htmlText(note.html).replace(/\s+/g, ' ').trim();
  if (fromHtml) return fromHtml;
  if (note.capture && note.capture.fileName) return note.capture.fileName;
  if (note.capture) return `${note.capture.type} item`;
  return note.class === 'index' ? 'Untitled group' : 'Untitled idea';
}

export const CAPTURE_TYPES = ['Idea', 'Note', 'Reference', 'Sketch', 'Image', 'Document', 'Link'];

export const FORM_NAMES = ['Idea', 'Sketch', 'Outline', 'Group', 'Folder', 'Binder', 'Shelf', 'Library', 'Collection', 'Volume', 'Product'];

export const CAPTURE_FORM = { Idea: 'Idea', Note: 'Idea', Reference: 'Library', Sketch: 'Sketch', Image: 'Sketch', Document: 'Collection', Link: 'Library' };

export const CHART_TYPES = [
  { v: 'bar', label: 'Bar' },
  { v: 'bar3d', label: 'Bar 3D' },
  { v: 'hbar', label: 'Bar flat' },
  { v: 'pie', label: 'Pie' },
  { v: 'pie3d', label: 'Pie 3D' },
  { v: 'donut', label: 'Donut' },
  { v: 'line', label: 'Line' },
  { v: 'area', label: 'Area' },
  { v: 'step', label: 'Line steps' },
  { v: 'scatter', label: 'Scatter' },
  { v: 'bubble', label: 'Bubbles' },
  { v: 'lollipop', label: 'Stems' },
  { v: 'funnel', label: 'Funnel' },
  { v: 'pyramid', label: 'Pyramid' },
  { v: 'radar', label: 'Radar' },
];

export const DOC_KINDS = [
  { v: 'h1', label: 'Title' },
  { v: 'h2', label: 'Heading' },
  { v: 'p', label: 'Text' },
  { v: 'bullet', label: 'Bullet' },
  { v: 'num', label: 'Number' },
  { v: 'check', label: 'Check' },
  { v: 'mark', label: 'Highlight' },
  { v: 'quote', label: 'Quote' },
  { v: 'code', label: 'Code' },
  { v: 'table', label: 'Table' },
  { v: 'date', label: 'Date' },
  { v: 'file', label: 'File' },
];

export const TAG_MAX = 24;

export const TAGS_MAX = 8;

export const TODOS_MAX = 20;

export const TODO_TEXT_MAX = 200;

export const STAGES = ['idea', 'sketch', 'outline', 'group', 'folder', 'binder', 'shelf', 'library', 'collection', 'volume', 'product'];

export function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// A card moves up the ladder: idea, sketch, outline, group ... product.
export const STAGE_LABEL = {
  idea: 'Idea', sketch: 'Sketch', outline: 'Outline', group: 'Group', folder: 'Folder',
  binder: 'Binder', shelf: 'Shelf', library: 'Library', collection: 'Collection',
  volume: 'Volume', product: 'Product',
};

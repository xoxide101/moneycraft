// Syncraft library: the ladder from one idea up to the whole library.
// The bottom bar reads from small to big, so the size of the work is easy to
// see. The higher rungs carry the same organizing tools as a board.
//
// Each function takes the saved document, so this module keeps no app state.

export const RUNGS = 6;

// Workbench is everything. Resting is a filter, not a size, so it has no rung.
export const LADDER = [
  { key: 'workbench', label: 'Workbench', color: '#ffd166', rung: 0, size: 'the whole library' },
  { key: 'loose', label: 'Loose', color: '#ffd166', rung: 1, size: 'one idea on a board' },
  { key: 'groups', label: 'Groups', color: '#f4a7b9', rung: 2, size: 'ideas under one name' },
  { key: 'boards', label: 'Boards', color: '#8ad07a', rung: 3, size: 'one page and its cards' },
  { key: 'folders', label: 'Folders', color: '#6fb3ff', rung: 4, size: 'a group of boards' },
  { key: 'binders', label: 'Binders', color: '#ef6f6c', rung: 5, size: 'a group of folders' },
  { key: 'shelves', label: 'Shelves', color: '#ffd166', rung: 6, size: 'a row of binders' },
  { key: 'resting', label: 'Resting', color: '#9aa0aa', rung: 0, size: 'work set to rest' },
];

export function rungText(key) {
  const level = LADDER.find((item) => item.key === key);
  return level && level.rung ? 'Rung ' + level.rung + ' of ' + RUNGS : '';
}

export function levelSize(key) {
  const level = LADDER.find((item) => item.key === key);
  return level ? level.size : '';
}

function shiftById(list, id, dir) {
  const at = list.findIndex((item) => item.id === id);
  const to = at + Math.sign(dir);
  if (at < 0 || to < 0 || to >= list.length) return false;
  const [item] = list.splice(at, 1);
  list.splice(to, 0, item);
  return true;
}

// Move a folder to another binder. The folder keeps its boards.
export function moveFolder(doc, sectionId, notebookId) {
  const to = doc.notebooks.find((nb) => nb.id === notebookId);
  if (!to) return false;
  for (const nb of doc.notebooks) {
    const section = (nb.sections || []).find((s) => s.id === sectionId);
    if (!section) continue;
    if (nb === to) return false;
    nb.sections = nb.sections.filter((s) => s.id !== sectionId);
    if (!Array.isArray(to.sections)) to.sections = [];
    to.sections.push(section);
    return true;
  }
  return false;
}

// Move a binder to another shelf, or off every shelf.
export function moveBinder(doc, notebookId, shelfId) {
  const nb = doc.notebooks.find((n) => n.id === notebookId);
  if (!nb) return false;
  const next = shelfId || null;
  if ((nb.binderId || null) === next) return false;
  if (next && !doc.binders.some((b) => b.id === next)) return false;
  nb.binderId = next;
  return true;
}

// Move a shelf up or down in the list. A shelf keeps the order you set here.
export function shiftShelf(doc, shelfId, dir) {
  return shiftById(doc.binders, shelfId, dir);
}

// A shelf colour is a plain hex value. Any other value keeps the old colour.
export function setShelfColor(doc, shelfId, color) {
  const shelf = doc.binders.find((b) => b.id === shelfId);
  if (!shelf) return false;
  if (!/^#[0-9a-f]{6}$/i.test(String(color))) return false;
  if (shelf.color === color) return false;
  shelf.color = color;
  return true;
}

// A shelf note is one short line, so a shelf reads at a glance.
export function setShelfNote(doc, shelfId, note) {
  const shelf = doc.binders.find((b) => b.id === shelfId);
  if (!shelf) return false;
  const next = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 128);
  if ((shelf.note || '') === next) return false;
  shelf.note = next;
  return true;
}

// The wall of the library: one row for each shelf, and one row for the binders
// that sit on no shelf. Each row keeps the order of the shelf list.
export function shelfRows(doc) {
  const rows = doc.binders.map((shelf) => ({
    shelf,
    binders: doc.notebooks.filter((nb) => nb.binderId === shelf.id),
  }));
  rows.push({ shelf: null, binders: doc.notebooks.filter((nb) => !nb.binderId) });
  return rows;
}

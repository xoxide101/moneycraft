// Syncraft boards: one tree of boards, and the boards under each parent.
// Each function takes the board list, so this module keeps no app state.
// The List, Board and Sheet views read the same tree, so they always agree.

// One map of parent board to its sub-boards. A board with a missing parent, a
// link to itself, or no parent sits at the top under the empty key.
function childMap(pages) {
  const ids = new Set(pages.map((entry) => entry.page.id));
  const children = new Map();
  for (const entry of pages) {
    const page = entry.page;
    const parent = page.parentId && ids.has(page.parentId) && page.parentId !== page.id ? page.parentId : '';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(entry);
  }
  return children;
}

// Every board in tree order. A closed board hides its whole branch from rows,
// and each hidden board stays accounted for, so nothing jumps to the top.
export function boardTree(pages, closed) {
  const children = childMap(pages);
  const rows = [];
  const seen = new Set();
  const hidden = new Set();
  const hide = (id) => {
    for (const child of children.get(id) || []) {
      if (seen.has(child.page.id) || hidden.has(child.page.id)) continue;
      hidden.add(child.page.id);
      hide(child.page.id);
    }
  };
  const walk = (parentId, depth) => {
    for (const entry of children.get(parentId) || []) {
      if (seen.has(entry.page.id) || hidden.has(entry.page.id)) continue;
      seen.add(entry.page.id);
      rows.push({ entry, depth });
      if (closed.has(entry.page.id)) hide(entry.page.id);
      else walk(entry.page.id, depth + 1);
    }
  };
  walk('', 0);
  // A board in a loop keeps its place at the top.
  for (const entry of pages) {
    if (!seen.has(entry.page.id) && !hidden.has(entry.page.id)) rows.push({ entry, depth: 0 });
  }
  return { pages, rows, children };
}

// A board and every board under it. A move may not land in this set.
export function boardBranch(pages, id) {
  const children = childMap(pages);
  const out = new Set([id]);
  const walk = (parentId) => {
    for (const child of children.get(parentId) || []) {
      if (out.has(child.page.id)) continue;
      out.add(child.page.id);
      walk(child.page.id);
    }
  };
  walk(id);
  return out;
}

// The sub-boards of one board.
export function boardChildren(pages, id) {
  return childMap(pages).get(id) || [];
}

// One row for each board, with its place in the tree. The views add the text.
export function boardRows(pages, binders, closed) {
  const tree = boardTree(pages, closed);
  return tree.rows.map(({ entry, depth }) => {
    const binder = entry.notebook.binderId ? binders.find((b) => b.id === entry.notebook.binderId) : null;
    return {
      page: entry.page,
      notebook: entry.notebook,
      section: entry.section,
      binder: binder || null,
      depth,
      subs: (tree.children.get(entry.page.id) || []).length,
      closed: closed.has(entry.page.id),
    };
  });
}

// A board points to one parent board. A missing parent, a self link or a loop
// would hide it, so clear the link and let the board sit at the top.
export function fixBoardParents(doc) {
  const pages = [];
  for (const notebook of (doc && doc.notebooks) || []) {
    for (const section of notebook.sections || []) {
      for (const page of section.pages || []) pages.push(page);
    }
  }
  const ids = new Set(pages.map((page) => page.id));
  for (const page of pages) {
    if (!page.parentId || !ids.has(page.parentId) || page.parentId === page.id) page.parentId = null;
  }
  const byId = new Map(pages.map((page) => [page.id, page]));
  for (const page of pages) {
    const seen = new Set([page.id]);
    let cursor = page.parentId;
    while (cursor) {
      if (seen.has(cursor)) {
        page.parentId = null;
        break;
      }
      seen.add(cursor);
      const holder = byId.get(cursor);
      cursor = holder ? holder.parentId : null;
    }
  }
  return pages;
}

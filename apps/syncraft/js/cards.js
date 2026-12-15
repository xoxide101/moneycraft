// Syncraft cards: the text and the parts of every card on a board.
// The renderer takes the board context it reads, so this module keeps no app
// state and the board module can draw a card at any time.

import { esc, truncateTitle, cleanTags, cleanTodos, DOC_KINDS, CHART_COLORS, CHART_TYPES, STAGE_LABEL } from './model.js?v=32';
import { SVG_NS, strokeEl } from './ink.js?v=2';

const RESIZE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function resizeHandles() {
  return RESIZE_DIRS.map((dir) => {
    const handle = document.createElement('span');
    handle.className = 'note-resize';
    handle.dataset.resize = dir;
    handle.title = 'Drag to resize';
    handle.setAttribute('aria-hidden', 'true');
    return handle;
  });
}

export function noteSubLine(note) {
  const sub = document.createElement('div');
  sub.className = 'note-sub';
  sub.textContent = truncateTitle(note.subcategory) || 'General';
  sub.title = note.subcategory || 'General';
  return sub;
}

export function noteTags(note) {
  const list = cleanTags(note.tags);
  if (!list.length) return null;
  const row = document.createElement('div');
  row.className = 'note-tags';
  for (const tag of list.slice(0, 3)) {
    const chip = document.createElement('button');
    chip.type = 'button';
    const special = tag.startsWith('!');
    chip.className = special ? 'note-tag special' : 'note-tag';
    chip.dataset.tag = tag;
    chip.title = 'Show only cards with ' + (special ? '★ ' + tag.slice(1) : '#' + tag);
    chip.textContent = special ? '★ ' + tag.slice(1) : '#' + tag;
    row.append(chip);
  }
  if (list.length > 3) {
    const more = document.createElement('span');
    more.className = 'note-tag more';
    more.textContent = '+' + (list.length - 3);
    more.title = list.slice(3).map((tag) => '#' + tag).join(' ');
    row.append(more);
  }
  return row;
}

// The to-do list of a card. A click on a row marks the task done.
export function noteTodos(note) {
  const list = cleanTodos(note.todos);
  if (!list.length) return null;
  const wrap = document.createElement('div');
  wrap.className = 'note-todos';
  const open = list.filter((task) => !task.done).length;
  const head = document.createElement('span');
  head.className = 'note-todos-head';
  head.textContent = open ? open + (open === 1 ? ' task' : ' tasks') : 'All done';
  wrap.append(head);
  list.slice(0, 6).forEach((task, index) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'todo-row' + (task.done ? ' done' : '');
    row.dataset.todo = String(index);
    row.title = task.done ? 'Mark as not done' : 'Mark as done';
    const box = document.createElement('span');
    box.className = 'todo-box';
    box.textContent = task.done ? '✓' : '';
    const label = document.createElement('span');
    label.className = 'todo-text';
    label.textContent = task.text;
    row.append(box, label);
    wrap.append(row);
  });
  if (list.length > 6) {
    const more = document.createElement('span');
    more.className = 'todo-more';
    more.textContent = '+' + (list.length - 6) + ' more';
    wrap.append(more);
  }
  return wrap;
}

// The note type: fleeting, literature or permanent. The slip-box method keeps
// these three apart, so the card says which one it is.
const NOTE_KINDS = { fleeting: 'Fleeting', literature: 'Literature', permanent: 'Permanent' };

export function noteKindBadge(note) {
  const name = NOTE_KINDS[note.noteKind];
  if (!name) return null;
  const badge = document.createElement('span');
  badge.className = 'note-kind note-kind-' + note.noteKind;
  badge.textContent = name;
  badge.title = note.noteKind === 'fleeting'
    ? 'A quick reminder. Turn it into a permanent note within a day or two.'
    : note.noteKind === 'literature'
      ? 'A note about a source, in your words.'
      : 'A note that stays: one idea, in your own words.';
  return badge;
}

// The source of a literature note: who wrote it, what it is, and the page.
export function noteSource(note) {
  const src = note.source;
  if (!src) return null;
  const bits = [src.author, src.title, src.page ? 'p. ' + src.page : ''].filter(Boolean);
  if (!bits.length) return null;
  const line = document.createElement('div');
  line.className = 'note-source';
  line.textContent = 'Source: ' + bits.join(', ');
  line.title = 'Right-click the card to change the source';
  return line;
}

export function noteInfoLine(note) {
  if (!String(note.info || '').trim()) return null;
  const info = document.createElement('div');
  info.className = 'note-info';
  info.textContent = truncateTitle(note.info);
  info.title = note.info;
  return info;
}

export function listAnchorBtn(anchor) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'list-anchor' + (anchor === 'group' ? ' group' : '');
  btn.dataset.anchor = anchor;
  btn.setAttribute('aria-label', 'String anchor');
  btn.title = anchor === 'group' ? 'Drag a string from the list title' : 'Drag a string from this item';
  return btn;
}

// The rows of a list card. Each item has an anchor at its left and right end,
// and the title has one anchor for the whole list.
// A document card: headings, paragraphs, bullets, checks and highlights.
// Each section is a string end, just like a list item.
// The lines a long document draws on the board before its "Show more" button.
const DOC_DRAW_FIRST = 80;

export function docBody(note, ctx) {
  const body = document.createElement('div');
  body.className = 'doc-body';
  const pinned = new Set();
  for (const item of ctx.notes) {
    if (!item.excerpt || (item.excerpt.docId || item.excerpt.cardId) !== note.id) continue;
    const src = ctx.excerptSource(item);
    pinned.add(src ? src.sec.id : item.excerpt.sectionId);
  }
  // A closed heading shows how many lines it holds.
  const foldedCount = new Map();
  let foldAt = -1;
  let foldOwner = -1;
  note.doc.sections.forEach((sec, index) => {
    const d = Math.min(5, Math.max(0, Number(sec.depth) || 0));
    if (foldAt >= 0 && d > foldAt) {
      foldedCount.set(foldOwner, (foldedCount.get(foldOwner) || 0) + 1);
      return;
    }
    foldAt = -1;
    foldOwner = -1;
    if (sec.collapsed && (sec.kind === 'h1' || sec.kind === 'h2')) {
      foldAt = d;
      foldOwner = index;
      foldedCount.set(index, 0);
    }
  });
  let numRun = 0;
  // A collapsed heading hides the lines under it until the next line at its
  // own level or above.
  let hideBelow = -1;
  // A long document draws its first lines only, so a board with long cards
  // stays quick. A button under them draws the rest. No line is lost.
  const allShown = !ctx.docShown || ctx.docShown.has(note.id);
  let drawn = 0;
  let notDrawn = 0;
  note.doc.sections.forEach((sec, index) => {
    const depth = Math.min(5, Math.max(0, Number(sec.depth) || 0));
    if (hideBelow >= 0 && depth > hideBelow) return;
    hideBelow = -1;
    if (!allShown && drawn >= DOC_DRAW_FIRST) {
      notDrawn += 1;
      return;
    }
    drawn += 1;
    if (sec.kind !== 'num') numRun = 0;
    const row = document.createElement('div');
    row.className = 'doc-sec doc-' + sec.kind;
    row.dataset.sec = sec.id;
    row.dataset.depth = String(depth);
    if (depth) row.style.setProperty('--indent', depth * 11 + 'px');
    const text = document.createElement('div');
    text.className = 'doc-text';
    if (sec.kind === 'check') {
      const box = document.createElement('button');
      box.type = 'button';
      box.className = 'doc-box';
      box.dataset.docCheck = sec.id;
      box.setAttribute('role', 'checkbox');
      box.setAttribute('aria-checked', sec.checked ? 'true' : 'false');
      box.title = sec.checked ? 'Mark as not done' : 'Mark as done';
      box.textContent = sec.checked ? '☑' : '☐';
      text.append(box, ctx.inlineNode(sec.text));
    } else if (sec.kind === 'bullet') {
      const dot = document.createElement('span');
      dot.className = 'doc-bullet';
      dot.textContent = '•';
      text.append(dot, ctx.inlineNode(sec.text));
    } else if (sec.kind === 'num') {
      numRun += 1;
      const no = document.createElement('span');
      no.className = 'doc-count';
      no.textContent = numRun + '.';
      text.append(no, ctx.inlineNode(sec.text));
    } else if (sec.kind === 'mark') {
      const mark = document.createElement('mark');
      mark.textContent = sec.text;
      text.append(mark);
    } else if (sec.kind === 'quote') {
      text.classList.add('doc-quote-text');
      text.append(ctx.inlineNode(sec.text));
    } else if (sec.kind === 'code') {
      const code = document.createElement('code');
      code.className = 'doc-code';
      code.textContent = sec.text;
      text.append(code);
    } else if (sec.kind === 'table') {
      const table = document.createElement('table');
      table.className = 'doc-table';
      String(sec.text || '').split(';').map((lineRow) => lineRow.trim()).filter(Boolean).forEach((lineRow, index) => {
        const tr = document.createElement('tr');
        lineRow.split('|').map((cell) => cell.trim()).forEach((cell) => {
          const cellEl = document.createElement(index === 0 ? 'th' : 'td');
          cellEl.append(ctx.inlineNode(cell));
          tr.append(cellEl);
        });
        table.append(tr);
      });
      text.append(table);
    } else if (sec.kind === 'date') {
      const time = document.createElement('time');
      time.className = 'doc-date';
      time.dateTime = String(sec.text || '').slice(0, 10);
      time.textContent = ctx.formatDate(sec.text);
      text.append(time);
    } else if (sec.kind === 'file') {
      const file = document.createElement('button');
      file.type = 'button';
      file.className = 'doc-file';
      file.dataset.docFile = sec.id;
      file.textContent = (sec.file && sec.file.name ? '\ud83d\udcce ' + sec.file.name : '\ud83d\udcce Attach a file');
      file.title = sec.file ? 'Open or save ' + sec.file.name : 'Attach a file to this line';
      // A picture shows on its line. The name under it opens or saves it.
      if (sec.file && /^image\//.test(sec.file.type || '') && /^data:image\//.test(sec.file.data || '')) {
        const pic = document.createElement('img');
        pic.className = 'doc-pic';
        pic.src = sec.file.data;
        pic.alt = sec.file.name || 'Picture';
        pic.loading = 'lazy';
        pic.draggable = false;
        text.append(pic);
      }
      text.append(file);
    } else {
      text.append(ctx.inlineNode(sec.text));
    }
    row.classList.add('kind-' + sec.kind);
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'doc-pin' + (pinned.has(sec.id) ? ' on' : '');
    pin.dataset.docPin = sec.id;
    pin.textContent = pinned.has(sec.id) ? 'Unpin' : 'Pin';
    pin.title = pinned.has(sec.id) ? 'Take this line off the board' : 'Put this line on the board as its own card';
    if (sec.hl) row.classList.add('hl');
    const highlight = document.createElement('button');
    highlight.type = 'button';
    highlight.className = 'doc-hl' + (sec.hl ? ' on' : '');
    highlight.dataset.docHl = sec.id;
    highlight.textContent = '\u2605';
    highlight.title = sec.hl ? 'Remove the highlight' : 'Highlight this line for the wheel';
    highlight.setAttribute('aria-pressed', sec.hl ? 'true' : 'false');
    const kindPick = document.createElement('select');
    kindPick.className = 'doc-kind';
    kindPick.dataset.docKind = sec.id;
    kindPick.title = 'The kind of this line';
    DOC_KINDS.forEach((kind) => {
      const option = document.createElement('option');
      option.value = kind.v;
      option.textContent = kind.label;
      if (kind.v === sec.kind) option.selected = true;
      kindPick.append(option);
    });
    // A heading with lines under it folds. A heading or a bullet also moves
    // one branch left or right.
    const next = note.doc.sections[index + 1];
    const hasKids = Boolean(next) && Math.min(5, Math.max(0, Number(next.depth) || 0)) > depth;
    const bits = [listAnchorBtn('sec:' + sec.id + ':left'), kindPick];
    if (hasKids && (sec.kind === 'h1' || sec.kind === 'h2')) {
      const fold = document.createElement('button');
      fold.type = 'button';
      fold.className = 'doc-fold';
      fold.dataset.docFold = sec.id;
      fold.textContent = sec.collapsed ? '\u25b8' : '\u25be';
      fold.title = sec.collapsed ? 'Open this branch' : 'Collapse this branch';
      fold.setAttribute('aria-expanded', sec.collapsed ? 'false' : 'true');
      bits.push(fold);
    }
    bits.push(text);
    const closed = foldedCount.get(index) || 0;
    if (closed) {
      const count = document.createElement('span');
      count.className = 'doc-fold-count';
      count.textContent = closed + (closed === 1 ? ' line' : ' lines');
      count.title = closed + ' lines are closed in this branch';
      bits.push(count);
    }
    if (['h1', 'h2', 'bullet', 'num'].includes(sec.kind)) {
      const outdent = document.createElement('button');
      outdent.type = 'button';
      outdent.className = 'doc-depth';
      outdent.dataset.docOutdent = sec.id;
      outdent.textContent = '\u2039';
      outdent.title = 'Move this line one branch left';
      const indent = document.createElement('button');
      indent.type = 'button';
      indent.className = 'doc-depth';
      indent.dataset.docIndent = sec.id;
      indent.textContent = '\u203a';
      indent.title = 'Move this line one branch right';
      bits.push(outdent, indent);
    }
    bits.push(highlight, pin, listAnchorBtn('sec:' + sec.id + ':right'));
    row.append(...bits);
    body.append(row);
    if (sec.collapsed && (sec.kind === 'h1' || sec.kind === 'h2')) hideBelow = depth;
  });
  if (notDrawn) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'doc-more';
    more.dataset.docMore = '1';
    more.textContent = 'Show ' + notDrawn + ' more lines';
    more.title = 'Draw every line of this document';
    body.append(more);
  }
  if (!note.doc.sections.length) {
    const empty = document.createElement('p');
    empty.className = 'list-empty';
    empty.textContent = 'No section yet.';
    body.append(empty);
  }
  // The check lines are true or false values. This line counts them and shows
  // the AND of them all: every line must be true for AND to be true.
  const checks = note.doc.sections.filter((sec) => sec.kind === 'check');
  if (checks.length) {
    const on = checks.filter((sec) => sec.checked).length;
    const all = on === checks.length;
    const sum = document.createElement('div');
    sum.className = 'doc-sum' + (all ? ' all' : '');
    sum.textContent = 'Checks: ' + on + ' of ' + checks.length + ' true \u00b7 AND ' + (all ? 'true' : 'false');
    sum.title = 'A check line is true when it is ticked. AND is true only when every line is true.';
    body.append(sum);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'doc-add';
  add.dataset.docAdd = '1';
  add.textContent = '+ line';
  add.title = 'Add a line to this document';
  const wheel = document.createElement('button');
  wheel.type = 'button';
  wheel.className = 'doc-wheel';
  wheel.dataset.docWheel = '1';
  wheel.textContent = 'Wheel';
  wheel.title = 'One card for each highlighted line, around this document';
  const foot = document.createElement('div');
  foot.className = 'doc-foot';
  foot.append(add, wheel);
  body.append(foot);
  return body;
}

export function listBody(note) {
  const body = document.createElement('div');
  body.className = 'list-body';
  const rows = note.list.items;
  const folded = Boolean(note.list.folded);
  const showFirst = 6;
  // A long list shows its first six rows until you open it.
  const shown = folded && rows.length > 9 ? rows.slice(0, showFirst) : rows;
  let count = 0;
  shown.forEach((item) => {
    // A heading item keeps the title of a list that was combined into this card.
    if (item.heading) {
      const head = document.createElement('div');
      head.className = 'list-heading';
      head.textContent = item.text || 'List';
      body.append(head);
      return;
    }
    count += 1;
    const row = document.createElement('div');
    row.className = 'list-row';
    row.dataset.item = item.id;
    const num = document.createElement('span');
    num.className = 'list-num';
    num.textContent = 'L' + count;
    const span = document.createElement('span');
    span.className = 'list-text';
    span.dataset.item = item.id;
    span.textContent = item.text || 'Item ' + count;
    span.title = (item.text ? item.text + ' · ' : '') + 'Double-click to rename';
    row.append(listAnchorBtn('item:' + item.id + ':left'), num, span, listAnchorBtn('item:' + item.id + ':right'));
    body.append(row);
  });
  if (!note.list.items.length) {
    const empty = document.createElement('p');
    empty.className = 'list-empty';
    empty.textContent = 'No item yet. Right-click the card and pick Add item.';
    body.append(empty);
  }
  if (rows.length > 9) {
    const foot = document.createElement('div');
    foot.className = 'list-fold';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list-fold-btn';
    btn.dataset.listFold = '1';
    btn.textContent = folded ? 'Show all ' + rows.length : 'Show first ' + showFirst + ' of ' + rows.length;
    btn.title = folded ? 'Open the whole list' : 'Fold this long list';
    foot.append(btn);
    body.append(foot);
  }
  body.append(listAnchorBtn('group'));
  return body;
}

// A small stack of the cards inside a group. Hover it, or focus it with the
// keyboard, to read the titles of the cards inside.
export function indexStack(children, ctx) {
  const wrap = document.createElement('span');
  wrap.className = 'index-stack';
  wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', (children.length === 1 ? '1 idea' : children.length + ' ideas') + ' inside. Hover or focus to read their titles.');
  children.slice(0, 5).forEach((child, index) => {
    const mini = document.createElement('span');
    mini.className = 'index-mini';
    mini.style.setProperty('--mini', ctx.colorHex(child.color));
    mini.style.setProperty('--i', String(index));
    wrap.append(mini);
  });
  if (children.length > 5) {
    const more = document.createElement('span');
    more.className = 'index-stack-more';
    more.textContent = '+' + (children.length - 5);
    wrap.append(more);
  }
  const tip = document.createElement('span');
  tip.className = 'index-titles';
  tip.setAttribute('role', 'tooltip');
  const head = document.createElement('b');
  head.textContent = children.length === 1 ? '1 idea inside' : children.length + ' ideas inside';
  tip.append(head);
  children.slice(0, 8).forEach((child) => {
    const line = document.createElement('span');
    line.textContent = ctx.displayTitle(child);
    tip.append(line);
  });
  if (children.length > 8) {
    const more = document.createElement('span');
    more.className = 'more';
    more.textContent = '+' + (children.length - 8) + ' more';
    tip.append(more);
  }
  wrap.append(tip);
  return wrap;
}

// The word on the card: its stage, or the kind of card it is.
export function cardLabel(note) {
  if (note.class === 'index') return 'Group';
  if (note.capture) return note.capture.type;
  if (note.kind === 'list') return 'List';
  if (note.kind === 'doc') return 'Doc';
  return STAGE_LABEL[note.stage] || 'Idea';
}

// The badge text: the document and the pin, short enough for a card.
export function shortRef(pin) {
  const doc = String(pin.docId || pin.cardId || '').replace(/[^a-z0-9]/gi, '').slice(0, 8);
  const id = String(pin.pinId || '').replace(/[^a-z0-9]/gi, '').slice(-4);
  return (doc || 'doc') + '#' + (id || '0000');
}

export function excerptEl(note, ctx) {
  const el = document.createElement('article');
  el.className = 'note excerpt' + (ctx.selected.has(note.id) ? ' sel' : '');
  el.dataset.id = note.id;
  el.dataset.class = note.class;
  el.style.left = note.x + 'px';
  el.style.top = note.y + 'px';
  el.style.width = note.w + 'px';
  el.style.height = note.h + 'px';
  el.style.setProperty('--tilt', '0deg');

  const src = ctx.excerptSource(note);
  const head = document.createElement('div');
  head.className = 'excerpt-head';
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'excerpt-badge';
  badge.dataset.excerptOpen = '1';
  badge.textContent = shortRef(note.excerpt);
  badge.title = 'Open the source document at this line';
  const from = document.createElement('span');
  from.className = 'excerpt-from';
  from.textContent = src ? truncateTitle(ctx.displayTitle(src.doc)) : 'Source is gone';
  head.append(badge, from);

  const body = document.createElement('div');
  body.className = 'excerpt-text';
  if (!src) {
    body.textContent = 'The document or the line was deleted.';
  } else if (src.sec.kind === 'mark') {
    const mark = document.createElement('mark');
    mark.textContent = src.sec.text;
    body.append(mark);
  } else if (src.sec.kind === 'check') {
    body.textContent = (src.sec.checked ? '☑ ' : '☐ ') + src.sec.text;
  } else if (src.sec.kind === 'bullet' || src.sec.kind === 'num') {
    body.textContent = '• ';
    body.append(ctx.inlineNode(src.sec.text));
  } else if (src.sec.kind === 'code' || src.sec.kind === 'table') {
    body.textContent = src.sec.text;
  } else {
    body.append(ctx.inlineNode(src.sec.text));
  }

  const foot = document.createElement('div');
  foot.className = 'excerpt-foot';
  if (src && src.heading) {
    const where = document.createElement('span');
    where.className = 'excerpt-where';
    where.textContent = src.changed ? 'changed \u00b7 ' + src.heading : src.heading;
    where.title = src.heading;
    if (src.changed) where.classList.add('changed');
    foot.append(where);
  }
  const acts = document.createElement('span');
  acts.className = 'excerpt-acts';
  if (src) {
    const open = document.createElement('button');
    open.type = 'button';
    open.dataset.excerptOpen = '1';
    open.textContent = 'Open';
    open.title = 'Go to the document';
    acts.append(open);
  }
  const unpin = document.createElement('button');
  unpin.type = 'button';
  unpin.dataset.excerptUnpin = '1';
  unpin.textContent = 'Unpin';
  unpin.title = 'Take this line off the board';
  acts.append(unpin);
  const label = document.createElement('span');
  label.className = 'excerpt-tag';
  label.textContent = 'EXCERPT';
  acts.append(label);
  foot.append(acts);

  el.append(head, body, foot, ...resizeHandles());
  return el;
}

// A chart card: a small set of values drawn as one of fifteen chart types.
export function chartSeries(note) {
  const data = (note.chart && note.chart.data) || [];
  return data.length ? data : [{ label: 'A', value: 3 }, { label: 'B', value: 5 }, { label: 'C', value: 2 }];
}

export function shadeColor(hex, percent) {
  const n = parseInt(String(hex).slice(1), 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.min(255, Math.max(0, (n >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0xff) + amt));
  const b = Math.min(255, Math.max(0, (n & 0xff) + amt));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

export function chartSvg(note, width, height) {
  const type = (note.chart && note.chart.type) || 'bar';
  const opts = (note.chart && note.chart.opts) || {};
  const series = chartSeries(note);
  // Sorting puts the largest value first, so the eye reads it first.
  const data = opts.sort
    ? [...series].sort((a, b) => Math.max(0, Number(b.value) || 0) - Math.max(0, Number(a.value) || 0))
    : series;
  const W = Math.max(140, width - 14);
  const H = Math.max(90, height - 46);
  const hasLegend = Boolean(opts.legend);
  // A legend takes a strip at the top, so the drawing starts lower.
  const pad = { l: 12, r: 12, t: hasLegend ? 27 : 14, b: 22 };
  const innerW = Math.max(20, W - pad.l - pad.r);
  const innerH = Math.max(20, H - pad.t - pad.b);
  const max = Math.max(1, ...data.map((item) => Math.max(0, Number(item.value) || 0)));
  const parts = [];
  const colour = (i) => CHART_COLORS[i % CHART_COLORS.length];
  const label = (text, x, y) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="8" fill="#6b6b6b">${esc(String(text).slice(0, 7))}</text>`;
  // A number next to a bar or a point.
  const numText = (value, x, y) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="7" fill="#6b6b6b">${String(Math.round((Number(value) || 0) * 10) / 10)}</text>`;
  const cartesian = ['bar', 'bar3d', 'hbar', 'line', 'area', 'step', 'bubble', 'lollipop', 'scatter'].includes(type);
  if (opts.grid && cartesian) {
    for (const part of [0.25, 0.5, 0.75, 1]) {
      const y = pad.t + innerH * (1 - part);
      parts.push(`<line x1="${pad.l}" y1="${y}" x2="${pad.l + innerW}" y2="${y}" stroke="#ece5d3" stroke-dasharray="2 3"/>`);
    }
  }
  if (type === 'pie' || type === 'donut' || type === 'pie3d') {
    const cx = pad.l + innerW / 2;
    const cy = pad.t + innerH / 2 + 4;
    const r = Math.min(innerW, innerH) / 2;
    const inner = type === 'donut' ? r * 0.52 : 0;
    const tilt = type === 'pie3d' ? 0.62 : 1;
    const total = data.reduce((sum, item) => sum + Math.max(0, Number(item.value) || 0), 0) || 1;
    parts.push(`<g transform="translate(${cx} ${cy}) scale(1 ${tilt})">`);
    let a0 = -Math.PI / 2;
    data.forEach((item, i) => {
      const frac = Math.max(0, Number(item.value) || 0) / total;
      const a1 = a0 + frac * Math.PI * 2;
      const mid = (a0 + a1) / 2;
      if (frac <= 0) { a0 = a1; return; }
      const at = (rad, ang) => [Math.cos(ang) * rad, Math.sin(ang) * rad];
      const [x0, y0] = at(r, a0);
      const [x1, y1] = at(r, a1);
      const large = frac > 0.5 ? 1 : 0;
      let d;
      if (inner) {
        const [ix1, iy1] = at(inner, a1);
        const [ix0, iy0] = at(inner, a0);
        d = `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} L ${ix1} ${iy1} A ${inner} ${inner} 0 ${large} 0 ${ix0} ${iy0} Z`;
      } else {
        d = `M 0 0 L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
      }
      parts.push(`<path d="${d}" fill="${colour(i)}" stroke="#fffdf7" stroke-width="1"/>`);
      if (opts.values && frac >= 0.08) {
        const at2 = r * (inner ? 0.76 : 0.62);
        parts.push(`<text x="${Math.cos(mid) * at2}" y="${Math.sin(mid) * at2 + 2.5}" text-anchor="middle" font-size="7" fill="#fffdf7">${Math.round(frac * 100)}%</text>`);
      }
      a0 = a1;
    });
    parts.push('</g>');
  } else if (type === 'bar' || type === 'bar3d') {
    const gap = innerW / data.length;
    const bw = Math.max(5, gap * 0.55);
    const depth = type === 'bar3d' ? Math.min(9, bw * 0.32) : 0;
    data.forEach((item, i) => {
      const value = Math.max(0, Number(item.value) || 0);
      const bh = (value / max) * innerH;
      const x = pad.l + i * gap + (gap - bw) / 2;
      const y = pad.t + innerH - bh;
      parts.push(`<rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="${colour(i)}"/>`);
      if (depth) {
        parts.push(`<path d="M ${x} ${y} l ${depth} ${-depth} h ${bw} l ${-depth} ${depth} z" fill="${shadeColor(colour(i), -12)}"/>`);
        parts.push(`<path d="M ${x + bw} ${y} l ${depth} ${-depth} v ${bh} l ${-depth} ${depth} z" fill="${shadeColor(colour(i), -28)}"/>`);
      }
      parts.push(label(item.label, x + bw / 2, pad.t + innerH + 12));
      if (opts.values) parts.push(numText(value, x + bw / 2, y - 3));
    });
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  } else if (type === 'hbar') {
    const gap = innerH / data.length;
    const bh = Math.max(5, gap * 0.55);
    data.forEach((item, i) => {
      const value = Math.max(0, Number(item.value) || 0);
      const bw = (value / max) * innerW;
      const y = pad.t + i * gap + (gap - bh) / 2;
      parts.push(`<rect x="${pad.l}" y="${y}" width="${bw}" height="${bh}" fill="${colour(i)}"/>`);
      parts.push(`<text x="${pad.l + 2}" y="${y + bh + 8}" font-size="7" fill="#6b6b6b">${esc(String(item.label).slice(0, 10))}</text>`);
      if (opts.values) parts.push(numText(value, pad.l + bw + 8, y + bh / 2 + 2.5));
    });
  } else if (type === 'line' || type === 'area') {
    const step = data.length > 1 ? innerW / (data.length - 1) : innerW;
    const pts = data.map((item, i) => [pad.l + i * step, pad.t + innerH - (Math.max(0, Number(item.value) || 0) / max) * innerH]);
    if (type === 'area') {
      parts.push(`<path d="M ${pts[0][0]} ${pad.t + innerH} L ${pts.map((p) => p.join(' ')).join(' L ')} L ${pts[pts.length - 1][0]} ${pad.t + innerH} Z" fill="${colour(0)}" opacity="0.22"/>`);
    }
    parts.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${colour(0)}" stroke-width="2"/>`);
    pts.forEach((p, i) => parts.push(`<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="${colour(0)}"/>`));
    data.forEach((item, i) => parts.push(label(item.label, pts[i][0], pad.t + innerH + 12)));
    if (opts.values) pts.forEach((p, i) => parts.push(numText(data[i].value, p[0], p[1] - 5)));
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  } else if (type === 'step') {
    const step = data.length > 1 ? innerW / (data.length - 1) : innerW;
    const pts = data.map((item, i) => [pad.l + i * step, pad.t + innerH - (Math.max(0, Number(item.value) || 0) / max) * innerH]);
    const d = pts.map((p, i) => (i === 0 ? `M ${p[0]} ${p[1]}` : `H ${p[0]} V ${p[1]}`)).join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="${colour(0)}" stroke-width="2"/>`);
    pts.forEach((p) => parts.push(`<circle cx="${p[0]}" cy="${p[1]}" r="2.4" fill="${colour(0)}"/>`));
    data.forEach((item, i) => parts.push(label(item.label, pts[i][0], pad.t + innerH + 12)));
    if (opts.values) pts.forEach((p, i) => parts.push(numText(data[i].value, p[0], p[1] - 5)));
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  } else if (type === 'bubble') {
    const step = data.length > 1 ? innerW / (data.length - 1) : innerW;
    data.forEach((item, i) => {
      const value = Math.max(0, Number(item.value) || 0);
      const x = pad.l + i * step;
      const y = pad.t + innerH - (value / max) * innerH;
      const r = 3 + Math.sqrt(value / max) * 10;
      parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${colour(i)}" fill-opacity="0.55" stroke="${colour(i)}"/>`);
      parts.push(label(item.label, x, pad.t + innerH + 12));
      if (opts.values) parts.push(numText(value, x, y - r - 3));
    });
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  } else if (type === 'lollipop') {
    const gap = innerW / Math.max(1, data.length);
    data.forEach((item, i) => {
      const value = Math.max(0, Number(item.value) || 0);
      const h = (value / max) * innerH;
      const x = pad.l + i * gap + gap / 2;
      const y = pad.t + innerH - h;
      parts.push(`<line x1="${x}" y1="${pad.t + innerH}" x2="${x}" y2="${y}" stroke="${colour(i)}" stroke-width="2"/>`);
      parts.push(`<circle cx="${x}" cy="${y}" r="4" fill="${colour(i)}"/>`);
      parts.push(label(item.label, x, pad.t + innerH + 12));
      if (opts.values) parts.push(numText(value, x, y - 8));
    });
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  } else if (type === 'funnel' || type === 'pyramid') {
    const rows = Math.max(1, data.length);
    const rowH = innerH / rows;
    const ordered = type === 'pyramid' ? [...data].reverse() : data;
    const widths = ordered.map((item) => Math.max(14, (Math.max(0, Number(item.value) || 0) / max) * innerW));
    // A funnel starts as wide as the chart. A pyramid starts at a narrow tip.
    let above = type === 'pyramid' ? Math.max(14, widths[0] * 0.45) : innerW;
    widths.forEach((bottom, i) => {
      const y = pad.t + i * rowH;
      const x0 = pad.l + (innerW - above) / 2;
      const x1 = pad.l + (innerW - bottom) / 2;
      parts.push(`<path d="M ${x0} ${y} L ${x0 + above} ${y} L ${x1 + bottom} ${y + rowH - 2} L ${x1} ${y + rowH - 2} Z" fill="${colour(i)}" opacity="0.9"/>`);
      parts.push(`<text x="${pad.l + innerW / 2}" y="${y + rowH / 2 + 3}" text-anchor="middle" font-size="8" fill="#fffdf7">${esc(String(ordered[i].label).slice(0, 12))}</text>`);
      above = bottom;
    });
  } else if (type === 'radar') {
    const cx = pad.l + innerW / 2;
    const cy = pad.t + innerH / 2 + 2;
    const r = Math.min(innerW, innerH) / 2 - 2;
    const n = Math.max(3, data.length);
    const at = (i, share) => {
      const ang = -Math.PI / 2 + (i / n) * Math.PI * 2;
      return [cx + Math.cos(ang) * r * share, cy + Math.sin(ang) * r * share];
    };
    [0.33, 0.66, 1].forEach((ring) => {
      const points = Array.from({ length: n }, (_, i) => at(i, ring).join(',')).join(' ');
      parts.push(`<polygon points="${points}" fill="none" stroke="#e4dbc7"/>`);
    });
    data.forEach((item, i) => {
      const [x, y] = at(i, 1);
      parts.push(`<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e4dbc7"/>`);
      parts.push(label(item.label, cx + (x - cx) * 1.16, cy + (y - cy) * 1.16 + 3));
    });
    const shares = data.map((item) => Math.max(0.05, Math.min(1, (Math.max(0, Number(item.value) || 0)) / max)));
    const shape = data.map((item, i) => at(i, shares[i]).join(',')).join(' ');
    parts.push(`<polygon points="${shape}" fill="${colour(0)}" fill-opacity="0.28" stroke="${colour(0)}" stroke-width="2"/>`);
  } else {
    const step = data.length > 1 ? innerW / (data.length - 1) : innerW;
    data.forEach((item, i) => {
      const value = Math.max(0, Number(item.value) || 0);
      const x = pad.l + i * step;
      const y = pad.t + innerH - (value / max) * innerH;
      parts.push(`<circle cx="${x}" cy="${y}" r="${Math.max(2.5, 2.5 + (value / max) * 4)}" fill="${colour(i)}" opacity="0.85"/>`);
      if (opts.values) parts.push(numText(value, x, y - 7));
    });
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  }
  if (hasLegend && data.length) {
    const cols = Math.min(data.length, 4);
    const more = data.length - cols;
    const share = innerW / cols;
    for (let i = 0; i < cols; i += 1) {
      const x = pad.l + i * share;
      const name = String(data[i].label).slice(0, 9) + (more > 0 && i === cols - 1 ? ' +' + more : '');
      parts.push(`<rect x="${x}" y="7" width="6" height="6" rx="1" fill="${colour(i)}"/>`);
      parts.push(`<text x="${x + 9}" y="13" font-size="7" fill="#6b6b6b">${esc(name)}</text>`);
    }
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(type)} chart">${parts.join('')}</svg>`;
}

export function chartEl(note, ctx) {
  const el = document.createElement('article');
  const shot = Boolean(note.capture && note.capture.image);
  el.className = 'note chart' + (shot ? ' has-media' : '') + (shot && note.capture.picGrow ? ' pic-grow' : '') + (shot && note.capture.picFit ? ' pic-fit' : '') + (shot && note.capture.picOnly ? ' pic-only' : '') + (ctx.selected.has(note.id) ? ' sel' : '');
  el.dataset.id = note.id;
  el.dataset.class = note.class;
  el.style.left = note.x + 'px';
  el.style.top = note.y + 'px';
  el.style.width = note.w + 'px';
  el.style.height = note.h + 'px';
  el.style.setProperty('--tilt', '0deg');

  // A chart card can hold a title too, so the Text tab has something to show.
  let title = null;
  if (String(note.title || '').trim()) {
    title = document.createElement('div');
    title.className = 'chart-title';
    title.textContent = note.title;
  }

  const body = document.createElement('div');
  body.className = 'chart-body';
  // The drawing fills the room left by the title, the picture and the bar.
  const chartH = Math.max(110, note.h - (shot ? Math.round(note.h * 0.38) : 0) - (title ? 20 : 0) - 36);
  body.innerHTML = chartSvg(note, note.w, chartH);

  // A chart card can hold a picture too. It sits at the top, above the drawing.
  let media = null;
  if (note.capture && note.capture.image) {
    media = document.createElement('div');
    media.className = 'capture-media';
    const place = picturePlace(note.capture);
    media.style.setProperty('--pic-x', place.x + '%');
    media.style.setProperty('--pic-y', place.y + '%');
    media.style.setProperty('--pic-z', place.z);
    media.title = 'Right-click the card to move or crop the picture';
    const img = document.createElement('img');
    img.src = note.capture.image;
    img.alt = String(note.capture.alt || note.capture.fileName || 'Picture on the card').slice(0, 200);
    media.append(img);
  }

  const bar = document.createElement('div');
  bar.className = 'chart-bar';
  const pick = document.createElement('select');
  pick.className = 'chart-pick';
  pick.dataset.chartType = '1';
  pick.title = 'The chart type';
  CHART_TYPES.forEach((item) => {
    const option = document.createElement('option');
    option.value = item.v;
    option.textContent = item.label;
    if (item.v === note.chart.type) option.selected = true;
    pick.append(option);
  });
  const dataBtn = document.createElement('button');
  dataBtn.type = 'button';
  dataBtn.dataset.chartData = '1';
  dataBtn.textContent = 'Data';
  dataBtn.title = 'Change the values of this chart';
  bar.append(pick, dataBtn);
  if (Array.isArray(note.attachments) && note.attachments.length) {
    const files = document.createElement('span');
    files.className = 'chart-files';
    files.textContent = '▤ ' + note.attachments.length;
    files.title = note.attachments.map((item) => item.name).join(', ');
    bar.append(files);
  }

  el.append(...(title ? [title] : []), ...(media ? [media] : []), body, bar, ...resizeHandles());
  return el;
}

// A pin sits on every box, loose items too, so a string can start anywhere.
function flowPinButton() {
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'flow-pin';
  pin.dataset.flowPin = '1';
  pin.title = 'Drag a string from here to another box';
  pin.setAttribute('aria-label', 'Flow pin');
  return pin;
}

// A short, steady code for an object. The same card and its tile show the same
// code, so a card on the board is easy to match with its tile in a list.
export function shortCode(id) {
  const s = String(id || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 4);
}

export function renderNote(note, ctx) {
  if (note.chart) return chartEl(note, ctx);
  if (note.excerpt) return excerptEl(note, ctx);
  const isIndex = note.class === 'index';
  const isLoose = Boolean(note.loose);
  const capture = note.capture || null;
  const el = document.createElement('article');
  el.className = 'note' + (isIndex ? ' index' : '') + (capture ? ' has-capture' : '') + (capture && capture.image ? ' has-media' : '') + (capture && capture.image && capture.picGrow ? ' pic-grow' : '') + (capture && capture.image && capture.picFit ? ' pic-fit' : '') + (capture && capture.image && capture.picOnly ? ' pic-only' : '') + (note.restedAt ? ' rested' : '') + (ctx.selected.has(note.id) ? ' sel' : '') + (ctx.inkTarget === note.id ? ' ink-target' : '');
  el.dataset.id = note.id;
  el.dataset.class = note.class;
  el.dataset.color = note.color;
  el.style.setProperty('--note', ctx.colorHex(note.color));
  el.style.left = note.x + 'px';
  el.style.top = note.y + 'px';
  el.style.width = note.w + 'px';
  el.style.height = note.h + 'px';
  el.style.setProperty('--tilt', tiltFor(note.id) + 'deg');
  if (isLoose) {
    el.classList.add('loose', 'loose-' + note.loose);
    el.style.setProperty('--tilt', '0deg');
    const body = document.createElement('span');
    body.className = 'loose-body';
    const word = document.createElement('span');
    word.className = 'loose-word';
    word.textContent = note.text || (note.loose === 'scrap' ? 'Scrap paper' : note.loose === 'text' ? 'Loose note' : '');
    body.append(word);
    const acts = document.createElement('span');
    acts.className = 'loose-acts';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.looseEdit = '1';
    edit.textContent = 'Text';
    edit.title = 'Change the text of this loose item';
    const card = document.createElement('button');
    card.type = 'button';
    card.dataset.looseCard = '1';
    card.textContent = 'Card';
    card.title = 'Make this loose item a card';
    acts.append(edit, card);
    el.append(body, acts, flowPinButton(), ...resizeHandles());
    return el;
  }

  const tape = document.createElement('span');
  tape.className = 'note-tape';
  tape.setAttribute('aria-hidden', 'true');

  const badge = document.createElement('span');
  badge.className = 'class-badge';
  badge.textContent = cardLabel(note);
  const badgeNo = document.createElement('b');
  badgeNo.className = 'card-no';
  badgeNo.textContent = '#' + ctx.cardNumber(note);
  badgeNo.title = 'Card number ' + ctx.cardNumber(note);
  const code = document.createElement('span');
  code.className = 'card-code';
  code.textContent = shortCode(note.id);
  code.title = 'ID ' + shortCode(note.id);
  badge.append(' ', badgeNo, ' ', code);
  // A box the person made too short for its words wears a small mark, so the
  // size is easy to find again and Fit is easy to trust.
  if (note.sized) {
    // The mark is a button: a click fits the box to its words again.
    const sized = document.createElement('button');
    sized.type = 'button';
    sized.className = 'size-mark';
    sized.dataset.fitNote = note.id;
    sized.textContent = 'size';
    sized.title = 'You set this size and the words scroll inside it. Click to fit the box to its words again.';
    badge.append(' ', sized);
  }

  if (isIndex) {
    const kept = Array.isArray(note.order) ? note.order : null;
    const rank = (id) => (kept ? kept.indexOf(id) : -1);
    const kids = ctx.notes
      .filter((n) => n.parentId === note.id)
      .sort((a, b) => {
        const ra = rank(a.id);
        const rb = rank(b.id);
        if (ra !== rb) return (ra < 0 ? Infinity : ra) - (rb < 0 ? Infinity : rb);
        return a.y - b.y || a.x - b.x;
      });
    const held = kids.length;
    const title = document.createElement('div');
    title.className = 'index-title';
    title.textContent = ctx.displayTitle(note);

    const count = document.createElement('span');
    count.className = 'index-count';
    count.textContent = held === 1 ? '1 idea inside' : held + ' ideas inside';

    // The group card is a stack of the cards inside it. Two arrows turn the top
    // card, and its title and first line show, so a group can be read without
    // opening it. A click on the top card opens that card.
    const stack = kids.length && typeof ctx.stackCard === 'function' ? ctx.stackCard(note.id, kids) : null;
    const flip = document.createElement('span');
    flip.className = 'index-flip';
    if (stack) {
      const turn = (step) => {
        const at = (stack.at + step + kids.length) % kids.length;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'index-flip-turn';
        button.dataset.flipGroup = '1';
        button.dataset.flipTo = kids[at].id;
        button.textContent = step < 0 ? '\u2039' : '\u203a';
        button.title = (step < 0 ? 'The card before' : 'The next card') + ' in this group';
        button.setAttribute('aria-label', button.title);
        return button;
      };
      const line = String(stack.kid.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      const face = document.createElement('button');
      face.type = 'button';
      face.className = 'index-flip-face';
      face.dataset.flipOpen = stack.kid.id;
      face.title = 'Open this card';
      const faceTitle = document.createElement('b');
      faceTitle.className = 'index-flip-title';
      faceTitle.textContent = ctx.displayTitle(stack.kid);
      face.append(faceTitle);
      if (line) {
        const faceLine = document.createElement('span');
        faceLine.className = 'index-flip-line';
        faceLine.textContent = line;
        face.append(faceLine);
      }
      const at = document.createElement('span');
      at.className = 'index-flip-at';
      at.textContent = (stack.at + 1) + ' of ' + kids.length;
      flip.append(turn(-1), face, turn(1), at);
    }

    const actions = document.createElement('span');
    actions.className = 'index-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.editGroup = '1';
    edit.textContent = 'Edit group';
    edit.title = 'Edit this group';
    const order = document.createElement('button');
    order.type = 'button';
    order.dataset.orderGroup = '1';
    order.textContent = 'Order';
    order.title = 'Put the cards inside in the order you want';
    const open = document.createElement('button');
    open.type = 'button';
    open.dataset.openGroup = '1';
    open.textContent = 'Go to group';
    open.title = 'Open this group';
    actions.append(edit, order, open);

    el.append(tape, badge);
    if (note.restedAt) el.append(restMark());
    el.append(title, noteSubLine(note));
    const groupKind = noteKindBadge(note);
    if (groupKind) el.append(groupKind);
    const groupInfo = noteInfoLine(note);
    if (groupInfo) el.append(groupInfo);
    // The stack and the count share one row, so the card keeps its size.
    const countRow = document.createElement('span');
    countRow.className = 'index-count-row';
    if (held) countRow.append(indexStack(kids, ctx));
    countRow.append(count);
    el.append(countRow);
    if (kids.length) el.append(flip);
    el.append(actions, ...resizeHandles());
    return el;
  }

  const text = document.createElement('div');
  text.className = 'note-text';
  const rich = note.html ? ctx.sanitizeRich(note.html) : '';
  // A card that points at another subject ends with `See also: Book > Group`.
  // That line becomes a button, so a click opens the page of the other book.
  const seeAlso = rich ? null : /(^|\n)[ \t]*See also:[ \t]*([^>\n]+?)[ \t]*>[ \t]*([^\n]+?)[ \t]*$/m.exec(String(note.text || ''));
  // A contents card lists the chapters, and a click on a line opens that group.
  const contents = !rich && String(note.title || '').trim() === 'Contents'
    && String(note.text || '').split('\n').filter((line) => line.trim()).length > 1;
  if (rich) {
    text.classList.add('rich');
    text.innerHTML = rich;
  } else if (contents) {
    text.classList.add('toc');
    for (const line of String(note.text || '').split('\n').map((item) => item.trim()).filter(Boolean)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'toc-line';
      row.dataset.toc = line;
      row.textContent = line;
      row.title = 'Open ' + line;
      row.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        row.dispatchEvent(new CustomEvent('syncraft:toc', { bubbles: true, detail: { title: line } }));
      });
      text.append(row);
    }
  } else if (seeAlso) {
    text.textContent = String(note.text || '').slice(0, seeAlso.index).replace(/\s+$/, '');
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'see-also';
    jump.dataset.seeBook = seeAlso[2].trim();
    jump.dataset.seeGroup = seeAlso[3].trim();
    jump.textContent = 'Open ' + seeAlso[2].trim() + ' > ' + seeAlso[3].trim();
    jump.title = 'Open this page and group';
    jump.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      jump.dispatchEvent(new CustomEvent('syncraft:see-also', {
        bubbles: true,
        detail: { book: jump.dataset.seeBook, group: jump.dataset.seeGroup },
      }));
    });
    text.append(jump);
  } else {
    text.textContent = note.text;
  }
  // A highlighted part of the card text keeps a mark, so a string can start
  // at those words.
  if (Array.isArray(note.marks) && note.marks.length && ctx.applyMarks) ctx.applyMarks(text, note);
  text.spellcheck = false;

  el.append(tape, badge);
  if (note.restedAt) el.append(restMark());
  if (capture && capture.image) {
    const media = document.createElement('div');
    media.className = 'capture-media';
    const place = picturePlace(capture);
    media.style.setProperty('--pic-x', place.x + '%');
    media.style.setProperty('--pic-y', place.y + '%');
    media.style.setProperty('--pic-z', place.z);
    media.title = 'Right-click the card to move or crop the picture';
    const img = document.createElement('img');
    img.src = capture.image;
    img.alt = String(capture.alt || capture.fileName || 'Captured image').slice(0, 200);
    media.append(img);
    el.append(media);
  }
  const title = document.createElement('div');
  title.className = 'note-title';
  title.textContent = ctx.displayTitle(note);
  el.append(title, noteSubLine(note));
  const kindBadge = noteKindBadge(note);
  if (kindBadge) el.append(kindBadge);
  const source = noteSource(note);
  if (source) el.append(source);
  const info = noteInfoLine(note);
  if (info) el.append(info);
  const tags = noteTags(note);
  if (tags) el.append(tags);
  if (Array.isArray(note.attachments) && note.attachments.length) {
    const attached = document.createElement('div');
    attached.className = 'note-attach';
    attached.textContent = note.attachments.length + (note.attachments.length === 1 ? ' attached file' : ' attached files');
    attached.title = note.attachments.map((item) => item.name).join(', ');
    el.append(attached);
  }
  const todos = noteTodos(note);
  if (todos) el.append(todos);
  if (note.kind === 'list' && note.list) el.append(listBody(note));
  if (note.kind === 'doc' && note.doc) el.append(docBody(note, ctx));
  el.append(text);
  if (capture) {
    const meta = document.createElement('div');
    meta.className = 'capture-meta';
    const line = document.createElement('span');
    line.className = 'capture-meta-line';
    line.textContent = [`Form: ${capture.form}`, capture.linkLabel ? `Linked to ${capture.linkLabel}` : ''].filter(Boolean).join(' · ');
    meta.append(line);
    const actions = document.createElement('span');
    actions.className = 'capture-actions';
    const webUrl = String(note.text || '').match(/https?:\/\/\S+/i)?.[0];
    if (webUrl) {
      const openUrl = document.createElement('button');
      openUrl.type = 'button';
      openUrl.dataset.openUrl = webUrl;
      openUrl.textContent = 'Open link';
      openUrl.title = webUrl;
      actions.append(openUrl);
    }
    if (capture.linkId) {
      const open = document.createElement('button');
      open.type = 'button';
      open.dataset.openLink = '1';
      open.textContent = 'Open linked item';
      open.title = `Open ${capture.linkLabel || 'the linked item'}`;
      actions.append(open);
    }
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.editCapture = '1';
    edit.textContent = 'Edit details';
    actions.append(edit);
    meta.append(actions);
    el.append(meta);
  }
  if (Array.isArray(note.ink) && note.ink.length) {
    // Ink that belongs to this card. The points are measured from the card's
    // top left corner, so the drawing moves with the card.
    const ink = document.createElementNS(SVG_NS, 'svg');
    ink.setAttribute('class', 'card-ink');
    ink.setAttribute('aria-hidden', 'true');
    ink.append(...note.ink.map(strokeEl));
    el.append(ink);
  }
  el.append(flowPinButton(), ...resizeHandles());
  return el;
}

// Where the picture sits in its card, and how large it shows. 50/50 is the
// middle, and a size of 1 fills the card.
export function picturePlace(capture) {
  const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  return {
    x: Math.max(0, Math.min(100, num(capture && capture.picX, 50))),
    y: Math.max(0, Math.min(100, num(capture && capture.picY, 50))),
    z: Math.max(1, Math.min(4, num(capture && capture.picZoom, 1))),
  };
}

export function restMark() {
  const mark = document.createElement('span');
  mark.className = 'rest-mark';
  mark.textContent = 'Rest';
  return mark;
}

export function tiltFor(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return ((hash % 260) / 100 - 1.3).toFixed(2);
}

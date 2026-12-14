// Syncraft Core: map a book to a board.
//
// A book file comes in as HTML (the CraftWorks reader gives headings as h1, h2
// and h3). This module reads the headings and the first line under each one,
// then builds one group for each chapter and one card for each section. It uses
// no page and no database, so a test can run it alone.

const MAX_CHAPTERS = 16;
const MAX_SECTIONS = 15;
const MAX_LINE = 160;

function decode(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#(\d+);/g, (all, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function firstSentence(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const stop = clean.search(/[.!?](\s|$)/);
  const line = stop >= 8 && stop < MAX_LINE ? clean.slice(0, stop + 1) : clean.slice(0, MAX_LINE);
  return line.trim();
}

// Headings and paragraphs, in the order the file holds them.
export function blocksOfHtml(html) {
  const out = [];
  // A style sheet or a script can hold markup of its own. One wrong list item
  // in a web page once hid the whole book, because its close tag came pages
  // later and took every heading with it.
  const clean = String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const re = /<(h1|h2|h3|h4|p|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
  let match = re.exec(clean);
  while (match) {
    const text = decode(match[2]);
    // A block that holds other markup is a wrapper, not one paragraph.
    const limit = match[1].toLowerCase() === 'li' ? 600 : 4000;
    if (text && text.length <= limit) out.push({ tag: match[1].toLowerCase(), text });
    match = re.exec(clean);
  }
  return out;
}

// A chapter for each h1 (or h2 when the file has no h1). A section for each
// heading under it. The line under a section is its first sentence.
export function chaptersOfBlocks(blocks) {
  const list = Array.isArray(blocks) ? blocks : [];
  // The chapter level is the level the file uses for chapters. A book with one
  // h1 for its title and many h2 for its chapters is the common case: the h2
  // is the chapter, not a section of the title.
  const count = (tag) => list.filter((b) => b.tag === tag).length;
  const h1 = count('h1');
  const h2 = count('h2');
  const h3 = count('h3');
  let top = 'h2';
  if (h1 >= 2) top = 'h1';
  else if (h2 >= 3) top = 'h2';
  else if (h1 === 1) top = 'h1';
  else if (h2 >= 1) top = 'h2';
  else if (h3 >= 3) top = 'h3';
  const under = top === 'h3' ? ['h4'] : ['h2', 'h3', 'h4'];
  const chapters = [];
  let chapter = null;
  let section = null;
  for (const block of list) {
    // A licence page and the book's own table of contents are not chapters: the
    // map makes a contents card of its own.
    if (/project gutenberg/i.test(block.text) || /^contents$/i.test(block.text.trim())) continue;
    if (block.tag === top) {
      if (chapters.length >= MAX_CHAPTERS) break;
      chapter = { title: block.text, sections: [], open: true, page: block.page || 0 };
      chapters.push(chapter);
      // The chapter card holds its own first line. A sub-heading that follows
      // takes its place, as the first section of the chapter.
      section = { title: block.text, line: '', page: block.page || 0 };
      chapter.sections.push(section);
      continue;
    }
    if (under.includes(block.tag) && chapter) {
      if (chapter.open && section && !section.line) {
        section.title = block.text;
        if (block.page) section.page = block.page;
        chapter.open = false;
      } else if (chapter.sections.length < MAX_SECTIONS) {
        section = { title: block.text, line: '', page: block.page || 0 };
        chapter.sections.push(section);
        chapter.open = false;
      } else {
        section = null;
      }
      continue;
    }
    if (section && !section.line) {
      section.line = firstSentence(block.text);
      chapter.open = false;
    }
  }
  for (const item of chapters) {
    delete item.open;
    if (!item.sections.length) item.sections.push({ title: item.title, line: '' });
    item.sections = item.sections.slice(0, MAX_SECTIONS);
  }
  return chapters.slice(0, MAX_CHAPTERS);
}

// A book with no headings: one chapter, and a card for each of the first lines
// that look like a start (a short paragraph, or one that opens a sentence).
export function chaptersOfText(text, fallbackTitle) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const looksLikeHeading = (line) => line.length <= 70
    && line.split(' ').length <= 10
    && !/[.!?;:,]$/.test(line);
  const sections = [];
  let last = null;
  for (const line of lines) {
    if (sections.length >= MAX_SECTIONS && !last) break;
    if (looksLikeHeading(line)) {
      if (sections.length >= MAX_SECTIONS) break;
      last = { title: line, line: '' };
      sections.push(last);
      continue;
    }
    if (last && !last.line) {
      last.line = firstSentence(line);
      continue;
    }
    if (!last && sections.length < MAX_SECTIONS) {
      last = { title: firstSentence(line).slice(0, 70), line: '' };
      sections.push(last);
    }
  }
  if (!sections.length) return [];
  return [{ title: fallbackTitle || 'The book', sections: sections.slice(0, MAX_SECTIONS) }];
}

// The board: one group for each chapter, three columns of five cards, the same
// shape the test library uses.
export function pageFromChapters(title, chapters, newId) {
  const make = typeof newId === 'function' ? newId : (() => Math.random().toString(36).slice(2));
  const palette = ['yellow', 'sky', 'green', 'coral', 'amber', 'purple'];
  const CARD_W = 330;
  const CARD_H = 190;
  const GAP = 24;
  const GROUP_W = 260;
  const PER_COLUMN = 6; // cards in one column of a chapter
  // A book of few chapters gets a narrow board: a wide board of four groups
  // fits the screen at a size too small to read.
  const list = (chapters || []).slice(0, MAX_CHAPTERS);
  const blockOf = (chapter) => {
    const columns = Math.max(1, Math.ceil((chapter.sections.length || 1) / PER_COLUMN));
    return {
      w: GROUP_W + 40 + columns * (CARD_W + GAP),
      h: 30 + Math.min(chapter.sections.length || 1, PER_COLUMN) * (CARD_H + 22),
    };
  };
  // The board should use the screen. A few short chapters go in one column and
  // fit at a large size. A long book needs more columns, or it runs off the
  // bottom. Too wide and the fit shrinks the words; too tall and it does the
  // same.
  const sizes = list.map(blockOf);
  const avgW = sizes.length ? sizes.reduce((sum, size) => sum + size.w, 0) / sizes.length : GROUP_W;
  const avgH = sizes.length ? sizes.reduce((sum, size) => sum + size.h, 0) / sizes.length : 200;
  const cols = Math.max(1, Math.min(4, Math.round(Math.sqrt((list.length * avgH) / Math.max(1, avgW))) || 1));
  const BOARD_W = Math.max(avgW, cols * (avgW + 40));
  const notes = [];
  const links = [];
  // A contents card sits at the top left: one line for each chapter, and a
  // click on a line opens that group.
  const contents = list.map((chapter) => chapter.title);
  const contentsH = Math.min(560, 80 + contents.length * 26);
  if (contents.length > 1) {
    notes.push({
      id: make('c'),
      class: 'note',
      title: 'Contents',
      text: contents.join('\n'),
      subcategory: title,
      tags: [],
      parentId: null,
      x: 60,
      y: 60,
      w: 320,
      h: contentsH,
      color: 'yellow',
      info: '',
    });
  }
  // The groups are packed by the room each one needs, so a book of one card a
  // chapter makes a small board and fits the screen at a size you can read. The
  // column of the contents card stays free: every row starts to its right, so a
  // tall contents card never sits under a chapter.
  const startX = contents.length > 1 ? 440 : 60;
  let x = startX;
  let y = 60;
  // A later row starts to the right of the contents card, so the card's height
  // does not set the height of the first row.
  let rowH = 0;
  list.forEach((chapter, index) => {
    const block = blockOf(chapter);
    const blockW = block.w;
    const blockH = block.h;
    if (x > startX && x + blockW > startX + BOARD_W) {
      x = startX;
      y += rowH + 40;
      rowH = 0;
    }
    const gx = x;
    const gy = y;
    x += blockW + 40;
    rowH = Math.max(rowH, blockH);
    const color = palette[index % palette.length];
    const group = {
      id: make('g'),
      class: 'index',
      title: chapter.title.slice(0, 80),
      text: chapter.sections.length + ' sections',
      subcategory: title,
      parentId: null,
      x: gx,
      y: gy,
      w: 260,
      h: 170,
      color,
      info: chapter.page ? 'Page ' + chapter.page : '',
      order: [],
    };
    notes.push(group);
    chapter.sections.slice(0, MAX_SECTIONS).forEach((section, at) => {
      const col = Math.floor(at / PER_COLUMN);
      const line = at % PER_COLUMN;
      const card = {
        id: make('c'),
        class: 'note',
        title: section.title.slice(0, 80),
        text: section.line || '',
        subcategory: chapter.title.slice(0, 60),
        tags: [],
        parentId: group.id,
        x: gx + GROUP_W + 40 + col * (CARD_W + GAP),
        y: gy + 20 + line * (CARD_H + 22),
        w: CARD_W,
        h: CARD_H,
        color,
        info: section.page ? 'Page ' + section.page : '',
      };
      notes.push(card);
      group.order.push(card.id);
    });
  });
  return {
    id: make('p'),
    name: String(title || 'A book').slice(0, 60),
    parentId: null,
    notes,
    links,
    ink: [],
    frames: [],
  };
}

// The whole step: HTML in, a board out. A count comes back for the message.
export function mapBook({ html, text, blocks, title, newId }) {
  const chapters = Array.isArray(blocks) && blocks.length
    ? chaptersOfBlocks(blocks)
    : html ? chaptersOfBlocks(blocksOfHtml(html)) : chaptersOfText(text, title);
  if (!chapters.length) return { page: null, chapters: 0, cards: 0 };
  const page = pageFromChapters(title, chapters, newId);
  return {
    page,
    chapters: chapters.length,
    cards: page.notes.filter((n) => n.class === 'note' && n.parentId).length,
  };
}

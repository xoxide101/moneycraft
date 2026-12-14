// Syncraft Core: map a book to a board.
//
// A book file comes in as HTML (the CraftWorks reader gives headings as h1, h2
// and h3). This module reads the headings and the first line under each one,
// then builds one group for each chapter and one card for each section. It uses
// no page and no database, so a test can run it alone.

const MAX_CHAPTERS = 12;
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
  const line = stop > 20 && stop < MAX_LINE ? clean.slice(0, stop + 1) : clean.slice(0, MAX_LINE);
  return line.trim();
}

// Headings and paragraphs, in the order the file holds them.
export function blocksOfHtml(html) {
  const out = [];
  const re = /<(h1|h2|h3|h4|p|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
  let match = re.exec(String(html || ''));
  while (match) {
    const text = decode(match[2]);
    if (text) out.push({ tag: match[1].toLowerCase(), text });
    match = re.exec(String(html || ''));
  }
  return out;
}

// A chapter for each h1 (or h2 when the file has no h1). A section for each
// heading under it. The line under a section is its first sentence.
export function chaptersOfBlocks(blocks) {
  const list = Array.isArray(blocks) ? blocks : [];
  const top = list.some((b) => b.tag === 'h1') ? 'h1' : 'h2';
  const under = top === 'h1' ? ['h2', 'h3', 'h4'] : ['h3', 'h4'];
  const chapters = [];
  let chapter = null;
  let section = null;
  for (const block of list) {
    if (block.tag === top) {
      if (chapters.length >= MAX_CHAPTERS) break;
      chapter = { title: block.text, sections: [] };
      chapters.push(chapter);
      section = null;
      continue;
    }
    if (under.includes(block.tag) && chapter) {
      if (chapter.sections.length < MAX_SECTIONS) {
        section = { title: block.text, line: '' };
        chapter.sections.push(section);
      } else {
        section = null;
      }
      continue;
    }
    if (section && !section.line) section.line = firstSentence(block.text);
  }
  // A chapter with no section still gets one card, so the chapter is not lost.
  for (const item of chapters) {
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
  const COL = 760;
  const ROW = 1240;
  const CARD_W = 330;
  const CARD_H = 190;
  const notes = [];
  const links = [];
  (chapters || []).slice(0, MAX_CHAPTERS).forEach((chapter, row) => {
    const gx = 60 + (row % 3) * COL;
    const gy = 60 + Math.floor(row / 3) * ROW;
    const color = palette[row % palette.length];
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
      info: '',
      order: [],
    };
    notes.push(group);
    chapter.sections.slice(0, MAX_SECTIONS).forEach((section, at) => {
      const col = Math.floor(at / 5);
      const line = at % 5;
      const card = {
        id: make('c'),
        class: 'note',
        title: section.title.slice(0, 80),
        text: section.line || '',
        subcategory: chapter.title.slice(0, 60),
        tags: [],
        parentId: group.id,
        x: gx + 300 + col * (CARD_W + 24),
        y: gy + 20 + line * (CARD_H + 22),
        w: CARD_W,
        h: CARD_H,
        color,
        info: '',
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
export function mapBook({ html, text, title, newId }) {
  const chapters = html ? chaptersOfBlocks(blocksOfHtml(html)) : chaptersOfText(text, title);
  if (!chapters.length) return { page: null, chapters: 0, cards: 0 };
  const page = pageFromChapters(title, chapters, newId);
  return {
    page,
    chapters: chapters.length,
    cards: page.notes.filter((n) => n.class === 'note').length,
  };
}

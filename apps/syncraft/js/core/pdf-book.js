// Syncraft Core: read a PDF file as headings and paragraphs. A book, a report,
// a manual and a set of notes all give the map the same shape.
//
// A PDF is a page of shapes, not a document with a tree. Two ways give the
// chapters back:
//
//   1. The bookmarks of the file (the outline). Most books made for reading have
//      them, and they hold the chapter titles.
//   2. No bookmarks: the biggest line on each page is taken as the heading of
//      that page, and the rest of the page is the line under it.
//
// The work runs in the page with pdf.js (js/vendor/pdf.min.js, Apache 2.0). The
// answer is the same shape the book map reads: {tag, text} blocks.

const MAX_PAGES = 400;

let loaded = false;

function lib() {
  if (typeof window === 'undefined') return null;
  const found = window.pdfjsLib;
  if (!found) return null;
  if (!loaded) {
    loaded = true;
    try {
      found.GlobalWorkerOptions.workerSrc = new URL('./js/vendor/pdf.worker.min.js?v=1', window.location.href).href;
    } catch (e) {
      /* the default worker path is used */
    }
  }
  return found;
}

function rowsOfPage(content) {
  const rows = new Map();
  for (const item of (content.items || [])) {
    const text = String(item.str || '').trim();
    if (!text) continue;
    const y = Math.round((item.transform && item.transform[5]) || 0);
    const size = Math.abs(Math.round((item.transform && item.transform[3]) || item.transform?.[0] || 0));
    const row = rows.get(y) || { size: 0, text: '' };
    row.size = Math.max(row.size, size);
    row.text = row.text ? row.text + ' ' + text : text;
    rows.set(y, row);
  }
  return [...rows.entries()]
    .map(([y, row]) => ({ y, size: row.size, text: row.text.replace(/\s+/g, ' ').trim() }))
    .filter((row) => row.text)
    .sort((a, b) => b.y - a.y); // reading order: the top line first
}

// The bookmarks, as blocks. A deep bookmark becomes a smaller heading.
function blocksOfOutline(items, depth = 1, out = []) {
  for (const item of (items || [])) {
    const text = String(item.title || '').replace(/\s+/g, ' ').trim();
    if (text) out.push({ tag: 'h' + Math.min(3, depth), text });
    if (Array.isArray(item.items) && item.items.length) blocksOfOutline(item.items, depth + 1, out);
  }
  return out;
}

// The page a bookmark points at.
async function pageOfBookmark(doc, dest) {
  try {
    let target = dest;
    if (typeof target === 'string') target = await doc.getDestination(target);
    if (!Array.isArray(target) || !target.length) return 0;
    const first = target[0];
    if (typeof first === 'number') return first + 1;
    if (first && typeof first === 'object') return (await doc.getPageIndex(first)) + 1;
  } catch (e) {
    /* a bookmark with no page still gives a title */
  }
  return 0;
}

// The line under a heading on its page: the rows after the heading row.
function lineAfterHeading(rows, title) {
  const wanted = String(title || '').toLowerCase().replace(/\s+/g, ' ').trim();
  let at = rows.findIndex((row) => row.text.toLowerCase().replace(/\s+/g, ' ').startsWith(wanted));
  if (at < 0) at = rows.findIndex((row) => wanted && row.text.toLowerCase().includes(wanted));
  const from = at >= 0 ? at + 1 : 0;
  const text = rows.slice(from, from + 6).map((row) => row.text).join(' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, 300);
}

export async function readPdf(file, opts = {}) {
  const pdfjs = lib();
  if (!pdfjs) return null;
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const info = await doc.getMetadata().catch(() => null);
  const title = String((info && info.info && info.info.Title) || '').trim();
  const outline = await doc.getOutline().catch(() => null);
  // With bookmarks, the titles come from the file and each one keeps its page.
  // The line under each heading comes from that page, so a bookmarked book is
  // not a list of bare titles.
  let blocks = [];
  if (outline && outline.length >= 2) {
    const rowsByPage = new Map();
    const rowsFor = async (number) => {
      if (!number) return [];
      if (!rowsByPage.has(number)) {
        const page = await doc.getPage(number);
        rowsByPage.set(number, rowsOfPage(await page.getTextContent()));
      }
      return rowsByPage.get(number);
    };
    const walk = async (items, depth) => {
      for (const item of items) {
        const text = String(item.title || '').replace(/\s+/g, ' ').trim();
        const page = await pageOfBookmark(doc, item.dest);
        if (text) blocks.push({ tag: 'h' + Math.min(3, depth), text, page });
        if (text && page) {
          const line = lineAfterHeading(await rowsFor(page), text);
          if (line) blocks.push({ tag: 'p', text: line, page });
        }
        if (Array.isArray(item.items) && item.items.length) await walk(item.items, depth + 1);
      }
    };
    await walk(outline, 1);
  }
  // One bookmark is a table of contents page, not a chapter list.
  if (blocks.length < 2) blocks = [];
  if (!blocks.length) {
    const limit = Math.min(doc.numPages, Number(opts.maxPages) || MAX_PAGES);
    const pages = [];
    for (let number = 1; number <= limit; number += 1) {
      const page = await doc.getPage(number);
      pages.push(rowsOfPage(await page.getTextContent()));
    }
    // A scan has no text in any page: one group with a card for each page, so the
    // board still says what the file holds and where each page sits.
    const letters = pages.reduce((sum, rows) => sum + rows.reduce((n, row) => n + row.text.length, 0), 0);
    if (letters < 20) {
      blocks.push({ tag: 'h2', text: 'Picture pages' });
      pages.forEach((rows, at) => {
        if (at >= 15) return;
        blocks.push({ tag: 'h3', text: 'Page ' + (at + 1), page: at + 1 });
        blocks.push({ tag: 'p', text: 'A picture page: no text to read.', page: at + 1 });
      });
      pages.length = 0;
      return { title, blocks, pages: doc.numPages, outline: false };
    }
    // The body size is the size most lines use. A bigger line is a heading.
    const counts = new Map();
    for (const rows of pages) for (const row of rows) counts.set(row.size, (counts.get(row.size) || 0) + 1);
    const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const body = common ? common[0] : 0;
    // The size of a heading says its level: the biggest size in the file is the
    // title, the next size a chapter, and the next a section. A heading is a
    // short line at least 5 percent bigger than the body text, so a small text
    // size still has its levels.
    const isHeading = (row) => row.size >= body * 1.05 && row.text.length <= 90;
    const sizes = new Set();
    for (const rows of pages) for (const row of rows) if (isHeading(row)) sizes.add(row.size);
    const levels = [...sizes].sort((a, b) => b - a);
    for (const [at, pageRows] of pages.entries()) {
      const number = at + 1;
      const rows = pageRows;
      let para = [];
      const flush = () => {
        if (!para.length) return;
        blocks.push({ tag: 'p', text: para.join(' ').slice(0, 800), page: number });
        para = [];
      };
      for (const row of rows) {
        if (!isHeading(row)) {
          para.push(row.text);
          continue;
        }
        flush();
        const level = Math.min(3, levels.indexOf(row.size) + 1);
        blocks.push({ tag: 'h' + Math.max(1, level), text: row.text, page: number });
      }
      flush();
    }
  }
  return { title, blocks, pages: doc.numPages, outline: Boolean(outline && outline.length) };
}

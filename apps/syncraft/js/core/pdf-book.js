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

export async function readPdf(file, opts = {}) {
  const pdfjs = lib();
  if (!pdfjs) return null;
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const info = await doc.getMetadata().catch(() => null);
  const title = String((info && info.info && info.info.Title) || '').trim();
  const outline = await doc.getOutline().catch(() => null);
  let blocks = outline && outline.length ? blocksOfOutline(outline) : [];
  // One bookmark is a table of contents page, not a chapter list.
  if (blocks.length < 2) blocks = [];
  if (!blocks.length) {
    const limit = Math.min(doc.numPages, Number(opts.maxPages) || MAX_PAGES);
    const pages = [];
    for (let number = 1; number <= limit; number += 1) {
      const page = await doc.getPage(number);
      pages.push(rowsOfPage(await page.getTextContent()));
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
    for (const rows of pages) {
      let para = [];
      const flush = () => {
        if (!para.length) return;
        blocks.push({ tag: 'p', text: para.join(' ').slice(0, 800) });
        para = [];
      };
      for (const row of rows) {
        if (!isHeading(row)) {
          para.push(row.text);
          continue;
        }
        flush();
        const level = Math.min(3, levels.indexOf(row.size) + 1);
        blocks.push({ tag: 'h' + Math.max(1, level), text: row.text });
      }
      flush();
    }
  }
  return { title, blocks, pages: doc.numPages, outline: Boolean(outline && outline.length) };
}

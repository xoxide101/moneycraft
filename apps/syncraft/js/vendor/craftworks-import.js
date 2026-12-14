/* CraftWorks Standalone File Readers — v1 API (js/craftworks-import.js)
   Zero dependencies, zero CW/app state, zero DOM mutations.
   Safe to drop standalone into SynCraft (js/vendor/craftworks-import.js) or any Craft app.
   Exports:
     window.CraftWorksImport = { v: 1, read(file, opts), formats, unzip, cleanHtml, ... }
   Zip bomb limits: max 2,000 entries, 50 MB per entry, 200 MB total unpacked. */
(function (root) {
  'use strict';

  const MAX_ZIP_ENTRIES = 2000;
  const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 200 * 1024 * 1024;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* --- 1. Standalone HTML Sanitizer (allowlist-based, safe in browser & Node) --- */
  const SAFE_TAGS = new Set([
    'P', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'UL', 'OL', 'LI', 'DL', 'DT', 'DD',
    'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION', 'COLGROUP', 'COL',
    'A', 'IMG', 'SPAN', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER',
    'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'INS', 'SUB', 'SUP',
    'CODE', 'PRE', 'BLOCKQUOTE', 'MARK', 'FIGURE', 'FIGCAPTION', 'SMALL',
  ]);
  const DROP_WITH_CONTENT = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'APPLET', 'FORM', 'INPUT',
    'BUTTON', 'TEXTAREA', 'SELECT', 'META', 'LINK', 'BASE', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT',
  ]);
  const SAFE_URL = /^(?:https?:|mailto:|tel:|#|\/|\.\/|\.\.\/|blob:|data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,)/i;

  function cleanHtml(rawHtml) {
    const input = String(rawHtml || '');
    if (!input) return '';
    if (typeof DOMParser === 'undefined') {
      return input
        .replace(/<(script|style|iframe|object|embed|form|svg|math|template|noscript)[\s\S]*?<\/\1>/gi, '')
        .replace(/<(script|style|iframe|object|embed|link|meta|base|input|button)[^>]*>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(href|src)\s*=\s*["']?\s*(?:javascript|vbscript|data:image\/svg\+xml|data:text\/html)[^"'\s>]*/gi, '$1="#"')
        .replace(/style\s*=\s*(?:"[^"]*(?:url\s*\(|expression\s*\(|@import)[^"]*"|'[^']*(?:url\s*\(|expression\s*\(|@import)[^']*')/gi, '');
    }
    const doc = new DOMParser().parseFromString(input, 'text/html');
    const walk = (parent) => {
      for (const ch of [...parent.childNodes]) {
        if (ch.nodeType === 8) { ch.remove(); continue; }
        if (ch.nodeType !== 1) continue;
        const tag = (ch.tagName || '').toUpperCase();
        if (DROP_WITH_CONTENT.has(tag)) { ch.remove(); continue; }
        if (!SAFE_TAGS.has(tag)) {
          walk(ch);
          while (ch.firstChild) parent.insertBefore(ch.firstChild, ch);
          ch.remove();
          continue;
        }
        for (const a of [...ch.attributes]) {
          const name = a.name.toLowerCase();
          const val = (a.value || '').trim();
          if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset') {
            ch.removeAttribute(a.name);
            continue;
          }
          if (name === 'href' || name === 'src') {
            const norm = val.replace(/[\u0000-\u0020]+/g, '');
            if (!norm || !SAFE_URL.test(norm)) ch.removeAttribute(a.name);
          } else if (name === 'style') {
            if (/url\s*\(|expression\s*\(|@import|behavior\s*:/i.test(val)) ch.removeAttribute(a.name);
          } else if (!['colspan', 'rowspan', 'alt', 'title', 'align', 'class', 'id', 'data-pin'].includes(name)) {
            ch.removeAttribute(a.name);
          }
        }
        walk(ch);
      }
    };
    walk(doc.body);
    return doc.body.innerHTML;
  }

  function htmlToPlainText(html) {
    return String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /* --- 2. Unified Bomb-Safe Pure-JS ZIP Reader (Stored=0 & Deflate=8) --- */
  async function inflateWithLimit(rawSlice, maxBytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Browser/runtime lacks DecompressionStream');
    const ds = new DecompressionStream('deflate-raw');
    const reader = new Blob([rawSlice]).stream().pipeThrough(ds).getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new Error(`Zip entry exceeded ${Math.round(maxBytes / (1024 * 1024))} MB safety limit`);
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
  }

  async function unzip(buf, pick) {
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const dec = new TextDecoder('utf-8');
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Invalid ZIP archive');
    const count = view.getUint16(eocd + 10, true);
    if (count > MAX_ZIP_ENTRIES) throw new Error(`ZIP has ${count} entries (limit is ${MAX_ZIP_ENTRIES})`);

    let ptr = view.getUint32(eocd + 16, true);
    let totalUnpacked = 0;
    const runningTotal = { bytes: 0 };
    const map = new Map();

    for (let i = 0; i < count; i++) {
      if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const uncompSize = view.getUint32(ptr + 24, true);
      const nLen = view.getUint16(ptr + 28, true);
      const eLen = view.getUint16(ptr + 30, true);
      const cLen = view.getUint16(ptr + 32, true);
      const localOff = view.getUint32(ptr + 42, true);
      const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nLen));
      ptr += 46 + nLen + eLen + cLen;

      if (name.endsWith('/')) continue;
      if (typeof pick === 'function' && !pick(name)) continue;
      if (uncompSize > MAX_ENTRY_BYTES) throw new Error(`Entry "${name}" exceeds 50 MB limit`);
      totalUnpacked += uncompSize;
      if (totalUnpacked > MAX_TOTAL_BYTES) throw new Error('ZIP unpacked size exceeds 200 MB safety limit');

      if (localOff + 30 > bytes.length) continue;
      const ln = view.getUint16(localOff + 26, true);
      const le = view.getUint16(localOff + 28, true);
      const start = localOff + 30 + ln + le;
      const slice = bytes.subarray(start, Math.min(bytes.length, start + compSize));

      let cachedBytes = null;
      map.set(name, {
        name,
        uncompSize,
        async bytes() {
          if (cachedBytes) return cachedBytes;
          if (method === 0) {
            if (slice.byteLength > MAX_ENTRY_BYTES) throw new Error(`Entry "${name}" exceeds 50 MB limit`);
            cachedBytes = slice;
          } else if (method === 8) {
            const rem = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_BYTES - runningTotal.bytes);
            cachedBytes = await inflateWithLimit(slice, rem);
          } else {
            throw new Error('Unsupported ZIP compression method: ' + method);
          }
          runningTotal.bytes += cachedBytes.byteLength;
          return cachedBytes;
        },
        async text() { return dec.decode(await this.bytes()); },
      });
    }
    return map;
  }

  /* --- 3. RTF -> Clean HTML --- */
  function rtfToHtml(rtf) {
    if (typeof root !== 'undefined' && root.CraftDocs && typeof root.CraftDocs.rtfToHtml === 'function') {
      return cleanHtml(root.CraftDocs.rtfToHtml(rtf));
    }
    const src = String(rtf || '');
    const skipGroups = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'mmathPr', 'themedata', 'colorschememapping', 'latentstyles', 'datastore']);
    const stack = [{ b: false, i: false, u: false, skip: false }];
    let cur = stack[0], out = '', para = '';
    const flushPara = () => {
      const cleaned = para.replace(/<\/strong><strong>/g, '').replace(/<\/em><em>/g, '').replace(/<\/u><u>/g, '').trim();
      out += cleaned ? `<p>${cleaned}</p>` : '<p>&nbsp;</p>';
      para = '';
    };
    const wrapRun = (txt) => {
      let s = esc(txt);
      if (cur.b) s = `<strong>${s}</strong>`;
      if (cur.i) s = `<em>${s}</em>`;
      if (cur.u) s = `<u>${s}</u>`;
      return s;
    };
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '{') {
        const next = Object.assign({}, cur); stack.push(next); cur = next;
        if (src[i + 1] === '\\' && src[i + 2] === '*') { cur.skip = true; i += 3; continue; }
        i++;
      } else if (ch === '}') {
        if (stack.length > 1) stack.pop();
        cur = stack[stack.length - 1]; i++;
      } else if (ch === '\\') {
        i++; if (i >= src.length) break;
        const c2 = src[i];
        if (c2 === '\\' || c2 === '{' || c2 === '}') { if (!cur.skip) para += wrapRun(c2); i++; }
        else if (c2 === "'") {
          const code = parseInt(src.slice(i + 1, i + 3), 16);
          if (!cur.skip && !Number.isNaN(code)) {
            const cp = { 0x85: '…', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0xA0: ' ' };
            para += wrapRun(cp[code] || String.fromCharCode(code));
          }
          i += 3;
        } else if (c2 === '~') { if (!cur.skip) para += '&nbsp;'; i++; }
        else if (c2 === '\r' || c2 === '\n') { if (!cur.skip) flushPara(); i++; }
        else if (/[a-zA-Z]/.test(c2)) {
          let word = '', numStr = '';
          while (i < src.length && /[a-zA-Z]/.test(src[i])) word += src[i++];
          if (src[i] === '-') numStr += src[i++];
          while (i < src.length && /[0-9]/.test(src[i])) numStr += src[i++];
          if (src[i] === ' ') i++;
          const num = numStr !== '' ? Number(numStr) : null;
          if (skipGroups.has(word)) { cur.skip = true; continue; }
          if (cur.skip) continue;
          if (word === 'par') flushPara();
          else if (word === 'line') para += '<br>';
          else if (word === 'tab') para += '&emsp;';
          else if (word === 'b') cur.b = num !== 0;
          else if (word === 'i') cur.i = num !== 0;
          else if (word === 'ul') cur.u = num !== 0;
          else if (word === 'ulnone') cur.u = false;
          else if (word === 'plain') { cur.b = false; cur.i = false; cur.u = false; }
          else if (word === 'u' && num != null) {
            para += wrapRun(String.fromCharCode(num < 0 ? num + 65536 : num));
            if (src[i] === '?') i++;
          }
        } else i++;
      } else if (ch === '\r' || ch === '\n') i++;
      else { if (!cur.skip) para += wrapRun(ch); i++; }
    }
    if (para.trim()) flushPara();
    return cleanHtml(out || '<p>(Empty RTF)</p>');
  }

  /* --- 4. Windows Write (.wri) & Legacy Binary Recovery (.doc/.wps/.wpd/.xls/.ppt) --- */
  function parseWri(buf) {
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    if (bytes.length > 128) {
      const ident = view.getUint16(0, true);
      if (ident === 0xBE31 || ident === 0xBE32) {
        const fcMac = Math.min(bytes.length, view.getUint32(0x0E, true));
        if (fcMac > 128) {
          let raw = '';
          for (let i = 128; i < fcMac; i++) {
            const b = bytes[i];
            if (b === 0x0D) raw += '\n';
            else if (b === 0x0A) continue;
            else if (b === 0x09 || b >= 0x20) raw += String.fromCharCode(b);
          }
          return raw.trim();
        }
      }
    }
    return extractLegacyBinaryText(buf);
  }

  function extractLegacyBinaryText(buf) {
    const bytes = new Uint8Array(buf);
    const u16 = [], asc = [];
    let c16 = '', cA = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = bytes[i] | (bytes[i + 1] << 8);
      if (code === 0x0D || code === 0x0A || code === 0x09 || (code >= 0x20 && code <= 0x7E) || (code >= 0xA0 && code <= 0x024F)) {
        c16 += code === 0x0D ? '\n' : String.fromCharCode(code);
      } else { if (c16.trim().length >= 16) u16.push(c16.trim()); c16 = ''; }
    }
    if (c16.trim().length >= 16) u16.push(c16.trim());
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x0D || b === 0x0A || b === 0x09 || (b >= 0x20 && b <= 0x7E)) {
        cA += b === 0x0D ? '\n' : String.fromCharCode(b);
      } else {
        if (cA.trim().length >= 16 && !/^(Root Entry|WordDocument|1Table|0Table|SummaryInformation|Microsoft|Normal\.dot)/i.test(cA.trim())) asc.push(cA.trim());
        cA = '';
      }
    }
    if (cA.trim().length >= 16) asc.push(cA.trim());
    const t16 = u16.join('\n\n'), tA = asc.join('\n\n');
    return (t16.length >= tA.length * 0.6 && t16.length > 20) ? t16 : (tA || t16 || '');
  }

  /* --- 5. XML Helper (works in browser DOMParser AND string-based fallback in Node!) --- */
  function extractXmlTagText(xmlStr, tagName) {
    const out = [];
    const rx = new RegExp(`<(?:[a-z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${tagName}>`, 'gi');
    let m;
    while ((m = rx.exec(xmlStr))) {
      const inner = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();
      if (inner) out.push(inner);
    }
    return out;
  }

  async function parseDocx(buf) {
    const files = await unzip(buf, (n) => n === 'word/document.xml' || n.startsWith('word/media/'));
    if (!files.has('word/document.xml')) throw new Error('word/document.xml not found');
    const xmlStr = await files.get('word/document.xml').text();
    let html = '';
    if (typeof DOMParser !== 'undefined') {
      const xml = new DOMParser().parseFromString(xmlStr, 'application/xml');
      const body = xml.getElementsByTagNameNS('*', 'body')[0] || xml.documentElement;
      const renderP = (p) => {
        const pStyle = p.getElementsByTagNameNS('*', 'pStyle')[0];
        const st = pStyle ? (pStyle.getAttribute('w:val') || pStyle.getAttribute('val') || '').toLowerCase() : '';
        let inner = '';
        for (const r of p.getElementsByTagNameNS('*', 'r')) {
          const rPr = r.getElementsByTagNameNS('*', 'rPr')[0];
          const b = rPr && rPr.getElementsByTagNameNS('*', 'b').length > 0;
          const it = rPr && rPr.getElementsByTagNameNS('*', 'i').length > 0;
          const u = rPr && rPr.getElementsByTagNameNS('*', 'u').length > 0;
          let t = '';
          for (const ch of r.childNodes) {
            const ln = ch.localName || ch.nodeName;
            if (ln === 't') t += esc(ch.textContent || '');
            else if (ln === 'br') t += '<br>';
            else if (ln === 'tab') t += '&emsp;';
          }
          if (!t) continue;
          if (b) t = `<strong>${t}</strong>`;
          if (it) t = `<em>${t}</em>`;
          if (u) t = `<u>${t}</u>`;
          inner += t;
        }
        if (!inner.trim()) return '<p>&nbsp;</p>';
        if (st.includes('heading1') || st === 'title') return `<h1>${inner}</h1>`;
        if (st.includes('heading2') || st === 'subtitle') return `<h2>${inner}</h2>`;
        if (st.includes('heading3')) return `<h3>${inner}</h3>`;
        return `<p>${inner}</p>`;
      };
      for (const node of body.childNodes) {
        const ln = node.localName || node.nodeName;
        if (ln === 'p') html += renderP(node);
        else if (ln === 'tbl') {
          html += '<table>';
          for (const tr of node.getElementsByTagNameNS('*', 'tr')) {
            html += '<tr>';
            for (const tc of tr.getElementsByTagNameNS('*', 'tc')) {
              let ch = '';
              for (const p of tc.getElementsByTagNameNS('*', 'p')) ch += renderP(p);
              html += `<td>${ch}</td>`;
            }
            html += '</tr>';
          }
          html += '</table>';
        }
      }
    } else {
      html = extractXmlTagText(xmlStr, 'p').map((t) => `<p>${esc(t)}</p>`).join('');
    }
    return { html: cleanHtml(html || '<p>(Empty DOCX)</p>'), rawSource: xmlStr };
  }

  async function parseXlsx(buf) {
    const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(n));
    const shared = [];
    if (files.has('xl/sharedStrings.xml')) {
      const ssStr = await files.get('xl/sharedStrings.xml').text();
      if (typeof DOMParser !== 'undefined') {
        const xml = new DOMParser().parseFromString(ssStr, 'application/xml');
        for (const si of xml.getElementsByTagNameNS('*', 'si')) shared.push(si.textContent || '');
      } else {
        shared.push(...extractXmlTagText(ssStr, 'si'));
      }
    }
    let sheetKey = 'xl/worksheets/sheet1.xml';
    if (!files.has(sheetKey)) {
      for (const k of files.keys()) if (k.startsWith('xl/worksheets/sheet')) { sheetKey = k; break; }
    }
    if (!files.has(sheetKey)) throw new Error('No worksheet in .xlsx');
    const xmlStr = await files.get(sheetKey).text();
    const cells = {};
    if (typeof DOMParser !== 'undefined') {
      const xml = new DOMParser().parseFromString(xmlStr, 'application/xml');
      for (const c of xml.getElementsByTagNameNS('*', 'c')) {
        const ref = c.getAttribute('r'), t = c.getAttribute('t');
        const fEl = c.getElementsByTagNameNS('*', 'f')[0];
        const vEl = c.getElementsByTagNameNS('*', 'v')[0];
        const isEl = c.getElementsByTagNameNS('*', 'is')[0];
        if (!ref) continue;
        if (fEl && fEl.textContent) cells[ref] = '=' + fEl.textContent;
        else if (t === 's' && vEl) cells[ref] = shared[Number(vEl.textContent)] ?? '';
        else if (t === 'inlineStr' && isEl) cells[ref] = isEl.textContent || '';
        else if (vEl) cells[ref] = vEl.textContent || '';
      }
    } else {
      const rx = /<c\s+[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/gi;
      let m;
      while ((m = rx.exec(xmlStr))) {
        const ref = m[1], attrs = m[2], body = m[3];
        const t = /t="([^"]+)"/.exec(attrs)?.[1] || '';
        const f = /<f[^>]*>([\s\S]*?)<\/f>/.exec(body)?.[1];
        const v = /<v[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (f) cells[ref] = '=' + f;
        else if (t === 's' && v != null) cells[ref] = shared[Number(v)] ?? '';
        else if (v != null) cells[ref] = v;
      }
    }
    return { cells, rawSource: xmlStr };
  }

  async function parsePptx(buf) {
    const files = await unzip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n));
    const keys = [...files.keys()].sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const slides = [], rawParts = [];
    for (const k of keys) {
      const xmlStr = await files.get(k).text();
      rawParts.push(`<!-- ${k} -->\n` + xmlStr);
      let paras = typeof DOMParser !== 'undefined'
        ? [...new DOMParser().parseFromString(xmlStr, 'application/xml').getElementsByTagNameNS('*', 'p')].map((p) => (p.textContent || '').trim()).filter(Boolean)
        : extractXmlTagText(xmlStr, 'p');
      if (!paras.length) paras = extractXmlTagText(xmlStr, 't');
      const title = paras[0] || `Slide ${slides.length + 1}`;
      const sub = paras.length > 2 ? paras[1] : '';
      const bodyLines = paras.slice(paras.length > 2 ? 2 : 1);
      slides.push({
        title,
        subtitle: sub,
        body: bodyLines.map((x) => '• ' + x).join('\n'),
        html: cleanHtml(`<h1>${esc(title)}</h1>${sub ? `<h2>${esc(sub)}</h2>` : ''}${bodyLines.length ? `<ul>${bodyLines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`),
        notes: '',
      });
    }
    return { slides: slides.length ? slides : [{ title: 'Empty PPTX', subtitle: '', body: '', html: '', notes: '' }], rawSource: rawParts.join('\n\n') };
  }

  function parseOdfTextXml(xmlStr) {
    let html = '';
    if (typeof DOMParser !== 'undefined') {
      const xml = new DOMParser().parseFromString(xmlStr, 'application/xml');
      const body = xml.getElementsByTagNameNS('*', 'text')[0] || xml.documentElement;
      for (const node of body.childNodes) {
        const ln = node.localName || node.nodeName;
        const txt = (node.textContent || '').trim();
        if (ln === 'h' && txt) html += `<h2>${esc(txt)}</h2>`;
        else if (ln === 'p') html += txt ? `<p>${esc(txt)}</p>` : '<p>&nbsp;</p>';
      }
    } else {
      const hs = extractXmlTagText(xmlStr, 'h').map((t) => `<h2>${esc(t)}</h2>`);
      const ps = extractXmlTagText(xmlStr, 'p').map((t) => `<p>${esc(t)}</p>`);
      html = hs.concat(ps).join('');
    }
    return { html: cleanHtml(html || '<p>(Empty OpenDocument)</p>'), rawSource: xmlStr };
  }

  function parseOdfSheetXml(xmlStr) {
    const cells = {};
    if (typeof DOMParser !== 'undefined') {
      const xml = new DOMParser().parseFromString(xmlStr, 'application/xml');
      const table = xml.getElementsByTagNameNS('*', 'table')[0];
      if (table) {
        let r = 0;
        for (const tr of table.getElementsByTagNameNS('*', 'table-row')) {
          let c = 0;
          for (const tc of tr.getElementsByTagNameNS('*', 'table-cell')) {
            const rep = Math.min(26, Number(tc.getAttribute('table:number-columns-repeated') || tc.getAttribute('number-columns-repeated') || 1));
            const val = (tc.getAttribute('office:value') || tc.textContent || '').trim();
            if (val !== '') cells[String.fromCharCode(65 + (c % 26)) + (r + 1)] = val;
            c += rep; if (c >= 26) break;
          }
          r++; if (r >= 200) break;
        }
      }
    } else {
      const rowRx = /<table:table-row[^>]*>([\s\S]*?)<\/table:table-row>/gi;
      let rm, r = 0;
      while ((rm = rowRx.exec(xmlStr)) && r < 200) {
        const cellRx = /<table:table-cell([^>]*)>([\s\S]*?)<\/table:table-cell>/gi;
        let cm, c = 0;
        while ((cm = cellRx.exec(rm[1])) && c < 26) {
          const rep = Math.min(26, Number(/number-columns-repeated="(\d+)"/.exec(cm[1])?.[1] || 1));
          const val = (/office:value="([^"]+)"/.exec(cm[1])?.[1] || cm[2].replace(/<[^>]+>/g, '')).trim();
          if (val !== '') cells[String.fromCharCode(65 + c) + (r + 1)] = val;
          c += rep;
        }
        r++;
      }
    }
    return { cells, rawSource: xmlStr };
  }

  function parseOdfPresXml(xmlStr) {
    const slides = [];
    if (typeof DOMParser !== 'undefined') {
      const xml = new DOMParser().parseFromString(xmlStr, 'application/xml');
      for (const pg of xml.getElementsByTagNameNS('*', 'page')) {
        const paras = [...pg.getElementsByTagNameNS('*', 'p')].map((p) => (p.textContent || '').trim()).filter(Boolean);
        const title = paras[0] || `Slide ${slides.length + 1}`;
        const bodyLines = paras.slice(1);
        slides.push({ title, subtitle: '', body: bodyLines.map((x) => '• ' + x).join('\n'), html: cleanHtml(`<h1>${esc(title)}</h1>${bodyLines.map((x) => `<p>${esc(x)}</p>`).join('')}`), notes: '' });
      }
    } else {
      const paras = extractXmlTagText(xmlStr, 'p');
      if (paras.length) slides.push({ title: paras[0], subtitle: '', body: paras.slice(1).join('\n'), html: cleanHtml(paras.map((x) => `<p>${esc(x)}</p>`).join('')), notes: '' });
    }
    return { slides: slides.length ? slides : [{ title: 'Empty Presentation', subtitle: '', body: '', html: '', notes: '' }], rawSource: xmlStr };
  }

  async function parseEpubToHtml(buf) {
    const files = await unzip(buf, (n) => n === 'META-INF/container.xml' || /\.(opf|x?html?|ncx)$/i.test(n));
    let opfPath = '';
    if (files.has('META-INF/container.xml')) {
      const cXml = await files.get('META-INF/container.xml').text();
      opfPath = /full-path="([^"]+)"/i.exec(cXml)?.[1] || '';
    }
    if (!opfPath) for (const k of files.keys()) if (k.endsWith('.opf')) { opfPath = k; break; }
    let htmlParts = [], rawParts = [];
    if (opfPath && files.has(opfPath)) {
      const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
      const opf = await files.get(opfPath).text();
      rawParts.push(opf);
      const itemMap = new Map();
      const imRx = /<item\s+[^>]*>/gi;
      let m;
      while ((m = imRx.exec(opf))) {
        const id = /id="([^"]+)"/.exec(m[0])?.[1];
        const href = /href="([^"]+)"/.exec(m[0])?.[1];
        if (id && href) itemMap.set(id, opfDir + href);
      }
      const spRx = /<itemref\s+[^>]*idref="([^"]+)"/gi;
      let sm;
      while ((sm = spRx.exec(opf))) {
        const path = itemMap.get(sm[1]);
        if (path && files.has(path)) {
          const chHtml = await files.get(path).text();
          const b = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(chHtml);
          htmlParts.push(cleanHtml(b ? b[1] : chHtml));
        }
      }
    }
    return { html: htmlParts.join('<hr>') || '<p>(Empty EPUB)</p>', rawSource: rawParts.join('\n') };
  }

  function parseDelimited(text, sep) {
    const cells = {};
    String(text || '').split(/\r?\n/).forEach((ln, r) => {
      if (!ln.trim() || r >= 200) return;
      ln.split(sep).forEach((val, c) => {
        const clean = val.replace(/^"|"$/g, '').trim();
        if (clean !== '' && c < 26) cells[String.fromCharCode(65 + c) + (r + 1)] = clean;
      });
    });
    return cells;
  }

  function parseSylk(text) {
    const cells = {};
    let curR = 1, curC = 1;
    String(text || '').split(/\r?\n/).forEach((line) => {
      if (!line.startsWith('C;')) return;
      let val = null;
      line.split(';').forEach((p) => {
        if (p.startsWith('Y')) curR = Number(p.slice(1)) || curR;
        else if (p.startsWith('X')) curC = Number(p.slice(1)) || curC;
        else if (p.startsWith('K')) val = p.slice(1).replace(/^"|"$/g, '');
      });
      if (val !== null && curC >= 1 && curC <= 26 && curR >= 1 && curR <= 200) cells[String.fromCharCode(64 + curC) + curR] = val;
    });
    return cells;
  }

  function parseDif(text) {
    const cells = {};
    const lines = String(text || '').split(/\r?\n/);
    let inData = false, r = 0, c = 0;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim();
      if (ln === 'DATA') { inData = true; i += 2; continue; }
      if (!inData) continue;
      if (ln === '-1,0') {
        const next = (lines[++i] || '').trim();
        if (next === 'BOT') { r++; c = 0; } else if (next === 'EOD') break;
      } else if (/^[01],/.test(ln)) {
        const [t, num] = ln.split(',');
        const strVal = (lines[++i] || '').trim().replace(/^"|"$/g, '');
        const val = t === '0' ? (num || '').trim() : strVal;
        if (r >= 1 && c < 26 && val !== '' && val !== 'V') cells[String.fromCharCode(65 + c) + r] = val;
        c++;
      }
    }
    return cells;
  }

  function parseMhtml(raw) {
    const m = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(raw);
    return cleanHtml((m ? m[1] : raw).replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
  }

  function plainToHtml(txt) {
    return String(txt || '').split(/\r?\n\r?\n+/).map((p) => `<p>${esc(p).replace(/\r?\n/g, '<br>')}</p>`).join('') || '<p></p>';
  }

  function mdToHtml(md) {
    const lines = String(md || '').split(/\r?\n/);
    let html = '', inUl = false;
    lines.forEach((raw) => {
      let line = esc(raw).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/`([^`]+)`/g, '<code>$1</code>');
      if (/^###\s+/.test(raw)) { if (inUl) { html += '</ul>'; inUl = false; } html += `<h3>${line.replace(/^###\s+/, '')}</h3>`; }
      else if (/^##\s+/.test(raw)) { if (inUl) { html += '</ul>'; inUl = false; } html += `<h2>${line.replace(/^##\s+/, '')}</h2>`; }
      else if (/^#\s+/.test(raw)) { if (inUl) { html += '</ul>'; inUl = false; } html += `<h1>${line.replace(/^#\s+/, '')}</h1>`; }
      else if (/^\s*[-*]\s+/.test(raw)) { if (!inUl) { html += '<ul>'; inUl = true; } html += `<li>${line.replace(/^\s*[-*]\s+/, '')}</li>`; }
      else { if (inUl) { html += '</ul>'; inUl = false; } html += line.trim() ? `<p>${line}</p>` : ''; }
    });
    if (inUl) html += '</ul>';
    return cleanHtml(html || '<p></p>');
  }

  /* --- 6. Comic Book ZIP (.cbz), Saved Email (.eml), vCard (.vcf), iCalendar (.ics) --- */
  function naturalCompare(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }

  function mimeFromExt(name) {
    const ext = (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || ['', ''])[1];
    return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[ext] || 'application/octet-stream';
  }

  async function parseCbz(buf) {
    const files = await unzip(buf, (n) => !n.startsWith('__MACOSX/') && (/\.(jpe?g|png|webp|gif|bmp)$/i.test(n) || /(^|\/)ComicInfo\.xml$/i.test(n)));
    let meta = {};
    let rawSource = '';
    for (const [k, entry] of files.entries()) {
      if (/(^|\/)ComicInfo\.xml$/i.test(k)) {
        rawSource = await entry.text();
        ['Title', 'Series', 'Number', 'Writer', 'Publisher', 'Summary'].forEach((tag) => {
          const vals = extractXmlTagText(rawSource, tag);
          if (vals.length) meta[tag.toLowerCase()] = vals[0];
        });
        break;
      }
    }
    const imgKeys = [...files.keys()].filter((k) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(k)).sort(naturalCompare);
    const pages = [];
    for (const k of imgKeys) {
      const bytes = await files.get(k).bytes();
      pages.push({ name: k, mime: mimeFromExt(k), bytes });
    }
    const title = meta.title || (meta.series ? `${meta.series}${meta.number ? ' #' + meta.number : ''}` : '');
    return { title, meta, pages, rawSource };
  }

  function decodeTransfer(body, encoding) {
    const enc = String(encoding || '').toLowerCase().trim();
    if (enc === 'quoted-printable') {
      return String(body || '').replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    }
    if (enc === 'base64') {
      try {
        const clean = String(body || '').replace(/\s+/g, '');
        if (typeof atob === 'function') return atob(clean);
        if (typeof Buffer !== 'undefined') return Buffer.from(clean, 'base64').toString('utf8');
      } catch {}
    }
    return String(body || '');
  }

  function parseEml(raw) {
    const src = String(raw || '').replace(/\r\n/g, '\n');
    const splitIdx = src.indexOf('\n\n');
    const headRaw = splitIdx >= 0 ? src.slice(0, splitIdx) : src;
    const bodyRaw = splitIdx >= 0 ? src.slice(splitIdx + 2) : '';
    const unfolded = headRaw.replace(/\n[ \t]+/g, ' ');
    const headers = {};
    unfolded.split('\n').forEach((line) => {
      const idx = line.indexOf(':');
      if (idx > 0) headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
    });

    const ct = headers['content-type'] || '';
    const bMatch = /boundary="?([^";\s]+)"?/i.exec(ct);
    let htmlBody = '';
    let textBody = '';
    if (bMatch) {
      const parts = bodyRaw.split('--' + bMatch[1]).slice(1);
      for (const part of parts) {
        if (part.startsWith('--')) break;
        const ps = part.replace(/^\n/, '');
        const pSplit = ps.indexOf('\n\n');
        if (pSplit < 0) continue;
        const pHead = ps.slice(0, pSplit).toLowerCase();
        const pBody = ps.slice(pSplit + 2).trim();
        const pEnc = (/content-transfer-encoding:\s*([^\n]+)/i.exec(pHead) || ['', ''])[1];
        if (pHead.includes('text/html') && !htmlBody) htmlBody = decodeTransfer(pBody, pEnc);
        else if (pHead.includes('text/plain') && !textBody) textBody = decodeTransfer(pBody, pEnc);
      }
    } else {
      const dec = decodeTransfer(bodyRaw, headers['content-transfer-encoding']);
      if (ct.toLowerCase().includes('text/html')) htmlBody = dec;
      else textBody = dec;
    }

    const subj = headers.subject || '(No Subject)';
    const hdrHtml = `<h1>${esc(subj)}</h1><table><tbody>`
      + (headers.from ? `<tr><th>From</th><td>${esc(headers.from)}</td></tr>` : '')
      + (headers.to ? `<tr><th>To</th><td>${esc(headers.to)}</td></tr>` : '')
      + (headers.date ? `<tr><th>Date</th><td>${esc(headers.date)}</td></tr>` : '')
      + `</tbody></table><hr>`;
    const contentHtml = htmlBody ? cleanHtml(htmlBody) : plainToHtml(textBody || '(Empty Email)');
    return { html: cleanHtml(hdrHtml + contentHtml), text: `${subj}\nFrom: ${headers.from || ''}\nTo: ${headers.to || ''}\nDate: ${headers.date || ''}\n\n${textBody || htmlToPlainText(htmlBody)}` };
  }

  function parseVcf(raw) {
    const src = String(raw || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
    const cards = src.split(/BEGIN:VCARD/i).slice(1);
    const blocks = [];
    const textParts = [];
    cards.forEach((c) => {
      const end = c.search(/END:VCARD/i);
      const body = end >= 0 ? c.slice(0, end) : c;
      const fields = { fn: '', org: '', title: '', tels: [], emails: [], urls: [], adr: '', note: '' };
      body.split('\n').forEach((ln) => {
        const idx = ln.indexOf(':');
        if (idx < 0) return;
        const key = ln.slice(0, idx).split(';')[0].toUpperCase();
        const val = ln.slice(idx + 1).replace(/\\n/gi, '\n').replace(/\\,/g, ',').trim();
        if (!val) return;
        if (key === 'FN') fields.fn = val;
        else if (key === 'ORG') fields.org = val.replace(/;/g, ' · ');
        else if (key === 'TITLE') fields.title = val;
        else if (key === 'TEL') fields.tels.push(val);
        else if (key === 'EMAIL') fields.emails.push(val);
        else if (key === 'URL') fields.urls.push(val);
        else if (key === 'ADR') fields.adr = val.split(';').filter(Boolean).join(', ');
        else if (key === 'NOTE') fields.note = val;
      });
      const rows = [];
      if (fields.title) rows.push(`<tr><th>Title</th><td>${esc(fields.title)}</td></tr>`);
      if (fields.org) rows.push(`<tr><th>Organization</th><td>${esc(fields.org)}</td></tr>`);
      fields.tels.forEach((t) => rows.push(`<tr><th>Phone</th><td>${esc(t)}</td></tr>`));
      fields.emails.forEach((e) => rows.push(`<tr><th>Email</th><td>${esc(e)}</td></tr>`));
      if (fields.adr) rows.push(`<tr><th>Address</th><td>${esc(fields.adr)}</td></tr>`);
      fields.urls.forEach((u) => rows.push(`<tr><th>Website</th><td>${esc(u)}</td></tr>`));
      if (fields.note) rows.push(`<tr><th>Note</th><td>${esc(fields.note)}</td></tr>`);
      blocks.push(`<h2>${esc(fields.fn || 'Contact')}</h2><table><tbody>${rows.join('')}</tbody></table>`);
      textParts.push([fields.fn, fields.title, fields.org, ...fields.tels, ...fields.emails].filter(Boolean).join(' · '));
    });
    return { html: cleanHtml(blocks.join('<hr>') || '<p>(Empty vCard)</p>'), text: textParts.join('\n') };
  }

  function formatIcsDate(v) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(v || '').trim());
    if (!m) return String(v || '');
    return m[4] ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}${m[7] ? ' UTC' : ''}` : `${m[1]}-${m[2]}-${m[3]}`;
  }

  function parseIcs(raw) {
    const src = String(raw || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
    const events = src.split(/BEGIN:VEVENT/i).slice(1);
    const blocks = [];
    const textParts = [];
    events.forEach((ev) => {
      const end = ev.search(/END:VEVENT/i);
      const body = end >= 0 ? ev.slice(0, end) : ev;
      const f = {};
      body.split('\n').forEach((ln) => {
        const idx = ln.indexOf(':');
        if (idx < 0) return;
        const key = ln.slice(0, idx).split(';')[0].toUpperCase();
        const val = ln.slice(idx + 1).replace(/\\n/gi, '\n').replace(/\\,/g, ',').trim();
        if (val) f[key] = val;
      });
      const rows = [];
      if (f.DTSTART) rows.push(`<tr><th>Starts</th><td>${esc(formatIcsDate(f.DTSTART))}</td></tr>`);
      if (f.DTEND) rows.push(`<tr><th>Ends</th><td>${esc(formatIcsDate(f.DTEND))}</td></tr>`);
      if (f.LOCATION) rows.push(`<tr><th>Location</th><td>${esc(f.LOCATION)}</td></tr>`);
      if (f.ORGANIZER) rows.push(`<tr><th>Organizer</th><td>${esc(f.ORGANIZER.replace(/^mailto:/i, ''))}</td></tr>`);
      if (f.DESCRIPTION) rows.push(`<tr><th>Details</th><td>${esc(f.DESCRIPTION).replace(/\n/g, '<br>')}</td></tr>`);
      blocks.push(`<h2>${esc(f.SUMMARY || 'Calendar Event')}</h2><table><tbody>${rows.join('')}</tbody></table>`);
      textParts.push(`${f.SUMMARY || 'Event'} (${formatIcsDate(f.DTSTART || '')})${f.LOCATION ? ' @ ' + f.LOCATION : ''}`);
    });
    return { html: cleanHtml(blocks.join('<hr>') || '<p>(Empty Calendar)</p>'), text: textParts.join('\n') };
  }

  /* --- Format Registry (explicitly marks textOnly for legacy binary formats) --- */
  const formats = [
    ...['docx', 'docm', 'dotx', 'dotm', 'odt', 'ott', 'fodt', 'sxw', 'rtf', 'html', 'htm', 'mht', 'mhtml', 'eml', 'vcf', 'ics', 'md', 'markdown', 'rst', 'adoc', 'org', 'abw', 'fb2', 'xml', 'epub'].map((ext) => ({ ext, kind: 'doc', textOnly: false })),
    ...['wri', 'doc', 'dot', 'wps', 'wpd'].map((ext) => ({ ext, kind: 'doc', textOnly: true })),
    ...['cbz'].map((ext) => ({ ext, kind: 'comic', textOnly: false })),
    ...['xlsx', 'xlsm', 'xltx', 'xltm', 'ods', 'ots', 'fods', 'sxc', 'csv', 'tsv', 'slk', 'sylk', 'dif'].map((ext) => ({ ext, kind: 'sheet', textOnly: false })),
    ...['xls', 'xlt', 'wks', 'xlr', 'wk1', 'wk3', 'wk4', '123'].map((ext) => ({ ext, kind: 'sheet', textOnly: true })),
    ...['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm', 'odp', 'otp', 'fodp', 'sxi'].map((ext) => ({ ext, kind: 'slides', textOnly: false })),
    ...['ppt', 'pps', 'pot'].map((ext) => ({ ext, kind: 'slides', textOnly: true })),
    ...['txt', 'tex', 'log', 'ini', 'cfg', 'yaml', 'yml', 'toml'].map((ext) => ({ ext, kind: 'text', textOnly: false })),
  ];
  const FORMAT_MAP = new Map(formats.map((f) => [f.ext, f]));

  /* --- Main Standalone API: read(file, opts) — NEVER throws! --- */
  async function read(file, opts = {}) {
    if (!file) return null;
    const name = String(file.name || 'document');
    const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/) || ['', ''])[1];
    const fmt = FORMAT_MAP.get(ext);
    if (!fmt) return null;

    const base = { kind: fmt.kind, name, html: '', text: '', cells: null, slides: null, pictures: [], rawSource: '', origExt: ext, textOnly: fmt.textOnly, warnings: [] };
    const getText = () => (typeof file.text === 'function' ? file.text() : new TextDecoder('utf-8').decode(file));
    const getBuf = () => (typeof file.arrayBuffer === 'function' ? file.arrayBuffer() : Promise.resolve(file));

    try {
      if (['docx', 'docm', 'dotx', 'dotm'].includes(ext)) {
        const res = await parseDocx(await getBuf());
        base.html = res.html; base.text = htmlToPlainText(res.html); base.rawSource = res.rawSource;
      } else if (['xlsx', 'xlsm', 'xltx', 'xltm'].includes(ext)) {
        const res = await parseXlsx(await getBuf());
        base.cells = res.cells; base.rawSource = res.rawSource;
      } else if (['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm'].includes(ext)) {
        const res = await parsePptx(await getBuf());
        base.slides = res.slides; base.rawSource = res.rawSource;
      } else if (['odt', 'ott', 'sxw'].includes(ext)) {
        const files = await unzip(await getBuf(), (n) => n === 'content.xml');
        const res = parseOdfTextXml(await files.get('content.xml').text());
        base.html = res.html; base.text = htmlToPlainText(res.html); base.rawSource = res.rawSource;
      } else if (ext === 'fodt') {
        const res = parseOdfTextXml(await getText());
        base.html = res.html; base.text = htmlToPlainText(res.html); base.rawSource = res.rawSource;
      } else if (['ods', 'ots', 'sxc'].includes(ext)) {
        const files = await unzip(await getBuf(), (n) => n === 'content.xml');
        const res = parseOdfSheetXml(await files.get('content.xml').text());
        base.cells = res.cells; base.rawSource = res.rawSource;
      } else if (ext === 'fods') {
        const res = parseOdfSheetXml(await getText());
        base.cells = res.cells; base.rawSource = res.rawSource;
      } else if (['odp', 'otp', 'sxi'].includes(ext)) {
        const files = await unzip(await getBuf(), (n) => n === 'content.xml');
        const res = parseOdfPresXml(await files.get('content.xml').text());
        base.slides = res.slides; base.rawSource = res.rawSource;
      } else if (ext === 'fodp') {
        const res = parseOdfPresXml(await getText());
        base.slides = res.slides; base.rawSource = res.rawSource;
      } else if (ext === 'epub') {
        const res = await parseEpubToHtml(await getBuf());
        base.html = res.html; base.text = htmlToPlainText(res.html); base.rawSource = res.rawSource;
      } else if (ext === 'rtf') {
        const raw = await getText();
        base.html = rtfToHtml(raw); base.text = htmlToPlainText(base.html); base.rawSource = raw;
      } else if (ext === 'wri') {
        const txt = parseWri(await getBuf());
        base.text = txt; base.html = plainToHtml(txt); base.rawSource = txt;
        base.warnings.push('Only the text came out of this .wri file. The original file is kept.');
      } else if (['doc', 'dot', 'wps', 'wpd'].includes(ext)) {
        const buf = await getBuf();
        const head = new TextDecoder('ascii').decode(new Uint8Array(buf.slice(0, 12)));
        if (/^\{\\rtf/i.test(head)) {
          const raw = new TextDecoder('utf-8').decode(new Uint8Array(buf));
          base.html = rtfToHtml(raw); base.text = htmlToPlainText(base.html); base.rawSource = raw; base.textOnly = false;
        } else {
          const txt = extractLegacyBinaryText(buf);
          base.text = txt; base.html = plainToHtml(txt); base.rawSource = txt;
          base.warnings.push('Only the text came out of this legacy binary file. The original file is kept.');
        }
      } else if (['xls', 'xlt', 'wks', 'xlr', 'wk1', 'wk3', 'wk4', '123'].includes(ext)) {
        const txt = extractLegacyBinaryText(await getBuf());
        const cells = {};
        txt.split(/\r?\n/).filter((x) => x.trim()).slice(0, 140).forEach((ln, r) => {
          ln.split(/\t| {2,}/).slice(0, 12).forEach((v, c) => { if (v.trim()) cells[String.fromCharCode(65 + c) + (r + 1)] = v.trim(); });
        });
        base.cells = cells; base.text = txt; base.rawSource = txt;
        base.warnings.push('Only the text came out of this legacy spreadsheet. The original file is kept.');
      } else if (['ppt', 'pps', 'pot'].includes(ext)) {
        const txt = extractLegacyBinaryText(await getBuf());
        const chunks = txt.split(/\n{2,}/).filter((x) => x.trim()).slice(0, 40);
        base.slides = chunks.length ? chunks.map((ch, i) => { const ls = ch.split('\n').filter(Boolean); return { title: ls[0] || `Slide ${i + 1}`, subtitle: '', body: ls.slice(1).map((x) => '• ' + x).join('\n'), html: cleanHtml(ls.map((x) => `<p>${esc(x)}</p>`).join('')), notes: '' }; }) : [{ title: name, subtitle: '', body: txt, html: plainToHtml(txt), notes: '' }];
        base.text = txt; base.rawSource = txt;
        base.warnings.push('Only the text came out of this legacy presentation. The original file is kept.');
      } else if (ext === 'csv' || ext === 'tsv') {
        const raw = await getText();
        base.cells = parseDelimited(raw, ext === 'tsv' ? '\t' : ','); base.text = raw; base.rawSource = raw;
      } else if (ext === 'slk' || ext === 'sylk') {
        const raw = await getText();
        base.cells = parseSylk(raw); base.text = raw; base.rawSource = raw;
      } else if (ext === 'dif') {
        const raw = await getText();
        base.cells = parseDif(raw); base.text = raw; base.rawSource = raw;
      } else if (ext === 'html' || ext === 'htm') {
        const raw = await getText();
        const m = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(raw);
        base.html = cleanHtml(m ? m[1] : raw); base.text = htmlToPlainText(base.html); base.rawSource = raw;
      } else if (ext === 'mht' || ext === 'mhtml') {
        const raw = await getText();
        base.html = parseMhtml(raw); base.text = htmlToPlainText(base.html); base.rawSource = raw;
      } else if (ext === 'eml') {
        const raw = await getText();
        const res = parseEml(raw);
        base.html = res.html; base.text = res.text; base.rawSource = raw;
      } else if (ext === 'vcf') {
        const raw = await getText();
        const res = parseVcf(raw);
        base.html = res.html; base.text = res.text; base.rawSource = raw;
      } else if (ext === 'ics') {
        const raw = await getText();
        const res = parseIcs(raw);
        base.html = res.html; base.text = res.text; base.rawSource = raw;
      } else if (ext === 'cbz') {
        const res = await parseCbz(await getBuf());
        base.pictures = res.pages;
        base.rawSource = res.rawSource;
        base.text = `${res.title || name} (${res.pages.length} pages)`;
        base.html = cleanHtml(`<h1>${esc(res.title || name)}</h1><p>${res.pages.length} comic pages</p>`);
      } else if (['abw', 'fb2', 'xml'].includes(ext)) {
        const raw = await getText();
        const ps = extractXmlTagText(raw, 'p');
        base.html = cleanHtml(ps.length ? ps.map((t) => `<p>${esc(t)}</p>`).join('') : `<pre>${esc(raw)}</pre>`);
        base.text = ps.join('\n\n') || raw; base.rawSource = raw;
      } else if (['md', 'markdown', 'rst', 'adoc', 'org'].includes(ext)) {
        const raw = await getText();
        base.html = mdToHtml(raw); base.text = raw; base.rawSource = raw;
      } else {
        const raw = await getText();
        base.text = raw; base.html = plainToHtml(raw); base.rawSource = raw;
      }
      return base;
    } catch {
      return null;
    }
  }

  const api = {
    v: 1,
    read,
    formats,
    unzip,
    cleanHtml,
    rtfToHtml,
    parseWri,
    extractLegacyBinaryText,
    parseSylk,
    parseDif,
    parseCbz,
    parseEml,
    parseVcf,
    parseIcs,
    mdToHtml,
    plainToHtml,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CraftWorksImport = api;
})(typeof window !== 'undefined' ? window : globalThis);

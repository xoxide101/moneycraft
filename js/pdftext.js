// Read the text layer of a PDF in this browser, with no library and no upload.
//
// Most invoices, order confirmations and receipts are digital PDFs: each page is
// a list of text-drawing instructions, so the words can be recovered without OCR
// or a network round trip. A photo of a page, or a PDF that embeds its own font
// encoding, has no usable text; both cases come back empty and the person types
// or pastes the lines instead. Nothing here decides a vendor, total or quantity.

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_TEXT = 400000;
const MAX_STREAMS = 500;
const MAX_CHUNKS = 80;
const MAX_STREAM_BYTES = 3 * 1024 * 1024;

const TOKEN =
  /\((?:\\[\s\S]|[^()\\])*\)|<[0-9A-Fa-f\s]*>|'|"|Tj|TJ|Td|TD|T\*|Tm|BT|ET|[-+]?(?:\d+\.?\d*|\.\d+)/g;

const TEXT_OP = new Set(['Tj', 'TJ', "'", '"']);
const LINE_OP = new Set(['Td', 'TD', 'T*', 'Tm', 'ET', 'BT']);

function latin1(bytes) {
  let out = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return out;
}

function bytesToString(bytes) {
  if (!bytes.length) return '';
  try {
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    return new TextDecoder('windows-1252').decode(bytes);
  } catch {
    return latin1(bytes);
  }
}

/** A PDF literal string, without the surrounding parentheses. */
function decodeLiteral(raw) {
  const bytes = [];
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char !== '\\') {
      bytes.push(char.charCodeAt(0) & 0xff);
      continue;
    }
    const next = raw[(index += 1)];
    if (next === undefined) break;
    if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next === '\n') {
      /* a line continuation adds nothing */
    } else if (next === '\r') {
      if (raw[index + 1] === '\n') index += 1;
    } else if (/[0-7]/.test(next)) {
      let octal = next;
      while (octal.length < 3 && /[0-7]/.test(raw[index + 1] || '')) {
        octal += raw[(index += 1)];
      }
      bytes.push(parseInt(octal, 8) & 0xff);
    } else bytes.push(next.charCodeAt(0) & 0xff);
  }
  return bytesToString(Uint8Array.from(bytes));
}

/** A PDF hex string, without the angle brackets. */
function decodeHex(raw) {
  const clean = raw.replace(/[^0-9A-Fa-f]/g, '');
  const padded = clean.length % 2 ? `${clean}0` : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(padded.slice(index * 2, index * 2 + 2), 16);
  }
  return bytesToString(bytes);
}

function tidy(value) {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * The words a content stream draws, in reading order. Line breaks follow the
 * text-positioning operators, so a table cell can land on its own line; the
 * line parser that reads the result copes with that.
 */
export function contentText(content) {
  let out = '';
  let buffered = '';
  const flush = () => {
    if (buffered) out += buffered;
    buffered = '';
  };

  for (const match of String(content || '').matchAll(TOKEN)) {
    const token = match[0];
    if (token.startsWith('(')) {
      buffered += decodeLiteral(token.slice(1, -1));
    } else if (token.startsWith('<')) {
      buffered += decodeHex(token.slice(1, -1));
    } else if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
      // Inside a TJ array a large negative number is a word gap.
      const value = Number(token);
      if (Number.isFinite(value) && value <= -120 && !buffered.endsWith(' ')) buffered += ' ';
    } else if (TEXT_OP.has(token)) {
      flush();
      if (token === "'" || token === '"') out += '\n';
    } else if (LINE_OP.has(token)) {
      flush();
      out += '\n';
    }
  }
  flush();
  return tidy(out);
}

/** A stream's data ends before the EOL that precedes endstream. */
function trimEndEol(bytes) {
  let end = bytes.length;
  while (end > 0 && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end -= 1;
  return bytes.subarray(0, end);
}

async function inflate(bytes) {
  if (typeof DecompressionStream !== 'function') return null;
  for (const format of ['deflate', 'deflate-raw']) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      if (out.length) return out;
    } catch {
      /* not this compression format; try the next */
    }
  }
  return null;
}

/** The text of a PDF held in memory. Best effort; never throws on odd input. */
export async function extractPdfText(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const raw = latin1(bytes);
  if (!raw.includes('%PDF')) {
    return { text: '', streams: 0, note: 'That file is not a readable PDF.' };
  }

  const chunks = [];
  let streams = 0;
  let cursor = 0;
  while (streams < MAX_STREAMS && chunks.length < MAX_CHUNKS) {
    const at = raw.indexOf('stream', cursor);
    if (at < 0) break;
    let start = at + 'stream'.length;
    if (raw[start] === '\r') start += 1;
    if (raw[start] === '\n') start += 1;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    cursor = end + 'endstream'.length;
    streams += 1;

    const body = bytes.subarray(start, end);
    if (!body.length || body.length > MAX_STREAM_BYTES) continue;
    const dict = raw.slice(Math.max(0, at - 800), at);
    let decoded = null;
    if (/\/FlateDecode/.test(dict)) {
      decoded = (await inflate(trimEndEol(body))) || (await inflate(body));
    }
    else if (/\/Filter/.test(dict)) continue; // images and other encodings
    else decoded = body;
    if (!decoded) continue;

    const content = latin1(decoded);
    if (!/BT[\s\S]*?(?:Tj|TJ)/.test(content)) continue;
    const words = contentText(content);
    if (words) chunks.push(words);
  }

  const text = tidy(chunks.join('\n')).slice(0, MAX_TEXT);
  if (!text.trim()) {
    return {
      text: '',
      streams,
      note: 'This PDF has no text layer, so it is a picture of a page. Type the lines below or paste the text from the vendor’s email.',
    };
  }
  return { text, streams, note: '' };
}

/** Read a chosen PDF file. */
export async function pdfTextFromFile(file) {
  if (!file) return { text: '', streams: 0, note: 'Choose a PDF first.' };
  if (Number(file.size) > MAX_BYTES) {
    return { text: '', streams: 0, note: 'That PDF is larger than 8 MB, too big to read here.' };
  }
  try {
    return await extractPdfText(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    return { text: '', streams: 0, note: `The PDF could not be read: ${error.message}` };
  }
}

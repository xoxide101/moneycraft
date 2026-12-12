// Syncraft — OneNote structure, WBCraft surface.
// Notes, pages and boards live in this browser only. Export makes a copy.

import { saveToIDB, loadFromIDB } from './core/storage.js?v=1';
import { syncConfig, pullBoard, pushBoard } from './core/sync.js?v=1';

const KEY = 'syncraft.v1';
const LINK_RULES_KEY = 'syncraft.link-rules.v1';
const INPUT_PLUGINS_KEY = 'syncraft.input-plugins.v1';
const COLORS = ['yellow', 'amber', 'orange', 'coral', 'red', 'rose', 'pink', 'magenta', 'purple', 'violet', 'blue', 'sky', 'teal', 'green', 'lime', 'slate'];
const CAPTURE_TYPES = ['Idea', 'Note', 'Reference', 'Sketch', 'Image', 'Document', 'Link'];
const FORM_NAMES = ['Idea', 'Sketch', 'Outline', 'Group', 'Folder', 'Binder', 'Shelf', 'Library', 'Collection', 'Volume', 'Product'];
const CAPTURE_FORM = { Idea: 'Idea', Note: 'Idea', Reference: 'Library', Sketch: 'Sketch', Image: 'Sketch', Document: 'Collection', Link: 'Library' };
const CAPTURE_COLOR = { Idea: 'yellow', Note: 'yellow', Reference: 'coral', Sketch: 'pink', Image: 'pink', Document: 'blue', Link: 'green' };

const DEFAULT_LINK_RULES = [
  { enabled: true, mode: 'contains', match: 'linkedin.com/jobs', type: 'Link', form: 'Library', subcategory: 'Jobs', color: 'blue' },
  { enabled: true, mode: 'host', match: 'linkedin.com', type: 'Link', form: 'Library', subcategory: 'Work', color: 'blue' },
  { enabled: true, mode: 'host', match: 'x.com', type: 'Link', form: 'Library', subcategory: 'Social', color: 'sky' },
  { enabled: true, mode: 'host', match: 'twitter.com', type: 'Link', form: 'Library', subcategory: 'Social', color: 'sky' },
  { enabled: true, mode: 'host', match: 'github.com', type: 'Link', form: 'Library', subcategory: 'Code', color: 'slate' },
  { enabled: true, mode: 'host', match: 'youtube.com', type: 'Link', form: 'Library', subcategory: 'Video', color: 'red' },
  { enabled: true, mode: 'host', match: 'youtu.be', type: 'Link', form: 'Library', subcategory: 'Video', color: 'red' },
  { enabled: true, mode: 'host', match: 'reddit.com', type: 'Link', form: 'Library', subcategory: 'Social', color: 'orange' },
  { enabled: true, mode: 'host', match: 'indeed.com', type: 'Link', form: 'Library', subcategory: 'Jobs', color: 'amber' },
];

const DEFAULT_INPUT_PLUGINS = [
  {
    enabled: true, name: 'Markdown', match: 'extension', value: 'md,markdown',
    type: 'Note', form: 'Idea', subcategory: 'Markdown', color: 'sky',
    script: `const heading = text.split(String.fromCharCode(10)).map((line) => line.trim()).find((line) => line.startsWith('# '));
return { title: heading ? heading.slice(2).trim() : result.title, subcategory: 'Markdown' };`,
  },
  {
    enabled: true, name: 'JSON', match: 'extension', value: 'json',
    type: 'Document', form: 'Collection', subcategory: 'JSON', color: 'blue',
    script: `if (json && typeof json === 'object') {
  return { title: json.title || json.name || result.title, info: json.description || result.info, subcategory: 'JSON' };
}
return { subcategory: 'JSON' };`,
  },
  {
    enabled: true, name: 'Web page', match: 'extension', value: 'html,htm',
    type: 'Document', form: 'Collection', subcategory: 'Web', color: 'coral',
    script: `const doc = new DOMParser().parseFromString(text, 'text/html');
const title = doc.querySelector('title');
const desc = doc.querySelector('meta[name="description"]');
return { title: title ? title.textContent.trim() : result.title, info: desc ? desc.getAttribute('content') || result.info : result.info, text: plain, subcategory: 'Web' };`,
  },
  {
    enabled: true, name: 'CSV', match: 'extension', value: 'csv',
    type: 'Document', form: 'Collection', subcategory: 'Data', color: 'green',
  },
  {
    enabled: true, name: 'Plain text', match: 'extension', value: 'txt,log',
    type: 'Note', form: 'Idea', subcategory: 'Text', color: 'yellow',
  },
  {
    enabled: true, name: 'Image', match: 'mime', value: 'image/',
    type: 'Image', form: 'Sketch', subcategory: 'Image', color: 'pink',
  },
  {
    enabled: true, name: 'PDF', match: 'mime', value: 'application/pdf',
    type: 'Document', form: 'Collection', subcategory: 'PDF', color: 'red',
  },
  {
    enabled: true, name: 'Clipboard HTML', match: 'clipboard', value: 'html',
    type: 'Document', form: 'Collection', subcategory: 'Web', color: 'coral',
    script: `const doc = new DOMParser().parseFromString(html || text, 'text/html');
const title = doc.querySelector('title');
const desc = doc.querySelector('meta[name="description"]');
return { title: title ? title.textContent.trim() : result.title, info: desc ? desc.getAttribute('content') || result.info : result.info, text: plain, subcategory: 'Web' };`,
  },
  {
    enabled: true, name: 'Clipboard text', match: 'clipboard', value: 'text',
    type: 'Note', form: 'Idea', subcategory: 'Clipboard', color: 'yellow',
    script: `const line = text.split(String.fromCharCode(10)).map((part) => part.trim()).find(Boolean) || '';
return { title: line.replace(/^#+/, '').trim() || result.title, subcategory: 'Clipboard' };`,
  },
];
const NOTE_HEX = {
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
const LINK_COLORS = ['#c2410c', '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#1f2228'];
const LINK_COLOR_NAMES = { '#c2410c': 'Rust', '#e03131': 'Red', '#1971c2': 'Blue', '#2f9e44': 'Green', '#f08c00': 'Amber', '#1f2228': 'Ink' };
const LINK_WEIGHTS = [
  { key: 'thread', name: 'Thread', width: 1.5, dash: '' },
  { key: 'string', name: 'String', width: 2.5, dash: '' },
  { key: 'yarn', name: 'Yarn', width: 3.5, dash: '7 3' },
  { key: 'rope', name: 'Rope', width: 5, dash: '' },
];
const LINK_PINS = [
  { key: 'round', name: 'Round pin', color: '#c2410c', size: 3 },
  { key: 'red', name: 'Red pin (important)', color: '#e03131', size: 4.5 },
  { key: 'blue', name: 'Blue pin (reference)', color: '#1971c2', size: 4.5 },
];

// A string attaches at one of eight places on a card: the four corners and the
// four middle edges.
const LINK_SPOTS = [
  { key: 'tl', name: 'Top left', fx: 0, fy: 0 },
  { key: 'tm', name: 'Top middle', fx: 0.5, fy: 0 },
  { key: 'tr', name: 'Top right', fx: 1, fy: 0 },
  { key: 'rm', name: 'Right middle', fx: 1, fy: 0.5 },
  { key: 'br', name: 'Bottom right', fx: 1, fy: 1 },
  { key: 'bm', name: 'Bottom middle', fx: 0.5, fy: 1 },
  { key: 'bl', name: 'Bottom left', fx: 0, fy: 1 },
  { key: 'lm', name: 'Left middle', fx: 0, fy: 0.5 },
];

const COLOR_HEX_RE = /^#[0-9a-f]{6}$/i;

function isColor(value) {
  return COLORS.includes(value) || COLOR_HEX_RE.test(String(value || ''));
}

function colorHex(value) {
  return NOTE_HEX[value] || (COLOR_HEX_RE.test(String(value || '')) ? String(value) : NOTE_HEX.yellow);
}

function colorFromHex(hex) {
  const value = String(hex || '').toLowerCase();
  return COLORS.find((color) => NOTE_HEX[color].toLowerCase() === value) || value;
}
const TITLE_MAX = 128;

const $ = (id) => document.getElementById(id);
const colorsEl = $('colors');
const treeEl = $('tree');
const railList = $('rail-list');
const tabsEl = $('tabs');
const catsEl = $('cats');
const sidebarEl = $('sidebar');
const sectionViewEl = $('section-view');
const stage = $('stage');
const canvas = $('canvas');
const marqueeEl = $('marquee');
const emptyEl = $('empty');
const crumbsEl = $('crumbs');
const inkLayer = $('ink-layer');
const inkToggle = $('ink-toggle');
const inkColorEl = $('ink-color');
const inkUndo = $('ink-undo');
const inkClear = $('ink-clear');
const flowLayer = $('flow-layer');
const flowInside = $('flow-inside');
const flowToggle = $('flow-toggle');
const flowUnlink = $('flow-unlink');
const linkPanel = $('link-panel');
const todoPanel = $('todo-panel');
const todoListEl = $('todo-list');
const todoTitleEl = $('todo-title');
const todoToggle = $('todo-toggle');
const linkTitleEl = $('link-title');
const linkStyleBox = $('link-style');
const linkConnsEl = $('link-conns');
const linkThreadEl = $('link-thread');
const linkMenu = $('link-menu');
const linkColorEl = $('link-color');
const linkWeightEl = $('link-weight');
const linkPinEl = $('link-pin');
const linkDirEl = $('link-dir');
const searchEl = $('search');
const menuEl = $('menu');
const menuBtn = $('menu-btn');
const menubarEl = $('menubar');
const appMenuEl = $('app-menu');
const toastEl = $('toast');
const sizePanel = $('size-panel');
const sizeW = $('size-w');
const sizeH = $('size-h');
const nameDialog = $('name-dialog');
const nameForm = $('name-form');
const nameTitle = $('name-title');
const nameHint = $('name-hint');
const nameInput = $('name-input');
const boardDeleteDialog = $('board-delete-dialog');
const boardDeleteTitle = $('board-delete-title');
const boardDeleteHint = $('board-delete-hint');
const fileDialog = $('file-dialog');
const fileForm = $('file-form');
const fileTarget = $('file-target');
const fileInput = $('file-input');
const searchDialog = $('search-dialog');
const searchAllEl = $('search-all');
const searchSummaryEl = $('search-summary');
const searchResultsEl = $('search-results');
const groupDialog = $('group-dialog');
const groupForm = $('group-form');
const groupTitleEl = $('group-title');
const groupSubEl = $('group-subcategory');
const groupInfoEl = $('group-info');
const groupColorsEl = $('group-colors');
const groupMenuEl = $('group-menu');
const boardMenuEl = $('board-menu');
const treeMenuEl = $('tree-menu');
const linkRulesDialog = $('link-rules-dialog');
const linkRuleListEl = $('link-rule-list');
const linkRulesScriptEl = $('link-rules-script');
const linkRuleTestEl = $('link-rule-test');
const linkRulesPreviewEl = $('link-rules-preview');
const inputPluginsDialog = $('input-plugins-dialog');
const inputPluginListEl = $('input-plugin-list');
const inputPluginTestNameEl = $('plugin-test-name');
const inputPluginTestTextEl = $('plugin-test-text');
const inputPluginsPreviewEl = $('plugin-preview');
const captureDialog = $('capture-dialog');
const captureTypesEl = $('capture-types');
const captureStageEl = $('capture-stage');
const captureTitleEl = $('capture-title');
const captureSubcategoryEl = $('capture-subcategory');
const captureInfoEl = $('capture-info');
const captureColorsEl = $('capture-colors');
const captureSearchEl = $('capture-search');
const captureResultsEl = $('capture-results');
const capturePreviewEl = $('capture-preview');
const captureHeading = $('capture-heading');
const captureAddBtn = $('capture-add');
const editorDialog = $('editor-dialog');
const editorMount = $('editor-mount');
const editorTitle = $('editor-title');
const editorSubcategoryEl = $('editor-subcategory');
const editorInfoEl = $('editor-info');
const editorTagsEl = $('editor-tags');
const editorStageEl = $('editor-stage');
const editorColorsEl = $('editor-colors');
const editorTodosEl = $('editor-todos');
const editorCaptureNote = $('editor-capture-note');
let captureDraft = null;
let captureEditId = null;
let pendingFocusCard = null;
let editorApi = null;
let editorNoteId = null;
let editorWasNew = false;
let editorColor = 'yellow';

let data;
let expanded = new Set();
let outlineCollapsed = new Set();
let outlineSections = { board: true, loose: true, resting: true };
// How a section shows its work: cards on a board, a list, or a tree.
let sectionMode = 'board';
// How the sheet view sorts its rows. Kept with the other view settings.
let sheetSort = { key: 'name', dir: 1 };
let lastBoardId = null;
let active = { kind: 'inbox' };
let sel = null;
let selected = new Set();
let viewParent = null;
let indexStack = [];
let openViewSaved = '';
let openViewTimer = 0;
let sectionView = null;
let newColor = 'yellow';
let view = { x: 70, y: 70, z: 1 };
let penOn = false;
let penColor = '#1f2228';
let inkDraw = null;
let flowOn = false;
let todoOpen = false;
let tieFrom = null;
let menuTarget = null;
let flowDrag = null;
let selLink = null;
let linkStyle = { color: LINK_COLORS[0], weight: 'string', pin: 'round' };
let undoStack = [];
let redoStack = [];
let drag = null;
let marquee = null;
let pan = null;
let spaceDown = false;
let filedNoteId = null;
let copiedNotes = [];
let groupEditId = null;
let groupColor = 'yellow';
let groupMenuId = null;
let treeMenuId = null;
let linkRuleConfig = loadLinkRuleConfig();
let linkRulesDraft = null;
let inputPluginConfig = loadInputPlugins();
let inputPluginsDraft = null;

/* ------------------------------------------------------------------ state */

function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function makeNote(text, x, y, w, h, color, extra = {}) {
  return {
    id: uid(),
    class: 'note',
    text: text || '',
    restedAt: null,
    parentId: null,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w || 230),
    h: Math.round(h || 150),
    color: isColor(color) ? color : 'yellow',
    subcategory: 'General',
    info: '',
    tags: [],
    todos: [],
    ...extra,
    title: truncateTitle(String(extra.title || '').trim() || firstLine(text) || ''),
  };
}

function makeIndex(title, x, y, parentId, color) {
  return {
    id: uid(),
    class: 'index',
    title: truncateTitle(title) || 'Untitled group',
    text: '',
    restedAt: null,
    parentId: parentId || null,
    x: Math.round(x),
    y: Math.round(y),
    w: 260,
    h: 170,
    color: isColor(color) ? color : 'yellow',
    subcategory: 'General',
    info: '',
  };
}

function sample() {
  const binderId = 'b-studio';
  const notebookId = 'nb-field';
  const sectionId = 'sec-boards';
  const pageId = 'pg-welcome';
  const group = { id: 'i-sample', label: 'How Syncraft works', kind: 'Group' };
  const board = { id: pageId, label: 'Welcome', kind: 'Board' };
  const sketch =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#d9a066"/><g fill="none" stroke="#7a4a22" stroke-width="2"><path d="M0 30h320M0 62h320M0 96h320M0 130h320M0 162h320"/><path d="M28 0v180M70 0v180M112 0v180M154 0v180M196 0v180M238 0v180M280 0v180"/></g><g fill="#8a5526"><circle cx="40" cy="46" r="5"/><circle cx="95" cy="81" r="4"/><circle cx="150" cy="112" r="6"/><circle cx="210" cy="55" r="4"/><circle cx="265" cy="140" r="5"/></g></svg>'
    );
  const example = (text, x, y, w, h, color, type, form, link, extra = {}) =>
    makeNote(text, x, y, w, h, color, {
      capture: {
        type,
        form,
        linkId: link ? link.id : null,
        linkLabel: link ? link.label : '',
        linkKind: link ? link.kind : '',
        fileName: extra.fileName || '',
        mime: extra.mime || '',
        image: extra.image || '',
      },
      ...(extra.title ? { title: extra.title } : {}),
      ...(extra.subcategory ? { subcategory: extra.subcategory } : {}),
      ...(extra.info ? { info: extra.info } : {}),
      ...(extra.html ? { html: extra.html } : {}),
    });
  return {
    binders: [{ id: binderId, name: 'Studio' }],
    notebooks: [
      {
        id: notebookId,
        name: 'Field Notes',
        color: '#6fb3ff',
        binderId,
        sections: [
          {
            id: sectionId,
            name: 'Boards',
            pages: [
              {
                id: pageId,
                name: 'Welcome',
                notes: [
                  {
                    ...makeNote(
                      'OneNote structure, WBCraft surface. Shelves, binders and pages live on the left. Every page is a board.',
                      90,
                      90,
                      300,
                      190,
                      'yellow'
                    ),
                    title: 'Welcome to Syncraft',
                    parentId: 'i-sample',
                    html: '<p><b>OneNote structure, WBCraft surface.</b></p><p>Shelves, binders and pages live on the left. Every page is a board.</p>',
                  },
                  {
                    ...makeNote(
                      'Write a quick idea in the Inbox. Drag it onto a page to file it.',
                      440,
                      150,
                      280,
                      175,
                      'blue'
                    ),
                    title: 'Capture first',
                    parentId: 'i-sample',
                  },
                  {
                    ...makeNote(
                      'Double-click the board to add an idea. Drag the corner to resize. Wheel zooms.',
                      170,
                      340,
                      300,
                      170,
                      'green'
                    ),
                    title: 'Make it yours',
                    parentId: 'i-sample',
                  },
                  { ...makeIndex('How Syncraft works', 150, 130, null, 'yellow'), id: 'i-sample', subcategory: 'Guide', info: 'The example board.' },
                  {
                    ...makeNote(
                      'Shift-click two ideas, then press Wrap. The ideas become one group that still opens.',
                      480,
                      190,
                      280,
                      150,
                      'pink'
                    ),
                    title: 'Try it',
                    subcategory: 'Guide',
                    info: 'How to use the example board.',
                  },
                  example(
                    'Cork pressing notes\nA soft cork sample failed the press. Keep the sample dry and try a slower press.',
                    90,
                    560,
                    245,
                    200,
                    'coral',
                    'Reference',
                    'Library',
                    group,
                    {
                      title: 'Cork pressing notes',
                      subcategory: 'Test notes',
                      info: 'Soft sample. Keep it dry and press slower.',
                      html: '<p><b>A soft cork sample failed the press.</b> Keep the sample dry and try a slower press.</p>',
                    }
                  ),
                  example(
                    'supplier-brief.txt\nAsk the supplier for a firmer grade and a dry sample.',
                    345,
                    560,
                    245,
                    185,
                    'blue',
                    'Document',
                    'Collection',
                    group,
                    {
                      title: 'Supplier brief',
                      subcategory: 'Supplier',
                      info: 'Ask for a firmer grade.',
                      fileName: 'supplier-brief.txt',
                      mime: 'text/plain',
                      html: '<p><b>Ask for a firmer grade.</b> Tell the supplier the sample must stay dry.</p>',
                    }
                  ),
                  example('cork-grain.svg', 600, 560, 245, 220, 'pink', 'Sketch', 'Sketch', null, {
                    title: 'Cork grain',
                    subcategory: 'Material',
                    info: 'Cork grain sample for the first test.',
                    fileName: 'cork-grain.svg',
                    mime: 'image/svg+xml',
                    image: sketch,
                  }),
                  example('https://example.com/cork-suppliers', 90, 780, 235, 150, 'green', 'Link', 'Library', board, {
                    title: 'Cork supplier list',
                    subcategory: 'Sources',
                    info: 'Three suppliers to call.',
                  }),
                  example(
                    'Cork board, small run\nStart with one size, one finish and one box.',
                    345,
                    780,
                    235,
                    185,
                    'yellow',
                    'Note',
                    'Product',
                    group,
                    {
                      title: 'Small cork run',
                      subcategory: 'Plan',
                      info: 'First small run: one size, one finish, one box.',
                      html: '<p><b>Start with one size, one finish and one box.</b></p>',
                    }
                  ),
                  example(
                    'Launch outline\nPick the grade. Press a sample. Test the box. Show it to three shops.',
                    600,
                    780,
                    235,
                    190,
                    'green',
                    'Note',
                    'Outline',
                    group,
                    {
                      title: 'Launch outline',
                      subcategory: 'Plan',
                      info: 'Steps to launch the first small run.',
                      html: '<ol><li>Pick the grade</li><li>Press a sample</li><li>Test the box</li><li>Show it to three shops</li></ol>',
                    }
                  ),
                ],
              },
            ],
          },
        ],
      },
    ],
    inbox: {
      notes: [
        makeNote('Try this: drag an idea onto another page in the library to file it.', 120, 110, 300, 150, 'pink'),
      ],
    },
  };
}

function normalize(raw) {
  const out = { binders: [], notebooks: [], inbox: { notes: [] } };
  if (!raw || typeof raw !== 'object') return sample();
  out.binders = (Array.isArray(raw.binders) ? raw.binders : [])
    .filter((b) => b && b.id && b.name)
    .map((b) => ({ id: String(b.id), name: truncateTitle(b.name) }));
  const binderIds = new Set(out.binders.map((b) => b.id));
  out.notebooks = (Array.isArray(raw.notebooks) ? raw.notebooks : [])
    .filter((n) => n && n.id && n.name)
    .map((n) => ({
      id: String(n.id),
      name: truncateTitle(n.name),
      color: /^#[0-9a-f]{6}$/i.test(String(n.color)) ? n.color : '#6fb3ff',
      binderId: binderIds.has(n.binderId) ? n.binderId : null,
      sections: (Array.isArray(n.sections) ? n.sections : [])
        .filter((s) => s && s.id && s.name)
        .map((s) => ({
          id: String(s.id),
          name: truncateTitle(s.name),
          pages: (Array.isArray(s.pages) ? s.pages : [])
            .filter((p) => p && p.id && p.name)
            .map((p) => {
              const notes = cleanNotes(p.notes);
              return {
                id: String(p.id),
                name: truncateTitle(p.name),
                parentId: p.parentId ? String(p.parentId) : null,
                notes,
                ink: cleanInk(p.ink),
                links: cleanLinks(p.links, notes),
                tree: cleanTree(p.tree),
              };
            }),
        })),
    }));
  out.inbox.notes = cleanNotes(raw.inbox && raw.inbox.notes);
  out.inbox.ink = cleanInk(raw.inbox && raw.inbox.ink);
  out.inbox.links = cleanLinks(raw.inbox && raw.inbox.links, out.inbox.notes);
      if (!out.notebooks.length) {
    out.binders = [];
  }
  fixBoardParents(out);
  return out;
}

// A board points to one parent board. A missing parent, a self link or a loop
// would hide it, so clear the link and let the board sit at the top.
function fixBoardParents(doc = data) {
  const pages = [];
  for (const notebook of doc.notebooks || []) {
    for (const section of notebook.sections || []) {
      for (const page of section.pages || []) pages.push(page);
    }
  }
  const ids = new Set(pages.map((page) => page.id));
  for (const page of pages) {
    if (!page.parentId || !ids.has(page.parentId) || page.parentId === page.id) page.parentId = null;
  }
  for (const page of pages) {
    const seen = new Set([page.id]);
    let cursor = page.parentId;
    while (cursor) {
      if (seen.has(cursor)) {
        page.parentId = null;
        break;
      }
      seen.add(cursor);
      const holder = pages.find((item) => item.id === cursor);
      cursor = holder ? holder.parentId : null;
    }
  }
  return pages;
}

function cleanInk(raw) {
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

// A link is a string between two cards. The card the string starts on is below;
// the card it ends on is above. A card can carry many strings.
function cleanLinks(rawLinks, notes) {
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
      pin: LINK_PINS.some((p) => p.key === (style && style.pin)) ? style.pin : 'round',
      two: !!(style && style.two),
      no: Number(style && style.no) || 0,
      fromSpot: style && style.fromSpot,
      toSpot: style && style.toSpot,
      // Drop an end that points at a list item or a line that is gone.
      fromAnchor: cleanAnchor(style && style.fromAnchor, noteById.get(from)),
      toAnchor: cleanAnchor(style && style.toAnchor, noteById.get(to)),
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
  // A string and its reverse are one two-way string. It is drawn thicker.
  const mergedOut = mergeReverseLinks(out);
  // Keep a number on every string, so a badge at each end shows which string
  // it is. The number only goes up. A copy can hold one link twice, so keep
  // one copy and one number for each link.
  const pruned = pruneLinkLoops(mergedOut, notes);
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
    link.fromSpot = cleanSpot(link.fromSpot, nearestSpot(from, to));
    link.toSpot = cleanSpot(link.toSpot, nearestSpot(to, from));
    link.fromAnchor = cleanAnchor(link.fromAnchor, from);
    link.toAnchor = cleanAnchor(link.toAnchor, to);
  }
  return kept;
}

// A list card holds named items. A string can hold one item, not the card.
function cleanList(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter((item) => item && typeof item === 'object')
    .slice(0, 60)
    .map((item) => ({
      id: item.id ? String(item.id) : uid(),
      text: String(item.text == null ? '' : item.text).slice(0, 300),
    }));
  return {
    title: truncateTitle(raw.title) || '',
    items,
  };
}

// A document card holds named sections: headings, paragraphs, bullets,
// checks and highlighted text. Each section can hold a string.
const CHART_TYPES = [
  { v: 'bar', label: 'Bar' },
  { v: 'bar3d', label: 'Bar 3D' },
  { v: 'hbar', label: 'Bar flat' },
  { v: 'pie', label: 'Pie' },
  { v: 'pie3d', label: 'Pie 3D' },
  { v: 'donut', label: 'Donut' },
  { v: 'line', label: 'Line' },
  { v: 'area', label: 'Area' },
  { v: 'scatter', label: 'Scatter' },
];

const CHART_COLORS = ['#e8590c', '#1864ab', '#2b8a3e', '#c2255c', '#7048e8', '#0c8599', '#f08c00', '#5c940d', '#a61e4d', '#495057'];

function cleanChart(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = CHART_TYPES.some((item) => item.v === raw.type) ? raw.type : 'bar';
  const data = (Array.isArray(raw.data) ? raw.data : [])
    .filter((item) => item && typeof item === 'object')
    .slice(0, 12)
    .map((item) => ({ label: String(item.label == null ? '' : item.label).slice(0, 24), value: Number(item.value) || 0 }));
  return { type, data };
}

const DOC_KINDS = [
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

// {red}text{/} is coloured text. [label](url) is a link.
const INLINE_COLORS = { red: '#c92a2a', green: '#2b8a3e', blue: '#1864ab', orange: '#d9480f', purple: '#7048e8', grey: '#6b6b6b' };

function inlineNode(text) {
  const frag = document.createDocumentFragment();
  const raw = String(text == null ? '' : text);
  const re = /\{(red|green|blue|orange|purple|grey)\}([\s\S]*?)\{\/\}|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let last = 0;
  let hit = re.exec(raw);
  while (hit) {
    if (hit.index > last) frag.append(document.createTextNode(raw.slice(last, hit.index)));
    if (hit[1]) {
      const span = document.createElement('span');
      span.className = 'inline-color';
      span.style.color = INLINE_COLORS[hit[1]];
      span.textContent = hit[2];
      frag.append(span);
    } else {
      const link = document.createElement('a');
      link.href = hit[4];
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.draggable = false;
      link.textContent = hit[3];
      frag.append(link);
    }
    last = re.lastIndex;
    hit = re.exec(raw);
  }
  if (last < raw.length) frag.append(document.createTextNode(raw.slice(last)));
  return frag;
}

function formatDate(iso) {
  const at = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(at.getTime())) return String(iso || 'No date');
  return at.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// A document card holds named sections: headings, paragraphs, bullets,
// checks, highlights, quotes, code, tables, dates and files.
function cleanDoc(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kinds = DOC_KINDS.map((kind) => kind.v);
  const sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .filter((sec) => sec && typeof sec === 'object')
    .slice(0, 40)
    .map((sec) => ({
      id: sec.id ? String(sec.id) : uid(),
      kind: kinds.includes(sec.kind) ? sec.kind : 'p',
      text: String(sec.text == null ? '' : sec.text).slice(0, 400),
      checked: !!sec.checked,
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

// '' means a spot on the card edge. 'group' is the list title bar.
// 'item:<id>:left' and 'sec:<id>:right' are the two ends of one line.
function cleanAnchor(value, note) {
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
  return '';
}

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

function pruneLinkLoops(links, notes) {
  const byFrom = new Map();
  for (const link of links) {
    if (!byFrom.has(link.from)) byFrom.set(link.from, []);
    byFrom.get(link.from).push(link);
  }
  const keep = new Set(links);
  const state = new Map();
  const visit = (id) => {
    state.set(id, 1);
    for (const link of byFrom.get(id) || []) {
      if (!keep.has(link)) continue;
      const seen = state.get(link.to) || 0;
      if (seen === 1) keep.delete(link);
      else if (seen === 0) visit(link.to);
    }
    state.set(id, 2);
  };
  for (const note of notes) if (!state.get(note.id)) visit(note.id);
  return links.filter((link) => keep.has(link));
}

function cleanCapture(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = CAPTURE_TYPES.includes(raw.type) ? raw.type : 'Note';
  const rawImage = typeof raw.image === 'string' ? raw.image : '';
  const image = rawImage.startsWith('data:image/') && rawImage.length <= 1800000
    ? rawImage
    : /^img\/[a-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(rawImage) ? rawImage : '';
  return {
    type,
    form: FORM_NAMES.includes(raw.form) ? raw.form : CAPTURE_FORM[type],
    linkId: raw.linkId ? String(raw.linkId).slice(0, 80) : null,
    linkLabel: raw.linkLabel ? truncateTitle(raw.linkLabel) : '',
    linkKind: raw.linkKind ? String(raw.linkKind).slice(0, 20) : '',
    fileName: raw.fileName ? truncateTitle(raw.fileName) : '',
    mime: raw.mime ? String(raw.mime).slice(0, 80) : '',
    image,
  };
}

function cleanRichHtml(value) {
  const html = String(value == null ? '' : value);
  return html.length <= 700000 ? html : '';
}

const TAG_MAX = 24;
const TAGS_MAX = 8;
const TODOS_MAX = 20;
const TODO_TEXT_MAX = 200;

function cleanTodos(raw) {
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

function todosToText(list) {
  return cleanTodos(list)
    .map((task) => (task.done ? '[x] ' : '') + task.text)
    .join('\n');
}

function cleanTags(raw) {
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

// A card moves up the ladder: idea, sketch, outline, group ... product.
const STAGES = ['idea', 'sketch', 'outline', 'group', 'folder', 'binder', 'shelf', 'library', 'collection', 'volume', 'product'];
const STAGE_LABEL = {
  idea: 'Idea', sketch: 'Sketch', outline: 'Outline', group: 'Group', folder: 'Folder',
  binder: 'Binder', shelf: 'Shelf', library: 'Library', collection: 'Collection',
  volume: 'Volume', product: 'Product',
};

function cleanStage(value, noteClass) {
  const raw = String(value || '').toLowerCase();
  if (STAGES.includes(raw)) return raw;
  return noteClass === 'index' ? 'group' : 'idea';
}

// The manual part of the tree: strings the user told the tree to skip, and a
// hand-made order under one parent. The parent itself stays in parentId.
function cleanTree(raw) {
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

function activePage() {
  if (active.kind !== 'page') return null;
  const hit = findPage(active.pageId);
  return hit ? hit.page : null;
}

// Layer 2: a proposal. Each card gets at most one parent, with a reason and a
// score. Nothing is saved here, so moving a card or changing a title only
// changes the proposal.
function inferTree(notes, links) {
  const cards = notes.filter((n) => n.class === 'note');
  const byId = new Map(cards.map((n) => [n.id, n]));
  const best = new Map();
  const take = (childId, parentId, confidence, source, reason) => {
    if (childId === parentId) return;
    const seen = best.get(childId);
    if (seen && seen.confidence >= confidence) return;
    best.set(childId, { parentId, confidence, source, reason });
  };
  const rank = (note) => STAGES.indexOf(note.stage || 'idea');
  const prefix = (note) => {
    const hit = String(note.title || '').match(/^([A-Za-z][\w-]{1,16}):\s/);
    return hit ? hit[1].toLowerCase() : '';
  };
  // A pinned line belongs to its source document. This groups every pin from
  // the same document under one branch, and keeps the source in view.
  for (const note of cards) {
    if (!note.excerpt) continue;
    const docId = note.excerpt.docId || note.excerpt.cardId;
    if (docId && byId.has(docId)) take(note.id, docId, 100, 'source', 'pinned from this document');
  }
  // A string is the strongest signal after a source: it points from one card to another.
  for (const link of links) {
    if (!byId.has(link.from) || !byId.has(link.to)) continue;
    const no = link.no ? '#' + link.no + ' ' : '';
    take(link.from, link.to, link.two ? 80 : 95, 'string', no + 'points up');
    if (link.two) take(link.to, link.from, 55, 'string', no + 'goes both ways');
  }
  for (const child of cards) {
    for (const parent of cards) {
      if (child === parent) continue;
      const gap = rank(parent) - rank(child);
      if (gap > 0) {
        take(child.id, parent.id, Math.min(46, 18 + gap * 5), 'stage',
          (STAGE_LABEL[parent.stage] || 'Idea') + ' is higher than ' + (STAGE_LABEL[child.stage] || 'Idea'));
      }
      const above = parent.y + parent.h <= child.y + 30;
      if (above) {
        const left = Math.max(parent.x, child.x);
        const right = Math.min(parent.x + parent.w, child.x + child.w);
        const overlap = Math.max(0, right - left) / Math.max(1, Math.min(parent.w, child.w));
        const near = child.y - (parent.y + parent.h);
        if (overlap >= 0.55 && near <= 220) {
          take(child.id, parent.id, 20 + Math.round(overlap * 10), 'layout', 'card sits under it');
        }
      }
      const a = prefix(child);
      if (a && a === prefix(parent)) {
        take(child.id, parent.id, 30, 'title', 'same title prefix "' + a + ':"');
      }
    }
  }
  return best;
}

// Layer 3: merge. A stored parent is always first. An ignored string is skipped.
// A parent that would make a loop is dropped.
function finalTree(notes, links, overrides) {
  const cards = notes.filter((n) => n.class === 'note');
  const byId = new Map(cards.map((n) => [n.id, n]));
  const parentOf = new Map();
  for (const note of cards) {
    if (note.parentId && byId.has(note.parentId)) {
      parentOf.set(note.id, { parentId: note.parentId, confidence: 100, source: 'manual', reason: 'you set this parent' });
    }
  }
  const ignored = new Set((overrides && overrides.ignored) || []);
  for (const [childId, edge] of inferTree(cards, links)) {
    if (parentOf.has(childId) || !byId.has(edge.parentId)) continue;
    if (ignored.has(childId + '>' + edge.parentId)) continue;
    parentOf.set(childId, edge);
  }
  for (const childId of [...parentOf.keys()]) {
    let cursor = parentOf.get(childId);
    let steps = 0;
    const seen = new Set([childId]);
    while (cursor && steps < 40) {
      // Drop this edge only when it loops back to this same card. A loop
      // higher up belongs to another card and is dropped there.
      if (cursor.parentId === childId) {
        parentOf.delete(childId);
        break;
      }
      if (seen.has(cursor.parentId)) break;
      seen.add(cursor.parentId);
      cursor = parentOf.get(cursor.parentId);
      steps += 1;
    }
  }
  const children = new Map();
  for (const [childId, edge] of parentOf) {
    if (!children.has(edge.parentId)) children.set(edge.parentId, []);
    children.get(edge.parentId).push(childId);
  }
  const order = (overrides && overrides.order) || {};
  for (const list of children.values()) {
    list.sort((a, b) => {
      const one = byId.get(a);
      const two = byId.get(b);
      const rank = (id) => {
        const place = (order[parentOf.get(id).parentId] || []).indexOf(id);
        return place < 0 ? 9999 : place;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (one.y !== two.y) return one.y - two.y;
      return String(one.title).localeCompare(String(two.title));
    });
  }
  const rows = [];
  const seenIds = new Set();
  const walk = (id, depth) => {
    if (seenIds.has(id)) return;
    seenIds.add(id);
    const note = byId.get(id);
    if (!note) return;
    rows.push({ note, depth, edge: parentOf.get(id) || null });
    for (const kid of children.get(id) || []) walk(kid, depth + 1);
  };
  for (const note of cards) if (!parentOf.has(note.id)) walk(note.id, 0);
  for (const note of cards) if (!seenIds.has(note.id)) walk(note.id, 0);
  return { rows, parentOf };
}

const TREE_SOURCE = {
  string: 'String', stage: 'Stage', layout: 'Place', title: 'Title', source: 'Source', manual: 'You',
};

// The whole work as a tree: every binder, book, section, page and card. Here
// you can rename a row and move a page into another book or a card onto
// another board. Nothing here changes a card's place on its board.
let boardClosed = new Set();
const treeOpen = new Set();
const treeClosed = new Set();

function workTreeHtml() {
  const rows = [];
  const add = (depth, kind, id, title, extra) => rows.push(Object.assign({ depth, kind, id, title }, extra || {}));
  const countOf = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  // A sub-board sits under its parent board here too, with the board's own
  // fold box. A board goes in once, under the first parent that owns it.
  const pageTree = boardTree();
  const pageIds = new Set(pageTree.pages.map((entry) => entry.page.id));
  const placedPages = new Set();
  const pageRow = (page, level) => {
    if (placedPages.has(page.id)) return;
    placedPages.add(page.id);
    const pageKey = 'page:' + page.id;
    const openPage = treeOpen.has(pageKey);
    const count = (page.notes || []).filter((n) => n.class === 'note').length;
    const subs = (pageTree.children.get(page.id) || []).length;
    add(level, 'page', page.id, page.name, {
      pageId: page.id,
      fold: pageKey,
      open: openPage,
      count: countOf(count, 'card') + (subs ? ' · ' + countOf(subs, 'sub-board') : ''),
    });
    if (openPage) {
      const notes = (page.notes || []).filter((n) => n.class === 'note');
      const ids = new Set(notes.map((n) => n.id));
      const walk = (note, noteLevel) => {
        add(noteLevel, note.class === 'index' ? 'group' : 'card', note.id, displayTitle(note), { pageId: page.id });
        notes.filter((child) => child.parentId === note.id).forEach((child) => walk(child, noteLevel + 1));
      };
      notes.filter((note) => !note.parentId || !ids.has(note.parentId)).forEach((note) => walk(note, level + 1));
    }
    // A closed board still shows its sub-boards, so the shape stays readable.
    for (const child of pageTree.children.get(page.id) || []) pageRow(child.page, level + 1);
  };
  const bookRow = (notebook, depth) => {
    const bookKey = 'notebook:' + notebook.id;
    const openBook = !treeClosed.has(bookKey);
    add(depth, 'notebook', notebook.id, notebook.name, { fold: bookKey, open: openBook, count: countOf((notebook.sections || []).length, 'section') });
    if (!openBook) return;
    for (const section of notebook.sections || []) {
      const sectionKey = 'section:' + section.id;
      const openSection = !treeClosed.has(sectionKey);
      add(depth + 1, 'section', section.id, section.name, { fold: sectionKey, open: openSection, count: countOf((section.pages || []).length, 'board') });
      if (!openSection) continue;
      for (const page of section.pages || []) {
        const parent = page.parentId && pageIds.has(page.parentId) && page.parentId !== page.id ? page.parentId : null;
        if (parent) continue;
        pageRow(page, depth + 2);
      }
    }
  };
  for (const binder of data.binders) {
    const key = 'binder:' + binder.id;
    const openBinder = !treeClosed.has(key);
    add(0, 'binder', binder.id, binder.name, { fold: key, open: openBinder, count: countOf(data.notebooks.filter((nb) => nb.binderId === binder.id).length, 'book') });
    if (openBinder) data.notebooks.filter((nb) => nb.binderId === binder.id).forEach((nb) => bookRow(nb, 1));
  }
  const loose = data.notebooks.filter((nb) => !data.binders.some((b) => b.id === nb.binderId));
  if (loose.length) {
    const key = 'loose';
    const openLoose = !treeClosed.has(key);
    add(0, 'loose', '', 'No binder', { fold: key, open: openLoose, count: countOf(loose.length, 'book') });
    if (openLoose) loose.forEach((nb) => bookRow(nb, 1));
  }
  // A board in a loop still shows once, at the top of the work.
  for (const entry of pageTree.pages) if (!placedPages.has(entry.page.id)) pageRow(entry.page, 2);
  const books = data.notebooks.map((nb) => `<option value="${esc(nb.id)}">${esc(truncateTitle(nb.name))}</option>`).join('');
  const boards = allPages().map(({ page, notebook }) => `<option value="${esc(page.id)}">${esc(truncateTitle(page.name))} · ${esc(truncateTitle(notebook.name))}</option>`).join('');
  const title = { binder: 'Binder', notebook: 'Book', section: 'Section', page: 'Board', group: 'Group', card: 'Card' };
  const totalCards = allPages().reduce((sum, { page }) => sum + (page.notes || []).filter((n) => n.class === 'note').length, 0);
  return `<div class="tree-wrap work">
    <p class="tree-hint">${countOf(data.binders.length, 'binder')}, ${countOf(data.notebooks.length, 'book')}, ${countOf(allPages().length, 'board')}, ${countOf(totalCards, 'card')}. Click a box to open or close a branch.</p>
    <p class="tree-hint">The whole work as it sits. Rename changes a title. The menu on a board moves it to another book. The menu on a card moves it to another board and keeps its place.</p>
    ${rows.map((row) => {
      const acts = [];
      if (row.kind !== 'loose') acts.push(`<button type="button" class="tree-btn" data-tree-rename="${row.kind}:${esc(row.id)}">Rename</button>`);
      const fold = row.fold ? `<button type="button" class="tree-fold" data-tree-fold="${esc(row.fold)}" aria-label="${row.open ? 'Close' : 'Open'}">${row.open ? '▾' : '▸'}</button>` : '<span class="tree-fold-gap"></span>';
      if (row.kind === 'page') acts.push(`<select class="tree-move" data-move-page="${esc(row.id)}" title="Move this board to another book"><option value="">Move to book…</option>${books}</select>`);
      if (row.kind === 'card' || row.kind === 'group') acts.push(`<select class="tree-move" data-move-card="${esc(row.id)}" title="Move this card to another board"><option value="">Move to board…</option>${boards}</select>`);
      const opens = row.kind === 'page' ? ' data-card-kind="board"' : row.kind === 'card' ? ' data-card-kind="idea"' : '';
      const openId = row.kind === 'page' || row.kind === 'card' ? ` data-card-id="${esc(row.id)}"` : '';
      return `<div class="tree-row work ${row.kind}" style="--depth:${row.depth}"${opens}${openId} data-tree-kind="${row.kind}" data-tree-id="${esc(row.id)}">
        <span class="tree-name">${fold}<span class="tree-label">${esc(truncateTitle(row.title))}</span></span>
        <span class="tree-why">${title[row.kind] || ''}${row.count ? ' · ' + esc(row.count) : ''}</span>
        <span class="tree-acts">${acts.join('')}</span>
      </div>`;
    }).join('')}
  </div>`;
}

// A note anywhere in the work, with the page that holds it.
function findNoteAnywhere(id) {
  for (const notebook of data.notebooks) {
    for (const section of notebook.sections || []) {
      for (const page of section.pages || []) {
        const note = (page.notes || []).find((n) => n.id === id);
        if (note) return { note, page, notebook, section };
      }
    }
  }
  const inbox = (data.inbox.notes || []).find((n) => n.id === id);
  return inbox ? { note: inbox, page: null } : null;
}

async function renameInTree(kind, id) {
  let target = null;
  let title = '';
  if (kind === 'binder') {
    target = data.binders.find((b) => b.id === id);
    title = target ? target.name : '';
  } else if (kind === 'notebook') {
    target = data.notebooks.find((nb) => nb.id === id);
    title = target ? target.name : '';
  } else if (kind === 'section') {
    for (const notebook of data.notebooks) {
      const hit = (notebook.sections || []).find((s) => s.id === id);
      if (hit) { target = hit; break; }
    }
    title = target ? target.name : '';
  } else if (kind === 'page') {
    const hit = findPage(id);
    target = hit ? hit.page : null;
    title = target ? target.name : '';
  } else {
    const hit = findNoteAnywhere(id);
    target = hit ? hit.note : null;
    title = target ? displayTitle(target) : '';
  }
  if (!target) return;
  const next = await askName('Rename', title, 'The new name. The board keeps its cards.');
  if (next == null || !next.trim()) return;
  const clean = truncateTitle(next.trim());
  mark();
  if (kind === 'card' || kind === 'group') {
    target.title = clean;
    if (target.list && typeof target.list === 'object') target.list.title = clean;
  } else {
    target.name = clean;
  }
  persist();
  renderAll();
  renderSection();
  toast('Renamed to "' + clean + '".');
}

// Move a board into another book. The page takes its cards and strings with it.
function movePageToNotebook(pageId, notebookId) {
  const hit = findPage(pageId);
  const book = data.notebooks.find((nb) => nb.id === notebookId);
  if (!hit || !book || hit.notebook.id === notebookId) return;
  mark();
  const at = hit.section.pages.findIndex((p) => p.id === pageId);
  if (at < 0) return;
  const [page] = hit.section.pages.splice(at, 1);
  if (!book.sections.length) book.sections.push({ id: uid(), name: 'Notes', pages: [] });
  if (!Array.isArray(book.sections[0].pages)) book.sections[0].pages = [];
  book.sections[0].pages.push(page);
  persist();
  renderAll();
  renderSection();
  toast('Board "' + page.name + '" moved to ' + book.name + '.');
}

// Move a card, and its group children, to another board. The card keeps its
// place, so the new board shows it where it was. Strings stay on the old board.
function moveCardToPage(noteId, pageId) {
  const from = findNoteAnywhere(noteId);
  const to = findPage(pageId);
  if (!from || !to || (from.page && from.page.id === pageId)) return;
  mark();
  const source = from.page ? from.page.notes : data.inbox.notes;
  const ids = new Set([noteId]);
  const addKids = (id) => {
    for (const note of source) {
      if (note.parentId === id && !ids.has(note.id)) {
        ids.add(note.id);
        addKids(note.id);
      }
    }
  };
  addKids(noteId);
  const moving = [];
  for (const id of ids) {
    const at = source.findIndex((n) => n.id === id);
    if (at >= 0) moving.push(source.splice(at, 1)[0]);
  }
  if (!moving.length) return;
  for (const note of moving) {
    note.parentId = null;
    to.page.notes.push(note);
  }
  if (from.page) {
    from.page.links = (from.page.links || []).filter((l) => !ids.has(l.from) && !ids.has(l.to));
  }
  persist();
  renderAll();
  renderSection();
  toast(moving.length === 1 ? 'Card moved to "' + to.page.name + '".' : moving.length + ' cards moved to "' + to.page.name + '".');
}

// The explorer tree over one page: the proposal and the manual parent together.
function treeHtml() {
  if (sectionView === 'workbench') return workTreeHtml();
  const page = activePage();
  if (!page) return '<p class="section-empty">Open a board to see its tree.</p>';
  const notes = activeNotes();
  if (!notes.filter((n) => n.class === 'note').length) return '<p class="section-empty">This board has no cards yet.</p>';
  const { rows } = finalTree(notes, activeLinks(), page.tree || { ignored: [] });
  return `<div class="tree-wrap">
    <p class="tree-hint">Each branch shows why the tree put it there. Pin keeps a parent. Ignore drops one proposal.</p>
    ${rows.map(({ note, depth, edge }) => {
      const manual = edge && edge.source === 'manual';
      const why = edge
        ? `<span class="tree-why ${edge.source}">${esc(TREE_SOURCE[edge.source] || edge.source)} \u00b7 ${edge.confidence}% \u00b7 ${esc(edge.reason)}</span>`
        : '<span class="tree-why root">Root</span>';
      const acts = edge
        ? manual
          ? `<button type="button" class="tree-btn" data-tree-unpin="${esc(note.id)}">Unpin</button>`
          : `<button type="button" class="tree-btn" data-tree-pin="${esc(note.id)}>${esc(edge.parentId)}">Pin</button><button type="button" class="tree-btn" data-tree-ignore="${esc(note.id)}>${esc(edge.parentId)}">Ignore</button>`
        : '';
      return `<div class="tree-row${manual ? ' pinned' : ''}" data-card-kind="idea" data-card-id="${esc(note.id)}" style="--depth:${depth};--c:${colorHex(note.color)}">
        <span class="tree-name">${esc(truncateTitle(displayTitle(note)))}</span>
        ${why}
        <span class="tree-acts">${acts}</span>
      </div>`;
    }).join('')}
  </div>`;
}

// A pin point ties one line of a document to one card on the board. It keeps a
// short quote and the text on each side, so it still finds the line after the
// document is edited.
function cleanExcerpt(raw) {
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

function cleanNotes(list) {
  const notes = (Array.isArray(list) ? list : []).filter((n) => n && n.id)
    .map((n) => ({
      id: String(n.id),
      class: n.class === 'index' ? 'index' : 'note',
      text: String(n.text == null ? '' : n.text).slice(0, 20000),
      title: truncateTitle(n.title),
      subcategory: truncateTitle(n.subcategory) || 'General',
      info: String(n.info == null ? '' : n.info).slice(0, 2000),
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
      restedAt: Number.isFinite(Number(n.restedAt)) && Number(n.restedAt) > 0 ? Number(n.restedAt) : null,
      flowParentId: n.flowParentId ? String(n.flowParentId) : null,
      html: cleanRichHtml(n.html),
      parentId: n.parentId ? String(n.parentId) : null,
      x: number(n.x, 100),
      y: number(n.y, 100),
      w: Math.min(900, Math.max(130, number(n.w, 230))),
      h: Math.min(700, Math.max(70, number(n.h, 150))),
      color: isColor(n.color) ? n.color : 'yellow',
      capture: cleanCapture(n.capture),
    }));
  const ids = new Set(notes.map((n) => n.id));
  const byId = new Map(notes.map((n) => [n.id, n]));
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
    if (n.class === 'index' && !n.title.trim()) n.title = 'Untitled group';
    if (n.class === 'note' && !n.title.trim()) n.title = truncateTitle(contentTitle(n));
  }
  return notes;
}

function number(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || saved.format !== 'syncraft' || !saved.data) return null;
    return saved;
  } catch {
    return null;
  }
}

function applySaved(saved) {
  data = normalize(saved.data);
  if (saved.ui) {
    expanded = new Set(Array.isArray(saved.ui.expanded) ? saved.ui.expanded : []);
    outlineCollapsed = new Set(Array.isArray(saved.ui.outlineCollapsed) ? saved.ui.outlineCollapsed : []);
    const boardIds = new Set(allPages().map((entry) => entry.page.id));
    boardClosed = new Set(Array.isArray(saved.ui.boardClosed)
      ? saved.ui.boardClosed.filter((id) => typeof id === 'string' && boardIds.has(id)).slice(0, 400)
      : []);
    const sections = saved.ui.outlineSections;
    if (sections && typeof sections === 'object') {
      outlineSections = {
        board: sections.board !== false,
        loose: sections.loose !== false,
        resting: sections.resting !== false,
      };
    }
    if (['board', 'list', 'explorer', 'sheet', 'tree', 'pie', 'calendar'].includes(saved.ui.sectionMode)) sectionMode = saved.ui.sectionMode;
    const sort = saved.ui.sheetSort;
    if (sort && ['name', 'kind', 'stageKey', 'depth', 'strings'].includes(sort.key) && (sort.dir === 1 || sort.dir === -1)) sheetSort = { key: sort.key, dir: sort.dir };
    if (saved.ui.lastBoardId && typeof saved.ui.lastBoardId === 'string') lastBoardId = saved.ui.lastBoardId;
    if (saved.ui.active && (saved.ui.active.kind === 'inbox' || saved.ui.active.kind === 'page')) active = saved.ui.active;
    if (active.kind === 'page') lastBoardId = active.pageId;
  }
  ensureActive();
  // The open group comes back too. Drop it when the work is gone.
  const open = saved.ui && saved.ui.open;
  if (open) {
    const stack = Array.isArray(open.stack) ? open.stack.filter((id) => typeof id === 'string') : [];
    const ids = [open.parent, ...stack].filter(Boolean);
    const valid = ids.length > 0 && ids.every((id) => {
      const item = findActiveNote(id);
      return !!item && item.class === 'index';
    });
    if (valid) {
      viewParent = open.parent || null;
      indexStack = stack;
    }
  }
}

const boot = load();
if (boot) {
  applySaved(boot);
} else {
  data = sample();
  const page = data.notebooks[0] && data.notebooks[0].sections[0] && data.notebooks[0].sections[0].pages[0];
  if (page) {
    active = { kind: 'page', pageId: page.id };
    lastBoardId = page.id;
    expanded.add('binder:b-studio');
    expanded.add('nb:nb-field');
    expanded.add('sec:sec-boards');
  }
}
ensureActive();
openViewSaved = openViewKey();

function ensureActive() {
  if (active.kind === 'page' && !findPage(active.pageId)) active = { kind: 'inbox' };
  if (active.kind !== 'page') active = { kind: 'inbox' };
}

function persist() {
  const saved = {
    format: 'syncraft',
    version: 1,
    data,
    ui: {
      expanded: [...expanded],
      outlineCollapsed: [...outlineCollapsed],
      boardClosed: [...boardClosed],
      outlineSections,
      sectionMode,
      sheetSort,
      lastBoardId,
      active,
      open: { parent: viewParent, stack: indexStack },
    },
    savedAt: Date.now(),
  };
  let stored = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    stored = false;
  }
  // Guest mode stops here. With a server setting, a slow timer sends the same
  // document up, so a drag never waits for the network.
  if (stored) queueSync();
  // The same document goes to this app's own database. That copy comes back
  // when localStorage is cleared or full.
  saveToIDB(saved)
    .then((savedInDB) => {
      if (!stored && !savedInDB) toast('Could not save in this browser. Export a copy to keep your work.');
    })
    .catch(() => {});
  return stored;
}

let syncRev = 0;
let syncTimer = 0;
let syncBusy = false;
let syncWarned = false;

function queueSync() {
  if (!syncConfig()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 1200);
}

async function runSync() {
  syncTimer = 0;
  const cfg = syncConfig();
  if (!cfg || syncBusy) return;
  syncBusy = true;
  try {
    const doc = load();
    if (!doc) return;
    const out = await pushBoard(cfg, doc, syncRev);
    if (out.conflict) {
      if (!syncWarned) {
        syncWarned = true;
        toast('The server copy is newer. Your work stays here.');
      }
      return;
    }
    syncRev = out.revision;
    syncWarned = false;
  } catch (err) {
    console.warn('Syncraft sync: the push failed.', err);
  } finally {
    syncBusy = false;
  }
}

// On open, take the server copy when it is newer than this browser's copy.
async function startSync() {
  const cfg = syncConfig();
  if (!cfg) return;
  try {
    const remote = await pullBoard(cfg);
    syncRev = remote.revision || 0;
    const board = remote.board;
    if (!board || board.format !== 'syncraft' || !board.data) return;
    const localAt = Number((load() || {}).savedAt) || 0;
    if ((Number(board.savedAt) || 0) <= localAt) return;
    applySaved(board);
    renderAll();
    fitSoon();
    toast('The server copy is newer. It is on this screen now.');
  } catch (err) {
    console.warn('Syncraft sync: the pull failed.', err);
  }
}

function openViewKey() {
  return `${active.kind}:${active.pageId || ''}|${viewParent || ''}|${indexStack.join('>')}`;
}

// A view change is not a data change, so save it on its own, once the moves stop.
function saveOpenView() {
  const key = openViewKey();
  if (key === openViewSaved) return;
  openViewSaved = key;
  clearTimeout(openViewTimer);
  openViewTimer = setTimeout(() => {
    openViewTimer = 0;
    persist();
  }, 400);
}

function mark() {
  undoStack.push(JSON.stringify({ data, active }));
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
  renderHistoryButtons();
}

function renderHistoryButtons() {
  const undoBtn = $('undo-btn');
  const redoBtn = $('redo-btn');
  if (undoBtn) undoBtn.disabled = undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = redoStack.length === 0;
}

/* ----------------------------------------------------------------- lookup */

function findPage(id) {
  for (const notebook of data.notebooks) {
    for (const section of notebook.sections) {
      const page = section.pages.find((p) => p.id === id);
      if (page) return { page, section, notebook };
    }
  }
  return null;
}

function allPages() {
  const out = [];
  for (const notebook of data.notebooks) {
    for (const section of notebook.sections) {
      for (const page of section.pages) out.push({ page, section, notebook });
    }
  }
  return out;
}

function activeInfo() {
  ensureActive();
  if (active.kind === 'inbox') {
    return { notes: data.inbox.notes, title: 'Inbox', isInbox: true, crumb: '<b>Inbox</b>' };
  }
  const hit = findPage(active.pageId);
  if (!hit) {
    active = { kind: 'inbox' };
    return activeInfo();
  }
  const binder = hit.notebook.binderId ? data.binders.find((b) => b.id === hit.notebook.binderId) : null;
  const parts = [];
  if (binder) parts.push(esc(binder.name));
  parts.push(esc(hit.notebook.name));
  parts.push(esc(hit.section.name));
  const crumb =
    parts.map((p) => p + '<span class="sep">/</span>').join('') +
    `<span class="dot" style="background:${hit.notebook.color}"></span><b>${esc(hit.page.name)}</b>`;
  return { notes: hit.page.notes, title: hit.page.name, ...hit, crumb };
}

function activeNotes() {
  return activeInfo().notes;
}

function shownNotes() {
  const parent = viewParent || null;
  return activeInfo().notes.filter((n) => (n.parentId || null) === parent);
}

function activeLinks() {
  if (active.kind === 'inbox') {
    if (!Array.isArray(data.inbox.links)) data.inbox.links = [];
    return data.inbox.links;
  }
  const hit = findPage(active.pageId);
  if (!hit) return [];
  if (!Array.isArray(hit.page.links)) hit.page.links = [];
  return hit.page.links;
}

function findActiveNote(id) {
  return activeNotes().find((n) => n.id === id);
}

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const RICH_TAGS = new Set(['p', 'div', 'br', 'span', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sub', 'sup', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'hr', 'font']);
const RICH_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'link', 'meta', 'title', 'svg', 'math', 'template', 'noscript', 'head']);
const RICH_ATTRS = {
  a: ['href', 'title'],
  img: ['src', 'alt', 'width', 'height'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
  table: ['border', 'cellpadding', 'cellspacing', 'data-cre-page'],
  font: ['color', 'face', 'size'],
};

function splitStyle(value) {
  const out = [];
  let part = '';
  let quote = '';
  let depth = 0;
  for (const ch of String(value || '')) {
    if (quote) {
      part += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      part += ch;
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ';' && depth === 0) {
      out.push(part);
      part = '';
      continue;
    }
    part += ch;
  }
  if (part) out.push(part);
  return out;
}

function cleanStyle(value) {
  return splitStyle(value)
    .filter((part) => {
      const at = part.indexOf(':');
      if (at < 1) return false;
      const name = part.slice(0, at).trim();
      const val = part.slice(at + 1).trim();
      const url = /url\(\s*["']?([^)"']+)["']?\s*\)/i.exec(val);
      const dataImage = url && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(url[1]);
      return /^[a-z-]+$/i.test(name) && !/^(position|inset|top|right|bottom|left|z-index|transform|behavior)$/i.test(name) && val && (!url || dataImage) && !/expression|javascript:|@import/i.test(val);
    })
    .slice(0, 40)
    .join(';')
    .slice(0, 300000);
}

function sanitizeRich(html) {
  const src = String(html || '');
  if (!src) return '';
  const doc = new DOMParser().parseFromString(src, 'text/html');
  const out = doc.createElement('div');
  const walk = (node, into) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        into.append(doc.createTextNode(child.textContent));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (RICH_DROP.has(tag)) continue;
      if (!RICH_TAGS.has(tag)) {
        walk(child, into);
        continue;
      }
      const el = doc.createElement(tag);
      for (const name of ['style', ...(RICH_ATTRS[tag] || [])]) {
        const val = child.getAttribute(name);
        if (!val) continue;
        if (name === 'style') {
          const clean = cleanStyle(val);
          if (clean) el.setAttribute('style', clean);
        } else if (name === 'href') {
          if (/^(https?:|mailto:|tel:|#)/i.test(val)) {
            el.setAttribute('href', val);
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
          }
        } else if (name === 'src') {
          if (/^(https?:|data:image\/(png|jpe?g|gif|webp|svg\+xml);)/i.test(val)) el.setAttribute('src', val);
        } else if (name === 'data-cre-page') {
          el.setAttribute(name, val.slice(0, 300000));
        } else if (['width', 'height', 'colspan', 'rowspan', 'border', 'cellpadding', 'cellspacing', 'size'].includes(name)) {
          if (/^\d{1,4}$/i.test(val)) el.setAttribute(name, val);
        } else {
          el.setAttribute(name, val.slice(0, 300));
        }
      }
      walk(child, el);
      into.append(el);
    }
  };
  walk(doc.body, out);
  out.querySelectorAll('a:empty, b:empty, i:empty, u:empty, span:empty').forEach((x) => x.remove());
  return out.innerHTML;
}

function textToHtml(text) {
  const value = String(text || '').trim();
  if (!value) return '<p><br></p>';
  return value
    .split(/\n{2,}/)
    .map((part) => `<p>${esc(part).replaceAll('\n', '<br>')}</p>`)
    .join('');
}

/* ------------------------------------------------------------------ render */

function renderAll() {
  renderHistoryButtons();
  renderCrumbs();
  renderTree();
  renderBoard();
  renderInk();
  renderFlow();
  renderChrome();
  renderLinkPanel();
  renderTodoPanel();
  renderRail();
  renderTabs();
  renderCats();
  renderSection();
  renderTopColors();
  paintSwatches();
  saveOpenView();
}

function renderCrumbs() {
  if (sectionView) {
    const form = formFor(sectionView);
    const tab = form ? { label: form.name, color: form.color } : CATS.find((t) => t.key === sectionView);
    crumbsEl.classList.remove('inside');
    crumbsEl.innerHTML = `<span class="crumb-page"><span class="dot" style="background:${tab ? tab.color : '#ffd166'}"></span><b>${tab ? tab.label : 'Section'}</b></span>`;
    return;
  }
  let html = '';
  if (active.kind === 'inbox') {
    html = '<span class="crumb-page"><b>Inbox</b></span>';
  } else {
    const hit = findPage(active.pageId);
    if (hit) {
      const binder = hit.notebook.binderId ? data.binders.find((b) => b.id === hit.notebook.binderId) : null;
      const ancestors = [];
      if (binder) ancestors.push(binder.name);
      ancestors.push(hit.notebook.name, hit.section.name);
      html = ancestors
        .map((name) => `<span class="crumb-anc">${esc(name)}<span class="sep">/</span></span>`)
        .join('');
      html += `<span class="crumb-page"><span class="dot" style="background:${hit.notebook.color}"></span><b>${esc(hit.page.name)}</b></span>`;
    }
  }
  indexStack.forEach((id, i) => {
    const item = findActiveNote(id);
    if (!item || item.class !== 'index') return;
    const last = i === indexStack.length - 1 ? ' crumb-last' : '';
    html += `<span class="crumb-here${last}"><span class="sep">/</span><span class="badge-sm">Group</span> <b>${esc(displayTitle(item))}</b></span>`;
  });
  crumbsEl.classList.toggle('inside', indexStack.length > 0);
  crumbsEl.innerHTML = html;
}

function renderChrome() {
  for (const id of [...selected]) if (!findActiveNote(id)) selected.delete(id);
  if (sel && !selected.has(sel)) sel = selected.values().next().value || null;
  const count = selected.size;
  const wrap = $('wrap');
  wrap.hidden = count < 2;
  wrap.textContent = count > 1 ? `Wrap ${count}` : 'Wrap';
  $('back').hidden = indexStack.length === 0;
  renderSizePanel();
}

function renderSizePanel() {
  const note = !sectionView && selected.size === 1 ? findActiveNote(sel) : null;
  sizePanel.hidden = !note;
  if (!note) return;
  sizeW.value = note.w;
  sizeH.value = note.h;
}

const NOTE_MIN_W = 130;
const NOTE_MIN_H = 70;
const NOTE_MAX_W = 900;
const NOTE_MAX_H = 700;

function fitElementSize(el, width, height) {
  let w = Math.min(NOTE_MAX_W, Math.max(NOTE_MIN_W, Math.round(width)));
  let h = Math.min(NOTE_MAX_H, Math.max(NOTE_MIN_H, Math.round(height)));
  if (!el) return { w, h };

  for (let pass = 0; pass < 2; pass += 1) {
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    let needW = w;
    let needH = h;
    for (const child of el.children) {
      if (child.classList.contains('note-tape') || child.classList.contains('note-resize')) continue;
      const style = getComputedStyle(child);
      if (style.position === 'absolute') continue;
      const bottom = child.offsetTop + Math.max(child.offsetHeight, child.scrollHeight || 0) + (parseFloat(style.marginBottom) || 0);
      needH = Math.max(needH, bottom);
    }
    const text = el.querySelector('.note-text');
    if (text && text.scrollWidth > text.clientWidth) needW = Math.max(needW, w + text.scrollWidth - text.clientWidth);
    needW = Math.min(NOTE_MAX_W, Math.max(w, Math.ceil(needW)));
    needH = Math.min(NOTE_MAX_H, Math.max(h, Math.ceil(needH)));
    const stable = needW === w && needH === h;
    w = needW;
    h = needH;
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    if (stable) break;
  }
  return { w, h };
}

function applySize() {
  const note = selected.size === 1 ? findActiveNote(sel) : null;
  if (!note) return;
  const w = Math.min(NOTE_MAX_W, Math.max(NOTE_MIN_W, Math.round(Number(sizeW.value) || note.w)));
  const h = Math.min(NOTE_MAX_H, Math.max(NOTE_MIN_H, Math.round(Number(sizeH.value) || note.h)));
  const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
  const fitted = fitElementSize(el, w, h);
  if (fitted.w === note.w && fitted.h === note.h) return;
  mark();
  note.w = fitted.w;
  note.h = fitted.h;
  persist();
  renderBoard();
  selectNote(note.id);
  toast(fitted.w !== w || fitted.h !== h ? 'Box size set to fit the content.' : 'Box size set.');
}

const LAYERS = FORM_NAMES;

const RAIL_VIEW = {
  idea: 'form-1',
  sketch: 'form-2',
  outline: 'form-3',
  group: 'groups',
  folder: 'folders',
  binder: 'binders',
  shelf: 'shelves',
  library: 'workbench',
};

const SECTION_LAYER = {
  workbench: 'library',
  shelves: 'shelf',
  binders: 'binder',
  folders: 'folder',
  boards: 'folder',
  groups: 'group',
  loose: 'idea',
};

function currentLayer() {
  const form = formFor(sectionView);
  if (form) return form.name.toLowerCase();
  if (sectionView && SECTION_LAYER[sectionView]) return SECTION_LAYER[sectionView];
  if (active.kind === 'inbox') return 'idea';
  if (indexStack.length) return 'group';
  return 'folder';
}

function renderRail() {
  if (!railList) return;
  const here = currentLayer();
  railList.innerHTML = LAYERS.map((name) => {
    const on = name.toLowerCase() === here;
    const attrs = on ? ' title="You are at the ' + name + ' layer" aria-current="step"' : '';
    return `<li class="${on ? 'on' : ''}"${attrs}><button type="button" data-layer="${name}">${name}</button></li>`;
  }).join('');
}

// The rail shows the ladder. A click shows the work at that layer.
function openLayer(name) {
  const key = RAIL_VIEW[name.toLowerCase()];
  if (!key) {
    toast(`No list at the ${name} layer yet.`);
    return;
  }
  openSection(key);
}

const CATS = [
  { key: 'workbench', label: 'Workbench', color: '#ffd166' },
  { key: 'shelves', label: 'Shelves', color: '#ffd166' },
  { key: 'binders', label: 'Binders', color: '#ef6f6c' },
  { key: 'folders', label: 'Folders', color: '#6fb3ff' },
  { key: 'boards', label: 'Boards', color: '#8ad07a' },
  { key: 'groups', label: 'Groups', color: '#f4a7b9' },
  { key: 'loose', label: 'Loose', color: '#ffd166' },
  { key: 'resting', label: 'Resting', color: '#9aa0aa' },
];

const FORMS = [
  { n: 1, name: 'Idea', made: 'one thought', adds: 'the raw thought', status: 'built', to: 'loose', color: '#ffd166', note: 'One thought on a board.' },
  { n: 2, name: 'Sketch', made: 'the idea', adds: 'a rough shape', status: 'not built', color: '#ef6f6c', note: 'A quick shape for the thought. Lines, not words.' },
  { n: 3, name: 'Outline', made: 'the sketch', adds: 'headings and order', status: 'not built', color: '#6fb3ff', note: 'Headings that put the thought in order.' },
  { n: 4, name: 'Group', made: 'outlines', adds: 'siblings under one name', status: 'built', to: 'groups', color: '#f4a7b9', note: 'Ideas that belong together, under one name.' },
  { n: 5, name: 'Folder', made: 'groups and pages', adds: 'a place to keep them', status: 'partly', to: 'folders', color: '#6fb3ff', note: 'A place that holds groups and boards.' },
  { n: 6, name: 'Binder', made: 'folders', adds: 'section tabs', status: 'partly', to: 'binders', color: '#ef6f6c', note: 'Folders with tabs, like a notebook.' },
  { n: 7, name: 'Shelf', made: 'binders', adds: 'a row of binders', status: 'partly', to: 'shelves', color: '#ffd166', note: 'A row of binders in one place.' },
  { n: 8, name: 'Library', made: 'shelves', adds: 'the whole body of work', status: 'not built', color: '#8ad07a', note: 'All the shelves, seen as one body of work.' },
  { n: 9, name: 'Collection', made: 'pieces from many works', adds: 'one purpose', status: 'not built', color: '#f4a7b9', note: 'Chosen pieces from many works, for one purpose.' },
  { n: 10, name: 'Volume', made: 'the collection', adds: 'the bound work', status: 'not built', color: '#ef6f6c', note: 'The collection, bound as one work.' },
  { n: 11, name: 'Product', made: 'the volume', adds: 'release', status: 'not built', color: '#8ad07a', note: 'The volume, released for someone to use.' },
];

const FORM_TABS = FORMS.map((form) => ({ key: `form-${form.n}`, label: form.name, color: form.color, form }));

function formFor(key) {
  if (!key) return null;
  return FORMS.find((f) => `form-${f.n}` === key) || null;
}

function renderTabs() {
  if (!tabsEl) return;
  const anyOn = FORM_TABS.some((tab) => tab.key === sectionView);
  tabsEl.innerHTML = FORM_TABS.map((tab, i) => {
    const on = tab.key === sectionView;
    return `<button class="tab" role="tab" data-tab="${tab.key}" aria-selected="${on}" aria-controls="section-view" tabindex="${on || (!anyOn && i === 0) ? 0 : -1}" style="--c:${tab.color}" title="Form ${tab.form.n}: ${tab.form.name}"><span class="tdot" aria-hidden="true"></span>${tab.label}</button>`;
  }).join('');
  settleBar(tabsEl);
}

function renderCats() {
  if (!catsEl) return;
  catsEl.innerHTML = '<span class="cats-label">Categories</span>' + CATS.map((cat) => {
    const on = sectionView === cat.key || (!sectionView && cat.key === 'boards');
    return `<button class="cat" data-cat="${cat.key}" aria-pressed="${on}" style="--c:${cat.color}"><span class="tdot" aria-hidden="true"></span>${cat.label}</button>`;
  }).join('');
  settleBar(catsEl);
}

function revealActive(bar) {
  const active = bar.querySelector('[aria-selected="true"], [aria-pressed="true"]');
  if (!active) return;
  const left = active.offsetLeft;
  const right = left + active.offsetWidth;
  if (left < bar.scrollLeft) bar.scrollLeft = Math.max(0, left - 8);
  else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth + 8;
}

function updateBarArrows() {
  for (const id of ['tabs', 'cats']) {
    const bar = $(id);
    if (!bar) continue;
    const wrap = bar.parentElement;
    const can = bar.scrollWidth > bar.clientWidth + 1;
    for (const btn of wrap.querySelectorAll('.bar-arrow')) {
      btn.hidden = !can;
      const dir = Number(btn.dataset.dir);
      btn.disabled = can && (dir < 0
        ? bar.scrollLeft <= 1
        : bar.scrollLeft >= bar.scrollWidth - bar.clientWidth - 1);
    }
  }
}

function settleBar(bar) {
  updateBarArrows();
  revealActive(bar);
  updateBarArrows();
}

function openSection(key, focusId = null) {
  sectionView = key;
  pendingFocusCard = focusId;
  sel = null;
  selected.clear();
  renderAll();
  if (sectionViewEl && !sectionViewEl.hidden) {
    sectionViewEl.querySelector('[data-back-board]')?.focus({ preventScroll: true });
  }
}

function backToBoard() {
  sectionView = null;
  indexStack = [];
  viewParent = null;
  renderAll();
  fitSoon();
}

function renderSection() {
  const on = !!sectionView;
  document.body.classList.toggle('sectioning', on);
  if (!sectionViewEl) return;
  if (!on) {
    sectionViewEl.hidden = true;
    sectionViewEl.replaceChildren();
    return;
  }
  const form = formFor(sectionView);
  const tab = form ? { label: form.name, color: form.color } : CATS.find((t) => t.key === sectionView) || { label: 'Section', color: '#ffd166' };
  const cards = form ? formCards(form) : sectionCards(sectionView);
  const boardCount = sectionView === 'boards' ? allPages().length : 0;
  const count = form
    ? `Form ${form.n} of 11 · ${form.status}`
    : sectionView === 'workbench'
      ? '11 forms · whole workbench'
      : sectionView === 'boards'
        ? plural(boardCount, 'board')
        : cards.length === 1 ? '1 entry' : `${cards.length} entries`;
  sectionViewEl.hidden = false;
  sectionViewEl.scrollTop = 0;
  const head =
    `<div class="section-head">
      <div class="section-title">
        <span class="section-kicker">${count}</span>
        <h2>${tab.label}</h2>
        <p>${esc(form ? form.note : sectionBlurb(sectionView))}</p>
      </div>
      <div class="section-tools">
        <div class="view-switch" role="group" aria-label="View">
          <button type="button" data-view-mode="board" class="${sectionMode === 'board' ? 'on' : ''}" aria-pressed="${sectionMode === 'board'}">Board</button>
          <button type="button" data-view-mode="list" class="${sectionMode === 'list' ? 'on' : ''}" aria-pressed="${sectionMode === 'list'}">List</button>
          <button type="button" data-view-mode="explorer" class="${sectionMode === 'explorer' ? 'on' : ''}" aria-pressed="${sectionMode === 'explorer'}">Explorer</button>
          <button type="button" data-view-mode="sheet" class="${sectionMode === 'sheet' ? 'on' : ''}" aria-pressed="${sectionMode === 'sheet'}">Sheet</button>
          <button type="button" data-view-mode="tree" class="${sectionMode === 'tree' ? 'on' : ''}" aria-pressed="${sectionMode === 'tree'}">Tree</button>
          <button type="button" data-view-mode="pie" class="${sectionMode === 'pie' ? 'on' : ''}" aria-pressed="${sectionMode === 'pie'}">Pie</button>
          <button type="button" data-view-mode="calendar" class="${sectionMode === 'calendar' ? 'on' : ''}" aria-pressed="${sectionMode === 'calendar'}">Calendar</button>
        </div>
        <button class="section-back" data-back-board="1">← Back to board</button>
      </div>
    </div>`;
  const gridClass = sectionView === 'workbench' ? 'section-grid workbench-grid' : 'section-grid';
  if (form) {
    const shownForm = form.status === 'not built' && cards.some((card) => card.kind === 'capture')
      ? { ...form, status: 'captured items only' }
      : form;
    sectionViewEl.innerHTML = head + formFactsHtml(shownForm) + sectionBodyHtml(cards, gridClass, formEmpty(form));
    applyFocusCard();
    return;
  }
  sectionViewEl.innerHTML = head + sectionBodyHtml(cards, gridClass, sectionEmpty(sectionView), sectionView === 'boards');
  applyFocusCard();
}

// The same work in three views: cards, a list, or a tree of kinds.
function sectionBodyHtml(cards, gridClass, emptyText, nested) {
  if (!cards.length) return `<p class="section-empty">${esc(emptyText)}</p>`;
  if (sectionMode === 'list') {
    return `<div class="section-list">
      <div class="section-list-head"><span>Kind</span><span>Name</span><span>Details</span></div>
      ${cards.map((card) => `
      <div class="section-row" role="button" tabindex="0" data-card-kind="${card.kind}" data-card-id="${esc(card.id)}" style="--c:${card.color};--depth:${card.depth || 0};margin-left:${(card.depth || 0) * 18}px">
        <span class="row-kicker">${card.fold ? `<button type="button" class="row-fold" data-board-fold="${esc(card.fold)}" aria-label="${card.closed ? 'Open' : 'Close'} this board">${card.closed ? '▸' : '▾'}</button>` : ''}${esc(card.kicker)}</span>
        <b>${esc(truncateTitle(card.title))}${card.sub ? `<button type="button" class="row-sub" data-board-child="${esc(card.sub)}" title="Add a sub-board under this board">+ sub</button>` : ''}</b>
        <span class="row-meta">${esc(card.meta)}</span>
      </div>`).join('')}</div>`;
  }
  if (sectionMode === 'sheet') return sheetHtml(cards);
  if (sectionMode === 'tree') return treeHtml();
  if (sectionMode === 'pie') return pieHtml(cards);
  if (sectionMode === 'calendar') return calendarHtml(cards);
  if (sectionMode === 'explorer') {
    const groups = new Map();
    for (const card of cards) {
      if (!groups.has(card.kind)) groups.set(card.kind, []);
      groups.get(card.kind).push(card);
    }
    return `<div class="section-explorer">${[...groups.entries()].map(([kind, list]) => `
      <section class="explorer-group">
        <h3>${esc(explorerLabel(kind))} <span>${list.length}</span></h3>
        ${list.map((card) => `
          <button type="button" class="section-row flat" data-card-kind="${card.kind}" data-card-id="${esc(card.id)}" style="--c:${card.color}">
            <b>${esc(truncateTitle(card.title))}</b>
            <span class="row-meta">${esc(card.meta)}</span>
          </button>`).join('')}
      </section>`).join('')}</div>`;
  }
  if (nested && cards.some((card) => card.kind === 'board')) return boardGridHtml(cards, gridClass);
  return `<div class="${gridClass}">${cards.map(sectionCardHtml).join('')}</div>`;
}

const STAGE_HEX = {
  idea: '#ffd166', sketch: '#ef6f6c', outline: '#6fb3ff', group: '#f4a7b9',
  folder: '#6fb3ff', binder: '#ef6f6c', shelf: '#ffd166', library: '#8ad07a',
  collection: '#f4a7b9', volume: '#ef6f6c', product: '#8ad07a',
};

// One row of the sheet view. The stage and the string count come from the
// same card the board draws, so no view keeps its own copy.
// How deep a card sits in the merged tree. The list view indents with it.
function treeDepth(parentOf, id) {
  let depth = 0;
  let cursor = parentOf.get(id);
  while (cursor && depth < 30) {
    depth += 1;
    cursor = parentOf.get(cursor.parentId);
  }
  return depth;
}

function sheetRow(card, tree) {
  const note = findActiveNote(card.id);
  const links = activeLinks();
  let depth = 0;
  let parentName = '';
  if (note && tree) {
    let cursor = tree.parentOf.get(note.id);
    while (cursor && depth < 30) {
      depth += 1;
      if (cursor.parentId) parentName = cursor.parentId;
      cursor = tree.parentOf.get(cursor.parentId);
    }
    const parent = parentName ? findActiveNote(parentName) : null;
    parentName = parent ? truncateTitle(displayTitle(parent)) : '';
  }
  return {
    id: card.id,
    // The type ('board', 'group', 'loose') opens the card. The kicker is text.
    kind: card.kind || '',
    kicker: card.kicker || '',
    name: card.title || '',
    color: card.color,
    stageKey: note ? note.stage : '',
    stage: note ? STAGE_LABEL[note.stage] || '' : '',
    strings: note ? links.filter((link) => link.from === note.id || link.to === note.id).length : 0,
    subs: Number(card.subs) || 0,
    depth,
    parentName,
  };
}

function sheetHtml(cards) {
  if (!cards.length) return '<p class="section-empty">Nothing here yet.</p>';
  const page = activePage();
  const tree = page ? finalTree(activeNotes(), activeLinks(), page.tree || { ignored: [] }) : null;
  const rows = cards.map((card) => sheetRow(card, tree));
  const key = sheetSort.key;
  const dir = sheetSort.dir;
  rows.sort((a, b) => {
    const pick = (row) => (key === 'strings' || key === 'depth' ? row[key] : String(row[key] || '').toLowerCase());
    const one = pick(a);
    const two = pick(b);
    return (one < two ? -1 : one > two ? 1 : 0) * dir;
  });
  const head = (label, name) => `<button type="button" class="sheet-sort${key === name ? ' on' : ''}" data-sort-key="${name}">${label}${key === name ? (dir > 0 ? ' \u25b2' : ' \u25bc') : ''}</button>`;
  return `<div class="sheet-wrap">
    <div class="sheet-head">${head('Name', 'name')}${head('Kind', 'kind')}${head('Stage', 'stageKey')}${head('Depth', 'depth')}<span>Parent</span>${head('Strings', 'strings')}</div>
    ${rows.map((row) => `
      <button type="button" class="sheet-row" data-card-kind="${esc(row.kind)}" data-card-id="${esc(row.id)}" style="--c:${row.color}">
        <span class="sheet-name">${esc(truncateTitle(row.name))}</span>
        <span class="sheet-kind" title="${esc(row.kicker)}">${esc(row.kind)}${row.subs ? ` · ${row.subs} sub` : ''}</span>
        <span class="sheet-stage"${row.stageKey ? ` style="--s:${STAGE_HEX[row.stageKey] || '#e6e2d8'}"` : ''}>${esc(row.stage || '\u2014')}</span>
        <span class="sheet-depth">${row.depth}</span>
        <span class="sheet-parent">${esc(row.parentName || '\u2014')}</span>
        <span class="sheet-strings">${row.strings}</span>
      </button>`).join('')}
  </div>`;
}

// Every date line on the board, with the card that holds it.
function calendarDates(cards) {
  const out = [];
  for (const card of cards) {
    const note = findActiveNote(card.id);
    if (!note || !note.doc) continue;
    for (const sec of note.doc.sections || []) {
      if (sec.kind !== 'date') continue;
      const iso = String(sec.text || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
      out.push({ iso, note });
    }
  }
  return out;
}

function calendarHtml(cards) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysIn = new Date(year, month + 1, 0).getDate();
  const dates = calendarDates(cards);
  const byDay = new Map();
  for (const item of dates) {
    const at = new Date(item.iso + 'T00:00:00');
    if (at.getFullYear() !== year || at.getMonth() !== month) continue;
    if (!byDay.has(at.getDate())) byDay.set(at.getDate(), []);
    byDay.get(at.getDate()).push(item);
  }
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push('<button type="button" class="cal-day blank" disabled></button>');
  for (let day = 1; day <= daysIn; day += 1) {
    const hits = byDay.get(day) || [];
    const cls = 'cal-day' + (hits.length ? ' has' : '') + (day === today.getDate() ? ' today' : '');
    const title = hits.map((item) => truncateTitle(displayTitle(item.note))).join(', ');
    cells.push(`<button type="button" class="${cls}"${hits.length ? ` data-cal-open="${esc(hits[0].note.id)}"` : ''} title="${esc(title)}"><b>${day}</b>${hits.length ? '<span class="cal-dot"></span>' : ''}</button>`);
  }
  while (cells.length % 7) cells.push('<button type="button" class="cal-day blank" disabled></button>');
  const monthName = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => `<span>${day}</span>`).join('');
  const list = dates.slice().sort((a, b) => a.iso.localeCompare(b.iso)).map((item) => `
    <button type="button" class="cal-row" data-cal-open="${esc(item.note.id)}" style="--c:${colorHex(item.note.color)}">
      <span class="cal-when">${esc(formatDate(item.iso))}</span>
      <span class="cal-what">${esc(truncateTitle(displayTitle(item.note)))}</span>
    </button>`).join('');
  return `<div class="cal-wrap">
    <div class="cal-head"><b>${esc(monthName)}</b><span>${dates.length ? dates.length + (dates.length === 1 ? ' date' : ' dates') + ' on this board' : 'No date lines yet. Add a Date line to a document.'}</span></div>
    <div class="cal-grid cal-week">${week}</div>
    <div class="cal-grid">${cells.join('')}</div>
    ${list ? `<div class="cal-list">${list}</div>` : ''}
  </div>`;
}

function arcPath(cx, cy, inner, outer, from, to) {
  const at = (radius, angle) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  const [x0, y0] = at(outer, from);
  const [x1, y1] = at(outer, to);
  const [x2, y2] = at(inner, to);
  const [x3, y3] = at(inner, from);
  const large = to - from > Math.PI ? 1 : 0;
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${outer} ${outer} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} A ${inner} ${inner} 0 ${large} 0 ${x3.toFixed(1)} ${y3.toFixed(1)} Z`;
}

// The pie view: one slice for each stage, one dot for each card.
function pieHtml(cards) {
  if (!cards.length) return '<p class="section-empty">Nothing here yet.</p>';
  const rows = cards.map(sheetRow);
  const groups = new Map();
  for (const row of rows) {
    const label = row.stage || 'Other';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(row);
  }
  const size = 720;
  const cx = size / 2;
  const cy = size / 2;
  const inner = 96;
  const outer = 316;
  const parts = [];
  const dots = [];
  const labels = [];
  const only = groups.size === 1;
  let angle = -Math.PI / 2;
  for (const [label, list] of groups) {
    const span = (list.length / rows.length) * Math.PI * 2;
    const from = angle;
    const to = angle + span;
    angle = to;
    const color = STAGE_HEX[(list[0] && list[0].stageKey) || ''] || '#cfc8b8';
    if (only) {
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${(inner + outer) / 2}" fill="none" stroke="${color}" stroke-width="${outer - inner}" opacity="0.35" />`);
    } else {
      parts.push(`<path d="${arcPath(cx, cy, inner, outer, from, to)}" fill="${color}" opacity="0.32" stroke="${color}" stroke-width="1.5" />`);
    }
    const mid = from + span / 2;
    labels.push(`<text x="${(cx + Math.cos(mid) * (outer + 26)).toFixed(1)}" y="${(cy + Math.sin(mid) * (outer + 26)).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" class="pie-label">${esc(label)} ${list.length}</text>`);
    // Dots sit in short rows inside the slice, so they do not pile up.
    const perRow = Math.max(3, Math.ceil(list.length / 3));
    const rowCount = Math.ceil(list.length / perRow);
    list.forEach((row, index) => {
      const band = Math.floor(index / perRow);
      const col = index % perRow;
      const inRow = Math.min(perRow, list.length - band * perRow);
      const share = (col + 0.5) / inRow;
      const at = from + span * share;
      const radius = inner + (outer - inner) * (0.22 + (rowCount === 1 ? 0.15 : (band / (rowCount - 1)) * 0.62));
      dots.push({ row, x: cx + Math.cos(at) * radius, y: cy + Math.sin(at) * radius });
    });
  }
  const pos = new Map(dots.map((dot) => [dot.row.id, dot]));
  const lines = [];
  for (const link of activeLinks()) {
    const a = pos.get(link.from);
    const b = pos.get(link.to);
    if (!a || !b) continue;
    lines.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${esc(link.color)}" stroke-width="1.5" opacity="0.55" />`);
  }
  const nodes = dots.map((dot) => {
    const label = dot.row.name + (dot.row.subs ? ` · ${dot.row.subs} sub` : '');
    return `<g class="pie-dot" data-pie-card="${esc(dot.row.id)}" tabindex="0" role="button" aria-label="${esc(label)}">
      <circle cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="14" fill="${dot.row.color}" stroke="#1f2228" stroke-width="2" />
      <title>${esc(label)}</title>
    </g>`;
  }).join('');
  return `<div class="pie-wrap">
    <svg class="pie-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Cards by stage">
      ${parts.join('')}
      ${lines.join('')}
      ${nodes}
      ${labels.join('')}
    </svg>
    <p class="pie-hint">One slice for each stage. One dot for each card. Click a dot to open the card on the board.</p>
  </div>`;
}

function explorerLabel(kind) {
  const names = {
    form: 'Forms', shelf: 'Shelves', binder: 'Binders', folder: 'Folders', board: 'Boards',
    group: 'Groups', idea: 'Ideas', capture: 'Captured items', resting: 'Resting', page: 'Boards',
  };
  return names[kind] || (kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : 'Other');
}

function applyFocusCard() {
  const id = pendingFocusCard;
  pendingFocusCard = null;
  if (!id) return;
  const card = sectionViewEl.querySelector(`[data-card-kind][data-card-id="${CSS.escape(id)}"]`);
  if (!card) return;
  card.classList.add('focus-card');
  requestAnimationFrame(() => card.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}

function captureCard(entry) {
  const note = entry.note;
  const capture = note.capture;
  return {
    kind: 'capture',
    id: note.id,
    title: displayTitle(note),
    kicker: `Captured ${capture.type}${entry.source ? ` · ${entry.source}` : ''}`,
    meta: [`Form: ${capture.form}`, `Sub: ${note.subcategory || 'General'}`, capture.linkLabel ? `Linked to ${capture.linkLabel}` : '', note.info ? `Info: ${truncateTitle(note.info)}` : ''].filter(Boolean).join(' · '),
    color: NOTE_HEX[note.color] || '#ffd166',
  };
}

function allCaptureNotes() {
  const out = [];
  for (const { page } of allPages()) {
    for (const note of page.notes) if (note.class === 'note' && note.capture) out.push({ note, source: page.name });
  }
  for (const note of data.inbox.notes) if (note.class === 'note' && note.capture) out.push({ note, source: 'Inbox' });
  return out;
}

function formCards(form) {
  let base = [];
  if (form.name === 'Idea') base = sectionCards('loose');
  else if (form.name === 'Group') base = sectionCards('groups');
  else if (form.name === 'Folder') base = sectionCards('folders');
  else if (form.name === 'Binder') base = sectionCards('binders');
  else if (form.name === 'Shelf' || form.name === 'Library') base = sectionCards('shelves');
  const seen = new Set(base.map((card) => card.id));
  const captures = allCaptureNotes()
    .filter((entry) => entry.note.capture.form === form.name)
    .map(captureCard)
    .filter((card) => !seen.has(card.id));
  return [...base, ...captures];
}

function formFactsHtml(form) {
  return `<div class="form-facts" style="--c:${form.color}">
    <span><b>Made of</b> ${esc(form.made)}.</span>
    <span><b>Adds</b> ${esc(form.adds)}.</span>
    <span class="form-status">${form.status}</span>
  </div>`;
}

function formEmpty(form) {
  if (form.status === 'not built') return `${form.name} is not built yet. Use the categories at the bottom to move through the work you have.`;
  if (form.name === 'Idea') return 'No loose ideas on this board. Ideas inside a group are not listed here.';
  if (form.name === 'Group') return 'No groups on this board.';
  return `No ${form.name.toLowerCase()} entries yet.`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// One tree of boards: each board with its sub-boards. A closed board hides its
// whole branch, and every hidden board stays accounted for, so nothing jumps
// back to the top. List, Board and the Workbench read the same tree.
function boardTree() {
  const pages = allPages();
  const ids = new Set(pages.map((entry) => entry.page.id));
  const children = new Map();
  for (const entry of pages) {
    const parent = entry.page.parentId && ids.has(entry.page.parentId) && entry.page.parentId !== entry.page.id ? entry.page.parentId : '';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(entry);
  }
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
      if (boardClosed.has(entry.page.id)) hide(entry.page.id);
      else walk(entry.page.id, depth + 1);
    }
  };
  walk('', 0);
  // A board with a broken parent link still keeps its place at the top.
  for (const entry of pages) {
    if (!seen.has(entry.page.id) && !hidden.has(entry.page.id)) rows.push({ entry, depth: 0 });
  }
  return { pages, rows, children };
}

function sectionCards(key) {
  if (key === 'workbench') {
    return FORMS.map((form) => {
      const count = formCards(form).length;
      return {
        kind: 'form',
        id: `form-${form.n}`,
        title: form.name,
        kicker: `Form ${form.n} of 11`,
        meta: `${count === 1 ? '1 entry' : `${count} entries`} · ${form.status}`,
        color: form.color,
      };
    });
  }
  if (key === 'shelves') {
    return data.binders.map((b) => {
      const nbs = notebooksIn(b.id);
      const pages = nbs.reduce((sum, nb) => sum + nb.sections.reduce((s, sec) => s + sec.pages.length, 0), 0);
      return {
        kind: 'shelf',
        id: b.id,
        title: b.name,
        kicker: 'Shelf',
        meta: `${plural(nbs.length, 'binder')} · ${plural(pages, 'board')}`,
        color: '#ffd166',
      };
    });
  }
  if (key === 'binders') {
    return data.notebooks.map((nb) => {
      const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
      const pages = nb.sections.reduce((sum, sec) => sum + sec.pages.length, 0);
      return {
        kind: 'binder',
        id: nb.id,
        title: nb.name,
        kicker: shelf ? `Shelf · ${shelf.name}` : 'Loose binder',
        meta: `${plural(nb.sections.length, 'folder')} · ${plural(pages, 'board')}`,
        color: '#ef6f6c',
      };
    });
  }
  if (key === 'folders') {
    const out = [];
    for (const nb of data.notebooks) {
      const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
      for (const sec of nb.sections) {
        out.push({
          kind: 'folder',
          id: sec.id,
          title: sec.name,
          kicker: `${shelf ? shelf.name + ' / ' : ''}${nb.name}`,
          meta: plural(sec.pages.length, 'board'),
          color: '#6fb3ff',
        });
      }
    }
    return out;
  }
  if (key === 'boards') {
    const inbox = {
      kind: 'inbox',
      id: 'inbox',
      title: 'Inbox',
      kicker: 'Quick ideas',
      meta: plural(data.inbox.notes.length, 'idea'),
      color: '#9aa0aa',
    };
    // Every board, with its sub-boards under it. A closed board hides its whole
    // branch, but the fold state and the count stay the same.
    const tree = boardTree();
    const rows = tree.rows.map(({ entry, depth }) => {
      const binder = entry.notebook.binderId ? data.binders.find((b) => b.id === entry.notebook.binderId) : null;
      const ideas = entry.page.notes.filter((n) => n.class === 'note').length;
      const sub = tree.children.get(entry.page.id) || [];
      return {
        kind: 'board',
        id: entry.page.id,
        title: entry.page.name,
        kicker: [binder && binder.name, entry.notebook.name, entry.section.name].filter(Boolean).join(' / '),
        meta: [plural(ideas, 'idea'), sub.length ? plural(sub.length, 'sub-board') : ''].filter(Boolean).join(' · '),
        color: '#8ad07a',
        subs: sub.length,
        depth,
        fold: sub.length ? entry.page.id : null,
        closed: boardClosed.has(entry.page.id),
        sub: entry.page.id,
      };
    });
    return [inbox, ...rows];
  }
  if (key === 'groups') {
    const info = activeInfo();
    return activeNotes()
      .filter((n) => n.class === 'index')
      .map((g) => {
        const kids = activeNotes().filter((n) => n.parentId === g.id).length;
        const parent = g.parentId ? findActiveNote(g.parentId) : null;
        return {
          kind: 'group',
          id: g.id,
          title: displayTitle(g),
          kicker: parent ? `Inside ${displayTitle(parent)}` : info.title,
          meta: [g.subcategory || 'General', plural(kids, 'idea')].filter(Boolean).join(' · '),
          color: '#f4a7b9',
        };
      });
  }
  if (key === 'loose') {
    const info = activeInfo();
    return activeNotes()
      .filter((n) => n.class === 'note' && !n.parentId)
      .map((n) => ({
        kind: 'loose',
        id: n.id,
        title: displayTitle(n),
        kicker: `Loose · ${info.title}`,
        meta: [n.subcategory || 'General', (n.text || '').replace(/\s+/g, ' ').slice(0, 90) || truncateTitle(n.info) || 'No text yet'].filter(Boolean).join(' · '),
        color: NOTE_HEX[n.color] || '#ffd166',
      }));
  }
  if (key === 'resting') {
    return activeNotes()
      .filter((n) => n.restedAt)
      .map((n) => ({
        kind: 'resting',
        id: n.id,
        title: displayTitle(n),
        kicker: n.class === 'index' ? 'Group' : 'Idea',
        meta: [n.subcategory || 'General', 'Resting · click to resume'].filter(Boolean).join(' · '),
        color: '#9aa0aa',
      }));
  }
  return [];
}

function sectionCardHtml(card) {
  const fold = card.fold
    ? `<button type="button" class="card-fold" draggable="false" data-board-fold="${esc(card.fold)}" aria-label="${card.closed ? 'Open' : 'Close'} this board">${card.closed ? '▸' : '▾'}</button>`
    : '';
  const sub = card.sub
    ? `<button type="button" class="row-sub" draggable="false" data-board-child="${esc(card.sub)}" title="Add a sub-board under this board">+ sub</button>`
    : '';
  const menu = card.kind === 'board'
    ? `<button type="button" class="card-menu" draggable="false" data-board-menu="${esc(card.id)}" aria-label="Board menu" title="Board menu">⋯</button>`
    : '';
  const drag = card.kind === 'board' ? ' draggable="true"' : '';
  return `<div class="section-card" role="button" tabindex="0"${drag} data-card-kind="${card.kind}" data-card-id="${esc(card.id)}" style="--c:${card.color}">
    <span class="kicker">${fold}${esc(card.kicker)}${sub}${menu}</span>
    <b>${esc(truncateTitle(card.title))}</b>
    <span class="meta">${esc(card.meta)}</span>
  </div>`;
}

// In the Board view a sub-board sits inside the card of its parent board, so
// each board keeps its own group of sub-boards.
function boardGridHtml(cards, gridClass) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const parentOf = new Map();
  for (const { page } of allPages()) parentOf.set(page.id, page.parentId || null);
  const kids = new Map();
  for (const card of cards) {
    const parent = parentOf.get(card.id);
    if (parent && parent !== card.id && byId.has(parent)) {
      if (!kids.has(parent)) kids.set(parent, []);
      kids.get(parent).push(card);
    }
  }
  const draw = (card) => {
    const list = kids.get(card.id) || [];
    const inner = list.length && !card.closed
      ? `<div class="board-kids">${list.map(draw).join('')}</div>`
      : '';
    return `<div class="board-cell">${sectionCardHtml(card)}${inner}</div>`;
  };
  const roots = cards.filter((card) => {
    const parent = parentOf.get(card.id);
    return !(parent && parent !== card.id && byId.has(parent));
  });
  return `<div class="${gridClass} board-grid">${roots.map(draw).join('')}</div>`;
}

function sectionBlurb(key) {
  if (key === 'workbench') return 'All 11 forms in one place. Open one to see its work.';
  if (key === 'shelves') return 'Every shelf. Open one to reach its binders.';
  if (key === 'binders') return 'Every binder. Open one to reach its folders.';
  if (key === 'folders') return 'Every folder. Open one to reach its boards.';
  if (key === 'boards') return 'Every board. Open one to work on it.';
  if (key === 'groups') return 'Groups on this board. Open one to see its ideas.';
  if (key === 'loose') return 'Ideas on this board that are not in a group. Click one to select it.';
  if (key === 'resting') return 'Works set to rest on this board. Click one to resume.';
  return 'This section.';
}

function sectionEmpty(key) {
  if (key === 'workbench') return 'No forms yet.';
  if (key === 'shelves') return 'No shelves yet. Add one in the library.';
  if (key === 'binders') return 'No binders yet. Add one in the library.';
  if (key === 'folders') return 'No folders yet. Add one in the library.';
  if (key === 'boards') return 'No boards yet.';
  if (key === 'groups') return 'No groups on this board. Wrap two ideas to make one.';
  if (key === 'loose') return 'No loose ideas on this board.';
  if (key === 'resting') return 'Nothing is resting.';
  return 'Nothing here yet.';
}

function openCard(kind, id) {
  if (kind === 'form') {
    openSection(id);
    return;
  }
  if (kind === 'capture') {
    openCaptureCard(id);
    return;
  }
  if (kind === 'inbox') {
    sectionView = null;
    selectInbox();
    return;
  }
  if (kind === 'board') {
    sectionView = null;
    selectPage(id);
    return;
  }
  if (kind === 'group') {
    sectionView = null;
    openIndex(id);
    return;
  }
  if (kind === 'loose') {
    sectionView = null;
    indexStack = [];
    viewParent = null;
    renderAll();
    selectNote(id);
    return;
  }
  if (kind === 'resting') {
    sectionView = null;
    resumeRest(id);
    return;
  }
  let page = null;
  if (kind === 'folder') page = firstPageForSection(id);
  else if (kind === 'binder') page = firstPageForNotebook(id);
  else if (kind === 'shelf') page = firstPageForShelf(id);
  if (!page) {
    toast(`This ${kind} has no boards yet.`);
    return;
  }
  sectionView = null;
  selectPage(page.id);
}

function findNoteEverywhere(id) {
  for (const { page } of allPages()) {
    const note = page.notes.find((item) => item.id === id);
    if (note) return { note, page };
  }
  const note = data.inbox.notes.find((item) => item.id === id);
  return note ? { note, page: null } : null;
}

function openCaptureCard(id) {
  const hit = findNoteEverywhere(id);
  if (!hit) {
    toast('That captured item is gone.');
    return;
  }
  if (!hit.page) selectInbox();
  else if (active.kind !== 'page' || active.pageId !== hit.page.id) selectPage(hit.page.id);
  openNoteCard(id);
}

function openNoteCard(id) {
  const note = findActiveNote(id);
  if (!note) return;
  const chain = [];
  const seen = new Set([id]);
  let parent = note.parentId || null;
  while (parent && !seen.has(parent)) {
    chain.unshift(parent);
    seen.add(parent);
    const holder = findActiveNote(parent);
    parent = holder ? holder.parentId || null : null;
  }
  sectionView = null;
  indexStack = chain;
  viewParent = note.parentId || null;
  sel = note.id;
  selected = new Set([note.id]);
  renderAll();
  selectNote(note.id);
  centerViewOnNote(note);
}

function openCaptureLink(note) {
  if (!note || !note.capture || !note.capture.linkId) return;
  const id = note.capture.linkId;
  const kind = note.capture.linkKind;
  if (kind === 'Board') {
    if (findPage(id)) selectPage(id);
    else toast('The linked board is gone.');
    return;
  }
  if (kind === 'Shelf') {
    if (data.binders.some((item) => item.id === id)) focusFormItem('shelves', id);
    else toast('The linked shelf is gone.');
    return;
  }
  if (kind === 'Binder') {
    if (data.notebooks.some((item) => item.id === id)) focusFormItem('binders', id);
    else toast('The linked binder is gone.');
    return;
  }
  if (kind === 'Folder') {
    if (findSection(id)) focusFormItem('folders', id);
    else toast('The linked folder is gone.');
    return;
  }
  const hit = findNoteEverywhere(id);
  if (!hit) {
    toast('The linked item is gone.');
    return;
  }
  if (!hit.page) selectInbox();
  else if (active.kind !== 'page' || active.pageId !== hit.page.id) selectPage(hit.page.id);
  openNoteCard(id);
}

function focusFormItem(kind, id) {
  openSection(kind, id);
}

function firstPageForSection(id) {
  const section = findSection(id);
  return section && section.pages.length ? section.pages[0] : null;
}

function firstPageForNotebook(id) {
  const notebook = data.notebooks.find((n) => n.id === id);
  for (const section of notebook ? notebook.sections : []) {
    if (section.pages.length) return section.pages[0];
  }
  return null;
}

function firstPageForShelf(id) {
  for (const notebook of notebooksIn(id)) {
    const page = firstPageForNotebook(notebook.id);
    if (page) return page;
  }
  return null;
}

function searchMatch(value, q) {
  return String(value || '').toLowerCase().includes(q);
}

function searchNoteText(note) {
  return [
    note.title,
    note.text,
    note.info,
    note.subcategory,
    ...(Array.isArray(note.tags) ? note.tags : []),
    note.capture?.type,
    note.capture?.form,
    note.capture?.linkLabel,
  ].filter(Boolean).join(' ').toLowerCase();
}

function searchMark(value, q) {
  const text = String(value || '');
  if (!q) return esc(text);
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  let out = '';
  let at = 0;
  let found = lower.indexOf(needle);
  while (found >= 0) {
    out += esc(text.slice(at, found)) + '<mark>' + esc(text.slice(found, found + needle.length)) + '</mark>';
    at = found + needle.length;
    found = lower.indexOf(needle, at);
  }
  return out + esc(text.slice(at));
}

function searchNoteHit(note, q) {
  const kind = note.capture ? 'Capture' : 'Idea';
  const meta = [note.subcategory || 'General', note.capture?.type].filter(Boolean).join(' · ');
  return `<button type="button" class="search-hit" data-search-kind="note" data-search-id="${esc(note.id)}">
    <span class="search-kind">${kind}</span>
    <b>${searchMark(displayTitle(note), q)}</b>
    <span class="search-meta">${esc(meta)}</span>
  </button>`;
}

function searchGroupResults(notes, q) {
  const groups = [];
  const loose = [];
  for (const note of notes) {
    if (note.class === 'index') {
      const kids = notes.filter((item) => item.class === 'note' && item.parentId === note.id);
      const groupMatch = [note.title, note.info, note.subcategory, ...(Array.isArray(note.tags) ? note.tags : [])].some((value) => searchMatch(value, q));
      const kidMatches = kids.filter((item) => searchMatch(searchNoteText(item), q));
      if (groupMatch || kidMatches.length) groups.push({ group: note, kids: kidMatches });
    } else if (!note.parentId && searchMatch(searchNoteText(note), q)) {
      loose.push(note);
    }
  }
  return { groups, loose };
}

function renderSearchResults(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    searchSummaryEl.textContent = 'Type a word to search all work.';
    searchResultsEl.innerHTML = '<p class="search-empty">Results group by section and group.</p>';
    return;
  }

  const sectionMap = new Map();
  const getSection = (section, notebook, binder) => {
    const key = section ? section.id : 'inbox';
    if (!sectionMap.has(key)) {
      sectionMap.set(key, {
        key,
        section,
        notebook,
        binder,
        path: [binder?.name, notebook?.name, section?.name].filter(Boolean).join(' / ') || 'Inbox',
        sectionMatch: section ? [section.name, notebook?.name, binder?.name].some((value) => searchMatch(value, q)) : false,
        boards: [],
        count: 0,
      });
    }
    return sectionMap.get(key);
  };

  const addBoard = (section, pageName, pageId, notes, inbox = false) => {
    const pageMatch = searchMatch(pageName, q);
    const { groups, loose } = searchGroupResults(notes, q);
    const count = (pageMatch ? 1 : 0) + groups.reduce((sum, group) => sum + 1 + group.kids.length, 0) + loose.length;
    if (!pageMatch && !groups.length && !loose.length) return;
    section.boards.push({ pageName, pageId, inbox, pageMatch, groups, loose, count });
    section.count += count;
  };

  for (const binder of data.binders) {
    for (const notebook of notebooksIn(binder.id)) {
      for (const section of notebook.sections) {
        const result = getSection(section, notebook, binder);
        for (const page of section.pages) addBoard(result, page.name, page.id, page.notes);
      }
    }
  }
  for (const notebook of data.notebooks.filter((item) => !item.binderId)) {
    for (const section of notebook.sections) {
      const result = getSection(section, notebook, null);
      for (const page of section.pages) addBoard(result, page.name, page.id, page.notes);
    }
  }
  const inbox = getSection(null, null, null);
  addBoard(inbox, 'Inbox', 'inbox', data.inbox.notes, true);

  const sections = [...sectionMap.values()].filter((section) => section.sectionMatch || section.boards.length);
  let totalGroups = 0;
  let totalItems = 0;
  for (const section of sections) {
    if (section.sectionMatch) section.count += 1;
    totalGroups += section.boards.reduce((sum, board) => sum + board.groups.length, 0);
    totalItems += section.count;
  }

  if (!sections.length) {
    searchSummaryEl.textContent = 'No matches.';
    searchResultsEl.innerHTML = `<p class="search-empty">No matches for “${esc(query.trim())}”.</p>`;
    return;
  }

  searchSummaryEl.textContent = `${totalItems} result${totalItems === 1 ? '' : 's'} · ${sections.length} section${sections.length === 1 ? '' : 's'} · ${totalGroups} group${totalGroups === 1 ? '' : 's'}`;
  searchResultsEl.innerHTML = sections.map((section) => {
    let html = `<section class="search-section">
      <div class="search-section-head">
        <span class="search-path">${searchMark(section.path, q)}</span>
        <span class="search-count">${section.count}</span>
      </div>`;
    if (section.sectionMatch && section.section) {
      html += `<button type="button" class="search-hit" data-search-kind="section" data-search-id="${esc(section.section.id)}">
        <span class="search-kind">Section</span>
        <b>${searchMark(section.section.name, q)}</b>
        <span class="search-meta">Open this section</span>
      </button>`;
    }
    for (const board of section.boards) {
      if (board.pageMatch) {
        html += `<button type="button" class="search-hit" data-search-kind="board" data-search-id="${esc(board.pageId)}">
          <span class="search-kind">Board</span>
          <b>${searchMark(board.pageName, q)}</b>
          <span class="search-meta">${esc(section.path)}</span>
        </button>`;
      }
      if (!board.pageMatch && !board.inbox && (board.groups.length || board.loose.length)) {
        html += `<div class="search-subhead">${searchMark(board.pageName, q)}</div>`;
      }
      for (const group of board.groups) {
        html += `<div class="search-group">
          <button type="button" class="search-hit" data-search-kind="group" data-search-id="${esc(group.group.id)}">
            <span class="search-kind">Group</span>
            <b>${searchMark(displayTitle(group.group), q)}</b>
            <span class="search-meta">${group.kids.length ? `${group.kids.length} matching idea${group.kids.length === 1 ? '' : 's'}` : 'Group name matches'}</span>
          </button>
          ${group.kids.map((note) => searchNoteHit(note, q)).join('')}
        </div>`;
      }
      if (board.loose.length) {
        html += `<div class="search-loose"><div class="search-subhead">Loose items</div>${board.loose.map((note) => searchNoteHit(note, q)).join('')}</div>`;
      }
    }
    return html + '</section>';
  }).join('');
}

function openSearch() {
  if (searchDialog.open) {
    searchAllEl.focus();
    return;
  }
  searchDialog.showModal();
  searchAllEl.value = '';
  renderSearchResults('');
  setTimeout(() => searchAllEl.focus(), 0);
}

function openSearchHit(kind, id) {
  searchDialog.close();
  if (kind === 'board') {
    if (id === 'inbox') selectInbox();
    else selectPage(id);
    return;
  }
  if (kind === 'section') {
    openSection('folders', id);
    return;
  }
  const hit = findNoteEverywhere(id);
  if (!hit) return;
  if (hit.page) selectPage(hit.page.id);
  else selectInbox();
  if (kind === 'group') openIndex(id);
  else if (kind === 'note') openNoteCard(id);
}

function renderTree() {
  const q = searchEl.value.trim().toLowerCase();
  const match = (s) => !q || String(s).toLowerCase().includes(q);
  const notebookVisible = (nb) =>
    !q || match(nb.name) || nb.sections.some((s) => match(s.name) || s.pages.some((p) => match(p.name)));
  const binderVisible = (b) =>
    !q || match(b.name) || notebooksIn(b.id).some((nb) => notebookVisible(nb));

  let html = renderOutlineHtml();
  html += `<div class="row ${active.kind === 'inbox' ? 'active' : ''}" data-inbox="1" role="treeitem" title="Quick ideas with no page yet">
    <span class="ic">✉</span><span class="name">Inbox</span><span class="count">${data.inbox.notes.length}</span>
  </div>`;

  html += `<div class="group-head">Shelves<span class="line"></span><button data-act="add-binder" title="New shelf" aria-label="New shelf">+</button></div>`;
  if (!data.binders.length) html += `<p class="empty-hint">A shelf groups binders. Add one, or keep binders loose below.</p>`;
  for (const binder of data.binders) {
    if (!binderVisible(binder)) continue;
    const open = q ? true : expanded.has('binder:' + binder.id);
    html += `<div class="row ${open ? 'open' : ''}" data-toggle="binder:${esc(binder.id)}" role="treeitem">
      <span class="caret ${open ? 'open' : ''}">▶</span>
      <span class="ic">▣</span>
      <span class="name">${esc(binder.name)}</span>
      <span class="form-tag">Shelf</span>
      <span class="acts">
        <button data-act="add-notebook" data-id="${esc(binder.id)}" title="New binder in this shelf" aria-label="New binder">+</button>
        <button data-act="rename-binder" data-id="${esc(binder.id)}" title="Rename shelf" aria-label="Rename shelf">✎</button>
        <button class="danger" data-act="del-binder" data-id="${esc(binder.id)}" title="Delete shelf" aria-label="Delete shelf">×</button>
      </span>
    </div>`;
    if (open) {
      for (const nb of notebooksIn(binder.id)) {
        if (!notebookVisible(nb)) continue;
        html += notebookRow(nb, q, 1);
      }
    }
  }

  html += `<div class="group-head">Binders<span class="line"></span><button data-act="add-notebook" title="New binder" aria-label="New binder">+</button></div>`;
  const loose = data.notebooks.filter((nb) => !nb.binderId);
  if (!loose.length) html += `<p class="empty-hint">Loose binders wait here.</p>`;
  for (const nb of loose) {
    if (!notebookVisible(nb)) continue;
    html += notebookRow(nb, q, 0);
  }

  if (!html.trim()) html = '';
  treeEl.innerHTML = html;
  if (q && !treeEl.querySelector('.row[data-page-id], .row[data-inbox]')) {
    treeEl.innerHTML += `<p class="empty-hint">Nothing matches “${esc(searchEl.value.trim())}”.</p>`;
  }
  updateTreeTools();
}

function treeKeys() {
  const keys = [];
  for (const binder of data.binders) keys.push('binder:' + binder.id);
  for (const nb of data.notebooks) {
    keys.push('nb:' + nb.id);
    for (const section of nb.sections) keys.push('sec:' + section.id);
  }
  return keys;
}

function outlineGroupIds() {
  return activeNotes().filter((n) => n.class === 'index').map((n) => n.id);
}

function updateTreeTools() {
  const tools = $('tree-tools');
  if (!tools) return;
  const keys = treeKeys();
  const groups = outlineGroupIds();
  tools.hidden = !!searchEl.value.trim() || (!keys.length && !groups.length);
  if (tools.hidden) return;
  const treeOpen = keys.filter((key) => expanded.has(key)).length;
  const groupsOpen = groups.filter((id) => !outlineCollapsed.has(id)).length;
  $('collapse-sections').disabled = treeOpen === 0;
  $('expand-sections').disabled = treeOpen === keys.length;
  $('collapse-groups').disabled = groupsOpen === 0;
  $('expand-groups').disabled = groupsOpen === groups.length;
}

function closeSidebar() {
  sidebarEl.classList.remove('open');
  document.body.classList.add('sidebar-closed');
  if (window.matchMedia('(min-width: 721px)').matches) {
    $('sidebar-open').focus({ preventScroll: true });
  } else {
    $('nav-toggle').focus();
  }
}

function openSidebar() {
  document.body.classList.remove('sidebar-closed');
  sidebarEl.classList.add('open');
  $('sidebar-close').focus({ preventScroll: true });
}

function toggleSidebar() {
  if (document.body.classList.contains('sidebar-closed')) openSidebar();
  else closeSidebar();
}

function collapseAll() {
  expanded.clear();
  outlineCollapsed = new Set(outlineGroupIds());
  persist();
  renderTree();
}

function expandAll() {
  for (const key of treeKeys()) expanded.add(key);
  outlineCollapsed.clear();
  persist();
  renderTree();
}

function collapseSections() {
  expanded.clear();
  persist();
  renderTree();
}

function expandSections() {
  for (const key of treeKeys()) expanded.add(key);
  persist();
  renderTree();
}

function collapseGroups() {
  outlineCollapsed = new Set(outlineGroupIds());
  persist();
  renderTree();
}

function expandGroups() {
  outlineCollapsed.clear();
  persist();
  renderTree();
}

function outlineSectionRow(key, label, tag, count, extra = '') {
  const open = outlineSections[key] !== false;
  const countHtml = count ? `<span class="count">${count}</span>` : '';
  return `<div class="row out section-row${open ? ' open' : ''}" data-outline-section="${key}" role="treeitem" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} ${esc(label)}">
    <span class="out-caret${open ? ' open' : ''}" aria-hidden="true">▶</span>
    <span class="name">${esc(label)}</span>${countHtml}<span class="form-tag">${esc(tag)}</span>${extra}
  </div>`;
}

function renderOutlineHtml() {
  const all = activeNotes();
  const roots = all.filter((n) => !n.parentId);
  const groups = roots.filter((n) => n.class === 'index');
  const loose = roots.filter((n) => n.class === 'note');
  const back = active.kind === 'inbox' && lastBoardId ? findPage(lastBoardId) : null;
  const backButton = back
    ? `<button type="button" class="out-back" data-back-board="${esc(lastBoardId)}" title="Back to ${esc(back.page.name)}">Back</button>`
    : '';
  let html = outlineSectionRow('board', 'On this board', active.kind === 'inbox' ? 'Inbox' : 'Board', groups.length, backButton);
  if (!all.length) {
    if (outlineSections.board !== false) html += `<p class="empty-hint">No works yet. Add an idea, or wrap ideas into a group.</p>`;
    return html;
  }
  if (outlineSections.board !== false) {
    const seen = new Set();
    if (groups.length) {
      for (const group of groups) html += outlineGroupRow(group, 0, seen);
    } else {
      html += `<p class="empty-hint">No groups on this board.</p>`;
    }
  }
  html += outlineSectionRow('loose', 'Loose ideas', 'Loose', loose.length);
  if (outlineSections.loose !== false) {
    if (loose.length) {
      const seen = new Set();
      for (const idea of loose) html += outlineIdeaRow(idea, 0, null, seen);
    } else {
      html += `<p class="empty-hint">No loose ideas right now.</p>`;
    }
  }
  const resting = all.filter((n) => n.restedAt);
  if (resting.length) {
    html += outlineSectionRow('resting', 'Resting', 'Rest', resting.length);
    if (outlineSections.resting !== false) {
      for (const item of resting) {
        const label = displayTitle(item);
        html += `<div class="row out" data-rest="${esc(item.id)}" title="Click to resume">
          <span class="ic">⏸</span><span class="name">${esc(label)}</span><span class="form-tag">${item.class === 'index' ? 'Group' : 'Idea'}</span>
          <span class="acts out-acts">
            <button type="button" data-outline-edit="${esc(item.id)}" title="Edit ${item.class === 'index' ? 'group' : 'idea'}" aria-label="Edit ${item.class === 'index' ? 'group' : 'idea'}">✎</button>
            <button type="button" data-outline-copy="${esc(item.id)}" title="Copy ${item.class === 'index' ? 'group' : 'idea'}. Paste with Ctrl+V." aria-label="Copy ${item.class === 'index' ? 'group' : 'idea'}">⧉</button>
          </span>
        </div>`;
      }
    }
  }
  return html;
}

function outlineGroupRow(group, depth, seen) {
  if (seen.has(group.id) || depth > 6) return '';
  seen.add(group.id);
  const collapsed = outlineCollapsed.has(group.id);
  const here = viewParent === group.id;
  const kids = activeNotes().filter((n) => n.parentId === group.id);
  let html = `<div class="row out${here ? ' active' : ''}${group.restedAt ? ' rested' : ''}" data-outline-index="${esc(group.id)}" style="--depth:${depth}" title="Open this group">
    <button class="out-caret ${collapsed ? '' : 'open'}" data-outline-toggle="${esc(group.id)}" aria-label="${collapsed ? 'Show' : 'Hide'} the ideas in this group" title="${collapsed ? 'Show' : 'Hide'} the ideas">▶</button>
    <span class="ic">▤</span><span class="name">${esc(displayTitle(group))}</span><span class="form-tag">Group</span>
    <span class="acts out-acts">
      <button type="button" data-outline-edit="${esc(group.id)}" title="Edit group" aria-label="Edit group">✎</button>
      <button type="button" data-outline-copy="${esc(group.id)}" title="Copy group. Paste with Ctrl+V." aria-label="Copy group">⧉</button>
    </span>
  </div>`;
  if (collapsed) return html;
  if (!kids.length) return html + `<p class="empty-hint out-empty" style="padding-left:${10 + (depth + 1) * 14}px">Empty group.</p>`;
  for (const kid of kids) {
    if (kid.class === 'index') html += outlineGroupRow(kid, depth + 1, seen);
    else html += outlineIdeaRow(kid, depth + 1, group.id, seen);
  }
  return html;
}

function firstLine(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '';
}

function htmlText(html) {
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

function contentTitle(note) {
  const line = firstLine(note.text);
  if (line) return line;
  const fromHtml = htmlText(note.html).replace(/\s+/g, ' ').trim();
  if (fromHtml) return fromHtml;
  if (note.capture && note.capture.fileName) return note.capture.fileName;
  if (note.capture) return `${note.capture.type} item`;
  return note.class === 'index' ? 'Untitled group' : 'Untitled idea';
}

function truncateTitle(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= TITLE_MAX) return text;
  return [...text].slice(0, TITLE_MAX - 1).join('').trimEnd() + '…';
}

function displayTitle(note) {
  return truncateTitle(String(note.title || '').trim() || contentTitle(note));
}

function outlineIdeaRow(idea, depth, openIn, seen) {
  if (seen) {
    if (seen.has(idea.id)) return '';
    seen.add(idea.id);
  }
  const label = displayTitle(idea);
  const open = openIn ? ` data-open-in="${esc(openIn)}"` : '';
  let html = `<div class="row out${selected.has(idea.id) ? ' active' : ''}${idea.restedAt ? ' rested' : ''}" style="--depth:${depth}" data-outline-note="${esc(idea.id)}"${open}>
    <span class="ic">▪</span><span class="name">${esc(label)}</span><span class="form-tag">${idea.capture ? esc(idea.capture.type) : 'Idea'}</span>
    <span class="acts out-acts">
      <button type="button" data-outline-edit="${esc(idea.id)}" title="Edit idea" aria-label="Edit idea">✎</button>
      <button type="button" data-outline-copy="${esc(idea.id)}" title="Copy idea. Paste with Ctrl+V." aria-label="Copy idea">⧉</button>
    </span>
  </div>`;
  if (!seen) return html;
  const kids = activeNotes().filter((n) => n.parentId === idea.id);
  for (const kid of kids) {
    if (kid.class === 'index') html += outlineGroupRow(kid, depth + 1, seen);
    else html += outlineIdeaRow(kid, depth + 1, idea.id, seen);
  }
  return html;
}

function notebooksIn(binderId) {
  return data.notebooks.filter((nb) => nb.binderId === binderId);
}

function notebookRow(nb, q, depth) {
  const open = q ? true : expanded.has('nb:' + nb.id);
  let html = `<div class="row d${depth} ${open ? 'open' : ''}" data-toggle="nb:${esc(nb.id)}" role="treeitem">
    <span class="caret ${open ? 'open' : ''}">▶</span>
    <span class="dot" style="background:${nb.color}"></span>
    <span class="name">${esc(nb.name)}</span>
    <span class="form-tag">Binder</span>
    <span class="acts">
      <button data-act="add-section" data-id="${esc(nb.id)}" title="New folder" aria-label="New folder">+</button>
      <button data-act="rename-notebook" data-id="${esc(nb.id)}" title="Rename binder" aria-label="Rename binder">✎</button>
      <button class="danger" data-act="del-notebook" data-id="${esc(nb.id)}" title="Delete binder" aria-label="Delete binder">×</button>
    </span>
  </div>`;
  if (!open) return html;
  if (!nb.sections.length) return html + `<p class="empty-hint">No sections yet.</p>`;
  for (const section of nb.sections) {
    html += sectionRow(nb, section, q, depth + 1);
  }
  return html;
}

function sectionRow(nb, section, q, depth) {
  const match = (s) => !q || String(s).toLowerCase().includes(q);
  if (q && !match(nb.name) && !match(section.name) && !section.pages.some((p) => match(p.name))) return '';
  const open = q ? true : expanded.has('sec:' + section.id);
  let html = `<div class="row d${depth} ${open ? 'open' : ''}" data-toggle="sec:${esc(section.id)}" role="treeitem">
    <span class="caret ${open ? 'open' : ''}">▶</span>
    <span class="ic">▤</span>
    <span class="name">${esc(section.name)}</span>
    <span class="form-tag">Folder</span>
    <span class="acts">
      <button data-act="add-page" data-id="${esc(section.id)}" title="New page" aria-label="New page">+</button>
      <button data-act="rename-section" data-id="${esc(section.id)}" title="Rename folder" aria-label="Rename folder">✎</button>
      <button class="danger" data-act="del-section" data-id="${esc(section.id)}" title="Delete folder" aria-label="Delete folder">×</button>
    </span>
  </div>`;
  if (!open) return html;
  for (const page of section.pages) {
    if (q && !match(nb.name) && !match(section.name) && !match(page.name)) continue;
    const on = active.kind === 'page' && active.pageId === page.id;
    html += `<div class="row d${depth + 1} ${on ? 'active' : ''}" data-page-id="${esc(page.id)}" role="treeitem" title="${esc(page.name)}">
      <span class="ic">▤</span>
      <span class="name">${esc(page.name)}</span>
      <span class="form-tag">Page</span>
      <span class="acts">
        <button data-act="rename-page" data-id="${esc(page.id)}" title="Rename page" aria-label="Rename page">✎</button>
        <button class="danger" data-act="del-page" data-id="${esc(page.id)}" title="Delete page" aria-label="Delete page">×</button>
      </span>
    </div>`;
  }
  return html;
}

// Every card gets a steady number, so a card can be named while you debug.
function ensureCardNumbers() {
  const notes = activeNotes();
  const taken = new Set();
  for (const note of notes) {
    if (note.loose || note.excerpt || note.chart) continue;
    if (Number.isInteger(note.num) && note.num > 0 && !taken.has(note.num)) taken.add(note.num);
    else note.num = 0;
  }
  let next = 1;
  for (const note of notes) {
    if (note.loose || note.excerpt || note.chart || note.num) continue;
    while (taken.has(next)) next += 1;
    note.num = next;
    taken.add(next);
  }
}

function cardNumber(note) {
  return note && Number(note.num) > 0 ? note.num : '?';
}

function numberLabel(noteId) {
  return '#' + cardNumber(findActiveNote(noteId));
}

function renderBoard() {
  ensureCardNumbers();
  const visible = shownNotes();
  canvas.replaceChildren(...visible.map(noteEl));
  fitBoardNotes(visible);
  emptyEl.hidden = visible.length !== 0;
  applyView();
}

function fitBoardNotes(notes) {
  let changed = false;
  notes.forEach((note, index) => {
    const el = canvas.children[index];
    if (!el) return;
    const fitted = fitElementSize(el, note.w, note.h);
    if (fitted.w !== note.w || fitted.h !== note.h) {
      note.w = fitted.w;
      note.h = fitted.h;
      changed = true;
    }
  });
  if (changed) persist();
}

const RESIZE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function resizeHandles() {
  return RESIZE_DIRS.map((dir) => {
    const handle = document.createElement('span');
    handle.className = 'note-resize';
    handle.dataset.resize = dir;
    handle.title = 'Drag to resize';
    handle.setAttribute('aria-hidden', 'true');
    return handle;
  });
}

function noteSubLine(note) {
  const sub = document.createElement('div');
  sub.className = 'note-sub';
  sub.textContent = truncateTitle(note.subcategory) || 'General';
  sub.title = note.subcategory || 'General';
  return sub;
}

function noteTags(note) {
  const list = cleanTags(note.tags);
  if (!list.length) return null;
  const row = document.createElement('div');
  row.className = 'note-tags';
  for (const tag of list.slice(0, 3)) {
    const chip = document.createElement('span');
    chip.className = 'note-tag';
    chip.textContent = '#' + tag;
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
function noteTodos(note) {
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

function noteInfoLine(note) {
  if (!String(note.info || '').trim()) return null;
  const info = document.createElement('div');
  info.className = 'note-info';
  info.textContent = truncateTitle(note.info);
  info.title = note.info;
  return info;
}

function listAnchorBtn(anchor) {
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
function docBody(note) {
  const body = document.createElement('div');
  body.className = 'doc-body';
  const pinned = new Set();
  for (const item of activeNotes()) {
    if (!item.excerpt || (item.excerpt.docId || item.excerpt.cardId) !== note.id) continue;
    const src = excerptSource(item);
    pinned.add(src ? src.sec.id : item.excerpt.sectionId);
  }
  let numRun = 0;
  note.doc.sections.forEach((sec) => {
    if (sec.kind !== 'num') numRun = 0;
    const row = document.createElement('div');
    row.className = 'doc-sec doc-' + sec.kind;
    row.dataset.sec = sec.id;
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
      text.append(box, document.createTextNode(sec.text));
    } else if (sec.kind === 'bullet') {
      const dot = document.createElement('span');
      dot.className = 'doc-bullet';
      dot.textContent = '•';
      text.append(dot, document.createTextNode(sec.text));
    } else if (sec.kind === 'num') {
      numRun += 1;
      const no = document.createElement('span');
      no.className = 'doc-count';
      no.textContent = numRun + '.';
      text.append(no, document.createTextNode(sec.text));
    } else if (sec.kind === 'mark') {
      const mark = document.createElement('mark');
      mark.textContent = sec.text;
      text.append(mark);
    } else if (sec.kind === 'quote') {
      text.append(inlineNode(sec.text));
    } else if (sec.kind === 'code') {
      const code = document.createElement('pre');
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
          cellEl.append(inlineNode(cell));
          tr.append(cellEl);
        });
        table.append(tr);
      });
      text.append(table);
    } else if (sec.kind === 'date') {
      const time = document.createElement('time');
      time.className = 'doc-date';
      time.dateTime = String(sec.text || '').slice(0, 10);
      time.textContent = formatDate(sec.text);
      text.append(time);
    } else if (sec.kind === 'file') {
      const file = document.createElement('button');
      file.type = 'button';
      file.className = 'doc-file';
      file.dataset.docFile = sec.id;
      file.textContent = (sec.file && sec.file.name ? '\ud83d\udcce ' + sec.file.name : '\ud83d\udcce Attach a file');
      file.title = sec.file ? 'Open or save ' + sec.file.name : 'Attach a file to this line';
      text.append(file);
    } else {
      text.append(inlineNode(sec.text));
    }
    row.classList.add('kind-' + sec.kind);
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'doc-pin' + (pinned.has(sec.id) ? ' on' : '');
    pin.dataset.docPin = sec.id;
    pin.textContent = pinned.has(sec.id) ? 'Unpin' : 'Pin';
    pin.title = pinned.has(sec.id) ? 'Take this line off the board' : 'Put this line on the board as its own card';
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
    row.append(listAnchorBtn('sec:' + sec.id + ':left'), kindPick, text, pin, listAnchorBtn('sec:' + sec.id + ':right'));
    body.append(row);
  });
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
  body.append(add);
  return body;
}

function listBody(note) {
  const body = document.createElement('div');
  body.className = 'list-body';
  note.list.items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.dataset.item = item.id;
    const num = document.createElement('span');
    num.className = 'list-num';
    num.textContent = 'L' + (index + 1);
    const span = document.createElement('span');
    span.className = 'list-text';
    span.dataset.item = item.id;
    span.textContent = item.text || 'Item ' + (index + 1);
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
  body.append(listAnchorBtn('group'));
  return body;
}

// The word on the card: its stage, or the kind of card it is.
function cardLabel(note) {
  if (note.class === 'index') return 'Group';
  if (note.capture) return note.capture.type;
  if (note.kind === 'list') return 'List';
  if (note.kind === 'doc') return 'Doc';
  return STAGE_LABEL[note.stage] || 'Idea';
}

// A pinned line of a document. It reads from the document each time it draws,
// so an edit in the document shows up on the board card at once.
function excerptSource(note) {
  const pin = note && note.excerpt;
  if (!pin) return null;
  const doc = findActiveNote(pin.docId || pin.cardId);
  if (!doc || !doc.doc) return null;
  const lines = doc.doc.sections || [];
  let at = lines.findIndex((sec) => sec.id === pin.sectionId);
  let moved = false;
  if (at < 0) {
    // The line id is gone. Find it again by the quote and the text beside it.
    const quote = String(pin.quoteText || '').trim();
    if (quote) {
      at = lines.findIndex((sec, i) => {
        if (String(sec.text || '') !== quote) return false;
        const before = lines[i - 1] ? String(lines[i - 1].text || '') : '';
        const after = lines[i + 1] ? String(lines[i + 1].text || '') : '';
        const okBefore = !pin.prefix || before.endsWith(pin.prefix.slice(-20));
        const okAfter = !pin.suffix || after.startsWith(pin.suffix.slice(0, 20));
        return okBefore && okAfter;
      });
      if (at < 0) at = lines.findIndex((sec) => String(sec.text || '').includes(quote));
    }
    moved = at >= 0;
  }
  if (at < 0) return null;
  const sec = lines[at];
  const heading = (pin.headingPath || []).join(' \u203a ');
  return { doc, sec, heading, moved, changed: Boolean(pin.quoteText) && sec.text !== pin.quoteText };
}

// The badge text: the document and the pin, short enough for a card.
function shortRef(pin) {
  const doc = String(pin.docId || pin.cardId || '').replace(/[^a-z0-9]/gi, '').slice(0, 8);
  const id = String(pin.pinId || '').replace(/[^a-z0-9]/gi, '').slice(-4);
  return (doc || 'doc') + '#' + (id || '0000');
}

function flashDocLine(docId, secId) {
  const row = [...canvas.querySelectorAll('.doc-sec')].find((el) => el.closest('.note')?.dataset.id === docId && el.dataset.sec === secId);
  if (!row) return;
  row.classList.add('doc-flash');
  window.setTimeout(() => row.classList.remove('doc-flash'), 1800);
}

function excerptEl(note) {
  const el = document.createElement('article');
  el.className = 'note excerpt' + (selected.has(note.id) ? ' sel' : '');
  el.dataset.id = note.id;
  el.dataset.class = note.class;
  el.style.left = note.x + 'px';
  el.style.top = note.y + 'px';
  el.style.width = note.w + 'px';
  el.style.height = note.h + 'px';
  el.style.setProperty('--tilt', '0deg');

  const src = excerptSource(note);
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
  from.textContent = src ? truncateTitle(displayTitle(src.doc)) : 'Source is gone';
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
    body.append(inlineNode(src.sec.text));
  } else if (src.sec.kind === 'code' || src.sec.kind === 'table') {
    body.textContent = src.sec.text;
  } else {
    body.append(inlineNode(src.sec.text));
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

function pinDocSection(docId, secId) {
  const doc = findActiveNote(docId);
  if (!doc || !doc.doc || !secId) return;
  const notes = activeNotes();
  const existing = notes.find((n) => {
    if (!n.excerpt || (n.excerpt.docId || n.excerpt.cardId) !== docId) return false;
    if (n.excerpt.sectionId === secId) return true;
    const src = excerptSource(n);
    return Boolean(src && src.sec.id === secId);
  });
  mark();
  if (existing) {
    const at = notes.findIndex((n) => n.id === existing.id);
    if (at >= 0) notes.splice(at, 1);
    const page = activePage();
    if (page) page.links = (page.links || []).filter((l) => l.from !== existing.id && l.to !== existing.id);
    selected.delete(existing.id);
    if (sel === existing.id) sel = null;
    persist();
    renderBoard();
    renderChrome();
    toast('Line taken off the board.');
    return;
  }
  const count = notes.filter((n) => n.excerpt && (n.excerpt.docId || n.excerpt.cardId) === docId).length;
  const lines = doc.doc.sections || [];
  const at = lines.findIndex((sec) => sec.id === secId);
  const sec = lines[at];
  const headings = [];
  for (let i = at; i >= 0 && headings.length < 2; i -= 1) {
    if (lines[i].kind === 'h1' || lines[i].kind === 'h2') headings.unshift(lines[i].text);
  }
  const quote = String((sec && sec.text) || '');
  const note = makeNote('', doc.x + doc.w + 30, doc.y + 20 + (count % 4) * 120, 250, 130, 'pink', {
    excerpt: {
      pinId: 'p-' + uid().replace(/[^a-z0-9]/gi, '').slice(0, 6),
      docId: docId,
      sectionId: secId,
      quoteText: quote.slice(0, 600),
      index: at,
      headingPath: headings,
      charStart: 0,
      charEnd: quote.length,
      prefix: (lines[at - 1] ? String(lines[at - 1].text || '') : '').slice(-40),
      suffix: (lines[at + 1] ? String(lines[at + 1].text || '') : '').slice(0, 40),
    },
    parentId: doc.parentId || null,
  });
  note.title = truncateTitle(quote || 'Excerpt');
  notes.push(note);
  persist();
  renderBoard();
  renderChrome();
  toast('Pinned to the board. Drag it where you want it.');
}

function openExcerptSource(note) {
  if (!note || !note.excerpt) return;
  const doc = findActiveNote(note.excerpt.docId || note.excerpt.cardId);
  if (!doc) {
    toast('The document is gone.');
    return;
  }
  sel = doc.id;
  selected = new Set([doc.id]);
  centerViewOnNote(doc);
  renderBoard();
  renderChrome();
  flashDocLine(doc.id, note.excerpt.sectionId);
}

// A chart card: a small set of values drawn as one of nine chart types.
function chartSeries(note) {
  const data = (note.chart && note.chart.data) || [];
  return data.length ? data : [{ label: 'A', value: 3 }, { label: 'B', value: 5 }, { label: 'C', value: 2 }];
}

function shadeColor(hex, percent) {
  const n = parseInt(String(hex).slice(1), 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.min(255, Math.max(0, (n >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0xff) + amt));
  const b = Math.min(255, Math.max(0, (n & 0xff) + amt));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function chartSvg(note, width, height) {
  const type = (note.chart && note.chart.type) || 'bar';
  const data = chartSeries(note);
  const W = Math.max(140, width - 14);
  const H = Math.max(90, height - 46);
  const pad = { l: 12, r: 12, t: 14, b: 22 };
  const innerW = Math.max(20, W - pad.l - pad.r);
  const innerH = Math.max(20, H - pad.t - pad.b);
  const max = Math.max(1, ...data.map((item) => Math.max(0, Number(item.value) || 0)));
  const parts = [];
  const colour = (i) => CHART_COLORS[i % CHART_COLORS.length];
  const label = (text, x, y) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="8" fill="#6b6b6b">${esc(String(text).slice(0, 7))}</text>`;
  if (type === 'pie' || type === 'donut' || type === 'pie3d') {
    const cx = W / 2;
    const cy = H / 2 + 4;
    const r = Math.min(innerW, innerH) / 2;
    const inner = type === 'donut' ? r * 0.52 : 0;
    const tilt = type === 'pie3d' ? 0.62 : 1;
    const total = data.reduce((sum, item) => sum + Math.max(0, Number(item.value) || 0), 0) || 1;
    parts.push(`<g transform="translate(${cx} ${cy}) scale(1 ${tilt})">`);
    let a0 = -Math.PI / 2;
    data.forEach((item, i) => {
      const frac = Math.max(0, Number(item.value) || 0) / total;
      const a1 = a0 + frac * Math.PI * 2;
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
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  } else {
    const step = data.length > 1 ? innerW / (data.length - 1) : innerW;
    data.forEach((item, i) => {
      const value = Math.max(0, Number(item.value) || 0);
      const x = pad.l + i * step;
      const y = pad.t + innerH - (value / max) * innerH;
      parts.push(`<circle cx="${x}" cy="${y}" r="${Math.max(2.5, 2.5 + (value / max) * 4)}" fill="${colour(i)}" opacity="0.85"/>`);
    });
    parts.push(`<line x1="${pad.l}" y1="${pad.t + innerH}" x2="${pad.l + innerW}" y2="${pad.t + innerH}" stroke="#d8d0bd"/>`);
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(type)} chart">${parts.join('')}</svg>`;
}

function chartEl(note) {
  const el = document.createElement('article');
  el.className = 'note chart' + (selected.has(note.id) ? ' sel' : '');
  el.dataset.id = note.id;
  el.dataset.class = note.class;
  el.style.left = note.x + 'px';
  el.style.top = note.y + 'px';
  el.style.width = note.w + 'px';
  el.style.height = note.h + 'px';
  el.style.setProperty('--tilt', '0deg');

  const body = document.createElement('div');
  body.className = 'chart-body';
  body.innerHTML = chartSvg(note, note.w, note.h);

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

  el.append(body, bar, ...resizeHandles());
  return el;
}

// A chart from the Insert menu: a bar chart with example values.
function addChart() {
  const p = boardCenter();
  const placed = activeNotes().filter((n) => n.chart).length % 4;
  mark();
  const note = makeNote('', p.x - 130 + placed * 20, p.y - 100 + placed * 20, 260, 200, 'yellow', { parentId: viewParent || null });
  note.chart = { type: 'bar', data: [{ label: 'Plan', value: 3 }, { label: 'Build', value: 6 }, { label: 'Test', value: 4 }] };
  note.title = 'Chart';
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderBoard();
  renderChrome();
  toast('Chart added. Pick a type, or change its data.');
}

async function editChartData(note) {
  if (!note || !note.chart) return;
  const current = chartSeries(note).map((item) => item.label + ' ' + item.value).join('; ');
  const text = await askName('Chart data', current, 'One pair for each item: name value. Use ; between pairs.');
  if (text == null) return;
  const data = String(text).split(';').map((part) => part.trim()).filter(Boolean).slice(0, 12).map((part) => {
    const hit = part.match(/^(.*?)\s+(-?\d+(?:\.\d+)?)$/);
    return hit ? { label: hit[1].trim().slice(0, 24) || 'Item', value: Number(hit[2]) } : { label: part.slice(0, 24), value: 1 };
  });
  if (!data.length) {
    toast('Write at least one pair, like: Plan 3; Build 6.');
    return;
  }
  mark();
  note.chart.data = data;
  persist();
  renderBoard();
  toast('Chart data saved.');
}

function noteEl(note) {
  if (note.chart) return chartEl(note);
  if (note.excerpt) return excerptEl(note);
  const isIndex = note.class === 'index';
  const isLoose = Boolean(note.loose);
  const capture = note.capture || null;
  const el = document.createElement('article');
  el.className = 'note' + (isIndex ? ' index' : '') + (capture ? ' has-capture' : '') + (capture && capture.image ? ' has-media' : '') + (note.restedAt ? ' rested' : '') + (selected.has(note.id) ? ' sel' : '');
  el.dataset.id = note.id;
  el.dataset.class = note.class;
  el.dataset.color = note.color;
  el.style.setProperty('--note', colorHex(note.color));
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
    body.textContent = note.text || (note.loose === 'text' ? 'Loose note' : '');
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
    el.append(body, acts, ...resizeHandles());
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
  badgeNo.textContent = '#' + cardNumber(note);
  badgeNo.title = 'Card number ' + cardNumber(note);
  badge.append(' ', badgeNo);

  if (isIndex) {
    const held = activeNotes().filter((n) => n.parentId === note.id).length;
    const title = document.createElement('div');
    title.className = 'index-title';
    title.textContent = displayTitle(note);

    const count = document.createElement('span');
    count.className = 'index-count';
    count.textContent = held === 1 ? '1 idea inside' : held + ' ideas inside';

    const actions = document.createElement('span');
    actions.className = 'index-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.editGroup = '1';
    edit.textContent = 'Edit group';
    edit.title = 'Edit this group';
    const open = document.createElement('button');
    open.type = 'button';
    open.dataset.openGroup = '1';
    open.textContent = 'Go to group';
    open.title = 'Open this group';
    actions.append(edit, open);

    el.append(tape, badge);
    if (note.restedAt) el.append(restMark());
    el.append(title, noteSubLine(note));
    const groupInfo = noteInfoLine(note);
    if (groupInfo) el.append(groupInfo);
    el.append(count, actions, ...resizeHandles());
    return el;
  }

  const text = document.createElement('div');
  text.className = 'note-text';
  const rich = note.html ? sanitizeRich(note.html) : '';
  if (rich) {
    text.classList.add('rich');
    text.innerHTML = rich;
  } else {
    text.textContent = note.text;
  }
  text.spellcheck = false;

  el.append(tape, badge);
  if (note.restedAt) el.append(restMark());
  if (capture && capture.image) {
    const media = document.createElement('div');
    media.className = 'capture-media';
    const img = document.createElement('img');
    img.src = capture.image;
    img.alt = capture.fileName || 'Captured image';
    media.append(img);
    el.append(media);
  }
  const title = document.createElement('div');
  title.className = 'note-title';
  title.textContent = displayTitle(note);
  el.append(title, noteSubLine(note));
  const info = noteInfoLine(note);
  if (info) el.append(info);
  const tags = noteTags(note);
  if (tags) el.append(tags);
  const todos = noteTodos(note);
  if (todos) el.append(todos);
  if (note.kind === 'list' && note.list) el.append(listBody(note));
  if (note.kind === 'doc' && note.doc) el.append(docBody(note));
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
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'flow-pin';
  pin.dataset.flowPin = '1';
  pin.title = 'Drag a string from here to the card above';
  pin.setAttribute('aria-label', 'Flow pin');
  el.append(pin, ...resizeHandles());
  return el;
}

function restMark() {
  const mark = document.createElement('span');
  mark.className = 'rest-mark';
  mark.textContent = 'Rest';
  return mark;
}

function tiltFor(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return ((hash % 260) / 100 - 1.3).toFixed(2);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function activeBoard() {
  if (active.kind === 'inbox') return data.inbox;
  const hit = findPage(active.pageId);
  return hit ? hit.page : null;
}

function inkPath(points) {
  return points.map((point, i) => (i ? 'L' : 'M') + point[0] + ' ' + point[1]).join('');
}

function renderInk() {
  const board = activeBoard();
  const strokes = !sectionView && board && Array.isArray(board.ink) ? board.ink : [];
  inkLayer.replaceChildren(...strokes.map((stroke) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', inkPath(stroke.points));
    path.setAttribute('stroke', stroke.color);
    path.setAttribute('stroke-width', String(stroke.width));
    return path;
  }));
  inkLayer.style.display = sectionView ? 'none' : '';
  inkLayer.classList.toggle('pen', penOn);
}

function setPen(on) {
  penOn = !!on;
  inkToggle.classList.toggle('on', penOn);
  inkToggle.setAttribute('aria-pressed', penOn ? 'true' : 'false');
  inkLayer.classList.toggle('pen', penOn);
  if (penOn) {
    sel = null;
    selected.clear();
    renderAll();
    toast('Pen on. Draw on the board. Press Esc to stop.');
  }
}

function removeLastStroke() {
  const board = activeBoard();
  if (!board || !Array.isArray(board.ink) || !board.ink.length) {
    toast('No ink to remove.');
    return;
  }
  mark();
  board.ink.pop();
  persist();
  renderInk();
  toast('Stroke removed.');
}

function clearInk() {
  const board = activeBoard();
  if (!board || !Array.isArray(board.ink) || !board.ink.length) {
    toast('No ink on this board.');
    return;
  }
  mark();
  board.ink = [];
  persist();
  renderInk();
  toast('Ink cleared. Undo brings it back.');
}

// The flow map numbers the work like an outline: 1, 2 at the top, 1a and 1b
// under the first, 1a1 under that. The order follows the place on the board.
function letterLabel(index) {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(97 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

function flowMap(notes, links) {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const ups = new Map();
  for (const link of links) {
    if (!byId.has(link.from) || !byId.has(link.to)) continue;
    if (!ups.has(link.from)) ups.set(link.from, []);
    ups.get(link.from).push(link.to);
  }
  const children = new Map();
  const roots = [];
  for (const note of notes) {
    const parents = ups.get(note.id) || [];
    if (parents.length === 1) {
      if (!children.has(parents[0])) children.set(parents[0], []);
      children.get(parents[0]).push(note);
    } else if (!parents.length) {
      roots.push(note);
    }
  }
  // Only the tied work is numbered, so a loose card does not take a number.
  const tied = new Set();
  for (const [parentId, kids] of children) if (kids.length) tied.add(parentId);
  for (const note of notes) if ((children.get(note.id) || []).length) tied.add(note.id);
  const place = (a, b) => (a.y - b.y) || (a.x - b.x);
  const numbers = new Map();
  const order = [];
  const seen = new Set();
  const walk = (list, prefix, depth) => {
    list.sort(place);
    list.forEach((note, index) => {
      if (seen.has(note.id)) return;
      seen.add(note.id);
      const label = depth % 2 === 1 ? String(index + 1) : letterLabel(index);
      const number = prefix + label;
      numbers.set(note.id, number);
      order.push({ id: note.id, number, depth });
      walk(children.get(note.id) || [], number, depth + 1);
    });
  };
  walk(roots.filter((note) => tied.has(note.id)), '', 1);
  return { numbers, children, order };
}

// Read the card rect from the card itself, so a string follows a card while
// the card moves.
function cardRect(note) {
  const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
  const x = el ? parseFloat(el.style.left) : note.x;
  const y = el ? parseFloat(el.style.top) : note.y;
  const w = el ? parseFloat(el.style.width) || el.offsetWidth : note.w;
  const h = el ? parseFloat(el.style.height) || el.offsetHeight : note.h;
  return {
    x: Number.isFinite(x) ? x : note.x,
    y: Number.isFinite(y) ? y : note.y,
    w: w || note.w || 230,
    h: h || note.h || 150,
  };
}

function spotPoint(note, spot) {
  const rect = cardRect(note);
  const at = LINK_SPOTS[spot] || LINK_SPOTS[0];
  return [rect.x + at.fx * rect.w, rect.y + at.fy * rect.h];
}

// Pick the spot on one card that looks at the middle of the other card.
function nearestSpot(note, other) {
  const a = cardRect(note);
  const b = cardRect(other);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  let best = 0;
  let bestDistance = Infinity;
  LINK_SPOTS.forEach((spot, index) => {
    const dx = a.x + spot.fx * a.w - cx;
    const dy = a.y + spot.fy * a.h - cy;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

function cleanSpot(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < LINK_SPOTS.length ? n : fallback;
}

function listRowEl(note, itemId) {
  return canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"] .list-row[data-item="${CSS.escape(itemId)}"]`);
}

// An item string ends just inside the card, next to the item. The line meets
// the card border and a short stub carries it in to the item end.
const ITEM_INSET = 12;

// The DOM line a string holds: a list item or a document section.
function anchorRowEl(note, anchor) {
  if (!anchor) return null;
  if (anchor.startsWith('item:')) return listRowEl(note, anchor.split(':')[1]);
  if (anchor.startsWith('sec:')) {
    const id = anchor.split(':')[1];
    return canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"] .doc-sec[data-sec="${CSS.escape(id)}"]`);
  }
  return null;
}

function rowY(note, row) {
  if (!row) return null;
  return cardRect(note).y + row.offsetTop + row.offsetHeight / 2;
}

// The point inside the card, at the left or right end of the line.
function anchorPoint(note, anchor) {
  if (!anchor) return null;
  const rect = cardRect(note);
  if (anchor === 'group') return [rect.x + rect.w / 2, rect.y];
  const side = anchor.split(':')[2];
  const y = rowY(note, anchorRowEl(note, anchor));
  if (y === null || !side) return null;
  return [side === 'right' ? rect.x + rect.w - ITEM_INSET : rect.x + ITEM_INSET, y];
}

// The point where the stub meets the card border.
function anchorEdgePoint(note, anchor) {
  if (!anchor || !anchor.includes(':')) return null;
  const rect = cardRect(note);
  const side = anchor.split(':')[2];
  const y = rowY(note, anchorRowEl(note, anchor));
  if (y === null || (side !== 'left' && side !== 'right')) return null;
  return [side === 'right' ? rect.x + rect.w : rect.x, y];
}

// The outer point of any anchor: the border for a line, the inner point for
// the list title.
function linkPoint(note, anchor) {
  if (!anchor) return null;
  return anchor.includes(':') ? anchorEdgePoint(note, anchor) : anchorPoint(note, anchor);
}

function endPoint(note, link, side) {
  const anchor = side === 'from' ? link.fromAnchor : link.toAnchor;
  return linkPoint(note, anchor) || spotPoint(note, side === 'from' ? link.fromSpot : link.toSpot);
}

// The visible name of one end of a string: '#7 L2' for item 2 of card 7.
function anchorLabel(noteId, anchor) {
  const note = findActiveNote(noteId);
  let text = numberLabel(noteId);
  if (!note || !note.list || !anchor) return text;
  if (anchor === 'group') return text + ' list';
  if (!anchor.startsWith('item:')) return text;
  const [, itemId] = anchor.split(':');
  const index = note.list.items.findIndex((item) => item.id === itemId);
  return index >= 0 ? text + ' L' + (index + 1) : text;
}

function drawFlowLines() {
  if (sectionView) {
    flowLayer.replaceChildren();
    flowInside.replaceChildren();
    flowLayer.style.display = 'none';
    flowInside.style.display = 'none';
    return;
  }
  const notes = shownNotes();
  const byId = new Map(notes.map((note) => [note.id, note]));
  const parts = [];
  // A string that holds a list item runs over the card for a short way, so it
  // is drawn on a layer above the cards.
  const stubs = [];
  for (const link of activeLinks()) {
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (!from || !to) continue;
    const weight = LINK_WEIGHTS.find((item) => item.key === link.weight) || LINK_WEIGHTS[1];
    const pin = LINK_PINS.find((item) => item.key === link.pin) || LINK_PINS[0];
    const [x1, y1] = endPoint(from, link, 'from');
    const [x2, y2] = endPoint(to, link, 'to');
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    line.style.stroke = link.color;
    line.style.strokeWidth = (weight.width + (link.two ? 1.8 : 0) + (link.id === selLink ? 1.5 : 0)) + 'px';
    line.style.strokeDasharray = weight.dash || '';
    line.setAttribute('class', 'flow-line' + (link.id === selLink ? ' sel' : ''));
    const knot = document.createElementNS(SVG_NS, 'circle');
    knot.setAttribute('cx', x2);
    knot.setAttribute('cy', y2);
    knot.setAttribute('r', String(link.id === selLink ? pin.size + 1.5 : pin.size));
    knot.style.fill = pin.color;
    knot.setAttribute('class', 'flow-knot');
    parts.push(line, knot);
    const width = weight.width + (link.two ? 1.8 : 0) + (link.id === selLink ? 1.5 : 0) + 'px';
    for (const [note, anchor] of [[from, link.fromAnchor], [to, link.toAnchor]]) {
      if (!anchor || !anchor.includes(':')) continue;
      const edge = anchorEdgePoint(note, anchor);
      const inner = anchorPoint(note, anchor);
      if (!edge || !inner) continue;
      const stub = document.createElementNS(SVG_NS, 'line');
      stub.setAttribute('x1', edge[0]);
      stub.setAttribute('y1', edge[1]);
      stub.setAttribute('x2', inner[0]);
      stub.setAttribute('y2', inner[1]);
      stub.style.stroke = link.color;
      stub.style.strokeWidth = width;
      stub.style.strokeDasharray = weight.dash || '';
      stub.setAttribute('class', 'flow-line flow-stub' + (link.id === selLink ? ' sel' : ''));
      stubs.push(stub);
    }
  }
  flowLayer.replaceChildren(...parts);
  flowLayer.style.display = '';
  flowInside.replaceChildren(...stubs);
  flowInside.style.display = '';
}

let flowFrame = 0;
function drawFlowLinesSoon() {
  if (flowFrame) return;
  flowFrame = requestAnimationFrame(() => {
    flowFrame = 0;
    drawFlowLines();
  });
}

function renderFlow() {
  const notes = sectionView ? [] : shownNotes();
  const links = activeLinks();
  // A pair joined both ways shows the two-way mark after both numbers.
  const both = new Set();
  for (const link of links) {
    if (!link.two) continue;
    both.add(link.from);
    both.add(link.to);
  }
  canvas.querySelectorAll('.flow-no, .flow-idx').forEach((badge) => badge.remove());
  for (const [id, number] of flowMap(notes, links).numbers) {
    const el = canvas.querySelector(`.note[data-id="${CSS.escape(id)}"]`);
    if (!el) continue;
    const badge = document.createElement('span');
    badge.className = 'flow-no';
    badge.textContent = both.has(id) ? number + '<>' : number;
    badge.title = both.has(id) ? 'Flow number ' + number + ', two-way' : 'Flow number ' + number;
    el.append(badge);
  }
  // Put the string number on the spot where the string meets the card, so a
  // string can be found on the board and in the panel by the same number.
  if (!sectionView) {
    const byId = new Map(notes.map((note) => [note.id, note]));
    // Count the strings on each spot, so two strings on one spot do not hide
    // each other.
    const group = new Map();
    const keyOf = (noteId, anchor, spot) => noteId + ':' + (anchor || spot);
    for (const link of links) {
      for (const [noteId, anchor, spot] of [[link.from, link.fromAnchor, link.fromSpot], [link.to, link.toAnchor, link.toSpot]]) {
        const key = keyOf(noteId, anchor, spot);
        group.set(key, (group.get(key) || 0) + 1);
      }
    }
    const used = new Map();
    const addBadge = (noteId, link, side) => {
      const el = byId.has(noteId) ? canvas.querySelector(`.note[data-id="${CSS.escape(noteId)}"]`) : null;
      if (!el) return;
      const anchor = side === 'from' ? link.fromAnchor : link.toAnchor;
      const spot = side === 'from' ? link.fromSpot : link.toSpot;
      const at = LINK_SPOTS[spot] || LINK_SPOTS[0];
      const key = keyOf(noteId, anchor, spot);
      const total = group.get(key) || 1;
      const index = used.get(key) || 0;
      used.set(key, index + 1);
      const shift = (index - (total - 1) / 2) * 24;
      const badge = document.createElement('span');
      badge.className = 'flow-idx' + (link.id === selLink ? ' sel' : '');
      badge.dataset.linkId = link.id;
      if (anchor === 'group') {
        badge.style.left = '50%';
        badge.style.top = '0%';
        badge.style.marginLeft = (shift - 9) + 'px';
        badge.style.marginTop = '-20px';
      } else if (anchor && anchor.includes(':')) {
        const note = byId.get(noteId);
        const row = note ? anchorRowEl(note, anchor) : null;
        const itemSide = anchor.split(':')[2];
        if (row) row.classList.add('has-link');
        const rowLeft = row ? row.offsetLeft : 0;
        const rowWidth = row ? row.offsetWidth : 0;
        const centre = itemSide === 'right' ? rowLeft + rowWidth - ITEM_INSET : rowLeft + ITEM_INSET;
        badge.style.left = (centre + shift) + 'px';
        badge.style.top = (row ? row.offsetTop + row.offsetHeight / 2 : 40) + 'px';
        badge.style.marginLeft = '-9px';
        badge.style.marginTop = '-9px';
      } else {
        let marginX = at.fx === 0 ? -9 : at.fx === 1 ? 9 : 0;
        let marginY = at.fy === 0 ? -9 : at.fy === 1 ? 9 : 0;
        if (at.fy === 0 || at.fy === 1) marginX += shift;
        else marginY += shift;
        badge.style.left = at.fx * 100 + '%';
        badge.style.top = at.fy * 100 + '%';
        badge.style.marginLeft = marginX + 'px';
        badge.style.marginTop = marginY + 'px';
      }
      const mark = link.two ? '<>' : noteId === link.from ? '>' : '<';
      badge.textContent = String(link.no || '?') + mark;
      const other = byId.get(noteId === link.from ? link.to : link.from);
      badge.title = 'String ' + (link.no || '?') + (link.two ? ', two-way' : mark === '>' ? ', points up' : ', points down') + (other ? ': ' + displayTitle(other) : '') + '. Drag it to another spot or card.';
      el.append(badge);
    };
    for (const link of links) {
      addBadge(link.from, link, 'from');
      addBadge(link.to, link, 'to');
    }
  }
  drawFlowLines();
}

function setFlow(on) {
  flowOn = !!on;
  document.body.classList.toggle('flow', flowOn);
  flowToggle.classList.toggle('on', flowOn);
  flowToggle.setAttribute('aria-pressed', flowOn ? 'true' : 'false');
  if (flowOn) toast('Flow on. Drag a pin to a card. Drag a string number to move that end.');
}

// The spot on a card that is nearest to a point on the board.
function spotAtPoint(note, point) {
  const rect = cardRect(note);
  let best = 0;
  let bestDistance = Infinity;
  LINK_SPOTS.forEach((spot, index) => {
    const dx = rect.x + spot.fx * rect.w - point.x;
    const dy = rect.y + spot.fy * rect.h - point.y;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

// While a string is dragged, every card shows its eight spots, so the string
// can snap from point to point.
function showFlowSpots() {
  hideFlowSpots();
  for (const note of shownNotes()) {
    const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
    if (!el) continue;
    LINK_SPOTS.forEach((spot, index) => {
      const dot = document.createElement('span');
      dot.className = 'flow-spot';
      dot.dataset.spotCard = note.id;
      dot.dataset.spot = String(index);
      dot.style.left = spot.fx * 100 + '%';
      dot.style.top = spot.fy * 100 + '%';
      el.append(dot);
    });
  }
}

function hideFlowSpots() {
  canvas.querySelectorAll('.flow-spot').forEach((dot) => dot.remove());
}

function markFlowSpot(noteId, spot) {
  canvas.querySelectorAll('.flow-spot.on').forEach((dot) => dot.classList.remove('on'));
  if (!noteId || spot == null) return;
  const dot = canvas.querySelector(`.flow-spot[data-spot-card="${CSS.escape(noteId)}"][data-spot="${spot}"]`);
  if (dot) dot.classList.add('on');
}

// Can the string reach the goal going up from the start?
function reachesUp(links, start, goal, skipId) {
  const stack = [start];
  const seen = new Set();
  while (stack.length) {
    const at = stack.pop();
    if (at === goal) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const link of links) if (link.id !== skipId && link.from === at) stack.push(link.to);
  }
  return false;
}

function startFlowDrag(event, id, anchor = '') {
  const note = findActiveNote(id);
  if (!note) return;
  const spot = spotAtPoint(note, toBoard(event.clientX, event.clientY));
  const [sx, sy] = (anchor && linkPoint(note, anchor)) || spotPoint(note, spot);
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('class', 'flow-line live');
  line.setAttribute('x1', sx);
  line.setAttribute('y1', sy);
  line.setAttribute('x2', sx);
  line.setAttribute('y2', sy);
  flowLayer.append(line);
  flowDrag = {
    mode: 'new',
    id,
    startSpot: spot,
    startAnchor: anchor,
    line,
    target: null,
    targetSpot: null,
    targetAnchor: '',
    over: null,
    sx: event.clientX,
    sy: event.clientY,
    moved: false,
    fixed: null,
  };
  showFlowSpots();
  markFlowSpot(id, spot);
  document.body.classList.add('stringing');
}

// Drag one end of a string to another spot, or to another card.
function startRepointDrag(event, link, side) {
  const moving = findActiveNote(side === 'from' ? link.from : link.to);
  const fixed = findActiveNote(side === 'from' ? link.to : link.from);
  if (!moving || !fixed) return;
  selectLink(link.id);
  const [fx, fy] = endPoint(fixed, link, side === 'from' ? 'to' : 'from');
  const [mx, my] = endPoint(moving, link, side === 'from' ? 'from' : 'to');
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('class', 'flow-line live');
  line.style.stroke = link.color;
  line.setAttribute('x1', fx);
  line.setAttribute('y1', fy);
  line.setAttribute('x2', mx);
  line.setAttribute('y2', my);
  flowLayer.append(line);
  flowDrag = {
    mode: 'repoint',
    linkId: link.id,
    side,
    line,
    target: null,
    targetSpot: null,
    targetAnchor: '',
    over: null,
    sx: event.clientX,
    sy: event.clientY,
    moved: false,
    fixed: fixed.id,
  };
  showFlowSpots();
  markFlowSpot(fixed.id, side === 'from' ? link.toSpot : link.fromSpot);
  document.body.classList.add('stringing');
}

function flowMove(event) {
  if (!flowDrag) return;
  const drag = flowDrag;
  const point = toBoard(event.clientX, event.clientY);
  if (Math.hypot(event.clientX - drag.sx, event.clientY - drag.sy) > 4) drag.moved = true;
  const hitEl = document.elementFromPoint(event.clientX, event.clientY);
  const under = hitEl?.closest('.note');
  const underId = under ? under.dataset.id : null;
  const blocked = drag.mode === 'new' ? drag.id : drag.fixed;
  const target = underId && underId !== blocked ? underId : null;
  let end = [point.x, point.y];
  let spot = null;
  let anchor = '';
  if (target) {
    const note = findActiveNote(target);
    if (note) {
      const dot = hitEl.closest('.list-anchor');
      const row = hitEl.closest('.list-row');
      const sec = hitEl.closest('.doc-sec');
      if (dot && dot.dataset.anchor) anchor = dot.dataset.anchor;
      else if (row && row.dataset.item) {
        const box = row.getBoundingClientRect();
        const side = event.clientX > box.left + box.width / 2 ? 'right' : 'left';
        anchor = 'item:' + row.dataset.item + ':' + side;
      } else if (sec && sec.dataset.sec) {
        const box = sec.getBoundingClientRect();
        const side = event.clientX > box.left + box.width / 2 ? 'right' : 'left';
        anchor = 'sec:' + sec.dataset.sec + ':' + side;
      }
    }
    if (note) {
      spot = spotAtPoint(note, point);
      end = (anchor && linkPoint(note, anchor)) || spotPoint(note, spot);
    }
  }
  drag.line.setAttribute('x2', end[0]);
  drag.line.setAttribute('y2', end[1]);
  drag.over = underId;
  if (drag.target && drag.target !== target) {
    canvas.querySelector(`.note[data-id="${CSS.escape(drag.target)}"]`)?.classList.remove('flow-target');
  }
  drag.target = target;
  drag.targetSpot = spot;
  drag.targetAnchor = anchor;
  if (target && under) under.classList.add('flow-target');
  markFlowSpot(target, spot);
}

function flowEnd() {
  if (!flowDrag) return;
  const drag = flowDrag;
  flowDrag = null;
  document.body.classList.remove('stringing');
  drag.line.remove();
  hideFlowSpots();
  canvas.querySelectorAll('.flow-target').forEach((el) => el.classList.remove('flow-target'));
  if (!drag.moved) return;
  if (drag.mode === 'repoint') {
    if (!drag.target) {
      toast('No card under the pointer. Drop the string end on a card.');
      return;
    }
    repointLink(drag);
    return;
  }
  if (drag.over === drag.id) {
    toast('That is the same card (' + numberLabel(drag.id) + '). Drop it on another card.');
    return;
  }
  if (!drag.target) {
    toast('No card under the pointer. Drop the string on a card.');
    return;
  }
  tieString(drag.id, drag.target, drag.startSpot, drag.targetSpot, drag.startAnchor, drag.targetAnchor);
}

function tieString(from, to, fromSpot, toSpot, fromAnchor = '', toAnchor = '') {
  const links = activeLinks();
  if (!from || !to || from === to) return;
  const fromAnchorOk = cleanAnchor(fromAnchor, findActiveNote(from));
  const toAnchorOk = cleanAnchor(toAnchor, findActiveNote(to));
  if (links.some((link) => link.from === from && link.to === to)) {
    toast(numberLabel(from) + ' already ties to ' + numberLabel(to) + '.');
    return;
  }
  // The same pair the other way round makes one two-way string.
  const twin = links.find((link) => link.from === to && link.to === from);
  if (twin) {
    mark();
    twin.two = true;
    selLink = twin.id;
    persist();
    renderAll();
    toast('Cards ' + numberLabel(from) + ' and ' + numberLabel(to) + ' are two-way now. The string is thicker.');
    return;
  }
  if (reachesUp(links, to, from, null)) {
    toast('That would loop back to card ' + numberLabel(from) + '.');
    return;
  }
  const fromNote = findActiveNote(from);
  const toNote = findActiveNote(to);
  mark();
  let nextNo = 0;
  for (const link of links) if (link.no > nextNo) nextNo = link.no;
  links.push({
    id: uid(),
    no: nextNo + 1,
    from,
    to,
    two: false,
    fromSpot: cleanSpot(fromSpot, nearestSpot(fromNote, toNote)),
    toSpot: cleanSpot(toSpot, nearestSpot(toNote, fromNote)),
    fromAnchor: fromAnchorOk,
    toAnchor: toAnchorOk,
    color: linkStyle.color,
    weight: linkStyle.weight,
    pin: linkStyle.pin,
  });
  selLink = links[links.length - 1].id;
  persist();
  renderAll();
  toast('String tied: ' + numberLabel(from) + ' → ' + numberLabel(to) + '.');
}

function repointLink(drag) {
  const links = activeLinks();
  const link = links.find((item) => item.id === drag.linkId);
  if (!link || !drag.target) return;
  const from = drag.side === 'from' ? drag.target : link.from;
  const to = drag.side === 'to' ? drag.target : link.to;
  if (from === to) {
    toast('A string needs two cards.');
    return;
  }
  if (drag.side === 'from') link.fromAnchor = cleanAnchor(drag.targetAnchor, findActiveNote(from));
  else link.toAnchor = cleanAnchor(drag.targetAnchor, findActiveNote(to));
  if (links.some((item) => item.id !== link.id && item.from === from && item.to === to)) {
    toast(numberLabel(from) + ' already ties to ' + numberLabel(to) + '.');
    return;
  }
  const twin = links.find((item) => item.id !== link.id && item.from === to && item.to === from);
  if (!twin && reachesUp(links, to, from, link.id)) {
    toast('That would loop back to card ' + numberLabel(from) + '.');
    return;
  }
  mark();
  link.from = from;
  link.to = to;
  if (twin) {
    links.splice(links.indexOf(twin), 1);
    link.two = true;
  } else {
    link.two = false;
  }
  if (drag.side === 'from') link.fromSpot = cleanSpot(drag.targetSpot, link.fromSpot);
  else link.toSpot = cleanSpot(drag.targetSpot, link.toSpot);
  persist();
  renderAll();
  toast(twin ? 'Two-way string. It is thicker now.' : 'String moved to ' + numberLabel(to) + '.');
}

function unlinkFlow() {
  const links = activeLinks();
  if (selLink) {
    const at = links.findIndex((link) => link.id === selLink);
    if (at < 0) {
      selLink = null;
      renderAll();
      return;
    }
    mark();
    links.splice(at, 1);
    selLink = null;
    persist();
    renderAll();
    toast('String cut.');
    return;
  }
  const ids = new Set(selected);
  const doomed = links.filter((link) => ids.has(link.from) || ids.has(link.to));
  if (!doomed.length) {
    toast('Pick a string, or a card with a string.');
    return;
  }
  mark();
  const keep = links.filter((link) => !ids.has(link.from) && !ids.has(link.to));
  links.length = 0;
  links.push(...keep);
  persist();
  renderAll();
  toast(doomed.length === 1 ? 'String cut.' : doomed.length + ' strings cut.');
}

function segmentDistance(point, a, b) {
  const [px, py] = point;
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  if (!len) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / len;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function linkAt(clientX, clientY) {
  if (sectionView) return null;
  const links = activeLinks();
  if (!links.length) return null;
  const board = toBoard(clientX, clientY);
  const point = [board.x, board.y];
  const byId = new Map(shownNotes().map((note) => [note.id, note]));
  let best = null;
  let bestDistance = 10 / view.z;
  for (const link of links) {
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (!from || !to) continue;
    const distance = segmentDistance(point, endPoint(from, link, 'from'), endPoint(to, link, 'to'));
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = link;
    }
  }
  return best;
}

function selectLink(id) {
  selLink = id;
  sel = null;
  selected.clear();
  const link = activeLinks().find((item) => item.id === id);
  if (link) linkStyle = { color: link.color, weight: link.weight, pin: link.pin };
  paintSelection();
  renderChrome();
  renderFlow();
  renderLinkPanel();
}

function applyLinkStyle(patch) {
  const link = activeLinks().find((item) => item.id === selLink);
  if (!link) return;
  mark();
  Object.assign(link, patch);
  linkStyle = { color: link.color, weight: link.weight, pin: link.pin };
  persist();
  renderAll();
}

function renderLinkPanel() {
  if (!linkPanel) return;
  if (sectionView) {
    linkPanel.hidden = true;
    linkThreadEl.replaceChildren();
    return;
  }
  const links = activeLinks();
  const link = selLink ? links.find((item) => item.id === selLink) : null;
  const note = !link && selected.size === 1 ? findActiveNote(sel) : null;
  if (!link && !note) {
    linkPanel.hidden = true;
    linkThreadEl.replaceChildren();
    return;
  }
  renderThreadBlock(link ? findActiveNote(link.from) || findActiveNote(link.to) : note);
  linkPanel.hidden = false;
  linkStyleBox.hidden = !link;
  linkConnsEl.hidden = !!link;
  if (link) {
    const from = findActiveNote(link.from);
    const to = findActiveNote(link.to);
    linkTitleEl.textContent = 'String ' + (link.no || '?') + ' · ' + anchorLabel(link.from, link.fromAnchor) + (link.two ? ' ↔ ' : ' ↑ ') + anchorLabel(link.to, link.toAnchor);
    linkConnsEl.replaceChildren();
    linkColorEl.value = link.color;
    linkWeightEl.value = link.weight;
    linkPinEl.value = link.pin;
    linkDirEl.value = link.two ? 'two' : 'one';
    return;
  }
  linkTitleEl.textContent = numberLabel(note.id) + ' ' + displayTitle(note);
  const numbers = flowMap(shownNotes(), links).numbers;
  const pick = (list, side) => list
    .map((link) => ({ link, note: findActiveNote(side === 'to' ? link.to : link.from) }))
    .filter((row) => row.note);
  const ups = pick(links.filter((item) => item.from === note.id), 'to');
  const downs = pick(links.filter((item) => item.to === note.id), 'from');
  const row = (arrow, item) => `<button type="button" class="link-row" data-link-goto="${esc(item.note.id)}"><span>${arrow} ${esc(String(item.link.no || '·'))}</span><em>${esc(numbers.get(item.note.id) || '·')}</em> ${esc(displayTitle(item.note))}</button>`;
  // A two-way string is listed once with ↕, so do not claim the other side is empty.
  const hasTwo = links.some((item) => item.two && (item.from === note.id || item.to === note.id));
  linkConnsEl.innerHTML =
    (ups.length ? ups.map((item) => row(item.link.two ? '↕' : '↑', item)).join('') : hasTwo ? '' : '<p class="link-none">No string up.</p>') +
    (downs.length ? downs.map((item) => row(item.link.two ? '↕' : '↓', item)).join('') : hasTwo ? '' : '<p class="link-none">No string down.</p>');
}

// All the cards joined to a card by strings, near or far.
function threadIds(startId, links) {
  const ids = new Set([startId]);
  const stack = [startId];
  while (stack.length) {
    const at = stack.pop();
    for (const link of links) {
      const next = link.from === at ? link.to : link.to === at ? link.from : null;
      if (!next || ids.has(next)) continue;
      ids.add(next);
      stack.push(next);
    }
  }
  return ids;
}

// The mini thread dialog: the whole chain the picked card belongs to.
function renderThreadBlock(anchor) {
  if (!linkThreadEl) return;
  if (!anchor) {
    linkThreadEl.replaceChildren();
    return;
  }
  const links = activeLinks();
  const notes = activeInfo().notes;
  const byId = new Map(notes.map((note) => [note.id, note]));
  const ids = threadIds(anchor.id, links);
  const inside = links.filter((link) => ids.has(link.from) && ids.has(link.to));
  const list = notes.filter((note) => ids.has(note.id));
  const map = flowMap(list, inside);
  const both = new Set();
  for (const link of inside) {
    if (!link.two) continue;
    both.add(link.from);
    both.add(link.to);
  }
  const head = document.createElement('div');
  head.className = 'thread-head';
  const title = document.createElement('b');
  title.textContent = 'Thread';
  const count = document.createElement('span');
  count.textContent = list.length + (list.length === 1 ? ' card · ' : ' cards · ') + inside.length + (inside.length === 1 ? ' string' : ' strings');
  head.append(title, count);
  const parts = [head];
  if (list.length <= 1) {
    const none = document.createElement('p');
    none.className = 'link-none';
    none.textContent = 'No string yet. Drag a pin to start a thread.';
    parts.push(none);
  } else {
    for (const entry of map.order) {
      const note = byId.get(entry.id);
      if (!note) continue;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'thread-row' + (selected.has(note.id) ? ' on' : '');
      row.dataset.linkGoto = note.id;
      row.style.paddingLeft = 6 + (entry.depth - 1) * 10 + 'px';
      const no = document.createElement('em');
      no.textContent = entry.number + (both.has(note.id) ? '<>' : '');
      row.append(no, document.createTextNode(' ' + displayTitle(note)));
      row.title = 'Flow number ' + entry.number + ' · ' + displayTitle(note);
      parts.push(row);
    }
    const loose = list.filter((note) => !map.numbers.has(note.id));
    if (loose.length) {
      const note = document.createElement('p');
      note.className = 'thread-loose';
      note.textContent = loose.length + (loose.length === 1 ? ' card has' : ' cards have') + ' two strings up, so no number.';
      parts.push(note);
    }
  }
  linkThreadEl.replaceChildren(...parts);
}

// The to-do panel gathers every open task on this board.
function setTodoOpen(on) {
  todoOpen = !!on;
  renderTodoPanel();
}

function renderTodoPanel() {
  if (!todoPanel) return;
  todoToggle.classList.toggle('on', todoOpen);
  todoToggle.setAttribute('aria-pressed', todoOpen ? 'true' : 'false');
  if (!todoOpen || sectionView) {
    todoPanel.hidden = true;
    return;
  }
  const notes = shownNotes();
  const rows = [];
  let open = 0;
  let total = 0;
  for (const note of notes) {
    cleanTodos(note.todos).forEach((task, index) => {
      total += 1;
      if (task.done) return;
      open += 1;
      rows.push({ note, task, index });
    });
  }
  todoPanel.hidden = false;
  todoTitleEl.textContent = 'To-do · ' + open + ' open / ' + total;
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'link-none';
    empty.textContent = total ? 'All done on this board.' : 'No tasks on this board. Open a card and write a to-do.';
    todoListEl.replaceChildren(empty);
    return;
  }
  rows.sort((a, b) => (a.note.y - b.note.y) || (a.note.x - b.note.x) || (a.index - b.index));
  todoListEl.innerHTML = rows
    .map((row) => `<div class="todo-line"><button type="button" class="todo-check" data-todo-done="${esc(row.note.id)}:${row.index}" title="Mark as done"></button><span class="todo-label">${esc(row.task.text)}</span><button type="button" class="todo-card" data-todo-goto="${esc(row.note.id)}" title="Show this card">${esc(displayTitle(row.note))}</button></div>`)
    .join('');
}

function toggleTodo(noteId, index) {
  const note = findActiveNote(noteId);
  if (!note || !Array.isArray(note.todos) || !note.todos[index]) return;
  mark();
  note.todos[index].done = !note.todos[index].done;
  persist();
  renderAll();
}

function boardPoint(event) {
  const rect = stage.getBoundingClientRect();
  return [
    Math.round(((event.clientX - rect.left - view.x) / view.z) * 10) / 10,
    Math.round(((event.clientY - rect.top - view.y) / view.z) * 10) / 10,
  ];
}

function inkStart(event) {
  if (!penOn || sectionView || event.button !== 0 || event.isPrimary === false) return;
  const board = activeBoard();
  if (!board) return;
  event.preventDefault();
  event.stopPropagation();
  try { inkLayer.setPointerCapture(event.pointerId); } catch { /* a made-up event has no pointer */ }
  const point = boardPoint(event);
  const stroke = { color: penColor, width: 3, points: [point] };
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('stroke', stroke.color);
  path.setAttribute('stroke-width', String(stroke.width));
  path.setAttribute('d', inkPath([point]));
  inkLayer.append(path);
  inkDraw = { pointerId: event.pointerId, board, stroke, path };
}

function inkMove(event) {
  if (!inkDraw || event.pointerId !== inkDraw.pointerId) return;
  event.preventDefault();
  const point = boardPoint(event);
  const last = inkDraw.stroke.points[inkDraw.stroke.points.length - 1];
  if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 1.5) return;
  inkDraw.stroke.points.push(point);
  inkDraw.path.setAttribute('d', inkPath(inkDraw.stroke.points));
}

function inkEnd(event) {
  if (!inkDraw || event.pointerId !== inkDraw.pointerId) return;
  const { board, stroke, path } = inkDraw;
  inkDraw = null;
  try { inkLayer.releasePointerCapture(event.pointerId); } catch { /* no capture */ }
  if (stroke.points.length < 2) {
    path.remove();
    return;
  }
  if (!Array.isArray(board.ink)) board.ink = [];
  mark();
  board.ink.push(stroke);
  persist();
}

function applyView() {
  canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  inkLayer.style.transform = canvas.style.transform;
  flowLayer.style.transform = canvas.style.transform;
  flowInside.style.transform = canvas.style.transform;
  $('zoom-label').textContent = Math.round(view.z * 100) + '%';
}

/* --------------------------------------------------------------- selection */

function selectNote(id, additive = false) {
  if (!id) {
    sel = null;
    selected.clear();
  } else if (additive) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    sel = selected.has(id) ? id : selected.values().next().value || null;
  } else {
    if (!selected.has(id)) {
      selected.clear();
      selected.add(id);
    }
    sel = id;
  }
  selLink = null;
  paintSelection();
  renderLinkPanel();
  const note = id ? findActiveNote(id) : null;
  if (note) {
    newColor = note.color;
    paintSwatches();
  }
  renderChrome();
}

function paintSelection() {
  for (const el of canvas.querySelectorAll('.note')) {
    el.classList.toggle('sel', selected.has(el.dataset.id));
  }
  for (const el of treeEl.querySelectorAll('[data-outline-note]')) {
    el.classList.toggle('active', selected.has(el.dataset.outlineNote));
  }
}

function selectAllNotes() {
  if (sectionView) {
    toast('Open a board to select boxes.');
    return;
  }
  const notes = shownNotes();
  if (!notes.length) {
    toast('No boxes on this board.');
    return;
  }
  selected = new Set(notes.map((note) => note.id));
  sel = notes[0].id;
  paintSelection();
  renderChrome();
  toast(`Selected ${notes.length} box${notes.length === 1 ? '' : 'es'}.`);
}

function paintSwatches() {
  for (const b of document.querySelectorAll('#colors .swatch[data-pick-color]')) {
    b.classList.toggle('on', b.dataset.pickColor === newColor);
  }
  const custom = document.querySelector('#colors [data-custom-color]');
  if (!custom) return;
  const customOn = !COLORS.includes(newColor);
  custom.classList.toggle('on', customOn);
  if (customOn) custom.style.setProperty('--c', colorHex(newColor));
  else custom.style.removeProperty('--c');
}

function openColorTool(anchor, value, onPick) {
  const finish = (hex) => {
    if (hex) onPick(colorFromHex(hex));
  };
  if (window.CraftColorTool && window.CraftColorTool.open) {
    const host = anchor.closest('dialog[open]');
    const moveTool = () => {
      const overlay = document.querySelector('.cct-dlg');
      if (host && overlay && !host.contains(overlay)) host.append(overlay);
    };
    window.CraftColorTool.open({ anchor, value: colorHex(value), alpha: false, toast })
      .then((picked) => {
        if (!picked || picked.auto || picked.extra || !picked.hex) return;
        finish(picked.hex);
      })
      .catch(() => {});
    if (host) {
      moveTool();
      requestAnimationFrame(moveTool);
    }
    return;
  }
  const input = document.createElement('input');
  input.type = 'color';
  input.value = colorHex(value);
  input.style.cssText = 'position:fixed;left:-10000px;top:0';
  input.addEventListener('change', () => finish(input.value), { once: true });
  document.body.append(input);
  input.click();
  setTimeout(() => input.remove(), 1000);
}

function renderColorPicker(el, value, onPick) {
  if (!el) return;
  const buttons = COLORS.map((color) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch' + (color === value ? ' on' : '');
    b.dataset.pickColor = color;
    b.style.setProperty('--c', NOTE_HEX[color]);
    b.setAttribute('aria-label', color);
    b.title = color.charAt(0).toUpperCase() + color.slice(1);
    b.addEventListener('click', () => {
      onPick(color);
      renderColorPicker(el, color, onPick);
    });
    return b;
  });
  const custom = document.createElement('button');
  custom.type = 'button';
  custom.className = 'swatch custom' + (!COLORS.includes(value) ? ' on' : '');
  custom.dataset.customColor = '1';
  custom.setAttribute('aria-label', 'Custom colour');
  custom.title = 'Custom colour';
  if (!COLORS.includes(value)) custom.style.setProperty('--c', colorHex(value));
  custom.textContent = '+';
  custom.addEventListener('click', () => {
    openColorTool(custom, value, (color) => {
      onPick(color);
      renderColorPicker(el, color, onPick);
    });
  });
  el.replaceChildren(...buttons, custom);
}

function renderTopColors() {
  renderColorPicker(colorsEl, newColor, setColor);
}

function setColor(color) {
  if (!isColor(color)) return;
  newColor = color;
  paintSwatches();
  const notes = [...selected].map(findActiveNote).filter(Boolean);
  if (!notes.length) return;
  if (notes.every((n) => n.color === color)) return;
  mark();
  for (const note of notes) note.color = color;
  persist();
  renderBoard();
}

/* ------------------------------------------------------------------- tree */

function toggle(key) {
  if (expanded.has(key)) expanded.delete(key);
  else expanded.add(key);
  persist();
  renderTree();
}

function toggleOutlineSection(key) {
  if (!(key in outlineSections)) return;
  outlineSections[key] = outlineSections[key] === false;
  persist();
  renderTree();
}

function selectInbox() {
  if (active.kind === 'page') lastBoardId = active.pageId;
  sectionView = null;
  active = { kind: 'inbox' };
  sel = null;
  selected.clear();
  viewParent = null;
  indexStack = [];
  persist();
  renderAll();
  fitSoon();
}

function selectPage(id) {
  const hit = findPage(id);
  if (!hit) return;
  lastBoardId = id;
  sectionView = null;
  expanded.add('nb:' + hit.notebook.id);
  expanded.add('sec:' + hit.section.id);
  if (hit.notebook.binderId) expanded.add('binder:' + hit.notebook.binderId);
  active = { kind: 'page', pageId: id };
  sel = null;
  selected.clear();
  viewParent = null;
  indexStack = [];
  persist();
  renderAll();
  fitSoon();
}

treeEl.addEventListener('click', (event) => {
  const act = event.target.closest('[data-act]');
  if (act) {
    event.stopPropagation();
    handleAct(act.dataset.act, act.dataset.id);
    return;
  }
  const backBoard = event.target.closest('[data-back-board]');
  if (backBoard) {
    selectPage(backBoard.dataset.backBoard);
    return;
  }
  const outlineSection = event.target.closest('[data-outline-section]');
  if (outlineSection) {
    toggleOutlineSection(outlineSection.dataset.outlineSection);
    return;
  }
  const editFlag = event.target.closest('[data-outline-edit]');
  if (editFlag) {
    editTreeItem(editFlag.dataset.outlineEdit);
    return;
  }
  const copyFlag = event.target.closest('[data-outline-copy]');
  if (copyFlag) {
    copyTreeItem(copyFlag.dataset.outlineCopy);
    return;
  }
  const outlineToggle = event.target.closest('[data-outline-toggle]');
  if (outlineToggle) {
    event.stopPropagation();
    const id = outlineToggle.dataset.outlineToggle;
    if (outlineCollapsed.has(id)) outlineCollapsed.delete(id);
    else outlineCollapsed.add(id);
    persist();
    renderTree();
    return;
  }
  const restRow = event.target.closest('[data-rest]');
  if (restRow) {
    resumeRest(restRow.dataset.rest);
    return;
  }
  const outlineGroup = event.target.closest('[data-outline-index]');
  if (outlineGroup) {
    openIndex(outlineGroup.dataset.outlineIndex);
    return;
  }
  const outlineIdea = event.target.closest('[data-outline-note]');
  if (outlineIdea) {
    const id = outlineIdea.dataset.outlineNote;
    const item = findActiveNote(id);
    const parent = item && item.parentId ? item.parentId : null;
    if (parent) {
      openIndex(parent);
    } else if (viewParent) {
      indexStack = [];
      viewParent = null;
      renderAll();
      fitSoon();
    }
    selectNote(id);
    return;
  }
  if (event.target.closest('[data-inbox]')) {
    selectInbox();
    return;
  }
  const page = event.target.closest('[data-page-id]');
  if (page) {
    selectPage(page.dataset.pageId);
    return;
  }
  const row = event.target.closest('[data-toggle]');
  if (row) toggle(row.dataset.toggle);
});

treeEl.addEventListener('contextmenu', (event) => {
  const row = event.target.closest('[data-outline-index], [data-outline-note], [data-rest]');
  if (!row) return;
  const id = row.dataset.outlineIndex || row.dataset.outlineNote || row.dataset.rest;
  if (!id || !findActiveNote(id)) return;
  event.preventDefault();
  selectNote(id);
  openTreeMenu(event.clientX, event.clientY, id);
});

treeEl.addEventListener('scroll', closeTreeMenu, { passive: true });

treeEl.addEventListener('dblclick', (event) => {
  const page = event.target.closest('[data-page-id]');
  if (page) {
    const hit = findPage(page.dataset.pageId);
    if (hit) renameThing('page', hit.page);
  }
});

function handleAct(act, id) {
  if (act === 'add-binder') addBinder();
  else if (act === 'add-notebook') addNotebook(id || null);
  else if (act === 'add-section') addSection(id);
  else if (act === 'add-page') addPage(id);
  else if (act === 'rename-binder') renameThing('shelf', data.binders.find((b) => b.id === id));
  else if (act === 'rename-notebook') renameThing('binder', data.notebooks.find((n) => n.id === id));
  else if (act === 'rename-section') renameThing('folder', findSection(id));
  else if (act === 'rename-page') renameThing('page', findPage(id)?.page);
  else if (act === 'del-binder') deleteBinder(id);
  else if (act === 'del-notebook') deleteNotebook(id);
  else if (act === 'del-section') deleteSection(id);
  else if (act === 'del-page') deletePage(id);
}

function findSection(id) {
  for (const nb of data.notebooks) {
    const sec = nb.sections.find((s) => s.id === id);
    if (sec) return sec;
  }
  return null;
}

async function addBinder() {
  const name = await askName('New shelf', '');
  if (name == null) return;
  mark();
  const binder = { id: uid(), name };
  data.binders.push(binder);
  expanded.add('binder:' + binder.id);
  persist();
  renderTree();
}

async function addNotebook(binderId) {
  const name = await askName('New binder', '');
  if (name == null) return;
  mark();
  const page = { id: uid(), name: 'Untitled page', notes: [] };
  const section = { id: uid(), name: 'First section', pages: [page] };
  const notebook = {
    id: uid(),
    name,
    color: NOTE_HEX[COLORS[data.notebooks.length % COLORS.length]],
    binderId: binderId || null,
    sections: [section],
  };
  data.notebooks.push(notebook);
  if (binderId) expanded.add('binder:' + binderId);
  expanded.add('nb:' + notebook.id);
  expanded.add('sec:' + section.id);
  active = { kind: 'page', pageId: page.id };
  viewParent = null;
  indexStack = [];
  selected.clear();
  persist();
  renderAll();
  fitSoon();
}

async function addSection(notebookId) {
  const notebook = data.notebooks.find((n) => n.id === notebookId);
  if (!notebook) return;
  const name = await askName('New folder', '');
  if (name == null) return;
  mark();
  const page = { id: uid(), name: 'Untitled page', notes: [] };
  const section = { id: uid(), name, pages: [page] };
  notebook.sections.push(section);
  expanded.add('nb:' + notebook.id);
  expanded.add('sec:' + section.id);
  active = { kind: 'page', pageId: page.id };
  viewParent = null;
  indexStack = [];
  selected.clear();
  persist();
  renderAll();
  fitSoon();
}

// A sub-board sits under a board and keeps its own cards, strings and ink.
async function addSubBoard(pageId) {
  const hit = findPage(pageId);
  if (!hit) return;
  const name = await askName('New sub-board', '', 'It sits under "' + hit.page.name + '" and holds its own cards.');
  if (name == null || !String(name).trim()) return;
  mark();
  const page = { id: uid(), name: truncateTitle(String(name).trim()), parentId: pageId, notes: [], links: [], ink: [], tree: { ignored: [], order: {} } };
  hit.section.pages.push(page);
  boardClosed.delete(pageId);
  expanded.add('sec:' + hit.section.id);
  active = { kind: 'page', pageId: page.id };
  viewParent = null;
  indexStack = [];
  selected.clear();
  persist();
  renderAll();
  fitSoon();
  toast('Sub-board added under ' + hit.page.name + '.');
}

async function addPage(sectionId) {
  const section = findSection(sectionId);
  if (!section) return;
  const name = await askName('New page', '');
  if (name == null) return;
  mark();
  const page = { id: uid(), name, notes: [] };
  section.pages.push(page);
  expanded.add('sec:' + section.id);
  active = { kind: 'page', pageId: page.id };
  viewParent = null;
  indexStack = [];
  selected.clear();
  persist();
  renderAll();
  fitSoon();
}

async function renameThing(kind, thing) {
  if (!thing) return;
  const label = kind[0].toUpperCase() + kind.slice(1);
  const name = await askName('Rename ' + kind, thing.name, label + ' names show in the library.');
  if (name == null || name === thing.name) return;
  mark();
  thing.name = name;
  persist();
  renderAll();
}

function deleteBinder(id) {
  const binder = data.binders.find((b) => b.id === id);
  if (!binder) return;
  if (!confirm(`Delete the shelf “${binder.name}”? Its binders stay, but become loose.`)) return;
  mark();
  for (const nb of data.notebooks) if (nb.binderId === id) nb.binderId = null;
  data.binders = data.binders.filter((b) => b.id !== id);
  expanded.delete('binder:' + id);
  persist();
  renderAll();
}

function deleteNotebook(id) {
  const notebook = data.notebooks.find((n) => n.id === id);
  if (!notebook) return;
  if (!confirm(`Delete the binder “${notebook.name}” and every page in it?`)) return;
  mark();
  data.notebooks = data.notebooks.filter((n) => n.id !== id);
  fixBoardParents();
  if (active.kind === 'page' && notebook.sections.some((s) => s.pages.some((p) => p.id === active.pageId))) {
    active = { kind: 'inbox' };
    sel = null;
    selected.clear();
    viewParent = null;
    indexStack = [];
  }
  persist();
  renderAll();
}

function deleteSection(id) {
  const section = findSection(id);
  if (!section) return;
  const notebook = data.notebooks.find((n) => n.sections.some((s) => s.id === id));
  if (!confirm(`Delete the folder “${section.name}” and its pages?`)) return;
  mark();
  notebook.sections = notebook.sections.filter((s) => s.id !== id);
  fixBoardParents();
  if (active.kind === 'page' && section.pages.some((p) => p.id === active.pageId)) {
    active = { kind: 'inbox' };
    sel = null;
    selected.clear();
    viewParent = null;
    indexStack = [];
  }
  persist();
  renderAll();
}

function subBoardsOf(id) {
  const out = [];
  for (const notebook of data.notebooks) {
    for (const section of notebook.sections) {
      for (const page of section.pages) {
        if (page.id !== id && page.parentId === id) out.push(page);
      }
    }
  }
  return out;
}

async function deletePage(id) {
  const hit = findPage(id);
  if (!hit) return;
  const subs = subBoardsOf(id);
  let mode = 'lift';
  if (subs.length) {
    // The user picks: keep the sub-boards or delete the whole branch.
    mode = await askBoardDelete(hit.page, subs.length);
    if (!mode) return;
  } else if (!confirm(`Delete the page “${hit.page.name}”?`)) {
    return;
  }
  mark();
  if (mode === 'cascade') {
    const doomed = boardDescendants(id);
    for (const notebook of data.notebooks) {
      for (const section of notebook.sections) {
        section.pages = section.pages.filter((page) => !doomed.has(page.id));
      }
    }
    for (const pageId of doomed) boardClosed.delete(pageId);
    if (active.kind === 'page' && doomed.has(active.pageId)) {
      active = { kind: 'inbox' };
      sel = null;
      selected.clear();
      viewParent = null;
      indexStack = [];
    }
  } else {
    // A sub-board never dies with its parent board. It moves up one level.
    const lift = hit.page.parentId && hit.page.parentId !== id ? hit.page.parentId : null;
    for (const sub of subs) sub.parentId = lift;
    hit.section.pages = hit.section.pages.filter((p) => p.id !== id);
    boardClosed.delete(id);
    if (active.kind === 'page' && active.pageId === id) {
      active = { kind: 'inbox' };
      sel = null;
      selected.clear();
      viewParent = null;
      indexStack = [];
    }
  }
  fixBoardParents();
  persist();
  renderAll();
}

/* ------------------------------------------------------------------ board */

function boardCenter() {
  const rect = stage.getBoundingClientRect();
  return {
    x: (rect.width / 2 - view.x) / view.z,
    y: (rect.height / 2 - view.y) / view.z,
  };
}

function centerViewOnNote(note) {
  if (!note) return;
  const rect = stage.getBoundingClientRect();
  view.x = rect.width / 2 - (note.x + note.w / 2) * view.z;
  view.y = rect.height / 2 - (note.y + note.h / 2) * view.z;
  applyView();
}

function toBoard(clientX, clientY) {
  const rect = stage.getBoundingClientRect();
  return {
    x: (clientX - rect.left - view.x) / view.z,
    y: (clientY - rect.top - view.y) / view.z,
  };
}

// A loose item is text or a shape that sits on the board by itself. It has no
// card body. Tie a string to it, or make it a card when it has context.
function makeLoose(type, x, y) {
  const size = type === 'circle' ? { w: 130, h: 130 } : type === 'box' ? { w: 190, h: 110 } : { w: 170, h: 44 };
  const label = type === 'text' ? 'Loose note' : type === 'box' ? 'Loose box' : 'Loose circle';
  const note = makeNote('', x - size.w / 2, y - size.h / 2, size.w, size.h, newColor, { parentId: viewParent || null });
  note.loose = type;
  note.title = '';
  note.text = label;
  return note;
}

function addLoose(type) {
  const p = boardCenter();
  const placed = activeNotes().filter((n) => n.loose).length % 6;
  mark();
  const note = makeLoose(type, p.x + placed * 36, p.y + placed * 26);
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderBoard();
  renderChrome();
  toast('Loose ' + (type === 'text' ? 'note' : type) + ' added. Drag it, or tie a string to it.');
}

async function editLoose(note) {
  if (!note || !note.loose) return;
  const next = await askName('Loose ' + (note.loose === 'text' ? 'note' : note.loose), note.text, 'Short text. Leave it empty for a bare shape.');
  if (next == null) return;
  mark();
  note.text = next.trim();
  persist();
  renderBoard();
}

function makeLooseCard(note) {
  if (!note || !note.loose) return;
  mark();
  const title = String(note.text || '').trim() || (note.loose === 'text' ? 'New card' : 'New card from shape');
  delete note.loose;
  note.title = truncateTitle(title);
  note.text = '';
  note.h = Math.max(note.h, 150);
  note.w = Math.max(note.w, 230);
  persist();
  renderBoard();
  renderChrome();
  openEditor(note.id);
  toast('It is a card now. Add the body text.');
}

function addNoteAt(x, y) {
  mark();
  const note = makeNote('', x - 115, y - 75, 230, 150, newColor, { parentId: viewParent || null });
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderBoard();
  renderChrome();
  openEditor(note.id);
}

function centerNote() {
  const p = boardCenter();
  addNoteAt(p.x, p.y);
}

/* --------------------------------------------------------------- rich editor */

function openEditor(id) {
  const note = findActiveNote(id);
  if (!note || note.class === 'index') return;
  if (note.loose) {
    editLoose(note);
    return;
  }
  if (!window.CraftEditor || !window.CraftEditor.mount) {
    toast('The rich editor did not load.');
    return;
  }
  if (editorDialog.open) editorDialog.close();
  document.querySelectorAll('.cre-pop').forEach((pop) => pop.remove());
  editorMount.replaceChildren();
  editorNoteId = note.id;
  editorWasNew = !String(note.text || '').trim() && !note.html && !String(note.title || '').trim() && !String(note.info || '').trim() && !cleanTodos(note.todos).length;
  editorTitle.value = String(note.title || '').trim() || (String(note.text || '').trim() || note.html ? contentTitle(note) : '');
  editorSubcategoryEl.value = note.subcategory || 'General';
  editorInfoEl.value = note.info || '';
  editorTagsEl.value = cleanTags(note.tags).join(', ');
  editorStageEl.innerHTML = STAGES.map((stage) => `<option value="${stage}">${STAGE_LABEL[stage]}</option>`).join('');
  editorStageEl.value = note.stage || 'idea';
  editorTodosEl.value = todosToText(note.todos);
  editorColor = isColor(note.color) ? note.color : 'yellow';
  renderColorPicker(editorColorsEl, editorColor, (color) => { editorColor = color; });
  editorCaptureNote.hidden = !note.capture;
  editorCaptureNote.textContent = note.capture ? `Captured ${note.capture.type}` : '';
  editorApi = window.CraftEditor.mount(editorMount, {
    html: note.html ? sanitizeRich(note.html) : textToHtml(note.text),
    groups: ['style', 'font', 'paragraph', 'insert', 'table', 'history'],
    height: '',
    pictureMax: 400000,
    app: 'Syncraft',
    scripts: { symbols: [], barcode: [] },
    ask: (title, text, options) => askName(title, (options && options.input && options.input.value) || '', text || ''),
    toast: (message) => toast(message),
  });
  for (const button of editorApi.bar.querySelectorAll('button')) {
    if (/Clip art|Barcode/.test(button.textContent)) button.remove();
  }
  editorDialog.showModal();
  editorDialog.scrollTop = 0;
  requestAnimationFrame(() => {
    editorApi?.focus();
    editorDialog.scrollTop = 0;
  });
}

function closeEditor() {
  if (editorDialog.open) editorDialog.close();
}

function discardNewEditorNote() {
  if (!editorWasNew) return;
  const note = findActiveNote(editorNoteId);
  if (note) {
    const notes = activeNotes();
    const at = notes.indexOf(note);
    if (at >= 0) notes.splice(at, 1);
    if (sel === note.id) sel = null;
    selected.delete(note.id);
    persist();
    renderAll();
  }
  editorWasNew = false;
}

function saveEditor() {
  const note = findActiveNote(editorNoteId);
  if (!note || !editorApi) {
    closeEditor();
    return false;
  }
  const text = String(editorApi.text() || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  const rawHtml = String(editorApi.html() || '');
  if (rawHtml.length > 700000) {
    toast('This note is too large to save. Remove a picture or some text.');
    return false;
  }
  const html = sanitizeRich(rawHtml) || textToHtml(text);
  const hasBody = text.trim() || editorTitle.value.trim() || editorInfoEl.value.trim() || editorTagsEl.value.trim() || editorTodosEl.value.trim() || /<(img|table|hr)\b/i.test(html);
  if (!hasBody && !note.capture) {
    mark();
    const notes = activeNotes();
    const at = notes.indexOf(note);
    if (at >= 0) notes.splice(at, 1);
    if (!persist()) {
      if (at >= 0) notes.splice(at, 0, note);
      return false;
    }
    sel = null;
    selected.clear();
    renderAll();
    editorWasNew = false;
    closeEditor();
    toast('Empty note removed.');
    return true;
  }
  const before = { text: note.text, html: note.html, title: note.title, subcategory: note.subcategory, info: note.info, color: note.color, tags: note.tags, todos: note.todos, stage: note.stage };
  const wasDone = new Map(cleanTodos(note.todos).map((task) => [task.text, task.done]));
  mark();
  note.text = text;
  note.html = html;
  note.title = truncateTitle(editorTitle.value) || truncateTitle(contentTitle({ text, html, capture: note.capture, class: note.class }));
  note.subcategory = truncateTitle(editorSubcategoryEl.value) || 'General';
  note.stage = cleanStage(editorStageEl.value, note.class);
  note.info = String(editorInfoEl.value || '').trim().slice(0, 2000);
  note.tags = cleanTags(editorTagsEl.value);
  note.todos = cleanTodos(
    editorTodosEl.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, TODOS_MAX)
      .map((line) => ({
        text: line.replace(/^\[x\]\s*/i, '').replace(/^x\s+/i, '').trim(),
        done: /^(\[x\]|x\s)/i.test(line),
      })),
  );
  for (const task of note.todos) if (!task.done && wasDone.get(task.text)) task.done = true;
  note.color = isColor(editorColor) ? editorColor : note.color;
  if (!persist()) {
    note.text = before.text;
    note.html = before.html;
    note.title = before.title;
    note.subcategory = before.subcategory;
    note.info = before.info;
    note.tags = before.tags;
    note.todos = before.todos;
    note.color = before.color;
    note.stage = before.stage;
    return false;
  }
  editorWasNew = false;
  renderAll();
  selectNote(note.id);
  closeEditor();
  toast('Note saved.');
  return true;
}

editorDialog.addEventListener('close', () => {
  discardNewEditorNote();
  document.querySelectorAll('.cre-pop').forEach((pop) => pop.remove());
  if (editorApi) editorApi.destroy();
  editorApi = null;
  editorNoteId = null;
  editorMount.replaceChildren();
});
$('editor-save').addEventListener('click', () => { if (saveEditor()) closeEditor(); });
$('editor-cancel').addEventListener('click', closeEditor);
$('editor-form').addEventListener('submit', (event) => event.preventDefault());

/* ------------------------------------------------------------------ capture */

function bytesWords(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function readDataUrl(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

function captureTargets() {
  const out = [];
  const seen = new Set();
  const add = (id, label, kind, context = '') => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    const clean = truncateTitle(label) || 'Untitled';
    out.push({ id: String(id), label: clean, kind, context });
  };
  for (const n of activeNotes()) {
    add(n.id, displayTitle(n), n.class === 'index' ? 'Group' : 'Idea', 'On this board');
  }
  for (const { page, section, notebook } of allPages()) {
    add(page.id, page.name, 'Board', `${notebook.name} / ${section.name}`);
  }
  for (const b of data.binders) add(b.id, b.name, 'Shelf');
  for (const nb of data.notebooks) add(nb.id, nb.name, 'Binder');
  for (const nb of data.notebooks) for (const sec of nb.sections) add(sec.id, sec.name, 'Folder', nb.name);
  return out;
}

function renderCaptureChips() {
  captureTypesEl.innerHTML = CAPTURE_TYPES.map((type) => {
    const on = captureDraft && captureDraft.type === type;
    return `<button type="button" class="cap-chip${on ? ' on' : ''}" data-capture-type="${type}" aria-pressed="${on}">${type}</button>`;
  }).join('');
}

function renderCapturePreview() {
  capturePreviewEl.replaceChildren();
  if (!captureDraft) return;
  if (captureDraft.image) {
    const img = document.createElement('img');
    img.src = captureDraft.image;
    img.alt = captureDraft.fileName || 'Captured image';
    capturePreviewEl.append(img);
  }
  if (captureDraft.fileName) {
    const line = document.createElement('div');
    line.className = 'capture-file';
    line.textContent = captureDraft.fileName + (captureDraft.size ? ` · ${bytesWords(captureDraft.size)}` : '');
    capturePreviewEl.append(line);
  }
  if (captureDraft.text) {
    const body = document.createElement('div');
    body.textContent = captureDraft.text.slice(0, 500) + (captureDraft.text.length > 500 ? '…' : '');
    capturePreviewEl.append(body);
  }
  if (!captureDraft.image && !captureDraft.fileName && !captureDraft.text) {
    capturePreviewEl.textContent = 'Nothing captured.';
  }
}

function renderCaptureResults() {
  if (!captureDraft) return;
  const q = captureSearchEl.value.trim().toLowerCase();
  const list = captureTargets()
    .filter((t) => !q || `${t.label} ${t.kind} ${t.context}`.toLowerCase().includes(q))
    .slice(0, 10);
  let html = '';
  if (captureDraft.link) {
    html += `<div class="cap-linked">Linked to <b>${esc(captureDraft.link.label)}</b><button type="button" data-clear-link aria-label="Remove link">×</button></div>`;
  }
  if (!list.length) {
    html += `<p class="cap-none">${q ? 'Nothing matches.' : 'No items yet.'}</p>`;
  } else {
    html += list.map((t) => {
      const on = captureDraft.link && captureDraft.link.id === t.id;
      return `<button type="button" class="cap-result${on ? ' is-on' : ''}" data-link-id="${esc(t.id)}" aria-pressed="${on}">
        <span><b>${esc(t.label)}</b>${t.context ? `<small>${esc(t.context)}</small>` : ''}</span><i>${esc(t.kind)}</i>
      </button>`;
    }).join('');
  }
  captureResultsEl.innerHTML = html;
}

function openCaptureEditor(note) {
  if (!note || !note.capture) return;
  const capture = note.capture;
  openCaptureDialog(
    {
      text: note.text || '',
      title: note.title || '',
      image: capture.image || '',
      fileName: capture.fileName || '',
      mime: capture.mime || '',
      type: capture.type,
      form: capture.form,
      subcategory: note.subcategory,
      info: note.info,
      color: note.color,
      link: capture.linkId
        ? { id: capture.linkId, label: capture.linkLabel || 'Linked item', kind: capture.linkKind || '' }
        : null,
    },
    note.id
  );
}

function openCaptureDialog(draft, editId = null) {
  if (!draft) return;
  const text = String(draft.text || '').trim();
  const fileName = String(draft.fileName || '');
  const image = String(draft.image || '');
  if (!text && !fileName && !image) {
    toast('Nothing to add.');
    return;
  }
  if (captureDialog.open) captureDialog.close();
  captureEditId = editId || null;
  const type = CAPTURE_TYPES.includes(draft.type) ? draft.type : 'Note';
  captureDraft = {
    text,
    title: truncateTitle(draft.title),
    image,
    fileName,
    mime: draft.mime || '',
    size: draft.size || 0,
    type,
    form: FORM_NAMES.includes(draft.form) ? draft.form : CAPTURE_FORM[type] || 'Idea',
    subcategory: truncateTitle(draft.subcategory) || 'General',
    info: String(draft.info || '').slice(0, 2000),
    color: isColor(draft.color) ? draft.color : CAPTURE_COLOR[type] || 'yellow',
    link: draft.link || null,
  };
  captureTitleEl.value = captureDraft.title;
  captureSubcategoryEl.value = captureDraft.subcategory;
  captureInfoEl.value = captureDraft.info;
  renderColorPicker(captureColorsEl, captureDraft.color, (color) => { captureDraft.color = color; });
  captureHeading.textContent = captureEditId ? 'Edit what it is' : 'Add what you have';
  captureAddBtn.textContent = captureEditId ? 'Save details' : 'Add it';
  captureSearchEl.value = '';
  captureStageEl.value = captureDraft.form;
  renderCaptureChips();
  renderCapturePreview();
  renderCaptureResults();
  captureDialog.showModal();
}

function saveCaptureEdit() {
  const note = findActiveNote(captureEditId);
  if (!note || !note.capture || !captureDraft) return false;
  const { type, form, link } = captureDraft;
  const beforeCapture = { type: note.capture.type, form: note.capture.form, linkId: note.capture.linkId, linkLabel: note.capture.linkLabel, linkKind: note.capture.linkKind };
  const beforeNote = { title: note.title, subcategory: note.subcategory, info: note.info, color: note.color };
  mark();
  note.capture.type = type;
  note.capture.form = form;
  note.capture.linkId = link ? link.id : null;
  note.capture.linkLabel = link ? link.label : '';
  note.capture.linkKind = link ? link.kind : '';
  note.title = truncateTitle(captureTitleEl.value.trim());
  note.subcategory = truncateTitle(captureSubcategoryEl.value) || 'General';
  note.info = String(captureInfoEl.value || '').trim().slice(0, 2000);
  note.color = isColor(captureDraft.color) ? captureDraft.color : note.color;
  if (!persist()) {
    Object.assign(note.capture, beforeCapture);
    note.title = beforeNote.title;
    note.subcategory = beforeNote.subcategory;
    note.info = beforeNote.info;
    note.color = beforeNote.color;
    return false;
  }
  renderAll();
  selectNote(note.id);
  toast('Capture details saved.');
  return true;
}

function baseLinkDetails(text) {
  const value = String(text || '').trim();
  const match = value.match(/https?:\/\/[^\s<>"']+/i)
    || value.match(/\bwww\.[^\s<>"']+/i)
    || value.match(/\b(?:x\.com|twitter\.com|linkedin\.com|indeed\.com|github\.com|youtube\.com|youtu\.be|reddit\.com)\/[^\s<>"']+/i);
  if (!match) return null;
  let raw = match[0].replace(/[),.;!?]+$/, '');
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  const clean = (value) => String(value || '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  const before = value.slice(0, match.index).trim().split(/\n+/).map((line) => line.trim()).filter(Boolean).pop() || '';
  let title = '';
  let subcategory = 'Web';
  let color = 'green';
  let info = url.href;

  if (host === 'x.com' || host === 'twitter.com') {
    const user = parts[0] && !['i', 'home', 'search', 'explore', 'notifications', 'messages'].includes(parts[0].toLowerCase()) ? parts[0] : '';
    if (parts[1] === 'status') title = user ? `X post by @${user}` : 'X post';
    else if (user) title = `X profile @${user}`;
    else title = 'X';
    subcategory = 'Social';
    color = 'blue';
    info = `X · ${url.href}`;
  } else if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
    if (parts[0] === 'in' && parts[1]) title = `LinkedIn profile · ${clean(parts[1])}`;
    else if (parts[0] === 'jobs' && parts[1] === 'view' && parts[2]) title = `LinkedIn job · ${parts[2]}`;
    else if (parts[0] === 'jobs' && url.searchParams.get('currentJobId')) title = `LinkedIn job · ${url.searchParams.get('currentJobId')}`;
    else if (parts[0] === 'jobs' && url.searchParams.get('keywords')) title = `LinkedIn jobs · ${clean(url.searchParams.get('keywords'))}`;
    else if (parts[0] === 'company' && parts[1]) title = `LinkedIn company · ${clean(parts[1])}`;
    else if (parts[0] === 'posts' && parts[1]) title = `LinkedIn post · ${clean(parts[1])}`;
    else title = 'LinkedIn';
    subcategory = 'Professional';
    color = 'blue';
    info = `LinkedIn · ${url.href}`;
  } else if (host === 'indeed.com' || host.endsWith('.indeed.com')) {
    const jk = url.searchParams.get('jk') || url.searchParams.get('vjk');
    const q = url.searchParams.get('q');
    if (jk) title = `Indeed job · ${jk}`;
    else if (parts[0] === 'viewjob') title = 'Indeed job';
    else if (q) title = `Indeed jobs · ${clean(q)}`;
    else title = 'Indeed';
    subcategory = 'Jobs';
    color = 'coral';
    info = `Indeed · ${url.href}`;
  } else if (host === 'github.com') {
    if (parts[0] && parts[1]) title = `GitHub · ${parts[0]}/${parts[1]}`;
    else if (parts[0]) title = `GitHub · ${parts[0]}`;
    else title = 'GitHub';
    subcategory = 'Code';
    color = 'green';
    info = `GitHub · ${url.href}`;
  } else if (host === 'youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? parts[0] : url.searchParams.get('v');
    const channel = parts[0] && parts[0].startsWith('@') ? parts[0] : '';
    title = id ? `YouTube video · ${id}` : channel ? `YouTube · ${channel}` : 'YouTube';
    subcategory = 'Video';
    color = 'coral';
    info = `YouTube · ${url.href}`;
  } else if (host === 'reddit.com' || host.endsWith('.reddit.com')) {
    if (parts[0] === 'r' && parts[1]) title = `Reddit · r/${parts[1]}`;
    else title = 'Reddit';
    subcategory = 'Community';
    color = 'coral';
    info = `Reddit · ${url.href}`;
  } else {
    title = host;
    if (parts.length) title += ` · ${clean(parts[parts.length - 1]).slice(0, 60)}`;
    subcategory = 'Web';
    color = 'green';
    info = url.href;
  }

  if (before) title = before;
  return {
    url: url.href,
    title: truncateTitle(title) || host,
    subcategory: truncateTitle(subcategory),
    color,
    type: 'Link',
    form: 'Library',
    info,
  };
}

function normalizeLinkRule(raw) {
  const rule = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(rule.id || uid()).slice(0, 80),
    enabled: rule.enabled !== false,
    mode: ['contains', 'host', 'regex'].includes(rule.mode) ? rule.mode : 'contains',
    match: String(rule.match || '').slice(0, 300),
    title: String(rule.title || '').slice(0, 128),
    type: CAPTURE_TYPES.includes(rule.type) ? rule.type : '',
    form: FORM_NAMES.includes(rule.form) ? rule.form : '',
    subcategory: String(rule.subcategory || '').slice(0, 128),
    color: isColor(rule.color) ? rule.color : '',
    info: String(rule.info || '').slice(0, 2000),
  };
}

function defaultLinkRules() {
  return DEFAULT_LINK_RULES.map((rule) => normalizeLinkRule(rule));
}

function loadLinkRuleConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(LINK_RULES_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { rules: defaultLinkRules(), script: '', seeded: true };
    const rules = Array.isArray(raw.rules) ? raw.rules.map(normalizeLinkRule) : [];
    const script = String(raw.script || '').slice(0, 20000);
    const seeded = raw.seeded === true || rules.length > 0 || script.trim().length > 0;
    return { rules: seeded ? rules : defaultLinkRules(), script, seeded: true };
  } catch {
    return { rules: defaultLinkRules(), script: '', seeded: true };
  }
}

function linkRuleMatches(rule, link) {
  const match = String(rule.match || '').trim();
  if (!match) return false;
  if (rule.mode === 'regex') {
    try { return new RegExp(match, 'i').test(link.url); } catch { return false; }
  }
  if (rule.mode === 'host') {
    const target = match.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].toLowerCase();
    return link.host === target || link.host.endsWith('.' + target);
  }
  return link.url.toLowerCase().includes(match.toLowerCase());
}

function expandLinkTemplate(template, link) {
  const values = {
    url: link.url,
    host: link.host,
    path: link.path,
    query: link.query,
    last: link.parts[link.parts.length - 1] || '',
    user: link.parts[0] || '',
  };
  return String(template || '').replace(/\{(url|host|path|query|last|user)\}/gi, (_, key) => values[key.toLowerCase()] || '');
}

function applyLinkRule(rule, link, result) {
  const next = { ...result };
  if (rule.title) next.title = expandLinkTemplate(rule.title, link);
  if (rule.type) next.type = rule.type;
  if (rule.form) next.form = rule.form;
  if (rule.subcategory) next.subcategory = expandLinkTemplate(rule.subcategory, link);
  if (rule.color) next.color = rule.color;
  if (rule.info) next.info = expandLinkTemplate(rule.info, link);
  return next;
}

function applyLinkScript(result, link, rule, config) {
  const script = String(config.script || '').trim();
  if (!script) return result;
  try {
    const fn = new Function('url', 'host', 'path', 'query', 'result', 'rule', script);
    const changes = fn(link.url, link.host, link.path, link.query, { ...result }, rule || null);
    if (!changes || typeof changes !== 'object') return result;
    return { ...result, ...changes };
  } catch (error) {
    return { ...result, scriptError: String(error.message || error) };
  }
}

function linkDetails(text, config = linkRuleConfig) {
  const base = baseLinkDetails(text);
  if (!base) return null;
  let url;
  try { url = new URL(base.url); } catch { return base; }
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  const link = {
    url: base.url,
    host: url.hostname.replace(/^www\./i, '').toLowerCase(),
    path: url.pathname,
    query: url.search,
    parts,
  };
  let result = { ...base };
  let matched = null;
  for (const raw of config.rules || []) {
    const rule = normalizeLinkRule(raw);
    if (!rule.enabled || !linkRuleMatches(rule, link)) continue;
    result = applyLinkRule(rule, link, result);
    matched = rule;
    break;
  }
  result = applyLinkScript(result, link, matched, config);
  return {
    ...result,
    title: truncateTitle(result.title) || base.title,
    subcategory: truncateTitle(result.subcategory) || base.subcategory,
    type: CAPTURE_TYPES.includes(result.type) ? result.type : base.type,
    form: FORM_NAMES.includes(result.form) ? result.form : base.form,
    color: isColor(result.color) ? result.color : base.color,
    info: String(result.info || '').slice(0, 2000),
    matchedRule: matched ? matched.id : null,
  };
}

function normalizeInputPlugin(raw) {
  const plugin = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(plugin.id || uid()).slice(0, 80),
    enabled: plugin.enabled !== false,
    name: String(plugin.name || 'Plugin').slice(0, 80),
    match: ['extension', 'mime', 'clipboard', 'all'].includes(plugin.match) ? plugin.match : 'extension',
    value: String(plugin.value || '').slice(0, 200),
    type: CAPTURE_TYPES.includes(plugin.type) ? plugin.type : '',
    form: FORM_NAMES.includes(plugin.form) ? plugin.form : '',
    subcategory: String(plugin.subcategory || '').slice(0, 128),
    color: isColor(plugin.color) ? plugin.color : '',
    title: String(plugin.title || '').slice(0, 128),
    info: String(plugin.info || '').slice(0, 2000),
    script: String(plugin.script || '').slice(0, 20000),
  };
}

function defaultInputPlugins() {
  return DEFAULT_INPUT_PLUGINS.map((plugin) => normalizeInputPlugin(plugin));
}

function loadInputPlugins() {
  try {
    const raw = JSON.parse(localStorage.getItem(INPUT_PLUGINS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { plugins: defaultInputPlugins(), seeded: true };
    const plugins = Array.isArray(raw.plugins) ? raw.plugins.map(normalizeInputPlugin) : [];
    const seeded = raw.seeded === true || plugins.length > 0;
    return { plugins: seeded ? plugins : defaultInputPlugins(), seeded: true };
  } catch {
    return { plugins: defaultInputPlugins(), seeded: true };
  }
}

function inputPluginMatches(plugin, input) {
  if (plugin.match === 'all') return true;
  const value = String(plugin.value || '').trim().toLowerCase();
  if (plugin.match === 'clipboard') {
    if (input.kind !== 'clipboard') return false;
    if (!value) return true;
    if (value === 'html') return !!input.html;
    if (value === 'image') return !!input.image;
    return !!input.text;
  }
  if (input.kind !== 'file') return false;
  if (plugin.match === 'extension') {
    const name = String(input.name || '').toLowerCase();
    return value.split(',').map((part) => part.trim().replace(/^\./, '')).filter(Boolean)
      .some((ext) => name.endsWith('.' + ext));
  }
  if (plugin.match === 'mime') {
    const mime = String(input.mime || '').toLowerCase();
    return value.split(',').map((part) => part.trim()).filter(Boolean)
      .some((type) => mime === type || mime.startsWith(type));
  }
  return false;
}

function pluginBase(input) {
  const isImage = !!input.image;
  const isFile = input.kind === 'file';
  const name = String(input.name || '').trim();
  const baseName = name.replace(/\.[^.]+$/, '') || (isFile ? 'File' : 'Clipboard');
  return {
    title: isFile ? baseName : (firstLine(input.text) || 'Clipboard'),
    type: isImage ? 'Image' : isFile ? 'Document' : 'Note',
    form: isImage ? 'Sketch' : isFile ? 'Collection' : 'Idea',
    subcategory: isFile ? 'File' : 'Clipboard',
    color: isImage ? 'pink' : isFile ? 'blue' : 'yellow',
    info: isFile ? [input.mime, input.size ? bytesWords(input.size) : ''].filter(Boolean).join(' · ') : '',
    text: String(input.text || ''),
    html: String(input.html || ''),
    image: String(input.image || ''),
    plain: htmlText(input.html || input.text),
  };
}

function expandPluginTemplate(template, input) {
  const name = String(input.name || '');
  const base = name.replace(/\.[^.]+$/, '');
  const ext = name.includes('.') ? name.split('.').pop() : '';
  const values = {
    name,
    base,
    ext,
    mime: input.mime || '',
    size: input.size ? bytesWords(input.size) : '',
    kind: input.kind || '',
  };
  return String(template || '').replace(/\{(name|base|ext|mime|size|kind)\}/gi, (_, key) => values[key.toLowerCase()] || '');
}

function applyInputPlugin(plugin, input, result) {
  const next = { ...result };
  if (plugin.title) next.title = expandPluginTemplate(plugin.title, input);
  if (plugin.type) next.type = plugin.type;
  if (plugin.form) next.form = plugin.form;
  if (plugin.subcategory) next.subcategory = expandPluginTemplate(plugin.subcategory, input);
  if (plugin.color) next.color = plugin.color;
  if (plugin.info) next.info = expandPluginTemplate(plugin.info, input);
  return next;
}

function applyInputPluginScript(result, input, plugin) {
  const script = String(plugin.script || '').trim();
  if (!script) return result;
  let json = null;
  if (input.text && (/json/i.test(input.mime || '') || /\.json$/i.test(input.name || ''))) {
    try { json = JSON.parse(input.text); } catch { json = null; }
  }
  try {
    const fn = new Function('name', 'mime', 'size', 'kind', 'text', 'html', 'image', 'plain', 'result', 'json', script);
    const changes = fn(input.name || '', input.mime || '', input.size || 0, input.kind || '', input.text || '', input.html || '', input.image || '', result.plain || '', { ...result }, json);
    if (!changes || typeof changes !== 'object') return result;
    return { ...result, ...changes };
  } catch (error) {
    return { ...result, scriptError: String(error.message || error) };
  }
}

function runInputPlugins(input, config = inputPluginConfig) {
  const base = pluginBase(input);
  let result = { ...base };
  let matched = null;
  for (const raw of config.plugins || []) {
    const plugin = normalizeInputPlugin(raw);
    if (!plugin.enabled || !inputPluginMatches(plugin, input)) continue;
    result = applyInputPlugin(plugin, input, result);
    result = applyInputPluginScript(result, input, plugin);
    matched = plugin;
    break;
  }
  const text = String(result.text || '').trim() || htmlText(result.html);
  return {
    ...result,
    title: truncateTitle(result.title) || base.title,
    type: CAPTURE_TYPES.includes(result.type) ? result.type : base.type,
    form: FORM_NAMES.includes(result.form) ? result.form : base.form,
    subcategory: truncateTitle(result.subcategory) || base.subcategory,
    color: isColor(result.color) ? result.color : base.color,
    info: String(result.info || '').slice(0, 2000),
    text: text.slice(0, 2000),
    html: String(result.html || '').slice(0, 300000),
    image: String(result.image || ''),
    matchedPlugin: matched ? matched.id : null,
    scriptError: result.scriptError || '',
  };
}

function ruleOptions(items, value, blank) {
  return `<option value="">${esc(blank)}</option>` + items.map((item) => {
    const key = typeof item === 'string' ? item : item[0];
    const label = typeof item === 'string' ? item.charAt(0).toUpperCase() + item.slice(1) : item[1];
    return `<option value="${esc(key)}"${key === value ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');
}

function renderLinkRuleRows() {
  if (!linkRuleListEl || !linkRulesDraft) return;
  if (!linkRulesDraft.rules.length) {
    linkRuleListEl.innerHTML = '<p class="empty-hint">No rules yet. Add one, or use the script below.</p>';
    return;
  }
  linkRuleListEl.innerHTML = linkRulesDraft.rules.map((rule, index) => `
    <section class="rule-card" data-rule-id="${esc(rule.id)}">
      <div class="rule-head">
        <label class="rule-on"><input type="checkbox" data-rule-field="enabled"${rule.enabled ? ' checked' : ''} /> Rule ${index + 1}</label>
        <span class="rule-actions">
          <button type="button" class="rule-icon" data-rule-action="up" title="Move up" aria-label="Move rule up"${index === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="rule-icon" data-rule-action="down" title="Move down" aria-label="Move rule down"${index === linkRulesDraft.rules.length - 1 ? ' disabled' : ''}>↓</button>
          <button type="button" class="rule-icon danger" data-rule-action="delete" title="Delete rule" aria-label="Delete rule">×</button>
        </span>
      </div>
      <div class="rule-match">
        <select data-rule-field="mode" aria-label="Match type">
          <option value="contains"${rule.mode === 'contains' ? ' selected' : ''}>URL contains</option>
          <option value="host"${rule.mode === 'host' ? ' selected' : ''}>Host is</option>
          <option value="regex"${rule.mode === 'regex' ? ' selected' : ''}>Regex</option>
        </select>
        <input data-rule-field="match" value="${esc(rule.match)}" placeholder="x.com, linkedin.com/jobs, example.*" maxlength="300" />
      </div>
      <div class="rule-fields">
        <label>Title template<input data-rule-field="title" value="${esc(rule.title)}" placeholder="{host} · {last}" maxlength="128" /></label>
        <label>Type<select data-rule-field="type">${ruleOptions(CAPTURE_TYPES, rule.type, 'Keep type')}</select></label>
        <label>Form<select data-rule-field="form">${ruleOptions(FORM_NAMES, rule.form, 'Keep form')}</select></label>
        <label>Sub category<input data-rule-field="subcategory" value="${esc(rule.subcategory)}" placeholder="Keep sub category" maxlength="128" /></label>
        <label>Colour<select data-rule-field="color">${ruleOptions(COLORS, rule.color, 'Keep colour')}</select></label>
        <label>Information<input data-rule-field="info" value="${esc(rule.info)}" placeholder="Keep information" maxlength="2000" /></label>
      </div>
    </section>`).join('');
}

function openLinkRules() {
  if (!linkRulesDialog) return;
  linkRulesDraft = {
    rules: linkRuleConfig.rules.map((rule) => normalizeLinkRule({ ...rule })),
    script: linkRuleConfig.script || '',
  };
  linkRulesScriptEl.value = linkRulesDraft.script;
  linkRuleTestEl.value = '';
  linkRulesPreviewEl.hidden = true;
  renderLinkRuleRows();
  if (!linkRulesDialog.open) linkRulesDialog.showModal();
}

function saveLinkRules() {
  const script = linkRulesScriptEl.value.slice(0, 20000);
  try {
    new Function('url', 'host', 'path', 'query', 'result', 'rule', script);
  } catch (error) {
    toast('Script error: ' + (error.message || error));
    return;
  }
  linkRuleConfig = {
    rules: linkRulesDraft.rules.map((rule) => normalizeLinkRule(rule)),
    script,
    seeded: true,
  };
  try {
    localStorage.setItem(LINK_RULES_KEY, JSON.stringify(linkRuleConfig));
  } catch {
    toast('Could not save the link rules in this browser.');
    return;
  }
  linkRulesDialog.close();
  toast('Link rules saved.');
}

function testLinkRules() {
  const value = linkRuleTestEl.value.trim();
  if (!value) {
    toast('Paste a link to test.');
    return;
  }
  if (!linkRulesDraft) return;
  const result = linkDetails(value, { rules: linkRulesDraft.rules, script: linkRulesScriptEl.value });
  linkRulesPreviewEl.hidden = false;
  if (!result) {
    linkRulesPreviewEl.innerHTML = '<p class="rules-error">No web link found in that text.</p>';
    return;
  }
  const matched = linkRulesDraft.rules.find((rule) => rule.id === result.matchedRule);
  linkRulesPreviewEl.innerHTML = `
    <div class="rules-result-head"><b>${esc(result.title)}</b><span>${matched ? 'Rule ' + (linkRulesDraft.rules.indexOf(matched) + 1) : 'Built-in handling'}</span></div>
    <div class="rules-result-grid">
      <span>Type</span><b>${esc(result.type)}</b>
      <span>Form</span><b>${esc(result.form)}</b>
      <span>Sub category</span><b>${esc(result.subcategory)}</b>
      <span>Colour</span><b>${esc(result.color)}</b>
      <span>Information</span><b>${esc(result.info)}</b>
    </div>
    ${result.scriptError ? `<p class="rules-error">Script: ${esc(result.scriptError)}</p>` : ''}`;
}

function updateLinkRuleField(event) {
  const field = event.target.dataset.ruleField;
  const card = event.target.closest('[data-rule-id]');
  const rule = card && linkRulesDraft?.rules.find((item) => item.id === card.dataset.ruleId);
  if (!field || !rule) return;
  rule[field] = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
}

linkRuleListEl?.addEventListener('input', updateLinkRuleField);
linkRuleListEl?.addEventListener('change', updateLinkRuleField);

linkRuleListEl?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-rule-action]');
  const card = event.target.closest('[data-rule-id]');
  if (!button || !card || !linkRulesDraft) return;
  const index = linkRulesDraft.rules.findIndex((rule) => rule.id === card.dataset.ruleId);
  if (index < 0) return;
  const action = button.dataset.ruleAction;
  if (action === 'delete') linkRulesDraft.rules.splice(index, 1);
  else if (action === 'up' && index > 0) [linkRulesDraft.rules[index - 1], linkRulesDraft.rules[index]] = [linkRulesDraft.rules[index], linkRulesDraft.rules[index - 1]];
  else if (action === 'down' && index < linkRulesDraft.rules.length - 1) [linkRulesDraft.rules[index + 1], linkRulesDraft.rules[index]] = [linkRulesDraft.rules[index], linkRulesDraft.rules[index + 1]];
  else return;
  renderLinkRuleRows();
});

$('link-rule-add')?.addEventListener('click', () => {
  if (!linkRulesDraft) return;
  linkRulesDraft.rules.push(normalizeLinkRule({ enabled: true, mode: 'contains', match: '' }));
  renderLinkRuleRows();
});
$('link-rule-test-btn')?.addEventListener('click', testLinkRules);
$('link-rules-save')?.addEventListener('click', saveLinkRules);
$('link-rules-close')?.addEventListener('click', () => linkRulesDialog.close());
$('capture-link-rules')?.addEventListener('click', openLinkRules);
$('link-rules-form')?.addEventListener('submit', (event) => {
  if (event.submitter && event.submitter.value === 'cancel') return;
  event.preventDefault();
  saveLinkRules();
});

function renderInputPluginRows() {
  if (!inputPluginListEl || !inputPluginsDraft) return;
  if (!inputPluginsDraft.plugins.length) {
    inputPluginListEl.innerHTML = '<p class="empty-hint">No plugins yet. Add one for a file type or clipboard input.</p>';
    return;
  }
  inputPluginListEl.innerHTML = inputPluginsDraft.plugins.map((plugin, index) => `
    <section class="rule-card plugin-card" data-plugin-id="${esc(plugin.id)}">
      <div class="rule-head">
        <label class="rule-on"><input type="checkbox" data-plugin-field="enabled"${plugin.enabled ? ' checked' : ''} /> Plugin ${index + 1}</label>
        <span class="rule-actions">
          <button type="button" class="rule-icon" data-plugin-action="up" title="Move up" aria-label="Move plugin up"${index === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="rule-icon" data-plugin-action="down" title="Move down" aria-label="Move plugin down"${index === inputPluginsDraft.plugins.length - 1 ? ' disabled' : ''}>↓</button>
          <button type="button" class="rule-icon danger" data-plugin-action="delete" title="Delete plugin" aria-label="Delete plugin">×</button>
        </span>
      </div>
      <div class="rule-match plugin-match">
        <input data-plugin-field="name" value="${esc(plugin.name)}" placeholder="Plugin name" maxlength="80" />
        <select data-plugin-field="match" aria-label="Match type">
          <option value="extension"${plugin.match === 'extension' ? ' selected' : ''}>File extension</option>
          <option value="mime"${plugin.match === 'mime' ? ' selected' : ''}>File type</option>
          <option value="clipboard"${plugin.match === 'clipboard' ? ' selected' : ''}>Clipboard</option>
          <option value="all"${plugin.match === 'all' ? ' selected' : ''}>Any input</option>
        </select>
        <input data-plugin-field="value" value="${esc(plugin.value)}" placeholder="md,markdown / image/ / text" maxlength="200" />
      </div>
      <div class="rule-fields">
        <label>Title template<input data-plugin-field="title" value="${esc(plugin.title)}" placeholder="Keep the file name" maxlength="128" /></label>
        <label>Type<select data-plugin-field="type">${ruleOptions(CAPTURE_TYPES, plugin.type, 'Keep type')}</select></label>
        <label>Form<select data-plugin-field="form">${ruleOptions(FORM_NAMES, plugin.form, 'Keep form')}</select></label>
        <label>Sub category<input data-plugin-field="subcategory" value="${esc(plugin.subcategory)}" placeholder="Keep sub category" maxlength="128" /></label>
        <label>Colour<select data-plugin-field="color">${ruleOptions(COLORS, plugin.color, 'Keep colour')}</select></label>
        <label>Information<input data-plugin-field="info" value="${esc(plugin.info)}" placeholder="Keep information" maxlength="2000" /></label>
      </div>
      <label class="plugin-script">Script<textarea data-plugin-field="script" rows="4" spellcheck="false">${esc(plugin.script)}</textarea></label>
    </section>`).join('');
}

function openInputPlugins() {
  if (!inputPluginsDialog) return;
  inputPluginsDraft = {
    plugins: inputPluginConfig.plugins.map((plugin) => normalizeInputPlugin({ ...plugin })),
  };
  inputPluginTestNameEl.value = '';
  inputPluginTestTextEl.value = '';
  inputPluginsPreviewEl.hidden = true;
  renderInputPluginRows();
  if (!inputPluginsDialog.open) inputPluginsDialog.showModal();
}

function saveInputPlugins() {
  for (const plugin of inputPluginsDraft.plugins) {
    try {
      new Function('name', 'mime', 'size', 'kind', 'text', 'html', 'image', 'plain', 'result', 'json', plugin.script || '');
    } catch (error) {
      toast(`Script error in ${plugin.name || 'a plugin'}: ${error.message || error}`);
      return;
    }
  }
  inputPluginConfig = {
    plugins: inputPluginsDraft.plugins.map((plugin) => normalizeInputPlugin(plugin)),
    seeded: true,
  };
  try {
    localStorage.setItem(INPUT_PLUGINS_KEY, JSON.stringify(inputPluginConfig));
  } catch {
    toast('Could not save the input plugins in this browser.');
    return;
  }
  inputPluginsDialog.close();
  toast('Input plugins saved.');
}

function testInputPlugins() {
  const name = inputPluginTestNameEl.value.trim();
  const text = inputPluginTestTextEl.value;
  if (!name && !text.trim()) {
    toast('Add a file name or some text to test.');
    return;
  }
  if (!inputPluginsDraft) return;
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const mime = ext === 'md' || ext === 'markdown' ? 'text/markdown'
    : ext === 'json' ? 'application/json'
      : ext === 'html' || ext === 'htm' ? 'text/html'
        : ext === 'csv' ? 'text/csv'
          : ext === 'pdf' ? 'application/pdf'
            : ext === 'png' ? 'image/png'
              : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
                : '';
  const result = runInputPlugins({
    kind: name ? 'file' : 'clipboard',
    name,
    mime,
    size: text.length,
    text,
    html: '',
    image: '',
  }, { plugins: inputPluginsDraft.plugins });
  const matched = inputPluginsDraft.plugins.find((plugin) => plugin.id === result.matchedPlugin);
  inputPluginsPreviewEl.hidden = false;
  inputPluginsPreviewEl.innerHTML = `
    <div class="rules-result-head"><b>${esc(result.title)}</b><span>${matched ? esc(matched.name) : 'No plugin matched'}</span></div>
    <div class="rules-result-grid">
      <span>Type</span><b>${esc(result.type)}</b>
      <span>Form</span><b>${esc(result.form)}</b>
      <span>Sub category</span><b>${esc(result.subcategory)}</b>
      <span>Colour</span><b>${esc(result.color)}</b>
      <span>Information</span><b>${esc(result.info)}</b>
      <span>Text</span><b>${esc(result.text.slice(0, 160))}</b>
    </div>
    ${result.scriptError ? `<p class="rules-error">Script: ${esc(result.scriptError)}</p>` : ''}`;
}

function updateInputPluginField(event) {
  const field = event.target.dataset.pluginField;
  const card = event.target.closest('[data-plugin-id]');
  const plugin = card && inputPluginsDraft?.plugins.find((item) => item.id === card.dataset.pluginId);
  if (!field || !plugin) return;
  plugin[field] = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
}

inputPluginListEl?.addEventListener('input', updateInputPluginField);
inputPluginListEl?.addEventListener('change', updateInputPluginField);

inputPluginListEl?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-plugin-action]');
  const card = event.target.closest('[data-plugin-id]');
  if (!button || !card || !inputPluginsDraft) return;
  const index = inputPluginsDraft.plugins.findIndex((plugin) => plugin.id === card.dataset.pluginId);
  if (index < 0) return;
  const action = button.dataset.pluginAction;
  if (action === 'delete') inputPluginsDraft.plugins.splice(index, 1);
  else if (action === 'up' && index > 0) [inputPluginsDraft.plugins[index - 1], inputPluginsDraft.plugins[index]] = [inputPluginsDraft.plugins[index], inputPluginsDraft.plugins[index - 1]];
  else if (action === 'down' && index < inputPluginsDraft.plugins.length - 1) [inputPluginsDraft.plugins[index + 1], inputPluginsDraft.plugins[index]] = [inputPluginsDraft.plugins[index], inputPluginsDraft.plugins[index + 1]];
  else return;
  renderInputPluginRows();
});

$('plugin-add')?.addEventListener('click', () => {
  if (!inputPluginsDraft) return;
  inputPluginsDraft.plugins.push(normalizeInputPlugin({ enabled: true, name: 'New plugin', match: 'extension', value: '', type: 'Note', form: 'Idea', color: 'yellow' }));
  renderInputPluginRows();
});
$('plugin-test-btn')?.addEventListener('click', testInputPlugins);
$('input-plugins-save')?.addEventListener('click', saveInputPlugins);
$('input-plugins-close')?.addEventListener('click', () => inputPluginsDialog.close());
$('capture-input-plugins')?.addEventListener('click', openInputPlugins);
$('input-plugins-form')?.addEventListener('submit', (event) => {
  if (event.submitter && event.submitter.value === 'cancel') return;
  event.preventDefault();
  saveInputPlugins();
});

function handleCaptureText(text, html = '') {
  const value = String(text || '').trim();
  if (!value && !html) {
    toast('The clipboard is empty.');
    return;
  }
  const link = linkDetails(value);
  if (link) {
    openCaptureDialog({
      text: link.url,
      title: link.title,
      type: 'Link',
      form: 'Library',
      subcategory: link.subcategory,
      info: link.info,
      color: link.color,
    });
    return;
  }
  const result = runInputPlugins({
    kind: 'clipboard',
    name: 'Clipboard',
    mime: html ? 'text/html' : 'text/plain',
    size: value.length,
    text: value,
    html,
    image: '',
  });
  openCaptureDialog({
    text: result.text,
    title: result.title,
    type: result.type,
    form: result.form,
    subcategory: result.subcategory,
    info: result.info,
    color: result.color,
  });
}

async function handleCaptureFile(file) {
  if (!file) return;
  const isImage = String(file.type).startsWith('image/');
  let image = '';
  let text = '';
  if (isImage && file.size <= 1300000) image = await readDataUrl(file);
  const textLike = String(file.type).startsWith('text/') || /\.(txt|md|markdown|csv|json|log|html?|xml|ya?ml)$/i.test(file.name);
  if (!isImage && textLike && file.size <= 200000) {
    try { text = await file.text(); } catch { text = ''; }
  }
  const result = runInputPlugins({
    kind: 'file',
    name: file.name,
    mime: file.type,
    size: file.size,
    text,
    html: '',
    image,
  });
  openCaptureDialog({
    image: result.image || image,
    text: result.text,
    fileName: file.name,
    mime: file.type,
    size: file.size,
    title: result.title,
    type: result.type,
    form: result.form,
    subcategory: result.subcategory,
    info: result.info,
    color: result.color,
  });
  if (isImage && !image) toast('This image is too large to store in the browser. Only its name is kept.');
  else if (!isImage && textLike && !text) toast('This file is too large to read. Only its name is kept.');
}

async function captureFromClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    toast('Press Ctrl+V on the board to paste.');
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((type) => type.startsWith('image/'));
      if (imageType) {
        const blob = await item.getType(imageType);
        await handleCaptureFile(new File([blob], 'Clipboard image', { type: imageType }));
        return;
      }
      const htmlType = item.types.find((type) => type === 'text/html');
      const textType = item.types.find((type) => type === 'text/plain');
      if (htmlType || textType) {
        const html = htmlType ? await (await item.getType(htmlType)).text() : '';
        const text = textType ? await (await item.getType(textType)).text() : '';
        handleCaptureText(text, html);
        return;
      }
    }
    toast('The clipboard is empty.');
  } catch {
    toast('Press Ctrl+V on the board to paste.');
  }
}

function commitCapture() {
  if (!captureDraft) return false;
  if (captureEditId) return saveCaptureEdit();
  const { type, form, link } = captureDraft;
  const title = truncateTitle(captureTitleEl.value.trim());
  const subcategory = truncateTitle(captureSubcategoryEl.value) || 'General';
  const info = String(captureInfoEl.value || '').trim().slice(0, 2000);
  const previousSel = sel;
  const previousSelected = new Set(selected);
  const body = captureDraft.text
    ? (captureDraft.fileName ? `${captureDraft.fileName}\n${captureDraft.text}` : captureDraft.text)
    : (captureDraft.fileName || (type === 'Image' ? 'Image' : ''));
  const p = boardCenter();
  const n = activeNotes().length;
  mark();
  const note = makeNote(
    body.slice(0, 2000),
    p.x - 120 + (n % 4) * 40,
    p.y - 80 + (n % 3) * 30,
    type === 'Image' ? 250 : 240,
    type === 'Image' ? 220 : 195,
    isColor(captureDraft.color) ? captureDraft.color : CAPTURE_COLOR[type] || 'yellow',
    {
      parentId: viewParent || null,
      title,
      subcategory,
      info,
      capture: {
        type,
        form,
        linkId: link ? link.id : null,
        linkLabel: link ? link.label : '',
        linkKind: link ? link.kind : '',
        fileName: captureDraft.fileName,
        mime: captureDraft.mime,
        image: captureDraft.image,
      },
    }
  );
  activeNotes().push(note);
  sectionView = null;
  sel = note.id;
  selected = new Set([note.id]);
  if (!persist()) {
    const at = activeNotes().indexOf(note);
    if (at >= 0) activeNotes().splice(at, 1);
    sel = previousSel;
    selected = previousSelected;
    renderAll();
    return false;
  }
  renderAll();
  selectNote(note.id);
  centerViewOnNote(note);
  toast(`Added ${type.toLowerCase()} as ${form}.`);
  return true;
}

async function wrapSelected() {
  const notes = [...selected]
    .map(findActiveNote)
    .filter((n) => n && n.class === 'note' && (n.parentId || null) === (viewParent || null));
  if (notes.length < 2) {
    toast('Select two or more notes with Shift or Ctrl, then wrap them.');
    return;
  }
  const title = await askName('Name this group', '', 'The ideas stay. The group holds them.');
  if (title == null) return;
  mark();
  const flights = notes
    .map((n) => {
      const el = canvas.querySelector(`.note[data-id="${CSS.escape(n.id)}"]`);
      return el ? { rect: el.getBoundingClientRect(), bg: getComputedStyle(el).backgroundColor } : null;
    })
    .filter(Boolean);
  const minX = Math.min(...notes.map((n) => n.x));
  const minY = Math.min(...notes.map((n) => n.y));
  const maxX = Math.max(...notes.map((n) => n.x + n.w));
  const maxY = Math.max(...notes.map((n) => n.y + n.h));
  const index = makeIndex(
    title,
    minX + (maxX - minX) / 2 - 130,
    minY + (maxY - minY) / 2 - 85,
    viewParent || null,
    'yellow'
  );
  activeNotes().push(index);
  for (const note of notes) note.parentId = index.id;
  sel = index.id;
  selected = new Set([index.id]);
  persist();
  renderAll();
  flyInto(index.id, flights);
  toast(`Wrapped ${notes.length} ideas into a group. Double-click it to open.`);
}

function flyInto(indexId, flights) {
  if (!flights.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = canvas.querySelector(`.note[data-id="${CSS.escape(indexId)}"]`);
  if (!target) return;
  const to = target.getBoundingClientRect();
  for (const flight of flights) {
    const ghost = document.createElement('div');
    ghost.className = 'fly-ghost';
    ghost.style.left = flight.rect.left + 'px';
    ghost.style.top = flight.rect.top + 'px';
    ghost.style.width = flight.rect.width + 'px';
    ghost.style.height = flight.rect.height + 'px';
    ghost.style.background = flight.bg;
    document.body.append(ghost);
    const dx = to.left + to.width / 2 - (flight.rect.left + flight.rect.width / 2);
    const dy = to.top + to.height / 2 - (flight.rect.top + flight.rect.height / 2);
    requestAnimationFrame(() => {
      ghost.style.transform = `translate(${dx}px, ${dy}px) scale(0.18)`;
      ghost.style.opacity = '0';
    });
    setTimeout(() => ghost.remove(), 560);
  }
}

function openGroupEditor(id) {
  const note = findActiveNote(id);
  if (!note || note.class !== 'index') return;
  if (groupDialog.open) groupDialog.close();
  groupEditId = id;
  groupColor = isColor(note.color) ? note.color : 'yellow';
  groupTitleEl.value = String(note.title || '').trim() || displayTitle(note);
  groupSubEl.value = note.subcategory || 'General';
  groupInfoEl.value = note.info || '';
  renderColorPicker(groupColorsEl, groupColor, (color) => { groupColor = color; });
  groupDialog.showModal();
  setTimeout(() => groupTitleEl.focus(), 0);
}

function saveGroupEditor() {
  const note = findActiveNote(groupEditId);
  if (!note || note.class !== 'index') {
    groupDialog.close();
    return;
  }
  const title = truncateTitle(groupTitleEl.value.trim());
  const sub = truncateTitle(groupSubEl.value.trim()) || 'General';
  const info = String(groupInfoEl.value || '').trim().slice(0, 2000);
  if (title === note.title && sub === note.subcategory && info === note.info && groupColor === note.color) {
    groupDialog.close();
    return;
  }
  mark();
  note.title = title;
  note.subcategory = sub;
  note.info = info;
  note.color = groupColor;
  persist();
  groupDialog.close();
  renderAll();
  toast('Group updated.');
}

function editTreeItem(id) {
  const item = findActiveNote(id);
  if (!item) return;
  if (item.class === 'index') openGroupEditor(id);
  else openEditor(id);
}

function copyTreeItem(id) {
  const item = findActiveNote(id);
  if (!item) return;
  selectNote(id);
  copySelected();
}

function openTreeMenu(x, y, id) {
  const item = findActiveNote(id);
  if (!item) return;
  if (!groupMenuEl.hidden) closeGroupMenu();
  treeMenuId = id;
  const isGroup = item.class === 'index';
  const edit = treeMenuEl.querySelector('[data-tree-act="edit"]');
  const copy = treeMenuEl.querySelector('[data-tree-act="copy"]');
  const open = treeMenuEl.querySelector('[data-tree-act="open"]');
  if (edit) edit.textContent = isGroup ? 'Edit group' : 'Edit idea';
  if (copy) copy.textContent = isGroup ? 'Copy group' : 'Copy idea';
  if (open) open.hidden = !isGroup;
  treeMenuEl.hidden = false;
  const left = Math.max(8, Math.min(x, window.innerWidth - treeMenuEl.offsetWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - treeMenuEl.offsetHeight - 8));
  treeMenuEl.style.left = left + 'px';
  treeMenuEl.style.top = top + 'px';
}

function closeTreeMenu() {
  treeMenuEl.hidden = true;
  treeMenuId = null;
}

function openGroupMenu(x, y, id) {
  if (!appMenuEl.hidden) closeAppMenu();
  if (!treeMenuEl.hidden) closeTreeMenu();
  groupMenuId = id;
  groupMenuEl.hidden = false;
  const left = Math.max(8, Math.min(x, window.innerWidth - groupMenuEl.offsetWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - groupMenuEl.offsetHeight - 8));
  groupMenuEl.style.left = left + 'px';
  groupMenuEl.style.top = top + 'px';
}

function closeGroupMenu() {
  groupMenuEl.hidden = true;
  groupMenuId = null;
}

/* ------------------------------------------------------------ board menu */

let boardMenuId = null;

// A board and every board under it. A move may not land in this set.
function boardDescendants(id) {
  const out = new Set([id]);
  const tree = boardTree();
  const walk = (parentId) => {
    for (const child of tree.children.get(parentId) || []) {
      if (out.has(child.page.id)) continue;
      out.add(child.page.id);
      walk(child.page.id);
    }
  };
  walk(id);
  return out;
}

// One owner of the board parent link. A board cannot sit under itself or under
// one of its own sub-boards.
function moveBoard(id, parentId) {
  const hit = findPage(id);
  if (!hit) return false;
  const target = parentId ? findPage(parentId) : null;
  if (parentId && (!target || boardDescendants(id).has(parentId))) {
    toast('A board cannot sit under itself or its own sub-board.');
    return false;
  }
  if ((hit.page.parentId || null) === (parentId || null)) return false;
  mark();
  hit.page.parentId = parentId || null;
  if (parentId) boardClosed.delete(parentId);
  persist();
  renderSection();
  toast(parentId ? 'Moved under “' + target.page.name + '”.' : 'Moved to the top level.');
  return true;
}

function openBoardMenu(x, y, id) {
  const hit = findPage(id);
  if (!hit) return;
  if (!groupMenuEl.hidden) closeGroupMenu();
  if (!treeMenuEl.hidden) closeTreeMenu();
  boardMenuId = id;
  const banned = boardDescendants(id);
  const others = allPages().filter((entry) => !banned.has(entry.page.id));
  const buttons = others.map((entry) => `<button type="button" role="menuitem" data-board-move="${esc(id)}" data-board-target="${esc(entry.page.id)}">${esc(truncateTitle(entry.page.name))}<span class="menu-why">${esc(truncateTitle(entry.notebook.name))}</span></button>`);
  const top = hit.page.parentId
    ? `<hr><button type="button" role="menuitem" data-board-move="${esc(id)}" data-board-target="">Make top board</button>`
    : '';
  boardMenuEl.innerHTML = `<p class="menu-head">Move under…</p>${buttons.join('') || '<p class="menu-empty">No other board.</p>'}${top}`;
  boardMenuEl.hidden = false;
  const left = Math.max(8, Math.min(x, window.innerWidth - boardMenuEl.offsetWidth - 8));
  const topY = Math.max(8, Math.min(y, window.innerHeight - boardMenuEl.offsetHeight - 8));
  boardMenuEl.style.left = left + 'px';
  boardMenuEl.style.top = topY + 'px';
}

function closeBoardMenu() {
  boardMenuEl.hidden = true;
  boardMenuId = null;
}

/* --------------------------------------------------------------- string menu */

function closeLinkMenu() {
  linkMenu.hidden = true;
  menuTarget = null;
}

function startTieFrom(noteId) {
  tieFrom = noteId;
  document.body.classList.add('tying');
  toast('Click a card to tie a string from card ' + numberLabel(noteId) + '.');
}

function cancelTie() {
  if (!tieFrom) return;
  tieFrom = null;
  document.body.classList.remove('tying');
}

function linkMenuItems(target) {
  const links = activeLinks();
  if (target.kind === 'note') {
    const mine = links.filter((link) => link.from === target.noteId || link.to === target.noteId);
    const note = findActiveNote(target.noteId);
    return [
      { key: 'tie', label: 'Add string from this card' },
      note && note.class !== 'index' && note.list
        ? { key: 'item', label: 'Add item to the list' }
        : note && note.class !== 'index' && note.doc
          ? { key: 'section', label: 'Add a line to the document' }
          : note && note.class !== 'index'
            ? { key: 'list', label: 'Add list to this card' }
            : null,
      note && note.class !== 'index' && !note.list && !note.doc
        ? { key: 'doc', label: 'Make it a document' }
        : null,
      { key: 'thread', label: 'Show this thread' },
      { key: 'props', label: 'Edit this card' },
      { key: 'cut', label: mine.length === 1 ? 'Cut its string' : 'Cut its ' + mine.length + ' strings', off: !mine.length },
    ].filter(Boolean).filter((item) => item.key !== 'props' || (note && note.class !== 'index'));
  }
  const link = links.find((item) => item.id === target.linkId);
  if (!link) return [];
  return [
    { key: 'props', label: 'Properties…' },
    { key: 'two', label: link.two ? 'Make it one-way' : 'Make it two-way' },
    { key: 'thread', label: 'Show this thread' },
    { key: 'cut', label: 'Cut this string' },
  ];
}

function openLinkMenu(x, y, target) {
  closeGroupMenu();
  if (!appMenuEl.hidden) closeAppMenu();
  if (typeof closeTreeMenu === 'function') closeTreeMenu();
  const items = linkMenuItems(target);
  if (!items.length) return;
  menuTarget = target;
  linkMenu.innerHTML = items
    .map((item) => `<button type="button" role="menuitem" data-link-menu="${item.key}"${item.off ? ' disabled' : ''}>${esc(item.label)}</button>`)
    .join('');
  linkMenu.hidden = false;
  const left = Math.max(8, Math.min(x, window.innerWidth - linkMenu.offsetWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - linkMenu.offsetHeight - 8));
  linkMenu.style.left = left + 'px';
  linkMenu.style.top = top + 'px';
  renderLinkPanel();
}

function makeList(noteId) {
  const note = findActiveNote(noteId);
  if (!note || note.class === 'index' || note.list) return;
  mark();
  note.kind = 'list';
  note.list = {
    title: note.title,
    items: [
      { id: uid(), text: 'First item' },
      { id: uid(), text: 'Second item' },
    ],
  };
  persist();
  renderAll();
  toast('List added to card ' + numberLabel(noteId) + '. Double-click an item to rename it.');
}

// A document holds sections: headings, text, bullets, numbers, checks.
function makeDoc(noteId) {
  const note = findActiveNote(noteId);
  if (!note || note.class === 'index' || note.doc) return;
  mark();
  note.kind = 'doc';
  note.list = null;
  note.doc = {
    sections: [
      { id: uid(), kind: 'h1', text: note.title || 'Document', checked: false },
      { id: uid(), kind: 'p', text: note.text ? note.text.slice(0, 400) : 'Write here.', checked: false },
    ],
  };
  persist();
  renderAll();
  toast('Document added to card ' + numberLabel(noteId) + '. Each line can hold a string.');
}

// A file can hang on one document line. Small files travel inside the work.
let docFileTarget = null;

function attachDocFile(noteId, secId) {
  const input = $('doc-file-input');
  if (!input) return;
  docFileTarget = { noteId, secId };
  input.value = '';
  input.click();
}

async function applyDocFile(noteId, secId, file) {
  const note = findActiveNote(noteId);
  const sec = note && note.doc && note.doc.sections.find((item) => item.id === secId);
  if (!sec || !file) return;
  if (file.size > 400000) {
    toast('That file is too big. Keep it under 400 KB.');
    return;
  }
  const data = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
  if (!data) {
    toast('The file could not be read.');
    return;
  }
  mark();
  sec.kind = 'file';
  sec.text = file.name.slice(0, 200);
  sec.file = { name: file.name.slice(0, 120), type: file.type || '', data };
  persist();
  renderAll();
  toast('File attached to this line.');
}

function openDocFile(noteId, secId) {
  const note = findActiveNote(noteId);
  const sec = note && note.doc && note.doc.sections.find((item) => item.id === secId);
  if (!sec) return;
  if (!sec.file) {
    attachDocFile(noteId, secId);
    return;
  }
  const link = document.createElement('a');
  link.href = sec.file.data;
  link.download = sec.file.name || 'file';
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  toast('Saved ' + sec.file.name + '.');
}

function addDocSection(noteId) {
  const note = findActiveNote(noteId);
  if (!note || !note.doc) return;
  mark();
  note.doc.sections.push({ id: uid(), kind: 'bullet', text: 'New line', checked: false });
  persist();
  renderAll();
  toast('Line added. It is D' + note.doc.sections.length + ' on card ' + numberLabel(noteId) + '.');
}

function addListItem(noteId) {
  const note = findActiveNote(noteId);
  if (!note || !note.list) return;
  mark();
  note.list.items.push({ id: uid(), text: 'New item' });
  persist();
  renderAll();
  toast('Item added. It is L' + note.list.items.length + ' on card ' + numberLabel(noteId) + '.');
}

// Rename one item in place.
function editListItem(noteId, span) {
  const note = findActiveNote(noteId);
  const item = note && note.list ? note.list.items.find((row) => row.id === span.dataset.item) : null;
  if (!note || !item) return;
  span.contentEditable = 'true';
  span.classList.add('editing');
  span.focus();
  const range = document.createRange();
  range.selectNodeContents(span);
  const pick = window.getSelection();
  pick.removeAllRanges();
  pick.addRange(range);
  const done = (save) => {
    span.contentEditable = 'false';
    span.classList.remove('editing');
    span.removeEventListener('blur', onBlur);
    span.removeEventListener('keydown', onKey);
    if (!save) {
      span.textContent = item.text || 'Item';
      return;
    }
    item.text = span.textContent.trim().slice(0, 300);
    mark();
    persist();
    renderBoard();
    renderFlow();
  };
  const onBlur = () => done(true);
  const onKey = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      done(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      done(false);
    }
  };
  span.addEventListener('blur', onBlur);
  span.addEventListener('keydown', onKey);
}

// A check line holds one true or false value. A click flips it.
function toggleDocCheck(noteId, sectionId) {
  const note = findActiveNote(noteId);
  const sec = note && note.doc ? note.doc.sections.find((item) => item.id === sectionId) : null;
  if (!sec || sec.kind !== 'check') return;
  mark();
  sec.checked = !sec.checked;
  if (!persist()) {
    sec.checked = !sec.checked;
    return;
  }
  renderBoard();
  renderFlow();
  toast(sec.checked ? 'Checked: true.' : 'Cleared: false.');
}

// Rename one line of a document in place.
function editDocSection(noteId, span) {
  const note = findActiveNote(noteId);
  const row = span.closest('.doc-sec');
  const sec = note && note.doc && row ? note.doc.sections.find((item) => item.id === row.dataset.sec) : null;
  if (!sec) return;
  span.contentEditable = 'true';
  span.classList.add('editing');
  span.focus();
  const range = document.createRange();
  range.selectNodeContents(span);
  const pick = window.getSelection();
  pick.removeAllRanges();
  pick.addRange(range);
  const done = (save) => {
    span.contentEditable = 'false';
    span.classList.remove('editing');
    span.removeEventListener('blur', onBlur);
    span.removeEventListener('keydown', onKey);
    if (!save) {
      renderBoard();
      renderFlow();
      return;
    }
    sec.text = span.textContent.trim().slice(0, 400);
    // A pinned line reads from here, so its card title follows this edit.
    activeNotes().forEach((item) => {
      if (item.excerpt && (item.excerpt.docId || item.excerpt.cardId) === noteId && item.excerpt.sectionId === sec.id) {
        item.title = truncateTitle(sec.text || 'Excerpt');
      }
    });
    mark();
    persist();
    renderAll();
  };
  const onBlur = () => done(true);
  const onKey = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      done(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      done(false);
    }
  };
  span.addEventListener('blur', onBlur);
  span.addEventListener('keydown', onKey);
}

function cutLinksFor(noteId) {
  const links = activeLinks();
  const keep = links.filter((link) => link.from !== noteId && link.to !== noteId);
  const cut = links.length - keep.length;
  if (!cut) {
    toast('That card has no string.');
    return;
  }
  mark();
  links.length = 0;
  links.push(...keep);
  if (selLink) selLink = null;
  persist();
  renderAll();
  toast(cut === 1 ? 'String cut.' : cut + ' strings cut.');
}

function runLinkMenu(key, target) {
  const links = activeLinks();
  if (key === 'tie' && target.kind === 'note') {
    startTieFrom(target.noteId);
    return;
  }
  if (key === 'list' && target.kind === 'note') {
    makeList(target.noteId);
    return;
  }
  if (key === 'item' && target.kind === 'note') {
    addListItem(target.noteId);
    return;
  }
  if (key === 'doc' && target.kind === 'note') {
    makeDoc(target.noteId);
    return;
  }
  if (key === 'section' && target.kind === 'note') {
    addDocSection(target.noteId);
    return;
  }
  if (key === 'props') {
    if (target.kind === 'note') openEditor(target.noteId);
    else selectLink(target.linkId);
    return;
  }
  if (key === 'thread') {
    if (target.kind === 'note') selectNote(target.noteId);
    else selectLink(target.linkId);
    renderLinkPanel();
    return;
  }
  if (key === 'cut') {
    if (target.kind === 'note') {
      cutLinksFor(target.noteId);
      return;
    }
    const at = links.findIndex((link) => link.id === target.linkId);
    if (at < 0) return;
    mark();
    links.splice(at, 1);
    selLink = null;
    persist();
    renderAll();
    toast('String cut.');
    return;
  }
  if (key === 'two' && target.kind === 'link') {
    const link = links.find((item) => item.id === target.linkId);
    if (!link) return;
    mark();
    link.two = !link.two;
    selLink = link.id;
    persist();
    renderAll();
    toast(link.two ? 'Two-way string. It is thicker now.' : 'One-way string. It is thinner now.');
  }
}

function openIndex(id) {
  const item = findActiveNote(id);
  if (!item || item.class !== 'index') return;
  const chain = [];
  const seen = new Set([id]);
  let parent = item.parentId || null;
  while (parent && !seen.has(parent)) {
    chain.unshift(parent);
    seen.add(parent);
    const holder = findActiveNote(parent);
    parent = holder ? holder.parentId || null : null;
  }
  chain.push(id);
  indexStack = chain;
  viewParent = id;
  sel = null;
  selected.clear();
  renderAll();
  fitSoon();
}

function back() {
  if (!indexStack.length) return;
  indexStack.pop();
  viewParent = indexStack.length ? indexStack[indexStack.length - 1] : null;
  sel = null;
  selected.clear();
  renderAll();
  fitSoon();
}

async function renameSelectedIdea() {
  if (selected.size !== 1) {
    toast('Select one idea to name.');
    return;
  }
  const item = findActiveNote(sel);
  if (!item) return;
  const isGroup = item.class === 'index';
  const title = await askName(
    isGroup ? 'Name this group' : 'Name this idea',
    displayTitle(item),
    isGroup ? 'The group keeps the ideas inside it.' : 'The text stays. The name is the handle.'
  );
  if (title == null || title === item.title) return;
  mark();
  item.title = truncateTitle(title);
  persist();
  renderAll();
}

function setRest(item, at) {
  mark();
  item.restedAt = at;
  persist();
}

function restSelected() {
  if (selected.size !== 1) {
    toast('Select one idea to rest.');
    return;
  }
  const item = findActiveNote(sel);
  if (!item) return;
  setRest(item, Date.now());
  sel = null;
  selected.clear();
  renderAll();
  toast('Paused. Find it under Resting.');
}

function resumeRest(id) {
  const item = findActiveNote(id);
  if (!item) return;
  setRest(item, null);
  const chain = [];
  let parent = item.parentId || null;
  let guard = 0;
  while (parent && guard++ < 50) {
    chain.unshift(parent);
    const holder = findActiveNote(parent);
    parent = holder ? holder.parentId || null : null;
  }
  indexStack = chain;
  viewParent = chain.length ? chain[chain.length - 1] : null;
  renderAll();
  selectNote(id);
  fitSoon();
  toast('Back on the board.');
}

function deleteSelected() {
  if (!selected.size) return;
  const notes = activeNotes();
  const ids = new Set([...selected].filter((id) => notes.some((n) => n.id === id)));
  if (!ids.size) return;
  mark();
  for (const note of notes) {
    if (!ids.has(note.id) && note.parentId && ids.has(note.parentId)) {
      const holder = notes.find((n) => n.id === note.parentId);
      note.parentId = holder && holder.parentId ? holder.parentId : null;
    }
  }
  for (let i = notes.length - 1; i >= 0; i--) if (ids.has(notes[i].id)) notes.splice(i, 1);
  sel = null;
  selected.clear();
  persist();
  renderAll();
}

function selectedTree() {
  const out = [];
  const seen = new Set();
  const add = (id) => {
    if (seen.has(id)) return;
    const note = findActiveNote(id);
    if (!note) return;
    seen.add(id);
    out.push(note);
    if (note.class === 'index') {
      for (const child of activeNotes()) if (child.parentId === note.id) add(child.id);
    }
  };
  for (const id of selected) add(id);
  return out;
}

function copySelected() {
  if (!selected.size) {
    toast('Select a box first.');
    return;
  }
  copiedNotes = selectedTree().map((note) => JSON.parse(JSON.stringify(note)));
  toast(`Copied ${copiedNotes.length} box${copiedNotes.length === 1 ? '' : 'es'}. Paste with Ctrl+V.`);
}

function pasteCopied() {
  if (!copiedNotes.length) {
    toast('Nothing copied yet.');
    return;
  }
  mark();
  const copies = copiedNotes.map((note) => ({
    oldId: note.id,
    note: { ...JSON.parse(JSON.stringify(note)), id: uid(), x: note.x + 30, y: note.y + 30, restedAt: null },
  }));
  const idMap = new Map(copies.map((copy) => [copy.oldId, copy.note.id]));
  for (const copy of copies) {
    copy.note.parentId = copy.note.parentId && idMap.has(copy.note.parentId) ? idMap.get(copy.note.parentId) : null;
    activeNotes().push(copy.note);
  }
  selected = new Set(copies.map((copy) => copy.note.id));
  sel = copies[0]?.note.id || null;
  persist();
  renderAll();
  toast(`Pasted ${copies.length} box${copies.length === 1 ? '' : 'es'}.`);
}

function duplicateSelected() {
  if (!selected.size) {
    toast('Select a box first.');
    return;
  }
  copySelected();
  pasteCopied();
}

function startDrag(event, el) {
  const note = findActiveNote(el.dataset.id);
  if (!note || !selected.has(note.id)) return;
  const items = [...selected].map((id) => {
    const item = findActiveNote(id);
    const node = canvas.querySelector(`.note[data-id="${CSS.escape(id)}"]`);
    return item && node ? { note: item, el: node, ox: item.x, oy: item.y } : null;
  }).filter(Boolean);
  drag = {
    mode: 'move',
    el,
    note,
    items,
    sx: event.clientX,
    sy: event.clientY,
    moved: false,
  };
  event.preventDefault();
}

function startResize(event, el, dir) {
  const note = findActiveNote(el.dataset.id);
  if (!note) return;
  drag = {
    mode: 'resize',
    dir: dir || 'se',
    el,
    note,
    sx: event.clientX,
    sy: event.clientY,
    ow: note.w,
    oh: note.h,
    ox: note.x,
    oy: note.y,
    moved: false,
  };
  event.preventDefault();
  event.stopPropagation();
}

function startMarquee(event) {
  marquee = {
    sx: event.clientX,
    sy: event.clientY,
    base: new Set(selected),
    additive: event.shiftKey || event.ctrlKey || event.metaKey,
    moved: false,
  };
  marqueeEl.hidden = false;
  updateMarquee(event);
  event.stopPropagation();
}

function updateMarquee(event) {
  if (!marquee) return;
  const rect = stage.getBoundingClientRect();
  const left = Math.min(marquee.sx, event.clientX) - rect.left;
  const top = Math.min(marquee.sy, event.clientY) - rect.top;
  marqueeEl.style.left = left + 'px';
  marqueeEl.style.top = top + 'px';
  marqueeEl.style.width = Math.abs(event.clientX - marquee.sx) + 'px';
  marqueeEl.style.height = Math.abs(event.clientY - marquee.sy) + 'px';
  if (Math.hypot(event.clientX - marquee.sx, event.clientY - marquee.sy) < 3) return;
  marquee.moved = true;
  const a = toBoard(marquee.sx, marquee.sy);
  const b = toBoard(event.clientX, event.clientY);
  const l = Math.min(a.x, b.x);
  const t = Math.min(a.y, b.y);
  const r = Math.max(a.x, b.x);
  const btm = Math.max(a.y, b.y);
  const hits = activeNotes()
    .filter((note) => note.x < r && note.x + note.w > l && note.y < btm && note.y + note.h > t)
    .map((note) => note.id);
  selected = new Set(marquee.additive ? [...marquee.base, ...hits] : hits);
  sel = selected.values().next().value || null;
  paintSelection();
  renderChrome();
}

function finishMarquee() {
  if (!marquee) return;
  if (!marquee.moved && !marquee.additive) selectNote(null);
  marqueeEl.hidden = true;
  marquee = null;
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (tieFrom) {
    const tieEl = event.target.closest('.note');
    const fromId = tieFrom;
    if (!tieEl) return;
    if (tieEl.dataset.id === fromId) {
      cancelTie();
      toast('A card cannot tie to itself.');
      return;
    }
    event.preventDefault();
    cancelTie();
    const fromNote = findActiveNote(fromId);
    const toNote = findActiveNote(tieEl.dataset.id);
    if (fromNote && toNote) tieString(fromId, tieEl.dataset.id, nearestSpot(fromNote, toNote), nearestSpot(toNote, fromNote));
    return;
  }
  const idxPin = event.target.closest('[data-link-id]');
  if (idxPin) {
    event.preventDefault();
    event.stopPropagation();
    const card = idxPin.closest('.note');
    const link = activeLinks().find((item) => item.id === idxPin.dataset.linkId);
    if (link && card) startRepointDrag(event, link, card.dataset.id === link.from ? 'from' : 'to');
    else if (link) selectLink(link.id);
    return;
  }
  if (event.target.closest('.list-text[contenteditable="true"]')) return;
  const listAnchor = event.target.closest('.list-anchor');
  if (listAnchor) {
    const holder = listAnchor.closest('.note');
    if (holder) {
      event.preventDefault();
      event.stopPropagation();
      startFlowDrag(event, holder.dataset.id, listAnchor.dataset.anchor);
    }
    return;
  }
  const flowPin = event.target.closest('[data-flow-pin]');
  if (flowPin) {
    const holder = flowPin.closest('.note');
    if (holder) {
      event.preventDefault();
      event.stopPropagation();
      startFlowDrag(event, holder.dataset.id);
    }
    return;
  }
  const el = event.target.closest('.note');
  if (!el) {
    if (spaceDown || sectionView) return;
    if (event.target.closest('.zoom, .empty, .size-panel, .link-panel, .todo-panel, #ink-bar')) return;
    const hitLink = linkAt(event.clientX, event.clientY);
    if (hitLink) {
      event.preventDefault();
      selectLink(hitLink.id);
      return;
    }
    startMarquee(event);
    return;
  }
  selectNote(el.dataset.id, event.shiftKey || event.ctrlKey || event.metaKey);
  if (event.target.closest('[data-open-link], [data-edit-capture], [data-open-url], [data-edit-group], [data-open-group], [data-todo], [data-loose-edit], [data-loose-card], [data-chart-data], [data-chart-type], [data-doc-pin], [data-doc-add], [data-doc-file], [data-doc-kind], [data-excerpt-open], [data-excerpt-unpin]')) return;
  const handle = event.target.closest('.note-resize');
  if (handle) {
    startResize(event, el, handle.dataset.resize);
    return;
  }
  startDrag(event, el);
});

canvas.addEventListener('dblclick', (event) => {
  const el = event.target.closest('.note');
  if (el) {
    event.preventDefault();
    if (event.target.closest('[data-edit-group], [data-open-group], [data-open-link], [data-edit-capture], [data-open-url], [data-todo]')) return;
    if (event.target.closest('.list-text')) {
      editListItem(el.dataset.id, event.target.closest('.list-text'));
      return;
    }
    if (event.target.closest('.doc-text')) {
      editDocSection(el.dataset.id, event.target.closest('.doc-text'));
      return;
    }
    if (el.dataset.class === 'index') openIndex(el.dataset.id);
    else openEditor(el.dataset.id);
    return;
  }
  const p = toBoard(event.clientX, event.clientY);
  addNoteAt(p.x, p.y);
});

canvas.addEventListener('click', (event) => {
  const action = event.target.closest('[data-open-link], [data-edit-capture], [data-open-url], [data-edit-group], [data-open-group], [data-loose-edit], [data-loose-card], [data-chart-data], [data-doc-pin], [data-doc-add], [data-doc-file], [data-excerpt-open], [data-excerpt-unpin]');
  if (!action) return;
  event.preventDefault();
  event.stopPropagation();
  if (action.dataset.openUrl) {
    window.open(action.dataset.openUrl, '_blank', 'noopener');
    return;
  }
  const el = action.closest('.note');
  const note = el ? findActiveNote(el.dataset.id) : null;
  if (!note) return;
  if (action.dataset.docPin) pinDocSection(note.id, action.dataset.docPin);
  else if (action.dataset.docAdd) addDocSection(note.id);
  else if (action.dataset.docFile) openDocFile(note.id, action.dataset.docFile);
  else if (action.dataset.excerptOpen) openExcerptSource(note);
  else if (action.dataset.excerptUnpin) pinDocSection(note.excerpt.docId || note.excerpt.cardId, note.excerpt.sectionId);
  else   if (action.dataset.chartData) editChartData(note);
  else if (action.dataset.looseEdit) editLoose(note);
  else if (action.dataset.looseCard) makeLooseCard(note);
  else if (action.dataset.editGroup) openGroupEditor(note.id);
  else if (action.dataset.openGroup) openIndex(note.id);
  else if (action.dataset.openLink) openCaptureLink(note);
  else openCaptureEditor(note);
});

canvas.addEventListener('contextmenu', (event) => {
  const indexEl = event.target.closest('.note.index');
  if (indexEl) {
    event.preventDefault();
    selectNote(indexEl.dataset.id);
    openGroupMenu(event.clientX, event.clientY, indexEl.dataset.id);
    return;
  }
  const badge = event.target.closest('[data-link-id]');
  if (badge) {
    event.preventDefault();
    const link = activeLinks().find((item) => item.id === badge.dataset.linkId);
    if (link) {
      selectLink(link.id);
      openLinkMenu(event.clientX, event.clientY, { kind: 'link', linkId: link.id });
    }
    return;
  }
  const noteEl = event.target.closest('.note');
  if (noteEl) {
    event.preventDefault();
    selectNote(noteEl.dataset.id);
    openLinkMenu(event.clientX, event.clientY, { kind: 'note', noteId: noteEl.dataset.id });
    return;
  }
  const line = linkAt(event.clientX, event.clientY);
  if (!line) return;
  event.preventDefault();
  selectLink(line.id);
  openLinkMenu(event.clientX, event.clientY, { kind: 'link', linkId: line.id });
});

// A right-click on a string outside the canvas area still gets the string menu.
stage.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.note, .zoom, .empty, .size-panel, #ink-bar, .link-panel, .todo-panel, .context-menu')) return;
  const line = linkAt(event.clientX, event.clientY);
  if (!line) return;
  event.preventDefault();
  selectLink(line.id);
  openLinkMenu(event.clientX, event.clientY, { kind: 'link', linkId: line.id });
});

stage.addEventListener('pointerdown', (event) => {
  if (!linkMenu.hidden) closeLinkMenu();
  if (event.target.closest('.note, .zoom, .empty, .size-panel, #ink-bar, .link-panel, .todo-panel')) return;
  if (event.button === 1 || spaceDown) {
    pan = { sx: event.clientX, sy: event.clientY, ox: view.x, oy: view.y };
    stage.classList.add('panning');
    event.preventDefault();
    return;
  }
  if (event.button === 0) {
    if (sectionView) {
      selectNote(null);
      return;
    }
    // A click on a string picks the string, not the board.
    const hit = linkAt(event.clientX, event.clientY);
    if (hit) selectLink(hit.id);
    else startMarquee(event);
  }
});

window.addEventListener('pointermove', (event) => {
  if (marquee) {
    updateMarquee(event);
    return;
  }
  if (pan) {
    view.x = pan.ox + (event.clientX - pan.sx);
    view.y = pan.oy + (event.clientY - pan.sy);
    applyView();
    return;
  }
  if (!drag) return;
  const dx = (event.clientX - drag.sx) / view.z;
  const dy = (event.clientY - drag.sy) / view.z;

  if (!drag.moved && Math.hypot(event.clientX - drag.sx, event.clientY - drag.sy) > 3) {
    mark();
    drag.moved = true;
    for (const item of drag.items) item.el.classList.add('dragging');
  }
  if (!drag.moved) return;

  if (drag.mode === 'move') {
    for (const item of drag.items) {
      item.el.style.left = Math.round(item.ox + dx) + 'px';
      item.el.style.top = Math.round(item.oy + dy) + 'px';
    }
    highlightDrop(event);
  } else {
    const dir = drag.dir || 'se';
    let w = drag.ow;
    let h = drag.oh;
    let x = drag.ox;
    let y = drag.oy;
    if (dir.includes('e')) w = drag.ow + dx;
    if (dir.includes('s')) h = drag.oh + dy;
    if (dir.includes('w')) { w = drag.ow - dx; x = drag.ox + dx; }
    if (dir.includes('n')) { h = drag.oh - dy; y = drag.oy + dy; }
    if (w < NOTE_MIN_W) { if (dir.includes('w')) x -= NOTE_MIN_W - w; w = NOTE_MIN_W; }
    if (w > NOTE_MAX_W) { if (dir.includes('w')) x += w - NOTE_MAX_W; w = NOTE_MAX_W; }
    if (h < NOTE_MIN_H) { if (dir.includes('n')) y -= NOTE_MIN_H - h; h = NOTE_MIN_H; }
    if (h > NOTE_MAX_H) { if (dir.includes('n')) y += h - NOTE_MAX_H; h = NOTE_MAX_H; }
    const fitted = fitElementSize(drag.el, w, h);
    if (fitted.w !== w) {
      if (dir.includes('w')) x -= fitted.w - w;
      w = fitted.w;
    }
    if (fitted.h !== h) {
      if (dir.includes('n')) y -= fitted.h - h;
      h = fitted.h;
    }
    drag.el.style.left = Math.round(x) + 'px';
    drag.el.style.top = Math.round(y) + 'px';
    drag.el.style.width = Math.round(w) + 'px';
    drag.el.style.height = Math.round(h) + 'px';
  }
  drawFlowLinesSoon();
});

window.addEventListener('pointerup', (event) => {
  if (marquee) {
    finishMarquee();
    return;
  }
  if (pan) {
    pan = null;
    stage.classList.remove('panning');
    return;
  }
  if (!drag) return;
  const finished = drag;
  drag = null;
  clearDrop();

  if (!finished.moved) {
    if (finished.items) for (const item of finished.items) item.el.classList.remove('dragging');
    return;
  }

  if (finished.items) for (const item of finished.items) item.el.classList.remove('dragging');

  if (finished.mode === 'move') {
    const row = dropRowAt(event.clientX, event.clientY);
    if (row && rowTarget(row) && rowTarget(row) !== activeNotes()) {
      const movable = finished.items.map((item) => item.note).filter((note) => note.class !== 'index');
      if (movable.length) {
        fileNotes(movable, row);
        return;
      }
    }
    for (const item of finished.items) {
      item.note.x = Math.round(parseFloat(item.el.style.left));
      item.note.y = Math.round(parseFloat(item.el.style.top));
    }
    persist();
    return;
  }

  finished.note.x = Math.round(parseFloat(finished.el.style.left));
  finished.note.y = Math.round(parseFloat(finished.el.style.top));
  finished.note.w = Math.round(parseFloat(finished.el.style.width));
  finished.note.h = Math.round(parseFloat(finished.el.style.height));
  persist();
  renderSizePanel();
});

function dropRowAt(clientX, clientY) {
  const target = document.elementFromPoint(clientX, clientY);
  if (!target) return null;
  return target.closest('[data-page-id], [data-inbox]');
}

function highlightDrop(event) {
  clearDrop();
  const row = dropRowAt(event.clientX, event.clientY);
  if (row) row.classList.add('drop');
}

function clearDrop() {
  for (const row of document.querySelectorAll('.row.drop')) row.classList.remove('drop');
}

function rowTarget(row) {
  return row.hasAttribute('data-inbox') ? data.inbox.notes : findPage(row.dataset.pageId)?.page.notes;
}

function fileNote(note, row) {
  if (!note || note.class === 'index') return;
  const target = rowTarget(row);
  if (!target) return;
  const targetIsInbox = row.hasAttribute('data-inbox');
  const source = activeNotes();
  if (target === source) return;
  const at = source.indexOf(note);
  if (at < 0) return;

  source.splice(at, 1);
  note.x = 140 + (target.length % 5) * 22;
  note.y = 120 + (target.length % 5) * 18;
  note.parentId = null;
  target.push(note);
  sel = null;
  persist();
  renderAll();
  toast(targetIsInbox ? 'Moved to the Inbox.' : 'Idea filed in ' + findPage(row.dataset.pageId).page.name + '.');
}

function fileNotes(notes, row) {
  const target = rowTarget(row);
  if (!target) return;
  const source = activeNotes();
  if (target === source) return;
  const movable = [...new Set(notes)].filter((note) => note.class !== 'index' && source.includes(note));
  if (!movable.length) return;
  const minX = Math.min(...movable.map((note) => note.x));
  const minY = Math.min(...movable.map((note) => note.y));
  const skipped = notes.length - movable.length;
  mark();
  const gone = new Set(movable.map((note) => note.id));
  const links = activeLinks();
  const keptLinks = links.filter((link) => !gone.has(link.from) && !gone.has(link.to));
  if (keptLinks.length !== links.length) {
    links.length = 0;
    links.push(...keptLinks);
  }
  for (const note of movable) {
    const at = source.indexOf(note);
    if (at >= 0) source.splice(at, 1);
    note.x = 140 + (note.x - minX);
    note.y = 120 + (note.y - minY);
    note.parentId = null;
    target.push(note);
  }
  sel = null;
  selected.clear();
  persist();
  renderAll();
  const where = row.hasAttribute('data-inbox') ? 'the Inbox' : findPage(row.dataset.pageId).page.name;
  toast(`Moved ${movable.length} box${movable.length === 1 ? '' : 'es'} to ${where}.${skipped ? ' Groups stay on their page.' : ''}`);
}

/* ------------------------------------------------------------------- view */

stage.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.08 : 0.92;
    zoomAt(event.clientX, event.clientY, factor);
  },
  { passive: false }
);

function zoomAt(clientX, clientY, factor) {
  const rect = stage.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const wx = (px - view.x) / view.z;
  const wy = (py - view.y) / view.z;
  view.z = Math.min(2.4, Math.max(0.3, view.z * factor));
  view.x = px - wx * view.z;
  view.y = py - wy * view.z;
  applyView();
}

function zoomStep(factor) {
  const rect = stage.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
}

function boardBounds(notes) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of notes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

// Put the whole board in the middle of the stage at a chosen scale. A scale of
// 0 picks the largest scale that still fits.
function frameBoard(scale) {
  const notes = shownNotes();
  const rect = stage.getBoundingClientRect();
  if (!notes.length) {
    view = { x: 70, y: 70, z: scale || 1 };
    applyView();
    return;
  }
  const b = boardBounds(notes);
  const z = scale || Math.max(0.1, Math.min(1.1, Math.min((rect.width - 130) / b.w, (rect.height - 130) / b.h)));
  view.z = z;
  view.x = (rect.width - b.w * z) / 2 - b.x * z;
  view.y = (rect.height - b.h * z) / 2 - b.y * z;
  applyView();
}

function fit() {
  frameBoard(0);
}

const zoomMenu = $('zoom-menu');

function zoomMenuItems() {
  return [
    { key: 'fit', label: 'Fit the board on screen' },
    { key: 'center', label: 'Center at this size (' + Math.round(view.z * 100) + '%)' },
    { key: '100', label: 'Center at 100%' },
    { key: '75', label: 'Center at 75%' },
    { key: '50', label: 'Center at 50%' },
    { key: '25', label: 'Center at 25%' },
  ];
}

function closeZoomMenu() {
  if (!zoomMenu || zoomMenu.hidden) return;
  zoomMenu.hidden = true;
  $('zoom-fit').setAttribute('aria-expanded', 'false');
}

function openZoomMenu() {
  zoomMenu.innerHTML = zoomMenuItems()
    .map((item) => `<button type="button" role="menuitem" data-zoom-act="${item.key}">${esc(item.label)}</button>`)
    .join('');
  zoomMenu.hidden = false;
  const btn = $('zoom-fit').getBoundingClientRect();
  const left = Math.max(8, Math.min(btn.left, window.innerWidth - zoomMenu.offsetWidth - 8));
  const top = Math.max(8, btn.top - zoomMenu.offsetHeight - 8);
  zoomMenu.style.left = left + 'px';
  zoomMenu.style.top = top + 'px';
  $('zoom-fit').setAttribute('aria-expanded', 'true');
}

function runZoomMenu(key) {
  closeZoomMenu();
  if (key === 'fit') {
    fit();
    toast('Board fitted to the screen.');
    return;
  }
  if (key === 'center') {
    frameBoard(view.z);
    toast('Board centered at ' + Math.round(view.z * 100) + '%.');
    return;
  }
  const z = Number(key) / 100;
  if (!z) return;
  frameBoard(z);
  toast('Board centered at ' + key + '%.');
}

function fitSoon() {
  requestAnimationFrame(fit);
}

/* ------------------------------------------------------------------ menu */

const APP_MENUS = {
  home: [
    { label: 'New idea', hint: 'N', action: centerNote },
    { label: 'Search all work…', hint: 'Ctrl+K', action: openSearch },
    { label: 'Add from clipboard…', action: captureFromClipboard },
    { label: 'Add a file…', action: () => $('capture-file-input').click() },
    { sep: true },
    { label: 'Workbench', action: () => openSection('workbench') },
    { label: 'Fit board', action: fit },
  ],
  file: [
    { label: 'New idea', hint: 'N', action: centerNote },
    { label: 'Add from clipboard…', action: captureFromClipboard },
    { label: 'Add a file…', action: () => $('capture-file-input').click() },
    { sep: true },
    { label: 'Export a copy', action: exportCopy },
    { label: 'Open a copy…', action: () => fileInput.click() },
    { label: 'Open a OneNote export…', action: () => $('onenote-input').click() },
    { label: 'Load example work…', action: loadExampleWork },
    { sep: true },
    { label: 'Clear this board', action: clearBoard },
  ],
  edit: [
    { label: 'Undo', hint: 'Ctrl+Z', action: undo },
    { label: 'Redo', hint: 'Ctrl+Shift+Z', action: redo },
    { sep: true },
    { label: 'Copy selected boxes', hint: 'Ctrl+C', action: copySelected },
    { label: 'Paste copied boxes', hint: 'Ctrl+V', action: pasteCopied },
    { label: 'Duplicate selected', hint: 'Ctrl+D', action: duplicateSelected },
    { label: 'Delete selected', hint: 'Delete', action: deleteSelected },
    { sep: true },
    { label: 'Select all boxes on this board', hint: 'Ctrl+A', action: selectAllNotes },
  ],
  view: [
    { label: 'Search all work…', hint: 'Ctrl+K', action: openSearch },
    { label: 'Workbench', action: () => openSection('workbench') },
    { label: 'Board', action: backToBoard },
    { sep: true },
    { label: 'Fit board', action: fit },
    { label: 'Zoom in', action: () => zoomStep(1.12) },
    { label: 'Zoom out', action: () => zoomStep(0.9) },
    { sep: true },
    { label: 'Show or hide the library', action: toggleSidebar },
    { label: 'Collapse all', action: collapseAll },
    { label: 'Expand all', action: expandAll },
  ],
  insert: [
    { label: 'New idea', hint: 'N', action: centerNote },
    { label: 'Add from clipboard…', action: captureFromClipboard },
    { label: 'Add a file…', action: () => $('capture-file-input').click() },
    { sep: true },
    { label: 'Wrap selected ideas', hint: 'W', action: wrapSelected },
    { label: 'Link analyser rules…', action: openLinkRules },
    { label: 'Input plugins…', action: openInputPlugins },
  ],
  format: [
    { label: 'Yellow', color: '#ffd166', action: () => setColor('yellow') },
    { label: 'Coral', color: '#ef6f6c', action: () => setColor('coral') },
    { label: 'Blue', color: '#6fb3ff', action: () => setColor('blue') },
    { label: 'Green', color: '#8ad07a', action: () => setColor('green') },
    { label: 'Pink', color: '#f4a7b9', action: () => setColor('pink') },
    { sep: true },
    { label: 'Wrap selected ideas', hint: 'W', action: wrapSelected },
    { label: 'Rename selected', hint: 'F2', action: renameSelectedIdea },
  ],
  help: [
    { label: 'Keys and ideas', action: () => $('help-dialog').showModal() },
    { label: 'Load example work…', action: loadExampleWork },
  ],
};

let appMenuKey = null;

function closeAppMenu() {
  appMenuEl.hidden = true;
  appMenuKey = null;
  for (const btn of menubarEl.querySelectorAll('[data-app-menu]')) {
    btn.setAttribute('aria-expanded', 'false');
  }
}

function renderAppMenu(key) {
  const items = APP_MENUS[key];
  if (!items) return;
  appMenuEl.innerHTML = items.map((item, i) => {
    if (item.sep) return '<hr />';
    const dot = item.color ? `<span class="menu-dot" style="--c:${item.color}"></span>` : '';
    const hint = item.hint ? `<span class="menu-hint">${esc(item.hint)}</span>` : '';
    return `<button type="button" role="menuitem" data-app-item="${i}">${dot}<span>${esc(item.label)}</span>${hint}</button>`;
  }).join('');
  appMenuEl.hidden = false;
  appMenuEl.setAttribute('aria-label', key.charAt(0).toUpperCase() + key.slice(1));
  const btn = menubarEl.querySelector(`[data-app-menu="${key}"]`);
  const rect = btn.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - appMenuEl.offsetWidth - 8, rect.left));
  const top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - appMenuEl.offsetHeight - 8));
  appMenuEl.style.left = left + 'px';
  appMenuEl.style.top = top + 'px';
  for (const other of menubarEl.querySelectorAll('[data-app-menu]')) {
    other.setAttribute('aria-expanded', String(other === btn));
  }
  appMenuKey = key;
}

menubarEl.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-app-menu]');
  if (!btn) return;
  event.stopPropagation();
  if (appMenuKey === btn.dataset.appMenu) {
    closeAppMenu();
    return;
  }
  renderAppMenu(btn.dataset.appMenu);
});

appMenuEl.addEventListener('click', (event) => {
  const item = event.target.closest('[data-app-item]');
  if (!item) return;
  const key = appMenuKey;
  const entry = APP_MENUS[key]?.[Number(item.dataset.appItem)];
  closeAppMenu();
  if (entry && entry.action) entry.action();
});

document.addEventListener('click', (event) => {
  if (!appMenuEl.hidden && !event.target.closest('#app-menu') && !event.target.closest('#menubar')) closeAppMenu();
});

window.addEventListener('resize', closeAppMenu);

menuBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  const open = menuEl.hidden;
  menuEl.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    const rect = menuBtn.getBoundingClientRect();
    menuEl.style.top = rect.bottom + 6 + 'px';
    menuEl.style.right = Math.max(8, window.innerWidth - rect.right) + 'px';
  }
});

menuEl.addEventListener('click', (event) => {
  const item = event.target.closest('[data-menu]');
  if (!item) return;
  const action = item.dataset.menu;
  closeMenu();
  if (action === 'capture') captureFromClipboard();
  else if (action === 'capture-file') $('capture-file-input').click();
  else if (action === 'chart') addChart();
  else if (action === 'loose-text') addLoose('text');
  else if (action === 'loose-box') addLoose('box');
  else if (action === 'loose-circle') addLoose('circle');
  else if (action === 'file') openFileDialog();
  else if (action === 'name') renameSelectedIdea();
  else if (action === 'rest') restSelected();
  else if (action === 'copy') copySelected();
  else if (action === 'paste') pasteCopied();
  else if (action === 'export') exportCopy();
  else if (action === 'import') fileInput.click();
  else if (action === 'sample') loadExampleWork();
  else if (action === 'clear') clearBoard();
  else if (action === 'rules') openLinkRules();
  else if (action === 'input-plugins') openInputPlugins();
  else if (action === 'help') $('help-dialog').showModal();
});

document.addEventListener('click', (event) => {
  if (!menuEl.hidden && !event.target.closest('#menu') && !event.target.closest('#menu-btn')) closeMenu();
});

function closeMenu() {
  menuEl.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
}

captureStageEl.innerHTML = FORM_NAMES.map((name) => `<option>${name}</option>`).join('');

$('capture-form').addEventListener('submit', (event) => {
  if (!event.submitter || event.submitter.id !== 'capture-cancel') event.preventDefault();
});

captureTypesEl.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-capture-type]');
  if (!chip || !captureDraft) return;
  const oldType = captureDraft.type;
  captureDraft.type = chip.dataset.captureType;
  captureDraft.form = CAPTURE_FORM[captureDraft.type] || captureDraft.form;
  if (captureDraft.color === CAPTURE_COLOR[oldType]) captureDraft.color = CAPTURE_COLOR[captureDraft.type] || 'yellow';
  captureStageEl.value = captureDraft.form;
  renderColorPicker(captureColorsEl, captureDraft.color, (color) => { captureDraft.color = color; });
  renderCaptureChips();
});

captureStageEl.addEventListener('change', () => {
  if (captureDraft) captureDraft.form = captureStageEl.value;
});

captureSearchEl.addEventListener('input', renderCaptureResults);
captureSearchEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') event.preventDefault();
});

captureResultsEl.addEventListener('click', (event) => {
  if (event.target.closest('[data-clear-link]')) {
    if (captureDraft) captureDraft.link = null;
    renderCaptureResults();
    return;
  }
  const hit = event.target.closest('[data-link-id]');
  if (!hit || !captureDraft) return;
  const target = captureTargets().find((item) => item.id === hit.dataset.linkId);
  if (target) {
    captureDraft.link = target;
    renderCaptureResults();
  }
});

$('capture-add').addEventListener('click', () => {
  if (!captureDraft) return;
  const ok = captureEditId ? saveCaptureEdit() : commitCapture();
  if (ok) captureDialog.close();
});

captureDialog.addEventListener('close', () => {
  captureEditId = null;
  captureHeading.textContent = 'Add what you have';
  captureAddBtn.textContent = 'Add it';
});

$('capture-file-input').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (file) handleCaptureFile(file);
});

document.addEventListener('paste', (event) => {
  if (captureDialog.open) return;
  const target = event.target;
  if (target && target.closest && target.closest('input, textarea, [contenteditable="true"], .dialog')) return;
  const files = event.clipboardData && event.clipboardData.files;
  if (files && files.length) {
    event.preventDefault();
    handleCaptureFile(files[0]);
    return;
  }
  const items = event.clipboardData && event.clipboardData.items;
  if (items) {
    for (const item of items) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file) {
        event.preventDefault();
        handleCaptureFile(file);
        return;
      }
    }
  }
  const text = event.clipboardData && event.clipboardData.getData('text/plain');
  const html = event.clipboardData && event.clipboardData.getData('text/html');
  if ((text && text.trim()) || html) {
    event.preventDefault();
    handleCaptureText(text, html);
  }
});

document.addEventListener('dragover', (event) => {
  if (event.dataTransfer && [...event.dataTransfer.types].includes('Files')) event.preventDefault();
});

document.addEventListener('drop', (event) => {
  const files = event.dataTransfer && event.dataTransfer.files;
  if (!files || !files.length) return;
  event.preventDefault();
  if (document.querySelector('dialog[open]')) return;
  handleCaptureFile(files[0]);
});

// OneNote saves a page as HTML. Read the headings and the paragraphs, and put
// each heading on its own note. Real .one notebook files cannot be read.
function oneNoteBlocks(html, fileName) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const clean = (el) => String(el && el.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
  const h1 = doc.querySelector('h1');
  const titleEl = doc.querySelector('title');
  const title = truncateTitle((h1 && clean(h1)) || (titleEl && clean(titleEl).replace(/\s*-\s*OneNote\s*$/i, '')) || String(fileName || '').replace(/\.html?$/i, ''))
    || 'OneNote page';
  const notes = [];
  let current = null;
  const body = doc.body || doc.documentElement;
  for (const el of body.querySelectorAll('h1,h2,h3,h4,p,blockquote,pre,li')) {
    if (el.tagName !== 'LI' && el.closest('li')) continue;
    const text = clean(el);
    if (!text) continue;
    if (/^H[1-4]$/.test(el.tagName) || !current) {
      current = { title: truncateTitle(text) || 'Note', text: /^H[1-4]$/.test(el.tagName) ? '' : text.slice(0, 20000) };
      notes.push(current);
    } else {
      current.text = (current.text ? current.text + '\n\n' : '') + text;
      current.text = current.text.slice(0, 20000);
    }
    if (notes.length >= 60) break;
  }
  if (!notes.length) {
    const text = truncateTitle(clean(body)) ? String(clean(body)).slice(0, 20000) : '';
    if (text) notes.push({ title, text });
  }
  return { title, notes };
}

async function importOneNote(files) {
  const list = [...files].filter((file) => /\.html?$/i.test(file.name || ''));
  if (!list.length) {
    toast('Choose a OneNote export. It is an .html file.');
    return;
  }
  const parsed = [];
  for (const file of list.slice(0, 20)) {
    try {
      parsed.push(oneNoteBlocks(await file.text(), file.name));
    } catch {
      /* one unreadable file must not stop the rest */
    }
  }
  if (!parsed.length) {
    toast('No OneNote page could be read.');
    return;
  }
  mark();
  let notebook = data.notebooks.find((item) => item.name === 'OneNote');
  if (!notebook) {
    notebook = { id: uid(), name: 'OneNote', color: '#9c6ade', binderId: null, sections: [{ id: uid(), name: 'Imported', pages: [] }] };
    data.notebooks.push(notebook);
  }
  let section = notebook.sections.find((item) => item.name === 'Imported') || notebook.sections[0];
  if (!section) {
    section = { id: uid(), name: 'Imported', pages: [] };
    notebook.sections.push(section);
  }
  const names = new Set(allPages().map(({ page }) => page.name.toLowerCase()));
  const palette = ['yellow', 'sky', 'green', 'pink', 'coral', 'amber'];
  const made = [];
  const sizeBefore = JSON.stringify(data).length;
  for (const entry of parsed) {
    let name = entry.title;
    let n = 2;
    while (names.has(name.toLowerCase())) name = `${entry.title} (${n++})`;
    names.add(name.toLowerCase());
    const notes = entry.notes.slice(0, 60).map((note, i) => makeNote(
      note.text,
      60 + (i % 3) * 280,
      60 + Math.floor(i / 3) * 210,
      250,
      170,
      palette[i % palette.length],
      { title: note.title },
    ));
    const page = { id: uid(), name, notes, ink: [] };
    section.pages.push(page);
    made.push(page);
  }
  expanded.add('nb:' + notebook.id);
  active = { kind: 'page', pageId: made[0].id };
  lastBoardId = made[0].id;
  sectionView = null;
  indexStack = [];
  viewParent = null;
  sel = null;
  selected.clear();
  if (JSON.stringify(data).length - sizeBefore > 4000000 || !persist()) {
    undo();
    toast('The import is too large to save in this browser.');
    return;
  }
  renderAll();
  fitSoon();
  toast(made.length === 1 ? '1 OneNote page opened.' : made.length + ' OneNote pages opened.');
}

function exportCopy() {
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify({ format: 'syncraft', version: 1, data }, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `syncraft-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('A copy was downloaded.');
}

function loadExampleWork() {
  if (!confirm('Load the example work? It replaces the copy in this browser. Export first if you want to keep your work.')) return;
  mark();
  data = sample();
  expanded = new Set();
  outlineCollapsed = new Set();
  for (const nb of data.notebooks) {
    expanded.add('nb:' + nb.id);
    if (nb.binderId) expanded.add('binder:' + nb.binderId);
    for (const section of nb.sections) expanded.add('sec:' + section.id);
  }
  const page = data.notebooks[0] && data.notebooks[0].sections[0] && data.notebooks[0].sections[0].pages[0];
  active = page ? { kind: 'page', pageId: page.id } : { kind: 'inbox' };
  sectionView = null;
  viewParent = null;
  indexStack = [];
  sel = null;
  selected.clear();
  view = { x: 70, y: 70, z: 1 };
  persist();
  renderAll();
  fitSoon();
  toast('Example work loaded.');
}

function clearBoard() {
  const info = activeInfo();
  const visible = shownNotes();
  if (!visible.length) {
    toast('This board is already empty.');
    return;
  }
  if (!confirm(`Clear every idea on “${info.title}”? You can undo this.`)) return;
  mark();
  const doomed = new Set(visible.map((n) => n.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const note of info.notes) {
      if (note.parentId && doomed.has(note.parentId) && !doomed.has(note.id)) {
        doomed.add(note.id);
        grew = true;
      }
    }
  }
  for (let i = info.notes.length - 1; i >= 0; i--) if (doomed.has(info.notes[i].id)) info.notes.splice(i, 1);
  sel = null;
  selected.clear();
  persist();
  renderAll();
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files && fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = parsed && parsed.data ? parsed.data : parsed;
    if (!incoming || !Array.isArray(incoming.notebooks) || !Array.isArray(incoming.binders) || !incoming.inbox) {
      throw new Error('This is not a Syncraft copy.');
    }
    if (!confirm('Open this copy? It replaces what is in this browser now.')) return;
    mark();
    data = normalize(incoming);
    expanded = new Set();
    outlineCollapsed = new Set();
    for (const nb of data.notebooks) {
      expanded.add('nb:' + nb.id);
      if (nb.binderId) expanded.add('binder:' + nb.binderId);
      for (const s of nb.sections) expanded.add('sec:' + s.id);
    }
    active = { kind: 'inbox' };
    sel = null;
    selected.clear();
    viewParent = null;
    indexStack = [];
    persist();
    renderAll();
    fitSoon();
    toast('The copy is open.');
  } catch (error) {
    toast(error.message || 'That file could not be opened.');
  }
});

/* ----------------------------------------------------------------- dialog */

function askName(title, value, hint) {
  return new Promise((resolve) => {
    nameTitle.textContent = title;
    nameHint.textContent = hint || 'A short name. You can change it later.';
    nameInput.value = value || '';
    nameDialog.returnValue = '';
    nameDialog.showModal();
    nameInput.focus();
    nameInput.select();
    nameDialog.addEventListener('close', function once() {
      nameDialog.removeEventListener('close', once);
      resolve(nameDialog.returnValue === 'ok' ? nameInput.value.trim() : null);
    });
  });
}

// A board with sub-boards asks one question: lift them or delete them too.
function askBoardDelete(page, count) {
  return new Promise((resolve) => {
    boardDeleteTitle.textContent = 'Delete “' + page.name + '”?';
    boardDeleteHint.textContent = count === 1
      ? 'This board has 1 sub-board. What do you want to do with it?'
      : 'This board has ' + count + ' sub-boards. What do you want to do with them?';
    const lift = boardDeleteDialog.querySelector('input[value="lift"]');
    if (lift) lift.checked = true;
    boardDeleteDialog.returnValue = '';
    boardDeleteDialog.showModal();
    boardDeleteDialog.addEventListener('close', function once() {
      boardDeleteDialog.removeEventListener('close', once);
      if (boardDeleteDialog.returnValue !== 'ok') return resolve(null);
      const picked = boardDeleteDialog.querySelector('input[name="board-delete-mode"]:checked');
      resolve(picked && picked.value === 'cascade' ? 'cascade' : 'lift');
    });
  });
}

function openFileDialog() {
  if (!sel) {
    toast('Select an idea first.');
    return;
  }
  if (findActiveNote(sel)?.class === 'index') {
    toast('An idea stays on its page. Open it to file its notes.');
    return;
  }
  filedNoteId = sel;
  fileTarget.replaceChildren();
  fileTarget.append(new Option('Inbox — no page yet', 'inbox'));
  for (const notebook of data.notebooks) {
    for (const section of notebook.sections) {
      if (!section.pages.length) continue;
      const group = document.createElement('optgroup');
      group.label = notebook.name + ' / ' + section.name;
      for (const page of section.pages) {
        group.append(new Option(page.name, page.id));
      }
      fileTarget.append(group);
    }
  }
  fileTarget.value = active.kind === 'page' ? active.pageId : 'inbox';
  fileDialog.showModal();
}

fileForm.addEventListener('submit', () => {
  setTimeout(() => {
          const note = findActiveNote(filedNoteId);
      if (note && note.class === 'index') {
        toast('An idea stays on its page.');
        filedNoteId = null;
        return;
      }
      if (note && fileDialog.returnValue === 'ok') {
      const value = fileTarget.value;
      const target = value === 'inbox' ? data.inbox.notes : findPage(value)?.page.notes;
      if (!target) return;
      if (target === activeNotes()) {
        toast('The idea is already on that board.');
        return;
      }
      mark();
      const source = activeNotes();
      source.splice(source.indexOf(note), 1);
      note.x = 140 + (target.length % 5) * 22;
      note.y = 120 + (target.length % 5) * 18;
      note.parentId = null;
      target.push(note);
      sel = null;
      persist();
      renderAll();
      toast('The idea was filed.');
    }
    filedNoteId = null;
  }, 0);
});

/* --------------------------------------------------------------- shortcuts */

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && searchDialog.open) {
    event.preventDefault();
    searchDialog.close();
    return;
  }
  if (event.target.closest('input, textarea, select') || event.target.isContentEditable) {
    if (event.key === 'Escape') event.target.blur();
    return;
  }
  if (document.querySelector('dialog[open]')) return;

  if (event.key === 'Escape' && !zoomMenu.hidden) {
    event.preventDefault();
    closeZoomMenu();
    return;
  }

  if (event.key === 'Escape' && !linkMenu.hidden) {
    event.preventDefault();
    closeLinkMenu();
    return;
  }

  if (event.key === 'Escape' && tieFrom) {
    event.preventDefault();
    cancelTie();
    toast('String cancelled.');
    return;
  }

  if (event.key === 'Escape' && todoOpen) {
    event.preventDefault();
    setTodoOpen(false);
    return;
  }

  if (event.key === 'Escape' && selLink) {
    event.preventDefault();
    selLink = null;
    paintSelection();
    renderChrome();
    renderFlow();
    renderLinkPanel();
    return;
  }

  if (event.key === 'Escape' && flowDrag) {
    event.preventDefault();
    flowEnd();
    return;
  }

  if (event.key === 'Escape' && penOn) {
    event.preventDefault();
    setPen(false);
    return;
  }

  if (event.key === 'Escape' && flowOn) {
    event.preventDefault();
    setFlow(false);
    return;
  }

  if (event.code === 'Space') {
    spaceDown = true;
    stage.classList.add('space');
    event.preventDefault();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openSearch();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
    event.preventDefault();
    redo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
    event.preventDefault();
    duplicateSelected();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault();
    selectAllNotes();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
    event.preventDefault();
    copySelected();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
    if (copiedNotes.length) {
      event.preventDefault();
      pasteCopied();
    }
    return;
  }
  if (event.key === 'Escape') {
    if (!boardMenuEl.hidden) closeBoardMenu();
    else if (!groupMenuEl.hidden) closeGroupMenu();
    else if (!appMenuEl.hidden) closeAppMenu();
    else if (indexStack.length) back();
    else if (selected.size) selectNote(null);
    else closeMenu();
    return;
  }
  if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    restSelected();
    return;
  }
  if (event.key.toLowerCase() === 'w' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    wrapSelected();
    return;
  }
  if (event.key === 'F2') {
    event.preventDefault();
    renameSelectedIdea();
    return;
  }
  if (event.key === 'Enter' && selected.size === 1) {
    const item = findActiveNote(sel);
    if (item && item.class === 'index') {
      event.preventDefault();
      openIndex(item.id);
      return;
    }
    if (item) {
      event.preventDefault();
      openEditor(item.id);
      return;
    }
  }
  if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    centerNote();
    return;
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (selected.size) {
      event.preventDefault();
      deleteSelected();
    }
  }
});

document.addEventListener('keyup', (event) => {
  if (event.code === 'Space') {
    spaceDown = false;
    stage.classList.remove('space');
  }
});

function undo() {
  if (!undoStack.length) {
    toast('Nothing to undo.');
    return;
  }
  redoStack.push(JSON.stringify({ data, active }));
  const prev = JSON.parse(undoStack.pop());
  data = normalize(prev.data);
  active = prev.active;
  ensureActive();
  sel = null;
  selected.clear();
  viewParent = null;
  indexStack = [];
  persist();
  renderAll();
}

function redo() {
  if (!redoStack.length) {
    toast('Nothing to redo.');
    return;
  }
  undoStack.push(JSON.stringify({ data, active }));
  const next = JSON.parse(redoStack.pop());
  data = normalize(next.data);
  active = next.active;
  ensureActive();
  sel = null;
  selected.clear();
  viewParent = null;
  indexStack = [];
  persist();
  renderAll();
}

/* ------------------------------------------------------------------ chrome */

$('undo-btn').addEventListener('click', undo);
$('redo-btn').addEventListener('click', redo);

inkLayer.addEventListener('pointerdown', inkStart);
inkLayer.addEventListener('pointermove', inkMove);
inkLayer.addEventListener('pointerup', inkEnd);
inkLayer.addEventListener('pointercancel', inkEnd);
window.addEventListener('pointerup', (event) => { if (inkDraw) inkEnd(event); });
inkToggle.addEventListener('click', () => setPen(!penOn));
inkColorEl.addEventListener('change', () => { penColor = String(inkColorEl.value || '#1f2228'); });
inkUndo.addEventListener('click', removeLastStroke);
inkClear.addEventListener('click', clearInk);
flowToggle.addEventListener('click', () => setFlow(!flowOn));
flowUnlink.addEventListener('click', unlinkFlow);

linkColorEl.innerHTML = LINK_COLORS.map((color) => `<option value="${color}">${LINK_COLOR_NAMES[color] || color}</option>`).join('');
linkWeightEl.innerHTML = LINK_WEIGHTS.map((weight) => `<option value="${weight.key}">${weight.name}</option>`).join('');
linkPinEl.innerHTML = LINK_PINS.map((pin) => `<option value="${pin.key}">${pin.name}</option>`).join('');
linkColorEl.addEventListener('change', () => applyLinkStyle({ color: linkColorEl.value }));
linkWeightEl.addEventListener('change', () => applyLinkStyle({ weight: linkWeightEl.value }));
linkPinEl.addEventListener('change', () => applyLinkStyle({ pin: linkPinEl.value }));
linkDirEl.addEventListener('change', () => {
  const link = activeLinks().find((item) => item.id === selLink);
  if (!link) return;
  const two = linkDirEl.value === 'two';
  if (link.two === two) return;
  mark();
  link.two = two;
  persist();
  renderAll();
  toast(two ? 'Two-way string. It is thicker now.' : 'One-way string. It is thinner now.');
});
linkMenu.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-link-menu]');
  if (!btn || btn.disabled) return;
  const target = menuTarget;
  closeLinkMenu();
  if (target) runLinkMenu(btn.dataset.linkMenu, target);
});
document.addEventListener('click', (event) => {
  if (!linkMenu.hidden && !event.target.closest('#link-menu')) closeLinkMenu();
});
linkThreadEl.addEventListener('click', (event) => {
  const row = event.target.closest('[data-link-goto]');
  if (!row) return;
  const note = findActiveNote(row.dataset.linkGoto);
  if (!note) return;
  selectNote(note.id);
  renderLinkPanel();
});
linkConnsEl.addEventListener('click', (event) => {
  const row = event.target.closest('[data-link-goto]');
  if (!row) return;
  const note = findActiveNote(row.dataset.linkGoto);
  if (!note) return;
  selectNote(note.id);
  renderLinkPanel();
});
$('link-close').addEventListener('click', () => {
  selLink = null;
  sel = null;
  selected.clear();
  paintSelection();
  renderChrome();
  renderFlow();
  renderLinkPanel();
});

todoToggle.addEventListener('click', () => setTodoOpen(!todoOpen));
$('todo-close').addEventListener('click', () => setTodoOpen(false));
todoListEl.addEventListener('click', (event) => {
  const done = event.target.closest('[data-todo-done]');
  if (done) {
    const [noteId, index] = done.dataset.todoDone.split(':');
    toggleTodo(noteId, Number(index));
    return;
  }
  const goto = event.target.closest('[data-todo-goto]');
  if (goto) {
    selectNote(goto.dataset.todoGoto);
    renderTodoPanel();
  }
});
canvas.addEventListener('change', (event) => {
  const chartPick = event.target.closest('[data-chart-type]');
  if (chartPick) {
    const holder = chartPick.closest('.note');
    const note = holder ? findActiveNote(holder.dataset.id) : null;
    if (note && note.chart) {
      mark();
      note.chart.type = CHART_TYPES.some((item) => item.v === chartPick.value) ? chartPick.value : 'bar';
      persist();
      renderBoard();
    }
    return;
  }
  const pick = event.target.closest('[data-doc-kind]');
  if (!pick) return;
  const holder = pick.closest('.note');
  const note = holder ? findActiveNote(holder.dataset.id) : null;
  const sec = note && note.doc && note.doc.sections.find((item) => item.id === pick.dataset.docKind);
  if (!sec) return;
  const next = pick.value;
  if (next === 'file' && !sec.file) {
    attachDocFile(note.id, sec.id);
    renderBoard();
    return;
  }
  mark();
  sec.kind = next;
  if (next === 'date' && !/^\d{4}-\d{2}-\d{2}/.test(String(sec.text || ''))) sec.text = new Date().toISOString().slice(0, 10);
  if (next === 'table' && !String(sec.text || '').includes('|')) sec.text = 'Item | Owner; Plan | Me; Build | Me';
  persist();
  renderBoard();
  toast('Line kind: ' + next + '.');
});

const docFileInput = $('doc-file-input');
if (docFileInput) {
  docFileInput.addEventListener('change', () => {
    const file = docFileInput.files && docFileInput.files[0];
    const target = docFileTarget;
    docFileTarget = null;
    if (file && target) applyDocFile(target.noteId, target.secId, file);
  });
}

canvas.addEventListener('click', (event) => {
  const box = event.target.closest('[data-doc-check]');
  if (box) {
    event.preventDefault();
    event.stopPropagation();
    const holder = box.closest('.note');
    if (holder) toggleDocCheck(holder.dataset.id, box.dataset.docCheck);
    return;
  }
  const row = event.target.closest('[data-todo]');
  if (!row) return;
  event.preventDefault();
  const holder = row.closest('.note');
  if (holder) toggleTodo(holder.dataset.id, Number(row.dataset.todo));
});
window.addEventListener('pointermove', flowMove);
window.addEventListener('pointerup', flowEnd);
$('onenote-input').addEventListener('change', () => {
  const input = $('onenote-input');
  const files = [...input.files];
  input.value = '';
  importOneNote(files).catch(() => toast('The OneNote export could not be read.'));
});
$('add-note').addEventListener('click', centerNote);
$('empty-add').addEventListener('click', centerNote);
$('fit').addEventListener('click', fit);
$('zoom-fit').addEventListener('click', (event) => {
  event.stopPropagation();
  if (zoomMenu.hidden) openZoomMenu();
  else closeZoomMenu();
});
zoomMenu.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-zoom-act]');
  if (btn) runZoomMenu(btn.dataset.zoomAct);
});
// Capture phase, so a click on a card also closes the menu.
document.addEventListener('pointerdown', (event) => {
  if (zoomMenu.hidden) return;
  if (event.target.closest('#zoom-menu, #zoom-fit')) return;
  closeZoomMenu();
}, true);
$('wrap').addEventListener('click', wrapSelected);
$('back').addEventListener('click', back);
$('zoom-in').addEventListener('click', () => {
  const rect = stage.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.15);
});
$('zoom-out').addEventListener('click', () => {
  const rect = stage.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 0.87);
});
$('size-apply').addEventListener('click', applySize);
for (const input of [sizeW, sizeH]) {
  input.addEventListener('change', applySize);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    applySize();
  });
}

for (const swatch of document.querySelectorAll('.swatch')) {
  swatch.addEventListener('click', () => setColor(swatch.dataset.color));
}

$('nav-toggle').addEventListener('click', (event) => {
  event.stopPropagation();
  if (sidebarEl.classList.contains('open')) closeSidebar();
  else openSidebar();
});

$('sidebar-close').addEventListener('click', closeSidebar);
$('sidebar-open').addEventListener('click', openSidebar);

$('collapse-sections').addEventListener('click', collapseSections);
$('expand-sections').addEventListener('click', expandSections);
$('collapse-groups').addEventListener('click', collapseGroups);
$('expand-groups').addEventListener('click', expandGroups);

searchEl.addEventListener('input', renderTree);

tabsEl.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-tab]');
  if (!tab) return;
  openSection(tab.dataset.tab);
});

tabsEl.addEventListener('keydown', (event) => {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
  const items = [...tabsEl.querySelectorAll('[data-tab]')];
  const at = items.indexOf(document.activeElement);
  if (at < 0) return;
  event.preventDefault();
  let next = at;
  if (event.key === 'ArrowRight') next = (at + 1) % items.length;
  if (event.key === 'ArrowLeft') next = (at - 1 + items.length) % items.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = items.length - 1;
  items[next].focus();
});

railList?.addEventListener('click', (event) => {
  const layer = event.target.closest('[data-layer]');
  if (!layer) return;
  openLayer(layer.dataset.layer);
});

catsEl.addEventListener('click', (event) => {
  const cat = event.target.closest('[data-cat]');
  if (!cat) return;
  openSection(cat.dataset.cat);
});

for (const id of ['tabs', 'cats']) {
  const bar = $(id);
  if (bar) bar.addEventListener('scroll', updateBarArrows);
}

for (const btn of document.querySelectorAll('.bar-arrow')) {
  btn.addEventListener('click', () => {
    const bar = $(btn.dataset.scroll);
    const dir = Number(btn.dataset.dir);
    if (bar) bar.scrollBy({ left: dir * Math.max(120, bar.clientWidth * 0.66), behavior: 'smooth' });
  });
}

window.addEventListener('resize', updateBarArrows);

$('search-btn').addEventListener('click', openSearch);

searchAllEl.addEventListener('input', () => renderSearchResults(searchAllEl.value));
searchAllEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') event.preventDefault();
});

searchResultsEl.addEventListener('click', (event) => {
  const hit = event.target.closest('[data-search-kind]');
  if (!hit) return;
  openSearchHit(hit.dataset.searchKind, hit.dataset.searchId);
});

searchDialog.addEventListener('close', () => {
  searchAllEl.value = '';
});

groupForm.addEventListener('submit', (event) => {
  if (event.submitter?.id === 'group-save') {
    event.preventDefault();
    saveGroupEditor();
  }
});

groupForm.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.tagName !== 'TEXTAREA') {
    event.preventDefault();
    saveGroupEditor();
  }
});

groupMenuEl.addEventListener('click', (event) => {
  const item = event.target.closest('[data-group-act]');
  if (!item) return;
  const id = groupMenuId;
  closeGroupMenu();
  if (item.dataset.groupAct === 'edit') openGroupEditor(id);
  else if (item.dataset.groupAct === 'open') openIndex(id);
});

treeMenuEl.addEventListener('click', (event) => {
  const item = event.target.closest('[data-tree-act]');
  if (!item) return;
  const id = treeMenuId;
  closeTreeMenu();
  if (!id) return;
  if (item.dataset.treeAct === 'edit') editTreeItem(id);
  else if (item.dataset.treeAct === 'copy') copyTreeItem(id);
  else if (item.dataset.treeAct === 'open') openIndex(id);
});

boardMenuEl.addEventListener('click', (event) => {
  const item = event.target.closest('[data-board-move]');
  if (!item) return;
  const id = item.dataset.boardMove;
  const target = item.dataset.boardTarget || null;
  closeBoardMenu();
  moveBoard(id, target);
  sectionViewEl.querySelector(`[data-board-menu="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
});

document.addEventListener('click', (event) => {
  if (!groupMenuEl.hidden && !event.target.closest('#group-menu')) closeGroupMenu();
  if (!treeMenuEl.hidden && !event.target.closest('#tree-menu')) closeTreeMenu();
  if (!boardMenuEl.hidden && !event.target.closest('#board-menu') && !event.target.closest('[data-board-menu]')) closeBoardMenu();
});

// A press outside the menu closes it before a drag or a click starts.
document.addEventListener('pointerdown', (event) => {
  if (!boardMenuEl.hidden && !event.target.closest('#board-menu') && !event.target.closest('[data-board-menu]')) closeBoardMenu();
});

window.addEventListener('resize', closeGroupMenu);
window.addEventListener('resize', closeTreeMenu);
window.addEventListener('resize', closeBoardMenu);

sectionViewEl.addEventListener('click', (event) => {
  const boardMenuBtn = event.target.closest('[data-board-menu]');
  if (boardMenuBtn) {
    event.stopPropagation();
    const box = boardMenuBtn.getBoundingClientRect();
    openBoardMenu(box.left, box.bottom + 4, boardMenuBtn.dataset.boardMenu);
    return;
  }
  const boardFoldBtn = event.target.closest('[data-board-fold]');
  if (boardFoldBtn) {
    const id = boardFoldBtn.dataset.boardFold;
    if (id) {
      const hadFocus = document.activeElement === boardFoldBtn;
      if (boardClosed.has(id)) boardClosed.delete(id);
      else boardClosed.add(id);
      persist();
      renderSection();
      // A keyboard keeps its place after the branch redraws.
      if (hadFocus) {
        sectionViewEl.querySelector(`[data-board-fold="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      }
    }
    return;
  }
  const subBtn = event.target.closest('[data-board-child]');
  if (subBtn) {
    addSubBoard(subBtn.dataset.boardChild);
    return;
  }
  const pinBtn = event.target.closest('[data-tree-pin]');
  if (pinBtn) {
    const [childId, parentId] = pinBtn.dataset.treePin.split('>');
    const note = findActiveNote(childId);
    if (note && parentId && parentId !== childId) {
      mark();
      note.parentId = parentId;
      persist();
      renderSection();
    }
    return;
  }
  const unpinBtn = event.target.closest('[data-tree-unpin]');
  if (unpinBtn) {
    const note = findActiveNote(unpinBtn.dataset.treeUnpin);
    if (note) {
      mark();
      note.parentId = null;
      persist();
      renderSection();
    }
    return;
  }
  const ignoreBtn = event.target.closest('[data-tree-ignore]');
  if (ignoreBtn) {
    const [childId, parentId] = ignoreBtn.dataset.treeIgnore.split('>');
    const page = activePage();
    if (page && childId && parentId) {
      mark();
      const tree = page.tree || { ignored: [], order: {} };
      const key = childId + '>' + parentId;
      page.tree = cleanTree({ ignored: [...(tree.ignored || []), key], order: tree.order || {} });
      persist();
      renderSection();
    }
    return;
  }
  const foldBtn = event.target.closest('[data-tree-fold]');
  if (foldBtn) {
    const key = foldBtn.dataset.treeFold;
    if (key.startsWith('page:')) {
      if (treeOpen.has(key)) treeOpen.delete(key); else treeOpen.add(key);
    } else if (treeClosed.has(key)) treeClosed.delete(key); else treeClosed.add(key);
    renderSection();
    return;
  }
  const renameBtn = event.target.closest('[data-tree-rename]');
  if (renameBtn) {
    const [kind, id] = renameBtn.dataset.treeRename.split(':');
    renameInTree(kind, id);
    return;
  }
  const sortBtn = event.target.closest('[data-sort-key]');
  if (sortBtn) {
    const key = sortBtn.dataset.sortKey;
    sheetSort = { key, dir: sheetSort.key === key ? -sheetSort.dir : 1 };
    persist();
    renderSection();
    return;
  }
  const calHit = event.target.closest('[data-cal-open]');
  if (calHit) {
    sectionView = null;
    renderAll();
    selectNote(calHit.dataset.calOpen);
    return;
  }
  const pieDot = event.target.closest('[data-pie-card]');
  if (pieDot) {
    backToBoard();
    selectNote(pieDot.dataset.pieCard);
    return;
  }
  const modeBtn = event.target.closest('[data-view-mode]');
  if (modeBtn) {
    sectionMode = modeBtn.dataset.viewMode;
    persist();
    renderSection();
    return;
  }
  if (event.target.closest('[data-back-board]')) {
    sectionView = null;
    renderAll();
    fitSoon();
    return;
  }
  const card = event.target.closest('[data-card-kind]');
  if (!card) return;
  openCard(card.dataset.cardKind, card.dataset.cardId);
});

// Drag one board card onto another card in the Board view to make it a
// sub-board. The dragged board and its own sub-boards are not targets.
let dragBoardId = null;
let dragRefusedId = null;

function clearBoardDrag() {
  dragBoardId = null;
  dragRefusedId = null;
  for (const card of sectionViewEl.querySelectorAll('.section-card')) card.classList.remove('dragging', 'drop-target');
}

sectionViewEl.addEventListener('dragstart', (event) => {
  const card = event.target.closest('.section-card[draggable="true"]');
  const id = card && card.dataset.cardId;
  if (!id) return;
  if (!boardMenuEl.hidden) closeBoardMenu();
  dragBoardId = id;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  }
  card.classList.add('dragging');
});

sectionViewEl.addEventListener('dragover', (event) => {
  if (!dragBoardId) return;
  const card = event.target.closest('.section-card[draggable="true"]');
  const target = card && card.dataset.cardId;
  if (!target || target === dragBoardId || boardDescendants(dragBoardId).has(target)) {
    if (target && target !== dragBoardId && dragRefusedId !== target) {
      dragRefusedId = target;
      toast('A board cannot sit under itself or its own sub-board.');
    }
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  card.classList.add('drop-target');
});

sectionViewEl.addEventListener('dragleave', (event) => {
  const card = event.target.closest('.section-card[draggable="true"]');
  if (card && !card.contains(event.relatedTarget)) card.classList.remove('drop-target');
});

sectionViewEl.addEventListener('drop', (event) => {
  const card = event.target.closest('.section-card[draggable="true"]');
  const source = dragBoardId || (event.dataTransfer && event.dataTransfer.getData('text/plain'));
  clearBoardDrag();
  if (!card || !source) return;
  event.preventDefault();
  const target = card.dataset.cardId;
  if (!target || target === source || boardDescendants(source).has(target)) {
    toast('A board cannot sit under itself or its own sub-board.');
    return;
  }
  moveBoard(source, target);
});

sectionViewEl.addEventListener('dragend', clearBoardDrag);

// A card opens with Enter or Space. The fold, + sub and ⋯ buttons keep their
// own keys, so a keyboard can reach every board control.
sectionViewEl.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const card = event.target.closest('[data-card-kind][role="button"]');
  if (!card || card !== event.target) return;
  event.preventDefault();
  openCard(card.dataset.cardKind, card.dataset.cardId);
});

sectionViewEl.addEventListener('change', (event) => {
  const pageMove = event.target.closest('[data-move-page]');
  if (pageMove) {
    if (pageMove.value) movePageToNotebook(pageMove.dataset.movePage, pageMove.value);
    return;
  }
  const cardMove = event.target.closest('[data-move-card]');
  if (cardMove && cardMove.value) moveCardToPage(cardMove.dataset.moveCard, cardMove.value);
});

let toastTimer = 0;
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2400);
}

window.addEventListener('resize', applyView);

renderAll();
fitSoon();

// localStorage can be cleared or full. Keep the newer of the two copies.
startSync();

loadFromIDB()
  .then((saved) => {
    if (!saved || !saved.doc || saved.doc.format !== 'syncraft' || !saved.doc.data) return;
    const localAt = Number(load()?.savedAt) || 0;
    if (saved.savedAt <= localAt) return;
    applySaved(saved.doc);
    renderAll();
    fitSoon();
    toast('Restored your work from the browser database.');
  })
  .catch(() => {});

// Syncraft — OneNote structure, WBCraft surface.
// Notes, pages and boards live in this browser only. Export makes a copy.

import { loadFromIDB, clearIDB } from './core/storage.js?v=2';
import { openStore, loadStore, saveStore, flushStore, storeSize, storeReady, biggestPages, setStoreError } from './core/sql-store.js?v=5';
import { mapBook } from './core/book-map.js?v=16';
import { readPdf } from './core/pdf-book.js?v=9';
import { syncConfig, pullBoard, pushBoard } from './core/sync.js?v=1';
import { boardTree as boardTreeOf, boardBranch, boardChildren, boardRows, fixBoardParents } from './boards.js?v=1';
import { esc, STAGE_LABEL, normalize, truncateTitle, uid, number, isColor, contentTitle, firstLine, htmlText, cleanAnchor, cleanTags, cleanTodos, cleanStage, cleanTree, cleanLinks as cleanLinksOf, sectionsFromText, inlineParts, wordText, COLORS, NOTE_HEX, COLOR_HEX_RE, LINK_COLORS, LINK_WEIGHTS, LINK_PINS, normalizePin, INLINE_COLORS, CAPTURE_TYPES, CAPTURE_FORM, FORM_NAMES, CHART_TYPES, DOC_KINDS, TODOS_MAX, STAGES, LIST_ITEMS_MAX, DOC_SECTIONS_MAX, NOTE_TEXT_MAX, cleanAttachments, isoTime, cleanHistory, HISTORY_MAX, HISTORY_SNAPSHOT_MAX, DELETED_MAX, ACTIVITY_MAX } from './model.js?v=33';
import { LADDER, RUNGS, rungText, moveFolder, moveBinder, shiftShelf, setShelfColor, setBinderColor, setShelfNote, shelfRows, boardRestoreBranch, deletedBytes, formatBytes } from './library.js?v=2';
import { renderNote, chartSeries, chartSvg, shortCode, picturePlace } from './cards.js?v=44';
import { LINK_SPOTS, flowMap, cleanSpot, spotPoint, nearestSpot, rectOf } from './strings.js?v=3';
import { openSpace } from './space.js?v=16';
import { aiConfig, saveAiConfig, aiReady, askBoard, AI_PROVIDERS, aiProvider } from './ai.js?v=2';
import { drawInk, pathOf, strokeEl, addStroke, popStroke, clearStrokes } from './ink.js?v=2';
import { showcasePage } from './showcase.js?v=4';

const KEY = 'syncraft.v1';
const LINK_RULES_KEY = 'syncraft.link-rules.v1';
const INPUT_PLUGINS_KEY = 'syncraft.input-plugins.v1';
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
const LINK_COLOR_NAMES = { '#c2410c': 'Rust', '#e03131': 'Red', '#1971c2': 'Blue', '#2f9e44': 'Green', '#f08c00': 'Amber', '#1f2228': 'Ink' };
// The string styles, the pin sizes and the link rules live in model.js.



function colorHex(value) {
  return NOTE_HEX[value] || (COLOR_HEX_RE.test(String(value || '')) ? String(value) : NOTE_HEX.yellow);
}

function colorFromHex(hex) {
  const value = String(hex || '').toLowerCase();
  return COLORS.find((color) => NOTE_HEX[color].toLowerCase() === value) || value;
}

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
const pinLayer = $('pin-layer');
const flowToggle = $('flow-toggle');
const flowUnlink = $('flow-unlink');
const stringDepthSelect = $('string-depth');
const pinToggle = $('pin-toggle');
const dockToggle = $('dock-toggle');
const toolDock = $('tool-dock');

// Where the strings sit: behind the cards, see-through over them, or in front.
// The pins can be hidden, so a finished board reads without them.
const STRING_DEPTHS = ['behind', 'see', 'front'];
let stringDepth = 'behind';
let pinsOn = true;
let dockTop = false;
let simpleView = false;
let tagFilter = '';
let wordFilter = '';
let tagsClosed = false;
let deletedClosed = false;
let savedZoom = 0;
let zoomSaveTimer = 0;

function applyLayerClasses() {
  document.body.classList.toggle('strings-see', stringDepth === 'see');
  document.body.classList.toggle('strings-front', stringDepth === 'front');
  document.body.classList.toggle('no-pins', !pinsOn);
  if (stringDepthSelect) stringDepthSelect.value = stringDepth;
  if (pinToggle) {
    pinToggle.classList.toggle('on', pinsOn);
    pinToggle.setAttribute('aria-pressed', pinsOn ? 'true' : 'false');
  }
  document.body.classList.toggle('dock-top', dockTop);
  if (dockToggle) {
    dockToggle.classList.toggle('on', dockTop);
    dockToggle.setAttribute('aria-pressed', dockTop ? 'true' : 'false');
    dockToggle.title = dockTop ? 'Put the tools at the bottom of the board' : 'Put the tools at the top of the board';
  }
}

function setStringDepth(next) {
  stringDepth = STRING_DEPTHS.includes(next) ? next : 'behind';
  applyLayerClasses();
  persist();
  toast(stringDepth === 'front'
    ? 'Strings in front of the cards.'
    : stringDepth === 'see' ? 'Strings see-through over the cards.' : 'Strings behind the cards.');
}

function setPins(on) {
  pinsOn = !!on;
  applyLayerClasses();
  persist();
  toast(pinsOn ? 'Pins shown.' : 'Pins hidden. Each string keeps its place.');
}

// The panels sit above the tool bar, so the app gives them the bar height.
function trackDockHeight() {
  if (!toolDock) return;
  const set = () => {
    document.documentElement.style.setProperty('--dock-h', toolDock.offsetHeight + 'px');
    if (dockTop) {
      applyView();
      clearFromDock();
    }
  };
  set();
  if (typeof ResizeObserver === 'function') new ResizeObserver(set).observe(toolDock);
  window.addEventListener('resize', set);
}

function setDock(top) {
  dockTop = !!top;
  applyLayerClasses();
  // The board moves down when the bar moves to the top, so no card hides.
  applyView();
  clearFromDock();
  persist();
  toast(dockTop ? 'Tools at the top of the board.' : 'Tools at the bottom of the board.');
}

// Line up the board so no card peeks out from under the top bar.
function clearFromDock() {
  if (!dockTop || !toolDock) return;
  const stageTop = stage.getBoundingClientRect().top;
  const barBottom = stageTop + 10 + toolDock.offsetHeight;
  let shift = 0;
  for (const el of document.querySelectorAll('.note')) {
    const r = el.getBoundingClientRect();
    if (r.top < barBottom && r.bottom > stageTop) shift = Math.max(shift, barBottom - r.top);
  }
  if (shift > 0) {
    view.y += shift;
    applyView();
  }
}

// A wheel turn changes the zoom many times. Save it once, a moment later.
// The long documents whose every line is drawn. Only the screen uses it; it
// is not saved.
const docShown = new Set();

function persistZoomSoon() {
  clearTimeout(zoomSaveTimer);
  zoomSaveTimer = setTimeout(persist, 400);
}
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
const linkPinColorEl = $('link-pin-color');
const linkDirEl = $('link-dir');
const linkVerbEl = $('link-verb');
const linkVerbChipsEl = $('link-verb-chips');
const linkMaybeEl = $('link-maybe');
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
const capturePicturePick = $('capture-picture-pick');
const capturePictureOff = $('capture-picture-off');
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
const editorDocEl = $('editor-doc');
let captureDraft = null;
let pendingFocusCard = null;
let editorApi = null;
let editorNoteId = null;
// Set when a save leaves another card's own link in place, so the saved
// message can say why the back link is missing.
let editorKeptLink = '';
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
// Picking boards in the Boards holder. A picked board moves or deletes with
// the other picked boards, so one action covers the whole set.
let boardPick = false;
const boardSel = new Set();
let viewParent = null;
let indexStack = [];
let openViewSaved = '';
let openViewTimer = 0;
let sectionView = null;
// The shelf, binder and folder a list sits in. Empty means the whole library.
// The last step is the one the list shows the inside of.
let sectionPath = [];
// The last list the person opened. The Tiles button goes back to it, so the
// list and the whiteboard are one click apart from anywhere.
let lastSection = null;
let newColor = 'yellow';
let view = { x: 70, y: 70, z: 1 };
let penOn = false;
let penColor = '#1f2228';
// The card the pen draws on. Empty means the pen draws on the board.
let cardInkId = null;
let inkDraw = null;
let flowOn = false;
let todoOpen = false;
let tieFrom = null;
let menuTarget = null;
let flowDrag = null;
let selLink = null;
// A new string gets a small white pin, like a real push pin.
const PIN_WHITE = '#f7f4ea';
const PIN_BLACK = '#1f2228';
let linkStyle = { color: LINK_COLORS[0], weight: 'string', pin: 'little', pinColor: PIN_WHITE };
// Every object carries createdAt, updatedAt and a short history. The tracker
// compares the board with the last saved copy at each persist, so every path
// that changes a card, a string or a board stamps the change and logs it.
let ledgerBase = null;
let activeAction = null;
const STAMP_KEYS = new Set(['createdAt', 'updatedAt', 'history']);
const FIELD_WORDS = {
  x: 'place', y: 'place', w: 'size', h: 'size', title: 'title', text: 'words', html: 'words',
  subcategory: 'sub category', info: 'info', tags: 'tags', todos: 'to-dos', color: 'colour',
  stage: 'stage', capture: 'picture', doc: 'document', list: 'list', chart: 'chart',
  attachments: 'files', ink: 'ink', parentId: 'group', __board: 'board',
  name: 'name', binderId: 'shelf', note: 'note',
};
let undoStack = [];
let redoStack = [];
// A short name for each step, so the Undo button says what it takes back.
let undoNames = [];
let redoNames = [];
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

// Tidy uses one gap at a time, picked beside the Tidy button. A stretch mark
// shows on a string for a moment after a push moves a card far.
const TIDY_GAPS = [8, 16, 24];
let tidyGap = 8;
const STRETCH_MIN = 80;
const STRETCH_SHOW_MS = 8000;
const stretchMarks = new Map();
let stretchTimer = 0;

// The rules for strings live in model.js. The card rectangle is the one thing
// that must come from the screen, so the wrapper hands it in.
function cleanLinks(rawLinks, notes) {
  return cleanLinksOf(rawLinks, notes, { rect: cardRect });
}

/* ------------------------------------------------------------------ state */


function nowIso() {
  return new Date().toISOString();
}

function makeNote(text, x, y, w, h, color, extra = {}) {
  const now = nowIso();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    history: [],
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
  const now = nowIso();
  return {
    id: uid(),
    createdAt: now,
    updatedAt: now,
    history: [],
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
                  example('https://example.com/cork-suppliers', 90, 850, 235, 150, 'green', 'Link', 'Library', board, {
                    title: 'Cork supplier list',
                    subcategory: 'Sources',
                    info: 'Three suppliers to call.',
                  }),
                  example(
                    'Cork board, small run\nStart with one size, one finish and one box.',
                    345,
                    850,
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
                    850,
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
              showcasePage(),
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



// A link is a string between two cards. The card the string starts on is below;
// the card it ends on is above. A card can carry many strings.

// A list card holds named items. A string can hold one item, not the card.

// A document card holds named sections: headings, paragraphs, bullets,
// checks and highlighted text. Each section can hold a string.




// {red}text{/} is coloured text. [label](url) is a link.

function inlineNode(text) {
  const frag = document.createDocumentFragment();
  // Markdown marks show as real marks: **bold**, *italic*, `code`, ~~strike~~.
  // A mark can hold another mark, so each part draws its own parts.
  const append = (parts, into) => {
    for (const part of parts) {
      if (part.type === 'text') {
        into.append(document.createTextNode(part.text));
        continue;
      }
      let node;
      if (part.type === 'color') {
        node = document.createElement('span');
        node.className = 'inline-color';
        node.style.color = INLINE_COLORS[part.color];
      } else if (part.type === 'link') {
        node = document.createElement('a');
        node.href = part.href;
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
        node.draggable = false;
      } else if (part.type === 'bold') {
        node = document.createElement('strong');
      } else if (part.type === 'strike') {
        node = document.createElement('del');
      } else if (part.type === 'code') {
        node = document.createElement('code');
        node.className = 'inline-code';
      } else {
        node = document.createElement('em');
      }
      if (part.parts) append(part.parts, node);
      else node.textContent = part.text;
      into.append(node);
    }
  };
  append(inlineParts(text), frag);
  return frag;
}

function formatDate(iso) {
  const at = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(at.getTime())) return String(iso || 'No date');
  return at.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// A document card holds named sections: headings, paragraphs, bullets,
// checks, highlights, quotes, code, tables, dates and files.

// '' means a spot on the card edge. 'group' is the list title bar.
// 'item:<id>:left' and 'sec:<id>:right' are the two ends of one line.


function todosToText(list) {
  return cleanTodos(list)
    .map((task) => (task.done ? '[x] ' : '') + task.text)
    .join('\n');
}



// The manual part of the tree: strings the user told the tree to skip, and a
// hand-made order under one parent. The parent itself stays in parentId.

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
        <span class="tree-name">${fold}<span class="tree-label">${esc(truncateTitle(row.title))}</span><span class="tree-code">${shortCode(row.id)}</span></span>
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
        <span class="tree-name">${esc(truncateTitle(displayTitle(note)))}<span class="tree-code">${shortCode(note.id)}</span></span>
        ${why}
        <span class="tree-acts">${acts}</span>
      </div>`;
    }).join('')}
  </div>`;
}

// A pin point ties one line of a document to one card on the board. It keeps a
// short quote and the text on each side, so it still finds the line after the
// document is edited.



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
  data = normalize(saved.data, { sample, cleanLinks });
  markLoadedCards();
  if (saved.ui) {
    expanded = new Set(Array.isArray(saved.ui.expanded) ? saved.ui.expanded : []);
    outlineCollapsed = new Set(Array.isArray(saved.ui.outlineCollapsed) ? saved.ui.outlineCollapsed : []);
    const boardIds = new Set(allPages().map((entry) => entry.page.id));
    boardClosed = new Set(Array.isArray(saved.ui.boardClosed)
      ? saved.ui.boardClosed.filter((id) => typeof id === 'string' && boardIds.has(id)).slice(0, 400)
      : []);
    // The Workbench folds come back too. A key for a board that is gone drops.
    const foldKeys = (list) => (Array.isArray(list) ? list : [])
      .filter((key) => typeof key === 'string' && key.length <= 200)
      .slice(0, 400);
    treeOpen.clear();
    treeClosed.clear();
    for (const key of foldKeys(saved.ui.treeOpen)) {
      if (!key.startsWith('page:') || boardIds.has(key.slice(5))) treeOpen.add(key);
    }
    for (const key of foldKeys(saved.ui.treeClosed)) {
      if (!key.startsWith('page:') || boardIds.has(key.slice(5))) treeClosed.add(key);
    }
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
    if (STRING_DEPTHS.includes(saved.ui.strings)) stringDepth = saved.ui.strings;
    pinsOn = saved.ui.pins !== false;
    dockTop = saved.ui.dock === 'top';
    simpleView = saved.ui.simple === true;
    if (typeof saved.ui.tag === 'string') tagFilter = saved.ui.tag.slice(0, 40);
    if (typeof saved.ui.word === 'string') wordFilter = saved.ui.word.slice(0, 40);
    if (tagFilter) wordFilter = '';
    tagsClosed = saved.ui.tagsClosed === true;
    deletedClosed = saved.ui.deletedClosed === true;
    if (typeof saved.ui.lastSection === 'string') lastSection = saved.ui.lastSection;
    if (Number.isFinite(saved.ui.zoom) && saved.ui.zoom >= 0.3 && saved.ui.zoom <= 2.4) savedZoom = saved.ui.zoom;
    if (TIDY_GAPS.includes(saved.ui.tidyGap)) tidyGap = saved.ui.tidyGap;
    if (active.kind === 'page') lastBoardId = active.pageId;
  }
  ensureActive();
  resetLedger();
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

// Simple view keeps the board, the library and the tools. The 11 forms, the
// ladder and the layer column wait until the user asks for them.
function applySimple() {
  document.body.classList.toggle('simple', simpleView);
  const item = document.querySelector('[data-menu="simple"]');
  if (item) item.textContent = simpleView ? 'Show all tools' : 'Simple view';
}

function setSimple(on, tell) {
  simpleView = Boolean(on);
  applySimple();
  persist();
  if (tell) {
    toast(simpleView
      ? 'Simple view is on. The tabs, ladder and layer column are hidden.'
      : 'All tools are back.');
  }
}

const MARKS_KEY = 'syncraft.ui.v1';

function loadMarks() {
  try {
    return JSON.parse(localStorage.getItem(MARKS_KEY) || 'null');
  } catch {
    return null;
  }
}

// The work comes from the SQL database first. The first visit moves the copy
// from localStorage into the database, and one browser that cannot run the
// WebAssembly file keeps the copy it had. The move is checked before the old
// copy is dropped.
async function bootWork() {
  setStoreError(() => toast('The browser database could not save. Export a copy to keep your work.'));
  const opened = await openStore().catch(() => false);
  if (!opened) return load();
  const stored = loadStore();
  if (stored) {
    const marks = loadMarks();
    if (marks && marks.ui) stored.ui = marks.ui;
    // The SQL database holds the work. The old copy is no longer needed, and
    // its room comes back.
    clearIDB().catch(() => {});
    return stored;
  }
  const local = load();
  if (local) {
    saveStore(local);
    await flushStore();
    const back = loadStore();
    const books = local.data && Array.isArray(local.data.notebooks) ? local.data.notebooks.length : 0;
    if (back && back.data.notebooks.length === books) {
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* the old copy stays, and does no harm */
      }
      clearIDB().catch(() => {});
    }
    return local;
  }
  // A browser that lost localStorage still has the older copy in IndexedDB.
  const old = await loadFromIDB().catch(() => null);
  if (old && old.doc && old.doc.format === 'syncraft' && old.doc.data) {
    saveStore(old.doc);
    await flushStore();
    return old.doc;
  }
  return null;
}

const boot = await bootWork();
// A first visit starts with the board, the library and the tools only.
simpleView = boot ? Boolean(boot.ui && boot.ui.simple) : true;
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
stampMissingObjects();
resetLedger();
applyLayerClasses();
applySimple();
const tidyGapSelect = $('tidy-gap');
if (tidyGapSelect) tidyGapSelect.value = String(tidyGap);
openViewSaved = openViewKey();

function ensureActive() {
  if (active.kind === 'page' && !findPage(active.pageId)) active = { kind: 'inbox' };
  if (active.kind !== 'page') active = { kind: 'inbox' };
}

function persist() {
  trackChanges();
  const saved = {
    format: 'syncraft',
    version: 1,
    data,
    ui: {
      expanded: [...expanded],
      outlineCollapsed: [...outlineCollapsed],
      boardClosed: [...boardClosed],
      treeOpen: [...treeOpen],
      treeClosed: [...treeClosed],
      outlineSections,
      sectionMode,
      sheetSort,
      lastBoardId,
      active,
      open: { parent: viewParent, stack: indexStack },
      strings: stringDepth,
      pins: pinsOn,
      dock: dockTop ? 'top' : 'bottom',
      simple: simpleView,
      tag: tagFilter,
      word: wordFilter,
      tagsClosed,
      deletedClosed,
      lastSection,
      zoom: Math.round(view.z * 1000) / 1000,
      tidyGap,
    },
    savedAt: Date.now(),
  };
  let stored = true;
  if (storeReady()) {
    // The work goes into the SQL database. The small UI marks stay in the fast
    // store, so a scroll writes a few hundred letters, not a whole page.
    saveStore(saved);
    try {
      localStorage.setItem(MARKS_KEY, JSON.stringify({ ui: saved.ui, savedAt: saved.savedAt }));
    } catch {
      /* a full store loses only the marks, not the work */
    }
  } else {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      stored = false;
    }
  }
  // Guest mode stops here. With a server setting, a slow timer sends the same
  // document up, so a drag never waits for the network.
  if (stored) queueSync();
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

function clearStretchMarks() {
  if (!stretchMarks.size && !stretchTimer) return;
  stretchMarks.clear();
  clearTimeout(stretchTimer);
  stretchTimer = 0;
}

function mark(label, kind) {
  clearStretchMarks();
  activeAction = { label: label || '', kind: kind || '', events: new Map() };
  undoStack.push(JSON.stringify({ data, active }));
  undoNames.push(label || '');
  if (undoStack.length > 60) {
    undoStack.shift();
    undoNames.shift();
  }
  redoStack = [];
  redoNames = [];
  renderHistoryButtons();
}

// The last step can learn its name after the work is done, when the count of
// cards that moved is known.
function nameStep(label) {
  if (!undoStack.length || !label) return;
  undoNames[undoNames.length - 1] = label;
  if (activeAction) {
    activeAction.label = label;
    for (const [key, event] of activeAction.events) {
      event.label = label;
      const base = ledgerBase?.get(key);
      const hit = base?.history?.find((item) => item.id === event.id);
      if (hit) hit.label = label;
    }
    persist();
  }
  renderHistoryButtons();
}

function renderHistoryButtons() {
  const undoBtn = $('undo-btn');
  const redoBtn = $('redo-btn');
  if (undoBtn) {
    undoBtn.disabled = undoStack.length === 0;
    const name = undoNames[undoNames.length - 1];
    undoBtn.title = name ? 'Undo: ' + name : 'Undo';
  }
  if (redoBtn) {
    redoBtn.disabled = redoStack.length === 0;
    const name = redoNames[redoNames.length - 1];
    redoBtn.title = name ? 'Redo: ' + name : 'Redo';
  }
}

/* ------------------------------------------------------ dates and history */

// Every object the app stamps: shelves, binders, folders, boards, cards and
// strings. Cards keep a global key so a move to another board is a change.
function trackedObjects(dataArg = data) {
  const out = [];
  for (const binder of dataArg.binders || []) {
    out.push({ key: 'binder:' + binder.id, kind: 'binder', id: binder.id, boardId: null, ref: binder });
  }
  for (const notebook of dataArg.notebooks || []) {
    out.push({ key: 'notebook:' + notebook.id, kind: 'notebook', id: notebook.id, boardId: null, ref: notebook });
    for (const section of notebook.sections || []) {
      out.push({ key: 'section:' + section.id, kind: 'section', id: section.id, boardId: null, ref: section });
      for (const page of section.pages || []) {
        out.push({ key: 'board:' + page.id, kind: 'board', id: page.id, boardId: page.id, ref: page });
        for (const note of page.notes || []) {
          out.push({ key: 'note:' + note.id, kind: 'note', id: note.id, boardId: page.id, ref: note });
        }
        for (const link of page.links || []) {
          out.push({ key: 'link:' + page.id + ':' + link.id, kind: 'link', id: link.id, boardId: page.id, ref: link });
        }
      }
    }
  }
  const inbox = dataArg.inbox;
  if (inbox) {
    out.push({ key: 'board:inbox', kind: 'board', id: 'inbox', boardId: 'inbox', ref: inbox, isInbox: true });
    for (const note of inbox.notes || []) {
      out.push({ key: 'note:' + note.id, kind: 'note', id: note.id, boardId: 'inbox', ref: note });
    }
    for (const link of inbox.links || []) {
      out.push({ key: 'link:inbox:' + link.id, kind: 'link', id: link.id, boardId: 'inbox', ref: link });
    }
  }
  return out;
}

function boardForId(boardId) {
  if (!boardId) return null;
  if (boardId === 'inbox') return data.inbox || null;
  return findPage(boardId)?.page || null;
}

function businessSnapshot(desc) {
  const ref = desc.ref;
  if (desc.kind === 'board') {
    if (desc.isInbox) return { id: 'inbox' };
    return { id: ref.id, name: ref.name, parentId: ref.parentId || null };
  }
  if (desc.kind === 'section') return { id: ref.id, name: ref.name };
  if (desc.kind === 'notebook') return { id: ref.id, name: ref.name, color: ref.color, binderId: ref.binderId || null };
  if (desc.kind === 'binder') return { id: ref.id, name: ref.name, color: ref.color, note: ref.note || '' };
  const copy = {};
  for (const [key, value] of Object.entries(ref)) if (!STAMP_KEYS.has(key)) copy[key] = value;
  return JSON.parse(JSON.stringify(copy));
}

function makeLedgerBase(desc) {
  const dataObj = businessSnapshot(desc);
  return {
    key: desc.key,
    kind: desc.kind,
    id: desc.id,
    boardId: desc.boardId,
    data: dataObj,
    sig: JSON.stringify(dataObj),
    createdAt: desc.ref.createdAt || '',
    updatedAt: desc.ref.updatedAt || '',
    history: JSON.parse(JSON.stringify(desc.ref.history || [])),
  };
}

function resetLedger() {
  const map = new Map();
  for (const desc of trackedObjects()) map.set(desc.key, makeLedgerBase(desc));
  ledgerBase = map;
  activeAction = null;
}

// Old work has no stamp yet. Give it the time it first loads, and keep it.
function stampMissingObjects() {
  const now = nowIso();
  for (const desc of trackedObjects()) {
    const ref = desc.ref;
    if (!ref.createdAt) ref.createdAt = now;
    if (!ref.updatedAt || ref.updatedAt < ref.createdAt) ref.updatedAt = ref.createdAt;
    if (!Array.isArray(ref.history)) ref.history = [];
    if (desc.kind === 'board' && !Array.isArray(ref.deleted)) ref.deleted = [];
  }
}

function changedFields(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const out = [];
  for (const key of keys) {
    if (key === 'id' || key === 'num') continue;
    if (JSON.stringify(a?.[key]) !== JSON.stringify(b?.[key])) out.push(key);
  }
  return out;
}

function defaultLabelFor(kind, action, fields) {
  if (action === 'created') {
    return kind === 'board' ? 'Board' : kind === 'link' ? 'String' :
      kind === 'binder' ? 'Shelf' : kind === 'notebook' ? 'Binder' :
        kind === 'section' ? 'Folder' : 'Card';
  }
  if (action === 'restored') return '';
  if (action === 'reverted') return 'An earlier version';
  if (action === 'moved') return fields.includes('__board') ? 'Another board' : '';
  if (action === 'resized') return '';
  const names = [...new Set(fields.map((f) => FIELD_WORDS[f] || f))];
  return names.slice(0, 3).join(', ');
}

function actionKindFor(kind, fields, boardMoved) {
  if (boardMoved) return 'moved';
  if (kind === 'note' && fields.length) {
    if (fields.every((f) => f === 'x' || f === 'y')) return 'moved';
    if (fields.every((f) => f === 'x' || f === 'y' || f === 'w' || f === 'h')) return 'resized';
  }
  return 'updated';
}

function historyEvent(action, label, fields, snapshot, at) {
  const event = { id: uid(), at: at || nowIso(), action, label, fields: fields || [] };
  if (snapshot) {
    try {
      const text = JSON.stringify(snapshot);
      if (text.length <= HISTORY_SNAPSHOT_MAX) event.snapshot = JSON.parse(text);
    } catch {
      /* a copy that cannot be saved still keeps the event */
    }
  }
  return event;
}

function pushNoteHistory(ref, event) {
  if (!Array.isArray(ref.history)) ref.history = [];
  ref.history.push(event);
  if (ref.history.length > HISTORY_MAX) ref.history.splice(0, ref.history.length - HISTORY_MAX);
}

function touchBoard(boardId, at) {
  const board = boardForId(boardId);
  if (board) board.updatedAt = at;
}

function isEmptyCardData(item) {
  if (!item || item.class === 'index') return false;
  if (item.title || String(item.text || '').trim() || String(item.info || '').trim()) return false;
  if (item.doc || item.list || item.chart || item.capture) return false;
  if ((item.attachments || []).length || (item.ink || []).length || (item.tags || []).length) return false;
  return true;
}

function noteLabelFromBaseOrNow(id, currentById) {
  const base = ledgerBase?.get('note:' + id);
  if (base?.data) return truncateTitle(contentTitle({ ...base.data, class: base.data.class })) || 'Untitled card';
  const cur = currentById?.get(id);
  if (cur) return truncateTitle(displayTitle(cur)) || 'Untitled card';
  return 'Missing card';
}

// Compare the board with the last saved copy. New objects get a born time,
// changes get a new modified time and a log row, and lost cards and strings go
// to the board's deleted list so Properties can put them back.
function trackChanges() {
  if (!ledgerBase) return;
  const now = nowIso();
  const act = activeAction;
  // A string whose card is gone is deleted with that card. Drop the orphan
  // from the board now, so it goes into the deleted list and can come back.
  const before = trackedObjects();
  const noteIdsNow = new Set(before.filter((desc) => desc.kind === 'note').map((desc) => desc.id));
  for (const desc of before) {
    if (desc.kind !== 'link') continue;
    if (noteIdsNow.has(desc.ref.from) && noteIdsNow.has(desc.ref.to)) continue;
    const board = boardForId(desc.boardId);
    const at = board && Array.isArray(board.links) ? board.links.indexOf(desc.ref) : -1;
    if (at >= 0) board.links.splice(at, 1);
  }
  const descs = trackedObjects();
  const next = new Map();
  const seen = new Set();
  const currentById = new Map();
  const boardDescs = new Map();
  for (const desc of descs) {
    if (desc.kind === 'note') currentById.set(desc.id, desc.ref);
    if (desc.kind === 'board') boardDescs.set(desc.boardId, desc);
  }
  for (const desc of descs) {
    seen.add(desc.key);
    const ref = desc.ref;
    const prev = ledgerBase.get(desc.key);
    const curData = businessSnapshot(desc);
    const sig = JSON.stringify(curData);
    if (!prev) {
      if (!ref.createdAt) ref.createdAt = now;
      if (!ref.updatedAt) ref.updatedAt = now;
      if (!Array.isArray(ref.history)) ref.history = [];
      if (desc.kind === 'board' && !Array.isArray(ref.deleted)) ref.deleted = [];
      const restored = ref.history.length > 0 || (act && act.kind === 'restored');
      const action = act && act.kind ? act.kind : restored ? 'restored' : 'created';
      ref.updatedAt = now;
      const event = historyEvent(action, (act && act.label) || defaultLabelFor(desc.kind, action, []), [], null, now);
      pushNoteHistory(ref, event);
      if (act) act.events.set(desc.key, event);
      if (desc.kind === 'note' || desc.kind === 'link') touchBoard(desc.boardId, now);
      next.set(desc.key, makeLedgerBase(desc));
      continue;
    }
    const fields = changedFields(prev.data, curData);
    const boardMoved = prev.boardId !== desc.boardId && (desc.kind === 'note' || desc.kind === 'link');
    if (boardMoved) fields.push('__board');
    if (fields.length) {
      ref.updatedAt = now;
      if (!act || !act.events.has(desc.key)) {
        const action = act && act.kind ? act.kind : actionKindFor(desc.kind, fields, boardMoved);
        const event = historyEvent(action, (act && act.label) || defaultLabelFor(desc.kind, action, fields), fields, prev.data, now);
        pushNoteHistory(ref, event);
        if (act) act.events.set(desc.key, event);
      }
      if (desc.kind === 'note' || desc.kind === 'link') touchBoard(desc.boardId, now);
    }
    next.set(desc.key, makeLedgerBase(desc));
  }
  // Deleted cards and strings go to the deleted list of the board they left.
  const removedNotes = [];
  const removedLinks = [];
  for (const [key, prev] of ledgerBase) {
    if (seen.has(key)) continue;
    if (prev.kind === 'note') removedNotes.push(prev);
    else if (prev.kind === 'link') removedLinks.push(prev);
  }
  const linkedKeys = new Set();
  for (const prev of removedNotes) {
    const board = boardForId(prev.boardId);
    if (!board) continue;
    const links = [];
    for (const link of removedLinks) {
      if (link.boardId !== prev.boardId) continue;
      if (link.data.from !== prev.id && link.data.to !== prev.id) continue;
      linkedKeys.add(link.key);
      links.push({
        ...JSON.parse(JSON.stringify(link.data)),
        createdAt: link.createdAt || now,
        updatedAt: link.updatedAt || link.createdAt || now,
        history: JSON.parse(JSON.stringify(link.history || [])),
      });
    }
    const item = {
      ...JSON.parse(JSON.stringify(prev.data)),
      createdAt: prev.createdAt || now,
      updatedAt: prev.updatedAt || prev.createdAt || now,
      history: JSON.parse(JSON.stringify(prev.history || [])),
    };
    if (isEmptyCardData(item)) continue;
    if (!Array.isArray(board.deleted)) board.deleted = [];
    const what = item.class === 'index' ? 'group' : 'card';
    board.deleted.push({
      id: uid(),
      at: now,
      kind: 'card',
      label: 'Deleted ' + what + ' · ' + (truncateTitle(contentTitle(item)) || 'Untitled card'),
      item,
      links,
    });
    if (board.deleted.length > DELETED_MAX) board.deleted.splice(0, board.deleted.length - DELETED_MAX);
    touchBoard(prev.boardId, now);
  }
  for (const prev of removedLinks) {
    if (linkedKeys.has(prev.key)) continue;
    const board = boardForId(prev.boardId);
    if (!board) continue;
    if (!Array.isArray(board.deleted)) board.deleted = [];
    const item = {
      ...JSON.parse(JSON.stringify(prev.data)),
      createdAt: prev.createdAt || now,
      updatedAt: prev.updatedAt || prev.createdAt || now,
      history: JSON.parse(JSON.stringify(prev.history || [])),
    };
    board.deleted.push({
      id: uid(),
      at: now,
      kind: 'string',
      label: 'Deleted string' + (item.no ? ' #' + item.no : ''),
      item,
      fromLabel: noteLabelFromBaseOrNow(item.from, currentById),
      toLabel: noteLabelFromBaseOrNow(item.to, currentById),
    });
    if (board.deleted.length > DELETED_MAX) board.deleted.splice(0, board.deleted.length - DELETED_MAX);
    touchBoard(prev.boardId, now);
  }
  // Keep the board stamps in the base current after its cards touched it.
  for (const [boardId, desc] of boardDescs) {
    const key = desc.key;
    if (next.has(key) && boardForId(boardId) === desc.ref) next.set(key, makeLedgerBase(desc));
  }
  ledgerBase = next;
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
  const notes = activeInfo().notes;
  const base = notes.filter((n) => (n.parentId || null) === parent);
  if (wordFilter) {
    const word = wordFilter.toLowerCase();
    return base.filter((note) => (note.class === 'index' ? holdsWord(note, word) : hasWord(note, word)));
  }
  if (!tagFilter) return base;
  const key = tagKey(tagFilter);
  return base.filter((note) => (note.class === 'index' ? holdsTag(note, key) : hasTag(note, key)));
}

// Tags filter the board. A click on a tag shows only the cards that carry it,
// plus the groups that hold one, so the structure stays readable.
function tagKey(tag) {
  return String(tag || '').trim().toLowerCase();
}

function hasTag(note, key) {
  return cleanTags(note.tags).some((tag) => tag.toLowerCase() === key);
}

function holdsTag(note, key) {
  return activeInfo().notes.some((other) =>
    other.parentId === note.id && (hasTag(other, key) || (other.class === 'index' && holdsTag(other, key))));
}

// A tag is a label you type. A word here is a keyword the app finds in the
// card text. Only one of the two is on at a time.
function setBoardFilter(tag, word) {
  tagFilter = String(tag || '').trim().slice(0, 40);
  wordFilter = String(word || '').trim().slice(0, 40).toLowerCase();
  if (tagFilter) wordFilter = '';
  persist();
  renderBoard();
  renderTagPanel();
  renderChrome();
}

function setTagFilter(tag) {
  const key = String(tag || '').trim().slice(0, 40);
  const same = !wordFilter && tagKey(key) === tagKey(tagFilter);
  if (same) setBoardFilter('', '');
  else setBoardFilter(key, '');
  toast(tagFilter ? 'Only cards with ' + tagLabel(tagFilter) + '.' : 'All cards are back.');
}

function setWordFilter(word) {
  const key = String(word || '').trim().slice(0, 40).toLowerCase();
  const same = !tagFilter && key === wordFilter;
  if (same) setBoardFilter('', '');
  else setBoardFilter('', key);
  toast(wordFilter ? 'Only cards with "' + wordFilter + '".' : 'All cards are back.');
}

// A tag that starts with ! is special. It shows a star and sits first.
function tagLabel(tag) {
  const text = String(tag || '');
  return text.startsWith('!') ? '★ ' + text.slice(1) : '#' + text;
}

function boardCards() {
  return activeInfo().notes.filter((note) => note.class === 'note');
}

// Every tag on the board, with the count of cards that carry it.
function tagTally() {
  const map = new Map();
  for (const note of boardCards()) {
    for (const tag of cleanTags(note.tags)) {
      const key = tag.toLowerCase();
      const row = map.get(key) || { tag, count: 0 };
      row.count += 1;
      map.set(key, row);
    }
  }
  return [...map.values()].sort((a, b) => {
    const sa = a.tag.startsWith('!') ? 0 : 1;
    const sb = b.tag.startsWith('!') ? 0 : 1;
    if (sa !== sb) return sa - sb;
    return b.count - a.count || a.tag.localeCompare(b.tag);
  });
}

const KEYWORD_STOP = new Set([
  'about', 'after', 'again', 'also', 'another', 'because', 'before', 'being', 'board', 'boards',
  'card', 'cards', 'click', 'close', 'could', 'does', 'done', 'down', 'drag', 'drop', 'each',
  'every', 'from', 'have', 'here', 'into', 'idea', 'ideas', 'just', 'left', 'like', 'line',
  'lines', 'make', 'makes', 'more', 'most', 'note', 'notes', 'only', 'open', 'other', 'over',
  'page', 'pages', 'press', 'right', 'same', 'some', 'such', 'than', 'that', 'text', 'their',
  'them', 'then', 'there', 'these', 'they', 'this', 'those', 'under', 'used', 'uses', 'using',
  'very', 'want', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'work', 'would',
  'your', 'yours', 'write', 'yet',
]);

// The words that come back most often in the card text. No typing needed.
function wordTally() {
  const map = new Map();
  for (const note of boardCards()) {
    const text = [note.title, note.text, note.info].filter(Boolean).join(' ').toLowerCase();
    const seen = new Set();
    for (const word of text.match(/[a-z][a-z'-]{3,}/g) || []) {
      if (KEYWORD_STOP.has(word) || seen.has(word)) continue;
      seen.add(word);
      map.set(word, (map.get(word) || 0) + 1);
    }
  }
  return [...map.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 24);
}

function hasWord(note, word) {
  const text = [note.title, note.text, note.info, note.subcategory].filter(Boolean).join(' ').toLowerCase();
  return text.includes(word);
}

function holdsWord(note, word) {
  return activeInfo().notes.some((other) =>
    other.parentId === note.id && (hasWord(other, word) || (other.class === 'index' && holdsWord(other, word))));
}

// Tags that appear on the same cards as the active tag. A topic that travels
// with another one is often the next place to look.
function relatedTags(limit = 8) {
  if (!tagFilter) return [];
  const key = tagKey(tagFilter);
  const counts = new Map();
  const names = new Map(tagTally().map((row) => [row.tag.toLowerCase(), row.tag]));
  for (const note of boardCards()) {
    const tags = cleanTags(note.tags).map((tag) => tag.toLowerCase());
    if (!tags.includes(key)) continue;
    for (const tag of tags) {
      if (tag === key) continue;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([tag, count]) => ({ tag: names.get(tag) || tag, count }));
}

function applyTagsClosed() {
  const panel = $('tag-panel');
  const toggle = $('tag-toggle');
  if (!panel || !toggle) return;
  panel.classList.toggle('closed', tagsClosed);
  toggle.setAttribute('aria-expanded', tagsClosed ? 'false' : 'true');
  toggle.title = tagsClosed ? 'Show tags and keywords' : 'Hide tags and keywords';
}

function renderTagPanel() {
  const el = $('tag-panel-body');
  if (!el) return;
  applyTagsClosed();
  const tags = tagTally();
  const words = wordTally();
  const row = (tag, count) => {
    const on = tagKey(tag) === tagKey(tagFilter) && !wordFilter;
    const special = String(tag).startsWith('!');
    return `<button type="button" class="tag-item${on ? ' on' : ''}" data-tag="${esc(tag)}">` +
      `<span class="tag-name${special ? ' special' : ''}">${esc(tagLabel(tag))}</span>` +
      `<span class="tag-count">${count}</span></button>`;
  };
  const tagHtml = tags.length ? tags.map((entry) => row(entry.tag, entry.count)).join('')
    : '<span class="tag-none">No tags yet. Add one in the card editor.</span>';
  const wordHtml = words.length
    ? words.map(([word, count]) => `<button type="button" class="tag-item word${word === wordFilter ? ' on' : ''}" data-word="${esc(word)}">` +
      `<span class="tag-name">${esc(word)}</span><span class="tag-count">${count}</span></button>`).join('')
    : '<span class="tag-none">Write more text to get words.</span>';
  const related = relatedTags();
  const relatedHtml = related.length
    ? `<div class="tag-head">Often with <b>${esc(tagLabel(tagFilter))}</b></div><div class="tag-rows">` +
      related.map((entry) => row(entry.tag, entry.count)).join('') + '</div>'
    : '';
  el.innerHTML =
    `<div class="tag-head">Tags<button type="button" class="tag-clear" data-tag-clear${tagFilter || wordFilter ? '' : ' hidden'}>Clear</button></div>` +
    `<div class="tag-rows">${tagHtml}</div>` +
    relatedHtml +
    '<div class="tag-head">Keywords <span class="tag-note">auto</span></div>' +
    `<div class="tag-rows words">${wordHtml}</div>`;
}

$('tag-toggle')?.addEventListener('click', () => {
  tagsClosed = !tagsClosed;
  persist();
  applyTagsClosed();
});

function applyDeletedClosed() {
  const panel = $('deleted-panel');
  const toggle = $('deleted-toggle');
  if (!panel || !toggle) return;
  panel.classList.toggle('closed', deletedClosed);
  toggle.setAttribute('aria-expanded', deletedClosed ? 'false' : 'true');
  toggle.title = deletedClosed ? 'Show deleted items' : 'Hide deleted items';
}

// What a deleted shelf, binder, folder or board holds, in a few words.
function orgDeletedHeld(entry) {
  const item = (entry && entry.item) || {};
  const cardCount = (pages) => pages.reduce((sum, page) => sum + (page.notes || []).length, 0);
  if (entry.kind === 'board') {
    const subs = boardRestoreBranch(data.deleted, entry.id).length - 1;
    return plural((item.notes || []).length, 'card') + ' · ' + plural((item.links || []).length, 'string')
      + (subs ? ' · +' + plural(subs, 'sub-board') : '');
  }
  if (entry.kind === 'folder') {
    const pages = item.pages || [];
    return plural(pages.length, 'board') + ' · ' + plural(cardCount(pages), 'card');
  }
  if (entry.kind === 'binder') {
    const sections = item.sections || [];
    const pages = sections.flatMap((section) => section.pages || []);
    return plural(sections.length, 'folder') + ' · ' + plural(pages.length, 'board') + ' · ' + plural(cardCount(pages), 'card');
  }
  if (entry.kind === 'shelf') {
    const ids = Array.isArray(entry.binderIds) ? entry.binderIds : [];
    return ids.length ? plural(ids.length, 'binder') : '';
  }
  return '';
}

// The shelves, binders, folders and boards that left the library. Each one
// waits here with all it held, so Put back brings the whole branch back.
function renderDeletedPanel() {
  const panel = $('deleted-panel');
  const el = $('deleted-panel-body');
  if (!panel || !el) return;
  const entries = Array.isArray(data.deleted) ? data.deleted.slice().reverse() : [];
  panel.hidden = !entries.length;
  applyDeletedClosed();
  const label = $('deleted-toggle-label');
  if (label) label.textContent = 'Deleted' + (entries.length ? ' · ' + entries.length : '');
  if (!entries.length) {
    el.innerHTML = '';
    return;
  }
  const rows = entries.map((entry) => {
    const what = ORG_DELETE_NAME[entry.kind] || 'Item';
    const name = truncateTitle((entry.item && entry.item.name) || '') || 'Untitled';
    const held = orgDeletedHeld(entry);
    // Every item opens its details, with or without a change log.
    const hasHistory = entry.item && Array.isArray(entry.item.history) && entry.item.history.length > 0;
    const history = entry.item
      ? `<button type="button" class="deleted-act" data-org-deleted-view="${esc(entry.id)}">${hasHistory ? 'History' : 'Details'}</button>`
      : '';
    return `<div class="deleted-row">
      <span class="deleted-name"><b>${esc(what)}</b> · ${esc(name)}</span>
      <span class="deleted-when">${esc(formatStamp(entry.at))}${held ? ' · ' + esc(held) : ''}</span>
      <span class="deleted-acts">${history}<button type="button" class="deleted-act put" data-org-undelete="${esc(entry.id)}">Put back</button></span>
    </div>`;
  }).join('');
  const bytes = deletedBytes(data);
  const clear = `<div class="deleted-clear-row"><span class="deleted-size" title="${esc(plural(entries.length, 'item') + ' · ' + bytes + ' bytes')}">Takes about ${esc(formatBytes(bytes))}</span><button type="button" class="deleted-act" data-deleted-clear title="Remove every item in this list">Clear all</button></div>`;
  el.innerHTML = clear + `<div class="deleted-rows">${rows}</div>`;
}

// The board that most of the open list lives on. A list in a form holds cards
// from many boards, so Whiteboard goes to the board that holds the most of them.
function sectionBoard() {
  if (!sectionView) return null;
  const form = formFor(sectionView);
  const cards = form ? formCards(form) : sectionCards(sectionView);
  const score = new Map();
  for (const card of cards) if (card.pageId) score.set(card.pageId, (score.get(card.pageId) || 0) + 1);
  let best = null;
  for (const [id, count] of score) if (!best || count > best.count) best = { id, count };
  return best ? best.id : null;
}

function listCards(key) {
  if (!key) return [];
  const form = formFor(key);
  return form ? formCards(form) : sectionCards(key);
}

function showWhiteboard() {
  const cards = sectionView ? listCards(sectionView) : [];
  const target = sectionView ? sectionBoard() : null;
  tagFilter = '';
  wordFilter = '';
  sectionView = null;
  persist();
  const hit = target ? findPage(target) : null;
  if (hit && (!active.pageId || active.pageId !== target)) selectPage(target);
  else backToBoard();
  // The cards of the list that live on this board come up picked, so the eye
  // finds them on the whiteboard at once.
  const here = active.kind === 'page' ? active.pageId : null;
  const notes = new Set(activeNotes().map((note) => note.id));
  const pick = cards.filter((card) => card.pageId === here && notes.has(card.id)).map((card) => card.id);
  if (pick.length) {
    selected = new Set(pick);
    sel = pick[0];
    paintSelection();
    renderChrome();
    // Frame these cards only, so the list fills the screen. The board fit runs
    // on the next frame, so this frame comes after it.
    const picked = activeNotes().filter((note) => selected.has(note.id));
    requestAnimationFrame(() => requestAnimationFrame(() => frameNotes(picked, 0)));
    toast(pick.length === 1 ? 'Whiteboard. 1 card picked.' : `Whiteboard. ${pick.length} cards picked.`);
    return;
  }
  toast(hit ? 'Whiteboard of ' + hit.page.name + '.' : 'Whiteboard. Every card is on the board.');
}

function showTiles() {
  if (!lastSection) {
    toast('Open a list first, then Tiles brings it back.');
    return;
  }
  // The list comes back at the same place in the ladder.
  openSection(lastSection, null, sectionPath);
}

$('mode-switch')?.addEventListener('click', () => {
  if (sectionView) showWhiteboard();
  else showTiles();
});

function renderTagFilter(count) {
  const el = $('tag-filter');
  if (!el) return;
  const label = tagFilter ? tagLabel(tagFilter) : wordFilter ? '"' + wordFilter + '"' : '';
  el.hidden = !label;
  if (!label) {
    el.textContent = '';
    return;
  }
  el.textContent = label + ' · ' + count + ' ✕';
  el.title = 'Clear the filter';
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
  renderTagPanel();
  renderDeletedPanel();
  renderRail();
  renderTabs();
  renderCats();
  renderSection();
  renderTopColors();
  paintSwatches();
  saveOpenView();
  paintBoardScroll();
  updateStoreMeter();
}

// A click on a step of the path goes back to that step's inside.
crumbsEl.addEventListener('click', (event) => {
  const step = event.target.closest('[data-crumb-step]');
  if (!step || !sectionView) return;
  const path = sectionPath.slice(0, Number(step.dataset.crumbStep) + 1);
  openSection(sectionKeyForPath(path), null, path);
});

function renderCrumbs() {
  if (sectionView) {
    const form = formFor(sectionView);
    const tab = form ? { label: form.name, color: form.color } : CATS.find((t) => t.key === sectionView);
    // The shelf, binder and folder above this list. Each one goes back to it.
    const chain = sectionPath.map((step, i) =>
      `<button type="button" class="crumb-up" data-crumb-step="${i}" title="Go to ${esc(step.name)}">${esc(step.name)}<span class="sep">/</span></button>`
    ).join('');
    crumbsEl.classList.remove('inside');
    crumbsEl.innerHTML = chain + `<span class="crumb-page"><span class="dot" style="background:${tab ? tab.color : '#ffd166'}"></span><b>${tab ? tab.label : 'Section'}</b></span>`;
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
  const putIn = $('putin');
  if (putIn) {
    const groups = activeNotes().filter((note) => note.class === 'index').length;
    putIn.hidden = count < 1 || !groups;
    putIn.textContent = count > 1 ? `Put ${count} in…` : 'Put in…';
  }
  $('back').hidden = indexStack.length === 0;
  // One switch in the top bar. On a list it reads Whiteboard. On the board it
  // reads Tiles and brings the last list back.
  const mode = $('mode-switch');
  if (mode) {
    const canvasMode = !sectionView;
    mode.textContent = canvasMode ? '☰ Tiles' : '▦ Whiteboard';
    mode.title = canvasMode
      ? (lastSection ? 'Back to the last list' : 'Open a list first')
      : 'Show the whiteboard';
    mode.disabled = canvasMode && !lastSection;
    mode.classList.toggle('on', !canvasMode);
    mode.setAttribute('aria-pressed', canvasMode ? 'false' : 'true');
    mode.setAttribute('aria-label', canvasMode ? 'Show the last list' : 'Show the whiteboard');
  }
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
// A card grows until its words fit. The roof is a tall window, not a small box:
// 26 lines needed 1218 of height, where 700 made a scroll bar.
const NOTE_MAX_H = 1400;

// Scrap paper is smaller than every other box, so it gets its own floor.
const SCRAP_MIN_W = 120;
const SCRAP_MIN_H = 36;

function minBox(el) {
  const scrap = el && el.classList && el.classList.contains('loose-scrap');
  return scrap ? { w: SCRAP_MIN_W, h: SCRAP_MIN_H } : { w: NOTE_MIN_W, h: NOTE_MIN_H };
}

function fitElementSize(el, width, height) {
  const min = minBox(el);
  let w = Math.min(NOTE_MAX_W, Math.max(min.w, Math.round(width)));
  let h = Math.min(NOTE_MAX_H, Math.max(min.h, Math.round(height)));
  if (!el) return { w, h };

  for (let pass = 0; pass < 3; pass += 1) {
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
    if (text) {
      // The text scrolls inside the card. Grow the card by the hidden lines, so
      // the rows under the text keep their place and no line is cut off.
      const hidden = text.scrollHeight - text.clientHeight;
      if (hidden > 0) needH = Math.max(needH, h + hidden + 2);
      if (text.scrollWidth > text.clientWidth) needW = Math.max(needW, w + text.scrollWidth - text.clientWidth);
    }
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

// True when the words do not fit in the box as it is now drawn, so its words
// scroll inside it.
function boxScrolls(el) {
  const box = el && el.querySelector('.note-text');
  return Boolean(box && box.scrollHeight > box.clientHeight + 2);
}

function applySize() {
  const note = selected.size === 1 ? findActiveNote(sel) : null;
  if (!note) return;
  const w = Math.min(NOTE_MAX_W, Math.max(NOTE_MIN_W, Math.round(Number(sizeW.value) || note.w)));
  const h = Math.min(NOTE_MAX_H, Math.max(NOTE_MIN_H, Math.round(Number(sizeH.value) || note.h)));
  if (w === note.w && h === note.h && note.sized) return;
  const was = note.h;
  const wasW = note.w;
  const before = boardSnapshot();
  mark();
  note.w = w;
  note.h = h;
  delete note.sized;
  // A box that grows over a card moves that card down. A box that shrinks lets
  // the cards under it come back up, so the gap does not stay. A box that gets
  // wider moves the cards on its right sideways, so no card is covered.
  if (h > was + 2) pushCardsUnder(note);
  else if (h < was - 2) pullCardsUp(note, was - h);
  if (w > wasW + 2) pushCardsRight(note);
  const moved = cardsMovedSince(before, note.id);
  if (moved) rememberStretch(before);
  nameStep('Set the box size' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : ''));
  renderBoard();
  // The size is the person's choice only when the box is too short for its words.
  // Then the words scroll and the box keeps the size the person gave it. A box
  // that grows for its words keeps no mark; Fit and the next save fit it again.
  const tooShort = boxScrolls(canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`));
  note.sized = tooShort ? true : undefined;
  persist();
  if (tooShort) renderBoard();
  selectNote(note.id);
  const where = h > was + 2 && w > wasW + 2 ? 'moved.' : h > was + 2 ? 'moved down.' : h < was - 2 ? 'moved up.' : w > wasW + 2 ? 'moved sideways.' : 'moved.';
  const down = moved ? (moved === 1 ? ' 1 card ' : ` ${moved} cards `) + where : '';
  toast((tooShort ? 'Box size set. The words scroll inside it.' : 'Box size set.') + down);
}

// `Fit` drops the size the person set and makes the box as small as its words
// allow, and the cards it covered move down or come back up.
function fitSize() {
  const note = selected.size === 1 ? findActiveNote(sel) : null;
  if (!note) return;
  const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
  const was = note.h;
  const wasW = note.w;
  const before = boardSnapshot();
  // The width in the panel is the width to fit at: a wider box may need less
  // height. With the width left as it is, the box keeps its width.
  const wantW = Math.min(NOTE_MAX_W, Math.max(NOTE_MIN_W, Math.round(Number(sizeW.value) || note.w)));
  mark();
  delete note.sized;
  // Fit may make a box smaller too: it grows from the smallest box, not from
  // the size the person set.
  const fitted = el ? fitElementSize(el, wantW, minBox(el).h) : { w: wantW, h: note.h };
  note.w = fitted.w;
  note.h = fitted.h;
  if (fitted.h > was + 2) pushCardsUnder(note);
  else if (fitted.h < was - 2) pullCardsUp(note, was - fitted.h);
  if (fitted.w > wasW + 2) pushCardsRight(note);
  const moved = cardsMovedSince(before, note.id);
  if (moved) rememberStretch(before);
  nameStep('Fit the box' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : ''));
  persist();
  renderBoard();
  selectNote(note.id);
  const way = fitted.h > was + 2 && fitted.w > wasW + 2 ? 'sideways' : fitted.h > was + 2 ? 'down' : fitted.h < was - 2 ? 'up' : fitted.w > wasW + 2 ? 'sideways' : 'in place';
  toast('Box fitted to its words.' + (moved ? (moved === 1 ? ' 1 card moved ' : ` ${moved} cards moved `) + way + '.' : ''));
}

// `Fit every card` does the same to every card on the board, as one step, so
// one Ctrl+Z puts every size back.
function fitEveryCard() {
  const notes = shownNotes().slice().sort((a, b) => a.y - b.y);
  if (!notes.length) {
    toast('This board has no cards to fit.');
    return;
  }
  const before = boardSnapshot(notes);
  mark();
  let fittedCount = 0;
  for (const note of notes) {
    const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
    if (!el) continue;
    const fitted = fitElementSize(el, note.w, minBox(el).h);
    if (fitted.w !== note.w || fitted.h !== note.h) fittedCount += 1;
    const was = note.h;
    const wasW = note.w;
    note.w = fitted.w;
    note.h = fitted.h;
    delete note.sized;
    // A card that shrinks lets the cards under it come back up. A card that
    // gets wider moves the cards on its right sideways.
    if (fitted.h > was + 2) pushCardsUnder(note);
    else if (fitted.h < was - 2) pullCardsUp(note, was - fitted.h);
    if (fitted.w > wasW + 2) pushCardsRight(note);
  }
  // Count each card that moved once, not each time a fit moved it.
  const moved = cardsMovedSince(before);
  if (moved) rememberStretch(before);
  nameStep('Fit every card' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : ''));
  persist();
  renderBoard();
  const fitText = fittedCount ? (fittedCount === 1 ? '1 card fitted' : fittedCount + ' cards fitted') : 'Every card already fits';
  toast(fitText + '.' + (moved ? (moved === 1 ? ' 1 card moved.' : ` ${moved} cards moved.`) : ''));
}

// Split the cards into columns. Two cards share a column when they lie over
// one another by most of the narrower card.
function boardColumns(notes) {
  const cols = [];
  for (const note of notes.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const col = cols.find((list) => list.some((o) => {
      const over = Math.min(o.x + o.w, note.x + note.w) - Math.max(o.x, note.x);
      return over >= Math.min(o.w, note.w) * 0.6;
    }));
    if (col) col.push(note);
    else cols.push([note]);
  }
  return cols;
}

function stackColumn(col, gap) {
  let bottom = null;
  for (const note of col) {
    if (bottom !== null && note.y !== bottom + gap) note.y = Math.round(bottom + gap);
    bottom = note.y + note.h;
  }
}

function tidyGapOf(gap) {
  const value = Number(gap);
  return TIDY_GAPS.includes(value) ? value : tidyGap;
}

// Tidy this board: cards in one column stack in one line with the chosen gap,
// in the order they had. Cards in other columns keep their place. One step, so
// one Ctrl+Z puts the board back.
function tidyBoard(gap = tidyGap) {
  if (sectionView) {
    toast('Open a board to tidy it.');
    return;
  }
  const notes = shownNotes();
  if (notes.length < 2) {
    toast('This board has nothing to tidy.');
    return;
  }
  const step = tidyGapOf(gap);
  mark();
  const before = boardSnapshot(notes);
  for (const col of boardColumns(notes)) stackColumn(col, step);
  const moved = cardsMovedSince(before);
  if (moved) rememberStretch(before);
  nameStep('Tidy the board' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : '') + `, ${step}px gaps`);
  persist();
  renderBoard();
  toast(moved
    ? (moved === 1 ? `Tidy. 1 card moved. ${step}px gaps.` : `Tidy. ${moved} cards moved. ${step}px gaps.`)
    : `The board is tidy now: ${step}px gaps.`);
}

// Tidy this column: only the column that holds this card, with the same gap.
function tidyColumn(onlyId = sel, gap = tidyGap) {
  if (sectionView) {
    toast('Open a board to tidy it.');
    return;
  }
  const note = findActiveNote(onlyId);
  if (!note) {
    toast('Pick a card in the column to tidy.');
    return;
  }
  const notes = shownNotes();
  const col = boardColumns(notes).find((list) => list.some((item) => item.id === note.id));
  if (!col || col.length < 2) {
    toast('That column needs two cards to tidy.');
    return;
  }
  const step = tidyGapOf(gap);
  mark();
  const before = boardSnapshot(notes);
  stackColumn(col, step);
  const moved = cardsMovedSince(before);
  if (moved) rememberStretch(before);
  nameStep('Tidy this column' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : '') + `, ${step}px gaps`);
  persist();
  renderBoard();
  toast(moved
    ? (moved === 1 ? `Tidy. 1 card moved in this column. ${step}px gaps.` : `Tidy. ${moved} cards moved in this column. ${step}px gaps.`)
    : `This column is tidy now: ${step}px gaps.`);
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

// A click on the bottom ladder also brings the same part of the library into
// view on the left, and marks it for a moment.
function openPathToActive() {
  if (active.kind !== 'page') return false;
  const hit = findPage(active.pageId);
  if (!hit) return false;
  let opened = false;
  const add = (key) => {
    if (expanded.has(key)) return;
    expanded.add(key);
    opened = true;
  };
  if (hit.notebook.binderId) add('binder:' + hit.notebook.binderId);
  add('nb:' + hit.notebook.id);
  add('sec:' + hit.section.id);
  if (opened) renderTree();
  return opened;
}

function treeSpotFor(cat) {
  const tree = treeEl;
  if (!tree) return null;
  const byText = (sel, word) => [...tree.querySelectorAll(sel)]
    .find((el) => new RegExp(word, 'i').test(el.textContent || ''));
  if (cat === 'shelves') return tree.querySelector('.group-head');
  if (cat === 'binders') return byText('.group-head', 'Binders');
  if (cat === 'folders') {
    return tree.querySelector('[data-toggle^="sec:"].open')
      || tree.querySelector('[data-toggle^="sec:"]')
      || tree.querySelector('[data-page-id].active');
  }
  if (cat === 'boards') {
    return tree.querySelector('[data-page-id].active') || tree.querySelector('[data-page-id]');
  }
  if (cat === 'groups') {
    return byText('[data-outline-section]', 'On this board') || tree.querySelector('[data-outline-section]');
  }
  if (cat === 'loose') return byText('[data-outline-section]', 'Loose ideas');
  if (cat === 'rest' || cat === 'resting') return byText('[data-outline-section]', 'Resting');
  return null;
}

function revealInTree(cat) {
  if (!treeEl) return;
  if (document.body.classList.contains('sidebar-closed')) openSidebar();
  if (cat === 'boards' || cat === 'folders' || cat === 'groups' || cat === 'loose') openPathToActive();
  const el = treeSpotFor(cat);
  if (!el) return;
  const box = treeEl.getBoundingClientRect();
  const row = el.getBoundingClientRect();
  const top = treeEl.scrollTop + (row.top - box.top) - treeEl.clientHeight * 0.25;
  treeEl.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  el.classList.add('tree-flash');
  clearTimeout(revealInTree.timer);
  revealInTree.timer = setTimeout(() => el.classList.remove('tree-flash'), 1500);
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

// The bottom bar is the ladder, from one idea up to the whole library.
// The bottom bar. Boards sits right after Workbench, because the boards are
// where the work starts. The rung number on each step still shows its size.
const CATS = ['workbench', 'boards', 'loose', 'groups', 'folders', 'binders', 'shelves', 'resting']
  .map((key) => LADDER.find((item) => item.key === key))
  .filter(Boolean);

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
  const items = CATS.map((cat) => {
    const on = sectionView === cat.key || (!sectionView && cat.key === 'boards');
    const rung = cat.rung ? `<span class="cat-rung" aria-hidden="true">${cat.rung}</span>` : '';
    const title = cat.rung ? `Rung ${cat.rung} of ${RUNGS}: ${cat.size}` : cat.size;
    return `<button class="cat" data-cat="${cat.key}" aria-pressed="${on}" style="--c:${cat.color}" title="${esc(title)}"><span class="tdot" aria-hidden="true"></span>${rung}${cat.label}</button>`;
  });
  // The board you are on, so a list and the whiteboard never feel lost apart.
  const board = activeInfo().title;
  catsEl.innerHTML = '<span class="cats-label">Ladder</span>' + items.join('');
  settleBar(catsEl);
  // The board you are on sits at the far right of the bar, outside the scroll.
  const boardId = active.kind === 'page' ? active.pageId : '';
  const code = boardId ? `<span class="cat-active-id" title="Board ID ${esc(boardId)}">${shortCode(boardId)}</span>` : '';
  const activeEl = $('cats-active');
  if (activeEl) {
    activeEl.hidden = false;
    activeEl.title = 'The board you are on';
    activeEl.innerHTML = `<span class="cat-active-label">Active</span><b>${esc(board)}</b>${code}`;
  }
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

function openSection(key, focusId = null, path = []) {
  sectionView = key;
  lastSection = key;
  sectionPath = Array.isArray(path) ? path.slice() : [];
  // The bookshelf view belongs to the Shelves step. Other steps use the grid.
  if (key !== 'shelves' && sectionMode === 'bookshelf') sectionMode = 'board';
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
  // Picking belongs to the Boards holder only. A board that is gone drops out.
  if (sectionView !== 'boards' && (boardPick || boardSel.size)) {
    boardPick = false;
    boardSel.clear();
  }
  for (const id of [...boardSel]) if (!findPage(id)) boardSel.delete(id);
  if (!on) {
    sectionViewEl.hidden = true;
    sectionViewEl.replaceChildren();
    return;
  }
  const form = formFor(sectionView);
  const tab = form ? { label: form.name, color: form.color } : CATS.find((t) => t.key === sectionView) || { label: 'Section', color: '#ffd166' };
  const cards = form ? formCards(form) : sectionCards(sectionView);
  const boardCount = sectionView === 'boards' ? allPages().length : 0;
  const plainCount = form
    ? `Form ${form.n} of 11 · ${form.status}`
    : sectionView === 'workbench'
      ? '11 forms · whole workbench'
      : sectionView === 'boards'
        ? plural(boardCount, 'board')
        : cards.length === 1 ? '1 entry' : `${cards.length} entries`;
  // A rung names its place in the ladder, so the size of the work is clear.
  const rung = rungText(sectionView);
  const count = rung ? `${rung} · ${plainCount}` : plainCount;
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
        ${sectionView === 'boards' ? `<button type="button" class="section-pick${boardPick ? ' on' : ''}" data-board-pick-mode="1" aria-pressed="${boardPick}">${boardPick ? 'Picking' : 'Select'}</button>` : ''}
        <div class="view-switch" role="group" aria-label="View">
          <button type="button" class="whiteboard-mode" data-view-mode="whiteboard" title="Show these cards on the whiteboard">Whiteboard</button>
          <button type="button" data-view-mode="board" class="${sectionMode === 'board' ? 'on' : ''}" aria-pressed="${sectionMode === 'board'}">Board</button>
          <button type="button" data-view-mode="list" class="${sectionMode === 'list' ? 'on' : ''}" aria-pressed="${sectionMode === 'list'}">List</button>
          <button type="button" data-view-mode="explorer" class="${sectionMode === 'explorer' ? 'on' : ''}" aria-pressed="${sectionMode === 'explorer'}">Explorer</button>
          <button type="button" data-view-mode="sheet" class="${sectionMode === 'sheet' ? 'on' : ''}" aria-pressed="${sectionMode === 'sheet'}">Sheet</button>
          <button type="button" data-view-mode="tree" class="${sectionMode === 'tree' ? 'on' : ''}" aria-pressed="${sectionMode === 'tree'}">Tree</button>
          <button type="button" data-view-mode="pie" class="${sectionMode === 'pie' ? 'on' : ''}" aria-pressed="${sectionMode === 'pie'}">Pie</button>
          <button type="button" data-view-mode="calendar" class="${sectionMode === 'calendar' ? 'on' : ''}" aria-pressed="${sectionMode === 'calendar'}">Calendar</button>
          ${sectionView === 'shelves' ? `<button type="button" data-view-mode="bookshelf" class="${sectionMode === 'bookshelf' ? 'on' : ''}" aria-pressed="${sectionMode === 'bookshelf'}">Bookshelf</button>` : ''}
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
  const scope = sectionPath.length ? sectionPath[sectionPath.length - 1] : null;
  const pickBar = sectionView === 'boards' && boardPick ? boardPickBarHtml() : '';
  sectionViewEl.innerHTML = head + (scope ? sectionScopeHtml(scope) : '') + pickBar + sectionBodyHtml(cards, gridClass, sectionEmpty(sectionView), sectionView === 'boards');
  applyFocusCard();
}

// The small flip on a group row in the List and Sheet views: the arrows turn
// the cards of the group, like the group card on the board.
function rowFlipHtml(flip, groupId, color) {
  if (!flip) return '';
  return `<span class="row-flip" style="--c:${color}"><button type="button" class="row-flip-btn" data-row-flip="${esc(flip.prev)}" data-row-group="${esc(groupId)}" title="The card before" aria-label="The card before">‹</button><span class="row-flip-face"><i title="${esc(flip.title)}">${esc(truncateTitle(flip.title))}</i><em>${flip.at + 1}/${flip.total}</em></span><button type="button" class="row-flip-btn" data-row-flip="${esc(flip.next)}" data-row-group="${esc(groupId)}" title="The next card" aria-label="The next card">›</button></span>`;
}

// The same work in three views: cards, a list, or a tree of kinds.
function sectionBodyHtml(cards, gridClass, emptyText, nested) {
  if (!cards.length) return `<p class="section-empty">${esc(emptyText)}</p>`;
  if (sectionMode === 'list') {
    return `<div class="section-list">
      <div class="section-list-head"><span>Kind</span><span>Name</span><span>Details</span></div>
      ${cards.map((card) => `
      <div class="section-row${boardSel.has(card.id) ? ' picked' : ''}" role="button" tabindex="0" data-card-kind="${card.kind}" data-card-id="${esc(card.id)}" style="--c:${card.color};--depth:${card.depth || 0};margin-left:${(card.depth || 0) * 18}px">
        <span class="row-kicker">${card.fold ? `<button type="button" class="row-fold" data-board-fold="${esc(card.fold)}" aria-label="${card.closed ? 'Open' : 'Close'} this board">${card.closed ? '▸' : '▾'}</button>` : ''}${esc(card.kicker)}</span>
        <b>${card.kind === 'board' ? boardPickBox(card.id) : ''}<span class="row-name">${esc(truncateTitle(card.title))}</span>${card.sub ? `<button type="button" class="row-sub" data-board-child="${esc(card.sub)}" title="Add a sub-board under this board">+ sub</button>` : ''}${rowFlipHtml(card.flip, card.id, card.color)}</b>
        <span class="row-meta">${esc(card.meta)}${cardMenuButton(card)}</span>
      </div>`).join('')}</div>`;
  }
  if (sectionMode === 'bookshelf' && sectionView === 'shelves') return bookshelfHtml();
  // Inside a shelf or a binder the head card is already on screen, so the list
  // shows the cards alone, with no group head above them.
  if (sectionMode === 'board' && !sectionPath.length && (sectionView === 'folders' || sectionView === 'binders')) {
    return groupedCardsHtml(cards, gridClass);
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
            <span class="row-code">${shortCode(card.id)}</span>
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
  if (card.kind === 'board') {
    // A board shows its parent board, not a card parent. The list gives depth.
    const page = findPage(card.id)?.page;
    const parent = page && page.parentId ? findPage(page.parentId)?.page : null;
    depth = Number(card.depth) || 0;
    parentName = parent ? truncateTitle(parent.name) : '';
  } else if (note && tree) {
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
    size: note ? note.w + '×' + note.h : '',
    flip: card.flip || null,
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
    <div class="sheet-head">${head('Name', 'name')}${head('Kind', 'kind')}${head('Stage', 'stageKey')}${head('Depth', 'depth')}<span>Parent</span>${head('Strings', 'strings')}<span>Size</span><span></span></div>
    ${rows.map((row) => `
      <div class="sheet-row${boardSel.has(row.id) ? ' picked' : ''}" role="button" tabindex="0" data-card-kind="${esc(row.kind)}" data-card-id="${esc(row.id)}" style="--c:${row.color}">
        <span class="sheet-name">${row.kind === 'board' ? boardPickBox(row.id) : ''}<span>${esc(truncateTitle(row.name))}</span><span class="row-code">${shortCode(row.id)}</span>${rowFlipHtml(row.flip, row.id, row.color)}</span>
        <span class="sheet-kind" title="${esc(row.kicker)}">${esc(row.kind)}${row.subs ? ` · ${row.subs} sub` : ''}</span>
        <span class="sheet-stage"${row.stageKey ? ` style="--s:${STAGE_HEX[row.stageKey] || '#e6e2d8'}"` : ''}>${esc(row.stage || '\u2014')}</span>
        <span class="sheet-depth">${row.depth}</span>
        <span class="sheet-parent">${esc(row.parentName || '\u2014')}</span>
        <span class="sheet-strings">${row.strings}</span>
        ${row.size
          ? `<button type="button" class="sheet-size sheet-size-btn" data-open-size="${esc(row.id)}" title="Open the size panel for this card">${esc(row.size)}</button>`
          : '<span class="sheet-size">—</span>'}
        <span class="sheet-act">${row.kind === 'board' ? boardMenuButton(row.id) : ''}</span>
      </div>`).join('')}
  </div>`;
}

function calendarWhen(value) {
  const at = new Date(value || '');
  if (!Number.isFinite(at.getTime())) return '';
  return at.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' }) + ' ' +
    at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

// Activity and date lines on the board. Each item keeps the time it happened,
// so the calendar can show when a card or string was added, changed or deleted.
function calendarEvents(cards) {
  const out = [];
  for (const note of activeNotes()) {
    if (note.createdAt) out.push({ at: note.createdAt, type: 'added', label: 'Added', title: displayTitle(note), noteId: note.id, color: colorHex(note.color) });
    if (note.updatedAt && note.updatedAt !== note.createdAt) out.push({ at: note.updatedAt, type: 'changed', label: 'Changed', title: displayTitle(note), noteId: note.id, color: colorHex(note.color) });
  }
  for (const link of activeLinks()) {
    const title = 'String' + (link.no ? ' #' + link.no : '');
    if (link.createdAt) out.push({ at: link.createdAt, type: 'added', label: 'String added', title, noteId: link.from, color: '#c2410c' });
    if (link.updatedAt && link.updatedAt !== link.createdAt) out.push({ at: link.updatedAt, type: 'changed', label: 'String changed', title, noteId: link.from, color: '#c2410c' });
  }
  for (const card of cards) {
    const note = findActiveNote(card.id);
    if (!note || !note.doc) continue;
    for (const sec of note.doc.sections || []) {
      if (sec.kind !== 'date') continue;
      const iso = String(sec.text || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
      out.push({ at: iso + 'T00:00:00', type: 'date', label: 'Date', title: displayTitle(note), noteId: note.id, color: colorHex(note.color), dateOnly: formatDate(iso) });
    }
  }
  const board = activeBoard();
  for (const entry of (board && board.deleted) || []) {
    const what = entry.kind === 'string' ? 'String deleted' : 'Deleted';
    out.push({ at: entry.at, type: 'deleted', label: what, title: entry.label || 'Deleted item', color: '#94a3b8', deleted: true });
  }
  for (const ev of Array.isArray(data.activity) ? data.activity : []) {
    const what = ORG_DELETE_NAME[ev.kind] || 'Item';
    out.push({
      at: ev.at,
      type: ev.action === 'restored' ? 'restored' : 'deleted',
      label: what + (ev.action === 'restored' ? ' restored' : ' deleted'),
      title: ev.name || what,
      libId: ev.id,
      libKind: ev.kind,
      libAction: ev.action,
      libItemId: ev.itemId || '',
      libEntryId: ev.entryId || '',
      color: ev.action === 'restored' ? '#2f9e44' : '#94a3b8',
    });
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

function openCalendarLibraryHit(logId) {
  const ev = (Array.isArray(data.activity) ? data.activity : []).find((item) => item.id === logId);
  if (!ev) {
    toast('That library entry is no longer recorded.');
    return;
  }
  const what = ORG_DELETE_NAME[ev.kind] || 'Item';
  const name = '“' + (ev.name || 'Untitled') + '”';
  if (ev.action === 'deleted') {
    const list = Array.isArray(data.deleted) ? data.deleted : [];
    const entry = list.find((item) => item.id === ev.entryId)
      || list.find((item) => item.kind === ev.kind && item.item && item.item.id === ev.itemId);
    if (entry) propsOrgDeletedEntry(entry.id);
    else toast(what + ' ' + name + ' is not in the Deleted list now.');
    return;
  }
  const live = ev.kind === 'board' ? Boolean(findPage(ev.itemId)) : Boolean(orgEntity(ev.kind, ev.itemId));
  if (live) openProperties({ kind: ev.kind, id: ev.itemId });
  else toast(what + ' ' + name + ' is not in the library now.');
}

function calendarHtml(cards) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysIn = new Date(year, month + 1, 0).getDate();
  const dates = calendarEvents(cards);
  const byDay = new Map();
  for (const item of dates) {
    const at = new Date(item.at);
    if (!Number.isFinite(at.getTime())) continue;
    if (at.getFullYear() !== year || at.getMonth() !== month) continue;
    if (!byDay.has(at.getDate())) byDay.set(at.getDate(), []);
    byDay.get(at.getDate()).push(item);
  }
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push('<button type="button" class="cal-day blank" disabled></button>');
  for (let day = 1; day <= daysIn; day += 1) {
    const hits = byDay.get(day) || [];
    const cls = 'cal-day' + (hits.length ? ' has' : '') + (day === today.getDate() ? ' today' : '');
    const title = hits.map((item) => item.label + ' · ' + truncateTitle(item.title)).join(', ');
    const firstHit = hits[0];
    const attr = firstHit
      ? firstHit.libId
        ? ` data-cal-lib="${esc(firstHit.libId)}"`
        : !firstHit.deleted && firstHit.noteId
          ? ` data-cal-open="${esc(firstHit.noteId)}"`
          : ' data-cal-props="1"'
      : '';
    cells.push(`<button type="button" class="${cls}"${attr} title="${esc(title)}"><b>${day}</b>${hits.length ? '<span class="cal-dot"></span>' : ''}</button>`);
  }
  while (cells.length % 7) cells.push('<button type="button" class="cal-day blank" disabled></button>');
  const monthName = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => `<span>${day}</span>`).join('');
  const list = dates.map((item) => {
    const attr = item.libId ? ` data-cal-lib="${esc(item.libId)}"` : item.deleted ? ' data-cal-props="1"' : ` data-cal-open="${esc(item.noteId)}"`;
    const when = item.dateOnly || calendarWhen(item.at);
    const title = truncateTitle(item.title);
    return `
    <button type="button" class="cal-row"${attr} style="--c:${item.color}">
      <span class="cal-when">${esc(when)}</span>
      <span class="cal-what"><b>${esc(item.label)}</b> · ${esc(title)}</span>
    </button>`;
  }).join('');
  const libCount = dates.filter((item) => item.libId).length;
  const headText = dates.length
    ? `${dates.length} ${dates.length === 1 ? 'entry' : 'entries'}${libCount ? ' · board and library' : ' on this board'}`
    : 'No activity or date lines yet.';
  return `<div class="cal-wrap">
    <div class="cal-head"><b>${esc(monthName)}</b><span>${esc(headText)}</span></div>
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
    pageId: entry.pageId || null,
    board: entry.source || 'Inbox',
    place: placeOf(entry.pageId),
    kicker: `Captured ${capture.type}${entry.source ? ` · ${entry.source}` : ''}`,
    meta: [`Form: ${capture.form}`, `Sub: ${note.subcategory || 'General'}`, capture.linkLabel ? `Linked to ${capture.linkLabel}` : '', note.info ? `Info: ${truncateTitle(note.info)}` : ''].filter(Boolean).join(' · '),
    color: NOTE_HEX[note.color] || '#ffd166',
  };
}

function allCaptureNotes() {
  const out = [];
  for (const { page } of allPages()) {
    for (const note of page.notes) if (note.class === 'note' && note.capture) out.push({ note, source: page.name, pageId: page.id });
  }
  for (const note of data.inbox.notes) if (note.class === 'note' && note.capture) out.push({ note, source: 'Inbox', pageId: null });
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

// The board tree for this work. The tree itself lives in boards.js.
function boardTree() {
  return boardTreeOf(allPages(), boardClosed);
}

function boardHere() {
  return active.kind === 'page' ? active.pageId : null;
}

// Where the card is used: its group, the cards it is strung to, and a link it
// carries. A card used nowhere reads "Loose".
function usageOf(noteId) {
  const hit = findNoteEverywhere(noteId);
  if (!hit) return '';
  const note = hit.note;
  const notes = hit.page ? hit.page.notes : data.inbox.notes;
  const links = hit.page ? hit.page.links || [] : data.inbox.links || [];
  const parts = [];
  if (note.parentId) {
    const holder = notes.find((n) => n.id === note.parentId);
    if (holder) parts.push('Group “' + displayTitle(holder) + '”');
  }
  const wired = links
    .filter((link) => link.from === noteId || link.to === noteId)
    .map((link) => notes.find((n) => n.id === (link.from === noteId ? link.to : link.from)))
    .filter(Boolean)
    .map((n) => displayTitle(n));
  if (wired.length) {
    parts.push((wired.length === 1 ? 'String to ' : 'Strings to ') + wired.slice(0, 2).join(', ') + (wired.length > 2 ? ' +' + (wired.length - 2) : ''));
  }
  if (note.capture && note.capture.linkLabel) parts.push('Link ' + note.capture.linkLabel);
  return parts.join(' · ') || 'Loose';
}

// Where a board sits: shelf, binder, folder, board. A card shows this line so
// the same card is easy to find again on the whiteboard.
function placeOf(pageId) {
  const hit = pageId ? findPage(pageId) : null;
  if (!hit) return '';
  const binder = hit.notebook.binderId ? data.binders.find((b) => b.id === hit.notebook.binderId) : null;
  const parts = [];
  if (binder) parts.push(binder.name);
  parts.push(hit.notebook.name, hit.section.name, hit.page.name);
  return parts.join(' › ');
}

function sectionCards(key) {
  const scope = sectionPath.length ? sectionPath[sectionPath.length - 1] : null;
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
        color: b.color || '#ffd166',
        note: b.note || '',
      };
    });
  }
  if (key === 'binders') {
    const list = scope && scope.kind === 'shelf'
      ? data.notebooks.filter((nb) => nb.binderId === scope.id)
      : data.notebooks;
    return list.map((nb) => {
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
      if (scope && scope.kind === 'binder' && nb.id !== scope.id) continue;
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
    // branch, but the fold state and the count stay the same. Inside a folder,
    // the list holds that folder's boards and their sub-boards only.
    let treeRows = boardRows(allPages(), data.binders, boardClosed);
    if (scope && scope.kind === 'folder') {
      const rootIds = new Set(allPages().filter((entry) => entry.section.id === scope.id).map((entry) => entry.page.id));
      const insideScope = (row) => {
        let page = row.page;
        const seen = new Set();
        while (page) {
          if (seen.has(page.id)) return false;
          seen.add(page.id);
          if (rootIds.has(page.id)) return true;
          const parent = page.parentId ? findPage(page.parentId) : null;
          page = parent ? parent.page : null;
        }
        return false;
      };
      treeRows = treeRows.filter(insideScope);
    }
    const rows = treeRows.map((row) => {
      const ideas = row.page.notes.filter((n) => n.class === 'note').length;
      return {
        kind: 'board',
        id: row.page.id,
        place: placeOf(row.page.id),
        title: row.page.name,
        kicker: [row.binder && row.binder.name, row.notebook.name, row.section.name].filter(Boolean).join(' / '),
        meta: [plural(ideas, 'idea'), row.subs ? plural(row.subs, 'sub-board') : ''].filter(Boolean).join(' · '),
        color: '#8ad07a',
        subs: row.subs,
        depth: row.depth,
        fold: row.subs ? row.page.id : null,
        closed: row.closed,
        sub: row.page.id,
      };
    });
    return scope && scope.kind === 'folder' ? rows : [inbox, ...rows];
  }
  if (key === 'groups') {
    const info = activeInfo();
    return activeNotes()
      .filter((n) => n.class === 'index')
      .map((g) => {
        // The cards inside a group, in the order the board shows them.
        const kept = Array.isArray(g.order) ? g.order : null;
        const rank = (id) => (kept ? kept.indexOf(id) : -1);
        const kids = activeNotes()
          .filter((n) => n.parentId === g.id)
          .sort((a, b) => {
            const ra = rank(a.id);
            const rb = rank(b.id);
            if (ra !== rb) return (ra < 0 ? Infinity : ra) - (rb < 0 ? Infinity : rb);
            return a.y - b.y || a.x - b.x;
          });
        const stack = kids.length ? stackCard(g.id, kids) : null;
        const parent = g.parentId ? findActiveNote(g.parentId) : null;
        return {
          kind: 'group',
          id: g.id,
          pageId: boardHere(),
          board: info.title,
          place: placeOf(boardHere()),
          title: displayTitle(g),
          kicker: parent ? `Inside ${displayTitle(parent)}` : info.title,
          meta: [g.subcategory || 'General', plural(kids.length, 'idea')].filter(Boolean).join(' · '),
          color: '#f4a7b9',
          // A group row turns its cards in the List view, like the group card.
          flip: stack ? {
            at: stack.at,
            total: stack.total,
            title: displayTitle(stack.kid) || String(stack.kid.text || '').slice(0, 40),
            prev: kids[(stack.at - 1 + kids.length) % kids.length].id,
            next: kids[(stack.at + 1) % kids.length].id,
          } : null,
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
        pageId: boardHere(),
        board: info.title,
        place: placeOf(boardHere()),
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
        pageId: boardHere(),
        board: activeInfo().title,
        place: placeOf(boardHere()),
        title: displayTitle(n),
        kicker: n.class === 'index' ? 'Group' : 'Idea',
        meta: [n.subcategory || 'General', 'Resting · click to resume'].filter(Boolean).join(' · '),
        color: '#9aa0aa',
      }));
  }
  return [];
}

// One menu for every board action, and one box to pick a board for a group
// action. Both show on the board card, the list row and the sheet row.
function boardMenuButton(id) {
  return `<button type="button" class="card-menu" draggable="false" data-board-menu="${esc(id)}" aria-label="Board menu" title="Board menu">⋯</button>`;
}

// A folder, a binder and a shelf carry the same menu as a board, so the higher
// rungs can be organized too.
function orgMenuButton(card) {
  if (card.kind !== 'shelf' && card.kind !== 'binder' && card.kind !== 'folder') return '';
  return `<button type="button" class="card-menu" draggable="false" data-org-menu="${esc(card.id)}" data-org-kind="${card.kind}" aria-label="Organize this ${card.kind}" title="Organize">⋯</button>`;
}

function cardMenuButton(card) {
  return card.kind === 'board' ? boardMenuButton(card.id) : orgMenuButton(card);
}

function boardPickBox(id) {
  if (!boardPick) return '';
  return `<input type="checkbox" class="board-pick" data-board-pick="${esc(id)}"${boardSel.has(id) ? ' checked' : ''} aria-label="Pick this board" />`;
}

function toggleBoardPick(id) {
  if (!findPage(id)) return;
  if (boardSel.has(id)) boardSel.delete(id);
  else boardSel.add(id);
  renderSection();
  sectionViewEl.querySelector(`[data-board-pick="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

function boardPickBarHtml() {
  const n = boardSel.size;
  return `<div class="board-pick-bar" role="group" aria-label="Picked boards">
    <span>${n ? plural(n, 'board') + ' picked' : 'Click a board to pick it.'}</span>
    <button type="button" data-board-pick-move${n ? '' : ' disabled'}>Move under…</button>
    <button type="button" data-board-pick-del${n ? '' : ' disabled'}>Delete</button>
    <button type="button" data-board-pick-end>Done</button>
  </div>`;
}

function sectionCardHtml(card) {
  const fold = card.fold
    ? `<button type="button" class="card-fold" draggable="false" data-board-fold="${esc(card.fold)}" aria-label="${card.closed ? 'Open' : 'Close'} this board">${card.closed ? '▸' : '▾'}</button>`
    : '';
  const sub = card.sub
    ? `<button type="button" class="row-sub" draggable="false" data-board-child="${esc(card.sub)}" title="Add a sub-board under this board">+ sub</button>`
    : '';
  const menu = cardMenuButton(card);
  const pick = card.kind === 'board' ? boardPickBox(card.id) : '';
  // A board, a folder and a binder move by drag. A shelf is a target only.
  const drag = card.kind === 'board' || card.kind === 'folder' || card.kind === 'binder' ? ' draggable="true"' : '';
  const picked = card.kind === 'board' && boardSel.has(card.id) ? ' picked' : '';
  const note = card.note ? `<span class="shelf-note">${esc(card.note)}</span>` : '';
  // A shelf, a binder and a folder open the step below, so the card says so.
  const hint = card.kind === 'shelf' ? 'Open this shelf to see its binders'
    : card.kind === 'binder' ? 'Open this binder to see its folders'
      : card.kind === 'folder' ? 'Open this folder to see its boards' : '';
  // The shelf, binder, folder and board of the card. A card that sits on
  // another board also opens that board in one click.
  const here = active.kind === 'page' ? active.pageId : active.kind === 'inbox' ? 'inbox' : null;
  const elsewhere = card.pageId && card.pageId !== here;
  let place = '';
  if (card.place) {
    place = elsewhere
      ? `<button type="button" class="card-place card-go" draggable="false" data-card-board="${esc(card.pageId)}" title="Go to the board that holds this card">↗ <b>Located in</b> ${esc(card.place)}</button>`
      : `<span class="card-place"><b>Located in</b> ${esc(card.place)}</span>`;
  }
  // A card tile also says where the card is used, even when that is nowhere.
  const usable = card.kind === 'capture' || card.kind === 'loose' || card.kind === 'group' || card.kind === 'resting';
  const used = usable ? usageOf(card.id) : '';
  return `<div class="section-card${picked}" role="button" tabindex="0"${drag}${hint ? ` title="${hint}"` : ''} data-card-kind="${card.kind}" data-card-id="${esc(card.id)}" style="--c:${card.color}">
    <span class="kicker">${fold}${esc(card.kicker)}<span class="card-code" title="ID ${esc(shortCode(card.id))}">${shortCode(card.id)}</span>${sub}${menu}</span>
    <b>${pick}${esc(truncateTitle(card.title))}</b>
    ${note}
    <span class="meta">${esc(card.meta)}</span>
    ${place}
    ${used ? `<span class="card-place card-used"><b>Used in</b> ${esc(used)}</span>` : ''}
  </div>`;
}

// A folder sits under its binder, and a binder under its shelf, so a drag has
// its target in the same view.
function groupedCardsHtml(cards, gridClass) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const scope = sectionPath.length ? sectionPath[sectionPath.length - 1] : null;
  const groups = [];
  if (sectionView === 'folders') {
    for (const nb of data.notebooks) {
      if (scope && scope.kind === 'binder' && nb.id !== scope.id) continue;
      const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
      groups.push({
        head: {
          kind: 'binder',
          id: nb.id,
          title: nb.name,
          kicker: shelf ? 'Binder · ' + shelf.name : 'Binder · No shelf',
          meta: plural(nb.sections.length, 'folder'),
          color: '#ef6f6c',
        },
        cards: nb.sections.map((sec) => byId.get(sec.id)).filter(Boolean),
      });
    }
  } else {
    for (const shelf of data.binders) {
      if (scope && scope.kind === 'shelf' && shelf.id !== scope.id) continue;
      const binders = data.notebooks.filter((nb) => nb.binderId === shelf.id);
      groups.push({
        head: {
          kind: 'shelf',
          id: shelf.id,
          title: shelf.name,
          kicker: 'Shelf',
          meta: plural(binders.length, 'binder'),
          color: shelf.color || '#ffd166',
          note: shelf.note || '',
        },
        cards: binders.map((nb) => byId.get(nb.id)).filter(Boolean),
      });
    }
    if (!scope) {
      const loose = data.notebooks.filter((nb) => !nb.binderId).map((nb) => byId.get(nb.id)).filter(Boolean);
      if (loose.length) groups.push({ head: null, cards: loose });
    }
  }
  return `<div class="card-groups">${groups.map(({ head, cards: list }) => `
    <section class="card-group">
      ${head ? sectionCardHtml(head) : '<p class="card-group-note">No shelf</p>'}
      ${list.length
        ? `<div class="card-group-body">${list.map(sectionCardHtml).join('')}</div>`
        : `<p class="card-group-note">No ${sectionView === 'folders' ? 'folder' : 'binder'} here yet.</p>`}
    </section>`).join('')}</div>`;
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

// The way up from a scoped list. The button names the step above, or the whole
// level when there is no step above.
function sectionScopeHtml(scope) {
  const up = sectionPath.length > 1 ? sectionPath[sectionPath.length - 2] : null;
  const label = up ? up.name : scope.kind === 'shelf' ? 'All shelves' : scope.kind === 'binder' ? 'All binders' : 'All folders';
  return `<div class="section-scope">
    <button type="button" class="section-up" data-section-up="1">\u2190 ${esc(label)}</button>
    <span class="section-in">Inside <b>${esc(scope.name)}</b> \u00b7 ${esc(scope.kind)}</span>
  </div>`;
}

function sectionBlurb(key) {
  if (key === 'workbench') return 'The whole library: every shelf, binder, folder, board and card.';
  if (key === 'shelves') return 'The top rung. A shelf holds binders, like a row on a real bookshelf.';
  if (key === 'binders') return 'A binder groups folders.';
  if (key === 'folders') return 'A folder holds boards.';
  if (key === 'boards') return 'One page and its cards.';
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
  if (kind === 'shelf' || kind === 'binder' || kind === 'folder') {
    openInside(kind, id);
  }
}

// The chain from the shelf down to a folder, as the person clicks it. A binder
// carries its shelf, and a folder carries its binder and its shelf.
function scopePathFor(kind, id) {
  if (kind === 'shelf') {
    const shelf = data.binders.find((b) => b.id === id);
    return shelf ? { key: 'binders', path: [{ kind: 'shelf', id: shelf.id, name: shelf.name }] } : null;
  }
  if (kind === 'binder') {
    const nb = data.notebooks.find((n) => n.id === id);
    if (!nb) return null;
    const path = [];
    const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
    if (shelf) path.push({ kind: 'shelf', id: shelf.id, name: shelf.name });
    path.push({ kind: 'binder', id: nb.id, name: nb.name });
    return { key: 'folders', path };
  }
  if (kind === 'folder') {
    for (const nb of data.notebooks) {
      const sec = nb.sections.find((s) => s.id === id);
      if (!sec) continue;
      const path = [];
      const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
      if (shelf) path.push({ kind: 'shelf', id: shelf.id, name: shelf.name });
      path.push({ kind: 'binder', id: nb.id, name: nb.name }, { kind: 'folder', id: sec.id, name: sec.name });
      return { key: 'boards', path };
    }
  }
  return null;
}

// The list that holds the inside of the last step of a path.
function sectionKeyForPath(path) {
  const last = path[path.length - 1];
  if (!last) return 'shelves';
  if (last.kind === 'shelf') return 'binders';
  if (last.kind === 'binder') return 'folders';
  return 'boards';
}

// One click goes inside a shelf, a binder or a folder. The list shows the next
// step down, and the head and the top bar show the way back up.
function openInside(kind, id) {
  const next = scopePathFor(kind, id);
  if (!next) {
    toast(`This ${kind} is gone.`);
    return;
  }
  openSection(next.key, null, next.path);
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

// Click a size in the Sheet: come back to the board with that card picked and
// its size panel open, ready for a new width or height.
function openSizeForCard(id) {
  const note = findActiveNote(id);
  if (!note) {
    toast('That card is not on this board now.');
    return;
  }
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
  renderSizePanel();
  requestAnimationFrame(() => {
    if (sizeW && !sizePanel.hidden) {
      sizeW.focus({ preventScroll: true });
      sizeW.select();
    }
  });
  toast('Size panel open for #' + cardNumber(note) + '.');
}

let seeDialog = null;
let seeFor = null;
const SEE_BOOK_KEY = 'syncraft.see-book.v1';
// The card that sits on top of each group card. A turn of the stack is a small
// UI mark, not a change to the work: it takes no undo step and moves no card.
const STACK_KEY = 'syncraft.stacks.v1';
let stackPicks = {};
try { stackPicks = JSON.parse(localStorage.getItem(STACK_KEY) || '{}') || {}; } catch (error) { stackPicks = {}; }

function saveStackPicks() {
  try { localStorage.setItem(STACK_KEY, JSON.stringify(stackPicks)); } catch (error) { /* a full store forgets it */ }
}

// The card on the top of a group card, from the cards inside it in their order.
function stackCard(groupId, kids) {
  if (!kids || !kids.length) return null;
  let at = kids.findIndex((kid) => kid.id === stackPicks[groupId]);
  if (at < 0) at = 0;
  return { at, kid: kids[at], total: kids.length };
}

// Turn the stack of a group card to the card the button holds.
function turnGroupStack(groupId, cardId) {
  if (!cardId) return;
  stackPicks[groupId] = cardId;
  saveStackPicks();
  renderBoard();
}

// The books that hold a group. One of them can be the target of a See also line.
function seeBooks() {
  return data.notebooks.filter((book) => book.sections
    .some((section) => section.pages.some((page) => (page.notes || []).some((n) => n.class === 'index'))));
}

function fillSeeGroups(bookName) {
  if (!seeDialog) return;
  const select = seeDialog.querySelector('#see-group');
  select.textContent = '';
  const book = seeBooks().find((item) => item.name === bookName);
  if (!book) return;
  for (const section of book.sections) {
    for (const page of section.pages) {
      for (const note of page.notes || []) {
        if (note.class !== 'index') continue;
        const option = document.createElement('option');
        option.value = note.title;
        option.textContent = page.name === book.name ? note.title : page.name + ' › ' + note.title;
        select.append(option);
      }
    }
  }
}

// Two choices, one line on the card: book, then group. A click on the line opens
// that page and that group, so two subjects join without a copy.
function openSeeDialog(noteId) {
  const note = findActiveNote(noteId);
  if (!note) return;
  const books = seeBooks();
  if (books.length < 2) {
    toast('Make a second book with a group first.');
    return;
  }
  if (!seeDialog) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog note-source-dialog';
    dialog.innerHTML = `
      <div class="ai-form">
        <div class="ai-head"><b>Point at another book</b><button type="button" class="btn" id="see-close">Close</button></div>
        <p class="ai-note">The card ends with a button. A click opens that book and that group.</p>
        <div class="ai-row"><span>Book</span><select id="see-book"></select></div>
        <div class="ai-row"><span>Group</span><select id="see-group"></select></div>
        <div class="ai-actions">
          <button type="button" class="btn" id="see-take-off">Take it off</button>
          <button type="button" class="btn primary" id="see-save">Add the button</button>
        </div>
      </div>
    `;
    document.body.append(dialog);
    seeDialog = dialog;
    dialog.querySelector('#see-close').addEventListener('click', () => dialog.close());
    dialog.querySelector('#see-book').addEventListener('change', (event) => fillSeeGroups(event.target.value));
    dialog.querySelector('#see-take-off').addEventListener('click', () => {
      const target = seeFor ? findActiveNote(seeFor) : null;
      if (target) {
        mark();
        target.text = String(target.text || '').replace(/(\n\s*)?See also:[^\n]*$/i, '').trimEnd();
        persist();
        renderAll();
        toast('The button is off this card.');
      }
      dialog.close();
    });
    dialog.querySelector('#see-save').addEventListener('click', () => {
      const book = dialog.querySelector('#see-book').value;
      const group = dialog.querySelector('#see-group').value;
      try {
        if (book) localStorage.setItem(SEE_BOOK_KEY, book);
      } catch (e) {
        /* a full store changes nothing here */
      }
      applySee(seeFor, book, group);
      dialog.close();
    });
  }
  seeFor = note.id;
  const here = active.kind === 'page' ? findPage(active.pageId) : null;
  const bookSelect = seeDialog.querySelector('#see-book');
  bookSelect.textContent = '';
  for (const book of books) {
    const option = document.createElement('option');
    option.value = book.name;
    option.textContent = book.name;
    bookSelect.append(option);
  }
  // The book you used last comes back, if it is still here.
  let last = '';
  try {
    last = localStorage.getItem(SEE_BOOK_KEY) || '';
  } catch (e) {
    last = '';
  }
  const away = books.find((book) => book.name === last)
    || books.find((book) => !here || !here.notebook || book.id !== here.notebook.id)
    || books[0];
  bookSelect.value = away.name;
  fillSeeGroups(away.name);
  seeDialog.showModal();
}

function applySee(noteId, book, group) {
  const note = findActiveNote(noteId);
  if (!note || !book || !group) return;
  mark();
  const body = String(note.text || '').replace(/(\n\s*)?See also:[^\n]*$/i, '').trimEnd();
  note.text = body + '\n\nSee also: ' + book + ' > ' + group;
  persist();
  renderAll();
  toast('The card points at ' + book + ' › ' + group + '.');
}

// A card that ends with `See also: Book > Group` carries a button. It opens the
// page of that book and the group on it, so the three subjects join by a click.
// The jump does its best when a name has changed. It takes a book by its name, or
// by a part of it, then a group, then a page, then the first page. Every step that
// falls short says what it did, so a broken link is never a dead button.
function openSeeAlso(bookName, groupName) {
  const book = String(bookName || '').trim().toLowerCase();
  const group = String(groupName || '').trim().toLowerCase();
  const books = data.notebooks;
  const named = (item) => String(item.name || '').trim().toLowerCase();
  let target = books.find((item) => named(item) === book)
    || books.find((item) => book && (named(item).includes(book) || book.includes(named(item))));
  if (!target) {
    toast('No book called ' + bookName + ' is here. Make the line again from the card menu.');
    return;
  }
  const pages = [];
  for (const section of target.sections) {
    for (const page of section.pages) pages.push(page);
  }
  if (!pages.length) {
    toast('The book ' + target.name + ' has no page yet.');
    return;
  }
  let pageHit = null;
  let groupHit = null;
  for (const page of pages) {
    const hit = (page.notes || []).find((n) => n.class === 'index' && String(n.title || '').trim().toLowerCase() === group);
    if (hit) {
      pageHit = page;
      groupHit = hit;
      break;
    }
  }
  const loose = !pageHit;
  if (!pageHit) pageHit = pages.find((page) => String(page.name || '').trim().toLowerCase() === group) || null;
  if (!pageHit) pageHit = pages[0];
  selectPage(pageHit.id);
  if (!groupHit) {
    const place = pageHit.name === target.name ? target.name : target.name + ' › ' + pageHit.name;
    toast(loose ? 'Opened ' + place + '. The group ' + groupName + ' is gone.' : 'Opened ' + place + '.');
    return;
  }
  // The page draws once more after a page opens. The group step waits for that
  // draw, then opens the row in the outline, as a click does.
  setTimeout(() => {
    const row = document.querySelector('[data-outline-index="' + groupHit.id + '"]');
    if (row) row.click();
    else openNoteCard(groupHit.id);
  }, 150);
}

document.addEventListener('syncraft:see-also', (event) => {
  const detail = event.detail || {};
  openSeeAlso(detail.book, detail.group);
});

// A line of a contents card opens the group of that name on this board. The
// listener takes the event on the way down: the card stops it on the way up.
document.addEventListener('syncraft:toc', (event) => {
  const title = String((event.detail || {}).title || '').trim().toLowerCase();
  const hit = activeNotes().find((n) => n.class === 'index' && String(n.title || '').trim().toLowerCase() === title);
  if (!hit) {
    toast('No group on this board is called ' + title + '.');
    return;
  }
  openIndex(hit.id);
}, true);

// Study one card at a time: the title first, the words after a press, then the
// next card. It is for reading a chapter back to yourself.
let studyBox = null;
let studyList = [];
let studyAt = 0;
let studyShown = false;

function studyTargets() {
  return activeNotes().filter((n) => n.class !== 'index' && String(n.text || '').trim());
}

function paintStudy() {
  if (!studyBox) return;
  const note = studyList[studyAt] || null;
  studyBox.querySelector('#study-count').textContent = note ? 'Card ' + (studyAt + 1) + ' of ' + studyList.length : 'Study';
  studyBox.querySelector('#study-group').textContent = note ? String(note.subcategory || '') : '';
  studyBox.querySelector('#study-title').textContent = note ? String(note.title || '') : '';
  const body = studyBox.querySelector('#study-text');
  body.textContent = note && studyShown ? String(note.text || '') : '';
  studyBox.querySelector('#study-hint').textContent = note && !studyShown ? 'Say it in your own words, then press Show the words.' : '';
  studyBox.querySelector('#study-back').disabled = studyAt <= 0;
  studyBox.querySelector('#study-next').disabled = studyAt >= studyList.length - 1;
  studyBox.querySelector('#study-reveal').hidden = studyShown;
}

function openStudy() {
  const list = studyTargets();
  if (!list.length) {
    toast('This board has no card with words to study.');
    return;
  }
  if (!studyBox) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog study-dialog';
    dialog.innerHTML = `
      <div class="ai-form study-form">
        <div class="ai-head"><b id="study-count">Study</b><button type="button" class="btn" id="study-close">Close</button></div>
        <p class="ai-note" id="study-group"></p>
        <div class="study-card">
          <h3 id="study-title"></h3>
          <p id="study-text"></p>
          <p class="ai-note" id="study-hint"></p>
        </div>
        <div class="ai-actions">
          <button type="button" class="btn" id="study-back">Back</button>
          <button type="button" class="btn primary" id="study-reveal">Show the words</button>
          <button type="button" class="btn" id="study-next">Next</button>
        </div>
      </div>
    `;
    document.body.append(dialog);
    studyBox = dialog;
    dialog.querySelector('#study-close').addEventListener('click', () => dialog.close());
    dialog.querySelector('#study-back').addEventListener('click', () => { studyAt = Math.max(0, studyAt - 1); studyShown = false; paintStudy(); });
    dialog.querySelector('#study-next').addEventListener('click', () => { studyAt = Math.min(studyList.length - 1, studyAt + 1); studyShown = false; paintStudy(); });
    dialog.querySelector('#study-reveal').addEventListener('click', () => { studyShown = true; paintStudy(); });
    dialog.addEventListener('close', () => { studyList = []; });
  }
  studyList = list;
  studyAt = 0;
  studyShown = false;
  paintStudy();
  studyBox.showModal();
}

document.addEventListener('keydown', (event) => {
  if (!studyBox || !studyBox.open) return;
  const key = event.key;
  if (key === 'ArrowRight' || key === ' ') {
    event.preventDefault();
    if (studyAt < studyList.length - 1) { studyAt += 1; studyShown = false; paintStudy(); }
  } else if (key === 'ArrowLeft') {
    event.preventDefault();
    if (studyAt > 0) { studyAt -= 1; studyShown = false; paintStudy(); }
  } else if (key === 'r' || key === 'R') {
    event.preventDefault();
    studyShown = true;
    paintStudy();
  }
});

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

function openSearchWith(query) {
  if (!searchDialog.open) searchDialog.showModal();
  searchAllEl.value = query || '';
  renderSearchResults(searchAllEl.value);
  setTimeout(() => searchAllEl.focus(), 0);
}

function openSearch() {
  if (searchDialog.open) {
    searchAllEl.focus();
    return;
  }
  openSearchWith('');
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

// The sidebar search reads the whole library: every board and every card,
// with one click to open a hit.
function searchSnippet(note, q) {
  const raw = [note.title, note.text, note.info, ...(Array.isArray(note.tags) ? note.tags : [])]
    .filter(Boolean).join(' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const at = raw.toLowerCase().indexOf(q);
  if (at < 0) return '';
  const from = Math.max(0, at - 28);
  const to = Math.min(raw.length, at + q.length + 48);
  return (from > 0 ? '…' : '') + raw.slice(from, to) + (to < raw.length ? '…' : '');
}

function librarySearchResults(q) {
  const boards = [];
  for (const entry of allPages()) {
    if (!searchMatch(entry.page.name, q)) continue;
    boards.push({
      id: entry.page.id,
      name: entry.page.name,
      sub: Boolean(entry.page.parentId),
      path: placeOf(entry.page.id),
    });
  }
  const cards = [];
  const addNotes = (notes, where) => {
    for (const note of notes || []) {
      if (!searchMatch(searchNoteText(note), q)) continue;
      const title = displayTitle(note);
      cards.push({
        id: note.id,
        kind: note.class === 'index' ? 'group' : 'note',
        kindLabel: noteKindLabel(note),
        title,
        meta: where,
        snippet: searchMatch(title, q) ? '' : searchSnippet(note, q),
      });
    }
  };
  for (const entry of allPages()) addNotes(entry.page.notes, placeOf(entry.page.id));
  addNotes(data.inbox.notes, 'Inbox');
  return { boards, cards };
}

function librarySearchHtml(q) {
  const { boards, cards } = librarySearchResults(q);
  const total = boards.length + cards.length;
  if (!total) return `<p class="empty-hint">No cards or boards match “${esc(searchEl.value.trim())}”.</p>`;
  const head = (label, count) => `<div class="tree-search-head"><span>${label}</span><span>${count}</span></div>`;
  let html = '<div class="tree-search">';
  html += `<p class="tree-search-sum">${total} result${total === 1 ? '' : 's'} · ${plural(boards.length, 'board')} · ${plural(cards.length, 'card')}</p>`;
  if (boards.length) {
    html += head('Boards', boards.length);
    html += boards.slice(0, 12).map((hit) => `<button type="button" class="tree-hit" data-lib-hit="board" data-lib-id="${esc(hit.id)}">
      <span class="tree-hit-kind">${hit.sub ? 'Sub-board' : 'Board'}</span>
      <b>${searchMark(hit.name, q)}</b>
      <span class="tree-hit-meta">${esc(hit.path)}</span>
    </button>`).join('');
    if (boards.length > 12) html += `<p class="empty-hint">and ${boards.length - 12} more boards. Use Search all work.</p>`;
  }
  if (cards.length) {
    html += head('Cards', cards.length);
    html += cards.slice(0, 14).map((hit) => `<button type="button" class="tree-hit" data-lib-hit="${hit.kind}" data-lib-id="${esc(hit.id)}">
      <span class="tree-hit-kind">${esc(hit.kindLabel)}</span>
      <b>${searchMark(hit.title, q)}</b>
      <span class="tree-hit-meta">${esc(hit.meta)}</span>
      ${hit.snippet ? `<span class="tree-hit-meta">${searchMark(hit.snippet, q)}</span>` : ''}
    </button>`).join('');
    if (cards.length > 14) html += `<p class="empty-hint">and ${cards.length - 14} more cards. Use Search all work.</p>`;
  }
  html += `<button type="button" class="tree-search-more" data-lib-search-all="1">Search all work for “${esc(searchEl.value.trim())}”</button>`;
  return html + '</div>';
}

function openLibraryHit(kind, id) {
  if (kind === 'board') {
    selectPage(id);
  } else {
    const hit = findNoteEverywhere(id);
    if (!hit) {
      toast('That card is not in the library now.');
      return;
    }
    if (hit.page) selectPage(hit.page.id);
    else selectInbox();
    if (kind === 'group') openIndex(id);
    else openNoteCard(id);
  }
  searchEl.value = '';
  renderTree();
  if (sidebarIsFolded()) closeSidebar();
}

function renderTree() {
  const q = searchEl.value.trim().toLowerCase();
  if (q) {
    treeEl.innerHTML = librarySearchHtml(q);
    updateTreeTools();
    return;
  }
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
        <button data-act="props-binder" data-id="${esc(binder.id)}" title="Shelf properties" aria-label="Shelf properties">ⓘ</button>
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
  if (window.matchMedia('(min-width: 901px)').matches) {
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

// A crowded screen: the library sits over the work, so a press on the board, or
// a window that grows wider than the fold, puts it away again.
function sidebarIsFolded() {
  return window.matchMedia('(max-width: 900px)').matches;
}

stage.addEventListener(
  'pointerdown',
  () => {
    if (sidebarIsFolded() && sidebarEl.classList.contains('open')) closeSidebar();
  },
  true,
);

let sidebarFolded = sidebarIsFolded();
addEventListener('resize', () => {
  const now = sidebarIsFolded();
  if (now === sidebarFolded) return;
  sidebarFolded = now;
  if (now && sidebarEl.classList.contains('open')) {
    sidebarEl.classList.remove('open');
    document.body.classList.add('sidebar-closed');
  }
});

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
          <span class="ic">⏸</span><span class="name">${esc(label)}</span><span class="row-code">${shortCode(item.id)}</span><span class="form-tag">${item.class === 'index' ? 'Group' : 'Idea'}</span>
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
    <span class="ic">▤</span><span class="name">${esc(displayTitle(group))}</span><span class="row-code">${shortCode(group.id)}</span><span class="form-tag">Group</span>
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
    <span class="ic">▪</span><span class="name">${esc(label)}</span><span class="row-code">${shortCode(idea.id)}</span><span class="form-tag">${idea.capture ? esc(idea.capture.type) : 'Idea'}</span>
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
      <button data-act="props-notebook" data-id="${esc(nb.id)}" title="Binder properties" aria-label="Binder properties">ⓘ</button>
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
      <button data-act="props-section" data-id="${esc(section.id)}" title="Folder properties" aria-label="Folder properties">ⓘ</button>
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
      <span class="row-code">${shortCode(page.id)}</span>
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
  emptyEl.hidden = visible.length !== 0 || Boolean(tagFilter || wordFilter);
  renderTagFilter(visible.length);
  applyView();
  renderFrames();
  // The strings follow their cards. A card that grows or moves takes its string
  // ends with it, so a string stretches and never breaks.
  drawFlowLines();
}

// The space under a card, down to the next card. A card grows into free space
// only. On a crowded board the text scrolls instead of covering a neighbour.
function roomBelow(note, notes) {
  let limit = NOTE_MAX_H;
  for (const other of notes) {
    if (other.id === note.id) continue;
    const across = other.x < note.x + note.w + 8 && note.x < other.x + other.w + 8;
    if (!across || other.y < note.y + note.h - 2) continue;
    limit = Math.min(limit, other.y - note.y - 8);
  }
  return Math.max(note.h, limit);
}

function fitBoardNotes(notes) {
  let changed = false;
  notes.forEach((note, index) => {
    const el = canvas.children[index];
    if (!el) return;
    // A size the person set stays. Its words scroll inside it.
    if (note.sized) return;
    // A card with a picture keeps its size: the picture fits the box, in place
    // of growing the card. The grow button is the way to make it taller.
    if (note.capture && note.capture.image && !note.capture.picGrow) return;
    const fitted = fitElementSize(el, note.w, note.h);
    const maxH = roomBelow(note, notes);
    if (fitted.h > maxH) {
      fitted.h = maxH;
      el.style.height = maxH + 'px';
    }
    if (fitted.w !== note.w || fitted.h !== note.h) {
      note.w = fitted.w;
      note.h = fitted.h;
      changed = true;
    }
  });
  if (changed) persist();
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

function flashDocLine(docId, secId) {
  const row = [...canvas.querySelectorAll('.doc-sec')].find((el) => el.closest('.note')?.dataset.id === docId && el.dataset.sec === secId);
  if (!row) return;
  row.classList.add('doc-flash');
  window.setTimeout(() => row.classList.remove('doc-flash'), 1800);
}

// The card for one line of a document. It reads the line from the document, so
// an edit there shows on the card at once.
function excerptCardFor(doc, sec) {
  const lines = doc.doc.sections || [];
  const at = lines.findIndex((item) => item.id === sec.id);
  const headings = [];
  for (let i = at; i >= 0 && headings.length < 2; i -= 1) {
    if (lines[i].kind === 'h1' || lines[i].kind === 'h2') headings.unshift(lines[i].text);
  }
  const quote = String(sec.text || '');
  const note = makeNote('', doc.x + doc.w + 30, doc.y + 20, 250, 130, 'pink', {
    excerpt: {
      pinId: 'p-' + uid().replace(/[^a-z0-9]/gi, '').slice(0, 6),
      docId: doc.id,
      sectionId: sec.id,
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
  return note;
}

// Highlight one line, so the wheel can make its card.
// A heading stops at 5 and a bullet at 3, the same limits as an attached file.
function branchMax(sec) {
  return sec.kind === 'h1' || sec.kind === 'h2' ? 5 : 3;
}

function nextBranchDepth(sec, delta) {
  const max = branchMax(sec);
  const at = Math.min(max, Math.max(0, Number(sec.depth) || 0));
  return Math.min(max, Math.max(0, at + delta));
}

// Move a branch line one level left or right.
function shiftDocDepth(noteId, secId, delta) {
  const note = findActiveNote(noteId);
  const sec = note && note.doc ? note.doc.sections.find((item) => item.id === secId) : null;
  if (!sec) return;
  if (!['h1', 'h2', 'bullet', 'num'].includes(sec.kind)) {
    toast('Only a heading or a bullet has a branch level.');
    return;
  }
  const at = Math.min(branchMax(sec), Math.max(0, Number(sec.depth) || 0));
  const next = nextBranchDepth(sec, delta);
  if (next === at) {
    toast(delta > 0 ? 'This line is at the deepest branch.' : 'This line is already at the top.');
    return;
  }
  mark();
  sec.depth = next;
  persist();
  renderBoard();
  renderFlow();
  toast(next ? 'Line moved to branch ' + next + '.' : 'Line moved to the top.');
}

// Close a heading's branch, or open it. The closed state is saved.
function toggleDocFold(noteId, secId) {
  const note = findActiveNote(noteId);
  const sec = note && note.doc ? note.doc.sections.find((item) => item.id === secId) : null;
  if (!sec || (sec.kind !== 'h1' && sec.kind !== 'h2')) return;
  mark();
  sec.collapsed = !sec.collapsed;
  persist();
  renderBoard();
  renderFlow();
  toast(sec.collapsed ? 'Branch closed.' : 'Branch open.');
}

// Fold a long list to its first rows, or open the whole list again.
function toggleListFold(noteId) {
  const note = findActiveNote(noteId);
  if (!note || !note.list) return;
  mark();
  note.list.folded = !note.list.folded;
  persist();
  renderBoard();
  renderFlow();
  toast(note.list.folded ? 'List folded to the first rows.' : 'List open.');
}

function toggleDocHighlight(noteId, secId) {
  const note = findActiveNote(noteId);
  const sec = note && note.doc ? note.doc.sections.find((item) => item.id === secId) : null;
  if (!sec) return;
  mark();
  sec.hl = !sec.hl;
  persist();
  renderBoard();
  renderFlow();
  toast(sec.hl ? 'Line highlighted. Press Wheel to make its card.' : 'Highlight removed.');
}

// The string from the document to the card starts at the highlighted line,
// not at the card edge. It leaves from the side the card sits on.
function tieExcerpt(doc, card, sec, links) {
  const fromAnchor = 'sec:' + sec.id + ':' + (card.x + card.w / 2 >= doc.x + doc.w / 2 ? 'right' : 'left');
  const existing = links.find((link) => (link.from === doc.id && link.to === card.id) || (link.from === card.id && link.to === doc.id));
  if (existing) {
    if (existing.from === doc.id && !existing.fromAnchor) existing.fromAnchor = fromAnchor;
    return existing;
  }
  let nextNo = 0;
  for (const link of links) if (link.no > nextNo) nextNo = link.no;
  const hub = { x: doc.x, y: doc.y, w: doc.w, h: doc.h };
  const band = { x: card.x, y: card.y, w: card.w, h: card.h };
  const link = {
    id: uid(),
    no: nextNo + 1,
    from: doc.id,
    to: card.id,
    two: false,
    fromSpot: nearestSpot(hub, band),
    toSpot: nearestSpot(band, hub),
    fromAnchor,
    toAnchor: '',
    color: linkStyle.color,
    weight: linkStyle.weight,
    pin: linkStyle.pin,
    pinColor: linkStyle.pinColor || '',
  };
  links.push(link);
  return link;
}

// The wheel: the document stays in the middle, and one card for each
// highlighted line sits around it at the end of a string. A move of the
// document carries the cards with it.
function docWheel(doc) {
  if (!doc || !doc.doc) return;
  const marks = doc.doc.sections.filter((sec) => sec.hl);
  if (!marks.length) {
    toast('Highlight one or more lines first. Then press Wheel.');
    return;
  }
  if (marks.length > 12) {
    toast('A wheel holds 12 cards. Remove some highlights.');
    return;
  }
  const notes = activeNotes();
  const links = activeLinks();
  mark();
  const cx = doc.x + doc.w / 2;
  const cy = doc.y + doc.h / 2;
  const rx = doc.w / 2 + 200;
  const ry = doc.h / 2 + 140;
  let made = 0;
  marks.forEach((sec, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / marks.length;
    let card = notes.find((n) => n.excerpt && (n.excerpt.docId || n.excerpt.cardId) === doc.id && n.excerpt.sectionId === sec.id);
    if (!card) {
      card = excerptCardFor(doc, sec);
      notes.push(card);
    }
    made += 1;
    card.x = Math.round(cx + Math.cos(angle) * rx - card.w / 2);
    card.y = Math.round(cy + Math.sin(angle) * ry - card.h / 2);
    card.parentId = doc.parentId || null;
    tieExcerpt(doc, card, sec, links);
  });
  persist();
  renderAll();
  toast(`Wheel ready: ${made} card${made === 1 ? '' : 's'} around the document.`);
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
  const lines = doc.doc.sections || [];
  const sec = lines.find((item) => item.id === secId);
  if (!sec) return;
  const count = notes.filter((n) => n.excerpt && (n.excerpt.docId || n.excerpt.cardId) === docId).length;
  const note = excerptCardFor(doc, sec);
  note.y = doc.y + 20 + (count % 4) * 120;
  notes.push(note);
  tieExcerpt(doc, note, sec, activeLinks());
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

/* ----------------------------------------------- a highlight with its links */

// Words the user highlights on a card keep a mark. A card made from those words
// gets a string that starts at the mark, so the highlight holds its own links.
// Words highlighted in a file in the reader work the same way; the string then
// starts at the card that holds the file.
function applyMarks(el, note) {
  if (!el || !note || !Array.isArray(note.marks) || !note.marks.length) return;
  for (const item of note.marks) {
    const quote = String(item.quote || '').trim();
    const pattern = quote ? attachFindPattern(quote) : null;
    if (!pattern) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    let placed = false;
    while (!placed && walker.nextNode()) {
      const node = walker.currentNode;
      const value = node.nodeValue || '';
      pattern.lastIndex = 0;
      const found = pattern.exec(value);
      if (!found) continue;
      const mark = document.createElement('mark');
      mark.className = 'note-hl';
      mark.dataset.hl = item.id;
      mark.textContent = found[0];
      const range = document.createRange();
      range.setStart(node, found.index);
      range.setEnd(node, found.index + found[0].length);
      range.deleteContents();
      range.insertNode(mark);
      placed = true;
    }
  }
}

function addNoteMark(note, quote) {
  const marks = Array.isArray(note.marks) ? note.marks.slice() : [];
  const id = 'm-' + uid().replace(/[^a-z0-9]/gi, '').slice(0, 8);
  marks.push({ id, quote: quote.slice(0, 400) });
  note.marks = marks.slice(-40);
  return id;
}

function tieHighlight(source, card, markId) {
  const links = activeLinks();
  let nextNo = 0;
  for (const link of links) if (link.no > nextNo) nextNo = link.no;
  const hub = { x: source.x, y: source.y, w: source.w, h: source.h };
  const band = { x: card.x, y: card.y, w: card.w, h: card.h };
  const side = card.x + card.w / 2 >= source.x + source.w / 2 ? 'right' : 'left';
  links.push({
    id: uid(),
    no: nextNo + 1,
    from: source.id,
    to: card.id,
    two: false,
    fromSpot: nearestSpot(hub, band),
    toSpot: nearestSpot(band, hub),
    fromAnchor: markId ? 'hl:' + markId + ':' + side : '',
    toAnchor: '',
    color: linkStyle.color,
    weight: linkStyle.weight,
    pin: linkStyle.pin,
    pinColor: linkStyle.pinColor || '',
  });
}

let highlightPick = null;
let highlightBtn = null;

function hideHighlightLink() {
  if (highlightBtn) highlightBtn.remove();
  highlightBtn = null;
  highlightPick = null;
}

function highlightSelection() {
  const pick = document.getSelection();
  if (!pick || pick.isCollapsed || !pick.rangeCount) return null;
  const range = pick.getRangeAt(0);
  // The range keeps the words even when the pick itself reports none, as can
  // happen just after a window closes.
  const text = String(range.toString() || pick.toString() || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const node = range.commonAncestorContainer;
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el) return null;
  const reader = el.closest('#attach-body');
  if (reader) {
    const source = editorNoteId ? findActiveNote(editorNoteId) : null;
    return source && attachItem ? { text, range, reader: true, source, file: attachItem } : null;
  }
  // The text of a card is edited in the card window, so the words are chosen there.
  const inEditor = el.closest('#editor-mount');
  if (inEditor) {
    const source = editorNoteId ? findActiveNote(editorNoteId) : null;
    return source ? { text, range, editor: true, source } : null;
  }
  if (el.closest('[contenteditable="true"]')) return null;
  const cardText = el.closest('.note .note-text');
  if (!cardText) return null;
  const holder = cardText.closest('.note');
  const source = holder ? findActiveNote(holder.dataset.id) : null;
  return source ? { text, range, reader: false, source } : null;
}

function showHighlightLink() {
  hideHighlightLink();
  const found = highlightSelection();
  if (!found) return;
  highlightPick = found;
  const box = found.range.getBoundingClientRect();
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hl-link-btn';
  btn.textContent = 'Link this text';
  btn.title = 'Make a card from this text and tie it with a string';
  btn.style.left = Math.round(Math.min(window.innerWidth - 150, Math.max(8, box.left))) + 'px';
  btn.style.top = Math.round(Math.max(8, box.top - 40)) + 'px';
  btn.addEventListener('mousedown', (event) => event.preventDefault());
  btn.addEventListener('click', () => {
    const pick = highlightPick;
    hideHighlightLink();
    if (pick) makeHighlightCard(pick);
  });
  // The card window and the file window sit above the page, so the button
  // joins the window that holds the words.
  (found.reader ? $('attach-dialog') : found.editor ? $('editor-dialog') : document.body).append(btn);
  highlightBtn = btn;
}

function makeHighlightCard(pick) {
  const source = pick.source;
  if (!source) return;
  // Words chosen in the card window must be saved first, so the card on the
  // board shows the same words as the mark.
  if (pick.editor && !saveEditor(false)) return;
  const quote = pick.text.slice(0, 400);
  mark();
  const markId = pick.reader ? '' : addNoteMark(source, quote);
  const notes = activeNotes();
  const note = makeNote(quote, source.x + source.w + 70, source.y + 30, 250, 150, 'pink', {
    parentId: source.parentId || null,
  });
  note.title = truncateTitle(quote);
  note.info = pick.reader
    ? 'From ' + pick.file.name + ' on ' + displayTitle(source)
    : 'From ' + displayTitle(source);
  notes.push(note);
  nudgeIntoPlace(note);
  tieHighlight(source, note, markId);
  persist();
  renderAll();
  const used = document.getSelection();
  if (used) used.removeAllRanges();
  toast(pick.reader ? 'Card made from the file text. A string ties it to the card that holds the file.' : 'Card made from the highlight. A string ties it to the words.');
}

canvas.addEventListener('mouseup', () => setTimeout(showHighlightLink, 0));
$('attach-body')?.addEventListener('mouseup', () => setTimeout(showHighlightLink, 0));
$('editor-dialog')?.addEventListener('mouseup', () => setTimeout(showHighlightLink, 0));
document.addEventListener('mousedown', (event) => {
  if (highlightBtn && event.target.closest('.hl-link-btn')) return;
  hideHighlightLink();
});
window.addEventListener('scroll', hideHighlightLink, true);
window.addEventListener('resize', hideHighlightLink);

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

function editChartData(note) {
  if (!note || !note.chart) return;
  openEditor(note.id, { tab: 'chart' });
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function activeBoard() {
  if (active.kind === 'inbox') return data.inbox;
  const hit = findPage(active.pageId);
  return hit ? hit.page : null;
}

function renderInk() {
  const board = activeBoard();
  const strokes = !sectionView && board && Array.isArray(board.ink) ? board.ink : [];
  if (selInk !== null && selInk >= strokes.length) selInk = null;
  drawInk(inkLayer, strokes, penOn, penOn ? -1 : selInk);
  inkLayer.style.display = sectionView ? 'none' : '';
  renderInkEdit();
}

// The picked line shows a small panel: its colour and its thickness. Both
// change the line at once, so a drawing can be fixed after it is drawn.
function renderInkEdit() {
  const panel = $('ink-edit');
  if (!panel) return;
  const stroke = selInk !== null ? inkStrokes()[selInk] : null;
  panel.hidden = !stroke;
  if (!stroke) return;
  const colour = $('ink-edit-color');
  if (colour) colour.value = stroke.color || '#1f2228';
  const width = $('ink-edit-width');
  if (width) width.value = String(Number(stroke.width) || 3);
}

function changePickedInk(patch) {
  const board = activeBoard();
  const stroke = selInk !== null && board && Array.isArray(board.ink) ? board.ink[selInk] : null;
  if (!stroke) return;
  mark();
  if (patch.color) stroke.color = patch.color;
  if (patch.width) stroke.width = Math.max(1, Math.min(24, patch.width));
  persist();
  renderInk();
  toast('The line changed.');
}

function setPen(on) {
  const wasCard = Boolean(cardInkId);
  penOn = !!on;
  if (!penOn) cardInkId = null;
  if (penOn) setEraser(false, true);
  inkToggle.classList.toggle('on', penOn);
  inkToggle.setAttribute('aria-pressed', penOn ? 'true' : 'false');
  inkLayer.classList.toggle('pen', penOn);
  if (penOn) {
    sel = null;
    selected.clear();
    renderAll();
    toast('Pen on. Draw on the board. Press Esc to stop.');
  } else if (wasCard) {
    renderBoard();
  }
}

function removeLastStroke() {
  const board = activeBoard();
  if (!board || !Array.isArray(board.ink) || !board.ink.length) {
    toast('No ink to remove.');
    return;
  }
  mark();
  popStroke(board);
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
  clearStrokes(board);
  persist();
  renderInk();
  toast('Ink cleared. Undo brings it back.');
}

/* ------------------------------------------------------------- ink objects */

let selInk = null;
let inkDrag = null;

function inkStrokes() {
  const board = activeBoard();
  return board && Array.isArray(board.ink) ? board.ink : [];
}

// The drawing under a pointer, or null. A drawing is hit by its length, so a
// thin line is still easy to pick.
function inkAt(clientX, clientY) {
  if (penOn) return null;
  const board = activeBoard();
  if (!board || !Array.isArray(board.ink) || !board.ink.length) return null;
  const [x, y] = boardPoint({ clientX, clientY });
  const limit = 9 / Math.max(0.3, view.z);
  let best = null;
  board.ink.forEach((stroke, index) => {
    const points = stroke.points || [];
    if (points.length === 1) {
      const d = segmentDistance([x, y], points[0], points[0]);
      if (d <= limit && (!best || d < best.d)) best = { index, d };
      return;
    }
    for (let i = 1; i < points.length; i += 1) {
      const d = segmentDistance([x, y], points[i - 1], points[i]);
      if (d <= limit && (!best || d < best.d)) best = { index, d };
    }
  });
  return best ? best.index : null;
}

function selectInk(index) {
  const strokes = inkStrokes();
  selInk = Number.isInteger(index) && index >= 0 && index < strokes.length ? index : null;
  if (selInk !== null) {
    sel = null;
    selected.clear();
    selLink = null;
    paintSelection();
  }
  renderInk();
  renderChrome();
  if (selInk !== null) toast('Drawing picked. Delete removes it.');
}

function deleteInk(index) {
  const board = activeBoard();
  if (!board || !Array.isArray(board.ink) || !board.ink[index]) return;
  mark();
  board.ink.splice(index, 1);
  selInk = null;
  persist();
  renderInk();
  renderChrome();
  toast('Drawing removed. Undo brings it back.');
}

// A drag moves every point of the drawing. One undo step covers the drag.
function startInkDrag(event, index) {
  const stroke = inkStrokes()[index];
  if (!stroke) return;
  const start = boardPoint(event);
  const points = (stroke.points || []).map((p) => [p[0], p[1]]);
  let moved = false;
  const move = (e) => {
    const live = inkStrokes()[index];
    if (!live) return;
    const now = boardPoint(e);
    const dx = now[0] - start[0];
    const dy = now[1] - start[1];
    if (!moved && Math.hypot(dx, dy) < 1.5) return;
    if (!moved) {
      moved = true;
      mark();
    }
    live.points = points.map((p) => [Math.round((p[0] + dx) * 10) / 10, Math.round((p[1] + dy) * 10) / 10]);
    renderInk();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (moved) {
      persist();
      renderInk();
    }
    inkDrag = null;
  };
  inkDrag = { index };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function propsInk(index) {
  const stroke = inkStrokes()[index];
  if (!stroke) return;
  const points = stroke.points || [];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const w = Math.max(...xs) - left;
  const h = Math.max(...ys) - top;
  const rows = [
    propRow('Kind', 'Drawing'),
    propRow('Colour', `<span class="prop-dot" style="background:${propsColor(stroke.color)}"></span> ${esc(stroke.color || '')}`),
    propRow('Width', (Number(stroke.width) || 1) + ' px'),
    propRow('Points', String(points.length)),
    propRow('Place', `x ${Math.round(left)} · y ${Math.round(top)}`),
    propRow('Size', `${Math.round(w)} × ${Math.round(h)}`),
    propRow('Board', esc(activeInfo().title)),
    propRow('Remove', 'Pick it and press Delete, or right-click it.'),
  ].join('');
  propsShell('Drawing', 'Ink on this board.', '<button type="button" class="prop-back" data-prop-back>← All objects</button>' + rows);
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
  if (anchor.startsWith('hl:')) {
    const id = anchor.split(':')[1];
    return canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"] .note-hl[data-hl="${CSS.escape(id)}"]`);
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
  return linkPoint(note, anchor) || spotPoint(cardRect(note), side === 'from' ? link.fromSpot : link.toSpot);
}

// The visible name of one end of a string: '#7 L2' for item 2 of card 7.
function anchorLabel(noteId, anchor) {
  const note = findActiveNote(noteId);
  const text = numberLabel(noteId);
  if (!note || !anchor) return text;
  if (note.doc && anchor.startsWith('sec:')) {
    const at = note.doc.sections.findIndex((sec) => sec.id === anchor.split(':')[1]);
    return at >= 0 ? text + ' line ' + (at + 1) : text;
  }
  if (anchor.startsWith('hl:')) return text + ' highlight';
  if (!note.list) return text;
  if (anchor === 'group') return text + ' list';
  if (!anchor.startsWith('item:')) return text;
  const [, itemId] = anchor.split(':');
  const index = note.list.items.findIndex((item) => item.id === itemId);
  return index >= 0 ? text + ' L' + (index + 1) : text;
}

// Pins sit on their own layer above every card, so a pin is never hidden.
const pinDefs = document.createElementNS(SVG_NS, 'defs');
pinDefs.innerHTML =
  '<radialGradient id="pin-shade" cx="35%" cy="30%" r="75%">' +
  '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.9" />' +
  '<stop offset="45%" stop-color="#ffffff" stop-opacity="0.12" />' +
  '<stop offset="100%" stop-color="#000000" stop-opacity="0.4" />' +
  '</radialGradient>' +
  '<filter id="pin-shadow" x="-80%" y="-80%" width="260%" height="260%">' +
  '<feDropShadow dx="0" dy="1.4" stdDeviation="1.3" flood-color="#000000" flood-opacity="0.38" />' +
  '</filter>';

// A small, steady offset for a pin. The same pin keeps the same offset each
// time the board is drawn.
function pinSeed(text) {
  let n = 7;
  for (let i = 0; i < text.length; i += 1) n = (n * 31 + text.charCodeAt(i)) % 9973;
  const ax = (n % 11) / 10;
  const ay = (Math.floor(n / 11) % 11) / 10;
  return {
    dx: -0.3 + ax * 0.6,
    dy: -0.3 + ay * 0.6,
    radius: 0.26 + ((n % 5) / 5) * 0.1,
  };
}

function drawFlowLines() {
  if (sectionView) {
    flowLayer.replaceChildren();
    flowInside.replaceChildren();
    pinLayer.replaceChildren();
    flowLayer.style.display = 'none';
    flowInside.style.display = 'none';
    pinLayer.style.display = 'none';
    return;
  }
  const notes = shownNotes();
  const byId = new Map(notes.map((note) => [note.id, note]));
  const clock = Date.now();
  for (const [id, item] of [...stretchMarks]) if (item.until <= clock) stretchMarks.delete(id);
  const parts = [];
  const pins = [];
  // A string that holds a list item runs over the card for a short way, so it
  // is drawn on a layer above the cards.
  const stubs = [];
  // One pin for each point. Two strings can end on the same spot, and one
  // pin there is enough.
  const pinPoints = new Set();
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
    const stretch = stretchMarks.get(link.id);
    line.setAttribute('class', 'flow-line' + (link.id === selLink ? ' sel' : '') + (stretch ? ' stretched' : ''));
    // A push pin sits on the card edge. The needle points away from the
    // card, so the pin reads as a real pin.
    const head = pin.size + (link.id === selLink ? 1.5 : 0);
    const pinColor = link.pinColor || link.color;
    const addPinAt = (x, y, note) => {
      const key = Math.round(x * 2) / 2 + ',' + Math.round(y * 2) / 2;
      if (pinPoints.has(key)) return;
      pinPoints.add(key);
      const rect = cardRect(note);
      const tx = rect.x + rect.w / 2;
      const ty = rect.y + rect.h / 2;
      const reach = Math.hypot(tx - x, ty - y) || 1;
      const ux = (x - tx) / reach;
      const uy = (y - ty) / reach;
      // The metal point sits exactly on the card edge, under the head. It goes
      // into the card, so no metal sticks out into the air.
      const needle = document.createElementNS(SVG_NS, 'line');
      needle.setAttribute('x1', String(x));
      needle.setAttribute('y1', String(y));
      needle.setAttribute('x2', String(x - ux * head * 0.9));
      needle.setAttribute('y2', String(y - uy * head * 0.9));
      needle.setAttribute('class', 'flow-needle');
      const knot = document.createElementNS(SVG_NS, 'circle');
      knot.setAttribute('cx', String(x));
      knot.setAttribute('cy', String(y));
      knot.setAttribute('r', String(head));
      knot.style.fill = pinColor;
      knot.setAttribute('class', 'flow-knot');
      // A real pin is never set the same way twice. The white spot drifts a
      // little up, down, sideways or on a slant. The seed keeps it still
      // between two draws.
      const seed = pinSeed(link.id + key);
      const shine = document.createElementNS(SVG_NS, 'circle');
      shine.setAttribute('cx', String(x + head * seed.dx));
      shine.setAttribute('cy', String(y + head * seed.dy));
      shine.setAttribute('r', String(head * seed.radius));
      shine.setAttribute('class', 'flow-shine');
      const shade = document.createElementNS(SVG_NS, 'circle');
      shade.setAttribute('cx', String(x));
      shade.setAttribute('cy', String(y));
      shade.setAttribute('r', String(head));
      shade.setAttribute('fill', 'url(#pin-shade)');
      const group = document.createElementNS(SVG_NS, 'g');
      group.setAttribute('class', 'flow-pin-head');
      group.setAttribute('filter', 'url(#pin-shadow)');
      group.append(needle, knot, shade, shine);
      pins.push(group);
    };
    addPinAt(x1, y1, from);
    addPinAt(x2, y2, to);
    // A string that closes a loop carries a small ↺, so the loop is seen, kept
    // and not numbered as a chain.
    if (link.loop) {
      const loopMark = document.createElementNS(SVG_NS, 'text');
      loopMark.setAttribute('x', (x1 + x2) / 2);
      loopMark.setAttribute('y', (y1 + y2) / 2 - 4);
      loopMark.setAttribute('class', 'flow-loop-mark');
      loopMark.textContent = '↺';
      parts.push(loopMark);
    }
    parts.push(line);
    // An arrow at the far end shows the way the thought goes. A two-way
    // string has one at each end.
    const arrow = (ax, ay, bx, by) => {
      const reach = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / reach;
      const uy = (by - ay) / reach;
      const size = 12 + (link.id === selLink ? 2 : 0);
      const back = pin.size + 3;
      const tipX = bx - ux * back;
      const tipY = by - uy * back;
      const baseX = tipX - ux * size;
      const baseY = tipY - uy * size;
      const wing = size * 0.45;
      const head = document.createElementNS(SVG_NS, 'path');
      head.setAttribute('d', `M${tipX} ${tipY} L${baseX - uy * wing} ${baseY + ux * wing} L${baseX + uy * wing} ${baseY - ux * wing} Z`);
      head.style.fill = link.color;
      head.setAttribute('class', 'flow-arrow');
      parts.push(head);
    };
    arrow(x1, y1, x2, y2);
    if (link.two) arrow(x2, y2, x1, y1);
    // The words of the relationship, on the line.
    if (link.label) {
      const verb = document.createElementNS(SVG_NS, 'text');
      verb.setAttribute('x', String((x1 + x2) / 2));
      verb.setAttribute('y', String((y1 + y2) / 2 - 7));
      verb.setAttribute('class', 'flow-verb' + (link.id === selLink ? ' sel' : ''));
      verb.textContent = link.label;
      parts.push(verb);
    }
    // A long string that a push stretched says so, right on the line.
    if (stretch && Math.hypot(x2 - x1, y2 - y1) >= 140) {
      const text = 'stretched +' + stretch.px + 'px';
      const w = Math.max(98, 18 + text.length * 6.2);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const group = document.createElementNS(SVG_NS, 'g');
      group.setAttribute('class', 'flow-stretch' + (link.id === selLink ? ' sel' : ''));
      group.setAttribute('data-link-id', link.id);
      const bg = document.createElementNS(SVG_NS, 'rect');
      bg.setAttribute('x', String(mx - w / 2));
      bg.setAttribute('y', String(my - 10));
      bg.setAttribute('width', String(w));
      bg.setAttribute('height', '20');
      bg.setAttribute('rx', '10');
      bg.setAttribute('class', 'flow-stretch-bg');
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(mx));
      label.setAttribute('y', String(my + 4));
      label.setAttribute('class', 'flow-stretch-text');
      label.textContent = text;
      group.append(bg, label);
      parts.push(group);
    }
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
  pinLayer.replaceChildren(pinDefs, ...pins);
  pinLayer.style.display = '';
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
  const [sx, sy] = (anchor && linkPoint(note, anchor)) || spotPoint(cardRect(note), spot);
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
      end = (anchor && linkPoint(note, anchor)) || spotPoint(cardRect(note), spot);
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

// The card you start from sits above the other card. The saved string starts
// at the other card and points up at the start card, so the start card keeps
// the first number.
function tieString(source, other, sourceSpot, otherSpot, sourceAnchor = '', otherAnchor = '') {
  const from = other;
  const to = source;
  const fromSpot = otherSpot;
  const toSpot = sourceSpot;
  const fromAnchor = otherAnchor;
  const toAnchor = sourceAnchor;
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
    fromSpot: cleanSpot(fromSpot, nearestSpot(cardRect(fromNote), cardRect(toNote))),
    toSpot: cleanSpot(toSpot, nearestSpot(cardRect(toNote), cardRect(fromNote))),
    fromAnchor: fromAnchorOk,
    toAnchor: toAnchorOk,
    color: linkStyle.color,
    weight: linkStyle.weight,
    pin: linkStyle.pin,
    pinColor: linkStyle.pinColor || '',
  });
  selLink = links[links.length - 1].id;
  persist();
  renderAll();
  toast('String tied: ' + numberLabel(to) + ' → ' + numberLabel(from) + '.');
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
  if (link) linkStyle = { color: link.color, weight: link.weight, pin: link.pin, pinColor: link.pinColor || '' };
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
  linkStyle = { color: link.color, weight: link.weight, pin: link.pin, pinColor: link.pinColor || '' };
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
    linkTitleEl.textContent = 'String ' + (link.no || '?') + ' · ' + anchorLabel(link.from, link.fromAnchor) + (link.two ? ' ↔ ' : ' ↑ ') + anchorLabel(link.to, link.toAnchor) + (link.loop ? ' · ↺ loop' : '');
    linkConnsEl.replaceChildren();
    linkColorEl.value = link.color;
    linkWeightEl.value = link.weight;
    linkPinEl.value = link.pin;
    linkPinColorEl.value = link.pinColor || '';
    linkDirEl.value = link.two ? 'two' : 'one';
    linkVerbEl.value = link.label || '';
    paintVerbChips(link);
    paintMaybe(null);
    return;
  }
  linkTitleEl.textContent = numberLabel(note.id) + ' ' + displayTitle(note);
  paintVerbChips(null);
  paintMaybe(note);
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
    (ups.length ? ups.map((item) => row(item.link.loop ? '↺' : item.link.two ? '↕' : '↑', item)).join('') : hasTwo ? '' : '<p class="link-none">No string up.</p>') +
    (downs.length ? downs.map((item) => row(item.link.loop ? '↺' : item.link.two ? '↕' : '↓', item)).join('') : hasTwo ? '' : '<p class="link-none">No string down.</p>');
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

// When the bar sits at the top, the board moves down by its height. So no
// card hides under the bar.
function dockInset() {
  return dockTop && toolDock ? toolDock.offsetHeight + 8 : 0;
}

function boardPoint(event) {
  const rect = stage.getBoundingClientRect();
  return [
    Math.round(((event.clientX - rect.left - view.x) / view.z) * 10) / 10,
    Math.round(((event.clientY - rect.top - view.y - dockInset()) / view.z) * 10) / 10,
  ];
}

// Rub out: a drag over the board removes the lines it touches.
let eraserOn = false;
let rubStart = false;

function setEraser(on, quiet = false) {
  eraserOn = !!on;
  // On a card the pen stays on, so the rub out reaches the card's own lines.
  if (eraserOn && penOn && !cardInkId) setPen(false);
  const button = $('ink-erase');
  if (button) {
    button.classList.toggle('on', eraserOn);
    button.setAttribute('aria-pressed', eraserOn ? 'true' : 'false');
  }
  inkLayer.classList.toggle('erase', eraserOn);
  if (!quiet) toast(eraserOn ? 'Rub out is on. Drag over the lines to remove them.' : 'Rub out is off.');
}

function rubInkAt(event) {
  if (cardInkId) {
    rubCardInkAt(event);
    return;
  }
  const board = activeBoard();
  if (!board || !Array.isArray(board.ink) || !board.ink.length) return;
  const index = inkAt(event.clientX, event.clientY);
  if (index === null || !board.ink[index]) return;
  if (!rubStart) {
    rubStart = true;
    mark();
  }
  board.ink.splice(index, 1);
  if (selInk !== null && selInk >= board.ink.length) selInk = null;
  renderInk();
}

function endRub() {
  if (!rubStart) return;
  rubStart = false;
  persist();
  renderInk();
  renderChrome();
  if (cardInkId) renderBoard();
  toast('Line removed. Undo brings it back.');
}

// Rub out a line that belongs to a card. The point is measured from the card.
function rubCardInkAt(event) {
  const card = findActiveNote(cardInkId);
  if (!card || !Array.isArray(card.ink) || !card.ink.length) return;
  const [bx, by] = boardPoint(event);
  const x = bx - card.x;
  const y = by - card.y;
  const limit = 9 / Math.max(0.3, view.z);
  let best = null;
  card.ink.forEach((stroke, index) => {
    const points = stroke.points || [];
    if (points.length === 1) {
      const d = segmentDistance([x, y], points[0], points[0]);
      if (d <= limit && (!best || d < best.d)) best = { index, d };
      return;
    }
    for (let i = 1; i < points.length; i += 1) {
      const d = segmentDistance([x, y], points[i - 1], points[i]);
      if (d <= limit && (!best || d < best.d)) best = { index, d };
    }
  });
  if (!best) return;
  if (!rubStart) {
    rubStart = true;
    mark();
  }
  card.ink.splice(best.index, 1);
  renderBoard();
}

function inkStart(event) {
  if (sectionView || event.button !== 0 || event.isPrimary === false) return;
  if (eraserOn) {
    rubInkAt(event);
    return;
  }
  if (!penOn) return;
  const board = activeBoard();
  if (!board) return;
  const card = cardInkId ? findActiveNote(cardInkId) : null;
  if (cardInkId && !card) {
    cardInkId = null;
    renderBoard();
    return;
  }
  if (card) {
    const [x, y] = boardPoint(event);
    if (x < card.x || x > card.x + card.w || y < card.y || y > card.y + card.h) {
      toast('Draw inside the card.');
      return;
    }
  }
  event.preventDefault();
  event.stopPropagation();
  try { inkLayer.setPointerCapture(event.pointerId); } catch { /* a made-up event has no pointer */ }
  const point = boardPoint(event);
  const stroke = { color: penColor, width: 3, points: [point] };
  const path = strokeEl(stroke);
  inkLayer.append(path);
  inkDraw = { pointerId: event.pointerId, board, stroke, path, card };
}

function inkMove(event) {
  if (eraserOn) {
    if (event.buttons === 1) rubInkAt(event);
    return;
  }
  if (!inkDraw || event.pointerId !== inkDraw.pointerId) return;
  event.preventDefault();
  const point = boardPoint(event);
  const last = inkDraw.stroke.points[inkDraw.stroke.points.length - 1];
  if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 1.5) return;
  inkDraw.stroke.points.push(point);
  inkDraw.path.setAttribute('d', pathOf(inkDraw.stroke.points));
}

function inkEnd(event) {
  if (!inkDraw || event.pointerId !== inkDraw.pointerId) return;
  const { board, stroke, path, card } = inkDraw;
  inkDraw = null;
  try { inkLayer.releasePointerCapture(event.pointerId); } catch { /* no capture */ }
  if (stroke.points.length < 2) {
    path.remove();
    return;
  }
  if (card) {
    // The drawing belongs to the card. Keep its points inside the card, so the
    // line stays on it after a move or a resize.
    const points = stroke.points.map((p) => [
      Math.round(Math.max(0, Math.min(card.w, p[0] - card.x)) * 10) / 10,
      Math.round(Math.max(0, Math.min(card.h, p[1] - card.y)) * 10) / 10,
    ]);
    const total = (Array.isArray(card.ink) ? card.ink : []).reduce((sum, item) => sum + (item.points || []).length, 0);
    if (total + points.length > 8000) {
      path.remove();
      renderInk();
      toast('This card has enough ink. Clear it to draw more.');
      return;
    }
    mark();
    if (!Array.isArray(card.ink)) card.ink = [];
    card.ink.push({ color: stroke.color, width: stroke.width, points });
    if (!persist()) {
      card.ink.pop();
      renderInk();
      return;
    }
    renderBoard();
    renderInk();
    return;
  }
  mark();
  addStroke(board, stroke);
  persist();
}

/* -------------------------------------------------------- board scroll bars */
// The board pans and zooms. These two bars sit at the right and the bottom edge
// of the board and always show, so the board can also be dragged or paged by hand.
const BOARD_PAD = 260;
const BOARD_THUMB_MIN = 30;
const boardBar = (axis) => document.getElementById(axis === 'y' ? 'board-scroll-y' : 'board-scroll-x');

function boardScrollMetrics(axis) {
  const bar = boardBar(axis);
  if (!bar || !stage.clientWidth || !stage.clientHeight) return null;
  const notes = shownNotes();
  const b = notes.length ? boardBounds(notes) : null;
  const vis = Math.max(1, (axis === 'y' ? stage.clientHeight : stage.clientWidth) / view.z);
  const size = b ? (axis === 'y' ? b.h : b.w) + BOARD_PAD * 2 : vis;
  const start = b ? (axis === 'y' ? b.y : b.x) - BOARD_PAD : 0;
  const here = axis === 'y' ? -(view.y + dockInset()) / view.z : -view.x / view.z;
  const maxTravel = Math.max(0, size - vis);
  const track = axis === 'y' ? bar.clientHeight : bar.clientWidth;
  if (!track) return null;
  const thumb = Math.max(BOARD_THUMB_MIN, Math.min(track, Math.round(track * (vis / size))));
  const room = Math.max(0, track - thumb);
  const offset = Math.max(0, Math.min(maxTravel, here - start));
  return {
    bar, track, thumb, room, vis, offset, maxTravel, start,
    pos: maxTravel ? (offset / maxTravel) * room : 0,
  };
}

function paintBoardScroll() {
  for (const axis of ['y', 'x']) {
    const m = boardScrollMetrics(axis);
    if (!m) continue;
    const thumb = m.bar.firstElementChild;
    if (!thumb) continue;
    if (axis === 'y') {
      thumb.style.height = m.thumb + 'px';
      thumb.style.top = Math.round(m.pos) + 'px';
    } else {
      thumb.style.width = m.thumb + 'px';
      thumb.style.left = Math.round(m.pos) + 'px';
    }
    m.bar.classList.toggle('full', m.maxTravel < 1);
    m.bar.setAttribute('aria-valuemax', String(Math.round(m.maxTravel)));
    m.bar.setAttribute('aria-valuenow', String(Math.round(m.offset)));
  }
}

// A drag or a click moves the board, so the bars and the board never disagree.
function setBoardScroll(axis, offset) {
  const m = boardScrollMetrics(axis);
  if (!m) return;
  const world = m.start + Math.max(0, Math.min(m.maxTravel, offset));
  if (axis === 'y') view.y = -world * view.z - dockInset();
  else view.x = -world * view.z;
  applyView();
}

function wireBoardScroll(axis) {
  const bar = boardBar(axis);
  if (!bar) return;
  const thumb = bar.firstElementChild;
  if (!thumb) return;
  let drag = null;
  // The bars sit on the board: a press on them must not pan or clear the selection.
  for (const name of ['click', 'mousedown', 'dblclick']) bar.addEventListener(name, (event) => event.stopPropagation());
  thumb.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const m = boardScrollMetrics(axis);
    if (!m) return;
    drag = { from: axis === 'y' ? event.clientY : event.clientX, offset: m.offset };
    try { thumb.setPointerCapture(event.pointerId); } catch { /* no capture */ }
    bar.classList.add('dragging');
  });
  thumb.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const m = boardScrollMetrics(axis);
    if (!m || !m.room) return;
    const moved = (axis === 'y' ? event.clientY : event.clientX) - drag.from;
    setBoardScroll(axis, drag.offset + (moved / m.room) * m.maxTravel);
  });
  const end = () => { drag = null; bar.classList.remove('dragging'); };
  thumb.addEventListener('pointerup', end);
  thumb.addEventListener('pointercancel', end);
  // A click on the track pages the board one screen.
  bar.addEventListener('pointerdown', (event) => {
    if (event.target === thumb) return;
    event.preventDefault();
    event.stopPropagation();
    const m = boardScrollMetrics(axis);
    if (!m) return;
    const rect = bar.getBoundingClientRect();
    const at = axis === 'y' ? event.clientY - rect.top : event.clientX - rect.left;
    if (at >= m.pos && at <= m.pos + m.thumb) return;
    setBoardScroll(axis, m.offset + (at < m.pos ? -1 : 1) * m.vis * 0.85);
  });
  // A wheel over a bar moves the board, and does not zoom it.
  bar.addEventListener('wheel', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const m = boardScrollMetrics(axis);
    if (!m) return;
    const delta = axis === 'y' ? event.deltaY || event.deltaX : event.deltaX || event.deltaY;
    if (!delta) return;
    setBoardScroll(axis, m.offset + (delta * (event.deltaMode === 1 ? 16 : 1)) / view.z);
  }, { passive: false });
  // The keys move the board too, for a keyboard or a mouse that will not work.
  bar.addEventListener('keydown', (event) => {
    const m = boardScrollMetrics(axis);
    if (!m) return;
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setBoardScroll(axis, event.key === 'Home' ? 0 : m.maxTravel);
      return;
    }
    const step = 60 / view.z;
    const page = m.vis * 0.85;
    const map = { ArrowUp: -step, ArrowDown: step, ArrowLeft: -step, ArrowRight: step, PageUp: -page, PageDown: page };
    const move = map[event.key];
    if (move == null) return;
    event.preventDefault();
    setBoardScroll(axis, m.offset + move);
  });
}

for (const axis of ['y', 'x']) wireBoardScroll(axis);
addEventListener('resize', paintBoardScroll);

/* ---------------------------------------------------------------------- frames */
// A frame is SVG drawn round a card: a band outside the card, drawn with lines only,
// so it is see-through and no part of it sits on the card. The puzzle edge is one
// frame. To add another, add an entry to FRAMES: a name and shape(box) in board
// coordinates.
const frameLayer = $('frame-layer');
const frameTop = $('frame-top');

// A frame is a band of this thickness round the card. It grows with the card, like a
// page border, and it sits outside, so no part of it covers the card.
function frameThickness(w, h) {
  return Math.max(12, Math.min(30, Math.round(Math.min(w, h) * 0.11)));
}

// One piece in the middle of a side: a knob out for a tab, a dent in for a socket, or a
// plain line for the outer edge of a picture. The knob and the dent are the same size,
// so a knob fills a dent when two cards join. The head is a circle that meets the side
// with a narrow neck, like the piece of a jigsaw: the neck is narrower than the head.
function frameSide(x0, y0, x1, y1, ox, oy, kind, nw, r) {
  if (kind === 'flat') return ` L ${x1} ${y1}`;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  const dir = kind === 'socket' ? -1 : 1;
  const at = (along, out) => `${(mx + ux * along + ox * out * dir).toFixed(1)} ${(my + uy * along + oy * out * dir).toFixed(1)}`;
  // Sweep 1 curves the piece out of the band (a tab); sweep 0 curves it in (a socket).
  const sweep = kind === 'socket' ? 0 : 1;
  return ` L ${at(-nw, 0)}`
    + ` A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 ${sweep} ${at(nw, 0)}`
    + ` L ${x1} ${y1}`;
}

// The band round a card: an empty band with one piece in the middle of each side, and a
// mitre from each cut corner to the card's corner. Both lines are drawn and nothing is
// filled, so the band is see-through and no part of it sits on the card.
// sides: 'tab' (a knob out), 'socket' (a dent in) or 'flat' (a straight edge), one a
// side. All tabs by default.
function framePath(box, sides = {}) {
  const { x, y, w, h } = box;
  const t = frameThickness(w, h);
  // The head is a circle just outside the band, so it stands out by 0.86 t and its base
  // is 0.59 t wide: a narrow neck and a wide head. A dent is the same size and stays
  // inside the band, so it never cuts the card's edge.
  const hr = t * 0.48;                                       // the head radius
  const hn = Math.sqrt(hr * hr - (t * 0.38) * (t * 0.38));    // half the narrow neck
  const c = Math.round(t * 0.7);   // the corners are cut on the slant, like a frame
  const x0 = x - t;
  const y0 = y - t;
  const x1 = x + w + t;
  const y1 = y + h + t;
  const kind = (side) => (sides[side] === 'socket' ? 'socket' : sides[side] === 'flat' ? 'flat' : 'tab');
  // A corner is cut only where two pieces meet it; a straight outer edge keeps its
  // square corner, as the border of a picture does.
  const cut = (a, b) => (kind(a) === 'flat' || kind(b) === 'flat' ? 0 : c);
  const tl = cut('top', 'left');
  const tr = cut('top', 'right');
  const br = cut('bottom', 'right');
  const bl = cut('bottom', 'left');
  // The outer line: one piece in the middle of every side.
  const outer = `M ${x0 + tl} ${y0}`
    + frameSide(x0 + tl, y0, x1 - tr, y0, 0, -1, kind('top'), hn, hr)
    + ` L ${x1} ${y0 + tr}`
    + frameSide(x1, y0 + tr, x1, y1 - br, 1, 0, kind('right'), hn, hr)
    + ` L ${x1 - br} ${y1}`
    + frameSide(x1 - br, y1, x0 + bl, y1, 0, 1, kind('bottom'), hn, hr)
    + ` L ${x0} ${y1 - bl}`
    + frameSide(x0, y1 - bl, x0, y0 + tl, -1, 0, kind('left'), hn, hr)
    + ' Z';
  // The inner line is the card's own edge, so the band shows its thickness.
  const inner = `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  // A mitre in each cut corner, from the cut to the card, like the joint of a frame.
  const mite = [[tl, x0 + tl / 2, y0 + tl / 2, x, y], [tr, x1 - tr / 2, y0 + tr / 2, x + w, y],
    [br, x1 - br / 2, y1 - br / 2, x + w, y + h], [bl, x0 + bl / 2, y1 - bl / 2, x, y + h]]
    .filter(([d]) => d > 0)
    .map(([, mx, my, cx, cy]) => ` M ${mx} ${my} L ${cx} ${cy}`)
    .join('');
  return `${outer} ${inner}${mite}`;
}

// The inside piece of a picture: a piece on every side, so it always works in the middle.
function frameShape(box, seams = {}) {
  return framePath(box, seams.sides || {});
}

// The border piece of a picture: a piece on every side that touches another card, and a
// straight edge on every side that touches nothing. Fill the picture and the outside is
// straight, so the group reads as one complete picture.
function frameBorderShape(box, seams = {}) {
  const sides = seams.sides || {};
  const joined = seams.joined || {};
  const pick = (side) => (joined[side] ? sides[side] || 'tab' : 'flat');
  return framePath(box, { top: pick('top'), right: pick('right'), bottom: pick('bottom'), left: pick('left') });
}

// The box of a card, from the card itself while it moves, so a frame follows a drag.
function cardBox(note) {
  const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
  const px = (value, fallback) => {
    const num = parseFloat(value);
    return Number.isFinite(num) ? num : fallback;
  };
  return {
    x: px(el && el.style.left, note.x),
    y: px(el && el.style.top, note.y),
    w: px(el && el.style.width, note.w),
    h: px(el && el.style.height, note.h),
  };
}

const FRAMES = {
  puzzle: { name: 'Inside piece', shape: frameShape },
  border: { name: 'Border piece', shape: frameBorderShape },
};

function frameOf(note) {
  return note && note.frame && FRAMES[note.frame] ? note.frame : null;
}

// Pieces snapped to a card move and resize with it.
function framePartners(note) {
  if (!note || !frameOf(note)) return [];
  const anchor = note.frameGroup || note.id;
  return activeNotes().filter((n) => n.id !== note.id && frameOf(n) && (n.frameGroup || n.id) === anchor);
}

// Put two cards in one group. The group id is the id of the card that hosts it, and a
// card that joins brings its own cards with it.
function joinPieces(note, other) {
  const group = other.frameGroup || other.id;
  const mine = note.frameGroup || note.id;
  if (mine !== group) {
    for (const n of activeNotes()) {
      if (n !== note && (n.frameGroup || n.id) === mine) n.frameGroup = group;
    }
    note.frameGroup = group;
  }
  return other;
}

// Two framed cards that touch share one piece. A card joins the group of the card it
// touches, so a group can grow into a row, a chain or a block.
function snapPieces(note) {
  const near = (a, b) => Math.abs(a - b) <= 30;
  const gapOf = (a, b) => frameThickness(a.w, a.h) + frameThickness(b.w, b.h);
  const cx = (n) => n.x + n.w / 2;
  const cy = (n) => n.y + n.h / 2;
  for (const other of activeNotes()) {
    if (other.id === note.id || !frameOf(other)) continue;
    if (near(note.x, other.x + other.w + gapOf(note, other)) && near(cy(note), cy(other))) {
      note.x = other.x + other.w + gapOf(note, other);
      note.y = Math.round(other.y + (other.h - note.h) / 2);
      return joinPieces(note, other);
    }
    if (near(note.y, other.y + other.h + gapOf(note, other)) && near(cx(note), cx(other))) {
      note.y = other.y + other.h + gapOf(note, other);
      note.x = Math.round(other.x + (other.w - note.w) / 2);
      return joinPieces(note, other);
    }
  }
  return null;
}

// The sides of a card that face a joined card, and what each shows: a dent where this
// card is on the left or the top, so the knob of its neighbour fills it, and a knob
// where it is on the right or below. `joined` names the sides that touch another card,
// so a border piece knows its inner sides.
function frameSeams(note, box) {
  const sides = {};
  const joined = {};
  const near = (a, b) => Math.abs(a - b) <= 30;
  const t = frameThickness(box.w, box.h);
  for (const other of framePartners(note)) {
    const ob = cardBox(other);
    const gap = t + frameThickness(ob.w, ob.h);
    const row = near(box.y + box.h / 2, ob.y + ob.h / 2);
    const col = near(box.x + box.w / 2, ob.x + ob.w / 2);
    if (row && near(box.x, ob.x + ob.w + gap)) { sides.left = 'socket'; joined.left = true; }
    if (row && near(box.x + box.w + gap, ob.x)) { sides.right = 'tab'; joined.right = true; }
    if (col && near(box.y, ob.y + ob.h + gap)) { sides.top = 'socket'; joined.top = true; }
    if (col && near(box.y + box.h + gap, ob.y)) { sides.bottom = 'tab'; joined.bottom = true; }
  }
  return { sides, joined };
}

function renderFrames() {
  if (!frameLayer) return;
  const line = [];
  const shown = shownNotes();
  for (const note of shown) {
    const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
    const frame = frameOf(note);
    if (el) el.dataset.frame = frame || '';
    if (!frame) continue;
    const box = cardBox(note);
    const d = FRAMES[frame].shape(box, frameSeams(note, box));
    line.push(`<path d="${d}"></path>`);
  }
  // A frame round a set of cards is one band round the whole selection. It holds every
  // card whose centre is inside it, so a band with no card inside is not drawn.
  for (const frame of boardFrameList()) {
    if (shown.some((note) => frameHolds(frame, note))) line.push(`<path d="${framePath(frame, {})}"></path>`);
  }
  frameLayer.innerHTML = '';
  if (frameTop) frameTop.innerHTML = line.join('');
}

function setFrame(noteId, frame) {
  const note = findActiveNote(noteId);
  if (!note) return;
  const next = frame && FRAMES[frame] ? frame : null;
  mark();
  note.frame = next;
  if ('puzzle' in note) delete note.puzzle;
  if (!next) {
    for (const n of activeNotes()) {
      if (n.frameGroup === note.id || n.id === note.frameGroup) n.frameGroup = null;
    }
  }
  persist();
  renderBoard();
  const hint = next === 'border' ? ' Sides that touch no piece are straight.' : '';
  toast(next ? FRAMES[next].name + ' on.' + hint : 'Frame off.');
}

// A frame round a set of cards: one band round the whole selection, in board
// coordinates, saved with the board. It belongs to the board and not to a card, so a
// card can move inside it and the band stays where the user put it.
function boardFrameList() {
  const page = activePage();
  if (page) {
    if (!Array.isArray(page.frames)) page.frames = [];
    return page.frames;
  }
  if (active.kind === 'inbox') {
    if (!Array.isArray(data.inbox.frames)) data.inbox.frames = [];
    return data.inbox.frames;
  }
  return [];
}

const frameHolds = (frame, box) => box.x + box.w / 2 > frame.x && box.x + box.w / 2 < frame.x + frame.w
  && box.y + box.h / 2 > frame.y && box.y + box.h / 2 < frame.y + frame.h;

// The boxes of the cards the user picked, with the band of a framed card, so a frame
// round the selection sits outside the pieces and does not cross their bands.
function pickedBoxes() {
  const notes = activeNotes();
  const out = [];
  for (const id of selected) {
    const note = notes.find((n) => n.id === id);
    if (!note) continue;
    const box = cardBox(note);
    box.pad = frameOf(note) ? frameThickness(box.w, box.h) : 0;
    out.push(box);
  }
  return out;
}

// The saved frames that hold every picked card.
function framesHoldingPicked() {
  const boxes = pickedBoxes();
  if (!boxes.length) return [];
  return boardFrameList().filter((frame) => boxes.every((box) => frameHolds(frame, box)));
}

function frameSelection() {
  const boxes = pickedBoxes();
  if (boxes.length < 2) {
    toast('Pick two or more cards first.');
    return;
  }
  const x = Math.min(...boxes.map((b) => b.x - b.pad));
  const y = Math.min(...boxes.map((b) => b.y - b.pad));
  const w = Math.max(...boxes.map((b) => b.x + b.w + b.pad)) - x;
  const h = Math.max(...boxes.map((b) => b.y + b.h + b.pad)) - y;
  mark();
  boardFrameList().push({ id: uid(), x, y, w, h });
  persist();
  renderBoard();
  toast('One piece round the selection.');
}

function unframeSelection() {
  const boxes = pickedBoxes();
  if (!boxes.length) return;
  const list = boardFrameList();
  const keep = list.filter((frame) => !boxes.every((box) => frameHolds(frame, box)));
  if (keep.length === list.length) return;
  mark();
  list.length = 0;
  list.push(...keep);
  persist();
  renderBoard();
  toast('The frame is off.');
}

function applyView() {
  canvas.style.transform = `translate(${view.x}px, ${view.y + dockInset()}px) scale(${view.z})`;
  inkLayer.style.transform = canvas.style.transform;
  flowLayer.style.transform = canvas.style.transform;
  flowInside.style.transform = canvas.style.transform;
  pinLayer.style.transform = canvas.style.transform;
  if (frameLayer) frameLayer.style.transform = canvas.style.transform;
  if (frameTop) frameTop.style.transform = canvas.style.transform;
  $('zoom-label').textContent = Math.round(view.z * 100) + '%';
  paintBoardScroll();
}

/* --------------------------------------------------------------- selection */

function selectNote(id, additive = false) {
  if (selInk !== null) {
    selInk = null;
    renderInk();
  }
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
  selInk = null;
  viewParent = null;
  indexStack = [];
  tagFilter = '';
  wordFilter = '';
  persist();
  renderAll();
  fitSoon();
}

treeEl.addEventListener('click', (event) => {
  const libHit = event.target.closest('[data-lib-hit]');
  if (libHit) {
    openLibraryHit(libHit.dataset.libHit, libHit.dataset.libId);
    return;
  }
  if (event.target.closest('[data-lib-search-all]')) {
    openSearchWith(searchEl.value);
    return;
  }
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
  else if (act === 'props-shelf' || act === 'props-binder') openProperties({ kind: 'shelf', id });
  else if (act === 'props-notebook') openProperties({ kind: 'binder', id });
  else if (act === 'props-section') openProperties({ kind: 'folder', id });
  else if (act === 'rename-binder') renameThing('shelf', data.binders.find((b) => b.id === id));
  else if (act === 'rename-notebook') renameThing('binder', data.notebooks.find((n) => n.id === id));
  else if (act === 'rename-section') renameThing('folder', findSection(id));
  else if (act === 'rename-page') renameThing('page', findPage(id)?.page);
  else if (act === 'del-binder') deleteBinder(id);
  else if (act === 'del-notebook') deleteNotebook(id);
  else if (act === 'del-section') deleteSection(id);
  else if (act === 'del-page') deleteBoards([id]);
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
  const page = { id: uid(), name: truncateTitle(String(name).trim()), parentId: pageId, notes: [], links: [], ink: [], frames: [], tree: { ignored: [], order: {} } };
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

const ORG_DELETE_NAME = { shelf: 'Shelf', binder: 'Binder', folder: 'Folder', board: 'Board' };

// A short log of library deletes and restores. The Calendar reads it, so an
// entry stays on the calendar after the item leaves the Deleted list.
function logOrgActivity(action, entry, at) {
  if (!entry || !entry.item) return;
  if (!Array.isArray(data.activity)) data.activity = [];
  data.activity.push({
    id: uid(),
    at: at || nowIso(),
    action,
    kind: entry.kind,
    name: truncateTitle(entry.item.name) || ORG_DELETE_NAME[entry.kind] || 'Item',
    itemId: entry.item.id || '',
    entryId: entry.id || '',
  });
  if (data.activity.length > ACTIVITY_MAX) data.activity.splice(0, data.activity.length - ACTIVITY_MAX);
}

// Keep a deleted shelf, binder, folder or board with all it holds, so the
// library can put the whole branch back.
function archiveOrgItem(kind, item, extra = {}) {
  if (!item || !item.id) return;
  if (!Array.isArray(data.deleted)) data.deleted = [];
  const copy = copyObject(item);
  const at = nowIso();
  const name = truncateTitle(copy.name) || ORG_DELETE_NAME[kind] || 'Item';
  if (!Array.isArray(copy.history)) copy.history = [];
  copy.history.push({ id: uid(), at, action: 'deleted', label: 'Left the library', fields: [] });
  if (copy.history.length > HISTORY_MAX) copy.history.splice(0, copy.history.length - HISTORY_MAX);
  const entry = {
    id: uid(),
    at,
    kind,
    label: 'Deleted ' + kind + ' · ' + name,
    item: copy,
    ...extra,
  };
  data.deleted.push(entry);
  if (data.deleted.length > DELETED_MAX) data.deleted.splice(0, data.deleted.length - DELETED_MAX);
  logOrgActivity('deleted', entry, at);
}

// Put one deleted shelf, binder, folder or board back where it sat. A folder
// needs its binder, and a board needs its folder. A loose binder or a board
// whose parent is gone comes back at the top of its list.
function restoreOrgDeleted(entryId) {
  const list = Array.isArray(data.deleted) ? data.deleted : [];
  const at = list.findIndex((item) => item.id === entryId);
  if (at < 0) return false;
  const entry = list[at];
  const item = entry.item;
  if (!item || !item.id) return false;
  const restoreNow = nowIso();
  const putAt = (arr, index, thing) => {
    const pos = Math.max(0, Math.min(Number.isInteger(index) ? index : arr.length, arr.length));
    arr.splice(pos, 0, thing);
  };
  let restored = [];
  let extra = '';
  if (entry.kind === 'shelf') {
    if (data.binders.some((b) => b.id === item.id)) {
      toast('That shelf is already in the library.');
      return false;
    }
    mark('Put back shelf ' + (item.name || ''), 'restored');
    putAt(data.binders, entry.index, item);
    let attached = 0;
    for (const nbId of entry.binderIds || []) {
      const nb = data.notebooks.find((n) => n.id === nbId);
      if (nb && !nb.binderId) {
        nb.binderId = item.id;
        attached += 1;
      }
    }
    if (attached) extra = ' ' + attached + ' binder' + (attached === 1 ? '' : 's') + ' moved back on it.';
    expanded.add('binder:' + item.id);
    restored = [entry];
  } else if (entry.kind === 'binder') {
    if (data.notebooks.some((n) => n.id === item.id)) {
      toast('That binder is already in the library.');
      return false;
    }
    mark('Put back binder ' + (item.name || ''), 'restored');
    if (item.binderId && !data.binders.some((b) => b.id === item.binderId)) item.binderId = null;
    putAt(data.notebooks, entry.index, item);
    expanded.add('nb:' + item.id);
    restored = [entry];
  } else if (entry.kind === 'folder') {
    if (data.notebooks.some((n) => (n.sections || []).some((s) => s.id === item.id))) {
      toast('That folder is already in the library.');
      return false;
    }
    const book = data.notebooks.find((n) => n.id === entry.notebookId);
    if (!book) {
      toast('Put its binder back first.');
      return false;
    }
    mark('Put back folder ' + (item.name || ''), 'restored');
    if (!Array.isArray(book.sections)) book.sections = [];
    putAt(book.sections, entry.index, item);
    expanded.add('nb:' + book.id);
    expanded.add('sec:' + item.id);
    restored = [entry];
  } else if (entry.kind === 'board') {
    if (findPage(item.id)) {
      toast('That board is already in the library.');
      return false;
    }
    const rootBook = data.notebooks.find((n) => n.id === entry.notebookId);
    const rootSection = rootBook && (rootBook.sections || []).find((s) => s.id === entry.sectionId);
    if (!rootBook || !rootSection) {
      toast('Put its folder back first.');
      return false;
    }
    // A sub-board waits for its parent, so the link back to the parent stays.
    if (item.parentId && !findPage(item.parentId)
      && list.some((other) => other && other.kind === 'board' && other.item && other.item.id === item.parentId)) {
      toast('Put its parent board back first.');
      return false;
    }
    // One Put back brings the board and its deleted sub-boards back together.
    const branch = boardRestoreBranch(list, entry.id);
    mark(branch.length > 1
      ? 'Put back ' + plural(branch.length, 'board')
      : 'Put back board ' + (item.name || ''), 'restored');
    const done = [];
    let stayed = 0;
    for (const part of branch) {
      const thing = part.item;
      let book = data.notebooks.find((n) => n.id === part.notebookId);
      let section = book && (book.sections || []).find((s) => s.id === part.sectionId);
      if (part === entry) {
        book = rootBook;
        section = rootSection;
      }
      if (!book || !section || !thing || !thing.id || findPage(thing.id)) {
        if (part !== entry) stayed += 1;
        continue;
      }
      if (!Array.isArray(section.pages)) section.pages = [];
      putAt(section.pages, part.index, thing);
      if (thing.parentId && !findPage(thing.parentId)) thing.parentId = null;
      expanded.add('nb:' + book.id);
      expanded.add('sec:' + section.id);
      done.push(part);
    }
    fixBoardParents(data);
    const subs = done.length - 1;
    if (subs) extra = ' ' + plural(subs, 'sub-board') + ' put back with it.';
    if (stayed) extra += ' ' + plural(stayed, 'sub-board') + ' stayed in Deleted: put ' + (stayed === 1 ? 'its' : 'their') + ' folder back first.';
    restored = done;
  } else {
    return false;
  }
  for (const done of restored) {
    const idx = list.indexOf(done);
    if (idx >= 0) list.splice(idx, 1);
    logOrgActivity('restored', done, restoreNow);
  }
  persist();
  renderAll();
  toast((ORG_DELETE_NAME[entry.kind] || 'Item') + ' put back.' + extra);
  return true;
}

// Drop every entry in the Deleted list. The step still has Undo, so a click
// does not lose the list until Undo leaves the stack or the page reloads.
function clearOrgDeleted() {
  const list = Array.isArray(data.deleted) ? data.deleted : [];
  if (!list.length) return;
  const question = list.length === 1
    ? 'Clear the deleted item? It leaves the library for good.'
    : `Clear all ${list.length} deleted items? They leave the library for good.`;
  if (!confirm(question)) return;
  mark('Clear Deleted list');
  const count = list.length;
  data.deleted = [];
  persist();
  renderAll();
  toast('Deleted list cleared. ' + plural(count, 'item') + ' removed.');
}

function deleteBinder(id) {
  const binder = data.binders.find((b) => b.id === id);
  if (!binder) return;
  if (!confirm(`Delete the shelf “${binder.name}”? Its binders stay, but become loose.`)) return;
  mark();
  archiveOrgItem('shelf', binder, {
    index: data.binders.findIndex((b) => b.id === id),
    binderIds: data.notebooks.filter((nb) => nb.binderId === id).map((nb) => nb.id),
  });
  for (const nb of data.notebooks) if (nb.binderId === id) nb.binderId = null;
  data.binders = data.binders.filter((b) => b.id !== id);
  expanded.delete('binder:' + id);
  persist();
  renderAll();
  toast('Shelf deleted. Put back from the Deleted panel.');
}

function deleteNotebook(id) {
  const notebook = data.notebooks.find((n) => n.id === id);
  if (!notebook) return;
  if (!confirm(`Delete the binder “${notebook.name}” and every page in it?`)) return;
  mark();
  archiveOrgItem('binder', notebook, {
    index: data.notebooks.findIndex((n) => n.id === id),
    binderId: notebook.binderId || null,
  });
  data.notebooks = data.notebooks.filter((n) => n.id !== id);
  fixBoardParents(data);
  if (active.kind === 'page' && notebook.sections.some((s) => s.pages.some((p) => p.id === active.pageId))) {
    active = { kind: 'inbox' };
    sel = null;
    selected.clear();
    viewParent = null;
    indexStack = [];
  }
  persist();
  renderAll();
  toast('Binder deleted. Put back from the Deleted panel.');
}

function deleteSection(id) {
  const section = findSection(id);
  if (!section) return;
  const notebook = data.notebooks.find((n) => n.sections.some((s) => s.id === id));
  if (!notebook) return;
  if (!confirm(`Delete the folder “${section.name}” and its pages?`)) return;
  mark();
  archiveOrgItem('folder', section, {
    notebookId: notebook.id,
    index: notebook.sections.findIndex((s) => s.id === id),
  });
  notebook.sections = notebook.sections.filter((s) => s.id !== id);
  fixBoardParents(data);
  if (active.kind === 'page' && section.pages.some((p) => p.id === active.pageId)) {
    active = { kind: 'inbox' };
    sel = null;
    selected.clear();
    viewParent = null;
    indexStack = [];
  }
  persist();
  renderAll();
  toast('Folder deleted. Put back from the Deleted panel.');
}

// Delete one board, or many. A board with sub-boards asks one question: keep
// the sub-boards or delete them too. A kept sub-board moves up one level.
async function deleteBoards(ids) {
  const list = [...new Set(ids)].filter((id) => findPage(id));
  if (!list.length) return;
  const picked = new Set(list);
  // A board under another picked board goes with it, so nothing is asked twice.
  const roots = list.filter((id) => {
    let parent = findPage(id).page.parentId || null;
    for (let guard = 0; parent && guard < 60; guard += 1) {
      if (picked.has(parent)) return false;
      parent = findPage(parent)?.page.parentId || null;
    }
    return true;
  });
  let subs = 0;
  for (const id of roots) {
    for (const under of boardDescendants(id)) if (under !== id && !picked.has(under)) subs += 1;
  }
  let mode = 'lift';
  if (subs) {
    mode = await askBoardDelete(list.length, subs);
    if (!mode) return;
  } else if (!confirm(list.length === 1 ? `Delete the board “${findPage(list[0]).page.name}”?` : `Delete ${list.length} boards?`)) {
    return;
  }
  mark();
  const doomed = new Set();
  for (const id of roots) {
    if (mode === 'cascade') {
      for (const under of boardDescendants(id)) doomed.add(under);
    } else {
      const hit = findPage(id);
      const lift = hit.page.parentId && !picked.has(hit.page.parentId) ? hit.page.parentId : null;
      for (const sub of boardChildren(allPages(), id)) {
        if (!doomed.has(sub.page.id)) sub.page.parentId = lift;
      }
      doomed.add(id);
    }
  }
  // Sub-boards go into the list first, so the parent board sits on top of the
  // Deleted list and is easy to put back before its sub-boards.
  for (const id of [...doomed].reverse()) {
    const hit = findPage(id);
    if (!hit) continue;
    const index = hit.section.pages.findIndex((page) => page.id === id);
    archiveOrgItem('board', hit.page, { notebookId: hit.notebook.id, sectionId: hit.section.id, index });
  }
  for (const notebook of data.notebooks) {
    for (const section of notebook.sections) section.pages = section.pages.filter((page) => !doomed.has(page.id));
  }
  for (const id of doomed) {
    boardClosed.delete(id);
    boardSel.delete(id);
  }
  if (active.kind === 'page' && doomed.has(active.pageId)) {
    active = { kind: 'inbox' };
    sel = null;
    selected.clear();
    viewParent = null;
    indexStack = [];
  }
  fixBoardParents(data);
  persist();
  renderAll();
  toast(doomed.size === 1 ? 'Board deleted. Put back from the Deleted panel.' : doomed.size + ' boards deleted. Put back from the Deleted panel.');
}

/* ------------------------------------------------------------------ board */

function boardCenter() {
  const rect = stage.getBoundingClientRect();
  return {
    x: (rect.width / 2 - view.x) / view.z,
    y: (rect.height / 2 - view.y - dockInset()) / view.z,
  };
}

function centerViewOnNote(note) {
  if (!note) return;
  const rect = stage.getBoundingClientRect();
  view.x = rect.width / 2 - (note.x + note.w / 2) * view.z;
  view.y = rect.height / 2 - dockInset() - (note.y + note.h / 2) * view.z;
  applyView();
}

function toBoard(clientX, clientY) {
  const rect = stage.getBoundingClientRect();
  return {
    x: (clientX - rect.left - view.x) / view.z,
    y: (clientY - rect.top - view.y - dockInset()) / view.z,
  };
}

// A loose item is text or a shape that sits on the board by itself. It has no
// card body. Tie a string to it, or make it a card when it has context.
// Scrap paper is the smallest one. It holds one short thought on one line, so
// a few scraps can sit together before they become a loose note.
const LOOSE_BOX = {
  scrap: { w: 230, h: 52 },
  text: { w: 170, h: 44 },
  box: { w: 190, h: 110 },
  circle: { w: 130, h: 130 },
};

const LOOSE_NAME = { scrap: 'Scrap paper', text: 'Loose note', box: 'Loose box', circle: 'Loose circle' };

function looseName(type) {
  return LOOSE_NAME[type] || LOOSE_NAME.text;
}

function makeLoose(type, x, y) {
  const size = LOOSE_BOX[type] || LOOSE_BOX.text;
  const note = makeNote('', x - size.w / 2, y - size.h / 2, size.w, size.h, newColor, { parentId: viewParent || null });
  note.loose = type;
  note.title = '';
  note.text = looseName(type);
  return note;
}

function addLoose(type, at) {
  const size = LOOSE_BOX[type] || LOOSE_BOX.text;
  const base = at ? { x: at[0], y: at[1] } : boardCenter();
  const p = at ? base : freeSpot(base.x, base.y, size.w, size.h);
  mark();
  const note = makeLoose(type, p.x, p.y);
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderBoard();
  if (nudgeIntoPlace(note)) {
    persist();
    renderBoard();
  }
  renderChrome();
  const name = looseName(type).toLowerCase();
  toast(name.charAt(0).toUpperCase() + name.slice(1) + ' added. Drag it, or tie a string to it.');
}

// Scrap paper keeps to one line, so a long paste becomes one short thought.
function oneLine(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

async function editLoose(note) {
  if (!note || !note.loose) return;
  const scrap = note.loose === 'scrap';
  const hint = scrap
    ? 'One thought, three or four words. It stays on one small line.'
    : 'Short text. Leave it empty for a bare shape.';
  const next = await askName(looseName(note.loose), note.text, hint);
  if (next == null) return;
  mark();
  note.text = scrap ? oneLine(next) || 'Scrap paper' : next.trim();
  persist();
  renderBoard();
}

function makeLooseCard(note) {
  if (!note || !note.loose) return;
  mark();
  const title = String(note.text || '').trim() || (note.loose === 'box' || note.loose === 'circle' ? 'New card from shape' : 'New card');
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

// The object bar offers three card sizes. The middle one is the usual card.
const CARD_PRESETS = {
  small: { w: 170, h: 120 },
  card: { w: 230, h: 150 },
  large: { w: 360, h: 240 },
};

// A new box goes to the nearest free place, so it never covers another box.
// A drop point is kept as it is: dropping a scrap on a card is a real move.
const SPOT_GAP = 16;

function spotFree(x, y, w, h, ignoreId) {
  return !shownNotes().some((note) => note.id !== ignoreId && (
    x < note.x + note.w + SPOT_GAP && note.x < x + w + SPOT_GAP
    && y < note.y + note.h + SPOT_GAP && note.y < y + h + SPOT_GAP
  ));
}

// The part of the board on screen, in board units.
function viewBox() {
  const stage = $('stage');
  if (!stage) return null;
  const z = view.z || 1;
  const inset = dockInset();
  return {
    left: -view.x / z + 12,
    top: (-view.y - inset) / z + 12,
    right: (stage.clientWidth - view.x) / z - 12,
    bottom: (stage.clientHeight - view.y - inset) / z - 12,
  };
}

function freeSpot(x, y, w, h, ignoreId) {
  const left = x - w / 2;
  const top = y - h / 2;
  if (spotFree(left, top, w, h, ignoreId)) return { x, y };
  const box = viewBox();
  const stepX = w + SPOT_GAP + 8;
  const stepY = h + SPOT_GAP + 8;
  const offsets = [];
  for (let dy = -5; dy <= 5; dy += 1) {
    for (let dx = -5; dx <= 5; dx += 1) offsets.push([dx, dy]);
  }
  offsets.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
  let fallback = null;
  for (const [dx, dy] of offsets) {
    if (!dx && !dy) continue;
    const nx = left + dx * stepX;
    const ny = top + dy * stepY;
    if (!spotFree(nx, ny, w, h, ignoreId)) continue;
    // A spot on screen is better than a free spot off the edge.
    if (box && nx >= box.left && ny >= box.top && nx + w <= box.right && ny + h <= box.bottom) {
      return { x: nx + w / 2, y: ny + h / 2 };
    }
    if (!fallback) fallback = { x: nx + w / 2, y: ny + h / 2 };
  }
  // The ring can step over a free spot. Look across the screen too, nearest
  // to the middle first, so a new card stays in view.
  if (box && box.right - box.left >= w && box.bottom - box.top >= h) {
    const xs = [];
    const ys = [];
    for (let sx = box.left; sx + w <= box.right; sx += 40) xs.push(sx);
    for (let sy = box.top; sy + h <= box.bottom; sy += 40) ys.push(sy);
    xs.sort((a, b) => Math.abs(a + w / 2 - x) - Math.abs(b + w / 2 - x));
    ys.sort((a, b) => Math.abs(a + h / 2 - y) - Math.abs(b + h / 2 - y));
    for (const sy of ys) {
      for (const sx of xs) {
        if (spotFree(sx, sy, w, h, ignoreId)) return { x: sx + w / 2, y: sy + h / 2 };
      }
    }
  }
  return fallback || { x, y };
}

// A snapshot of where every card sits, so a push can count moved cards and
// show how far a string stretched.
function boardSnapshot(notes = shownNotes()) {
  return new Map(notes.map((note) => [note.id, { x: note.x, y: note.y, w: note.w, h: note.h }]));
}

function cardsMovedSince(before, ignoreId = '') {
  let moved = 0;
  for (const [id, old] of before) {
    if (id === ignoreId) continue;
    const now = findActiveNote(id);
    if (now && (Math.abs(now.x - old.x) > 0.5 || Math.abs(now.y - old.y) > 0.5)) moved += 1;
  }
  return moved;
}

// Where a string end sits on a card rectangle, for the stretch measure.
function stretchEnd(link, side, rect) {
  const anchor = side === 'from' ? link.fromAnchor : link.toAnchor;
  const spot = side === 'from' ? link.fromSpot : link.toSpot;
  if (anchor === 'group') return [rect.x + rect.w / 2, rect.y];
  return spotPoint(rect, spot);
}

// A push moved a card far: put a stretch note on each string that got longer.
// The note is a screen mark only. It fades by itself and is never saved.
function rememberStretch(before) {
  stretchMarks.clear();
  const notes = shownNotes();
  const byId = new Map(notes.map((note) => [note.id, note]));
  for (const link of activeLinks()) {
    const a = byId.get(link.from);
    const b = byId.get(link.to);
    const oa = before.get(link.from);
    const ob = before.get(link.to);
    if (!a || !b || !oa || !ob) continue;
    const startA = stretchEnd(link, 'from', oa);
    const startB = stretchEnd(link, 'to', ob);
    const endA = stretchEnd(link, 'from', a);
    const endB = stretchEnd(link, 'to', b);
    const was = Math.hypot(startB[0] - startA[0], startB[1] - startA[1]);
    const isNow = Math.hypot(endB[0] - endA[0], endB[1] - endA[1]);
    const px = Math.round(isNow - was);
    if (px >= STRETCH_MIN) stretchMarks.set(link.id, { px, until: Date.now() + STRETCH_SHOW_MS });
  }
  clearTimeout(stretchTimer);
  stretchTimer = 0;
  if (stretchMarks.size) {
    stretchTimer = setTimeout(() => {
      stretchTimer = 0;
      stretchMarks.clear();
      drawFlowLines();
    }, STRETCH_SHOW_MS + 60);
  }
}

// A card can grow when its text lands. Move it once more if it now covers
// another card. The card keeps its place when the spot is still free.
// A card grows over the cards under it: each one moves down to keep its gap,
// and a card under that one moves down too. Returns the count that moved.
function pushCardsUnder(note) {
  const notes = shownNotes().filter((n) => n.id !== note.id).sort((a, b) => a.y - b.y);
  const low = new Map([[note.id, note]]);
  let moved = 0;
  for (let pass = 0; pass < 60; pass += 1) {
    let hit = false;
    for (const other of notes) {
      if (low.has(other.id)) continue;
      // A card that starts above the grown card is not in the way.
      if (other.y <= note.y + 2) continue;
      // The place under every card in the way, not only the first one, so two
      // cards never land on the same spot. A card already moved down counts
      // too: it stands where the growth reaches.
      let need = other.y;
      for (const above of low.values()) {
        const across = other.x < above.x + above.w + 8 && above.x < other.x + other.w + 8;
        if (!across) continue;
        const gap = other.y - (above.y + above.h);
        if (gap >= 8) continue;
        need = Math.max(need, above.y + above.h + 8);
      }
      if (need > other.y) {
        other.y = Math.round(need);
        low.set(other.id, other);
        moved += 1;
        hit = true;
      }
    }
    if (!hit) break;
  }
  return moved;
}

// A card that gets wider moves the cards on its right sideways, with a gap,
// and a card pushed sideways moves the next one too. Returns the count moved.
function pushCardsRight(note) {
  const notes = shownNotes().filter((n) => n.id !== note.id).sort((a, b) => a.x - b.x);
  const pushed = new Map([[note.id, note]]);
  let moved = 0;
  for (let pass = 0; pass < 60; pass += 1) {
    let hit = false;
    for (const other of notes) {
      if (pushed.has(other.id)) continue;
      let need = other.x;
      let beside = false;
      for (const left of pushed.values()) {
        // Only a card on the right moves sideways. Cards on the left keep their place.
        if (other.x <= left.x + 10) continue;
        const across = other.y < left.y + left.h && left.y < other.y + other.h;
        if (!across) continue;
        beside = true;
        need = Math.max(need, left.x + left.w + 8);
      }
      if (!beside) continue;
      if (need > other.x) {
        other.x = Math.round(need);
        pushed.set(other.id, other);
        moved += 1;
        hit = true;
      }
    }
    if (!hit) break;
  }
  return moved;
}

// A card that shrinks lets the cards it pushed come back up: each card under it
// moves up by as much as the card lost, and never more than the gap allows. A
// gap the person made stays a gap. Returns the count that moved.
function pullCardsUp(note, lost) {
  if (!(lost > 2)) return 0;
  const notes = shownNotes().filter((n) => n.id !== note.id).sort((a, b) => a.y - b.y);
  const low = new Map([[note.id, note]]);
  let moved = 0;
  for (let pass = 0; pass < 60; pass += 1) {
    let hit = false;
    for (const other of notes) {
      if (low.has(other.id)) continue;
      // A card that starts above the shrunk card stays where it is.
      if (other.y <= note.y + 2) continue;
      // The smallest gap rules: a card may come up until it has its gap back,
      // but never into a card above it.
      let up = Infinity;
      let under = false;
      for (const above of low.values()) {
        const across = other.x < above.x + above.w + 8 && above.x < other.x + other.w + 8;
        if (!across) continue;
        under = true;
        const gap = other.y - (above.y + above.h);
        up = Math.min(up, gap - 8);
      }
      // A card in another column does not move.
      if (!under) continue;
      up = Math.min(up, lost);
      if (up >= 3) {
        other.y = Math.round(other.y - up);
        low.set(other.id, other);
        moved += 1;
        hit = true;
      }
    }
    if (!hit) break;
  }
  return moved;
}

// The full height the words of a card need, with no card under it in the way.
// The card grows from its own height, so a short box does not jump to the roof.
function wantedHeight(note) {
  // A card with a picture keeps its size: the picture fits the box, and the
  // words scroll in what is left. The grow button is the way to make it taller.
  if (note.capture && note.capture.image && !note.capture.picGrow) return note.h;
  const el = canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`);
  if (!el) return note.h;
  return fitElementSize(el, note.w, note.h).h;
}

// The card takes the room its words need, and the cards under it move down.
function growOverCards(note) {
  const want = wantedHeight(note);
  if (want <= note.h + 1) return false;
  const before = boardSnapshot();
  note.h = want;
  pushCardsUnder(note);
  rememberStretch(before);
  return true;
}

function nudgeIntoPlace(note) {
  if (!note) return false;
  const spot = freeSpot(note.x + note.w / 2, note.y + note.h / 2, note.w, note.h, note.id);
  const nx = spot.x - note.w / 2;
  const ny = spot.y - note.h / 2;
  if (Math.abs(nx - note.x) < 1 && Math.abs(ny - note.y) < 1) return false;
  note.x = nx;
  note.y = ny;
  return true;
}

function addCardAt(preset, at) {
  const size = CARD_PRESETS[preset] || CARD_PRESETS.card;
  const base = at ? { x: at[0], y: at[1] } : boardCenter();
  const p = at ? base : freeSpot(base.x, base.y, size.w, size.h);
  mark();
  const note = makeNote('', p.x - size.w / 2, p.y - size.h / 2, size.w, size.h, newColor, { parentId: viewParent || null });
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderBoard();
  if (nudgeIntoPlace(note)) {
    persist();
    renderBoard();
  }
  renderChrome();
  openEditor(note.id);
}

function addGroupAt(at) {
  const base = at ? { x: at[0], y: at[1] } : boardCenter();
  const p = at ? base : freeSpot(base.x, base.y, 260, 170);
  mark();
  const note = makeIndex('New group', p.x - 130, p.y - 85, viewParent || null, newColor);
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderAll();
  if (nudgeIntoPlace(note)) {
    persist();
    renderAll();
  }
  toast('Group added. Rename it, then drop ideas on it.');
}

function addNoteAt(x, y) {
  const p = freeSpot(x, y, 230, 150);
  mark();
  const note = makeNote('', p.x - 115, p.y - 75, 230, 150, newColor, { parentId: viewParent || null });
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderBoard();
  if (nudgeIntoPlace(note)) {
    persist();
    renderBoard();
  }
  renderChrome();
  openEditor(note.id);
}

function centerNote() {
  const p = boardCenter();
  addNoteAt(p.x, p.y);
}

/* --------------------------------------------------------------- rich editor */

/* ------------------------------------------------- insert: clip art, copies */

// The clip-art window is the shared picker (js/vendor/clipart-picker.js), so it
// reads the same server data as every other Craft app.

function closeClipPop() {
  document.querySelectorAll('.clip-pop, .clip-veil').forEach((el) => el.remove());
}

// Point the shared picker at a clip-art server, kept where it looks for it.
function clipartDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('craft-clipart', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveClipartServer(url) {
  const db = await clipartDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(url, 'server');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function openClipartServer() {
  const typed = await askName('Clip-art server', '', 'The address of your clip-art server');
  if (!typed) return;
  const base = String(typed).trim().replace(/\/+$/, '');
  try {
    const res = await fetch(base + '/api/info');
    const info = await res.json();
    if (!info || !info.server) throw new Error('not a clip-art server');
    await saveClipartServer(base);
    toast('Clip-art server set: ' + base.replace(/^https?:\/\//, ''));
  } catch (error) {
    toast('That address did not answer as a clip-art server.');
  }
}

// The note window is modal: the rest of the page does nothing while it is open.
// The picker takes the place for its window (into). Give it the note window.
// Without this, a click on a picture in the picker does nothing.
function keepClipartInNoteWindow() {
  const picker = window.CraftClipartPicker;
  if (!picker || !picker.open || picker.inNoteWindow) return;
  const open = picker.open;
  picker.open = function openInsideNoteWindow(options) {
    const opts = options || {};
    const into = opts.into || (editorDialog.open ? editorDialog : document.body);
    return open.call(this, { ...opts, into });
  };
  picker.inNoteWindow = true;
}

keepClipartInNoteWindow();

// The shared editor puts its small windows (table size, symbols, background) on
// the page. The note window is modal, so move them inside it as they appear.
new MutationObserver((list) => {
  if (!editorDialog || !editorDialog.open) return;
  for (const record of list) {
    for (const node of record.addedNodes) {
      if (node.nodeType !== 1 || !node.classList.contains('cre-pop')) continue;
      if (node.parentElement === editorDialog) continue;
      const host = node.parentElement;
      // An ask has a dark cover round it: move the cover, so the whole asks works.
      editorDialog.append(host && host !== document.body && !host.classList.contains('cre-pop') ? host : node);
    }
  }
}).observe(document.body, { childList: true });

// A copy of a document on this board goes into the text at the cursor.
function noteCopyHtml(note) {
  const title = esc(displayTitle(note));
  const body = note.html
    ? sanitizeRich(note.html)
    : String(note.text || '')
        .split(/\n{2,}/)
        .map((part) => `<p>${esc(part).replace(/\n/g, '<br>')}</p>`)
        .join('');
  return `<p><strong>${title}</strong></p>${body}<p></p>`;
}

function openDocPicker(tools) {
  closeClipPop();
  const docs = activeNotes().filter((n) => (n.class === 'note' || n.class === 'index') && (n.doc || String(n.text || '').trim() || n.html));
  const files = editorAttachments.filter((item) => String(item.type).startsWith('image/'));
  const veil = document.createElement('div');
  veil.className = 'clip-veil';
  const pop = document.createElement('div');
  pop.className = 'clip-pop';
  const rows = docs.length
    ? docs.map((n, i) => `<button type="button" class="doc-row" data-doc="${i}"><b>${esc(displayTitle(n))}</b><span>${esc(n.doc ? 'Document' : n.class === 'index' ? 'Group' : 'Note')}</span></button>`).join('')
    : '<p class="clip-empty">No documents on this board yet.</p>';
  const pics = files.length
    ? `<span class="clip-group">Pictures in this note</span><div class="clip-grid">${files
        .map((item, i) => `<button type="button" class="clip-item" data-file="${i}" title="${esc(item.name)}"><img src="${item.data}" alt="${esc(item.name)}" /></button>`)
        .join('')}</div>`
    : '';
  pop.innerHTML = `<div class="clip-head"><b>Put a copy in the text</b><button type="button" class="clip-x" aria-label="Close">×</button></div>
    <div class="clip-body"><span class="clip-group">Documents on this board</span>${rows}${pics}</div>`;
  pop.querySelector('.clip-x').addEventListener('click', closeClipPop);
  veil.addEventListener('click', closeClipPop);
  pop.addEventListener('click', (event) => {
    const doc = event.target.closest('[data-doc]');
    const file = event.target.closest('[data-file]');
    const html = doc
      ? noteCopyHtml(docs[Number(doc.dataset.doc)])
      : file
        ? `<p><img src="${files[Number(file.dataset.file)].data}" alt="${esc(files[Number(file.dataset.file)].name)}" style="max-width:100%"></p><p></p>`
        : '';
    if (!html) return;
    closeClipPop();
    tools.backSel();
    document.execCommand('insertHTML', false, html);
    tools.changed();
  });
  (editorDialog.open ? editorDialog : document.body).append(veil, pop);
}

if (window.CraftEditor && window.CraftEditor.register) {
  window.CraftEditor.register('syncraft-copy-document', {
    group: 'insert',
    make: (tools) => tools.btn('Board doc', 'Put a copy of a document from this board, or a picture from this note, into the text', () => openDocPicker(tools)),
  });
}

function openEditor(id, opts = {}) {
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
  renderEditorDoc(note);
  renderEditorCards(note);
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
  paintEditorColors();
  editorCaptureNote.hidden = !note.capture;
  editorCaptureNote.textContent = note.capture ? `Captured ${note.capture.type}` : '';
  editorAttachments = cleanAttachments(note.attachments);
  renderEditorAttachments();
  setAttachOpen(true);
  const capture = note.capture || {};
  editorPicture = {
    image: String(capture.image || ''),
    fileName: String(capture.fileName || ''),
    mime: String(capture.mime || ''),
    picX: Number.isFinite(capture.picX) ? capture.picX : 50,
    picY: Number.isFinite(capture.picY) ? capture.picY : 50,
    picZoom: Number.isFinite(capture.picZoom) && capture.picZoom > 0 ? capture.picZoom : 1,
    picGrow: Boolean(capture.picGrow),
    picOnly: Boolean(capture.picOnly),
    picFit: Boolean(capture.picFit),
    alt: String(capture.alt || ''),
  };
  editorPictureDirty = false;
  renderEditorPicture();
  const chartOpts = (note.chart && note.chart.opts) || {};
  editorChart = note.chart
    ? {
      type: note.chart.type || 'bar',
      data: chartSeries(note).map((item) => ({ label: item.label, value: item.value })),
      opts: { values: Boolean(chartOpts.values), grid: Boolean(chartOpts.grid), legend: Boolean(chartOpts.legend), sort: Boolean(chartOpts.sort) },
    }
    : null;
  renderEditorChart();
  editorDetails = {
    type: capture.type && CAPTURE_TYPES.includes(capture.type) ? capture.type : '',
    form: FORM_NAMES.includes(capture.form) ? capture.form : 'Idea',
    link: capture.linkId ? { id: String(capture.linkId), label: capture.linkLabel || 'Linked item', kind: capture.linkKind || '' } : null,
    dirty: false,
  };
  renderEditorDetails();
  editorInkCleared = false;
  renderEditorInk();
  resetEditorHistory();
  const heading = $('editor-heading');
  if (heading) {
    const name = String(note.title || '').trim();
    heading.textContent = name ? 'Edit \u201c' + (name.length > 48 ? name.slice(0, 48) + '\u2026' : name) + '\u201d' : 'Edit the card';
  }
  showEditorTab(opts.tab || 'text');
  editorApi = window.CraftEditor.mount(editorMount, {
    html: note.html ? sanitizeRich(note.html) : textToHtml(note.text),
    groups: ['file', 'style', 'font', 'paragraph', 'insert', 'table', 'history'],
    height: '',
    pictureMax: 400000,
    app: 'Syncraft',
    // File > Save (and Ctrl+S) saves the note and keeps the window open.
    saveText: 'Save the note',
    savedText: 'Note saved.',
    onSave: async () => {
      if (!saveEditor(false)) throw new Error('the note was not saved');
    },
    scripts: { symbols: [], barcode: [] },
    // No barcode engine ships with this app, so no Barcode button.
    barcode: false,
    // The note window is modal: its own small windows (Link, Table, Symbols, Background)
    // must go inside it, or they do nothing.
    into: editorDialog,
    ask: (title, text, options) => askName(title, (options && options.input && options.input.value) || '', text || ''),
    toast: (message) => toast(message),
  });
  editorDialog.showModal();
  editorDialog.scrollTop = 0;
  requestAnimationFrame(() => {
    editorApi?.focus();
    editorDialog.scrollTop = 0;
    refreshEditorPreview();
  });
}

// A document card keeps its lines in the document, not in the text box, so the
// card window lists them. A click on a line closes the window and opens that
// line for a change on the board, where the line keeps its kind, its marks and
// its pins.
function renderEditorDoc(note) {
  if (!editorDocEl) return;
  const lines = note && note.doc ? note.doc.sections || [] : [];
  if (!note || !note.doc) {
    editorDocEl.hidden = true;
    editorDocEl.replaceChildren();
    return;
  }
  editorDocEl.hidden = false;
  const head = document.createElement('div');
  head.className = 'edoc-head';
  head.textContent = 'Document card · ' + lines.length + (lines.length === 1 ? ' line' : ' lines')
    + (editorDocDraft === null ? ' · click a line to change it on the board.' : ' · a box holds the whole document.');
  if (editorDocDraft === null) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'btn small';
    edit.textContent = 'Change the lines here';
    edit.title = 'Change the whole document in this window. Each row keeps its kind.';
    edit.addEventListener('click', () => {
      editorDocDraft = lines.map((line) => String(line.text || '')).join('\n');
      renderEditorDoc(note);
      editorDocEl.querySelector('.edoc-area')?.focus();
    });
    head.append(edit);
  } else {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn small';
    back.textContent = 'Back to the list';
    back.addEventListener('click', () => {
      editorDocDraft = null;
      renderEditorDoc(note);
    });
    head.append(back);
  }
  if (editorDocDraft !== null) {
    const area = document.createElement('textarea');
    area.className = 'edoc-area';
    area.rows = Math.min(14, Math.max(4, lines.length));
    area.spellcheck = true;
    area.value = editorDocDraft;
    area.setAttribute('aria-label', 'The lines of this document, one for each row');
    area.addEventListener('input', () => { editorDocDraft = area.value; });
    const hint = document.createElement('p');
    hint.className = 'edoc-hint';
    hint.textContent = 'One row for each line. Save keeps them; a row keeps its kind, its marks and its pins. Cancel drops them.';
    editorDocEl.replaceChildren(head, area, hint);
    return;
  }
  const list = document.createElement('div');
  list.className = 'edoc-list';
  for (const line of lines) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'edoc-row';
    row.style.setProperty('--edoc-depth', String(Math.min(6, Number(line.level || line.depth) || 0)));
    const kind = document.createElement('span');
    kind.className = 'edoc-kind';
    kind.textContent = String(line.kind || 'text').slice(0, 9);
    const words = document.createElement('span');
    words.className = 'edoc-text';
    words.textContent = String(line.text || line.title || '').trim() || '(an empty line)';
    row.append(kind, words);
    row.addEventListener('click', () => openDocLineFromWindow(note.id, line.id));
    list.append(row);
  }
  editorDocEl.replaceChildren(head, list);
}

function openDocLineFromWindow(noteId, secId) {
  editorDialog.close();
  requestAnimationFrame(() => openDocLineOnBoard(noteId, secId));
}

function openDocLineOnBoard(noteId, secId) {
  const row = canvas.querySelector('.doc-sec[data-sec="' + CSS.escape(secId) + '"]');
  const span = row && row.querySelector('.doc-text');
  if (!span) {
    toast('That line is not on the board now.');
    return;
  }
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  editDocSection(noteId, span);
}

// Properties sends a person to the right place: the card window on the tab
// that holds the part, or the line or row on the board.
function openPartFromProps(noteId, part) {
  const dialog = $('props-dialog');
  if (dialog && dialog.open) dialog.close();
  const tabs = { title: 'text', text: 'text', picture: 'picture', files: 'files', chart: 'chart', ink: 'ink', details: 'details' };
  requestAnimationFrame(() => {
    if (part === 'list') {
      const row = canvas.querySelector('.note[data-id="' + CSS.escape(noteId) + '"] .list-text');
      if (row) {
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        editListItem(noteId, row);
      } else toast('That list is not on the board now.');
      return;
    }
    openEditor(noteId, { tab: tabs[part] || 'text' });
    if (part === 'title') {
      setTimeout(() => {
        const title = $('editor-title');
        if (title) {
          title.focus();
          title.select();
        }
      }, 240);
    }
  });
}

// The drafted lines go back into the document. A row that stays keeps its id,
// its kind, its depth, its marks and its highlight, so a pin still finds it.
function applyDocDraft(note, lines) {
  const old = note.doc.sections || [];
  note.doc.sections = lines.map((text, index) => {
    const kept = old[index];
    if (kept) return { ...kept, text };
    return { id: uid(), kind: 'p', text, depth: 0 };
  });
}

// The cards that use this card: a card pinned to one of its document lines, and
// a card tied to it by a string. The words of those cards change on the board,
// so each row has a button that closes this window and opens that card there.
function renderEditorCards(note) {
  const box = $('editor-cards');
  if (!box) return;
  if (!note) {
    box.replaceChildren();
    return;
  }
  const notes = activeNotes();
  const links = activeLinks();
  const byId = new Map(notes.map((item) => [item.id, item]));
  const rows = [];
  const seen = new Set([note.id]);
  const lines = note.doc ? note.doc.sections || [] : [];
  for (const other of notes) {
    const ex = other.excerpt;
    if (!ex || (ex.docId || ex.cardId) !== note.id) continue;
    if (seen.has(other.id)) continue;
    seen.add(other.id);
    const at = lines.findIndex((line) => line.id === ex.sectionId);
    const words = at >= 0 ? String(lines[at].text || lines[at].title || '').trim().slice(0, 46) : '';
    rows.push({ note: other, why: at >= 0 ? 'pinned to line ' + (at + 1) + (words ? ' · ' + words : '') : 'pinned to this card' });
  }
  for (const link of links) {
    const otherId = link.from === note.id ? link.to : link.to === note.id ? link.from : '';
    if (!otherId || seen.has(otherId) || !byId.has(otherId)) continue;
    seen.add(otherId);
    rows.push({ note: byId.get(otherId), why: 'string #' + (link.no || '?') + (link.two ? ' · two-way' : '') });
  }
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = note.doc
      ? 'No card uses this document yet. Right-click a line and choose Pin, or drag a string from a card.'
      : 'No card ties to this card yet. Drag a string from this card to another card.';
    box.replaceChildren(empty);
    return;
  }
  const head = document.createElement('div');
  head.className = 'edoc-head';
  head.textContent = rows.length + (rows.length === 1 ? ' card uses this card' : ' cards use this card');
  box.replaceChildren(head);
  for (const row of rows) {
    const line = document.createElement('div');
    line.className = 'card-go-row';
    const num = document.createElement('span');
    num.className = 'edoc-kind';
    num.textContent = shortCode(row.note.id);
    const name = document.createElement('span');
    name.className = 'card-go-name';
    const title = document.createElement('b');
    title.textContent = row.note.title || displayTitle(row.note);
    const why = document.createElement('span');
    why.className = 'card-go-why';
    why.textContent = row.why;
    name.append(title, why);
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn small';
    go.dataset.goCard = row.note.id;
    go.textContent = 'Go to';
    go.title = 'Close this window and pick that card on the board.';
    line.append(num, name, go);
    box.append(line);
  }
}

function goToCardFromWindow(id) {
  editorDialog.close();
  requestAnimationFrame(() => {
    const note = findActiveNote(id);
    if (!note) {
      toast('That card is not on this board now.');
      return;
    }
    selectNote(note.id);
    centerViewOnNote(note);
    renderBoard();
    toast('That card is picked on the board. Double-click it to change it.');
  });
}

$('editor-cards')?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-go-card]');
  if (btn) goToCardFromWindow(btn.dataset.goCard);
});

// The card's words at a glance in Properties, for a plain card and for a
// document card.
function noteTextPreview(note) {
  if (note.doc && (note.doc.sections || []).length) {
    const lines = note.doc.sections
      .filter((line) => String(line.text || '').trim())
      .slice(0, 6)
      .map((line) => '<span class="prop-line">' + esc(String(line.text).trim().slice(0, 90)) + '</span>');
    return '<span class="prop-quiet">Document · ' + note.doc.sections.length + ' lines · change a line on the board</span>'
      + (lines.length ? '<br>' + lines.join('<br>') : '');
  }
  const text = String(note.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '<span class="prop-quiet">No text</span>';
  return esc(text.slice(0, 260)) + (text.length > 260 ? '…' : '');
}

// The picture and the chart of the open card are drafts. Save writes them,
// and Cancel leaves the card as it was.
let editorPicture = null;
// The lines of a document card, as a draft while the card window is open.
let editorDocDraft = null;
let editorPictureDirty = false;
let editorChart = null;
let editorInkCleared = false;
let editorDetails = null;
let editorPreviewTimer = 0;

/* Undo and redo inside the window. One step is one change the user makes;
   fast typing in one field joins into a single step. Nothing here touches the
   card until Save, and Cancel drops every step. */
let editorStates = [];
let editorAt = -1;
let editorStepKind = null;
let editorStepAt = 0;
let editorReady = false;
let editorRestoring = false;

function paintEditorColors() {
  renderColorPicker(editorColorsEl, editorColor, (color) => {
    editorColor = color;
    editorStep('color');
    scheduleEditorPreview();
  });
}

function editorSnapshot() {
  return {
    title: editorTitle.value,
    subcategory: editorSubcategoryEl.value,
    info: editorInfoEl.value,
    tags: editorTagsEl.value,
    stage: editorStageEl.value,
    todos: editorTodosEl.value,
    color: editorColor,
    picture: editorPicture ? { ...editorPicture } : null,
    pictureDirty: editorPictureDirty,
    chart: editorChart ? { type: editorChart.type, data: editorChart.data.map((item) => ({ ...item })), opts: { ...editorChart.opts } } : null,
    details: editorDetails ? { type: editorDetails.type, form: editorDetails.form, link: editorDetails.link ? { ...editorDetails.link } : null, dirty: editorDetails.dirty } : null,
    inkCleared: editorInkCleared,
    files: editorAttachments,
    filesKey: editorAttachments.map((item) => item.id).join(','),
  };
}

// The files can hold pictures, so the compare looks at their names, not their data.
function sameEditorState(a, b) {
  if (!a || !b) return a === b;
  const text = (state) => JSON.stringify({ ...state, files: null });
  return text(a) === text(b);
}

function resetEditorHistory() {
  editorStates = [editorSnapshot()];
  editorAt = 0;
  editorStepKind = null;
  editorReady = true;
  renderEditorHistory();
}

// Typing in one field joins into a single step. A click is always its own step.
const EDITOR_JOIN = new Set(['title', 'subcategory', 'info', 'tags', 'todos', 'alt', 'chart-values', 'picture-size', 'picture-drag']);

function commitEditorState(kind) {
  if (!editorReady || editorRestoring || editorAt < 0) return;
  const snap = editorSnapshot();
  if (sameEditorState(snap, editorStates[editorAt])) return;
  const now = Date.now();
  const join = EDITOR_JOIN.has(kind) && kind === editorStepKind && now - editorStepAt < 800 && editorAt === editorStates.length - 1;
  if (join) {
    editorStates[editorAt] = snap;
  } else {
    editorStates = editorStates.slice(0, editorAt + 1);
    editorStates.push(snap);
    if (editorStates.length > 60) editorStates.shift();
    editorAt = editorStates.length - 1;
  }
  editorStepKind = kind;
  editorStepAt = now;
  renderEditorHistory();
}

// Called by the parts that draw themselves, so a change is one step.
function editorStep(kind) {
  if (editorReady && !editorRestoring) commitEditorState(kind);
}

function renderEditorHistory() {
  const undo = $('editor-undo');
  const redo = $('editor-redo');
  if (undo) undo.disabled = editorAt <= 0;
  if (redo) redo.disabled = editorAt < 0 || editorAt >= editorStates.length - 1;
}

function restoreEditorState(snap) {
  if (!snap) return;
  editorRestoring = true;
  editorTitle.value = snap.title;
  editorSubcategoryEl.value = snap.subcategory;
  editorInfoEl.value = snap.info;
  editorTagsEl.value = snap.tags;
  editorStageEl.value = snap.stage;
  editorTodosEl.value = snap.todos;
  editorColor = snap.color;
  paintEditorColors();
  editorPicture = snap.picture ? { ...snap.picture } : null;
  editorPictureDirty = snap.pictureDirty;
  editorChart = snap.chart ? { type: snap.chart.type, data: snap.chart.data.map((item) => ({ ...item })), opts: { ...snap.chart.opts } } : null;
  editorDetails = snap.details ? { ...snap.details, link: snap.details.link ? { ...snap.details.link } : null } : null;
  editorInkCleared = snap.inkCleared;
  editorAttachments = [...snap.files];
  renderEditorAttachments();
  renderEditorPicture();
  renderEditorChart();
  renderEditorDetails();
  renderEditorInk();
  refreshEditorPreview();
  editorRestoring = false;
}

function undoEditor() {
  if (editorAt <= 0) return;
  editorAt -= 1;
  editorStepKind = null;
  restoreEditorState(editorStates[editorAt]);
  renderEditorHistory();
}

function redoEditor() {
  if (editorAt < 0 || editorAt >= editorStates.length - 1) return;
  editorAt += 1;
  editorStepKind = null;
  restoreEditorState(editorStates[editorAt]);
  renderEditorHistory();
}

// One window, one tab for each kind of thing a card can hold.
function showEditorTab(name) {
  const wanted = ['text', 'details', 'picture', 'files', 'chart', 'ink', 'cards'].includes(name) ? name : 'text';
  for (const btn of editorDialog.querySelectorAll('[data-editor-tab]')) {
    const on = btn.dataset.editorTab === wanted;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  for (const pane of editorDialog.querySelectorAll('[data-editor-pane]')) {
    pane.hidden = pane.dataset.editorPane !== wanted;
  }
  if (wanted === 'files') setAttachOpen(true);
  if (wanted === 'cards') renderEditorCards(findActiveNote(editorNoteId));
  editorDialog.scrollTop = 0;
  refreshEditorPreview();
}

// The preview shows the card as it will look on the board. The card keeps its
// own size and ratio; the preview only makes it smaller to fit this window.
function editorPreviewNote() {
  const note = findActiveNote(editorNoteId);
  if (!note) return null;
  const draft = JSON.parse(JSON.stringify(note));
  const title = String(editorTitle.value || '').trim();
  if (title) draft.title = title;
  if (isColor(editorColor)) draft.color = editorColor;
  if (editorPictureDirty) {
    if (editorPicture && editorPicture.image) {
      if (!draft.capture) {
        draft.capture = { type: 'Image', form: CAPTURE_FORM.Image || 'Sketch', linkId: null, linkLabel: '', linkKind: '', fileName: '', mime: '', image: '' };
      }
      draft.capture.image = editorPicture.image;
      draft.capture.fileName = editorPicture.fileName || '';
      draft.capture.picX = picturePlace(editorPicture).x;
      draft.capture.picY = picturePlace(editorPicture).y;
      draft.capture.picZoom = picturePlace(editorPicture).z;
      draft.capture.picGrow = Boolean(editorPicture.picGrow);
      draft.capture.picOnly = Boolean(editorPicture.picOnly);
      draft.capture.picFit = Boolean(editorPicture.picFit);
      draft.capture.alt = String(editorPicture.alt || '');
    } else if (draft.capture) {
      draft.capture.image = '';
      draft.capture.picGrow = false;
      draft.capture.picOnly = false;
    }
  }
  if (editorDetails && editorDetails.dirty && draft.capture) {
    draft.capture.form = editorDetails.form;
    draft.capture.linkLabel = editorDetails.link ? editorDetails.link.label : '';
  }
  if (editorChart) {
    draft.chart = {
      type: editorChart.type,
      data: editorChart.data.map((item) => ({ label: item.label, value: item.value })),
      opts: { values: Boolean(editorChart.opts && editorChart.opts.values), grid: Boolean(editorChart.opts && editorChart.opts.grid), legend: Boolean(editorChart.opts && editorChart.opts.legend), sort: Boolean(editorChart.opts && editorChart.opts.sort) },
    };
  } else {
    delete draft.chart;
  }
  if (editorInkCleared) draft.ink = [];
  return draft;
}

function renderCardPreview(stage, draft) {
  if (!stage || !draft) return;
  stage.replaceChildren();
  const room = stage.clientWidth;
  if (!room) return;
  const card = renderNote(draft, {
    notes: [],
    selected: new Set(),
    inkTarget: null,
    colorHex,
    cardNumber: () => 1,
    displayTitle,
    sanitizeRich,
  });
  const frame = document.createElement('div');
  frame.className = 'editor-preview-frame';
  frame.style.width = draft.w + 'px';
  frame.style.height = draft.h + 'px';
  card.style.left = '0px';
  card.style.top = '0px';
  frame.append(card);
  stage.append(frame);
  // The board sizes a card to its content after a change, and stops it at the
  // next card. Do the same here, so the preview has the card's real height.
  const fitted = fitElementSize(card, draft.w, draft.h);
  const limit = roomBelow(draft, shownNotes());
  const width = Math.min(NOTE_MAX_W, Math.max(draft.w, fitted.w));
  const height = Math.min(NOTE_MAX_H, Math.max(0, limit), Math.max(draft.h, fitted.h));
  card.style.width = width + 'px';
  card.style.height = height + 'px';
  const scale = Math.min(1, (room - 26) / Math.max(1, width), 420 / Math.max(1, height));
  card.style.transform = 'scale(' + scale + ')';
  card.style.transformOrigin = 'top left';
  frame.style.width = Math.round(width * scale) + 'px';
  frame.style.height = Math.round(height * scale) + 'px';
  const caption = document.createElement('p');
  caption.className = 'editor-preview-note';
  caption.textContent = 'The card on the board: ' + Math.round(width) + ' \u00d7 ' + Math.round(height) + ' px, shown at ' + Math.round(scale * 100) + '%.';
  stage.append(caption);
  const media = card.querySelector('.capture-media');
  if (media && editorPicture && editorPicture.image) {
    media.title = 'Drag the picture to move it inside the card';
    dragPictureIn(media, () => editorPicture, () => {
      editorPictureDirty = true;
      if (picturePlace(editorPicture).z > 1) editorPicture.picFit = false;
      paintPicture(media, picturePlace(editorPicture));
      commitEditorState('picture-drag');
    });
  }
}

function refreshEditorPreview() {
  if (!editorDialog.open) return;
  const draft = editorPreviewNote();
  if (!draft) return;
  if (!$('editor-pane-picture').hidden) renderCardPreview($('editor-picture-preview'), draft);
  if (!$('editor-pane-chart').hidden) renderCardPreview($('editor-chart-preview'), draft);
}

// Typing redraws the preview after a short pause, not on every key.
function scheduleEditorPreview() {
  clearTimeout(editorPreviewTimer);
  editorPreviewTimer = setTimeout(() => {
    editorPreviewTimer = 0;
    refreshEditorPreview();
  }, 140);
}

function renderEditorPicture() {
  if (!editorPicture) return;
  const has = Boolean(editorPicture.image);
  const pick = $('editor-picture-pick');
  if (pick) pick.textContent = has ? 'Change the picture…' : 'Choose a picture…';
  const off = $('editor-picture-off');
  if (off) off.hidden = !has;
  const place = $('editor-picture-place');
  if (place) place.hidden = !has;
  const zoom = $('editor-picture-zoom');
  if (zoom && has) zoom.value = String(Math.round(picturePlace(editorPicture).z * 100));
  const altRow = $('editor-picture-alt-row');
  if (altRow) altRow.hidden = !has;
  const altInput = $('editor-picture-alt');
  if (altInput && altInput.value !== String(editorPicture.alt || '')) altInput.value = String(editorPicture.alt || '');
  const tab = $('editor-tab-picture');
  if (tab) tab.classList.toggle('has-item', has);
  const grow = $('editor-picture-grow');
  if (grow) {
    grow.textContent = editorPicture.picGrow ? '✓ Grow the card for the picture' : 'Grow the card for the picture';
    grow.disabled = !has;
  }
  const growOff = $('editor-picture-grow-off');
  if (growOff) growOff.hidden = !editorPicture.picGrow;
  const only = $('editor-picture-only');
  if (only) {
    only.textContent = editorPicture.picOnly ? 'Show the whole card again' : 'Show the picture alone';
    only.disabled = !has;
  }
  const page = $('editor-picture-page');
  if (page) page.disabled = !has;
  editorStep('picture');
  refreshEditorPreview();
}

function chartTextFrom(data) {
  return (Array.isArray(data) ? data : []).map((item) => item.label + ' ' + item.value).join('\n');
}

function parseChartText(text) {
  return String(text || '')
    .split(/\n|;/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 12)
    .map((part) => {
      const hit = part.match(/^(.*?)\s+(-?\d+(?:\.\d+)?)$/);
      return hit
        ? { label: hit[1].trim().slice(0, 24) || 'Item', value: Number(hit[2]) }
        : { label: part.slice(0, 24), value: 1 };
    });
}

function renderEditorChart() {
  const body = $('editor-chart-body');
  if (!body) return;
  if (!editorChart) {
    body.innerHTML = '<p class="muted">This card has no chart.</p>'
      + '<div class="editor-preview" id="editor-chart-preview"></div>'
      + '<div class="editor-row-btns"><button type="button" class="btn" data-chart-add="1">Add a chart</button></div>';
    $('editor-tab-chart')?.classList.remove('has-item');
    refreshEditorPreview();
    return;
  }
  $('editor-tab-chart')?.classList.add('has-item');
  if (!editorChart.opts) editorChart.opts = { values: false, grid: false, legend: false, sort: false };
  const optRow = [['values', 'Show the numbers'], ['grid', 'Grid lines'], ['legend', 'Labels at the top'], ['sort', 'Sort by value']]
    .map(([key, text]) => `<label class="chart-opt"><input type="checkbox" data-chart-opt="${key}"${editorChart.opts[key] ? ' checked' : ''}> ${text}</label>`)
    .join('');
  body.innerHTML = '<label class="field"><span>Chart type</span><select data-chart-type-edit="1">'
    + CHART_TYPES.map((item) => `<option value="${item.v}"${item.v === editorChart.type ? ' selected' : ''}>${item.label}</option>`).join('')
    + '</select></label>'
    + '<label class="field"><span>Values</span><textarea rows="6" spellcheck="false" data-chart-values="1">'
    + esc(chartTextFrom(editorChart.data))
    + '</textarea></label>'
    + `<div class="chart-opts">${optRow}</div>`
    + '<div class="editor-preview" id="editor-chart-preview"></div>'
    + '<div class="editor-row-btns"><button type="button" class="btn small" data-chart-page="1">Open the chart in a window</button>'
    + '<button type="button" class="btn small" data-chart-off="1">Take the chart off</button></div>';
  refreshEditorPreview();
}

// The details tab holds the capture fields: the type, the step and the link.
function renderEditorDetails() {
  if (!editorDetails) return;
  const chips = $('editor-types');
  if (chips) {
    chips.innerHTML = CAPTURE_TYPES.map((type) => {
      const on = editorDetails.type === type;
      return `<button type="button" class="cap-chip${on ? ' on' : ''}" data-editor-type="${type}" aria-pressed="${on}">${type}</button>`;
    }).join('');
  }
  const ladder = $('editor-ladder');
  if (ladder) {
    if (!ladder.options.length) ladder.innerHTML = FORM_NAMES.map((name) => `<option>${name}</option>`).join('');
    ladder.value = editorDetails.form;
  }
  renderEditorLinks();
  renderEditorBacklinks();
  $('editor-tab-details')?.classList.toggle('has-item', Boolean(editorDetails.type));
  editorStep('details');
}

// The cards that point at this one. A link to another card works both ways.
function renderEditorBacklinks() {
  const box = $('editor-backlinks');
  if (!box) return;
  const id = editorNoteId;
  const list = activeNotes().filter((item) => item.capture && item.capture.linkId === id && item.id !== id);
  if (!list.length) {
    box.innerHTML = '<p class="cap-none">No other card links here yet.</p>';
    return;
  }
  box.innerHTML = list.map((item) => `<button type="button" class="cap-result" data-editor-backlink="${esc(item.id)}">
      <span><b>${esc(displayTitle(item))}</b><small>Links here</small></span><i>${esc(item.capture.type || 'Idea')}</i>
    </button>`).join('');
}

function renderEditorLinks() {
  const box = $('editor-link-results');
  if (!box || !editorDetails) return;
  const note = findActiveNote(editorNoteId);
  const q = String($('editor-link-search')?.value || '').trim().toLowerCase();
  const targets = captureTargets()
    .filter((item) => !note || item.id !== note.id)
    .filter((item) => !q || `${item.label} ${item.kind} ${item.context}`.toLowerCase().includes(q))
    .slice(0, 8);
  let html = '';
  if (editorDetails.link) {
    html += `<div class="cap-linked">Linked to <b>${esc(editorDetails.link.label)}</b><button type="button" data-editor-link-clear aria-label="Remove link">×</button></div>`;
  }
  html += targets.length
    ? targets.map((item) => {
      const on = editorDetails.link && editorDetails.link.id === item.id;
      return `<button type="button" class="cap-result${on ? ' is-on' : ''}" data-editor-link="${esc(item.id)}" aria-pressed="${on}">
        <span><b>${esc(item.label)}</b>${item.context ? `<small>${esc(item.context)}</small>` : ''}</span><i>${esc(item.kind)}</i>
      </button>`;
    }).join('')
    : '<p class="cap-none">Nothing matches.</p>';
  box.innerHTML = html;
}

// Save writes the details draft. A plain card becomes a capture when it gets a type.
function applyEditorDetails(note) {
  if (!editorDetails || !editorDetails.dirty) return;
  if (!note.capture) {
    if (!editorDetails.type && !editorDetails.link) return;
    note.capture = {
      type: 'Note',
      form: CAPTURE_FORM.Note || 'Idea',
      linkId: null,
      linkLabel: '',
      linkKind: '',
      fileName: '',
      mime: '',
      image: '',
    };
  }
  if (editorDetails.type) note.capture.type = editorDetails.type;
  note.capture.form = editorDetails.form;
  note.capture.linkId = editorDetails.link ? editorDetails.link.id : null;
  note.capture.linkLabel = editorDetails.link ? editorDetails.link.label : '';
  note.capture.linkKind = editorDetails.link ? editorDetails.link.kind : '';
  // A link to another card works both ways: the other card gets a link back.
  const target = note.capture.linkId;
  if (target && note.capture.linkKind === 'Idea') {
    const other = findActiveNote(target) || ((findNoteEverywhere(target) || {}).note || null);
    if (other && other.id !== note.id && other.class === 'note') {
      if (!other.capture) {
        other.capture = { type: 'Note', form: CAPTURE_FORM.Note || 'Idea', linkId: null, linkLabel: '', linkKind: '', fileName: '', mime: '', image: '', alt: '' };
      }
      // The other card holds one link of its own. If that link goes somewhere
      // else, it stays, and the message says why the back link is missing.
      if (other.capture.linkId !== note.id) {
        if (other.capture.linkId) {
          editorKeptLink = other.capture.linkLabel || 'A card';
        } else {
          other.capture.linkId = note.id;
          other.capture.linkLabel = truncateTitle(note.title) || 'A card';
          other.capture.linkKind = 'Idea';
        }
      }
    }
  }
}

// The ink tab shows the lines on the card. Clear is a draft too, so Cancel
// brings the lines back.
function renderEditorInk() {
  const note = findActiveNote(editorNoteId);
  const lines = note && Array.isArray(note.ink) ? note.ink.length : 0;
  const label = $('editor-ink-count');
  if (label) {
    if (editorInkCleared && lines) label.textContent = 'The ' + lines + (lines === 1 ? ' line goes' : ' lines go') + ' when you save.';
    else if (lines) label.textContent = lines + (lines === 1 ? ' line on this card.' : ' lines on this card.');
    else label.textContent = 'No lines on this card.';
  }
  const clear = $('editor-ink-clear');
  if (clear) {
    clear.textContent = editorInkCleared ? 'Keep the ink' : 'Clear the ink';
    clear.disabled = !lines && !editorInkCleared;
  }
  const tab = $('editor-tab-ink');
  if (tab) tab.classList.toggle('has-item', lines > 0 && !editorInkCleared);
  editorStep('ink');
}

// Save writes the picture draft onto the card. The card keeps the rest of its
// capture details, so a link card stays a link card.
function applyEditorPicture(note) {
  if (!editorPicture || !editorPictureDirty) return;
  const draft = editorPicture;
  if (draft.image) {
    if (!note.capture) {
      note.capture = {
        type: 'Image',
        form: CAPTURE_FORM.Image || 'Sketch',
        linkId: null,
        linkLabel: '',
        linkKind: '',
        fileName: '',
        mime: '',
        image: '',
        picX: 50,
        picY: 50,
        picZoom: 1,
        picGrow: false,
        picOnly: false,
      };
    }
    note.capture.image = draft.image;
    note.capture.fileName = draft.fileName || '';
    note.capture.mime = draft.mime || '';
    note.capture.picX = picturePlace(draft).x;
    note.capture.picY = picturePlace(draft).y;
    note.capture.picZoom = picturePlace(draft).z;
    note.capture.picGrow = Boolean(draft.picGrow);
    note.capture.picOnly = Boolean(draft.picOnly);
    note.capture.picFit = Boolean(draft.picFit);
    note.capture.alt = String(draft.alt || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  } else if (note.capture) {
    note.capture.image = '';
    note.capture.fileName = '';
    note.capture.mime = '';
    note.capture.picX = 50;
    note.capture.picY = 50;
    note.capture.picZoom = 1;
    note.capture.picGrow = false;
    note.capture.picOnly = false;
    note.capture.picFit = false;
    note.capture.alt = '';
  }
}

function closeEditor() {
  if (editorDialog.open) editorDialog.close();
}

/* -------------------------------------------------------------- attachments */

// A note holds two kinds of object: its own text, and files that sit with it.
// The files are listed at the foot of the note.
const ATTACH_MAX = 6;
const ATTACH_BYTES = 400 * 1024;
let editorAttachments = [];

function setAttachOpen(open) {
  const wrap = $('editor-attach');
  if (!wrap) return;
  wrap.classList.toggle('open', !!open);
  $('editor-attach-toggle')?.setAttribute('aria-expanded', String(!!open));
}

function renderEditorAttachments() {
  const list = $('editor-attach-list');
  if (!list) return;
  const toggle = $('editor-attach-toggle');
  const hint = $('editor-attach-hint');
  if (toggle) toggle.textContent = 'Files · ' + editorAttachments.length;
  const tab = $('editor-tab-files');
  if (tab) tab.textContent = 'Files' + (editorAttachments.length ? ' · ' + editorAttachments.length : '');
  if (hint) {
    hint.textContent = editorAttachments.length
      ? editorAttachments[0].name + (editorAttachments.length > 1 ? ' and ' + (editorAttachments.length - 1) + ' more' : '')
      : 'No files attached · up to ' + ATTACH_MAX + ', ' + bytesWords(ATTACH_BYTES) + ' each';
  }
  if (!editorAttachments.length) {
    list.innerHTML = '<p class="muted attach-empty">No files attached yet.</p>';
    return;
  }
  list.innerHTML = editorAttachments
    .map((item, i) => `<div class="attach-row">
      ${fileKindOf(item) === 'pdf'
        ? `<span class="attach-thumb" aria-hidden="true"><object type="application/pdf" tabindex="-1" data="${pdfThumbUrl(item)}#toolbar=0&amp;navpanes=0&amp;scrollbar=0"><span class="attach-ic">▤</span></object></span>`
        : `<span class="attach-ic" aria-hidden="true">${item.type.startsWith('image/') ? '▣' : '▤'}</span>`}
      <span class="attach-name">${esc(item.name)}</span>
      <span class="attach-size">${bytesWords(item.size)}</span>
      <span class="attach-acts">
        <button type="button" class="btn small" data-attach-view="${i}">View</button>
        <button type="button" class="btn small" data-attach-window="${i}" title="Open this file on a page of its own">Own page</button>
        <button type="button" class="btn small" data-attach-remove="${i}">Remove</button>
      </span>
    </div>`)
    .join('');
}

function attachmentAt(i) {
  return editorAttachments[Number(i)] || null;
}

// A PDF shows its first page as a small picture in the list. The browser draws
// it, so the app keeps no picture of its own. One page link serves each file.
const pdfThumbUrls = new Map();
function pdfThumbUrl(item) {
  if (!pdfThumbUrls.has(item.id)) {
    const url = URL.createObjectURL(new Blob([dataUrlBytes(item.data)], { type: 'application/pdf' }));
    pdfThumbUrls.set(item.id, keepPageUrl(url));
  }
  return pdfThumbUrls.get(item.id);
}

/* ------------------------------------------------------ embedded viewers */

// A file on a card opens in a reader for its kind: a picture, a PDF page, a
// sheet, a short Word page or a block of text. "Open as its own page" puts the
// same reading on a page of its own, so a long file is easy to read.
let attachView = null;
let attachItem = null;
let attachToken = 0;
let attachPdfUrl = '';

// A page opened from here stays open while this tab lives. The oldest pages are
// let go when there are many, so the memory does not grow without end.
const pageUrls = [];
function keepPageUrl(url) {
  pageUrls.push(url);
  while (pageUrls.length > 24) URL.revokeObjectURL(pageUrls.shift());
  return url;
}

function fileKindOf(item) {
  const name = String(item.name || '').toLowerCase();
  const type = String(item.type || '').toLowerCase();
  if (type.startsWith('image/')) return 'picture';
  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (name.endsWith('.csv') || name.endsWith('.tsv')) return 'sheet';
  if (name.endsWith('.xlsx')) return 'book';
  if (name.endsWith('.docx')) return 'word';
  if (type.startsWith('text/') || /\.(md|markdown|txt|text|json|xml|log|ya?ml|html?|css|js)$/.test(name)) return 'text';
  return 'other';
}

function dataUrlBytes(dataUrl) {
  const parts = String(dataUrl || '').split(',');
  const bin = atob(parts[1] || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function dataUrlText(dataUrl) {
  try {
    return new TextDecoder().decode(dataUrlBytes(dataUrl));
  } catch {
    return '';
  }
}

function tableHtml(rows) {
  if (!rows.length) return '<p class="muted">The sheet is empty.</p>';
  const width = Math.min(12, Math.max(1, ...rows.map((row) => row.length)));
  return '<table class="attach-table"><tbody>'
    + rows.slice(0, 40).map((row, i) => '<tr>' + Array.from({ length: width }, (_, c) => {
      const cell = String(row[c] == null ? '' : row[c]).slice(0, 120);
      return i === 0 ? `<th>${esc(cell)}</th>` : `<td>${esc(cell)}</td>`;
    }).join('') + '</tr>').join('')
    + '</tbody></table>';
}

function csvRows(text) {
  return String(text || '').split(/\r?\n/).filter((line) => line.length).slice(0, 40).map((line) => {
    const cut = line.includes('\t') && !line.includes(',') ? '\t' : ',';
    return line.split(cut).map((cell) => cell.replace(/^"|"$/g, '').replace(/""/g, '"'));
  });
}

function colIndex(ref) {
  const letters = String(ref || '').replace(/[^A-Z]/gi, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n > 0 ? n - 1 : 0;
}

// The first sheet of an .xlsx workbook, as rows of text.
function bookRows(sheetXml, sharedXml) {
  const shared = sharedXml
    ? [...new DOMParser().parseFromString(sharedXml, 'application/xml').querySelectorAll('si')]
      .map((si) => [...si.querySelectorAll('t')].map((t) => t.textContent).join(''))
    : [];
  const doc = new DOMParser().parseFromString(sheetXml, 'application/xml');
  const rows = [];
  for (const row of doc.querySelectorAll('row')) {
    const cells = [];
    for (const cell of row.querySelectorAll('c')) {
      const kind = cell.getAttribute('t');
      let value = '';
      if (kind === 's') value = shared[Number((cell.querySelector('v') || {}).textContent || 0)] || '';
      else if (kind === 'inlineStr') value = (cell.querySelector('t') || {}).textContent || '';
      else value = (cell.querySelector('v') || {}).textContent || '';
      cells[colIndex(cell.getAttribute('r'))] = value;
    }
    if (cells.length) rows.push(cells);
    if (rows.length >= 40) break;
  }
  return rows;
}

// A .docx or .xlsx file is a zip. Read the entries that match a name test.
// An entry that passes the bytes test comes back as bytes, not as text.
async function zipReadText(file, pick, asBytes = () => false) {
  if (typeof DecompressionStream !== 'function') return {};
  const buf = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(buf.buffer);
  let end = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 66000; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return {};
  const total = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = {};
  const decoder = new TextDecoder();
  for (let n = 0; n < total && at + 46 <= buf.length; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const big = view.getUint32(at + 20, true);
    const small = view.getUint32(at + 24, true);
    const size = big === 0xffffffff ? small : big;
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    const name = decoder.decode(buf.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (!pick(name)) continue;
    const localName = view.getUint16(localAt + 26, true);
    const localExtra = view.getUint16(localAt + 28, true);
    const start = localAt + 30 + localName + localExtra;
    const data = buf.subarray(start, start + size);
    const raw = asBytes(name);
    if (method === 0) out[name] = raw ? data.slice() : decoder.decode(data);
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const res = new Response(stream);
      out[name] = raw ? new Uint8Array(await res.arrayBuffer()) : await res.text();
    }
  }
  return out;
}

// One page of its own. The paper is white, so a long file reads with ease.
// When find is true, the page holds its own find row, so a word is easy to
// reach in a long file. The row finds the same words across a line break.
function blobPage(title, content, extraCss = '', head = true, find = false) {
  const findCss = find
    ? `
.findbar { position: sticky; top: 0; display: flex; align-items: center; gap: 8px; margin: 0 0 14px; padding: 8px 0; background: #fffdf7; border-bottom: 1px solid #e4dbc7; }
.findbar input { flex: 1 1 0; width: 0; min-width: 0; height: 30px; border: 1px solid #d9d2c0; border-radius: 6px; padding: 0 9px; font: inherit; }
.findbar button { flex: 0 0 auto; height: 30px; border: 1px solid #23262b; border-radius: 6px; padding: 0 11px; background: #23262b; color: #fff; font: inherit; cursor: pointer; }
.findbar button:disabled { opacity: .45; cursor: default; }
.findbar .c { flex: 0 0 auto; font-size: 12px; color: #6b6f78; white-space: nowrap; }
mark.hit { background: #ffe9a8; color: #23262b; border-radius: 2px; }
mark.hit.now { background: #f5b942; }
@media print { .findbar { display: none; } }`
    : '';
  const findBar = find
    ? '<div class="findbar"><input id="page-find" type="search" placeholder="Find in this file" autocomplete="off" aria-label="Find in this file" /><button type="button" id="page-find-next" disabled>Next</button><span class="c" id="page-find-count" role="status"></span></div>'
    : '';
  const findScript = find
    ? `<script>(function () {
  var paper = document.querySelector('.paper');
  var input = document.getElementById('page-find');
  var next = document.getElementById('page-find-next');
  var count = document.getElementById('page-find-count');
  var hits = [];
  var at = -1;
  var BS = String.fromCharCode(92);
  function pattern(needle) {
    var words = needle.split(' ').filter(Boolean).map(function (part) {
      return part.split('').map(function (ch) {
        return '.*+?^$()|[]{}'.indexOf(ch) >= 0 ? BS + ch : ch;
      }).join('');
    });
    return words.length ? new RegExp(words.join(BS + 's+'), 'gi') : null;
  }
  function clear() {
    hits.forEach(function (mark) { mark.replaceWith(document.createTextNode(mark.textContent)); });
    paper.normalize();
    hits = [];
    at = -1;
  }
  function step(by) {
    if (!hits.length) { count.textContent = 'No match'; return; }
    at = (at + by + hits.length) % hits.length;
    hits.forEach(function (mark, i) { mark.className = i === at ? 'hit now' : 'hit'; });
    hits[at].scrollIntoView({ block: 'center' });
    count.textContent = (at + 1) + ' of ' + hits.length;
  }
  function run() {
    clear();
    next.disabled = true;
    var pat = pattern(input.value.trim());
    if (!pat) { count.textContent = ''; return; }
    var walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT, { acceptNode: function (node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement && node.parentElement.closest('.findbar, script')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    } });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var text = node.nodeValue;
      pat.lastIndex = 0;
      var found = pat.exec(text);
      if (!found) return;
      var frag = document.createDocumentFragment();
      var from = 0;
      while (found) {
        if (found.index > from) frag.append(text.slice(from, found.index));
        var mark = document.createElement('mark');
        mark.className = 'hit';
        mark.textContent = found[0];
        frag.append(mark);
        hits.push(mark);
        from = found.index + found[0].length;
        if (!found[0].length) pat.lastIndex += 1;
        found = pat.exec(text);
      }
      if (from < text.length) frag.append(text.slice(from));
      node.replaceWith(frag);
    });
    if (!hits.length) { count.textContent = 'No match'; return; }
    next.disabled = false;
    step(1);
  }
  var timer = 0;
  input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 160); });
  input.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(timer);
    run();
  });
  next.addEventListener('click', function () { step(1); });
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (String(e.key || '').toLowerCase() !== 'f') return;
    e.preventDefault();
    input.focus();
    input.select();
  });
})();</script>`
    : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${esc(title)}</title>
<style>
body { margin: 0; padding: 24px; background: #f3efe4; color: #23262b; font: 14px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
.paper { max-width: 920px; margin: 0 auto; background: #fffdf7; border: 1px solid #e4dbc7; border-radius: 8px; padding: 20px 22px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.08); }
h1 { margin: 0 0 14px; font-size: 17px; }
pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; }
table { border-collapse: collapse; font-size: 13px; }
td, th { border: 1px solid #e6e2d8; padding: 4px 8px; text-align: left; }
th { background: #f6f1e3; }
img { max-width: 100%; height: auto; border-radius: 6px; }
.cap { margin: 12px 0 0; font-size: 13px; color: #5d6068; }
object { width: 100%; height: 78vh; border: 0; }
svg { max-width: 100%; height: auto; }
${findCss}
${extraCss}
</style></head><body><div class="paper">${findBar}${head ? `<h1>${esc(title)}</h1>` : ''}${content}</div>${findScript}</body></html>`;
  return keepPageUrl(URL.createObjectURL(new Blob([html], { type: 'text/html' })));
}

async function buildAttachView(item) {
  const kind = fileKindOf(item);
  const size = bytesWords(Number(item.size) || 0);
  if (kind === 'picture') {
    return { title: item.name, kind: 'Picture · ' + size, openable: true, searchable: false, plain: '', content: `<img src="${item.data}" alt="${esc(item.name)}" />` };
  }
  if (kind === 'pdf') {
    attachPdfUrl = keepPageUrl(URL.createObjectURL(new Blob([dataUrlBytes(item.data)], { type: 'application/pdf' })));
    return {
      title: item.name,
      kind: 'PDF · ' + size,
      openable: true,
      searchable: false,
      plain: '',
      url: attachPdfUrl,
      content: `<object class="attach-frame" data="${attachPdfUrl}" type="application/pdf"><p class="muted">This browser cannot show a PDF here. Use Open as its own page.</p></object>`,
    };
  }
  if (kind === 'sheet') {
    const rows = csvRows(dataUrlText(item.data));
    return { title: item.name, kind: 'Sheet · ' + size + ' · ' + rows.length + ' rows', openable: true, searchable: true, plain: rows.map((row) => row.join('\t')).join('\n'), content: tableHtml(rows) };
  }
  if (kind === 'text') {
    const text = dataUrlText(item.data);
    const body = text.trim()
      ? `<pre class="attach-read">${esc(text.slice(0, 20000))}</pre>`
      : '<p class="muted">This file has no text to read.</p>';
    return { title: item.name, kind: 'Text · ' + size, openable: Boolean(text.trim()), searchable: true, plain: text, content: body };
  }
  const file = new File([dataUrlBytes(item.data)], item.name, { type: item.type || '' });
  if (kind === 'word') {
    const text = await docxText(file);
    const body = text.trim()
      ? `<pre class="attach-read">${esc(text.slice(0, 20000))}</pre>`
      : '<p class="muted">This Word file has no text to read. Save it as .txt and add it again.</p>';
    return { title: item.name, kind: 'Word · ' + size, openable: Boolean(text.trim()), searchable: true, plain: text, content: body };
  }
  if (kind === 'book') {
    const entries = await zipReadText(file, (name) => name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(name));
    const names = Object.keys(entries);
    const sheetName = names.find((name) => name === 'xl/worksheets/sheet1.xml') || names.find((name) => name.startsWith('xl/worksheets/'));
    const rows = sheetName ? bookRows(entries[sheetName], entries['xl/sharedStrings.xml'] || '') : [];
    const body = rows.length
      ? tableHtml(rows)
      : '<p class="muted">This sheet has no rows to show. Save it as .csv and add it again.</p>';
    return { title: item.name, kind: 'Sheet · ' + size + ' · ' + rows.length + ' rows', openable: rows.length > 0, searchable: true, plain: rows.map((row) => row.join('\t')).join('\n'), content: body };
  }
  return {
    title: item.name,
    kind: 'File · ' + size,
    openable: false,
    searchable: false,
    plain: '',
    content: '<p class="muted">This kind of file has no reader here. Open it from your computer to read it.</p>',
  };
}

async function showAttachment(item) {
  const dialog = $('attach-dialog');
  if (!dialog || !item) return;
  attachToken += 1;
  const token = attachToken;
  attachPdfUrl = '';
  attachView = null;
  attachItem = item;
  $('attach-title').textContent = item.name;
  const kindLine = $('attach-kind');
  if (kindLine) kindLine.textContent = bytesWords(Number(item.size) || 0);
  const body = $('attach-body');
  body.innerHTML = '<p class="muted">Reading the file…</p>';
  const pageBtn = $('attach-window');
  if (pageBtn) pageBtn.disabled = true;
  const saveBtn = $('attach-save');
  if (saveBtn) saveBtn.disabled = false;
  resetAttachFind();
  if (!dialog.open) dialog.showModal();
  const view = await buildAttachView(item);
  if (token !== attachToken) return;
  attachView = view;
  body.innerHTML = view.content;
  if (kindLine) kindLine.textContent = view.kind;
  if (pageBtn) {
    pageBtn.disabled = !view.openable;
    pageBtn.title = view.openable ? 'Open this file on a page of its own' : 'This file has no reader here';
  }
  const findRow = $('attach-find-row');
  if (findRow) findRow.hidden = !view.searchable;
  const copyBtn = $('attach-copy');
  if (copyBtn) {
    copyBtn.disabled = !view.plain;
    copyBtn.title = view.plain ? 'Put the text of this file on the clipboard' : 'This file has no text to copy';
  }
}

function openAttachmentWindow() {
  if (!attachView) return;
  const target = attachView.url || blobPage(attachView.title, attachView.content, '', true, attachView.searchable);
  window.open(target, '_blank', 'noopener');
}

// A copy of the file goes to the computer, under its own name.
function saveAttachCopy() {
  if (!attachItem) return;
  const link = document.createElement('a');
  link.href = attachItem.data;
  link.download = attachItem.name || 'file';
  document.body.append(link);
  link.click();
  link.remove();
  toast('Saved a copy of ' + link.download + '.');
}

// The text of the file goes to the clipboard, ready to paste in a note.
function copyAttachText() {
  const text = attachView && attachView.plain;
  if (!text) {
    toast('This file has no text to copy.');
    return;
  }
  const name = (attachItem && attachItem.name) || 'the file';
  if (!navigator.clipboard || !navigator.clipboard.writeText) {
    toast('This browser did not allow copying here.');
    return;
  }
  navigator.clipboard.writeText(text)
    .then(() => toast('Copied the text of ' + name + '.'))
    .catch(() => toast('The browser did not allow copying here.'));
}

// Find a word in the reader. Each match is marked, and Next steps through them.
let attachHits = [];
let attachHitAt = -1;
let attachFindTimer = 0;

function clearAttachHits() {
  const body = $('attach-body');
  if (body) {
    for (const mark of body.querySelectorAll('mark.attach-hit')) mark.replaceWith(document.createTextNode(mark.textContent));
    body.normalize();
  }
  attachHits = [];
  attachHitAt = -1;
}

function resetAttachFind() {
  clearAttachHits();
  clearTimeout(attachFindTimer);
  attachFindTimer = 0;
  const input = $('attach-find');
  if (input) input.value = '';
  const count = $('attach-find-count');
  if (count) count.textContent = '';
  const next = $('attach-find-next');
  if (next) next.disabled = true;
}

function stepAttachHit(step) {
  const count = $('attach-find-count');
  if (!attachHits.length) {
    if (count) count.textContent = 'No match';
    return;
  }
  attachHitAt = (attachHitAt + step + attachHits.length) % attachHits.length;
  attachHits.forEach((mark, i) => mark.classList.toggle('now', i === attachHitAt));
  attachHits[attachHitAt].scrollIntoView({ block: 'center' });
  if (count) count.textContent = attachHitAt + 1 + ' of ' + attachHits.length;
}

// A word with a space in it also finds the words when a line break or several
// spaces sit between them. So "winter market" finds "winter\nmarket".
function attachFindPattern(needle) {
  const words = needle.split(/\s+/).filter(Boolean)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return words.length ? new RegExp(words.join('\\s+'), 'gi') : null;
}

function findInAttach(term) {
  const body = $('attach-body');
  clearAttachHits();
  const next = $('attach-find-next');
  if (next) next.disabled = true;
  const needle = String(term || '').trim();
  const pattern = needle ? attachFindPattern(needle) : null;
  if (!body || !pattern) {
    const count = $('attach-find-count');
    if (count) count.textContent = '';
    return;
  }
  // Walk the text of the file, not the page around it.
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement && node.parentElement.closest('object, style, script')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    pattern.lastIndex = 0;
    let found = pattern.exec(text);
    if (!found) continue;
    const frag = document.createDocumentFragment();
    let from = 0;
    while (found) {
      if (found.index > from) frag.append(text.slice(from, found.index));
      const mark = document.createElement('mark');
      mark.className = 'attach-hit';
      mark.textContent = found[0];
      frag.append(mark);
      attachHits.push(mark);
      from = found.index + found[0].length;
      if (!found[0].length) pattern.lastIndex += 1;
      found = pattern.exec(text);
    }
    if (from < text.length) frag.append(text.slice(from));
    node.replaceWith(frag);
  }
  if (!attachHits.length) {
    const count = $('attach-find-count');
    if (count) count.textContent = 'No match';
    return;
  }
  if (next) next.disabled = false;
  stepAttachHit(1);
}

// The whole card on one sheet: title, details, picture, chart, text, tasks and
// the names of its files. Print makes a PDF of it.
function openCardPage(note) {
  if (!note) return;
  const cap = note.capture || {};
  const title = String(note.title || '').trim() || contentTitle(note) || 'Card';
  const meta = [note.subcategory, cap.type, cap.form, STAGE_LABEL[note.stage]].filter(Boolean).join(' · ');
  const tags = cleanTags(note.tags)
    .map((tag) => `<span class="tag">${esc(tag.startsWith('!') ? '★ ' + tag.slice(1) : '#' + tag)}</span>`)
    .join('');
  const link = cap.linkId && (cap.linkLabel || cap.linkKind)
    ? `<p class="meta">Linked to <b>${esc(cap.linkLabel || cap.linkKind)}</b></p>`
    : '';
  const picture = cap.image
    ? `<figure><img src="${cap.image}" alt="${esc(cap.alt || cap.fileName || 'Picture')}" />${cap.alt ? `<figcaption>${esc(cap.alt)}</figcaption>` : ''}</figure>`
    : '';
  const chart = note.chart ? `<figure>${chartSvg({ ...note, w: 720, h: 380 }, 720, 380)}</figure>` : '';
  const textHtml = note.html ? sanitizeRich(note.html) : textToHtml(note.text || '');
  const todos = cleanTodos(note.todos);
  const tasks = todos.length
    ? '<h2>Tasks</h2><ul class="tasks">' + todos.map((task) => `<li class="${task.done ? 'done' : ''}">${task.done ? '☑' : '☐'} ${esc(task.text)}</li>`).join('') + '</ul>'
    : '';
  const files = Array.isArray(note.attachments) && note.attachments.length
    ? '<h2>Files</h2><ul class="files">' + note.attachments.map((item) => `<li>${esc(item.name)}<span class="meta">${esc(KIND_WORD[fileKindOf(item)] || 'File')} · ${bytesWords(Number(item.size) || 0)}</span></li>`).join('') + '</ul>'
    : '';
  const info = String(note.info || '').trim();
  const page = `<div class="top"><h1>${esc(title)}</h1>${meta ? `<p class="meta">${esc(meta)}</p>` : ''}${tags ? `<p class="tags">${tags}</p>` : ''}${link}</div>`
    + picture + chart
    + (textHtml ? `<div class="body">${textHtml}</div>` : '')
    + (info ? `<h2>Details</h2><p>${esc(info)}</p>` : '')
    + tasks + files
    + '<div class="sizebar" role="group" aria-label="Print size"><span>Size</span>'
    + '<button type="button" data-size="0.88">Small</button>'
    + '<button type="button" class="on" data-size="1">Normal</button>'
    + '<button type="button" data-size="1.15">Large</button></div>'
    + '<button type="button" class="print" onclick="window.print()">Print or save as a PDF</button>'
    + `<script>(function () {
  var bar = document.querySelector('.sizebar');
  if (!bar) return;
  var buttons = bar.querySelectorAll('button');
  Array.prototype.forEach.call(buttons, function (button) {
    button.addEventListener('click', function () {
      document.body.style.setProperty('--fs', button.getAttribute('data-size'));
      Array.prototype.forEach.call(buttons, function (other) {
        other.classList.toggle('on', other === button);
      });
    });
  });
})();</script>`;
  const css = `
body { font-size: calc(14px * var(--fs, 1)); }
.top { border-bottom: 1px solid #e4dbc7; padding-bottom: 12px; }
.top h1 { margin: 0 0 6px; font-size: 1.6em; }
h2 { margin: 22px 0 6px; font-size: 0.86em; letter-spacing: .08em; text-transform: uppercase; color: #7a7d84; }
.meta { margin: 0 0 6px; font-size: 0.93em; color: #6b6f78; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0; }
.tag { border-radius: 999px; padding: 1px 9px; background: #f0e8d4; font-size: 0.86em; }
figure { margin: 16px 0 0; }
figcaption { margin-top: 4px; font-size: 0.86em; color: #6b6f78; }
.sizebar { position: fixed; top: 60px; right: 16px; display: flex; align-items: center; gap: 3px; padding: 4px; border-radius: 999px; background: #f0e8d4; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15); }
.sizebar span { padding: 0 7px; font-size: 12px; color: #6b6f78; }
.sizebar button { border: 0; border-radius: 999px; padding: 5px 10px; background: transparent; font: inherit; font-size: 12px; color: #23262b; cursor: pointer; }
.sizebar button.on { background: #23262b; color: #fff; }
.body { margin-top: 10px; }
.tasks { list-style: none; margin: 0; padding: 0; }
.tasks li { margin: 2px 0; }
.tasks li.done { color: #8b8f96; }
.files { margin: 0; padding-left: 20px; }
.files .meta { display: block; margin: 0; }
.print { position: fixed; top: 16px; right: 16px; border: 0; border-radius: 999px; padding: 9px 16px; background: #23262b; color: #fff; font: inherit; cursor: pointer; }
@media print { body { background: #fff; padding: 0; } .paper { border: 0; box-shadow: none; max-width: none; padding: 6mm; } .print, .sizebar { display: none; } figure, table, pre, .tasks li, .files li { break-inside: avoid; } h1, h2 { break-after: avoid; } figure img { max-height: 200mm; } }`;
  window.open(blobPage(title, page, css, false), '_blank', 'noopener');
}

const KIND_WORD = { picture: 'Picture', pdf: 'PDF', sheet: 'Sheet', book: 'Sheet', word: 'Word', text: 'Text', other: 'File' };

async function addAttachmentFiles(files) {
  for (const file of [...files]) {
    if (editorAttachments.length >= ATTACH_MAX) {
      toast('This note already holds ' + ATTACH_MAX + ' files.');
      break;
    }
    if (file.size > ATTACH_BYTES) {
      toast(file.name + ' is too large. A file can be ' + bytesWords(ATTACH_BYTES) + '.');
      continue;
    }
    const data = await readDataUrl(file);
    if (!data) {
      toast('This file could not be read.');
      continue;
    }
    // A new list keeps the old one whole for undo.
    editorAttachments = [...editorAttachments, {
      id: 'att-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
      name: file.name.slice(0, 120),
      type: file.type || '',
      size: file.size,
      data,
    }];
  }
  renderEditorAttachments();
  setAttachOpen(true);
  commitEditorState('files');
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

function saveEditor(closeAfter = true) {
  const note = findActiveNote(editorNoteId);
  if (!note || !editorApi) {
    closeEditor();
    return false;
  }
  const text = String(editorApi.text() || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  if (text.length > NOTE_TEXT_MAX) {
    toast(`This note is too long. A note holds ${NOTE_TEXT_MAX} characters.`);
    return false;
  }
  const rawHtml = String(editorApi.html() || '');
  if (rawHtml.length > 700000) {
    toast('This note is too large to save. Remove a picture or some text.');
    return false;
  }
  const html = sanitizeRich(rawHtml) || textToHtml(text);
  const inkLeft = Array.isArray(note.ink) && note.ink.length && !editorInkCleared;
  const hasBody = text.trim() || editorTitle.value.trim() || editorInfoEl.value.trim() || editorTagsEl.value.trim() || editorTodosEl.value.trim() || editorAttachments.length || (editorPicture && editorPicture.image) || editorChart || inkLeft || /<(img|table|hr)\b/i.test(html);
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
  const docDraft = editorDocDraft === null || !note.doc ? null : editorDocDraft.split('\n').map((line) => line.replace(/\s+$/, ''));
  while (docDraft && docDraft.length && !docDraft[docDraft.length - 1]) docDraft.pop();
  if (docDraft) {
    const had = (note.doc.sections || []).length;
    if (docDraft.length < had) {
      const gone = had - docDraft.length;
      if (!window.confirm('This removes ' + gone + (gone === 1 ? ' line' : ' lines') + ' from the document, and a pin on a line that goes away loses its line. Keep the lines?')) return false;
    }
  }
  const before = { doc: note.doc ? JSON.parse(JSON.stringify(note.doc)) : null, text: note.text, html: note.html, title: note.title, subcategory: note.subcategory, info: note.info, color: note.color, tags: note.tags, todos: note.todos, stage: note.stage, attachments: note.attachments, h: note.h, ink: Array.isArray(note.ink) ? JSON.parse(JSON.stringify(note.ink)) : null, capture: note.capture ? JSON.parse(JSON.stringify(note.capture)) : null, chart: note.chart ? JSON.parse(JSON.stringify(note.chart)) : null };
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
  note.attachments = editorAttachments.map((item) => ({ ...item }));
  if (editorInkCleared) note.ink = [];
  if (docDraft) applyDocDraft(note, docDraft);
  applyEditorPicture(note);
  applyEditorDetails(note);
  if (editorChart) {
    const opts = editorChart.opts || {};
    note.chart = {
      type: CHART_TYPES.some((item) => item.v === editorChart.type) ? editorChart.type : 'bar',
      data: (Array.isArray(editorChart.data) ? editorChart.data : []).slice(0, 12).map((item) => ({ label: String(item.label || 'Item').slice(0, 24), value: Number(item.value) || 0 })),
      opts: { values: Boolean(opts.values), grid: Boolean(opts.grid), legend: Boolean(opts.legend), sort: Boolean(opts.sort) },
    };
  } else if (note.chart) {
    delete note.chart;
  }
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
    note.attachments = before.attachments;
    if (before.ink) note.ink = before.ink;
    else delete note.ink;
    if (before.capture) note.capture = before.capture;
    else delete note.capture;
    if (before.chart) note.chart = before.chart;
    else delete note.chart;
    if (before.doc) note.doc = before.doc;
    return false;
  }
  editorWasNew = false;
  renderAll();
  // The new text can make the card taller. The card keeps its place and takes
  // the room it needs: the cards under it move down. One Ctrl+Z takes the words
  // and the move out together.
  if (note.h > before.h + 1) {
    const places = new Map(shownNotes().map((n) => [n.id, n.y]));
    if (growOverCards(note)) {
      persist();
      renderAll();
    } else if (nudgeIntoPlace(note)) {
      persist();
      renderAll();
    }
    const moved = shownNotes().filter((n) => n.id !== note.id && places.get(n.id) !== n.y).length;
    nameStep('Save the words' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : ' and the room'));
  } else {
    nameStep('Save the words');
  }
  if (editorPictureDirty && editorPicture && editorPicture.image && editorPicture.picGrow) growCardForPicture(note);
  editorPictureDirty = false;
  selectNote(note.id);
  if (closeAfter) closeEditor();
  toast(editorKeptLink ? 'Note saved. ' + editorKeptLink + ' keeps its own link.' : 'Note saved.');
  editorKeptLink = '';
  return true;
}

editorDialog.addEventListener('close', () => {
  discardNewEditorNote();
  document.querySelectorAll('.cre-pop').forEach((pop) => pop.remove());
  closeClipPop();
  if (editorApi) editorApi.destroy();
  editorApi = null;
  editorNoteId = null;
  editorAttachments = [];
  editorPicture = null;
  editorDocDraft = null;
  editorPictureDirty = false;
  editorChart = null;
  editorDetails = null;
  editorInkCleared = false;
  editorStates = [];
  editorAt = -1;
  editorStepKind = null;
  editorReady = false;
  clearTimeout(editorPreviewTimer);
  editorPreviewTimer = 0;
  editorMount.replaceChildren();
});
// The attached files list: add, view, open in a new window, remove.
$('editor-attach-toggle')?.addEventListener('click', () => {
  setAttachOpen(!$('editor-attach').classList.contains('open'));
});
$('editor-attach-add')?.addEventListener('click', () => $('editor-attach-input')?.click());
$('editor-attach-input')?.addEventListener('change', async (event) => {
  const files = event.target.files;
  if (files && files.length) await addAttachmentFiles(files);
  event.target.value = '';
});
$('editor-attach-list')?.addEventListener('click', (event) => {
  const view = event.target.closest('[data-attach-view]');
  if (view) {
    showAttachment(attachmentAt(view.dataset.attachView));
    return;
  }
  const win = event.target.closest('[data-attach-window]');
  if (win) {
    const item = attachmentAt(win.dataset.attachWindow);
    if (item) {
      $('attach-dialog').dataset.data = item.data;
      $('attach-dialog').dataset.name = item.name;
      openAttachmentWindow();
    }
    return;
  }
  const remove = event.target.closest('[data-attach-remove]');
  if (remove) {
    editorAttachments = editorAttachments.filter((item, at) => at !== Number(remove.dataset.attachRemove));
    renderEditorAttachments();
    commitEditorState('files');
  }
});
$('attach-close')?.addEventListener('click', () => $('attach-dialog').close());
$('attach-window')?.addEventListener('click', openAttachmentWindow);
$('attach-save')?.addEventListener('click', saveAttachCopy);
$('attach-copy')?.addEventListener('click', copyAttachText);
$('attach-find')?.addEventListener('input', (event) => {
  clearTimeout(attachFindTimer);
  const term = event.target.value;
  attachFindTimer = setTimeout(() => findInAttach(term), 160);
});
$('attach-find')?.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  clearTimeout(attachFindTimer);
  findInAttach(event.target.value);
});
$('attach-find-next')?.addEventListener('click', () => stepAttachHit(1));

$('editor-save').addEventListener('click', () => { if (saveEditor()) closeEditor(); });

// The preview follows the title as it is typed, and the window size.
$('editor-title')?.addEventListener('input', () => { commitEditorState('title'); scheduleEditorPreview(); });

// Undo and redo: the buttons, and Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y.
$('editor-undo')?.addEventListener('click', undoEditor);
$('editor-redo')?.addEventListener('click', redoEditor);
editorDialog.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = String(event.key || '').toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  // The rich text editor keeps its own steps for the text of the card.
  if (event.target.closest && event.target.closest('#editor-mount')) return;
  event.preventDefault();
  if (key === 'y' || event.shiftKey) redoEditor();
  else undoEditor();
});

// The plain fields keep a step each.
for (const [fieldId, kind] of [['editor-subcategory', 'subcategory'], ['editor-info', 'info'], ['editor-tags', 'tags'], ['editor-todos', 'todos']]) {
  $(fieldId)?.addEventListener('input', () => commitEditorState(kind));
}
$('editor-stage')?.addEventListener('change', () => commitEditorState('stage'));
window.addEventListener('resize', () => { if (editorDialog.open) refreshEditorPreview(); });

// The tab strip: Text, Picture, Files, Chart. Each tab shows what you can edit.
editorDialog.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-editor-tab]');
  if (!tab) return;
  showEditorTab(tab.dataset.editorTab);
});

// The picture tab works on a draft. Save writes it onto the card.
$('editor-picture-pick')?.addEventListener('click', () => $('editor-picture-input')?.click());
$('editor-picture-input')?.addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file || !editorPicture) return;
  const image = await pictureFromFile(file);
  if (!image) return;
  editorPicture.image = image;
  editorPicture.fileName = file.name;
  editorPicture.mime = file.type;
  editorPicture.picX = 50;
  editorPicture.picY = 50;
  editorPicture.picZoom = 1;
  editorPicture.picGrow = false;
  editorPicture.picOnly = false;
  editorPicture.picFit = true;
  editorPictureDirty = true;
  commitEditorState('picture');
  renderEditorPicture();
});
$('editor-picture-web')?.addEventListener('click', async () => {
  if (!editorPicture) return;
  const value = await askName('Picture from a web address', '', 'Paste the address of the picture. It must start with https://');
  if (value == null) return;
  const url = webPictureUrl(value);
  if (!url) {
    toast('That is not a web address for a picture.');
    return;
  }
  editorPicture.image = url;
  editorPicture.fileName = pictureNameFromUrl(url);
  editorPicture.mime = '';
  editorPicture.picX = 50;
  editorPicture.picY = 50;
  editorPicture.picZoom = 1;
  editorPicture.picGrow = false;
  editorPicture.picOnly = false;
  editorPicture.picFit = true;
  editorPictureDirty = true;
  commitEditorState('picture');
  renderEditorPicture();
});
$('editor-picture-off')?.addEventListener('click', () => {
  if (!editorPicture) return;
  editorPicture.image = '';
  editorPicture.fileName = '';
  editorPicture.mime = '';
  editorPicture.picX = 50;
  editorPicture.picY = 50;
  editorPicture.picZoom = 1;
  editorPicture.picGrow = false;
  editorPicture.picOnly = false;
  editorPicture.picFit = false;
  editorPictureDirty = true;
  renderEditorPicture();
});
$('editor-picture-zoom')?.addEventListener('input', (event) => {
  if (!editorPicture || !editorPicture.image) return;
  editorPicture.picZoom = Math.max(1, Math.min(4, (Number(event.target.value) || 100) / 100));
  if (editorPicture.picZoom > 1) editorPicture.picFit = false;
  editorPictureDirty = true;
  commitEditorState('picture-size');
  scheduleEditorPreview();
});
$('editor-picture-centre')?.addEventListener('click', () => {
  if (!editorPicture) return;
  editorPicture.picX = 50;
  editorPicture.picY = 50;
  editorPicture.picZoom = 1;
  editorPictureDirty = true;
  commitEditorState('picture');
  renderEditorPicture();
});
$('editor-picture-fit')?.addEventListener('click', () => {
  if (!editorPicture || !editorPicture.image) return;
  editorPicture.picX = 50;
  editorPicture.picY = 50;
  editorPicture.picZoom = 1;
  editorPicture.picGrow = false;
  editorPicture.picFit = true;
  editorPictureDirty = true;
  commitEditorState('picture');
  renderEditorPicture();
  toast('The picture fits the card. The whole picture shows.');
});
$('editor-picture-grow')?.addEventListener('click', () => {
  if (!editorPicture || !editorPicture.image) return;
  editorPicture.picGrow = true;
  editorPicture.picFit = false;
  editorPictureDirty = true;
  renderEditorPicture();
  toast('The card grows when you save.');
});
$('editor-picture-grow-off')?.addEventListener('click', () => {
  if (!editorPicture) return;
  editorPicture.picGrow = false;
  editorPictureDirty = true;
  renderEditorPicture();
});
$('editor-picture-only')?.addEventListener('click', () => {
  if (!editorPicture || !editorPicture.image) return;
  editorPicture.picOnly = !editorPicture.picOnly;
  editorPictureDirty = true;
  renderEditorPicture();
});
$('editor-picture-in-text')?.addEventListener('click', () => {
  showEditorTab('text');
  requestAnimationFrame(() => {
    editorApi?.focus();
    editorApi?.insert('picture');
  });
});
$('editor-picture-as-file')?.addEventListener('click', () => {
  showEditorTab('files');
  requestAnimationFrame(() => $('editor-attach-input')?.click());
});
$('editor-picture-alt')?.addEventListener('input', (event) => {
  if (!editorPicture) return;
  editorPicture.alt = String(event.target.value || '').slice(0, 200);
  editorPictureDirty = true;
  commitEditorState('alt');
  scheduleEditorPreview();
});
$('editor-picture-page')?.addEventListener('click', () => {
  if (!editorPicture || !editorPicture.image) return;
  const caption = String(editorPicture.alt || '').trim();
  const html = `<img src="${editorPicture.image}" alt="${esc(caption || editorPicture.fileName || 'Picture')}" />`
    + (caption ? `<p class="cap">${esc(caption)}</p>` : '');
  window.open(blobPage(editorPicture.fileName || 'Picture', html), '_blank', 'noopener');
});

// The chart tab works on a draft too. A card can gain or lose its chart here.
$('editor-pane-chart')?.addEventListener('click', (event) => {
  if (event.target.closest('[data-chart-page]')) {
    const draft = editorPreviewNote();
    if (!draft || !draft.chart) return;
    const html = chartSvg({ ...draft, w: 900, h: 600 }, 900, 600);
    window.open(blobPage((draft.title || 'Chart') + ' · chart', html), '_blank', 'noopener');
    return;
  }
  if (event.target.closest('[data-chart-add]')) {
    editorChart = { type: 'bar', data: [{ label: 'Plan', value: 3 }, { label: 'Build', value: 6 }, { label: 'Test', value: 4 }], opts: { values: false, grid: false, legend: false, sort: false } };
    renderEditorChart();
    return;
  }
  if (event.target.closest('[data-chart-off]')) {
    editorChart = null;
    renderEditorChart();
  }
});
$('editor-pane-chart')?.addEventListener('input', (event) => {
  const values = event.target.closest('[data-chart-values]');
  if (!values || !editorChart) return;
  editorChart.data = parseChartText(values.value);
  commitEditorState('chart-values');
  scheduleEditorPreview();
});
$('editor-pane-chart')?.addEventListener('change', (event) => {
  const opt = event.target.closest('[data-chart-opt]');
  if (opt && editorChart) {
    if (!editorChart.opts) editorChart.opts = { values: false, grid: false, legend: false, sort: false };
    editorChart.opts[opt.dataset.chartOpt] = opt.checked;
    commitEditorState('chart-opt');
    refreshEditorPreview();
    return;
  }
  const type = event.target.closest('[data-chart-type-edit]');
  if (!type || !editorChart) return;
  editorChart.type = CHART_TYPES.some((item) => item.v === type.value) ? type.value : 'bar';
  commitEditorState('chart-type');
  refreshEditorPreview();
});

// The details tab: the type chips, the ladder step and the link search.
$('editor-pane-details')?.addEventListener('click', (event) => {
  const back = event.target.closest('[data-editor-backlink]');
  if (back) {
    // Leaving this window drops the drafts, as Cancel does.
    closeEditor();
    setTimeout(() => openCaptureCard(back.dataset.editorBacklink), 140);
    return;
  }
  if (!editorDetails) return;
  const chip = event.target.closest('[data-editor-type]');
  if (chip) {
    editorDetails.type = chip.dataset.editorType;
    editorDetails.dirty = true;
    renderEditorDetails();
    refreshEditorPreview();
    return;
  }
  if (event.target.closest('[data-editor-link-clear]')) {
    editorDetails.link = null;
    editorDetails.dirty = true;
    renderEditorDetails();
    refreshEditorPreview();
    return;
  }
  const hit = event.target.closest('[data-editor-link]');
  if (hit) {
    const target = captureTargets().find((item) => item.id === hit.dataset.editorLink);
    if (target) {
      editorDetails.link = { id: target.id, label: target.label, kind: target.kind };
      editorDetails.dirty = true;
      renderEditorDetails();
      refreshEditorPreview();
    }
  }
});
$('editor-pane-details')?.addEventListener('input', (event) => {
  if (event.target.id === 'editor-link-search') renderEditorLinks();
});
$('editor-pane-details')?.addEventListener('change', (event) => {
  if (event.target.id !== 'editor-ladder' || !editorDetails) return;
  editorDetails.form = event.target.value;
  editorDetails.dirty = true;
  commitEditorState('details');
  refreshEditorPreview();
});

// The ink tab: Clear is a draft too, so Cancel brings the lines back.
$('editor-ink-clear')?.addEventListener('click', () => {
  editorInkCleared = !editorInkCleared;
  renderEditorInk();
});

// The tab strip works from the keyboard too: Left, Right, Home and End.
editorDialog.querySelector('.editor-tabs')?.addEventListener('keydown', (event) => {
  const order = ['text', 'details', 'picture', 'files', 'chart', 'ink'];
  const at = order.indexOf(event.target.dataset ? event.target.dataset.editorTab : '');
  if (at < 0) return;
  let next = null;
  if (event.key === 'ArrowRight') next = (at + 1) % order.length;
  else if (event.key === 'ArrowLeft') next = (at + order.length - 1) % order.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = order.length - 1;
  if (next == null) return;
  event.preventDefault();
  showEditorTab(order[next]);
  editorDialog.querySelector('[data-editor-tab="' + order[next] + '"]')?.focus();
});

// The files tab takes a drop: the same list as Add a file.
const filesPane = $('editor-pane-files');
filesPane?.addEventListener('dragover', (event) => {
  if (!event.dataTransfer || ![...event.dataTransfer.types].includes('Files')) return;
  event.preventDefault();
  filesPane.classList.add('drag-over');
});
filesPane?.addEventListener('dragleave', (event) => {
  if (!filesPane.contains(event.relatedTarget)) filesPane.classList.remove('drag-over');
});
filesPane?.addEventListener('drop', async (event) => {
  event.preventDefault();
  filesPane.classList.remove('drag-over');
  const files = event.dataTransfer && event.dataTransfer.files;
  if (files && files.length) await addAttachmentFiles(files);
});
$('editor-cancel').addEventListener('click', closeEditor);
$('editor-form').addEventListener('submit', (event) => event.preventDefault());

/* ------------------------------------------------------------------ capture */

function bytesWords(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(1)} GB`;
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

function paintPicture(el, place) {
  el.style.setProperty('--pic-x', place.x + '%');
  el.style.setProperty('--pic-y', place.y + '%');
  el.style.setProperty('--pic-z', place.z);
}

// A drag on the preview moves the picture inside its frame, so the person sees
// the crop before it is saved.
function dragPictureIn(frame, draftOf = () => captureDraft, onChange = () => {}) {
  frame.addEventListener('pointerdown', (event) => {
    const draft = draftOf();
    if (!draft || !draft.image || event.button !== 0) return;
    event.preventDefault();
    const rect = frame.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    const from = picturePlace(draft);
    const move = (e) => {
      const now = draftOf();
      if (!now) return;
      const dx = ((e.clientX - start.x) / Math.max(1, rect.width) / from.z) * 100;
      const dy = ((e.clientY - start.y) / Math.max(1, rect.height) / from.z) * 100;
      now.picX = Math.max(0, Math.min(100, Math.round((from.x - dx) * 10) / 10));
      now.picY = Math.max(0, Math.min(100, Math.round((from.y - dy) * 10) / 10));
      paintPicture(frame, picturePlace(now));
      onChange();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

// A corner grip on the crop window zooms the picture. A drag away from the
// middle makes it larger, and a drag toward the middle makes it smaller.
function zoomPictureGrip(frame, grip, draftOf = () => captureDraft, zoomEl = $('capture-picture-zoom'), onChange = () => {}) {
  grip.addEventListener('pointerdown', (event) => {
    const draft = draftOf();
    if (!draft || !draft.image || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = frame.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const startDist = Math.max(10, Math.hypot(event.clientX - cx, event.clientY - cy));
    const from = picturePlace(draft).z;
    const move = (e) => {
      const now = draftOf();
      if (!now) return;
      const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
      now.picZoom = Math.max(1, Math.min(4, Math.round(from * (dist / startDist) * 100) / 100));
      paintPicture(frame, picturePlace(now));
      if (zoomEl) zoomEl.value = String(Math.round(now.picZoom * 100));
      onChange();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

function renderCapturePreview() {
  capturePreviewEl.replaceChildren();
  if (!captureDraft) return;
  if (captureDraft.image) {
    const frame = document.createElement('div');
    frame.className = 'capture-frame';
    frame.title = 'Drag the picture to move it inside the card';
    const img = document.createElement('img');
    img.src = captureDraft.image;
    img.alt = captureDraft.fileName || 'Captured image';
    paintPicture(frame, picturePlace(captureDraft));
    frame.append(img);
    const grip = document.createElement('span');
    grip.className = 'capture-grip';
    grip.title = 'Drag this corner to zoom the picture';
    frame.append(grip);
    dragPictureIn(frame);
    zoomPictureGrip(frame, grip);
    capturePreviewEl.append(frame);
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
  const has = Boolean(captureDraft.image);
  capturePicturePick.textContent = has ? 'Change the picture…' : 'Choose a picture…';
  capturePictureOff.hidden = !has;
  const place = $('capture-place');
  if (place) place.hidden = !has;
  const zoom = $('capture-picture-zoom');
  if (zoom && has) zoom.value = String(Math.round(picturePlace(captureDraft).z * 100));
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

function openCaptureDialog(draft) {
  if (!draft) return;
  const text = String(draft.text || '').trim();
  const fileName = String(draft.fileName || '');
  const image = String(draft.image || '');
  if (!text && !fileName && !image) {
    toast('Nothing to add.');
    return;
  }
  if (captureDialog.open) captureDialog.close();
  const type = CAPTURE_TYPES.includes(draft.type) ? draft.type : 'Note';
  captureDraft = {
    text,
    title: truncateTitle(draft.title),
    image,
    fileName,
    mime: draft.mime || '',
    size: draft.size || 0,
    picX: Number.isFinite(draft.picX) ? draft.picX : 50,
    picY: Number.isFinite(draft.picY) ? draft.picY : 50,
    picZoom: Number.isFinite(draft.picZoom) && draft.picZoom > 0 ? draft.picZoom : 1,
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
  captureHeading.textContent = 'Add what you have';
  captureAddBtn.textContent = 'Add it';
  captureSearchEl.value = '';
  captureStageEl.value = captureDraft.form;
  renderCaptureChips();
  renderCapturePreview();
  renderCaptureResults();
  captureDialog.showModal();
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

// Attach a document: Word, PowerPoint, a sheet, EPUB, mail and the like. Its
// words become lines on one card, so the user can highlight lines and make the wheel.
function pickDocFile() {
  const input = $('attach-document-input');
  if (!input) return;
  input.value = '';
  input.click();
}

// A .docx file is a zip. Read word/document.xml and keep its text.
async function docxText(file) {
  const entries = await zipReadText(file, (name) => name === 'word/document.xml');
  return entries['word/document.xml'] ? wordText(entries['word/document.xml']) : '';
}

// Lines of a sheet, one line for each row: A1 | B1 | C1. A gap keeps its place.
function sheetLines(cells) {
  const rows = new Map();
  for (const [ref, value] of Object.entries(cells || {})) {
    const hit = /^([A-Z]+)(\d+)$/.exec(ref);
    const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!hit || !text) continue;
    const col = hit[1].split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
    const row = Number(hit[2]);
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row).set(col, text);
  }
  return [...rows.keys()]
    .sort((a, b) => a - b)
    .map((row) => {
      const cellsOf = rows.get(row);
      const last = Math.max(...cellsOf.keys());
      const parts = [];
      for (let col = 1; col <= last; col += 1) parts.push(cellsOf.get(col) || '');
      return parts.join(' | ').replace(/[ |]+$/, '');
    })
    .filter(Boolean);
}

// Lines of a slide show: one heading for each slide, then its words.
function slideLines(slides) {
  const out = [];
  for (const [at, slide] of (slides || []).entries()) {
    out.push(`# ${String((slide && slide.title) || '').trim() || `Slide ${at + 1}`}`);
    const sub = String((slide && slide.subtitle) || '').trim();
    if (sub && sub !== String((slide && slide.title) || '').trim()) out.push(sub);
    const body = String((slide && slide.body) || '').trim() || htmlLines((slide && slide.html) || '');
    for (const line of body.split('\n')) if (line.trim()) out.push(line.trim());
  }
  return out;
}

// One cell of a table row, as words.
function labelsOf(row) {
  return [...row.children].map((cell) => String(cell.textContent || '').replace(/\s+/g, ' ').trim());
}

// HTML as plain lines: a heading keeps a #, a bullet keeps a -, a cell its row.
function htmlLines(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  for (const drop of doc.querySelectorAll('script,style')) drop.remove();
  const out = [];
  for (const br of doc.querySelectorAll('br')) br.replaceWith('\n');
  const words = (node) => String(node.textContent || '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const el of doc.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,tr')) {
    if (el.tagName !== 'TR' && el.closest('tr') && el.tagName !== 'TD') continue;
    if (el.tagName === 'LI' && el.closest('li') !== el) continue;
    const lines = words(el);
    if (!lines.length) continue;
    if (el.tagName === 'LI') out.push(...lines.map((line) => '- ' + line));
    else if (/^H[1-6]$/.test(el.tagName)) out.push('#'.repeat(Number(el.tagName[1])) + ' ' + lines.join(' '));
    else if (el.tagName === 'TR') out.push(labelsOf(el).join(' | '));
    else out.push(...lines);
  }
  return out.length ? out.join('\n') : String(doc.body ? doc.body.textContent : '').trim();
}

// A CraftWorks reader result as lines for one document card.
function readerLines(result) {
  if (!result) return '';
  if (result.kind === 'sheet') return sheetLines(result.cells).join('\n');
  if (result.kind === 'slides') return slideLines(result.slides).join('\n');
  // HTML keeps the blocks apart; its plain copy runs the paragraphs together.
  if (String(result.html || '').trim()) return htmlLines(result.html);
  return String(result.text || '');
}

// The text of one file, and a flag when only its words came out (an old file).
// A picture inside the file comes along too, at its place in the words.
async function readDocFile(file) {
  const plain = { text: '', textOnly: false, pictures: [] };
  const name = String(file.name || '');
  const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/) || ['', ''])[1];
  // A file that gives its lines in order, else nothing (the words come next).
  const ordered = async (step, ...args) => {
    try {
      const got = await step(...args);
      if (got && String(got.text || '').trim()) return got;
    } catch {
      /* no order for this file: its words come without the pictures */
    }
    return null;
  };
  if (DOC_WORD.includes(ext)) {
    const got = await ordered(docxInOrder, file);
    if (got) return { text: got.text, textOnly: false, pictures: got.pictures };
    return { text: await docxText(file), textOnly: false, pictures: [] };
  }
  if (String(file.type).startsWith('text/') || /\.(md|markdown|txt|text|csv|tsv|json|html?|xml|log|ya?ml)$/i.test(name)) {
    return { text: await file.text(), textOnly: false, pictures: [] };
  }
  // The other formats come from the CraftWorks reader: PowerPoint, OpenDocument
  // sheets, old Word and Excel, EPUB, MHTML, FB2, mail, vCard and calendar.
  const reader = window.CraftWorksImport;
  if (!reader || typeof reader.read !== 'function') return plain;
  const got = await reader.read(file, { maxPicture: 400 * 1024 }).catch(() => null);
  if (!got) return plain;
  const inOrder = DOC_ODF.includes(ext) ? await ordered(odtInOrder, file)
    : DOC_SLIDES.includes(ext) ? await ordered(pptxInOrder, file, got) : null;
  if (inOrder) return { text: inOrder.text, textOnly: false, pictures: inOrder.pictures };
  return { text: readerLines(got), textOnly: Boolean(got.textOnly), pictures: await docPictures(file, got).catch(() => []) };
}

// A book file, as HTML with its headings. The CraftWorks reader keeps h1, h2 and
// h3 for an EPUB, a Word file, an OpenDocument file and a web page.
async function readBookFile(file) {
  const name = String(file.name || '');
  if (/\.pdf$/i.test(name)) {
    const got = await readPdf(file).catch((error) => {
      console.warn('The PDF reader stopped:', error);
      return null;
    });
    return { html: '', text: '', blocks: got && got.blocks ? got.blocks : [] };
  }
  const reader = window.CraftWorksImport;
  if (reader && typeof reader.read === 'function' && !/\.(txt|text)$/i.test(name)) {
    const got = await reader.read(file, { maxPicture: 0 }).catch(() => null);
    if (got && got.html) return { html: got.html, text: got.text || '' };
    if (got && got.text) return { html: '', text: got.text };
  }
  return { html: '', text: await file.text() };
}

// Map a file: one group for each heading, one card for each part under it. A
// book, a report, a manual and a set of notes all read the same way. The board
// goes into a notebook called Reading, and the page takes the name of the file.
async function mapBookFromFile(file) {
  if (!file) return;
  // A file from the web often has an underscore in its name: it reads as a space
  // on the board.
  const title = truncateTitle(String(file.name || '').replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim()) || 'A file';
  toast('Reading ' + title + '…');
  const got = await readBookFile(file);
  const built = mapBook({ html: got.html, text: got.text, blocks: got.blocks, title, newId: (kind) => `${kind}-${uid()}` });
  if (!built.page) {
    toast('That file has no headings or lines I can read.');
    return;
  }
  // The home is a notebook called Reading. A board made by an earlier build
  // went into Books, so that one is used again when it is there.
  const home = data.notebooks.find((item) => ['Reading', 'Books'].includes(String(item.name || '')));
  let binder = home && data.binders.find((item) => item.id === home.binderId);
  if (!binder) binder = data.binders.find((item) => ['Reading', 'Books'].includes(String(item.name || '')));
  if (!binder) {
    binder = { id: uid(), name: 'Reading', color: '#9b8cff', note: 'Boards mapped from a file.' };
    data.binders.push(binder);
  }
  let notebook = home;
  if (!notebook) {
    notebook = { id: uid(), name: 'Reading', color: '#9b8cff', binderId: binder.id, sections: [] };
    data.notebooks.push(notebook);
  }
  if (!notebook.sections.length) notebook.sections.push({ id: uid(), name: notebook.name, pages: [] });
  // The same file twice makes two pages, so the second one takes a number.
  const taken = new Set();
  for (const item of data.notebooks) {
    for (const section of item.sections) {
      for (const page of section.pages) taken.add(String(page.name || ''));
    }
  }
  let pageName = built.page.name;
  if (taken.has(pageName)) {
    let count = 2;
    while (taken.has(pageName + ' (' + count + ')')) count += 1;
    pageName = pageName + ' (' + count + ')';
  }
  built.page.name = pageName;
  mark();
  built.page.parentId = null;
  notebook.sections[0].pages.push(built.page);
  persist();
  selectPage(built.page.id);
  toast('Mapped ' + plural(built.chapters, 'group') + ' and ' + plural(built.cards, 'card') + '. Open a group to read it.');
}

async function addDocFromFile(file) {
  if (!file) return;
  const got = await readDocFile(file);
  const text = got.text;
  if (!String(text || '').trim()) {
    toast('That file has no text to read. For Word, save it as .docx or .txt.');
    return;
  }
  const body = sectionsFromText(text);
  if (!body.length) {
    toast('That document has no lines to read.');
    return;
  }
  // A picture keeps the place it holds in the file, as a line of its own. A
  // picture with no place (a page of a comic book) goes at the foot of the card.
  const sections = picSections(body, got.pictures || [], true).slice(0, DOC_SECTIONS_MAX);
  const placed = sections.filter((sec) => sec.kind === 'file' && sec.file).length;
  mark();
  const at = boardCenter();
  const title = truncateTitle(String(file.name || '').replace(/\.[^.]+$/, '')) || 'Document';
  const note = makeNote('', at.x - 170, at.y - 150, 340, 300, 'yellow', { parentId: viewParent || null, title });
  note.kind = 'doc';
  note.doc = { sections };
  activeNotes().push(note);
  sel = note.id;
  selected = new Set([note.id]);
  persist();
  renderAll();
  centerViewOnNote(note);
  const only = got.textOnly ? ' Only the text came out of this file; the layout and the pictures stay behind.' : '';
  const picWords = placed ? ` ${placed === 1 ? '1 picture came' : placed + ' pictures came'} along.` : '';
  toast(`Attached ${file.name}. ${sections.length} lines.${picWords} Highlight lines, then press Wheel.${only}`);
}

$('attach-document-input').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (file) addDocFromFile(file).catch(() => toast('That file could not be read.'));
});

async function wrapSelected() {
  const notes = [...selected]
    .map(findActiveNote)
    .filter((n) => n && n.class === 'note' && (n.parentId || null) === (viewParent || null));
  if (notes.length < 2) {
    toast('Select two or more notes with Shift or Ctrl, then wrap them.');
    return;
  }
  // Two or more scraps make one card with a list, not a group.
  if (notes.every((note) => note.loose === 'scrap')) {
    combineScraps(notes);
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

// One short line of a scrap, ready to become a list item.
function scrapText(note) {
  const text = String((note && note.text) || '').replace(/\s+/g, ' ').trim();
  return text && text !== 'Scrap paper' ? text.slice(0, 60) : 'Scrap';
}

// Combine scraps into one card with a list. Each scrap becomes one item.
function combineScraps(scraps) {
  const notes = [...scraps].sort((a, b) => a.y - b.y || a.x - b.x);
  if (notes.length > LIST_ITEMS_MAX) {
    toast(`That is ${notes.length} scraps. A list holds ${LIST_ITEMS_MAX}. Select fewer scraps.`);
    return;
  }
  mark();
  const minX = Math.min(...notes.map((n) => n.x));
  const minY = Math.min(...notes.map((n) => n.y));
  const maxX = Math.max(...notes.map((n) => n.x + n.w));
  const maxY = Math.max(...notes.map((n) => n.y + n.h));
  const card = makeNote(
    '',
    Math.round(minX + (maxX - minX) / 2) - 120,
    Math.round(minY + (maxY - minY) / 2) - 100,
    240,
    200,
    'yellow',
    { parentId: viewParent || null }
  );
  card.kind = 'list';
  card.title = 'Scrap list';
  card.list = { title: 'Scrap list', items: notes.map((note) => ({ id: uid(), text: scrapText(note) })) };
  const list = activeNotes();
  const gone = new Set(notes.map((note) => note.id));
  for (const note of notes) {
    const at = list.indexOf(note);
    if (at >= 0) list.splice(at, 1);
  }
  const links = activeLinks();
  const kept = links.filter((link) => !gone.has(link.from) && !gone.has(link.to));
  if (kept.length !== links.length) {
    links.length = 0;
    links.push(...kept);
  }
  list.push(card);
  sel = card.id;
  selected = new Set([card.id]);
  persist();
  renderAll();
  toast(`Made one list from ${notes.length} scraps. Double-click an item to rename it.`);
}

// Combine any two or more boxes into one large note. A card gives its text, a
// list gives its title and items, and a group is skipped.
function mergeNotes(notes) {
  const ordered = [...notes].sort((a, b) => a.y - b.y || a.x - b.x);
  // A list stays a list: its title becomes a heading row, then its items.
  // Items keep their own ids, so a string on an item still finds it.
  const itemIds = new Set();
  const items = ordered
    .filter((note) => note.list)
    .flatMap((note) => {
      const name = String(note.title || '').trim();
      const rows = note.list.items.map((item) => {
        const id = item.id && !itemIds.has(item.id) ? item.id : uid();
        itemIds.add(id);
        return { id, text: String(item.text || 'Item').slice(0, 300), ...(item.heading ? { heading: true } : {}) };
      });
      if (!name) return rows;
      const id = uid();
      itemIds.add(id);
      return [{ id, text: name, heading: true }, ...rows];
    });
  const parts = [];
  for (const note of ordered) {
    if (note.list) continue;
    const name = String(note.title || '').trim() || displayTitle(note);
    const body = note.html ? sanitizeRich(note.html) : textToHtml(note.text || '');
    if (String(body || '').trim()) parts.push(`<h3>${esc(name)}</h3>${body}`);
  }
  if (!parts.length && !items.length) {
    toast('Nothing to combine. Add some text to the boxes first.');
    return;
  }
  if (items.length > LIST_ITEMS_MAX) {
    toast(`These boxes hold ${items.length} list rows. A list holds ${LIST_ITEMS_MAX}. Select fewer boxes.`);
    return;
  }
  const hasList = items.length > 0;
  const width = hasList ? 300 : 400;
  mark();
  const minX = Math.min(...ordered.map((n) => n.x));
  const minY = Math.min(...ordered.map((n) => n.y));
  const maxX = Math.max(...ordered.map((n) => n.x + n.w));
  const maxY = Math.max(...ordered.map((n) => n.y + n.h));
  const card = makeNote(
    '',
    Math.round(minX + (maxX - minX) / 2) - width / 2,
    Math.round(minY + (maxY - minY) / 2) - 130,
    width,
    260,
    'yellow',
    { parentId: viewParent || null }
  );
  card.title = hasList ? 'Combined list' : 'Combined note';
  if (hasList) {
    card.kind = 'list';
    card.list = { title: 'Combined list', items };
  }
  if (parts.length) card.html = parts.join('');
  const list = activeNotes();
  const gone = new Set(ordered.map((note) => note.id));
  for (const note of ordered) {
    const at = list.indexOf(note);
    if (at >= 0) list.splice(at, 1);
  }
  // A string on a card, or on one of its list rows, moves to the new card. A
  // row keeps its id, so the string still ends on the same row.
  const links = activeLinks();
  const seenPairs = new Set();
  const moved = [];
  for (const link of links) {
    for (const side of ['from', 'to']) {
      if (!gone.has(link[side])) continue;
      link[side] = card.id;
      const key = side === 'from' ? 'fromAnchor' : 'toAnchor';
      const anchor = String(link[key] || '');
      const itemId = anchor.startsWith('item:') ? anchor.split(':')[1] : '';
      // A line or a row that did not come over loses its anchor, not its string.
      if (anchor && !itemIds.has(itemId)) link[key] = '';
    }
    if (link.from === link.to) continue;
    const pair = link.from + '>' + link.to;
    if (seenPairs.has(pair)) continue;
    seenPairs.add(pair);
    moved.push(link);
  }
  links.length = 0;
  links.push(...moved);
  list.push(card);
  sel = card.id;
  selected = new Set([card.id]);
  persist();
  renderAll();
  // Grow the card until every line shows.
  const el = canvas.querySelector(`.note[data-id="${CSS.escape(card.id)}"]`);
  if (el) {
    const fitted = fitElementSize(el, card.w, card.h);
    card.w = fitted.w;
    card.h = fitted.h;
    persist();
    renderBoard();
  }
  toast(`Combined ${ordered.length} boxes into one ${hasList ? 'list' : 'note'}.`);
}

function combineSelected() {
  const notes = [...selected]
    .map(findActiveNote)
    .filter((note) => note && note.class === 'note' && (note.parentId || null) === (viewParent || null));
  if (notes.length < 2) {
    toast('Select two or more boxes with Shift or Ctrl, then combine them.');
    return;
  }
  if (notes.every((note) => note.loose === 'scrap')) combineScraps(notes);
  else mergeNotes(notes);
}

// The list card under the pointer, if there is one. The dragged boxes are skipped.
function listCardAt(clientX, clientY, skip) {
  const hit = document
    .elementsFromPoint(clientX, clientY)
    .map((el) => (el.closest ? el.closest('.note') : null))
    .find((el) => el && !skip.has(el.dataset.id));
  if (!hit) return null;
  const note = findActiveNote(hit.dataset.id);
  return note && note.list ? note : null;
}

// Drop scraps on a list card and they join its list. Any other box moves as usual.
function addScrapsToList(card, notes) {
  if (!card || !card.list) return false;
  const scraps = notes.filter((note) => note && note.loose === 'scrap' && note.id !== card.id);
  if (!scraps.length || scraps.length !== notes.length) return false;
  const room = LIST_ITEMS_MAX - card.list.items.length;
  if (scraps.length > room) {
    toast(`This list has room for ${room} more ${room === 1 ? 'row' : 'rows'}. A list holds ${LIST_ITEMS_MAX}.`);
    return true;
  }
  mark();
  for (const scrap of scraps) card.list.items.push({ id: uid(), text: scrapText(scrap) });
  const list = activeNotes();
  const gone = new Set(scraps.map((note) => note.id));
  for (const scrap of scraps) {
    const at = list.indexOf(scrap);
    if (at >= 0) list.splice(at, 1);
  }
  const links = activeLinks();
  const kept = links.filter((link) => !gone.has(link.from) && !gone.has(link.to));
  if (kept.length !== links.length) {
    links.length = 0;
    links.push(...kept);
  }
  sel = card.id;
  selected = new Set([card.id]);
  persist();
  renderAll();
  toast(`Added ${scraps.length} scrap${scraps.length === 1 ? '' : 's'} to the list.`);
  return true;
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

// The order of the cards inside a group. The list starts from the flow numbers
// the cards already have. Only a drag, or an arrow, changes the order. A card
// keeps its place on the board; the numbers follow the list.
let orderDialog = null;
let orderForId = '';
let orderRows = [];
let orderDragId = null;

function groupOrderRows(group) {
  const kids = activeNotes().filter((note) => note.parentId === group.id);
  if (!kids.length) return [];
  const byId = new Map(kids.map((note) => [note.id, note]));
  const numbers = flowMap(activeNotes(), activeLinks()).numbers;
  const byNumber = kids.slice().sort((a, b) => String(numbers.get(a.id) || '')
    .localeCompare(String(numbers.get(b.id) || ''), undefined, { numeric: true })
    || (a.y - b.y) || (a.x - b.x));
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(group.order) ? group.order : []) {
    if (!byId.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  for (const note of byNumber) if (!seen.has(note.id)) out.push(note.id);
  return out;
}

function paintGroupOrder() {
  const list = orderDialog && orderDialog.querySelector('#go-list');
  if (!list) return;
  list.replaceChildren();
  const numbers = flowMap(activeNotes(), activeLinks()).numbers;
  orderRows.forEach((id, index) => {
    const note = findActiveNote(id);
    if (!note) return;
    const row = document.createElement('div');
    row.className = 'go-row';
    row.draggable = true;
    row.dataset.orderId = id;
    row.setAttribute('role', 'listitem');
    row.innerHTML = `<span class="go-grip" aria-hidden="true">⠿</span>
      <span class="go-num">${index + 1}</span>
      <span class="go-title"></span>
      <span class="go-was">${esc(String(numbers.get(id) || '·'))}</span>
      <button type="button" class="go-arrow" data-order-up title="Move up" aria-label="Move up">↑</button>
      <button type="button" class="go-arrow" data-order-down title="Move down" aria-label="Move down">↓</button>`;
    row.querySelector('.go-title').textContent = displayTitle(note);
    list.append(row);
  });
  const foot = orderDialog.querySelector('#go-note');
  if (foot) {
    foot.textContent = orderRows.length
      ? 'Row 1 takes number 1. The small number on the right is the number the card has now.'
      : 'This group holds no cards yet.';
  }
}

function moveOrderCard(fromId, toId, after) {
  if (!fromId || !toId || fromId === toId) return;
  const ids = orderRows.filter((id) => id !== fromId);
  let at = ids.indexOf(toId);
  if (at < 0) at = ids.length;
  else if (after) at += 1;
  ids.splice(at, 0, fromId);
  orderRows = ids;
  paintGroupOrder();
}

function bindOrderDialog(dialog) {
  const list = dialog.querySelector('#go-list');
  list.addEventListener('dragstart', (event) => {
    const row = event.target.closest('.go-row');
    if (!row) return;
    orderDragId = row.dataset.orderId;
    row.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', orderDragId); } catch {}
    }
  });
  list.addEventListener('dragend', () => {
    orderDragId = null;
    list.querySelectorAll('.go-row').forEach((row) => row.classList.remove('dragging', 'over'));
  });
  list.addEventListener('dragover', (event) => {
    if (!orderDragId) return;
    const row = event.target.closest('.go-row');
    if (!row || row.dataset.orderId === orderDragId) return;
    event.preventDefault();
    list.querySelectorAll('.go-row').forEach((item) => item.classList.toggle('over', item === row));
  });
  list.addEventListener('drop', (event) => {
    const row = event.target.closest('.go-row');
    if (!orderDragId || !row) return;
    event.preventDefault();
    const box = row.getBoundingClientRect();
    moveOrderCard(orderDragId, row.dataset.orderId, event.clientY > box.top + box.height / 2);
  });
  list.addEventListener('click', (event) => {
    const up = event.target.closest('[data-order-up]');
    const down = event.target.closest('[data-order-down]');
    if (!up && !down) return;
    const row = event.target.closest('.go-row');
    const at = orderRows.indexOf(row.dataset.orderId);
    const to = up ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= orderRows.length) return;
    const ids = orderRows.slice();
    ids.splice(at, 1);
    ids.splice(to, 0, row.dataset.orderId);
    orderRows = ids;
    paintGroupOrder();
  });
}

function openGroupOrder(id) {
  const group = findActiveNote(id);
  if (!group || group.class !== 'index') return;
  orderForId = id;
  orderRows = groupOrderRows(group);
  if (!orderDialog) {
    orderDialog = document.createElement('dialog');
    orderDialog.className = 'dialog group-order-dialog';
    orderDialog.innerHTML = `
      <h2>Order the cards in this group</h2>
      <p class="muted">Drag a row, or press an arrow. The first row takes number 1. The cards keep their place on the board.</p>
      <div id="go-list" class="go-list" role="list"></div>
      <p id="go-note" class="muted go-note"></p>
      <menu>
        <button type="button" class="btn" id="go-lay">Lay them out</button>
        <button type="button" class="btn" id="go-putin">Put cards in…</button>
        <button type="button" class="btn" id="go-clear">Back to the numbers</button>
        <button type="button" class="btn primary" id="go-done">Done</button>
      </menu>`;
    document.body.append(orderDialog);
    bindOrderDialog(orderDialog);
    orderDialog.querySelector('#go-done').addEventListener('click', saveGroupOrder);
    orderDialog.querySelector('#go-clear').addEventListener('click', clearGroupOrder);
    orderDialog.querySelector('#go-putin').addEventListener('click', () => openPutInGroup(orderForId));
    orderDialog.querySelector('#go-lay').addEventListener('click', layOutGroupOrder);
  }
  const head = orderDialog.querySelector('h2');
  if (head) head.textContent = 'Order the cards in “' + displayTitle(group) + '”';
  paintGroupOrder();
  orderDialog.showModal();
}

function saveGroupOrder() {
  const group = findActiveNote(orderForId);
  const ids = orderRows.slice();
  orderDialog.close();
  if (!group || !ids.length) return;
  const before = Array.isArray(group.order) ? group.order : [];
  if (before.length === ids.length && before.every((id, i) => id === ids[i])) return;
  mark();
  group.order = ids;
  persist();
  renderAll();
  toast('Order saved. The numbers follow it. Undo puts them back.');
}

function clearGroupOrder() {
  const group = findActiveNote(orderForId);
  if (!group) return;
  if (!Array.isArray(group.order)) {
    toast('This group already follows the place of its cards.');
    return;
  }
  mark();
  delete group.order;
  persist();
  renderAll();
  orderRows = groupOrderRows(group);
  paintGroupOrder();
  toast('The cards follow their place again. Undo puts the list back.');
}

// Put cards in a group. A card only joins a group when the user ticks it and
// presses the button. A picked card starts ticked, so one press is enough.
// The card keeps its place on the board.
let putDialog = null;
let putForId = '';
let putPicked = new Set();

function putCandidates(group) {
  const notes = activeNotes().filter((note) => note.class !== 'index' && note.parentId !== group.id);
  return notes.sort((a, b) => (selected.has(a.id) ? 0 : 1) - (selected.has(b.id) ? 0 : 1)
    || displayTitle(a).localeCompare(displayTitle(b)));
}

function putWhere(note) {
  const holder = note.parentId ? findActiveNote(note.parentId) : null;
  return holder ? 'in “' + displayTitle(holder) + '”' : 'top of the board';
}

function paintPutFoot() {
  const group = findActiveNote(putForId);
  const go = putDialog && putDialog.querySelector('#put-go');
  if (!group || !go) return;
  const count = [...putPicked].filter((id) => {
    const note = findActiveNote(id);
    return note && note.parentId !== group.id;
  }).length;
  go.disabled = !count;
  go.textContent = count
    ? (count === 1 ? 'Put 1 card in this group' : 'Put ' + count + ' cards in this group')
    : 'Put cards in this group';
}

function paintPutDialog() {
  const group = findActiveNote(putForId);
  const list = putDialog && putDialog.querySelector('#put-list');
  if (!group || !list) return;
  list.replaceChildren();
  const notes = putCandidates(group);
  for (const note of notes) {
    const row = document.createElement('label');
    row.className = 'put-row';
    row.dataset.putId = note.id;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.putPick = '1';
    box.checked = putPicked.has(note.id);
    const name = document.createElement('span');
    name.className = 'put-title';
    name.textContent = displayTitle(note);
    const where = document.createElement('span');
    where.className = 'put-where';
    where.textContent = (selected.has(note.id) ? 'picked · ' : '') + putWhere(note);
    row.append(box, name, where);
    list.append(row);
  }
  const note = putDialog.querySelector('#put-note');
  if (note) {
    note.textContent = notes.length
      ? 'A card keeps its place on the board. Only the group changes.'
      : 'Every card on this board is already in this group.';
  }
  paintPutFoot();
}

function paintPutGroups() {
  const box = putDialog && putDialog.querySelector('#put-group');
  if (!box) return;
  const groups = activeNotes().filter((note) => note.class === 'index');
  box.replaceChildren();
  for (const group of groups) {
    const opt = document.createElement('option');
    opt.value = group.id;
    opt.textContent = displayTitle(group) + ' · '
      + activeNotes().filter((note) => note.parentId === group.id && note.class !== 'index').length + ' inside';
    box.append(opt);
  }
  box.value = putForId;
}

function openPutInGroup(id) {
  const groups = activeNotes().filter((note) => note.class === 'index');
  if (!groups.length) {
    toast('Make a group first. Pick 2 cards and press Wrap.');
    return;
  }
  const asked = id && findActiveNote(id);
  const here = !id && sel && findActiveNote(sel);
  putForId = (asked && asked.class === 'index' ? asked.id : '')
    || (here && here.class === 'index' ? here.id : '')
    || groups[0].id;
  putPicked = new Set();
  for (const note of activeNotes()) {
    if (note.class === 'index' || note.parentId === putForId) continue;
    if (selected.has(note.id)) putPicked.add(note.id);
  }
  if (!putDialog) {
    putDialog = document.createElement('dialog');
    putDialog.className = 'dialog put-dialog';
    putDialog.innerHTML = `
      <h2>Put cards in a group</h2>
      <p class="muted">Pick the group, tick the cards, then put them in. A card you picked on the board starts ticked.</p>
      <label class="put-group-row"><span>Group</span><select id="put-group"></select></label>
      <div id="put-list" class="put-list" role="group"></div>
      <p id="put-note" class="muted put-note"></p>
      <menu>
        <button type="button" class="btn" id="put-cancel">Cancel</button>
        <button type="button" class="btn primary" id="put-go" disabled>Put cards in this group</button>
      </menu>`;
    document.body.append(putDialog);
    putDialog.querySelector('#put-list').addEventListener('change', (event) => {
      const box = event.target.closest('[data-put-pick]');
      const row = box && box.closest('.put-row');
      if (!row) return;
      if (box.checked) putPicked.add(row.dataset.putId);
      else putPicked.delete(row.dataset.putId);
      paintPutFoot();
    });
    putDialog.querySelector('#put-group').addEventListener('change', (event) => {
      putForId = event.target.value;
      for (const picked of [...putPicked]) {
        const note = findActiveNote(picked);
        if (!note || note.parentId === putForId) putPicked.delete(picked);
      }
      paintPutDialog();
    });
    putDialog.querySelector('#put-cancel').addEventListener('click', () => putDialog.close());
    putDialog.querySelector('#put-go').addEventListener('click', putCardsInGroup);
    putDialog.addEventListener('close', () => { putPicked = new Set(); });
  }
  paintPutGroups();
  paintPutDialog();
  putDialog.showModal();
}

function putCardsInGroup() {
  const group = findActiveNote(putForId);
  if (!group) return;
  const ids = [...putPicked].filter((id) => {
    const note = findActiveNote(id);
    return note && note.parentId !== group.id;
  });
  putDialog.close();
  if (!ids.length) return;
  mark();
  for (const id of ids) findActiveNote(id).parentId = group.id;
  if (Array.isArray(group.order)) {
    const kept = group.order.slice();
    for (const id of ids) if (!kept.includes(id)) kept.push(id);
    group.order = kept;
  }
  persist();
  renderAll();
  if (orderDialog && orderDialog.open) {
    orderRows = groupOrderRows(group);
    paintGroupOrder();
  }
  toast((ids.length === 1 ? '1 card is' : ids.length + ' cards are') + ' in the group. Undo takes them out.');
}

// Lay the cards out in the order of the list: one column to the right of the
// group card, first row at the top. The cards keep their size. A press starts
// it, and one undo step puts every card back where it was.
function layOutGroupOrder() {
  const group = findActiveNote(orderForId);
  if (!group) return;
  const ids = orderRows.filter((id) => findActiveNote(id));
  if (!ids.length) {
    toast('This group holds no cards to lay out.');
    return;
  }
  const x = Math.round(group.x + group.w + 60);
  let y = Math.round(group.y);
  const plan = [];
  for (const id of ids) {
    const note = findActiveNote(id);
    plan.push({ note, x, y });
    y += note.h + 24;
  }
  const before = Array.isArray(group.order) ? group.order : [];
  const sameOrder = before.length === ids.length && before.every((id, at) => id === ids[at]);
  const samePlace = plan.every(({ note, x: px, y: py }) => Math.round(note.x) === px && Math.round(note.y) === py);
  const show = () => {
    orderDialog.close();
    openIndex(group.id);
  };
  if (sameOrder && samePlace) {
    show();
    toast('The cards already sit in this order.');
    return;
  }
  mark();
  for (const { note, x: px, y: py } of plan) {
    note.x = px;
    note.y = py;
  }
  if (Array.isArray(group.order)) group.order = ids;
  persist();
  show();
  toast('Cards laid out in this order. Undo puts them back.');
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
  return boardBranch(allPages(), id);
}

// One owner of a board move, for one board or for many. A board cannot sit
// under itself or under one of its own sub-boards.
function moveBoards(ids, parentId) {
  const list = [...new Set(ids)].filter((id) => findPage(id));
  if (!list.length) return false;
  const target = parentId ? findPage(parentId) : null;
  if (parentId && !target) return false;
  const banned = new Set();
  for (const id of list) for (const under of boardDescendants(id)) banned.add(under);
  if (parentId && banned.has(parentId)) {
    toast('A board cannot sit under itself or its own sub-board.');
    return false;
  }
  const changed = list.filter((id) => (findPage(id).page.parentId || null) !== (parentId || null));
  if (!changed.length) return false;
  mark();
  for (const id of changed) findPage(id).page.parentId = parentId || null;
  if (parentId) boardClosed.delete(parentId);
  persist();
  renderSection();
  toast(parentId
    ? 'Moved ' + plural(changed.length, 'board') + ' under “' + target.page.name + '”.'
    : 'Moved ' + plural(changed.length, 'board') + ' to the top level.');
  return true;
}

function moveBoard(id, parentId) {
  return moveBoards([id], parentId);
}

function placeBoardMenu(x, y) {
  // The menu must be on the screen before it can be measured.
  boardMenuEl.hidden = false;
  const left = Math.max(8, Math.min(x, window.innerWidth - boardMenuEl.offsetWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - boardMenuEl.offsetHeight - 8));
  boardMenuEl.style.left = left + 'px';
  boardMenuEl.style.top = top + 'px';
}

// One menu holds every board action: a new sub-board, a new name, a move and a
// delete. Move under… lists the boards that may hold this one.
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
    ? `<button type="button" role="menuitem" data-board-move="${esc(id)}" data-board-target="">Make top board</button>`
    : '';
  boardMenuEl.innerHTML = `<p class="menu-head">${esc(truncateTitle(hit.page.name))}</p>
    <button type="button" role="menuitem" data-board-props="${esc(id)}">Properties…</button>
    <button type="button" role="menuitem" data-board-new-sub="${esc(id)}">New sub-board</button>
    <button type="button" role="menuitem" data-board-rename="${esc(id)}">Rename…</button>
    <hr>
    <p class="menu-head">Move under…</p>
    ${buttons.join('') || '<p class="menu-empty">No other board.</p>'}${top}
    <hr>
    <button type="button" role="menuitem" class="menu-danger" data-board-del="${esc(id)}">Delete board…</button>`;
  placeBoardMenu(x, y);
}

// The same menu, for every picked board. A picked board and its sub-boards are
// not targets, because a board cannot sit under itself.
function openBoardBulkMenu(x, y) {
  const ids = [...boardSel].filter((id) => findPage(id));
  if (!ids.length) return;
  if (!groupMenuEl.hidden) closeGroupMenu();
  if (!treeMenuEl.hidden) closeTreeMenu();
  const banned = new Set();
  for (const id of ids) for (const under of boardDescendants(id)) banned.add(under);
  const others = allPages().filter((entry) => !banned.has(entry.page.id));
  const buttons = others.map((entry) => `<button type="button" role="menuitem" data-board-move-all="1" data-board-target="${esc(entry.page.id)}">${esc(truncateTitle(entry.page.name))}<span class="menu-why">${esc(truncateTitle(entry.notebook.name))}</span></button>`);
  boardMenuId = null;
  boardMenuEl.innerHTML = `<p class="menu-head">Move ${plural(ids.length, 'board')} under…</p>
    ${buttons.join('') || '<p class="menu-empty">No other board.</p>'}
    <hr>
    <button type="button" role="menuitem" data-board-move-all="1" data-board-target="">Make top boards</button>`;
  placeBoardMenu(x, y);
}

function closeBoardMenu() {
  boardMenuEl.hidden = true;
  boardMenuId = null;
}

// One shelf, binder or folder, found by kind. The same menu serves all three.
function orgEntity(kind, id) {
  if (kind === 'shelf') return data.binders.find((b) => b.id === id) || null;
  if (kind === 'binder') return data.notebooks.find((nb) => nb.id === id) || null;
  if (kind === 'folder') {
    for (const nb of data.notebooks) {
      const section = (nb.sections || []).find((s) => s.id === id);
      if (section) return section;
    }
  }
  return null;
}

// The higher rungs organize the same way: a new name, a folder to another
// binder, a binder to another shelf, and a shelf up or down the list.
function openOrgMenu(x, y, kind, id) {
  const item = orgEntity(kind, id);
  if (!item) return;
  if (!groupMenuEl.hidden) closeGroupMenu();
  if (!treeMenuEl.hidden) closeTreeMenu();
  boardMenuId = null;
  const rows = [`<p class="menu-head">${esc(truncateTitle(item.name))}</p>`];
  rows.push(`<button type="button" role="menuitem" data-org-props="${esc(id)}" data-org-kind="${kind}">Properties…</button>`);
  rows.push(`<button type="button" role="menuitem" data-org-rename="${esc(id)}" data-org-kind="${kind}">Rename…</button>`);
  if (kind === 'folder') {
    const owner = data.notebooks.find((nb) => (nb.sections || []).some((s) => s.id === id));
    const others = data.notebooks.filter((nb) => nb !== owner);
    rows.push('<hr><p class="menu-head">Move to binder…</p>');
    rows.push(others.length
      ? others.map((nb) => {
        const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
        return `<button type="button" role="menuitem" data-org-to="${esc(nb.id)}" data-org-kind="folder" data-org-id="${esc(id)}">${esc(truncateTitle(nb.name))}<span class="menu-why">${esc(shelf ? truncateTitle(shelf.name) : 'No shelf')}</span></button>`;
      }).join('')
      : '<p class="menu-empty">No other binder.</p>');
  }
  if (kind === 'binder') {
    rows.push('<hr><p class="menu-head">Move to shelf…</p>');
    rows.push(`<button type="button" role="menuitem" data-org-to="" data-org-kind="binder" data-org-id="${esc(id)}">No shelf</button>`);
    rows.push(data.binders.filter((b) => b.id !== item.binderId)
      .map((b) => `<button type="button" role="menuitem" data-org-to="${esc(b.id)}" data-org-kind="binder" data-org-id="${esc(id)}">${esc(truncateTitle(b.name))}</button>`)
      .join(''));
  }
  if (kind === 'shelf') {
    const now = item.color || '#ffd166';
    rows.push('<hr><p class="menu-head">Colour</p>');
    rows.push(`<div class="menu-swatches">${COLORS.map((name) => {
      const hex = NOTE_HEX[name] || '#ffd166';
      return `<button type="button" role="menuitem" class="menu-swatch${hex === now ? ' on' : ''}" data-shelf-color="${hex}" data-org-id="${esc(id)}" title="${name}" aria-label="${name}" style="--c:${hex}"></button>`;
    }).join('')}</div>`);
    rows.push(`<button type="button" role="menuitem" data-org-note="${esc(id)}">Note…</button>`);
    rows.push(`<button type="button" role="menuitem" data-org-act="up" data-org-kind="shelf" data-org-id="${esc(id)}">Move up</button>`);
    rows.push(`<button type="button" role="menuitem" data-org-act="down" data-org-kind="shelf" data-org-id="${esc(id)}">Move down</button>`);
  }
  boardMenuEl.innerHTML = rows.join('');
  placeBoardMenu(x, y);
}

async function renameOrg(kind, id) {
  const item = orgEntity(kind, id);
  if (!item) return;
  const next = await askName('Rename', item.name, 'The new name. The work inside stays.');
  if (next == null || !next.trim()) return;
  mark();
  item.name = truncateTitle(next.trim());
  persist();
  renderAll();
  renderSection();
  toast('Renamed to "' + item.name + '".');
}

// Make a mark first. If the move changes nothing, put the mark back.
function startOrgChange() {
  const before = undoStack.length;
  mark();
  return () => {
    if (undoStack.length > before) {
      undoStack.pop();
      undoNames.pop();
    }
    renderHistoryButtons();
  };
}

function moveFolderTo(sectionId, notebookId) {
  // A move that changes nothing keeps the undo history as it is.
  const owner = data.notebooks.find((nb) => (nb.sections || []).some((s) => s.id === sectionId));
  if (!owner || owner.id === notebookId) return;
  const drop = startOrgChange();
  if (!moveFolder(data, sectionId, notebookId)) {
    drop();
    return;
  }
  const to = data.notebooks.find((nb) => nb.id === notebookId);
  expanded.add('nb:' + notebookId);
  persist();
  renderAll();
  renderSection();
  toast('Folder moved to ' + to.name + '.');
}

function moveBinderTo(notebookId, shelfId) {
  const held = data.notebooks.find((nb) => nb.id === notebookId);
  if (!held || (held.binderId || null) === (shelfId || null)) return;
  const drop = startOrgChange();
  if (!moveBinder(data, notebookId, shelfId)) {
    drop();
    return;
  }
  const shelf = shelfId ? data.binders.find((b) => b.id === shelfId) : null;
  if (shelf) {
    expanded.add('binder:' + shelf.id);
    expanded.add('nb:' + notebookId);
  }
  persist();
  renderAll();
  renderSection();
  toast(shelf ? 'Binder moved to ' + shelf.name + '.' : 'Binder lifted off its shelf.');
}

function setOrgColour(kind, id, color) {
  const item = orgEntity(kind, id);
  if (!item) return;
  if (kind !== 'shelf' && kind !== 'binder') return;
  const now = item.color || (kind === 'shelf' ? '#ffd166' : '#6fb3ff');
  if (now === color) return;
  const drop = startOrgChange();
  const ok = kind === 'shelf' ? setShelfColor(data, id, color) : setBinderColor(data, id, color);
  if (!ok) {
    drop();
    return;
  }
  persist();
  renderAll();
  renderSection();
  if ($('props-dialog')?.open) propsOrg(kind, id);
  toast((ORG_DELETE_NAME[kind] || 'Item') + ' colour set.');
}

function setShelfColour(shelfId, color) {
  setOrgColour('shelf', shelfId, color);
}

async function noteShelf(shelfId) {
  const shelf = orgEntity('shelf', shelfId);
  if (!shelf) return;
  const next = await askName('Shelf note', shelf.note || '', 'One short line. It shows on the shelf card and on the bookshelf.');
  if (next == null) return;
  const drop = startOrgChange();
  if (!setShelfNote(data, shelfId, next)) {
    drop();
    return;
  }
  persist();
  renderAll();
  renderSection();
  if ($('props-dialog')?.open) propsOrg('shelf', shelfId);
  toast(next.trim() ? 'Shelf note saved.' : 'Shelf note cleared.');
}

// The wall of the library: one row for each shelf, with its binders on it.
function bookshelfHtml() {
  const rows = shelfRows(data);
  const total = rows.reduce((sum, row) => sum + row.binders.length, 0);
  if (!total && !data.binders.length) return `<p class="section-empty">${esc(sectionEmpty('shelves'))}</p>`;
  return `<div class="bookshelf">${rows.map(({ shelf, binders }) => {
    const color = (shelf && shelf.color) || '#ffd166';
    const name = shelf ? shelf.name : 'No shelf';
    const note = shelf && shelf.note ? `<span class="bookshelf-note">${esc(shelf.note)}</span>` : '';
    const menu = shelf ? orgMenuButton({ kind: 'shelf', id: shelf.id }) : '';
    const spines = binders.length
      ? binders.map((nb) => {
        const pages = nb.sections.reduce((sum, sec) => sum + sec.pages.length, 0);
        return `<button type="button" class="spine" draggable="true" data-card-kind="binder" data-card-id="${esc(nb.id)}" style="--c:${nb.color || '#6fb3ff'}" title="${esc(nb.name)}">
          <b>${esc(truncateTitle(nb.name))}</b>
          <span>${plural(nb.sections.length, 'folder')} · ${plural(pages, 'board')}</span>
        </button>`;
      }).join('')
      : '<span class="bookshelf-empty">No binder here yet.</span>';
    return `<section class="bookshelf-row${shelf ? '' : ' no-shelf'}" style="--c:${color}"${shelf ? ` data-shelf-row="${esc(shelf.id)}"` : ''}>
      <div class="bookshelf-head">
        <span class="bookshelf-name">${esc(truncateTitle(name))}</span>
        ${note}
        <span class="bookshelf-count">${plural(binders.length, 'binder')}</span>
        ${menu}
      </div>
      <div class="bookshelf-spines">${spines}</div>
    </section>`;
  }).join('')}</div>`;
}

function moveShelfBy(shelfId, dir) {
  const at = data.binders.findIndex((b) => b.id === shelfId);
  const to = at + (dir < 0 ? -1 : 1);
  if (at < 0 || to < 0 || to >= data.binders.length) return;
  const drop = startOrgChange();
  if (!shiftShelf(data, shelfId, dir)) {
    drop();
    return;
  }
  const shelf = data.binders.find((b) => b.id === shelfId);
  persist();
  renderAll();
  renderSection();
  toast('Shelf “' + shelf.name + '” moved ' + (dir < 0 ? 'up' : 'down') + '.');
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
  if (target.kind === 'ink') {
    return [
      { key: 'ink-info', label: 'Properties…' },
      { key: 'ink-delete', label: 'Delete this drawing' },
    ];
  }
  if (target.kind === 'board') {
    return [
      { key: 'idea', label: 'New idea here' },
      { key: 'props', label: 'Board properties…' },
      { key: 'whole', label: 'Show the whole board', off: !(sectionView || viewParent || tagFilter || wordFilter) },
      { key: 'fit', label: 'Fit the board' },
      { key: 'tidy', label: 'Tidy this board' },
      { key: 'simple', label: simpleView ? 'Full view' : 'Simple view' },
    ];
  }
  if (target.kind === 'note') {
    const mine = links.filter((link) => link.from === target.noteId || link.to === target.noteId);
    const note = findActiveNote(target.noteId);
    return [
      { key: 'info', label: 'Properties…' },
      { key: 'tie', label: 'Add string from this card' },
      note && note.class !== 'index' && note.list
        ? { key: 'item', label: 'Add item to the list' }
        : note && note.class !== 'index' && note.doc
          ? { key: 'section', label: 'Add a line to the document' }
          : note && note.class !== 'index'
            ? { key: 'list', label: 'Add list to this card' }
            : null,
      note && note.class !== 'index' && note.doc ? { key: 'mind', label: 'Make a mind map from this document' } : null,
      note && note.class !== 'index' && activeLinks().some((link) => link.from === note.id || link.to === note.id)
        ? { key: 'draft', label: 'Make a draft from this chain' }
        : null,
      note && note.class !== 'index' ? { key: 'source', label: 'Add the source…' } : null,
      note && note.class !== 'index' ? { key: 'kind-fleeting', label: (note.noteKind === 'fleeting' ? '✓ ' : '') + 'Note type: fleeting' } : null,
      note && note.class !== 'index' ? { key: 'kind-literature', label: (note.noteKind === 'literature' ? '✓ ' : '') + 'Note type: literature' } : null,
      note && note.class !== 'index' ? { key: 'kind-permanent', label: (note.noteKind === 'permanent' ? '✓ ' : '') + 'Note type: permanent' } : null,
      note && note.class !== 'index' && !note.list && !note.doc
        ? { key: 'doc', label: 'Make it a document' }
        : null,
      { key: 'frame-puzzle', label: (note && note.frame === 'puzzle' ? '✓ ' : '') + 'Frame: inside piece' },
      { key: 'frame-border', label: (note && note.frame === 'border' ? '✓ ' : '') + 'Frame: border piece' },
      { key: 'frame-none', label: 'Take off the frame', off: !(note && note.frame) },
      { key: 'frame-unsnap', label: 'Unsnap from the piece', off: !(note && note.frame && (note.frameGroup || framePartners(note).length)) },
      selected.size > 1 ? { key: 'frame-picked', label: 'Frame the selection (' + selected.size + ' cards)' } : null,
      selected.size > 1 ? { key: 'frame-picked-off', label: 'Take off the selection frame', off: !framesHoldingPicked().length } : null,
      // The double-click window edits the text, the picture, the files, the
      // chart and the ink. The menu keeps only what the window does not do.
      note && note.class !== 'index' ? { key: 'window', label: 'Open the card window…' } : null,
      note && note.class !== 'index' ? { key: 'page', label: 'Open the card on a page' } : null,
      { key: 'tidy-column', label: 'Tidy this column' },
      note && note.class !== 'index' ? { key: 'see', label: 'Point at another book (See also)…' } : null,
      note && note.class !== 'index' ? { key: 'card-ink', label: cardInkId === note.id ? 'Stop drawing on this card' : 'Draw on this card' } : null,
      { key: 'thread', label: 'Show this thread' },
      { key: 'cut', label: mine.length === 1 ? 'Cut its string' : 'Cut its ' + mine.length + ' strings', off: !mine.length },
    ].filter(Boolean);
  }
  const link = links.find((item) => item.id === target.linkId);
  if (!link) return [];
  return [
    { key: 'info', label: 'Properties…' },
    { key: 'props', label: 'Show its panel' },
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

// The right edge of the cards on the board, so a new map starts in free space.
function boardRightEdge() {
  let maxX = 0;
  for (const note of activeNotes()) maxX = Math.max(maxX, note.x + note.w);
  return maxX;
}

// The board as short text for the AI: the chains, then the cards with no string.
function boardSummaryText() {
  const notes = activeNotes().filter((note) => note.class !== 'index');
  const links = activeLinks();
  const map = flowMap(notes, links);
  const byId = new Map(notes.map((note) => [note.id, note]));
  const page = activePage();
  const lines = ['Board: ' + (page ? page.name : 'this board') + '. ' + notes.length + ' cards, ' + links.length + ' strings.'];
  for (const step of map.order.slice(0, 80)) {
    const note = byId.get(step.id);
    if (!note) continue;
    lines.push('  '.repeat(Math.max(0, step.depth - 1)) + step.number + ' ' + (note.title || 'Card'));
  }
  const loose = notes.filter((note) => !map.numbers.has(note.id));
  if (loose.length) {
    lines.push('Cards with no string:');
    for (const note of loose.slice(0, 80)) lines.push('- ' + (note.title || 'Card'));
  }
  return lines.join('\n').slice(0, 8000);
}

// The AI panel reads the board and answers a question. The key stays in this
// browser; the app sends it only to the address saved with it.
let aiPanel = null;

function openAiPanel() {
  if (aiPanel) {
    aiPanel.showModal();
    return;
  }
  const cfg = aiConfig();
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog ai-dialog';
  dialog.id = 'ai-dialog';
  dialog.innerHTML = `
    <div class="ai-form">
      <div class="ai-head"><b>AI insights</b><button type="button" class="btn" id="ai-close">Close</button></div>
      <div class="ai-row"><span>Model source</span><select id="ai-provider"></select></div>
      <p class="ai-note" id="ai-hint"></p>
      <div class="ai-row" id="ai-url-row"><span>Address</span><input id="ai-url" type="url" autocomplete="off" value="${esc(cfg.url)}" /></div>
      <div class="ai-row"><span>Model</span><input id="ai-model" type="text" autocomplete="off" value="${esc(cfg.model)}" placeholder="the model name" /></div>
      <div class="ai-row" id="ai-key-row"><span>Key</span><input id="ai-key" type="password" autocomplete="off" value="${esc(cfg.key)}" /></div>
      <div class="ai-row"><span>What it knows</span><textarea id="ai-about" rows="2" placeholder="How should the AI answer? For example: keep it short and name the cards.">${esc(cfg.about)}</textarea></div>
      <p class="ai-note">The key stays in this browser, under <code>syncraft.ai</code>. The app sends it only to the address above.</p>
      <div class="ai-chips">
        <button type="button" class="ai-chip" data-ai-ask="What are the main threads on this board?">Threads</button>
        <button type="button" class="ai-chip" data-ai-ask="What is missing here? Name the gaps and the cards that show them.">Gaps</button>
        <button type="button" class="ai-chip" data-ai-ask="What are the next three steps, in order?">Next steps</button>
        <button type="button" class="ai-chip" data-ai-ask="Which cards belong together, and which string should join them?">Connections</button>
        <button type="button" class="ai-chip" data-ai-ask="Look at this board and say how to organise it. Name the groups, the cards in each group, and the strings to add. Answer as short numbered lines.">Organise</button>
      </div>
      <textarea id="ai-question" rows="3" class="ai-question" placeholder="Ask about this board"></textarea>
      <pre id="ai-reply" class="ai-reply" hidden></pre>
      <div id="ai-plan" class="ai-plan" hidden></div>
      <div class="ai-actions">
        <button type="button" class="btn" id="ai-save">Save settings</button>
        <button type="button" class="btn primary" id="ai-send">Ask</button>
      </div>
    </div>
  `;
  document.body.append(dialog);
  aiPanel = dialog;
  const question = dialog.querySelector('#ai-question');
  const reply = dialog.querySelector('#ai-reply');
  const send = dialog.querySelector('#ai-send');
  const fields = () => ({
    provider: dialog.querySelector('#ai-provider').value,
    url: dialog.querySelector('#ai-url').value,
    model: dialog.querySelector('#ai-model').value,
    key: dialog.querySelector('#ai-key').value,
    about: dialog.querySelector('#ai-about').value,
  });
  // Each model source fills the address, the model and the hint. A local
  // server needs no key, so that row goes away.
  const providerEl = dialog.querySelector('#ai-provider');
  const urlRow = dialog.querySelector('#ai-url-row');
  const keyRow = dialog.querySelector('#ai-key-row');
  const hintEl = dialog.querySelector('#ai-hint');
  const paintProvider = (key) => {
    const preset = aiProvider(key);
    hintEl.textContent = preset.hint;
    urlRow.hidden = key === 'webllm';
    keyRow.hidden = !preset.needsKey;
  };
  providerEl.innerHTML = AI_PROVIDERS.map((item) => `<option value="${item.key}">${esc(item.name)}</option>`).join('');
  providerEl.value = cfg.provider;
  paintProvider(cfg.provider);
  providerEl.addEventListener('change', () => {
    const preset = aiProvider(providerEl.value);
    dialog.querySelector('#ai-url').value = preset.url;
    dialog.querySelector('#ai-model').value = preset.model;
    paintProvider(providerEl.value);
  });
  dialog.querySelector('#ai-save').addEventListener('click', () => {
    saveAiConfig(fields());
    toast('AI settings saved in this browser.');
  });
  dialog.querySelector('#ai-close').addEventListener('click', () => dialog.close());
  for (const chip of dialog.querySelectorAll('[data-ai-ask]')) {
    chip.addEventListener('click', () => {
      question.value = chip.dataset.aiAsk;
      question.focus();
    });
  }
  send.addEventListener('click', async () => {
    const now = fields();
    const show = (text) => { reply.hidden = false; reply.textContent = text; };
    if (!aiReady(now)) {
      show('Add the address, the model and the key first.');
      return;
    }
    saveAiConfig(now);
    const ask = question.value.trim() || 'What are the main threads here? What is missing?';
    send.disabled = true;
    send.textContent = 'Thinking…';
    show('Thinking…');
    try {
      const answer = await askBoard(now, now.about, boardSummaryText(), ask, (step) => show(step));
      show(answer);
      showSortPlan(answer, dialog.querySelector('#ai-plan'));
    } catch (error) {
      const hint = error && error.status ? '' : ' The page could not reach the address. Check that the server runs, and that it allows a call from this page.';
      show(String((error && error.message) || error) + hint);
    } finally {
      send.disabled = false;
      send.textContent = 'Ask';
    }
  });
  dialog.showModal();
}

// Turn an outline into cards with strings: one card for each line, and a string
// from the card above to the card under it. The depth picks the column.
function mapFromOutline(items, originX, originY) {
  const list = activeNotes();
  const links = activeLinks();
  const stack = [];
  let no = 0;
  for (const link of links) if (Number(link.no) > no) no = Number(link.no);
  let row = 0;
  let cards = 0;
  let strings = 0;
  for (const item of items) {
    const text = String(item.text || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    while (stack.length && stack[stack.length - 1].depth >= item.depth) stack.pop();
    const parent = stack.length ? stack[stack.length - 1].card : null;
    const card = makeNote(text.slice(0, 900), originX + item.depth * 330, originY + row * 165, 290, 140, newColor, { parentId: viewParent || null });
    card.title = truncateTitle(text) || 'Card';
    list.push(card);
    cards += 1;
    if (parent) {
      const a = cardRect(card);
      const b = cardRect(parent);
      links.push({
        id: uid(),
        no: no + 1,
        two: false,
        from: card.id,
        to: parent.id,
        fromSpot: nearestSpot(a, b),
        toSpot: nearestSpot(b, a),
        fromAnchor: '',
        toAnchor: '',
        color: linkStyle.color,
        weight: linkStyle.weight,
        pin: linkStyle.pin,
        pinColor: linkStyle.pinColor || '',
      });
      no += 1;
      strings += 1;
    }
    stack.push({ card, depth: item.depth });
    row += 1;
  }
  return { cards, strings };
}

// A document card becomes a mind map: a heading is a card, and each line under
// it hangs from that heading.
function mindMapFromDoc(noteId) {
  const note = findActiveNote(noteId);
  if (!note || !note.doc) {
    toast('Make this card a document first.');
    return;
  }
  const items = [];
  let level = 0;
  for (const sec of note.doc.sections) {
    const text = String(sec.text || '').trim();
    if (!text) continue;
    // A table or a block of code reads badly as one card.
    if (sec.kind === 'table' || sec.kind === 'code' || sec.kind === 'file') continue;
    if (sec.kind === 'h1') level = 0;
    else if (sec.kind === 'h2') level = 1;
    else if (sec.kind === 'h3') level = 2;
    items.push({ depth: sec.kind === 'h1' ? 0 : sec.kind === 'h2' ? 1 : sec.kind === 'h3' ? 2 : Math.min(3, level + 1), text });
    if (items.length >= 24) break;
  }
  if (!items.length) {
    toast('This document has no lines to map.');
    return;
  }
  mark();
  const made = mapFromOutline(items, boardRightEdge() + 160, note.y);
  persist();
  renderAll();
  fit();
  toast('Mind map made: ' + made.cards + ' cards, ' + made.strings + ' strings.');
}

// A web page becomes a mind map: a heading is a card, and each line under it
// hangs from that heading. A site must allow the read; most do not.
async function mindMapFromWeb() {
  const answer = String(prompt('Web address to turn into a mind map', 'https://') || '').trim();
  if (!answer) return;
  if (!/^https?:\/\//i.test(answer)) {
    toast('Use an address that starts with https://');
    return;
  }
  toast('Reading the page…');
  let html = '';
  try {
    const res = await fetch(answer, { credentials: 'omit' });
    if (!res.ok) throw new Error('status ' + res.status);
    html = await res.text();
  } catch (e) {
    toast('That site did not allow the read. Save the page, then use Attach a document…');
    return;
  }
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed.querySelectorAll('script,style,noscript,nav,footer,aside,form').forEach((el) => el.remove());
  const items = [];
  let level = 0;
  for (const el of parsed.body.querySelectorAll('h1,h2,h3,h4,li,p')) {
    const text = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 3) continue;
    const tag = el.tagName.toLowerCase();
    if (/^h[1-4]$/.test(tag)) {
      level = Number(tag[1]) - 1;
      items.push({ depth: Math.min(2, level), text: text.slice(0, 300) });
    } else {
      items.push({ depth: Math.min(3, level + 1), text: text.slice(0, 300) });
    }
    if (items.length >= 24) break;
  }
  if (!items.length) {
    toast('That page gave no headings or lines to map.');
    return;
  }
  mark();
  const made = mapFromOutline(items, boardRightEdge() + 160, boardCenter().y - 220);
  persist();
  renderAll();
  fit();
  toast('Mind map from the page: ' + made.cards + ' cards, ' + made.strings + ' strings.');
}

// A 3D look at the board: the same cards and strings, with the depth of each
// card taken from its place in the chains. The view reads only.
function openSpaceView() {
  const notes = activeNotes().filter((note) => note.class === 'note');
  if (!notes.length) {
    toast('This board has no cards to show in 3D.');
    return;
  }
  const links = activeLinks();
  const map = flowMap(notes, links);
  const depth = new Map(map.order.map((step) => [step.id, step.depth]));
  const page = activePage();
  openSpace({
    cards: notes.map((note) => ({
      id: note.id,
      x: note.x,
      y: note.y,
      w: note.w,
      h: note.h,
      color: NOTE_HEX[note.color] || '#fef3c7',
      title: note.title || displayTitle(note),
      num: map.numbers.get(note.id) || '',
      text: String(note.text || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      kind: note.noteKind || '',
    })),
    links,
    depthOf: (id) => depth.get(id) || 0,
    title: '3D map · ' + (page ? page.name : 'this board'),
  });
}

// A map of the board as a document card: one heading for each chain, a line for
// each card under it, then the two-way pairs, the loops and the cards with no
// string. It is a picture of the board as it stands, so make it again after a
// change. Nothing writes back to the cards.
function makeBoardMapDoc() {
  const notes = activeNotes().filter((note) => note.class !== 'index');
  if (!notes.length) {
    toast('This board has no cards to map.');
    return;
  }
  const page = activePage();
  const links = activeLinks();
  const map = flowMap(notes, links);
  const byId = new Map(notes.map((note) => [note.id, note]));
  const label = (note) => truncateTitle(note.title) || displayTitle(note) || 'Card';
  const number = (id) => map.numbers.get(id) || '#' + cardNumber(byId.get(id));
  const sections = [];
  let cut = false;
  const add = (kind, text, extra = {}) => {
    if (sections.length >= DOC_SECTIONS_MAX - 1) {
      cut = true;
      return;
    }
    sections.push({ id: uid(), kind, text: String(text).slice(0, 400), checked: false, ...extra });
  };
  const today = new Date().toISOString().slice(0, 10);
  add('h1', 'Map of ' + (page ? page.name : 'this board'));
  add('p', notes.length + ' cards and ' + links.length + ' strings, ' + today + '. Make it again after a change.');
  for (const step of map.order) {
    const note = byId.get(step.id);
    if (!note) continue;
    if (step.depth === 1) add('h2', step.number + ' · ' + label(note));
    else add('bullet', step.number + ' · ' + label(note), { depth: Math.min(5, step.depth - 1) });
  }
  const pairs = links.filter((link) => link.two && byId.has(link.from) && byId.has(link.to));
  if (pairs.length) {
    add('h2', 'Two-way strings');
    for (const link of pairs) add('bullet', number(link.from) + ' <> ' + number(link.to) + ' · ' + label(byId.get(link.from)));
  }
  const loops = links.filter((link) => link.loop && byId.has(link.from) && byId.has(link.to));
  if (loops.length) {
    add('h2', 'Loops, with no number');
    for (const link of loops) add('bullet', '↺ ' + label(byId.get(link.from)) + ' → ' + label(byId.get(link.to)));
  }
  const inPair = new Set(pairs.flatMap((link) => [link.from, link.to]));
  const loose = notes.filter((note) => !map.numbers.has(note.id) && !inPair.has(note.id));
  if (loose.length) {
    add('h2', 'Cards with no string');
    for (const note of loose) add('bullet', label(note));
  }
  // The closing line needs the last slot, so it is written by hand.
  if (cut) sections.push({ id: uid(), kind: 'p', text: 'The rest of the board does not fit here. Read the board for the rest.', checked: false });
  mark();
  // A document card grows tall, so place its top near the top of the screen.
  const box = viewBox();
  const at = boardCenter();
  const p = freeSpot(box ? (box.left + box.right) / 2 : at.x, box ? box.top + 250 : at.y, 380, 460);
  const card = makeNote('', p.x - 190, p.y - 230, 380, 460, 'sky', { parentId: viewParent || null });
  card.title = truncateTitle('Map of ' + (page ? page.name : 'board'));
  card.kind = 'doc';
  card.list = null;
  card.doc = { sections };
  activeNotes().push(card);
  sel = card.id;
  selected = new Set([card.id]);
  persist();
  renderAll();
  if (nudgeIntoPlace(card)) {
    persist();
    renderAll();
  }
  toast('Map added as a document card: ' + map.order.length + ' cards in ' + (map.numbers.size ? 'the chains' : 'no chains') + '.');
}

// The words used most on this board, so a string is quick to name.
const VERB_WORDS = ['needs', 'blocks', 'causes', 'depends on', 'amplifies'];

function popularWords() {
  const tally = new Map();
  for (const link of activeLinks()) {
    const word = String(link.label || '').trim();
    if (!word) continue;
    tally.set(word, (tally.get(word) || 0) + 1);
  }
  const used = [...tally.entries()].sort((a, b) => b[1] - a[1]).map(([word]) => word);
  const out = used.slice(0, 5);
  for (const word of VERB_WORDS) {
    if (out.length >= 5) break;
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

function paintVerbChips(link) {
  if (!linkVerbChipsEl) return;
  const now = link ? String(link.label || '').trim() : '';
  linkVerbChipsEl.innerHTML = link
    ? popularWords().map((word) => `<button type="button" class="verb-chip${word === now ? ' on' : ''}" data-verb="${esc(word)}">${esc(word)}</button>`).join('')
    : '';
}

// The pairs a person said no to stay out of the list, so the app does not ask
// the same question twice.
const LINK_NO_KEY = 'syncraft.link-no';
const MAYBE_STOP = new Set(['that', 'this', 'with', 'from', 'have', 'were', 'they', 'them', 'then', 'than', 'when', 'what', 'your', 'about', 'into', 'over', 'just', 'like', 'also', 'more', 'some', 'will', 'each', 'make', 'made', 'very', 'need', 'does', 'card', 'cards', 'note', 'notes']);

function linkNoList() {
  try { return new Set(JSON.parse(localStorage.getItem(LINK_NO_KEY) || '[]')); } catch (e) { return new Set(); }
}

function sayNoToPair(a, b) {
  const list = linkNoList();
  list.add([a, b].sort().join('|'));
  try { localStorage.setItem(LINK_NO_KEY, JSON.stringify([...list].slice(-400))); } catch (e) { /* a full store forgets it */ }
}

function wordsOf(note) {
  const text = [note.title, note.text, note.info].filter(Boolean).join(' ').toLowerCase();
  const out = new Set();
  for (const word of text.split(/[^a-z0-9äöüß]+/)) {
    if (word.length < 4) continue;
    if (MAYBE_STOP.has(word)) continue;
    out.add(word);
  }
  return out;
}

// Cards that share words with this one and have no string to it yet.
function maybeJoins(note) {
  const notes = activeNotes().filter((item) => item.id !== note.id && item.class !== 'index');
  const joined = new Set();
  for (const link of activeLinks()) {
    if (link.from === note.id) joined.add(link.to);
    else if (link.to === note.id) joined.add(link.from);
  }
  const no = linkNoList();
  const mine = wordsOf(note);
  const rows = [];
  for (const other of notes) {
    if (joined.has(other.id)) continue;
    if (no.has([note.id, other.id].sort().join('|'))) continue;
    const theirs = wordsOf(other);
    const shared = [...mine].filter((word) => theirs.has(word));
    if (!shared.length) continue;
    rows.push({ note: other, shared: shared.slice(0, 3), score: shared.length });
  }
  rows.sort((a, b) => b.score - a.score);
  return rows.slice(0, 3);
}

function paintMaybe(note) {
  if (!linkMaybeEl) return;
  if (!note) {
    linkMaybeEl.hidden = true;
    linkMaybeEl.replaceChildren();
    return;
  }
  const rows = maybeJoins(note);
  if (!rows.length) {
    linkMaybeEl.hidden = true;
    linkMaybeEl.replaceChildren();
    return;
  }
  linkMaybeEl.hidden = false;
  const head = document.createElement('div');
  head.className = 'maybe-head';
  head.textContent = 'Maybe joins to';
  linkMaybeEl.replaceChildren(head);
  for (const row of rows) {
    const line = document.createElement('div');
    line.className = 'maybe-row';
    const name = document.createElement('span');
    name.className = 'maybe-name';
    name.textContent = (row.note.title || displayTitle(row.note)) + ' · ' + row.shared.join(', ');
    name.title = 'Shares ' + row.shared.join(', ');
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn';
    add.textContent = 'Add';
    add.title = 'Draw one string to this card. Undo takes it back.';
    add.addEventListener('click', () => tieString(note.id, row.note.id));
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'btn';
    no.textContent = 'No';
    no.title = 'Do not offer this pair again.';
    no.addEventListener('click', () => { sayNoToPair(note.id, row.note.id); paintMaybe(note); });
    line.append(name, add, no);
    linkMaybeEl.append(line);
  }
}

// A list of the weak links on this board: strings with no word, two-way pairs,
// and cards with no string at all. Nothing changes until a button is pressed.
function openLinkCheck() {
  let dialog = document.getElementById('link-check');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'dialog link-check';
    dialog.id = 'link-check';
    dialog.innerHTML = `
      <div class="ai-form">
        <div class="ai-head"><b>Check my links</b><button type="button" class="btn" id="lc-close">Close</button></div>
        <div id="lc-list" class="lc-list"></div>
      </div>
    `;
    document.body.append(dialog);
    dialog.querySelector('#lc-close').addEventListener('click', () => dialog.close());
  }
  paintLinkCheck(dialog);
  dialog.showModal();
}

function paintLinkCheck(dialog) {
  const box = dialog.querySelector('#lc-list');
  const notes = activeNotes().filter((note) => note.class !== 'index');
  const links = activeLinks();
  const byId = new Map(notes.map((note) => [note.id, note]));
  const numbers = flowMap(notes, links).numbers;
  const name = (note) => (note ? note.title || displayTitle(note) : 'card');
  box.replaceChildren();
  const section = (text) => {
    const head = document.createElement('div');
    head.className = 'lc-head';
    head.textContent = text;
    box.append(head);
  };
  const none = () => {
    const line = document.createElement('div');
    line.className = 'lc-none';
    line.textContent = 'None.';
    box.append(line);
  };
  const row = (text, label, run) => {
    const line = document.createElement('div');
    line.className = 'lc-row';
    const words = document.createElement('span');
    words.className = 'lc-text';
    words.textContent = text;
    words.title = text;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = label;
    btn.addEventListener('click', run);
    line.append(words, btn);
    box.append(line);
  };
  const noWord = links.filter((link) => byId.has(link.from) && byId.has(link.to) && !String(link.label || '').trim());
  section('Strings with no word · ' + noWord.length);
  if (!noWord.length) none();
  for (const link of noWord.slice(0, 40)) {
    row(name(byId.get(link.from)) + ' / ' + name(byId.get(link.to)), 'Add a word', () => {
      dialog.close();
      selectLink(link.id);
      setTimeout(() => linkVerbEl.focus(), 80);
    });
  }
  const pairs = links.filter((link) => link.two && byId.has(link.from) && byId.has(link.to));
  section('Two-way pairs · ' + pairs.length);
  if (!pairs.length) none();
  for (const link of pairs.slice(0, 40)) {
    row('↔ ' + name(byId.get(link.from)) + ' / ' + name(byId.get(link.to)), 'Make one-way', () => {
      mark();
      link.two = false;
      persist();
      renderAll();
      paintLinkCheck(dialog);
    });
  }
  const lonely = notes.filter((note) => !links.some((link) => link.from === note.id || link.to === note.id));
  section('Cards with no string · ' + lonely.length);
  if (!lonely.length) none();
  for (const note of lonely.slice(0, 40)) {
    row(name(note), 'Show it', () => {
      dialog.close();
      sel = note.id;
      selected = new Set([note.id]);
      renderAll();
    });
  }
}

// A sort plan from the AI. Each group waits for a hand: Add group, or No.
function membersFor(text, notes, numbers) {
  const ids = new Set();
  for (const part of String(text).split(/[,;·]|\band\b/)) {
    const token = part.trim().replace(/^["“']|["”']$/g, '');
    if (!token) continue;
    const lower = token.toLowerCase();
    const byNumber = [...numbers.entries()].find(([, num]) => String(num).toLowerCase() === lower);
    if (byNumber) { ids.add(byNumber[0]); continue; }
    if (lower.length < 3) continue;
    const hit = notes.find((note) => String(note.title || '').toLowerCase().includes(lower));
    if (hit) ids.add(hit.id);
  }
  return [...ids];
}

function applySortGroup(text, title) {
  const notes = activeNotes().filter((note) => note.class !== 'index');
  const numbers = flowMap(notes, activeLinks()).numbers;
  const ids = membersFor(text, notes, numbers);
  const list = ids.map((id) => notes.find((note) => note.id === id)).filter(Boolean);
  if (!list.length) {
    toast('No card from that group was found on this board.');
    return;
  }
  mark();
  const box = viewBox();
  const at = boardCenter();
  const p = freeSpot(box ? box.right + 80 : at.x, box ? box.top : at.y, 300, 240);
  const group = makeIndex(title, p.x, p.y, viewParent || null, 'blue');
  activeNotes().push(group);
  list.sort((a, b) => String(numbers.get(a.id) || '').localeCompare(String(numbers.get(b.id) || ''), undefined, { numeric: true }));
  let y = p.y;
  for (const note of list) {
    note.parentId = group.id;
    note.x = p.x + 340;
    note.y = y;
    y += note.h + 26;
  }
  sel = group.id;
  selected = new Set([group.id]);
  persist();
  renderAll();
  toast('Group added: ' + list.length + (list.length === 1 ? ' card' : ' cards') + ' moved under it. Undo brings them back.');
}

function showSortPlan(text, into) {
  if (!into) return;
  const groups = [];
  for (const line of String(text || '').split('\n')) {
    const hit = line.trim().match(/^group\s*(\d+)\s*[:.\-–]\s*(.+)$/i);
    if (hit) groups.push({ n: hit[1], body: hit[2].trim() });
  }
  into.replaceChildren();
  if (!groups.length) {
    into.hidden = true;
    return;
  }
  into.hidden = false;
  const head = document.createElement('div');
  head.className = 'ai-plan-head';
  head.textContent = 'Sort plan · each group waits for you';
  into.append(head);
  for (const group of groups) {
    const row = document.createElement('div');
    row.className = 'ai-plan-row';
    const label = document.createElement('span');
    label.className = 'ai-plan-text';
    label.textContent = 'Group ' + group.n + ': ' + group.body.slice(0, 110);
    label.title = group.body;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn';
    add.textContent = 'Add group';
    add.addEventListener('click', () => {
      applySortGroup(group.body, 'Group ' + group.n);
      row.remove();
    });
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'btn';
    no.textContent = 'No';
    no.addEventListener('click', () => row.remove());
    row.append(label, add, no);
    into.append(row);
  }
}


// A literature note says where it came from: the author, the title, the page.
function setNoteSource(noteId, src) {
  const note = findActiveNote(noteId);
  if (!note || note.class === 'index') return;
  const clean = {
    author: String(src.author || '').trim().slice(0, 120),
    title: String(src.title || '').trim().slice(0, 200),
    page: String(src.page || '').trim().slice(0, 40),
  };
  mark();
  if (clean.author || clean.title || clean.page) note.source = clean;
  else delete note.source;
  persist();
  renderAll();
  toast(note.source ? 'The source is on the card.' : 'The source is off this card.');
}

let sourceDialog = null;
let sourceFor = '';

function openSourceDialog(noteId) {
  const note = findActiveNote(noteId);
  if (!note) return;
  const src = note.source || { author: '', title: '', page: '' };
  sourceFor = note.id;
  if (!sourceDialog) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog note-source-dialog';
    dialog.innerHTML = `
      <div class="ai-form">
        <div class="ai-head"><b>Source of this note</b><button type="button" class="btn" id="src-close">Close</button></div>
        <p class="ai-note">A literature note keeps the words of a source. These words sit under the card title.</p>
        <div class="ai-row"><span>Author</span><input id="src-author" type="text" autocomplete="off" maxlength="120" placeholder="Sönke Ahrens" /></div>
        <div class="ai-row"><span>Title</span><input id="src-title" type="text" autocomplete="off" maxlength="200" placeholder="How to Take Smart Notes" /></div>
        <div class="ai-row"><span>Page</span><input id="src-page" type="text" autocomplete="off" maxlength="40" placeholder="42" /></div>
        <div class="ai-actions">
          <button type="button" class="btn" id="src-clear">Take off</button>
          <button type="button" class="btn primary" id="src-save">Save</button>
        </div>
      </div>
    `;
    document.body.append(dialog);
    sourceDialog = dialog;
    dialog.querySelector('#src-close').addEventListener('click', () => dialog.close());
    dialog.querySelector('#src-clear').addEventListener('click', () => {
      setNoteSource(sourceFor, {});
      dialog.close();
    });
    dialog.querySelector('#src-save').addEventListener('click', () => {
      setNoteSource(sourceFor, {
        author: dialog.querySelector('#src-author').value,
        title: dialog.querySelector('#src-title').value,
        page: dialog.querySelector('#src-page').value,
      });
      dialog.close();
    });
  }
  sourceDialog.querySelector('#src-author').value = src.author || '';
  sourceDialog.querySelector('#src-title').value = src.title || '';
  sourceDialog.querySelector('#src-page').value = src.page || '';
  sourceDialog.showModal();
  sourceDialog.querySelector('#src-author').focus();
}

// The slip-box keeps three kinds of notes apart. This sets the kind of a card.
function setNoteKind(noteId, kind) {
  const note = findActiveNote(noteId);
  if (!note || note.class === 'index') return;
  if (kind !== 'fleeting' && kind !== 'literature' && kind !== 'permanent') return;
  mark();
  if (note.noteKind === kind) delete note.noteKind;
  else note.noteKind = kind;
  persist();
  renderAll();
  if (!note.noteKind) toast('The note type is off for this card.');
  else if (kind === 'fleeting') toast('Fleeting note. Review it within a day or two.');
  else if (kind === 'literature') toast('Literature note. Write it in your own words, and keep the source in the info line.');
  else toast('Permanent note. One idea, in your own words, joined by a string.');
}

// The fleeting notes are quick reminders. This opens the first one, so it can
// be turned into a permanent note before it goes stale.
function processFleeting() {
  const list = activeNotes().filter((note) => note.class !== 'index' && note.noteKind === 'fleeting');
  if (!list.length) {
    toast('No fleeting notes here. Right-click a card, then Note type: fleeting.');
    return;
  }
  openEditor(list[0].id);
  toast(list.length + (list.length === 1 ? ' fleeting note' : ' fleeting notes') + ' to review. Make the words yours, then set Note type: permanent.');
}

// The chain of a card, in number order, as a draft: a heading for each card,
// then a line to write under it. This is the step from a chain to words.
function makeDraftFromChain(noteId) {
  const note = findActiveNote(noteId);
  if (!note) return;
  const notes = activeNotes().filter((item) => item.class !== 'index');
  const links = activeLinks();
  const ids = threadIds(noteId, links);
  const list = notes.filter((item) => ids.has(item.id));
  const inside = links.filter((link) => ids.has(link.from) && ids.has(link.to));
  if (list.length < 2) {
    toast('This card has no string yet. Drag a pin to another card first.');
    return;
  }
  const map = flowMap(list, inside);
  const byId = new Map(list.map((item) => [item.id, item]));
  const label = (item) => truncateTitle(item.title) || displayTitle(item) || 'Card';
  // Two-way strings have no top, so fall back to a walk out from this card.
  let steps = map.order;
  if (!steps.length) {
    const seenIds = new Set();
    const queue = [note.id];
    const out = [];
    while (queue.length) {
      const id = queue.shift();
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      out.push({ id, number: '', depth: 1 });
      for (const link of inside) {
        if (link.from === id && !seenIds.has(link.to)) queue.push(link.to);
        else if (link.to === id && !seenIds.has(link.from)) queue.push(link.from);
      }
    }
    steps = out;
  }
  const top = steps.find((step) => step.depth === 1);
  const head = top ? byId.get(top.id) || note : note;
  const sections = [];
  const add = (kind, text) => {
    if (sections.length >= DOC_SECTIONS_MAX - 1) return;
    sections.push({ id: uid(), kind, text: String(text).slice(0, 400), checked: false });
  };
  add('h1', 'Draft: ' + label(head));
  add('p', 'From ' + list.length + ' cards and ' + inside.length + ' strings. Write your words under each heading, then move the sections into order.');
  for (const step of steps) {
    const item = byId.get(step.id);
    if (!item) continue;
    add('h2', (step.number ? step.number + ' · ' : '') + label(item));
    add('p', String(item.text || '').trim() || '[Write this part]');
  }
  mark();
  const box = viewBox();
  const at = boardCenter();
  const p = freeSpot(box ? (box.left + box.right) / 2 : at.x, box ? box.top + 250 : at.y, 400, 480);
  const card = makeNote('', p.x - 200, p.y - 240, 400, 480, 'green', { parentId: viewParent || null });
  card.title = truncateTitle('Draft: ' + label(head));
  card.kind = 'doc';
  card.list = null;
  card.doc = { sections };
  activeNotes().push(card);
  sel = card.id;
  selected = new Set([card.id]);
  persist();
  renderAll();
  if (nudgeIntoPlace(card)) {
    persist();
    renderAll();
  }
  toast('Draft added: ' + steps.length + ' parts in order. Write under each heading.');
}

// The changes another tool can send. Keep this list next to the code that
// reads it in agentDispatch(), so a new action is easy to add in both places.
const API_ACTIONS = [
  ['addCard', 'a new card, with text, a title, a size and a colour'],
  ['moveCard', 'a new x and y for one card'],
  ['setCard', 'a new title, text, tags or colour for one card'],
  ['deleteCard', 'one card, by id'],
  ['openBoard', 'the board to open, by page id'],
  ['openSection', 'a section of the library, by name'],
  ['undo', 'one step back'],
  ['redo', 'one step forward'],
];

// A document card that lists the ways another tool reads and changes the
// board, and the two servers the app can talk to. It changes no setting.
function makeApiMapDoc() {
  const sections = [];
  const add = (kind, text, extra = {}) => {
    if (sections.length >= DOC_SECTIONS_MAX) return;
    sections.push({ id: uid(), kind, text: String(text).slice(0, 400), checked: false, ...extra });
  };
  add('h1', 'API and AI links');
  add('p', 'What another tool can read and change on this board, and the two servers.');
  add('h2', 'Read the board');
  add('bullet', 'window.__SYNCRAFT__.getState() gives the board as JSON: cards, strings, counts, tags, words and the tree.');
  add('bullet', 'index.html?export=state shows the same JSON as a plain page.');
  add('bullet', 'The menu item Copy agent snapshot puts that JSON on the clipboard.');
  add('bullet', 'window.__SYNCRAFT__.getInferredTree() gives the tree on its own, with a reason for each branch.');
  add('h2', 'Change the board');
  add('p', 'window.__SYNCRAFT__.dispatch(action) makes one change. A list of actions makes a batch, and answers with one result for each.');
  for (const [name, what] of API_ACTIONS) add('bullet', name + ' · ' + what);
  add('h2', 'Storage in this browser');
  add('bullet', 'The work sits in a small SQL database: SQLite runs in the page, and the file lives in IndexedDB syncraft-sql, row work.db.');
  add('bullet', 'Tables: binders, notebooks, sections, pages, inbox and meta. Each row holds the JSON of one part, so one page is written on its own.');
  add('bullet', 'localStorage holds only the small UI marks, under syncraft.ui.v1. An older copy under syncraft.v1 is moved in once.');
  add('bullet', 'The meter at the end of the tool bar shows the room this browser gives. Every key starts with syncraft.');
  add('h2', 'The optional server');
  add('p', 'No call is made until localStorage syncraft.sync holds a url. The server keeps one document for each board.');
  add('bullet', 'GET /boards/{id} answers the saved document and its revision, or 404 for a new board.');
  add('bullet', 'PUT /boards/{id} sends the whole document, with If-Match holding the revision.');
  add('bullet', 'A 409 or 412 answer means another copy got there first.');
  add('h2', 'The clip-art server');
  add('bullet', '/api/info says the server answers. /api/items lists pictures. /api/categories lists the groups.');
  add('h2', 'Where it lives');
  add('bullet', 'js/app.js · agentSnapshot(), agentDispatch(), the ?export=state page');
  add('bullet', 'js/core/sync.js and js/core/storage.js · the two servers and the copies');
  add('bullet', 'js/vendor/clipart-picker.js · the clip-art calls');
  add('bullet', 'docs/API-MAP.md · the same map as a page, drawn with Mermaid');
  mark();
  const box = viewBox();
  const at = boardCenter();
  const p = freeSpot(box ? (box.left + box.right) / 2 : at.x, box ? box.top + 210 : at.y, 360, 380);
  const card = makeNote('', p.x - 180, p.y - 190, 360, 380, 'violet', { parentId: viewParent || null });
  card.title = 'API and AI links';
  card.kind = 'doc';
  card.list = null;
  card.doc = { sections };
  activeNotes().push(card);
  sel = card.id;
  selected = new Set([card.id]);
  persist();
  renderAll();
  if (nudgeIntoPlace(card)) {
    persist();
    renderAll();
  }
  toast('API map added as a document card.');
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
  if (note.doc.sections.length >= DOC_SECTIONS_MAX) {
    toast(`This document is full. A document holds ${DOC_SECTIONS_MAX} lines.`);
    return;
  }
  mark();
  note.doc.sections.push({ id: uid(), kind: 'bullet', text: 'New line', checked: false });
  persist();
  renderAll();
  toast('Line added. It is D' + note.doc.sections.length + ' on card ' + numberLabel(noteId) + '.');
}

function addListItem(noteId) {
  const note = findActiveNote(noteId);
  if (!note || !note.list) return;
  if (note.list.items.length >= LIST_ITEMS_MAX) {
    toast(`This list is full. A list holds ${LIST_ITEMS_MAX} rows.`);
    return;
  }
  mark();
  note.list.items.push({ id: uid(), text: 'New item' });
  persist();
  renderAll();
  const count = note.list.items.filter((row) => !row.heading).length;
  toast('Item added. It is L' + count + ' on card ' + numberLabel(noteId) + '.');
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
  let finished = false;
  const done = (save) => {
    // The render takes the span away, and that fires blur again. Save once.
    if (finished) return;
    finished = true;
    span.contentEditable = 'false';
    span.classList.remove('editing');
    span.removeEventListener('blur', onBlur);
    span.removeEventListener('keydown', onKey);
    if (!save) {
      span.textContent = item.text || 'Item';
      return;
    }
    mark();
    item.text = span.textContent.trim().slice(0, 300);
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
  // Edit the words and their marks as they are stored, so a saved line keeps
  // its bold, italic, link and colour marks.
  span.textContent = sec.text || '';
  span.contentEditable = 'true';
  span.classList.add('editing');
  span.focus();
  const range = document.createRange();
  range.selectNodeContents(span);
  const pick = window.getSelection();
  pick.removeAllRanges();
  pick.addRange(range);
  let finished = false;
  const done = (save, moveDepth = 0) => {
    // The render takes the span away, and that fires blur again. Save once.
    if (finished) return;
    finished = true;
    span.contentEditable = 'false';
    span.classList.remove('editing');
    span.removeEventListener('blur', onBlur);
    span.removeEventListener('keydown', onKey);
    if (!save) {
      renderBoard();
      renderFlow();
      return;
    }
    // Take the snapshot before the new text lands, so Undo goes back.
    mark();
    sec.text = span.textContent.trim().slice(0, 400);
    if (moveDepth) sec.depth = nextBranchDepth(sec, moveDepth);
    // A pinned line reads from here, so its card title follows this edit.
    activeNotes().forEach((item) => {
      if (item.excerpt && (item.excerpt.docId || item.excerpt.cardId) === noteId && item.excerpt.sectionId === sec.id) {
        item.title = truncateTitle(sec.text || 'Excerpt');
      }
    });
    persist();
    renderAll();
  };
  const onBlur = () => done(true);
  const onKey = (event) => {
    if (event.key === 'Tab') {
      // Tab saves the text and moves the line one branch right. Shift+Tab moves
      // it left. A line that has no branch level only saves.
      event.preventDefault();
      const branch = ['h1', 'h2', 'bullet', 'num'].includes(sec.kind);
      done(true, branch ? (event.shiftKey ? -1 : 1) : 0);
    } else if (event.key === 'Enter') {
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
  if (target.kind === 'ink') {
    if (key === 'ink-info') openProperties({ kind: 'ink', index: target.index });
    else if (key === 'ink-delete') deleteInk(target.index);
    return;
  }
  if (target.kind === 'board') {
    if (key === 'idea') addNoteAt(Number(target.x) || boardCenter().x, Number(target.y) || boardCenter().y);
    else if (key === 'props') openProperties({ kind: 'board' });
    else if (key === 'fit') {
      fit();
      toast('Board fitted to the screen.');
    } else if (key === 'simple') setSimple(!simpleView, true);
    else if (key === 'tidy') tidyBoard();
    return;
  }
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
  if (key === 'mind' && target.kind === 'note') {
    mindMapFromDoc(target.noteId);
    return;
  }
  if (key === 'draft' && target.kind === 'note') {
    makeDraftFromChain(target.noteId);
    return;
  }
  if (key === 'source' && target.kind === 'note') {
    openSourceDialog(target.noteId);
    return;
  }
  if (key === 'see' && target.kind === 'note') {
    openSeeDialog(target.noteId);
    return;
  }
  if (key === 'tidy-column' && target.kind === 'note') {
    tidyColumn(target.noteId);
    return;
  }
  if (target.kind === 'note' && key.startsWith('kind-')) {
    setNoteKind(target.noteId, key.slice(5));
    return;
  }
  if (target.kind === 'note' && key === 'frame-unsnap') {
    const note = findActiveNote(target.noteId);
    const anchor = note && (note.frameGroup || note.id);
    if (note && anchor) {
      mark();
      for (const n of activeNotes()) {
        if (n.id === anchor || n.frameGroup === anchor) n.frameGroup = null;
      }
      persist();
      renderBoard();
      toast('The pieces are apart now.');
    }
    return;
  }
  if (target.kind === 'note' && key === 'window') {
    const note = findActiveNote(target.noteId);
    if (note) openEditor(note.id);
    return;
  }
  if (target.kind === 'note' && key === 'page') {
    const note = findActiveNote(target.noteId);
    if (note) openCardPage(note);
    return;
  }
  if (target.kind === 'note' && key === 'card-ink') {
    const note = findActiveNote(target.noteId);
    if (note) {
      if (cardInkId === note.id) stopCardInk();
      else startCardInk(note);
    }
    return;
  }
  if (target.kind === 'note' && key === 'card-ink-clear') {
    const note = findActiveNote(target.noteId);
    if (note && Array.isArray(note.ink) && note.ink.length) {
      mark();
      note.ink = [];
      persist();
      renderBoard();
      selectNote(note.id);
      toast('The ink is off this card. Undo brings it back.');
    }
    return;
  }
  if (target.kind === 'note' && key === 'frame-picked') {
    frameSelection();
    return;
  }
  if (target.kind === 'note' && key === 'frame-picked-off') {
    unframeSelection();
    return;
  }
  if (target.kind === 'note' && (key === 'frame-puzzle' || key === 'frame-border' || key === 'frame-none')) {
    const note = findActiveNote(target.noteId);
    const pick = key.replace('frame-', '');
    const off = key === 'frame-none' || (note && note.frame === pick);
    setFrame(target.noteId, off ? null : pick);
    return;
  }
  if (key === 'info') {
    if (target.kind === 'note') openProperties({ kind: 'note', id: target.noteId });
    else openProperties({ kind: 'link', id: target.linkId });
    return;
  }
  if (key === 'whole') {
    showWhiteboard();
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
  // A document carries its wheel: the cards around it move with it.
  const seen = new Set(items.map((item) => item.note.id));
  // Snapped pieces move as one.
  for (const item of [...items]) {
    for (const mate of framePartners(item.note)) {
      if (seen.has(mate.id)) continue;
      const node = canvas.querySelector(`.note[data-id="${CSS.escape(mate.id)}"]`);
      if (!node) continue;
      seen.add(mate.id);
      items.push({ note: mate, el: node, ox: mate.x, oy: mate.y });
    }
  }
  for (const item of [...items]) {
    if (!item.note.doc) continue;
    for (const spoke of activeNotes()) {
      if (!spoke.excerpt || (spoke.excerpt.docId || spoke.excerpt.cardId) !== item.note.id) continue;
      if (seen.has(spoke.id)) continue;
      const node = canvas.querySelector(`.note[data-id="${CSS.escape(spoke.id)}"]`);
      if (!node) continue;
      seen.add(spoke.id);
      items.push({ note: spoke, el: node, ox: spoke.x, oy: spoke.y });
    }
  }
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
    partners: framePartners(note),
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

$('tag-filter')?.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  setBoardFilter('', '');
});

$('deleted-panel')?.addEventListener('click', (event) => {
  if (event.target.closest('#deleted-toggle')) {
    deletedClosed = !deletedClosed;
    persist();
    applyDeletedClosed();
    return;
  }
  const putBtn = event.target.closest('[data-org-undelete]');
  if (putBtn) {
    restoreOrgDeleted(putBtn.dataset.orgUndelete);
    return;
  }
  const historyBtn = event.target.closest('[data-org-deleted-view]');
  if (historyBtn) propsOrgDeletedEntry(historyBtn.dataset.orgDeletedView);
  if (event.target.closest('[data-deleted-clear]')) clearOrgDeleted();
});

$('tag-panel')?.addEventListener('click', (event) => {
  const tagEl = event.target.closest('[data-tag]');
  if (tagEl) {
    setTagFilter(tagEl.dataset.tag);
    return;
  }
  const wordEl = event.target.closest('[data-word]');
  if (wordEl) {
    setWordFilter(wordEl.dataset.word);
    return;
  }
  if (event.target.closest('[data-tag-clear]')) setBoardFilter('', '');
});

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (event.target.closest('[data-tag]')) return;
  // A drawing under the pointer picks before a card or a marquee does.
  if (!penOn) {
    const inkHit = inkAt(event.clientX, event.clientY);
    if (inkHit !== null) {
      event.preventDefault();
      event.stopPropagation();
      selectInk(inkHit);
      startInkDrag(event, inkHit);
      return;
    }
    if (selInk !== null) {
      selInk = null;
      renderInk();
    }
  }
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
    if (fromNote && toNote) tieString(fromId, tieEl.dataset.id, nearestSpot(cardRect(fromNote), cardRect(toNote)), nearestSpot(cardRect(toNote), cardRect(fromNote)));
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
    if (event.target.closest('.zoom, .object-bar, .empty, .size-panel, .link-panel, .todo-panel, #tool-dock')) return;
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
  if (event.target.closest('[data-open-link], [data-edit-capture], [data-open-url], [data-flip-group], [data-flip-open], [data-fit-note], [data-edit-group], [data-order-group], [data-open-group], [data-todo], [data-loose-edit], [data-loose-card], [data-chart-data], [data-chart-type], [data-doc-pin], [data-doc-add], [data-doc-hl], [data-doc-indent], [data-doc-outdent], [data-doc-fold], [data-doc-more], [data-doc-wheel], [data-doc-file], [data-doc-kind], [data-list-fold], [data-excerpt-open], [data-excerpt-unpin]')) return;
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
    if (event.target.closest('[data-flip-group], [data-flip-open], [data-fit-note], [data-edit-group], [data-order-group], [data-open-group], [data-open-link], [data-edit-capture], [data-open-url], [data-todo]')) return;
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
  const tagEl = event.target.closest('[data-tag]');
  if (tagEl) {
    event.preventDefault();
    event.stopPropagation();
    setTagFilter(tagEl.dataset.tag);
    return;
  }
  const action = event.target.closest('[data-open-link], [data-edit-capture], [data-open-url], [data-flip-group], [data-flip-open], [data-fit-note], [data-edit-group], [data-order-group], [data-open-group], [data-loose-edit], [data-loose-card], [data-chart-data], [data-doc-pin], [data-doc-add], [data-doc-hl], [data-doc-indent], [data-doc-outdent], [data-doc-fold], [data-doc-more], [data-doc-wheel], [data-doc-file], [data-list-fold], [data-excerpt-open], [data-excerpt-unpin]');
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
  else if (action.dataset.docHl) toggleDocHighlight(note.id, action.dataset.docHl);
  else if (action.dataset.docFold) toggleDocFold(note.id, action.dataset.docFold);
  else if (action.dataset.docMore) {
    docShown.add(note.id);
    renderBoard();
  }
  else if (action.dataset.docIndent) shiftDocDepth(note.id, action.dataset.docIndent, 1);
  else if (action.dataset.docOutdent) shiftDocDepth(note.id, action.dataset.docOutdent, -1);
  else if (action.dataset.listFold) toggleListFold(note.id);
  else if (action.dataset.docWheel) docWheel(note);
  else if (action.dataset.docFile) openDocFile(note.id, action.dataset.docFile);
  else if (action.dataset.excerptOpen) openExcerptSource(note);
  else if (action.dataset.excerptUnpin) pinDocSection(note.excerpt.docId || note.excerpt.cardId, note.excerpt.sectionId);
  else   if (action.dataset.chartData) editChartData(note);
  else if (action.dataset.looseEdit) editLoose(note);
  else if (action.dataset.looseCard) makeLooseCard(note);
  else if (action.dataset.flipGroup) turnGroupStack(note.id, action.dataset.flipTo);
  else if (action.dataset.flipOpen) openEditor(action.dataset.flipOpen);
  else if (action.dataset.fitNote) {
    // The size mark on a card: a click fits the box to its words again.
    selectNote(action.dataset.fitNote);
    fitSize();
  }
  else if (action.dataset.editGroup) openGroupEditor(note.id);
  else if (action.dataset.orderGroup) openGroupOrder(note.id);
  else if (action.dataset.openGroup) openIndex(note.id);
  else if (action.dataset.openLink) openCaptureLink(note);
  else openEditor(note.id, { tab: 'details' });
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
  const inkIndex = inkAt(event.clientX, event.clientY);
  if (inkIndex !== null) {
    event.preventDefault();
    selectInk(inkIndex);
    openLinkMenu(event.clientX, event.clientY, { kind: 'ink', index: inkIndex });
    return;
  }
  const line = linkAt(event.clientX, event.clientY);
  if (!line) {
    event.preventDefault();
    const p = toBoard(event.clientX, event.clientY);
    openLinkMenu(event.clientX, event.clientY, { kind: 'board', x: p.x, y: p.y });
    return;
  }
  event.preventDefault();
  selectLink(line.id);
  openLinkMenu(event.clientX, event.clientY, { kind: 'link', linkId: line.id });
});

// A right-click on a string outside the canvas area still gets the string menu.
stage.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.note, .zoom, .object-bar, .empty, .size-panel, #tool-dock, .link-panel, .todo-panel, .context-menu')) return;
  const inkIndex = inkAt(event.clientX, event.clientY);
  if (inkIndex !== null) {
    event.preventDefault();
    selectInk(inkIndex);
    openLinkMenu(event.clientX, event.clientY, { kind: 'ink', index: inkIndex });
    return;
  }
  const line = linkAt(event.clientX, event.clientY);
  if (!line) {
    event.preventDefault();
    const p = toBoard(event.clientX, event.clientY);
    openLinkMenu(event.clientX, event.clientY, { kind: 'board', x: p.x, y: p.y });
    return;
  }
  event.preventDefault();
  selectLink(line.id);
  openLinkMenu(event.clientX, event.clientY, { kind: 'link', linkId: line.id });
});

stage.addEventListener('pointerdown', (event) => {
  if (!linkMenu.hidden) closeLinkMenu();
  if (event.target.closest('.note, .zoom, .object-bar, .empty, .size-panel, #tool-dock, .link-panel, .todo-panel')) return;
  if (event.button === 1 || spaceDown) {
    pan = { sx: event.clientX, sy: event.clientY, ox: view.x, oy: view.y };
    stage.classList.add('panning');
    event.preventDefault();
    return;
  }
  if (event.button === 0) {
    if (!event.target.closest('#canvas')) {
      const inkHit = inkAt(event.clientX, event.clientY);
      if (inkHit !== null) {
        event.preventDefault();
        event.stopPropagation();
        selectInk(inkHit);
        startInkDrag(event, inkHit);
        return;
      }
      if (selInk !== null) {
        selInk = null;
        renderInk();
      }
    }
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
    const min = minBox(drag.el);
    let w = drag.ow;
    let h = drag.oh;
    let x = drag.ox;
    let y = drag.oy;
    if (dir.includes('e')) w = drag.ow + dx;
    if (dir.includes('s')) h = drag.oh + dy;
    if (dir.includes('w')) { w = drag.ow - dx; x = drag.ox + dx; }
    if (dir.includes('n')) { h = drag.oh - dy; y = drag.oy + dy; }
    if (w < min.w) { if (dir.includes('w')) x -= min.w - w; w = min.w; }
    if (w > NOTE_MAX_W) { if (dir.includes('w')) x += w - NOTE_MAX_W; w = NOTE_MAX_W; }
    if (h < min.h) { if (dir.includes('n')) y -= min.h - h; h = min.h; }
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
    for (const mate of drag.partners || []) {
      const node = canvas.querySelector(`.note[data-id="${CSS.escape(mate.id)}"]`);
      if (!node) continue;
      node.style.left = drag.el.style.left;
      node.style.top = drag.el.style.top;
      node.style.width = drag.el.style.width;
      node.style.height = drag.el.style.height;
    }
  }
  renderFrames();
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
    const card = listCardAt(event.clientX, event.clientY, new Set(finished.items.map((item) => item.note.id)));
    if (card && addScrapsToList(card, finished.items.map((item) => item.note))) return;
    for (const item of finished.items) {
      item.note.x = Math.round(parseFloat(item.el.style.left));
      item.note.y = Math.round(parseFloat(item.el.style.top));
    }
    let snapped = 0;
    for (const item of finished.items) {
      if (!frameOf(item.note) || item.note.frameGroup) continue;
      if (snapPieces(item.note)) snapped += 1;
    }
    persist();
    if (snapped) {
      renderBoard();
      toast('Two pieces snapped together. They move as one.');
    }
    return;
  }

  const before = boardSnapshot();
  finished.note.x = Math.round(parseFloat(finished.el.style.left));
  finished.note.y = Math.round(parseFloat(finished.el.style.top));
  finished.note.w = Math.round(parseFloat(finished.el.style.width));
  finished.note.h = Math.round(parseFloat(finished.el.style.height));
  // A box the person dragged keeps its size only when the box is too short for
  // its words. Then the words scroll and the box wears the size mark.
  finished.note.sized = boxScrolls(finished.el) ? true : undefined;
  for (const mate of finished.partners || []) {
    mate.x = finished.note.x;
    mate.y = finished.note.y;
    mate.w = finished.note.w;
    mate.h = finished.note.h;
  }
  // A box dragged wider moves the cards on its right sideways.
  let pushed = 0;
  if (finished.note.w > finished.ow + 2) {
    pushed = pushCardsRight(finished.note);
    if (pushed) {
      rememberStretch(before);
      nameStep('Resize the box, ' + (pushed === 1 ? '1 card moved' : pushed + ' cards moved'));
    }
  }
  persist();
  renderSizePanel();
  if (pushed) renderBoard();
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
  const gone = new Set(movable.map((note) => note.id));
  const links = activeLinks();
  // A string lives on one board, so a move to another page cuts it. Say so
  // before the cards go, and say how many.
  const cut = links.filter((link) => gone.has(link.from) || gone.has(link.to)).length;
  if (cut) {
    const what = movable.length === 1 ? 'card' : 'cards';
    if (!confirm('This move cuts ' + cut + ' string' + (cut === 1 ? '' : 's') + '. Move the ' + what + ' anyway?')) return;
  }
  mark();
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
  toast(`Moved ${movable.length} box${movable.length === 1 ? '' : 'es'} to ${where}.${cut ? ' ' + cut + ' string' + (cut === 1 ? '' : 's') + ' cut.' : ''}${skipped ? ' Groups stay on their page.' : ''}`);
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
  const inset = dockInset();
  const wx = (px - view.x) / view.z;
  const wy = (py - view.y - inset) / view.z;
  view.z = Math.min(2.4, Math.max(0.3, view.z * factor));
  view.x = px - wx * view.z;
  view.y = py - inset - wy * view.z;
  applyView();
  persistZoomSoon();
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
  frameNotes(shownNotes(), scale);
}

// The same frame, for any set of cards. A picked list frames its own cards.
function frameNotes(notes, scale) {
  const rect = stage.getBoundingClientRect();
  if (!notes.length) {
    view = { x: 70, y: 70, z: scale || 1 };
    applyView();
    return;
  }
  const b = boardBounds(notes);
  // The real gap from the bottom of the stage to the top of the dock, measured,
  // so the lowest card never sits behind the dock.
  const dockRect = toolDock ? toolDock.getBoundingClientRect() : null;
  const inset = dockRect ? Math.max(0, Math.round(rect.bottom - dockRect.top) + 10) : dockInset();
  const z = scale || Math.max(0.1, Math.min(1.1, Math.min((rect.width - 130) / b.w, (rect.height - inset - 130) / b.h)));
  view.z = z;
  view.x = (rect.width - b.w * z) / 2 - b.x * z;
  // The room above the tool dock is the room the board may use, so the lowest
  // card stays clear of the dock.
  view.y = Math.max(12, (rect.height - inset - b.h * z) / 2) - b.y * z;
  applyView();
  persistZoomSoon();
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
  const anchor = $('zoom-fit').hidden ? $('zoom-label') : $('zoom-fit');
  const btn = anchor.getBoundingClientRect();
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
    { label: 'Study this board…', action: openStudy, hint: 'one card at a time' },
  ],
  file: [
    { label: 'New idea', hint: 'N', action: centerNote },
    { label: 'Add from clipboard…', action: captureFromClipboard },
    { label: 'Add a file…', action: () => $('capture-file-input').click() },
    { label: 'Attach a document…', action: pickDocFile, hint: 'Word, slides, sheet, EPUB' },
    { label: 'Map this board as a document', action: makeBoardMapDoc },
    { label: 'Map the API and the AI links', action: makeApiMapDoc },
    { label: 'Mind map from a web address…', action: mindMapFromWeb },
    { label: 'AI insights…', action: openAiPanel },
    { label: 'Process the fleeting notes', action: processFleeting },
    { sep: true },
    { label: 'Export a copy', action: exportCopy },
    { label: 'Open a copy…', action: () => fileInput.click() },
    { label: 'Sync with a server…', action: openSyncDialog },
    { label: 'Open a OneNote export…', action: () => $('onenote-input').click() },
    { label: 'Open a Trillium export…', hint: 'zip', action: () => $('trillium-input').click() },
    { label: 'Map a file into groups…', hint: 'PDF, EPUB, Word, text', action: () => $('book-input').click() },
    { label: 'Fit every card to its words', hint: 'one step', action: fitEveryCard },
    { label: 'Tidy this board', hint: 'uses the gap by Tidy', action: tidyBoard },
    { label: 'Tidy this column', hint: 'around the picked card', action: tidyColumn },
    { label: 'Send this page to Trillium…', hint: 'zip', action: exportTrillium },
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
    { label: 'Combine selected boxes', action: combineSelected },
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
    { label: 'Simple view', action: () => setSimple(!simpleView, true) },
    { label: '3D map of this board…', action: openSpaceView },
    { label: 'Collapse all', action: collapseAll },
    { label: 'Expand all', action: expandAll },
    { sep: true },
    { label: 'Study this board…', action: openStudy, hint: 'one card at a time' },
  ],
  insert: [
    { label: 'New idea', hint: 'N', action: centerNote },
    { label: 'Add from clipboard…', action: captureFromClipboard },
    { label: 'Add a file…', action: () => $('capture-file-input').click() },
    { label: 'Attach a document…', action: pickDocFile, hint: 'Word, slides, sheet, EPUB' },
    { label: 'Map this board as a document', action: makeBoardMapDoc },
    { label: 'Map the API and the AI links', action: makeApiMapDoc },
    { label: 'Mind map from a web address…', action: mindMapFromWeb },
    { label: 'AI insights…', action: openAiPanel },
    { label: 'Process the fleeting notes', action: processFleeting },
    { sep: true },
    { label: 'Wrap selected ideas', hint: 'W', action: wrapSelected },
    { label: 'Combine selected boxes', action: combineSelected },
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
  else if (action === 'loose-scrap') addLoose('scrap');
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
  else if (action === 'map-doc') makeBoardMapDoc();
  else if (action === 'api-doc') makeApiMapDoc();
  else if (action === 'space') openSpaceView();
  else if (action === 'map-web') mindMapFromWeb();
  else if (action === 'ai') openAiPanel();
  else if (action === 'fleeting') processFleeting();
  else if (action === 'check-links') openLinkCheck();
  else if (action === 'clear') clearBoard();
  else if (action === 'simple') setSimple(!simpleView, true);
  else if (action === 'agent') copyAgentSnapshot();
  else if (action === 'props') openProperties({ kind: 'board' });
  else if (action === 'sync') openSyncDialog();
  else if (action === 'rules') openLinkRules();
  else if (action === 'input-plugins') openInputPlugins();
  else if (action === 'clipart-server') openClipartServer();
  else if (action === 'help') $('help-dialog').showModal();
});

document.addEventListener('click', (event) => {
  if (!menuEl.hidden && !event.target.closest('#menu') && !event.target.closest('#menu-btn')) closeMenu();
});

function closeMenu() {
  menuEl.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
}

/* ------------------------------------------------------------- object bar */

// The object bar shows what you can put on a page. Click one to add it to the
// middle of the board, or drag it to the place you want.
const objectBar = $('object-bar');
const OBJECT_LABEL = {
  scrap: 'Scrap paper',
  note: 'Loose note',
  box: 'Loose box',
  circle: 'Loose circle',
  small: 'Small card',
  card: 'Card',
  large: 'Large card',
  group: 'Group',
  copy: 'Copy',
  paste: 'Paste',
  combine: 'Combine',
};

// A hint above the bar says what each bubble makes and how big it starts.
const OBJECT_SIZE = {
  scrap: LOOSE_BOX.scrap,
  note: LOOSE_BOX.text,
  box: LOOSE_BOX.box,
  circle: LOOSE_BOX.circle,
  small: CARD_PRESETS.small,
  card: CARD_PRESETS.card,
  large: CARD_PRESETS.large,
};
const objectHint = document.createElement('div');
objectHint.className = 'ob-hint';
objectHint.hidden = true;
document.body.append(objectHint);

function showObjectHint(btn) {
  const type = btn.dataset.object;
  const name = OBJECT_LABEL[type] || type;
  const size = OBJECT_SIZE[type];
  objectHint.textContent = size ? name + ' · ' + size.w + ' × ' + size.h : name;
  objectHint.hidden = false;
  const r = btn.getBoundingClientRect();
  objectHint.style.left = (r.x + r.width / 2) + 'px';
  objectHint.style.top = (r.y - 8) + 'px';
}

function hideObjectHint() {
  objectHint.hidden = true;
}

let objectDrag = null;

function runObject(type, at) {
  if (type === 'copy') {
    copySelected();
    return;
  }
  if (type === 'paste') {
    pasteCopied();
    return;
  }
  if (type === 'combine') {
    combineSelected();
    return;
  }
  if (type === 'group') {
    addGroupAt(at);
    return;
  }
  if (CARD_PRESETS[type]) {
    addCardAt(type, at);
    return;
  }
  if (type === 'note' || type === 'box' || type === 'circle' || type === 'scrap') addLoose(type === 'note' ? 'text' : type, at);
}

if (objectBar) {
  objectBar.addEventListener('pointerdown', (event) => {
    const btn = event.target.closest('[data-object]');
    if (!btn || event.button !== 0) return;
    event.preventDefault();
    hideObjectHint();
    objectDrag = { type: btn.dataset.object, sx: event.clientX, sy: event.clientY, moved: false, ghost: null };
  });

  objectBar.addEventListener('pointerover', (event) => {
    const btn = event.target.closest('[data-object]');
    if (btn) showObjectHint(btn);
  });
  objectBar.addEventListener('pointerout', (event) => {
    const to = event.relatedTarget;
    if (!to || !to.closest || !to.closest('[data-object]')) hideObjectHint();
  });
  objectBar.addEventListener('focusin', (event) => {
    const btn = event.target.closest('[data-object]');
    if (btn) showObjectHint(btn);
  });
  objectBar.addEventListener('focusout', hideObjectHint);

  // A keyboard press on a bubble has no pointer, so a plain click adds the item.
  objectBar.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-object]');
    if (!btn || event.detail !== 0) return;
    runObject(btn.dataset.object, null);
  });
}

window.addEventListener('pointermove', (event) => {
  if (!objectDrag) return;
  const dx = event.clientX - objectDrag.sx;
  const dy = event.clientY - objectDrag.sy;
  if (!objectDrag.moved && Math.hypot(dx, dy) < 6) return;
  if (!objectDrag.moved) {
    objectDrag.moved = true;
    const ghost = document.createElement('span');
    ghost.className = 'object-ghost';
    ghost.textContent = OBJECT_LABEL[objectDrag.type] || 'Object';
    document.body.append(ghost);
    objectDrag.ghost = ghost;
  }
  objectDrag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
});

window.addEventListener('pointerup', (event) => {
  if (!objectDrag) return;
  const dropped = objectDrag;
  objectDrag = null;
  if (dropped.ghost) dropped.ghost.remove();
  if (!dropped.moved) {
    runObject(dropped.type, null);
    return;
  }
  const rect = stage.getBoundingClientRect();
  const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  if (!inside) {
    toast('Drop it on the board to add it.');
    return;
  }
  runObject(dropped.type, boardPoint(event));
});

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
  if (commitCapture()) captureDialog.close();
});

captureDialog.addEventListener('close', () => {
  captureHeading.textContent = 'Add what you have';
  captureAddBtn.textContent = 'Add it';
});

$('capture-file-input').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (file) handleCaptureFile(file);
});

// A card with a picture gets a new one, or loses it, from the same dialog.
const PICTURE_MAX = 1300000;

async function pictureFromFile(file) {
  if (!file) return '';
  if (!String(file.type).startsWith('image/')) {
    toast('That file is not a picture.');
    return '';
  }
  if (file.size > PICTURE_MAX) {
    toast('This picture is too large for this browser. Use one under 1.3 MB.');
    return '';
  }
  const image = await readDataUrl(file);
  if (!image) {
    toast('The picture could not be read.');
    return '';
  }
  return image;
}

capturePicturePick.addEventListener('click', () => $('capture-picture-input').click());
$('capture-picture-input').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file || !captureDraft) return;
  const image = await pictureFromFile(file);
  if (!image) return;
  captureDraft.image = image;
  captureDraft.fileName = file.name;
  captureDraft.mime = file.type;
  captureDraft.size = file.size;
  if (!captureTitleEl.value.trim()) captureTitleEl.value = truncateTitle(file.name.replace(/\.[a-z0-9]+$/i, ''));
  renderCapturePreview();
});
$('capture-picture-web').addEventListener('click', async () => {
  if (!captureDraft) return;
  const value = await askName('Picture from a web address', '', 'Paste the address of the picture. It must start with https://');
  if (value == null) return;
  const url = webPictureUrl(value);
  if (!url) {
    toast('That is not a web address for a picture.');
    return;
  }
  captureDraft.image = url;
  captureDraft.fileName = pictureNameFromUrl(url);
  captureDraft.mime = '';
  captureDraft.size = 0;
  captureDraft.picX = 50;
  captureDraft.picY = 50;
  captureDraft.picZoom = 1;
  if (!captureTitleEl.value.trim()) captureTitleEl.value = truncateTitle(pictureNameFromUrl(url));
  renderCapturePreview();
});

capturePictureOff.addEventListener('click', () => {
  if (!captureDraft) return;
  captureDraft.image = '';
  captureDraft.fileName = '';
  captureDraft.mime = '';
  captureDraft.size = 0;
  captureDraft.picX = 50;
  captureDraft.picY = 50;
  captureDraft.picZoom = 1;
  renderCapturePreview();
});

$('capture-picture-zoom').addEventListener('input', (event) => {
  if (!captureDraft || !captureDraft.image) return;
  captureDraft.picZoom = Math.max(1, Math.min(4, (Number(event.target.value) || 100) / 100));
  const frame = capturePreviewEl.querySelector('.capture-frame');
  if (frame) paintPicture(frame, picturePlace(captureDraft));
});

$('capture-picture-centre').addEventListener('click', () => {
  if (!captureDraft) return;
  captureDraft.picX = 50;
  captureDraft.picY = 50;
  captureDraft.picZoom = 1;
  renderCapturePreview();
});

// The card grows until the whole picture fits its width, or until the next card
// below it. The person can stop it with the corner handles, or with the menu item
// that keeps the picture small.
function growCardForPicture(note) {
  if (!note || !note.capture || !note.capture.image) return;
  const img = new Image();
  img.onload = () => {
    const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
    const wide = Math.max(160, note.w - 20);
    const want = Math.round(wide * ratio) + 110;
    if (want <= note.h + 4) {
      toast('The card is as tall as the picture now.');
      return;
    }
    // The card grows over the cards under it, and they move down, so no card is
    // covered by the picture.
    const target = Math.min(NOTE_MAX_H, want);
    if (target <= note.h + 4) {
      if (note.capture.picGrow) {
        mark();
        note.capture.picGrow = false;
        persist();
        renderBoard();
      }
      toast('The card is as tall as the picture now.');
      return;
    }
    const before = boardSnapshot();
    mark();
    note.capture.picGrow = true;
    note.capture.picFit = false;
    note.h = target;
    const moved = pushCardsUnder(note);
    if (moved) rememberStretch(before);
    nameStep('Grow the card for the picture' + (moved ? (moved === 1 ? ', 1 card moved' : `, ${moved} cards moved`) : ''));
    if (!persist()) return;
    renderBoard();
    selectNote(note.id);
    toast('The card grew for the picture.' + (moved ? (moved === 1 ? ' 1 card moved down. Keep it this tall or use its handles.' : ` ${moved} cards moved down. Keep it this tall or use its handles.`) : ' Keep it this tall or use its handles.'));
  };
  img.onerror = () => toast('The shape of this picture could not be read.');
  img.src = note.capture.image;
}

// The address of a picture on the web. A bare host gets https:// in front.
function webPictureUrl(value) {
  let url = String(value || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (url.length > 2000) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function pictureNameFromUrl(url) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
    return truncateTitle(name) || 'Web picture';
  } catch {
    return 'Web picture';
  }
}

// The pen can draw on one card. The lines belong to the card, so they move with
// it and they stay when the pen goes off.
function startCardInk(note) {
  if (!note || note.class === 'index') return;
  cardInkId = note.id;
  if (!penOn) setPen(true);
  else renderBoard();
  toast('Draw on card ' + numberLabel(note.id) + '. Press Esc to stop.');
}

function stopCardInk() {
  if (!cardInkId) return;
  cardInkId = null;
  setPen(false);
  renderBoard();
  toast('The pen is off the card.');
}

function clipboardImageFile(event) {
  const data = event.clipboardData;
  if (!data) return null;
  for (const file of data.files || []) {
    if (String(file.type).startsWith('image/')) return file;
  }
  for (const item of data.items || []) {
    if (item.kind !== 'file' || !String(item.type).startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
  return null;
}

// Ctrl+V with a picture and one card picked puts the picture on that card,
// centred and fitted with no crop. It is one undo step.
async function pastePictureOnCard(note, file) {
  const image = await pictureFromFile(file);
  if (!image) return;
  const label = numberLabel(note.id);
  mark();
  if (!note.capture || typeof note.capture !== 'object') {
    note.capture = {
      type: 'Image',
      form: CAPTURE_FORM.Image || 'Sketch',
      linkId: null,
      linkLabel: '',
      linkKind: '',
      fileName: '',
      mime: '',
      image: '',
    };
  }
  note.capture.image = image;
  note.capture.fileName = truncateTitle(file.name || 'Clipboard image') || 'Clipboard image';
  note.capture.mime = file.type || '';
  note.capture.picX = 50;
  note.capture.picY = 50;
  note.capture.picZoom = 1;
  note.capture.picGrow = false;
  note.capture.picOnly = false;
  note.capture.picFit = true;
  if (note.capture.alt == null) note.capture.alt = '';
  nameStep('Paste a picture on card ' + label);
  persist();
  renderAll();
  selectNote(note.id);
  toast('Picture pasted on card ' + label + ', fitted to the box.');
}

document.addEventListener('paste', (event) => {
  if (captureDialog.open) return;
  const target = event.target;
  if (target && target.closest && target.closest('input, textarea, [contenteditable="true"], .dialog')) return;
  const imageFile = clipboardImageFile(event);
  if (imageFile) {
    event.preventDefault();
    const onCard = !sectionView && selected.size === 1 ? findActiveNote(sel) : null;
    if (onCard && onCard.class !== 'index' && !onCard.loose) pastePictureOnCard(onCard, imageFile);
    else handleCaptureFile(imageFile);
    return;
  }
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
    const page = { id: uid(), name, notes, ink: [], frames: [] };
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

/* --------------------------------------------------- trillium (a note tree) */

// A Trillium export is a zip with "!!!meta.json" (the tree) and one HTML or
// text file for each note that has words. Read the tree, then make one page
// for the book. A note with children is a group; a note with words is a card.
// The note id, its path and its place stay on the card, so the page can go
// back out as a Trillium zip.

// The name of one card of a book: its note id, then the number of its part. A
// split note has one card for each part, and every part has its own name.
function trilliumKeyOf(note) {
  const which = (note && note.trillium) || {};
  const id = String(which.noteId || '');
  if (!id) return '';
  return which.part ? id + '#' + String(which.part) : id;
}

// A short mark of a card's words. An update compares it with the mark saved at
// the last import, so a card the user changed here is not written over.
function cardStamp(note) {
  const body = note.doc ? (note.doc.sections || []).map((sec) => String(sec.text || '')).join('\n') : String(note.text || '');
  const extras = (note.capture ? 'p' : '') + String((note.attachments || []).length);
  // A plain card has no kind when the import makes it. The app fills in 'note'
  // when it loads the board, so both forms count as one card.
  const kind = String(note.kind || '');
  const all = String(note.title || '') + '\u0000' + (kind === 'note' ? '' : kind) + '\u0000' + body + '\u0000' + extras;
  let hash = 2166136261;
  for (let i = 0; i < all.length; i += 1) {
    hash ^= all.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36) + '.' + all.length.toString(36);
}

// A mark of each card as it was loaded. It is set once, and never again, so a
// change made later on the board still shows up after a reload.
function markLoadedCards() {
  for (const notebook of data.notebooks) for (const section of notebook.sections) for (const page of section.pages) for (const note of page.notes || []) {
    if (!note.trillium || note.trillium.saved) continue;
    note.trillium.saved = cardStamp(note);
  }
}

// The cards of a new export, next to the cards of the page that is already here.
// A card takes the new words unless you changed it on the board.
function bookUpdatePlan(page, nodes, name) {
  const oldByKey = new Map();
  const oldByNoteId = new Map();
  for (const note of page.notes) {
    const id = note.trillium && note.trillium.noteId;
    if (!id) continue;
    const key = trilliumKeyOf(note);
    if (!oldByKey.has(key)) oldByKey.set(key, note);
    const list = oldByNoteId.get(String(id)) || [];
    list.push(note);
    oldByNoteId.set(String(id), list);
  }
  const usedOld = new Set();
  const rows = [];
  let matched = 0;
  let fresh = 0;
  let edited = 0;
  for (const built of nodes) {
    const noteId = String((built.trillium && built.trillium.noteId) || '');
    // The part number is in the key, so a part matches only its own card.
    let old = noteId ? oldByKey.get(trilliumKeyOf(built)) : null;
    if (!old || usedOld.has(old)) old = null;
    // A board from an older build may hold no part number. Then take the next
    // card of the same note that no other card has taken.
    if (!old && noteId) old = (oldByNoteId.get(noteId) || []).find((note) => !usedOld.has(note)) || null;
    if (old) usedOld.add(old);
    if (!old) {
      rows.push({ noteId, title: built.title, state: 'New card', take: true });
      fresh += 1;
      continue;
    }
    matched += 1;
    // The saved mark is the words of the last import. A different mark on the
    // card now means a change you made; a different new mark means the export
    // changed. The first case wins, so your words are not written over.
    const was = (old.trillium && old.trillium.stamp) || '';
    const now = cardStamp(built);
    // A part of a split note can carry a mark from its parent, so the plain
    // words decide when the marks disagree.
    const words = (note) => (note.doc ? (note.doc.sections || []).map((sec) => String(sec.text || '')).join('\n') : String(note.text || ''))
      .replace(/\s+/g, ' ').trim();
    if (was && (was === now || (words(built) && words(built) === words(old)))) {
      rows.push({ noteId, title: built.title, state: 'Same words', take: false });
      continue;
    }
    if (!was) {
      rows.push({ noteId, title: built.title, state: 'No record: tick to take the export', take: false });
      continue;
    }
    const loaded = (old.trillium && old.trillium.saved) || '';
    if (loaded && loaded !== cardStamp(old)) {
      rows.push({ noteId, title: built.title, state: 'You changed it here', take: false });
      edited += 1;
      continue;
    }
    rows.push({ noteId, title: built.title, state: 'New words from the export', take: true });
  }
  const gone = [...oldByNoteId.keys()].filter((id) => !nodes.some((note) => String((note.trillium && note.trillium.noteId) || '') === id)).length;
  return { name, rows, matched, fresh, edited, gone };
}

// Ask what to do with a book that is already here: 'update', 'new' or 'cancel'.
function askBookUpdate(plan) {
  const dialog = $('update-dialog');
  if (!dialog) return Promise.resolve('new');
  const title = $('update-title');
  if (title) title.textContent = `“${plan.name}” is already here`;
  const hint = $('update-hint');
  if (hint) {
    hint.textContent = `${plan.matched} cards match by note id and ${plan.fresh} are new.`
      + `${plan.edited ? ` ${plan.edited} have your changes, so they start unticked.` : ''}`
      + ' A ticked card takes the words from the export. Every card stays where it is.';
  }
  const list = $('update-list');
  if (list) {
    list.textContent = '';
    for (const row of plan.rows) {
      const label = document.createElement('label');
      label.className = 'update-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = row.take;
      box.dataset.note = row.noteId;
      const text = document.createElement('span');
      text.className = 'update-name';
      text.textContent = row.title;
      const state = document.createElement('span');
      state.className = 'update-state';
      state.textContent = row.state;
      label.append(box, text, state);
      list.append(label);
    }
  }
  return new Promise((resolve) => {
    const done = () => {
      dialog.removeEventListener('close', done);
      const answer = dialog.returnValue || 'cancel';
      resolve(answer === 'update' && !dialog.querySelector('#update-list input:checked') ? 'cancel' : answer);
    };
    dialog.returnValue = '';
    dialog.addEventListener('close', done);
    dialog.showModal();
  });
}

// Take the new words for each ticked card. Keep every card where it is, and keep
// every string that is already on the board.
function applyBookUpdate(page, nodes, links, take) {
  const oldByKey = new Map();
  const oldByNoteId = new Map();
  for (const note of page.notes) {
    const id = note.trillium && note.trillium.noteId;
    if (!id) continue;
    const key = trilliumKeyOf(note);
    if (!oldByKey.has(key)) oldByKey.set(key, note);
    const list = oldByNoteId.get(String(id)) || [];
    list.push(note);
    oldByNoteId.set(String(id), list);
  }
  const usedOld = new Set();
  const toOld = new Map();
  for (const built of nodes) {
    const id = String((built.trillium && built.trillium.noteId) || '');
    let old = id ? oldByKey.get(trilliumKeyOf(built)) : null;
    if (!old || usedOld.has(old)) old = null;
    if (!old && id) old = (oldByNoteId.get(id) || []).find((note) => !usedOld.has(note)) || null;
    if (!old) continue;
    usedOld.add(old);
    toOld.set(built.id, old);
  }
  const finalOf = (builtId) => (toOld.get(builtId) ? toOld.get(builtId).id : builtId);
  let changed = 0;
  let added = 0;
  let kept = 0;
  for (const built of nodes) {
    const old = toOld.get(built.id);
    if (!old) {
      page.notes.push(built);
      added += 1;
      continue;
    }
    const noteId = String(built.trillium.noteId);
    if (!take.has(noteId)) {
      kept += 1;
      continue;
    }
    const order = Array.isArray(built.order) ? built.order.map(finalOf) : old.order;
    Object.assign(old, built, { id: old.id, x: old.x, y: old.y, w: old.w, h: old.h, order });
    changed += 1;
  }
  page.links = page.links || [];
  const have = new Set(page.links.map((link) => link.from + '>' + link.to));
  let tied = 0;
  for (const link of links) {
    const from = finalOf(link.from);
    const to = finalOf(link.to);
    if (from === to || have.has(from + '>' + to)) continue;
    have.add(from + '>' + to);
    page.links.push({ ...link, id: uid(), no: page.links.length + 1, from, to });
    tied += 1;
  }
  return { changed, added, kept, tied };
}

// Pictures inside a file: Word, PowerPoint, OpenDocument and a comic book. A
// picture bigger than a card keeps stays behind.
const DOC_PIC_MAX = 8;
const DOC_PIC_BYTES = 400 * 1024;
const DOC_PIC_ENTRY = /^(word|ppt|Pictures)\/.+\.(png|jpe?g|gif|webp|bmp)$/i;
const DOC_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DOC_LINK_NS = 'http://www.w3.org/1999/xlink';
const DOC_ODF = ['odt', 'ott', 'sxw'];
const DOC_SLIDES = ['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm', 'odp', 'otp', 'sxi'];
const DOC_WORD = ['docx'];

// A path inside a zip, with `..` and `.` taken out: word/ + media/a.png.
function zipPath(base, target) {
  const raw = String(target || '');
  if (!raw || /^(data:|https?:)/i.test(raw)) return '';
  if (raw.startsWith('/')) return raw.slice(1);
  const parts = (base + raw).split('/');
  const out = [];
  for (const part of parts) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

// One picture of a file as a line of a document card. A picture that is too big,
// that is a kind the page cannot show, or that is already on the card is left
// out, and gives no line.
function picEntry(path, entries, pics) {
  const bytes = path ? entries[path] : null;
  const type = picMime(path);
  if (!bytes || !bytes.length || !type || type === 'image/svg+xml') return '';
  if (bytes.length > DOC_PIC_BYTES || pics.length >= DOC_PIC_MAX) return '';
  if (pics.some((pic) => pic.path === path)) return '';
  pics.push({ src: path, path, name: String(path).split('/').pop(), type, data: bytesDataUrl(bytes, type) });
  return TRILLIUM_PIC + path + ']]';
}

// The relation table of a Word or PowerPoint part: an id (rId2) to its picture.
function relPictures(xml, base) {
  const out = new Map();
  if (!xml) return out;
  const doc = new DOMParser().parseFromString(String(xml), 'application/xml');
  for (const rel of doc.getElementsByTagName('*')) {
    const id = rel.getAttribute('Id');
    const path = zipPath(base, rel.getAttribute('Target'));
    if (id && path) out.set(id, path);
  }
  return out;
}

// The pictures of one file, as data. A page of a comic book comes in its order.
async function docPictures(file, got) {
  const name = String(file.name || '');
  const out = [];
  const add = (picName, bytes, mime) => {
    const type = mime || picMime(picName);
    if (!type || type === 'image/svg+xml' || out.length >= DOC_PIC_MAX) return;
    if (!bytes || !bytes.length || bytes.length > DOC_PIC_BYTES) return;
    out.push({ name: String(picName || 'picture').split('/').pop(), type, data: bytesDataUrl(bytes, type) });
  };
  for (const page of (got && got.pictures) || []) add(page.name, page.bytes, page.mime);
  if (DOC_WORD.concat(DOC_ODF, DOC_SLIDES).some((ext) => new RegExp('[.]' + ext + '$', 'i').test(name))
    && typeof DecompressionStream === 'function') {
    const inside = await zipReadText(file, (entry) => DOC_PIC_ENTRY.test(entry), () => true).catch(() => ({}));
    for (const entry of Object.keys(inside).sort()) add(entry, inside[entry]);
  }
  return out.slice(0, DOC_PIC_MAX);
}

// A Word file in its own order: each line, then its picture. The picture sits in
// the words the way it sits in the file, not at the foot of the card.
async function docxInOrder(file) {
  const entries = await zipReadText(file,
    (name) => name === 'word/document.xml' || name === 'word/_rels/document.xml.rels' || DOC_PIC_ENTRY.test(name),
    (name) => DOC_PIC_ENTRY.test(name));
  const xml = entries['word/document.xml'];
  if (!xml) return null;
  const rels = relPictures(entries['word/_rels/document.xml.rels'], 'word/');
  const pics = [];
  const lines = [];
  const doc = new DOMParser().parseFromString(String(xml), 'application/xml');
  const body = doc.getElementsByTagNameNS('*', 'body')[0] || doc.documentElement;
  const writer = new XMLSerializer();
  for (const node of body.childNodes) {
    const tag = node.localName || node.nodeName;
    if (tag !== 'p' && tag !== 'tbl') continue;
    const text = wordText(writer.serializeToString(node));
    for (const line of String(text || '').split('\n')) if (line.trim()) lines.push(line);
    for (const el of node.getElementsByTagName('*')) {
      const kind = el.localName || '';
      if (kind !== 'blip' && kind !== 'imagedata') continue;
      const id = el.getAttribute('r:embed') || el.getAttributeNS(DOC_REL_NS, 'embed')
        || el.getAttribute('r:id') || el.getAttributeNS(DOC_REL_NS, 'id');
      const mark = picEntry(rels.get(id), entries, pics);
      if (mark) lines.push(mark);
    }
  }
  return { text: lines.join('\n'), pictures: pics };
}

// An OpenDocument file in its own order: each heading, paragraph or list row,
// then the pictures inside it.
async function odtInOrder(file) {
  const entries = await zipReadText(file,
    (name) => name === 'content.xml' || DOC_PIC_ENTRY.test(name),
    (name) => DOC_PIC_ENTRY.test(name));
  const xml = entries['content.xml'];
  if (!xml) return null;
  const pics = [];
  const lines = [];
  const doc = new DOMParser().parseFromString(String(xml), 'application/xml');
  const body = doc.getElementsByTagNameNS('*', 'text')[0] || doc.documentElement;
  const addPics = (node) => {
    for (const el of node.getElementsByTagName('*')) {
      if ((el.localName || '') !== 'image') continue;
      const href = el.getAttributeNS(DOC_LINK_NS, 'href') || el.getAttribute('xlink:href') || '';
      const mark = picEntry(zipPath('', href), entries, pics);
      if (mark) lines.push(mark);
    }
  };
  const words = (node) => String(node.textContent || '').replace(/\s+/g, ' ').trim();
  for (const node of body.childNodes) {
    const tag = node.localName || '';
    if (tag === 'list') {
      for (const item of node.getElementsByTagName('*')) {
        if ((item.localName || '') !== 'list-item') continue;
        const text = words(item);
        if (text) lines.push('- ' + text);
        addPics(item);
      }
      continue;
    }
    if (tag !== 'h' && tag !== 'p') continue;
    const text = words(node);
    if (text) lines.push((tag === 'h' ? '# ' : '') + text);
    addPics(node);
  }
  return { text: lines.join('\n'), pictures: pics };
}

// A slide show: the lines of each slide, then the pictures of that slide.
async function pptxInOrder(file, got) {
  const slides = (got && got.slides) || [];
  const entries = await zipReadText(file,
    (name) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/i.test(name) || DOC_PIC_ENTRY.test(name),
    (name) => DOC_PIC_ENTRY.test(name));
  const pics = [];
  const lines = [];
  slides.forEach((slide, i) => {
    for (const line of slideLines([slide]).split('\n')) if (line.trim()) lines.push(line);
    const rels = relPictures(entries[`ppt/slides/_rels/slide${i + 1}.xml.rels`], 'ppt/slides/');
    for (const path of rels.values()) {
      const mark = picEntry(path, entries, pics);
      if (mark) lines.push(mark);
    }
  });
  return { text: lines.join('\n'), pictures: pics };
}

// A file name cannot hold some marks, so Trillium drops them.
function trilliumSafe(name) {
  return String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim();
}

// Compare the letters and the digits only, so a lost mark is no loss.
function trilliumKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// A paragraph that starts like a list, a heading, a quote, a table or code
// stays a paragraph: a zero-width space goes in front, and the export takes it
// off again.
const TRILLIUM_MD_START = /^(\d+[.)]\s|[-*+\u2022]\s|>|#{1,6}\s|==.+==$|```|\|)/;

// The mark of a picture line in the words of a note: [[picture:file name]].
const TRILLIUM_PIC = '[[picture:';
const TRILLIUM_PIC_RE = /^\[\[picture:(.+)\]\]$/;
// A long Trillium note comes in as a document, so it may hold more words than
// a card. A line of a document holds 400 letters; a longer line is cut in two.
const TRILLIUM_WORDS_MAX = 2000000;
// A note longer than one document card is cut into parts of this many lines.
const DOC_PART_LINES = 560;

// Cut the lines of a long note into parts. A part never ends inside a block
// of code, so every part reads the same as the note did.
function docTextParts(text) {
  const parts = [];
  let lines = [];
  let count = 0;
  let inCode = false;
  for (const line of String(text || '').split('\n')) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    if (count >= DOC_PART_LINES && !inCode && line.trim()) {
      parts.push(lines.join('\n'));
      lines = [];
      count = 0;
    }
    lines.push(line);
    if (line.trim()) count += 1;
  }
  if (lines.join('').trim() || !parts.length) parts.push(lines.join('\n'));
  return parts;
}
const DOC_LINE_MAX = 390;

function splitLongLine(line) {
  const out = [];
  let rest = String(line || '');
  while (rest.length > DOC_LINE_MAX) {
    let cut = rest.lastIndexOf('. ', DOC_LINE_MAX);
    if (cut < DOC_LINE_MAX / 2) cut = rest.lastIndexOf(' ', DOC_LINE_MAX);
    if (cut < DOC_LINE_MAX / 2) cut = DOC_LINE_MAX - 1;
    // Never cut inside a [words](address) link: cut before it.
    for (const hit of rest.matchAll(/\[[^\]]*\]\([^)\s]*\)/g)) {
      if (hit.index < cut && hit.index + hit[0].length > cut + 1 && hit.index > 0) cut = hit.index - 1;
    }
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// The biggest picture a card keeps. A doc line holds 700 000 letters.
const TRILLIUM_PIC_BYTES = 500 * 1024;
const PIC_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' };

function picMime(name) {
  return PIC_MIME[String(name || '').toLowerCase().split('.').pop()] || '';
}

function bytesDataUrl(bytes, mime) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:' + mime + ';base64,' + btoa(bin);
}

// The words of one HTML note, block by block. A heading stays a heading, a
// bullet stays a bullet, and the title line is dropped (the card has it).
function trilliumWords(html, noteLink = () => false) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  for (const drop of doc.querySelectorAll('script,style,head,nav')) drop.remove();
  const box = doc.querySelector('.ck-content') || doc.body;
  if (!box) return '';
  // A web or mail link keeps its address as [words](address), so the card can
  // open it. A link to another note becomes a string (noteLink keeps it), and
  // its words stay. Code keeps its words only.
  for (const a of box.querySelectorAll('a[href]')) {
    const href = String(a.getAttribute('href') || '').trim();
    const words = String(a.textContent || '').replace(/\s+/g, ' ').trim();
    if (a.closest('pre') || !words) continue;
    if (noteLink(href)) continue;
    const mark = '[' + words.replace(/[[\]]/g, '') + '](' + href + ')';
    if (/^(https?:\/\/|mailto:)[^\s)]+$/i.test(href) && mark.length <= 360) a.replaceWith(mark);
  }
  // A line break inside a block is a new line, so words do not run together.
  for (const br of box.querySelectorAll('br')) br.replaceWith('\n');
  const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,td';
  const parts = [];
  let size = 0;
  // A piece that starts like a list, a heading or code stays plain words.
  const plain = (piece) => (TRILLIUM_MD_START.test(piece) ? '\u200b' + piece : piece);
  // Each block is read once. A block that is read gets a mark, so the blocks
  // inside it (a paragraph in a quote or a list) are not read again.
  const READ = '[data-sf-read]';
  for (const el of box.querySelectorAll('*')) {
    // A picture keeps its place as a line of its own. The import puts the
    // picture there.
    if (el.tagName === 'IMG') {
      const src = String(el.getAttribute('src') || '').trim();
      if (src && !/^(https?:|data:)/i.test(src)) parts.push(TRILLIUM_PIC + src + ']]');
      continue;
    }
    if (el.parentElement && el.parentElement.closest(READ)) continue;
    // Words outside the known blocks (a caption, a box, a header cell) are a
    // line too, when the element holds no block of its own.
    if (!el.matches(BLOCKS) && (el.querySelector(BLOCKS) || !String(el.textContent || '').trim())) continue;
    el.setAttribute('data-sf-read', '');
    if (el.tagName === 'H1') continue;
    if (el.tagName === 'PRE') {
      const code = String(el.textContent || '').replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
      if (code) parts.push('```\n' + code.replace(/^```/gm, '\u200b```') + '\n```');
      size += code.length;
      continue;
    }
    const lines = String(el.textContent || '').split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!lines.length) continue;
    let first = '';
    if (/^H[2-6]$/.test(el.tagName)) first = '#'.repeat(Number(el.tagName[1])) + ' ';
    else if (el.tagName === 'LI') first = '- ';
    lines.forEach((line, i) => {
      const pieces = splitLongLine(line);
      pieces.forEach((piece, k) => parts.push(i === 0 && k === 0 && first ? first + piece : plain(piece)));
      size += line.length + 2;
    });
    if (size >= TRILLIUM_WORDS_MAX) break;
  }
  // Some notes hold their words in plain boxes, with no heading and no
  // paragraph. Take the words of the whole note then, and the pictures after.
  if (!parts.some((line) => !line.startsWith(TRILLIUM_PIC))) {
    const words = String(box.textContent || '').replace(/\s+/g, ' ').trim().slice(0, TRILLIUM_WORDS_MAX);
    return [...splitLongLine(words), ...parts].filter(Boolean).join('\n\n');
  }
  return parts.join('\n\n');
}

// How full this web address's browser storage is, from 0 to 1. Every Craft
// app on the same address shares it. A browser gives about 5 million letters.
const STORAGE_LETTERS = 5000000;
function storageShare() {
  let used = 0;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i) || '';
      used += key.length + (localStorage.getItem(key) || '').length;
    }
  } catch {
    return 0;
  }
  return Math.min(1, used / STORAGE_LETTERS);
}

// The pages of the whole library, biggest first, from the work in memory. The
// SQL database gives the same list with one query.
function pageSizes() {
  const out = [];
  for (const notebook of data.notebooks) for (const section of notebook.sections) for (const page of section.pages) {
    out.push({ name: String(page.name || 'Untitled page'), notebook: String(notebook.name || ''), size: JSON.stringify(page).length });
  }
  return out.sort((a, b) => b.size - a.size);
}

let storeUsed = 0;
let storeQuota = 0;

// How much room this browser has given this address, and how much is used. The
// number comes from the browser, so it counts the SQL database and every other
// thing this app keeps.
async function measureStore() {
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const estimate = await navigator.storage.estimate();
      storeUsed = Number(estimate.usage) || 0;
      storeQuota = Number(estimate.quota) || 0;
    }
  } catch {
    /* the browser keeps the last number it gave */
  }
  // The browser counts a new file a moment after it is written, so the size of
  // our own database is the floor of the number.
  storeUsed = Math.max(storeUsed, storeSize());
  if (!storeQuota) {
    storeUsed = Math.max(storeUsed, Math.round(storageShare() * STORAGE_LETTERS));
    storeQuota = 5 * STORAGE_LETTERS;
  }
  updateStoreMeter();
}

// The meter at the end of the tool bar. It shows the room the work takes, and
// the share of the room the browser gives.
function updateStoreMeter() {
  const button = $('store-meter');
  if (!button) return;
  const share = storeQuota ? Math.min(1, storeUsed / storeQuota) : 0;
  const percent = Math.round(share * 100);
  const fill = $('store-fill');
  if (fill) {
    fill.style.width = Math.max(2, Math.min(100, share * 100)).toFixed(1) + '%';
    fill.classList.toggle('warn', share >= 0.8 && share < 0.93);
    fill.classList.toggle('full', share >= 0.93);
  }
  const text = $('store-text');
  if (text) text.textContent = bytesWords(storeUsed);
  button.setAttribute('aria-label', `Browser storage: ${bytesWords(storeUsed)} of ${bytesWords(storeQuota)} used`);
  button.title = `This work lives in this browser, not on a server. ${bytesWords(storeUsed)} of ${bytesWords(storeQuota)} used (${percent}%). Click for the biggest pages.`;
}

// What fills the browser store, one row for each big page. The list comes from
// the SQL database, so it needs no work in memory.
function openStoreDialog() {
  const dialog = $('store-dialog');
  if (!dialog) return;
  const hint = $('store-hint');
  const fromSql = storeReady();
  const pages = fromSql ? biggestPages(12) : pageSizes().slice(0, 12);
  const biggest = pages.reduce((most, page) => Math.max(most, page.size), 0);
  if (hint) {
    hint.textContent = `This browser gives this address ${bytesWords(storeQuota)}, and ${bytesWords(storeUsed)} of it is used.`
      + ` The work sits in a small SQL database in this browser${fromSql ? ` (${bytesWords(storeSize())})` : ''}.`
      + (pages.length ? ` The biggest page takes ${bytesWords(biggest)}.` : ' No page is here yet.');
  }
  const list = $('store-list');
  if (list) {
    list.textContent = '';
    for (const page of pages) {
      const row = document.createElement('div');
      row.className = 'store-row';
      const name = document.createElement('span');
      name.className = 'store-name';
      name.textContent = page.name;
      const size = document.createElement('span');
      size.className = 'store-size';
      size.textContent = bytesWords(page.size);
      row.append(name, size);
      list.append(row);
    }
  }
  measureStore();
  dialog.showModal();
}

$('store-meter')?.addEventListener('click', openStoreDialog);

// The database file is put down a moment after the last change. When the page
// leaves, that moment does not come, so the file is written now.
window.addEventListener('pagehide', () => { flushStore().catch(() => {}); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushStore().catch(() => {});
});

function picFile(pic, i) {
  return { id: 'att-' + i, name: pic.name, type: pic.type, size: Math.round((pic.data.length - pic.data.indexOf(',') - 1) * 0.75), data: pic.data };
}

// Turn each picture line of a document into a file line that holds the
// picture. A picture that did not come along drops its line. A picture with
// no line of its own (a cover picture) goes at the end.
function picSections(sections, notePics, tail = true) {
  const bySrc = new Map(notePics.filter((pic) => pic.src).map((pic) => [pic.src, pic]));
  const used = new Set();
  const out = [];
  for (const sec of sections) {
    const hit = TRILLIUM_PIC_RE.exec(String(sec.text || '').trim());
    if (!hit) {
      out.push(sec);
      continue;
    }
    const pic = bySrc.get(hit[1]);
    if (!pic || used.has(pic.path)) continue;
    used.add(pic.path);
    out.push({ ...sec, kind: 'file', text: pic.name, file: { name: pic.name, type: pic.type, data: pic.data } });
  }
  for (const pic of tail ? notePics : []) {
    if ((pic.path && used.has(pic.path)) || out.length >= DOC_SECTIONS_MAX) continue;
    if (pic.path) used.add(pic.path);
    out.push({ id: uid(), kind: 'file', text: pic.name, checked: false, file: { name: pic.name, type: pic.type, data: pic.data } });
  }
  return out;
}

async function importTrillium(file) {
  if (!file) return;
  // Read every file: a code note can have a file name with no ending.
  const isMeta = (name) => /(^|\/)!!!meta\.json$/i.test(name);
  const entries = await zipReadText(file, (name) => !name.endsWith('/'), (name) => !isMeta(name));
  const metaName = Object.keys(entries).find(isMeta);
  if (!metaName) {
    toast('That zip has no Trillium tree file. Export it again as HTML.');
    return;
  }
  let meta;
  try {
    meta = JSON.parse(entries[metaName]);
  } catch {
    toast('The Trillium tree file could not be read.');
    return;
  }
  const root = meta && Array.isArray(meta.files) ? meta.files[0] : null;
  if (!root) {
    toast('The Trillium tree is empty.');
    return;
  }

  // A note's words sit in the folder of its parent, in a file whose name
  // starts with the note title. Titles lose some marks, so compare loosely.
  // The tree file names the file of each note (dataFileName). An older export
  // may not, so look for it by its title then.
  // Every file comes as bytes. A note reads its file as text when it needs it.
  const byDir = new Map();
  const pics = new Map();
  const utf8 = new TextDecoder();
  for (const [name, bytes] of Object.entries(entries)) {
    if (isMeta(name) || !(bytes instanceof Uint8Array)) continue;
    const path = String(name).replace(/^\.\//, '');
    pics.set(path, bytes);
    const cut = path.lastIndexOf('/');
    const dir = cut < 0 ? '' : path.slice(0, cut);
    const base = cut < 0 ? path : path.slice(cut + 1);
    if (!byDir.has(dir)) byDir.set(dir, []);
    let text = null;
    byDir.get(dir).push({ base, get text() { return text === null ? (text = utf8.decode(bytes)) : text; } });
  }
  const fileOf = (node, dir) => {
    const list = byDir.get(dir) || [];
    const hit = node.dataFileName ? list.find((item) => item.base === node.dataFileName) : null;
    if (hit) return hit;
    const want = trilliumKey(node.dirFileName || node.title || '');
    if (!want) return null;
    return list.find((item) => /\.(html?|txt)$/i.test(item.base)
      && trilliumKey(item.base.replace(/\.(html?|txt)$/i, '')).startsWith(want)) || null;
  };
  // A code note keeps its lines as code. A text note is read block by block.
  const isCode = (node) => node.type === 'code';
  const wordsOf = (node, dir) => {
    const hit = fileOf(node, dir);
    if (!hit) return '';
    const raw = String(hit.text || '').replace(/\r\n?/g, '\n').trim();
    if (isCode(node)) return raw ? '```\n' + raw.slice(0, TRILLIUM_WORDS_MAX) + '\n```' : '';
    if (/\.html?$/i.test(hit.base) || (node.mime === 'text/html' && /<\w/.test(raw))) {
      return trilliumWords(hit.text, (href) => linkToNote(node, dir, href));
    }
    return raw.split('\n').flatMap(splitLongLine).join('\n').slice(0, TRILLIUM_WORDS_MAX);
  };
  // A link from one note to another, and a Trillium relation, become a string
  // between the two cards. The file path of each note finds the note of a link.
  const noteAtPath = new Map();
  const seenNotes = new Set();
  (function mapPaths(node, dir) {
    if (!node || !node.noteId) return;
    seenNotes.add(String(node.noteId));
    if (node.dataFileName) noteAtPath.set([...String(dir).split('/').filter(Boolean), node.dataFileName].join('/'), String(node.noteId));
    const kidDir = [...String(dir).split('/').filter(Boolean), node.dirFileName || ''].filter(Boolean).join('/');
    for (const kid of node.children || []) mapPaths(kid, kidDir);
  })(root, '');
  const noteLinks = [];
  const linkToNote = (node, dir, href) => {
    let target = '';
    const inApp = /^#root\/(.+)$/.exec(href);
    if (inApp) target = inApp[1].split('/').pop().split('?')[0];
    else if (!/^([a-z]+:|#|\/\/)/i.test(href)) {
      let path = href.split(/[?#]/)[0];
      try {
        path = decodeURIComponent(path);
      } catch {
        /* keep it as it is */
      }
      const parts = String(dir).split('/').filter(Boolean);
      for (const step of path.split('/')) {
        if (step === '..') parts.pop();
        else if (step && step !== '.') parts.push(step);
      }
      target = noteAtPath.get(parts.join('/')) || '';
    }
    if (!target || !seenNotes.has(target) || target === String(node.noteId)) return false;
    noteLinks.push({ from: String(node.noteId), to: target, kind: 'link' });
    return true;
  };

  // The whole file of a note that is too long for a card, as a file line. The
  // card shows the first lines; the file line keeps every word.
  const wholeOf = (node, dir, title) => {
    const hit = fileOf(node, dir);
    const raw = hit ? String(hit.text || '') : '';
    const bytes = new TextEncoder().encode(raw);
    if (!raw || bytes.length > TRILLIUM_PIC_BYTES) return null;
    const html = !isCode(node) && /\.html?$/i.test(hit.base);
    const type = html ? 'text/html' : 'text/plain';
    const name = (trilliumSafe(title).slice(0, 100) || 'note') + (html ? '.html' : '.txt');
    return { name, type, data: bytesDataUrl(bytes, type + ';charset=utf-8') };
  };

  // A picture sits next to the file of its note. A link in the note can go up
  // a folder, so walk the path. A picture that is too big stays behind.
  let picsIn = 0;
  let picsLeft = 0;
  const cutNotes = [];
  const picAt = (dir, src) => {
    let name = String(src || '');
    try {
      name = decodeURIComponent(name);
    } catch {
      /* keep the name as it is */
    }
    const parts = String(dir).split('/').filter(Boolean);
    for (const step of name.split(/[?#]/)[0].split('/')) {
      if (step === '..') parts.pop();
      else if (step && step !== '.') parts.push(step);
    }
    const bytes = pics.get(parts.join('/'));
    const type = picMime(name);
    if (!bytes || !type) return null;
    if (bytes.length > TRILLIUM_PIC_BYTES) {
      picsLeft += 1;
      return null;
    }
    return { path: parts.join('/'), name: parts[parts.length - 1].slice(0, 120), type, data: bytesDataUrl(bytes, type) };
  };
  // The pictures of one note, in the order of its words. A picture the words
  // do not show (a cover picture) comes after them. The small site icon stays out.
  // Trillium puts the note name (and a number) in front of a picture name.
  // Take it off; the export puts it back, so the name stays the same.
  const noteFront = (node) => trilliumSafe(String(node.dataFileName || '').replace(/\.[^.]*$/, '') || node.title) + '_';
  const shortName = (node, name) => {
    const plain = String(name).replace(/^\d+_/, '');
    const front = noteFront(node);
    return plain.startsWith(front) && plain.length > front.length ? plain.slice(front.length) : name;
  };
  const picsOf = (node, dir, words) => {
    const out = [];
    const seen = new Set();
    for (const line of String(words || '').split('\n')) {
      const hit = TRILLIUM_PIC_RE.exec(line.trim());
      const pic = hit && picAt(dir, hit[1]);
      if (pic && !seen.has(pic.path)) {
        seen.add(pic.path);
        out.push({ ...pic, name: shortName(node, pic.name), src: hit[1] });
      }
    }
    for (const item of node.attachments || []) {
      if (!/^image\//.test(String(item.mime || '')) || item.role === 'favicon' || !item.dataFileName) continue;
      const pic = picAt(dir, item.dataFileName);
      if (pic && !seen.has(pic.path)) {
        seen.add(pic.path);
        out.push({ ...pic, name: shortName(node, pic.name), src: '' });
      }
    }
    return out;
  };
  // The other files of a note (a web page, a text file, a PDF) come along as
  // files. Trillium's own view settings stay out.
  let filesIn = 0;
  const filesOf = (node, dir) => {
    const out = [];
    for (const item of node.attachments || []) {
      const type = String(item.mime || '') || 'application/octet-stream';
      if (!item.dataFileName || item.role === 'viewConfig' || item.role === 'favicon') continue;
      if (/^image\//.test(type) && picMime(item.dataFileName)) continue;
      const bytes = pics.get([...String(dir).split('/').filter(Boolean), item.dataFileName].join('/'));
      if (!bytes) continue;
      if (bytes.length > ATTACH_BYTES) {
        picsLeft += 1;
        continue;
      }
      const name = (String(item.title || '').trim() || shortName(node, item.dataFileName)).slice(0, 120);
      out.push({ name, type, data: bytesDataUrl(bytes, type) });
    }
    filesIn += out.length;
    return out;
  };
  const fileLines = (files) => files.map((f) => ({ id: uid(), kind: 'file', text: f.name, checked: false, file: f }));
  const dropPicLines = (words) => String(words || '').split('\n\n')
    .filter((line) => !TRILLIUM_PIC_RE.test(line.trim())).join('\n\n').trim();
  const isDocLabel = (node) => (node.attributes || []).some((item) => item && item.type === 'label' && item.name === 'syncraftKind' && item.value === 'doc');
  const picCapture = (pic) => ({
    type: 'Image', form: CAPTURE_FORM.Image || 'Sketch', linkId: null, linkLabel: '', linkKind: '',
    fileName: pic.name, mime: pic.type, image: pic.data, alt: pic.name,
  });

  const palette = ['yellow', 'sky', 'green', 'coral', 'amber', 'purple'];
  const kidsOf = (node) => [...(node.children || [])]
    .sort((a, b) => (Number(a.notePosition) || 0) - (Number(b.notePosition) || 0));
  const nodes = [];
  let groups = 0;

  // Put one note on the board at x, y. A group keeps its children in its order
  // list. The call returns the lowest point of the part it placed.
  const makeCard = (node, x, y, parentId, depth, dir) => {
    const title = String(node.title || '').trim() || 'Untitled note';
    for (const item of node.attributes || []) {
      const to = String((item && item.value) || '');
      if (item && item.type === 'relation' && seenNotes.has(to) && to !== String(node.noteId)) {
        noteLinks.push({ from: String(node.noteId), to, kind: 'relation', name: String(item.name || '') });
      }
    }
    const rich = wordsOf(node, dir);
    const words = dropPicLines(rich);
    const notePics = picsOf(node, dir, rich);
    picsIn += notePics.length;
    const noteFiles = filesOf(node, dir);
    const kids = kidsOf(node);
    const color = palette[depth % palette.length];
    const src = {
      noteId: String(node.noteId || ''),
      app: 'trillium',
      version: String(meta.appVersion || ''),
      title,
      path: [...String(dir).split('/').filter(Boolean), title].slice(-8),
      position: Number(node.notePosition) || 0,
      type: String(node.type || ''),
      mime: String(node.mime || ''),
    };
    if (kids.length) {
      const group = makeIndex(title, x, y, parentId || null, color);
      if (words) group.text = words.slice(0, NOTE_TEXT_MAX);
      if (notePics.length || noteFiles.length) group.attachments = [...notePics, ...noteFiles].slice(0, ATTACH_MAX).map(picFile);
      // Words too long for the group card go on it as a file, whole.
      if (words.length > NOTE_TEXT_MAX) {
        const whole = wholeOf(node, dir, title);
        if (whole) {
          group.attachments = [...(group.attachments || []).slice(0, ATTACH_MAX - 1), picFile(whole, ATTACH_MAX - 1)];
          src.whole = whole.name;
        } else cutNotes.push(title);
      }
      group.trillium = src;
      nodes.push(group);
      groups += 1;
      const ids = [];
      let down = y;
      let right = x + group.w;
      const kidDir = [...String(dir).split('/').filter(Boolean), trilliumSafe(node.dirFileName || title)].join('/');
      for (const kid of kids) {
        const out = makeCard(kid, x + 340, down, group.id, depth + 1, kidDir);
        ids.push(out.id);
        down = out.bottom + 26;
        right = Math.max(right, out.right);
      }
      group.order = ids;
      group.h = Math.min(700, Math.max(170, down - 26 - y));
      return { id: group.id, bottom: Math.max(y + group.h, down - 26), right };
    }
    // A note too long for one document card becomes a group of parts, in
    // order. The group keeps the note id; the export joins the parts again.
    const textParts = isCode(node) ? [rich] : docTextParts(rich);
    if (textParts.length > 1) {
      const group = makeIndex(title, x, y, parentId || null, color);
      group.trillium = { ...src, split: true };
      if (rich.length >= TRILLIUM_WORDS_MAX) cutNotes.push(title);
      nodes.push(group);
      groups += 1;
      const ids = [];
      let down = y;
      textParts.forEach((part, i) => {
        const piece = makeNote('', x + 340, down, 300, 220, color, { parentId: group.id, title: `${title} · ${i + 1} of ${textParts.length}` });
        piece.kind = 'doc';
        const last = i === textParts.length - 1;
        piece.doc = { sections: [...picSections(sectionsFromText(part), notePics, last), ...(last ? fileLines(noteFiles) : [])].slice(0, DOC_SECTIONS_MAX) };
        piece.h = Math.max(220, Math.min(700, (piece.doc.sections.length || 1) * 26 + 60));
        piece.trillium = { ...src, part: i + 1 };
        nodes.push(piece);
        ids.push(piece.id);
        down += piece.h + 26;
      });
      group.order = ids;
      group.h = Math.min(700, Math.max(170, down - 26 - y));
      return { id: group.id, bottom: Math.max(y + group.h, down - 26), right: x + 340 + 300 };
    }
    let note;
    // A long note reads as a document; a short one reads on its card. A note
    // with more than one picture is a document too, with each picture on its
    // own line. A card that left Syncraft as a document comes back as one.
    if (isDocLabel(node) || isCode(node) || notePics.length > 1
      || (words && (words.length > 1200 || words.split('\n').filter(Boolean).length > 14))) {
      note = makeNote('', x, y, 300, 220, color, { parentId: parentId || null, title });
      note.kind = 'doc';
      // The files of the note always fit: the words make room for them.
      const body = picSections(sectionsFromText(rich), notePics);
      const files = fileLines(noteFiles).slice(0, DOC_SECTIONS_MAX - 1);
      const full = body.length + files.length >= DOC_SECTIONS_MAX || rich.length >= TRILLIUM_WORDS_MAX;
      const whole = (full || isCode(node)) && wholeOf(node, dir, title);
      const head = whole ? [{ id: uid(), kind: 'file', text: whole.name, checked: false, file: whole }] : [];
      body.length = Math.min(body.length, DOC_SECTIONS_MAX - files.length - head.length);
      note.doc = { sections: [...head, ...body, ...files] };
      if (whole) src.whole = whole.name;
      else if (full) cutNotes.push(title);
      note.h = Math.max(220, Math.min(700, (note.doc.sections.length || 1) * 26 + 60));
    } else {
      note = makeNote(words, x, y, 280, words ? 190 : 120, color, { parentId: parentId || null, title });
      if (notePics.length) {
        note.capture = picCapture(notePics[0]);
        note.h = Math.max(note.h, 280);
      }
      if (noteFiles.length) note.attachments = noteFiles.slice(0, ATTACH_MAX).map(picFile);
    }
    note.trillium = src;
    // Keep a mark of the words, so a later update can tell an edited card apart.
    src.stamp = cardStamp(note);
    nodes.push(note);
    return { id: note.id, bottom: y + note.h, right: x + note.w };
  };

  const sizeBefore = JSON.stringify(data).length;
  mark();
  let notebook = data.notebooks.find((item) => item.name === 'Trillium');
  if (!notebook) {
    notebook = { id: uid(), name: 'Trillium', color: '#9c6ade', binderId: null, sections: [{ id: uid(), name: 'Imported', pages: [] }] };
    data.notebooks.push(notebook);
  }
  let section = notebook.sections.find((item) => item.name === 'Imported') || notebook.sections[0];
  if (!section) {
    section = { id: uid(), name: 'Imported', pages: [] };
    notebook.sections.push(section);
  }
  const rootTitle = String(root.title || 'Trillium').trim() || 'Trillium';
  const rootDir = trilliumSafe(root.dirFileName || rootTitle);
  let name = rootTitle;
  const taken = new Set(allPages().map(({ page }) => page.name.toLowerCase()));
  let n = 2;
  while (taken.has(name.toLowerCase())) name = `${rootTitle} (${n++})`;
  // The four branches of the book sit side by side. Each one keeps its own
  // room, so no card hides another on a board or in a group.
  const tops = kidsOf(root);
  let across = 60;
  for (const top of tops) {
    const out = makeCard(top, across, 60, null, 0, rootDir);
    across = out.right + 120;
  }
  // Strings: one for each link or relation between two cards of the book.
  const cardOf = new Map();
  for (const note of nodes) {
    const id = note.trillium && note.trillium.noteId;
    if (id && !cardOf.has(id)) cardOf.set(id, note.id);
  }
  const links = [];
  const tied = new Set();
  for (const item of noteLinks) {
    const from = cardOf.get(item.from);
    const to = cardOf.get(item.to);
    if (!from || !to || from === to || tied.has(from + '>' + to)) continue;
    tied.add(from + '>' + to);
    links.push({
      id: uid(), no: links.length + 1, from, to, two: false, fromAnchor: '', toAnchor: '',
      color: linkStyle.color, weight: linkStyle.weight, pin: linkStyle.pin, pinColor: linkStyle.pinColor || '',
    });
  }
  // Every card of the book carries a mark of its words, a group and a part too.
  // A part of a split note can share the record of its parent, so each card
  // gets its own copy with its own mark. The same mark is the one it loaded
  // with, so a change you make now shows up at the next import, with no reload.
  for (const note of nodes) {
    if (!note.trillium) continue;
    const stamp = cardStamp(note);
    note.trillium = { ...note.trillium, stamp, saved: stamp };
  }

  // A book that is already here: ask, then change its cards in place. Every card
  // keeps its place, and one Ctrl+Z takes the whole update out.
  const rootId = String(root.noteId || '');
  // The page of the same book: by its book id, then by the name it was given.
  const sameBook = () => {
    const pages = allPages().map(({ page: other }) => other);
    const byId = pages.find((other) => {
      if (!rootId) return false;
      if (other.trillium && String(other.trillium.noteId) === rootId) return true;
      return (other.notes || []).some((note) => note.trillium && String(note.trillium.noteId) === rootId);
    });
    if (byId) return byId;
    const base = rootTitle.toLowerCase();
    return pages.find((other) => {
      const named = String(other.name || '').toLowerCase();
      return named === base || named.startsWith(base + ' (');
    }) || null;
  };
  {
    const found = sameBook();
    const hit = found ? { page: found } : null;
    if (hit) {
      const plan = bookUpdatePlan(hit.page, nodes, hit.page.name || rootTitle);
      const todo = plan.rows.filter((row) => row.take).length;
      if (!todo && !plan.edited) {
        undo();
        toast(`“${plan.name}” already holds every card from this export. Nothing changed.`);
        return;
      }
      const answer = await askBookUpdate(plan);
      if (answer === 'cancel') {
        undo();
        toast('The page was left as it was.');
        return;
      }
      if (answer === 'update') {
        const take = new Set([...document.querySelectorAll('#update-list input:checked')].map((box) => String(box.dataset.note || '')));
        if (!hit.page.trillium && rootId) {
          hit.page.trillium = { noteId: rootId, app: 'trillium', version: String(meta.appVersion || ''), title: rootTitle };
        }
        const done = applyBookUpdate(hit.page, nodes, links, take);
        active = { kind: 'page', pageId: hit.page.id };
        lastBoardId = hit.page.id;
        sectionView = null;
        indexStack = [];
        viewParent = null;
        sel = null;
        selected.clear();
        if (!persist()) {
          undo();
          toast('The update is too large to save in this browser.');
          return;
        }
        renderAll();
        fitSoon();
        toast(`“${hit.page.name}” updated: ${done.changed} changed, ${done.added} new, ${done.kept} left as you had them${done.tied ? `, ${done.tied} new strings` : ''}.`);
        return;
      }
    }
  }
  const page = {
    id: uid(), name, notes: nodes, links, ink: [], frames: [],
    trillium: rootId ? { noteId: rootId, app: 'trillium', version: String(meta.appVersion || ''), title: rootTitle } : null,
  };
  section.pages.push(page);
  expanded.add('nb:' + notebook.id);
  expanded.add('sec:' + section.id);
  active = { kind: 'page', pageId: page.id };
  lastBoardId = page.id;
  sectionView = null;
  indexStack = [];
  viewParent = null;
  sel = null;
  selected.clear();
  // The SQL database grows with the browser's own room, so a book is not held
  // to the 5 million letters of the old store.
  const added = JSON.stringify(data).length - sizeBefore;
  const room = storeQuota ? Math.max(0, storeQuota - storeUsed) : 4000000;
  if (added > room || !persist()) {
    undo();
    toast('The import is too large to save in this browser.');
    return;
  }
  renderAll();
  fitSoon();
  measureStore();
  // The work sits in the SQL database, so the message gives the room it takes,
  // not the 5 million letter limit of the old store.
  const held = storeUsed + added;
  const share = storeQuota ? held / storeQuota : 0;
  const fullWords = share >= 0.8
    ? ` This browser is ${Math.round(share * 100)}% full. Export a copy, or delete pages you do not need.`
    : ` This browser holds ${bytesWords(held)} of work.`;
  const picWords = (picsIn ? `, ${picsIn} pictures` : '') + (filesIn ? `, ${filesIn} files` : '')
    + (links.length ? `, ${links.length} strings` : '');
  const leftWords = picsLeft ? ` ${picsLeft} pictures or files were too big to bring.` : '';
  const cutWords = cutNotes.length
    ? ` ${cutNotes.length === 1 ? 'One note was' : cutNotes.length + ' notes were'} too long for a card and came in cut: ${cutNotes.slice(0, 3).join(', ')}.`
    : '';
  toast(`${name}: ${groups} groups, ${nodes.length - groups} cards${picWords}.${leftWords}${cutWords}${fullWords}`);
}

/* --------------------------------------------- trillium (make a zip back) */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// A zip with no squeeze: every file is stored as it is. A zip reader takes it.
function zipOf(files) {
  const encoder = new TextEncoder();
  const body = [];
  const index = [];
  let at = 0;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.bytes || encoder.encode(file.text);
    const crc = crc32(data);
    const head = new Uint8Array(30 + nameBytes.length);
    const hv = new DataView(head.buffer);
    hv.setUint32(0, 0x04034b50, true);
    hv.setUint16(4, 20, true);
    hv.setUint16(6, 0x0800, true);
    hv.setUint16(8, 0, true);
    hv.setUint16(10, 0, true);
    hv.setUint16(12, 0x21, true);
    hv.setUint32(14, crc, true);
    hv.setUint32(18, data.length, true);
    hv.setUint32(22, data.length, true);
    hv.setUint16(26, nameBytes.length, true);
    hv.setUint16(28, 0, true);
    head.set(nameBytes, 30);
    body.push(head, data);
    const item = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(item.buffer);
    cv.setUint32(0, 0x02014b50, true);
    // Made on Unix (3), so a zip tool reads the names as UTF-8.
    cv.setUint16(4, 0x0314, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, at, true);
    item.set(nameBytes, 46);
    index.push(item);
    at += head.length + data.length;
  }
  const indexSize = index.reduce((size, item) => size + item.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, indexSize, true);
  ev.setUint32(16, at, true);
  return new Blob([...body, ...index, end], { type: 'application/zip' });
}

// Words with [words](address) links, as HTML with <a> links.
function linkedHtml(text) {
  const out = [];
  let at = 0;
  for (const hit of String(text).matchAll(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g)) {
    out.push(esc(text.slice(at, hit.index)), '<a href="' + esc(hit[2]) + '">' + esc(hit[1]) + '</a>');
    at = hit.index + hit[0].length;
  }
  out.push(esc(String(text).slice(at)));
  return out.join('');
}

function trilliumHtml(name, words) {
  // A block of code (between two ``` lines) goes out as one <pre> block.
  const lines = [];
  let code = null;
  for (const raw of String(words || '').split('\n')) {
    if (raw.trim() === '```') {
      if (code) lines.push({ pre: code.join('\n') });
      code = code ? null : [];
    } else if (code) code.push(raw.replace(/^\u200b```/, '```'));
    else if (raw.trim()) lines.push(raw.trim());
  }
  if (code) lines.push({ pre: code.join('\n') });
  const body = lines.map((line) => {
    if (typeof line === 'object') return '<pre>' + esc(line.pre) + '</pre>';
    if (line.startsWith('\u200b')) return '<p>' + linkedHtml(line.slice(1)) + '</p>';
    const pic = TRILLIUM_PIC_RE.exec(line);
    if (pic) return '<p><img src="' + esc(encodeURI(pic[1])) + '" alt="' + esc(pic[1]) + '"></p>';
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    if (head) return `<h${head[1].length}>${linkedHtml(head[2])}</h${head[1].length}>`;
    if (/^[-*]\s+/.test(line)) return '<ul><li>' + linkedHtml(line.replace(/^[-*]\s+/, '')) + '</li></ul>';
    return '<p>' + linkedHtml(line) + '</p>';
  }).join('\n');
  return '<html>\n<head>\n<meta charset="utf-8">\n<title data-trilium-title>' + esc(name)
    + '</title>\n</head>\n<body>\n<div class="content">\n<h1 data-trilium-h1>' + esc(name)
    + '</h1>\n<div class="ck-content">\n' + body + '\n</div>\n</div>\n</body>\n</html>\n';
}

// The words of a card as lines. A picture is a picture line; picRef gives the
// file name the picture has in the zip. Any other file goes in the zip as a
// file of the note (picRef keeps it), so its line is not in the words.
function noteWords(note, picRef = () => '') {
  if (!note.doc || !(note.doc.sections || []).length) {
    return String(note.text || '').replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim();
  }
  const out = [];
  let inCode = false;
  for (const line of note.doc.sections) {
    // A run of code lines goes out as one block of code.
    const code = line.kind === 'code';
    if (code !== inCode) out.push('```');
    inCode = code;
    if (code) out.push(String(line.text || ''));
    else if (line.kind === 'file' && line.file) {
      const ref = picRef(line.file);
      if (ref && picMime(ref)) out.push(TRILLIUM_PIC + ref + ']]');
    } else if (line.kind === 'h1' || line.kind === 'h2' || line.kind === 'h3') out.push('## ' + String(line.text || ''));
    else if (line.kind === 'bullet') out.push('- ' + String(line.text || ''));
    else out.push(String(line.text || ''));
  }
  if (inCode) out.push('```');
  return out.join('\n');
}

// Take this page back out as a Trillium zip: the same tree, the same order and
// the same note ids for every card that came from Trillium.
function exportTrillium() {
  const info = activeInfo();
  const notes = info.notes || [];
  if (!notes.length) {
    toast('This board is empty. Nothing to send.');
    return;
  }
  const usedIds = new Set();
  const newId = (note) => {
    let id = note.trillium && /^[A-Za-z0-9]{4,32}$/.test(note.trillium.noteId) ? note.trillium.noteId : '';
    if (!id) {
      const make = () => 'sf' + Math.random().toString(36).slice(2, 9) + Math.random().toString(36).slice(2, 6);
      id = make();
      while (usedIds.has(id)) id = make();
    }
    usedIds.add(id);
    return id;
  };
  const usedNames = new Set();
  const safeName = (title) => {
    const base = trilliumSafe(title).slice(0, 80) || 'Untitled note';
    let name = base;
    let n = 2;
    while (usedNames.has(name.toLowerCase())) name = `${base} ${n++}`;
    usedNames.add(name.toLowerCase());
    return name;
  };
  const files = [];
  const exported = new Map();
  const sortedKids = (parentId) => {
    const kids = notes.filter((note) => (note.parentId || null) === parentId);
    const group = parentId ? notes.find((note) => note.id === parentId) : null;
    const order = (group && group.order) || [];
    return kids.sort((a, b) => {
      const ai = order.indexOf(a.id);
      const bi = order.indexOf(b.id);
      if (ai >= 0 || bi >= 0) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
      return a.y - b.y || a.x - b.x;
    });
  };
  const place = (notesList, parentIdPath, dir) => notesList.map((note, index) => {
    const title = String(note.title || displayTitle(note) || 'Untitled note').trim();
    const folder = safeName(title);
    const id = newId(note);
    const kids = sortedKids(note.id);
    // The parts of a long note go back out as the one note they came from.
    const isSplit = Boolean(note.trillium && note.trillium.split) && kids.length > 0 && kids.every((kid) => kid.kind === 'doc');
    const isGroup = !isSplit && (note.class === 'index' || kids.length > 0);
    const path = [...dir, folder];
    // Each picture goes in the folder of the note, with the note name in
    // front, as Trillium does it. The tree file lists it as an attachment.
    const attachments = [];
    // Any other file of the card goes in the zip too, as a file of the note.
    // The whole-note file is the note itself, so it is not a file of it.
    const picRef = (pic) => {
      if (!pic || !/^data:/.test(pic.data || pic.image || '') || (from.whole && pic.name === from.whole)) return '';
      const type = pic.type || pic.mime || 'application/octet-stream';
      const isPic = /^image\//.test(type);
      let base = trilliumSafe(pic.name || pic.fileName || '') || (isPic ? 'picture' : 'file');
      if (isPic && !picMime(base)) base += '.' + (Object.keys(PIC_MIME).find((ext) => PIC_MIME[ext] === type) || 'png');
      let name = folder + '_' + base;
      for (let n = 1; usedNames.has(name.toLowerCase()); n += 1) name = `${n}_${folder}_${base}`;
      usedNames.add(name.toLowerCase());
      files.push({ name: [...dir, name].join('/'), bytes: dataUrlBytes(pic.data || pic.image) });
      attachments.push({ attachmentId: newId({}), title: pic.name || pic.fileName || base, role: isPic ? 'image' : 'file', mime: type, position: (attachments.length + 1) * 10, dataFileName: name });
      return isPic ? name : '';
    };
    // A long note or a code note keeps its whole file on a file line. That
    // file goes back out as it came in.
    const from = note.trillium || {};
    const wholeLine = !from.whole ? null
      : (note.doc && note.doc.sections.find((line) => line.kind === 'file' && line.file && line.file.name === from.whole))
        || ((note.attachments || []).some((item) => item.name === from.whole)
          ? { file: note.attachments.find((item) => item.name === from.whole) } : null);
    const isCode = from.type === 'code' && !kids.length;
    const docWords = noteWords(note, picRef);
    let words = wholeLine ? '' : docWords;
    if (isSplit) words = kids.map((kid) => noteWords(kid, picRef)).join('\n');
    if (note.capture && note.capture.image) {
      const ref = picRef({ name: note.capture.fileName, type: String(note.capture.image).slice(5).split(/[;,]/)[0], data: note.capture.image });
      if (ref) words = (TRILLIUM_PIC + ref + ']]\n' + words).trim();
    }
    for (const item of cleanAttachments(note.attachments)) {
      const ref = picRef(item);
      if (ref) words = (words + '\n' + TRILLIUM_PIC + ref + ']]').trim();
    }
    let dataFileName = folder + '.html';
    if (isCode) {
      dataFileName = folder + '.txt';
      const code = wholeLine ? dataUrlText(wholeLine.file.data)
        : (note.doc ? note.doc.sections.filter((line) => line.kind === 'code' || line.kind === 'p').map((line) => line.text).join('\n') : String(note.text || ''));
      files.push({ name: [...dir, dataFileName].join('/'), text: code });
    } else if (wholeLine && /html/.test(wholeLine.file.type)) {
      files.push({ name: [...dir, dataFileName].join('/'), text: dataUrlText(wholeLine.file.data) });
    } else {
      if (wholeLine) words = dataUrlText(wholeLine.file.data);
      files.push({ name: [...dir, dataFileName].join('/'), text: trilliumHtml(title, words) });
    }
    const node = {
      isClone: false,
      noteId: id,
      notePath: [...parentIdPath, id],
      title,
      notePosition: (index + 1) * 10,
      prefix: null,
      isExpanded: false,
      type: isGroup ? 'book' : (isCode ? 'code' : 'text'),
      mime: isGroup ? '' : (isCode ? (from.mime || 'text/plain') : 'text/html'),
      attributes: (note.kind === 'doc' || isSplit) && !isGroup
        ? [{ type: 'label', name: 'syncraftKind', value: 'doc', isInheritable: false, position: 10 }]
        : [],
      attachments,
      dataFileName,
      dirFileName: folder,
      children: [],
    };
    if (!isGroup && !isCode) node.format = 'html';
    exported.set(note.id, node);
    if (isSplit) for (const kid of kids) exported.set(kid.id, node);
    node.children = isSplit ? [] : place(kids, node.notePath, path);
    return node;
  });
  const rootTitle = String(info.title || 'Syncraft page').trim();
  const rootFolder = safeName(rootTitle);
  const rootId = 'sfroot' + Math.random().toString(36).slice(2, 8);
  const root = {
    isClone: false,
    noteId: rootId,
    notePath: [rootId],
    title: rootTitle,
    notePosition: 10,
    prefix: null,
    isExpanded: true,
    type: 'book',
    mime: '',
    attributes: [],
    attachments: [],
    children: [],
  };
  root.dirFileName = rootFolder;
  files.push({ name: rootFolder + '/' + rootFolder + '.html', text: trilliumHtml(rootTitle, '') });
  root.children = place(sortedKids(null), [rootId], [rootFolder]);
  // Each string between two cards goes out as a relation of the first note,
  // so the strings come back on the next import.
  let strings = 0;
  for (const link of activeLinks()) {
    const from = exported.get(link.from);
    const to = exported.get(link.to);
    if (!from || !to || from === to) continue;
    const pairs = link.two ? [[from, to], [to, from]] : [[from, to]];
    for (const [a, b] of pairs) {
      if (a.attributes.some((item) => item.type === 'relation' && item.value === b.noteId)) continue;
      a.attributes.push({ type: 'relation', name: 'syncraftString', value: b.noteId, isInheritable: false, position: (a.attributes.length + 1) * 10 });
    }
    strings += 1;
  }
  const meta = { formatVersion: 2, appVersion: '0.106.0', files: [root] };
  const blob = zipOf([{ name: '!!!meta.json', text: JSON.stringify(meta, null, '\t') }, ...files]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (trilliumSafe(rootTitle).slice(0, 60) || 'syncraft-page') + '.zip';
  a.click();
  URL.revokeObjectURL(url);
  toast(`Sent ${notes.length} cards${strings ? ` and ${strings} strings` : ''} to a Trillium zip.`);
}

/* -------------------------------------------------------------- properties */

function propsColor(value) {
  if (typeof value !== 'string') return '#8a8375';
  if (COLOR_HEX_RE.test(value)) return value;
  return NOTE_HEX[value] || '#8a8375';
}

function noteKindLabel(note) {
  if (note.class === 'index') return 'Group';
  if (note.loose) return 'Loose idea';
  if (note.capture) return 'Capture';
  if (note.doc) return 'Document';
  if (note.list) return 'List';
  if (note.excerpt) return 'Pinned line';
  return 'Idea';
}

function noteKeywordsOf(note, limit = 8) {
  const text = [note.title, note.text, note.info].filter(Boolean).join(' ').toLowerCase();
  const out = [];
  for (const word of text.match(/[a-z][a-z'-]{3,}/g) || []) {
    if (KEYWORD_STOP.has(word) || out.includes(word)) continue;
    out.push(word);
    if (out.length >= limit) break;
  }
  return out;
}

function propRow(label, value) {
  return `<div class="prop-row"><span class="prop-label">${esc(label)}</span><span class="prop-value">${value}</span></div>`;
}

function propNoteLink(note) {
  if (!note) return '<span class="prop-quiet">Missing card</span>';
  return `<button type="button" class="prop-link" data-prop-note="${esc(note.id)}">${esc(displayTitle(note))}</button>`;
}

function propStringRow(link, id) {
  const other = findActiveNote(link.from === id ? link.to : link.from);
  const arrow = link.from === id ? '→' : '←';
  return `<button type="button" class="prop-link" data-prop-link="${esc(link.id)}">${arrow} ${esc(other ? displayTitle(other) : 'Missing card')}${link.no ? ' · #' + link.no : ''}</button>`;
}

// A part of the card, with the place where it changes and a button that goes
// there. A card can hold a title, words, document lines, list rows, a picture,
// files, a chart and ink, and each one changes in its own place.
function propPart(note, name, where, part, extra = '') {
  return `<div class="prop-row prop-part"><span class="prop-label">${esc(name)}</span>`
    + `<span class="prop-value">${esc(where)}${extra}</span>`
    + `<button type="button" class="prop-jump" data-prop-card="${esc(note.id)}" data-prop-edit="${esc(part)}">Change</button></div>`;
}

function propCardParts(note) {
  const parts = [propPart(note, 'Title', 'Card window · Text tab', 'title')];
  if (String(note.text || '').replace(/<[^>]*>/g, '').trim()) parts.push(propPart(note, 'Words', 'Card window · Text tab', 'text'));
  if (note.doc && (note.doc.sections || []).length) {
    const lines = note.doc.sections.slice(0, 8).map((line) => `<button type="button" class="prop-link" data-prop-card="${esc(note.id)}" data-prop-line="${esc(line.id)}">`
      + `<span class="prop-line-kind">${esc(String(line.kind || 'text').slice(0, 6))}</span> ${esc(String(line.text || line.title || '').trim().slice(0, 60) || '(an empty line)')}</button>`).join('');
    parts.push(propPart(note, 'Document lines', 'On the board · a click on a line', 'doc'));
    if (lines) parts.push(`<div class="prop-lines">${lines}${note.doc.sections.length > 8 ? '<span class="prop-quiet">and ' + (note.doc.sections.length - 8) + ' more</span>' : ''}</div>`);
  }
  if (note.list) parts.push(propPart(note, 'List rows', 'On the board · double-click a row', 'list'));
  if (cleanTodos(note.todos).length) parts.push(propPart(note, 'To-dos', 'Card window · Text tab', 'text'));
  if (note.capture && note.capture.image) parts.push(propPart(note, 'Picture', 'Card window · Picture tab', 'picture'));
  if (cleanAttachments(note.attachments).length) parts.push(propPart(note, 'Files', 'Card window · Files tab', 'files'));
  if (note.chart) parts.push(propPart(note, 'Chart', 'Card window · Chart tab', 'chart'));
  if ((note.ink || []).length) parts.push(propPart(note, 'Ink', 'Card window · Ink tab', 'ink'));
  return '<div class="prop-list-head">What this card holds · and where to change it</div>' + parts.join('');
}

// The order of a group, as Properties shows it: the list in its place, and the
// two buttons that change it. Only a press changes the list.
function propOrderBlock(group) {
  const kids = groupOrderRows(group);
  const kept = Array.isArray(group.order);
  const head = '<div class="prop-list-head">Order inside this group · '
    + (kept ? 'from your list' : 'from the place of the cards') + '</div>';
  const rows = kids.map((id, index) => {
    const note = findActiveNote(id);
    if (!note) return '';
    return `<div class="prop-order-row"><span class="prop-order-num">${index + 1}</span>`
      + `<button type="button" class="prop-link" data-prop-note="${esc(id)}">${esc(displayTitle(note))}</button></div>`;
  }).join('');
  const body = kids.length
    ? `<div class="prop-order">${rows}</div>`
    : '<p class="prop-quiet">This group holds no cards yet.</p>';
  return head + body + '<div class="prop-order-acts">'
    + `<button type="button" class="prop-jump" data-prop-order="${esc(group.id)}">Change the order</button>`
    + `<button type="button" class="prop-jump" data-prop-put="${esc(group.id)}">Put cards in</button>`
    + '</div>';
}

// A card in a group that keeps a list can see its place in that list.
function propPlaceRow(note, holder) {
  if (!holder || !Array.isArray(holder.order)) return '';
  const list = groupOrderRows(holder);
  const at = list.indexOf(note.id);
  if (at < 0) return '';
  return `<div class="prop-row"><span class="prop-label">Place in group</span>`
    + `<span class="prop-value">Number ${at + 1} of ${list.length} · ${propNoteLink(holder)}</span>`
    + `<button type="button" class="prop-jump" data-prop-order="${esc(holder.id)}">Order</button></div>`;
}

function formatStamp(value) {
  const at = new Date(value || '');
  if (!Number.isFinite(at.getTime())) return 'Not recorded';
  return at.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function historyActionWords(action) {
  return ({ created: 'Added', updated: 'Changed', moved: 'Moved', resized: 'Resized', deleted: 'Deleted', restored: 'Restored', reverted: 'Reverted' })[action] || 'Changed';
}

// The dates and change log of one object. Each saved copy has a button that
// puts the object back the way it was at that time.
function propHistoryBlock(obj, kind) {
  const events = Array.isArray(obj.history) ? obj.history.slice().reverse() : [];
  const head = `<div class="prop-list-head"><span>History</span><span>${events.length ? events.length + (events.length === 1 ? ' entry' : ' entries') : 'New'}</span></div>`;
  if (!events.length) return head + '<p class="prop-quiet">No changes recorded yet.</p>';
  const rows = events.map((event) => {
    const what = historyActionWords(event.action) + (event.label ? ' · ' + event.label : '');
    const revert = event.snapshot && (kind === 'note' || kind === 'link')
      ? `<button type="button" class="prop-jump" data-prop-revert="${esc(event.id)}" data-prop-kind="${esc(kind)}" data-prop-target="${esc(obj.id)}">Restore this version</button>`
      : '';
    return `<div class="prop-event"><span class="prop-when">${esc(formatStamp(event.at))}</span><span class="prop-event-what">${esc(what)}</span>${revert}</div>`;
  }).join('');
  return head + `<div class="prop-events">${rows}</div>`;
}

// The cards and strings a board lost. Each one can go back on the board.
function propDeletedBlock(board) {
  const entries = Array.isArray(board && board.deleted) ? board.deleted.slice().reverse() : [];
  const head = `<div class="prop-list-head"><span>Deleted</span><span>${entries.length ? entries.length + (entries.length === 1 ? ' item' : ' items') : 'Empty'}</span></div>`;
  if (!entries.length) return head + '<p class="prop-quiet">No deleted cards or strings.</p>';
  const rows = entries.map((entry) => {
    const what = entry.kind === 'card' ? (entry.item && entry.item.class === 'index' ? 'Group' : 'Card') : 'String';
    const detail = entry.kind === 'string'
      ? `${entry.fromLabel || '?'} → ${entry.toLabel || '?'}`
      : entry.label || '';
    const changes = entry.kind === 'card' && entry.item && Array.isArray(entry.item.history) && entry.item.history.length
      ? ` · ${entry.item.history.length} change${entry.item.history.length === 1 ? '' : 's'}`
      : '';
    const history = entry.item && Array.isArray(entry.item.history) && entry.item.history.length
      ? `<button type="button" class="prop-jump" data-prop-deleted-view="${esc(entry.id)}">History</button>`
      : '';
    return `<div class="prop-event prop-deleted"><span class="prop-when">${esc(formatStamp(entry.at))}</span><span class="prop-event-what"><b>${esc(what)}</b> · ${esc(detail)}${esc(changes)}</span>${history}<button type="button" class="prop-jump" data-prop-undelete="${esc(entry.id)}">Put back</button></div>`;
  }).join('');
  return head + `<div class="prop-events">${rows}</div>`;
}

// The details of one deleted item, with its old history and a Put back button.
function propsDeletedEntry(boardId, entryId) {
  const board = boardForId(boardId);
  const entry = board && Array.isArray(board.deleted) ? board.deleted.find((item) => item.id === entryId) : null;
  if (!entry) return;
  const item = entry.item || {};
  const back = '<button type="button" class="prop-back" data-prop-back>← All objects</button>';
  const put = `<div class="prop-order-acts"><button type="button" class="prop-jump" data-prop-undelete="${esc(entry.id)}">Put back</button></div>`;
  const rows = [];
  if (entry.kind === 'card') {
    rows.push(propRow('Title', esc(truncateTitle(item.title || contentTitle(item)) || 'Untitled card')));
    rows.push(propRow('Kind', esc(item.class === 'index' ? 'Group' : 'Card')));
    rows.push(propRow('Created', esc(formatStamp(item.createdAt))));
    rows.push(propRow('Modified', esc(formatStamp(item.updatedAt))));
    if (entry.links && entry.links.length) rows.push(propRow('Strings', entry.links.length + (entry.links.length === 1 ? ' string' : ' strings')));
  } else {
    rows.push(propRow('String', esc('#' + (item.no || '?')) + ' · ' + esc(entry.fromLabel || '?') + ' → ' + esc(entry.toLabel || '?')));
    rows.push(propRow('Created', esc(formatStamp(item.createdAt))));
    rows.push(propRow('Modified', esc(formatStamp(item.updatedAt))));
  }
  const history = propHistoryBlock(item, 'deleted');
  propsShell('Deleted ' + (entry.kind === 'card' ? 'card' : 'string'), 'Deleted ' + formatStamp(entry.at) + '. ' + (entry.label || ''), back + put + rows.filter(Boolean).join('') + history);
}

// One deleted shelf, binder, folder or board: what it holds and its old history.
function propsOrgDeletedEntry(entryId) {
  const entry = Array.isArray(data.deleted) ? data.deleted.find((item) => item.id === entryId) : null;
  if (!entry || !entry.item) return;
  const item = entry.item;
  const what = ORG_DELETE_NAME[entry.kind] || 'Item';
  const close = '<button type="button" class="prop-back" data-prop-close>← Close</button>';
  const put = `<div class="prop-order-acts"><button type="button" class="prop-jump" data-org-undelete="${esc(entry.id)}">Put back</button></div>`;
  const countCards = (pages) => pages.reduce((sum, page) => sum + (page.notes || []).length, 0);
  const rows = [];
  rows.push(propRow('Name', esc(truncateTitle(item.name) || 'Untitled')));
  rows.push(propRow('Kind', esc(what)));
  rows.push(propRow('Created', esc(formatStamp(item.createdAt))));
  rows.push(propRow('Modified', esc(formatStamp(item.updatedAt))));
  if (entry.kind === 'board') {
    rows.push(propRow('Holds', esc(plural((item.notes || []).length, 'card') + ' · ' + plural((item.links || []).length, 'string'))));
  } else if (entry.kind === 'shelf') {
    const ids = Array.isArray(entry.binderIds) ? entry.binderIds : [];
    const names = ids.map((id) => {
      const nb = data.notebooks.find((n) => n.id === id);
      return nb ? truncateTitle(nb.name) : '';
    }).filter(Boolean);
    rows.push(propRow('Holds', ids.length
      ? esc(plural(ids.length, 'binder')) + (names.length ? ' · ' + esc(names.slice(0, 5).join(', ')) + (names.length > 5 ? ' …' : '') : '')
      : '<span class="prop-quiet">No binder</span>'));
  } else if (entry.kind === 'folder') {
    const pages = item.pages || [];
    rows.push(propRow('Holds', esc(plural(pages.length, 'board') + ' · ' + plural(countCards(pages), 'card'))));
  } else if (entry.kind === 'binder') {
    const sections = item.sections || [];
    const pages = sections.flatMap((section) => section.pages || []);
    rows.push(propRow('Holds', esc(plural(sections.length, 'folder') + ' · ' + plural(pages.length, 'board') + ' · ' + plural(countCards(pages), 'card'))));
  }
  const history = propHistoryBlock(orgHistoryObj(item, what), 'deleted');
  propsShell('Deleted ' + what.toLowerCase(), 'Deleted ' + formatStamp(entry.at) + '. ' + (entry.label || ''), close + put + rows.filter(Boolean).join('') + history);
}

// Old objects may have a born time but no log yet. Show that first row so
// every shelf, binder and folder has a history at a glance.
function orgHistoryObj(item, what) {
  if (Array.isArray(item.history) && item.history.length) return item;
  if (!item.createdAt) return item;
  return { ...item, history: [{ id: 'born-' + item.id, at: item.createdAt, action: 'created', label: what }] };
}

function orgPlaceText(kind, item) {
  if (kind === 'shelf') {
    const at = data.binders.findIndex((b) => b.id === item.id);
    return at >= 0 ? `Top of the library · shelf ${at + 1} of ${data.binders.length}` : 'Top of the library';
  }
  if (kind === 'binder') {
    const owner = item.binderId ? data.binders.find((b) => b.id === item.binderId) : null;
    return owner ? `On shelf “${owner.name}”` : 'Loose binder · no shelf';
  }
  if (kind === 'folder') {
    const nb = data.notebooks.find((n) => (n.sections || []).some((s) => s.id === item.id));
    if (!nb) return '';
    const shelf = nb.binderId ? data.binders.find((b) => b.id === nb.binderId) : null;
    return [shelf ? 'shelf “' + shelf.name + '”' : '', 'binder “' + nb.name + '”'].filter(Boolean).join(' › ');
  }
  return '';
}

function orgHolds(kind, item) {
  const countCards = (pages) => pages.reduce((sum, page) => sum + (page.notes || []).length, 0);
  if (kind === 'shelf') {
    const binders = data.notebooks.filter((nb) => nb.binderId === item.id);
    const folders = binders.reduce((sum, nb) => sum + (nb.sections || []).length, 0);
    const pages = binders.flatMap((nb) => (nb.sections || []).flatMap((sec) => sec.pages || []));
    return {
      summary: plural(binders.length, 'binder') + ' · ' + plural(folders, 'folder') + ' · ' + plural(pages.length, 'board') + ' · ' + plural(countCards(pages), 'card'),
      empty: 'No binder on this shelf yet.',
      items: binders.map((nb) => {
        const list = (nb.sections || []).flatMap((sec) => sec.pages || []);
        return {
          open: 'binder', id: nb.id, name: nb.name,
          meta: plural((nb.sections || []).length, 'folder') + ' · ' + plural(list.length, 'board'),
        };
      }),
    };
  }
  if (kind === 'binder') {
    const folders = item.sections || [];
    const pages = folders.flatMap((sec) => sec.pages || []);
    return {
      summary: plural(folders.length, 'folder') + ' · ' + plural(pages.length, 'board') + ' · ' + plural(countCards(pages), 'card'),
      empty: 'No folder in this binder yet.',
      items: folders.map((sec) => ({
        open: 'folder', id: sec.id, name: sec.name,
        meta: plural((sec.pages || []).length, 'board'),
      })),
    };
  }
  if (kind === 'folder') {
    const pages = item.pages || [];
    const depthOf = (page) => {
      let depth = 0;
      let parent = page.parentId || null;
      const seen = new Set([page.id]);
      while (parent && !seen.has(parent) && depth < 6) {
        seen.add(parent);
        const holder = pages.find((p) => p.id === parent);
        if (!holder) break;
        depth += 1;
        parent = holder.parentId || null;
      }
      return depth;
    };
    return {
      summary: plural(pages.length, 'board') + ' · ' + plural(countCards(pages), 'card'),
      empty: 'No board in this folder yet.',
      items: pages.map((page) => {
        const depth = depthOf(page);
        return {
          board: true, id: page.id, name: (depth ? '↳ '.repeat(depth) : '') + page.name,
          meta: plural((page.notes || []).length, 'card') + ' · ' + plural((page.links || []).length, 'string'),
        };
      }),
    };
  }
  return { summary: '', empty: '', items: [] };
}

function propOrgColourRow(kind, item) {
  if (kind !== 'shelf' && kind !== 'binder') return '';
  const fallback = kind === 'shelf' ? '#ffd166' : '#6fb3ff';
  const now = item.color || fallback;
  const swatches = COLORS.map((name) => {
    const hex = NOTE_HEX[name] || fallback;
    return `<button type="button" class="prop-swatch${hex === now ? ' on' : ''}" data-prop-org-color="${hex}" data-prop-org-kind="${kind}" data-prop-org-id="${esc(item.id)}" title="${name}" aria-label="${name}" style="--c:${hex}"></button>`;
  }).join('');
  return propRow('Colour', `<span class="prop-dot" style="background:${propsColor(now)}"></span><code>${esc(now)}</code><span class="prop-swatches">${swatches}</span>`);
}

// Properties of one shelf, binder or folder: its name, colour or note, its
// dates and history, and a clickable list of what it holds.
function propsOrg(kind, id) {
  const item = orgEntity(kind, id);
  if (!item) return;
  const what = ORG_DELETE_NAME[kind] || 'Item';
  const close = '<button type="button" class="prop-back" data-prop-close>← Close</button>';
  const holds = orgHolds(kind, item);
  const rows = [
    propRow('Name', esc(truncateTitle(item.name) || 'Untitled')),
    propRow('Kind', esc(what)),
    propOrgColourRow(kind, item),
    kind === 'shelf'
      ? propRow('Note', `${item.note ? esc(item.note) : '<span class="prop-quiet">No note</span>'} <button type="button" class="prop-jump" data-prop-org-note="${esc(item.id)}">${item.note ? 'Change' : 'Add note'}</button>`)
      : '',
    propRow('Created', esc(formatStamp(item.createdAt))),
    propRow('Modified', esc(formatStamp(item.updatedAt))),
    propRow('Place', esc(orgPlaceText(kind, item))),
    propRow('Holds', esc(holds.summary)),
    propRow('Id', `<code>${shortCode(item.id)}</code> · ${esc(item.id)}`),
  ].filter(Boolean).join('');
  const list = holds.items.map((row, index) => `
    <button type="button" class="prop-item" ${row.board ? `data-prop-board-open="${esc(row.id)}"` : `data-prop-org-open="${row.open}" data-prop-org-id="${esc(row.id)}"`}>
      <span class="prop-num">${index + 1}</span>
      <span class="prop-name">${esc(truncateTitle(row.name))}</span>
      <span class="prop-meta">${esc(row.meta)}</span>
    </button>`).join('');
  const contents = `<div class="prop-list-head"><span>Contents</span><span>${holds.items.length}</span></div>`
    + (list ? `<div class="prop-list">${list}</div>` : `<p class="prop-quiet">${esc(holds.empty)}</p>`);
  const history = propHistoryBlock(orgHistoryObj(item, what), 'org');
  propsShell(truncateTitle(item.name) || what, `${what} · what it holds, and its history.`, close + rows + contents + history);
}

function propsShell(title, sub, body) {
  const dialog = $('props-dialog');
  if (!dialog) return;
  $('props-title').textContent = title;
  $('props-sub').textContent = sub;
  $('props-body').innerHTML = body;
  if (!dialog.open) dialog.showModal();
  $('props-body').scrollTop = 0;
}

function openProperties(target) {
  const kind = target && target.kind;
  if (kind === 'note') propsNote(target.id);
  else if (kind === 'link') propsLink(target.id);
  else if (kind === 'ink') propsInk(target.index);
  else if (kind === 'shelf' || kind === 'binder' || kind === 'folder') propsOrg(kind, target.id);
  else {
    if (target && target.id && target.id !== 'inbox' && findPage(target.id)
      && (active.kind !== 'page' || active.pageId !== target.id)) selectPage(target.id);
    propsBoard();
  }
}

function propsNote(id) {
  const note = findActiveNote(id);
  if (!note) return;
  const notes = activeInfo().notes;
  const mine = activeLinks().filter((link) => link.from === id || link.to === id);
  const holder = note.parentId ? notes.find((item) => item.id === note.parentId) : null;
  const kids = notes.filter((item) => item.parentId === id);
  const tags = cleanTags(note.tags);
  const words = noteKeywordsOf(note);
  const todos = cleanTodos(note.todos);
  const done = todos.filter((task) => task.done).length;
  const back = '<button type="button" class="prop-back" data-prop-back>← All objects</button>';
  const rows = [
    propRow('Kind', esc(noteKindLabel(note))),
    propRow('Number', '#' + (Number(note.num) || 0)),
    propRow('Created', esc(formatStamp(note.createdAt))),
    propRow('Modified', esc(formatStamp(note.updatedAt))),
    propRow('Stage', esc(STAGE_LABEL[note.stage] || 'Idea')),
    propRow('Colour', `<span class="prop-dot" style="background:${propsColor(note.color)}"></span> ${esc(note.color || '')}`),
    propRow('Place', `x ${Math.round(note.x)} · y ${Math.round(note.y)} · ${Math.round(note.w)} × ${Math.round(note.h)}`),
    propRow('Sits in', holder ? propNoteLink(holder) : '<span class="prop-quiet">Top of the board</span>'),
    kids.length ? propRow('Holds', kids.length + (kids.length === 1 ? ' card' : ' cards')) : '',
    propRow('Tags', tags.length
      ? tags.map((tag) => `<span class="prop-chip${tag.startsWith('!') ? ' special' : ''}">${esc(tagLabel(tag))}</span>`).join(' ')
      : '<span class="prop-quiet">No tags</span>'),
    propRow('Keywords', words.length
      ? words.map((word) => `<span class="prop-chip">${esc(word)}</span>`).join(' ')
      : '<span class="prop-quiet">No words</span>'),
    todos.length ? propRow('To-dos', done + ' of ' + todos.length + ' done') : '',
    propRow('Text', noteTextPreview(note)),
    note.doc ? propRow('Document', (note.doc.sections || []).length + ' lines') : '',
    note.excerpt ? propRow('Pinned from', esc((note.excerpt.headingPath || 'a document') + ' · ' + String(note.excerpt.quoteText || '').slice(0, 60))) : '',
    propRow('Strings', mine.length ? mine.map((link) => propStringRow(link, id)).join('') : '<span class="prop-quiet">No strings</span>'),
    note.info ? propRow('Info', esc(note.info)) : '',
    propRow('Board', `${esc(activeInfo().title)} · <code>${shortCode(active.id === 'inbox' ? 'inbox' : active.pageId)}</code>`),
    note.trillium ? propRow('Trillium', `<span class="prop-quiet">${esc((note.trillium.path || []).join(' / ') || note.trillium.title)}</span> · <code>${esc(note.trillium.noteId)}</code>`) : '',
    propRow('Id', `<code>${shortCode(note.id)}</code> · ${esc(note.id)}`),
  ].filter(Boolean).join('');
  const orderPart = note.class === 'index' ? propOrderBlock(note) : propPlaceRow(note, holder);
  propsShell(displayTitle(note), 'This card, what it holds, and where to change each part.', back + propCardParts(note) + orderPart + propHistoryBlock(note, 'note') + rows);
}

function propsLink(id) {
  const link = activeLinks().find((item) => item.id === id);
  if (!link) return;
  const from = findActiveNote(link.from);
  const to = findActiveNote(link.to);
  const back = '<button type="button" class="prop-back" data-prop-back>← All objects</button>';
  const rows = [
    propRow('Number', '#' + (Number(link.no) || 0)),
    propRow('Created', esc(formatStamp(link.createdAt))),
    propRow('Modified', esc(formatStamp(link.updatedAt))),
    propRow('From', propNoteLink(from)),
    propRow('To', propNoteLink(to)),
    propRow('Direction', link.two ? 'Two-way' : 'One-way'),
    propRow('Colour', `<span class="prop-dot" style="background:${propsColor(link.color)}"></span> ${esc(link.color || '')}`),
    propRow('Weight', (Number(link.w) || 1) + ' px'),
    propRow('Pin', esc((LINK_PINS.find((item) => item.key === normalizePin(link.pin)) || {}).name || 'Little pin')),
    propRow('Id', `<code>${esc(link.id)}</code>`),
  ].join('');
  propsShell('String #' + (Number(link.no) || 0), 'One string between two cards.', back + propHistoryBlock(link, 'link') + rows);
}

function propsBoard() {
  const info = activeInfo();
  const board = activeBoard();
  const notes = activeInfo().notes;
  const cards = notes.filter((note) => note.class === 'note');
  const groups = notes.filter((note) => note.class === 'index');
  const links = activeLinks();
  const tags = tagTally();
  const words = wordTally();
  const path = String(info.crumb || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const list = notes.map((note) => {
    const tagText = cleanTags(note.tags).map(tagLabel).join(' ');
    const wordText = noteKeywordsOf(note, 3).join(' ');
    return `<button type="button" class="prop-item" data-prop-note="${esc(note.id)}">
      <span class="prop-num">${Number(note.num) ? '#' + note.num : ''}</span>
      <span class="prop-name">${esc(displayTitle(note))}</span>
      <span class="prop-meta">${esc([noteKindLabel(note), tagText, wordText].filter(Boolean).join(' · '))}</span>
    </button>`;
  }).join('');
  const rows = [
    propRow('Board', esc(info.title)),
    propRow('Created', esc(formatStamp(board && board.createdAt))),
    propRow('Modified', esc(formatStamp(board && board.updatedAt))),
    propRow('Board ID', active.kind === 'page' ? `<code>${shortCode(active.pageId)}</code> · ${esc(active.pageId)}` : '<span class="prop-quiet">Inbox</span>'),
    propRow('Place', esc(path || 'Inbox')),
    propRow('Holds', cards.length + ' ideas · ' + groups.length + (groups.length === 1 ? ' group' : ' groups') + ' · ' + links.length + (links.length === 1 ? ' string' : ' strings')),
    propRow('Tags', tags.length
      ? tags.map(({ tag, count }) => `<span class="prop-chip${tag.startsWith('!') ? ' special' : ''}">${esc(tagLabel(tag))} ${count}</span>`).join(' ')
      : '<span class="prop-quiet">No tags</span>'),
    propRow('Keywords', words.length
      ? words.slice(0, 12).map(([word, count]) => `<span class="prop-chip">${esc(word)} ${count}</span>`).join(' ')
      : '<span class="prop-quiet">No words</span>'),
  ].join('');
  const head = `<div class="prop-list-head"><span>Object</span><span>${notes.length} on this board</span></div>`;
  propsShell('Properties', 'Every object on this board.', rows + propDeletedBlock(board) + propHistoryBlock(board, 'board') + head + `<div class="prop-list">${list || '<span class="prop-quiet">No objects.</span>'}</div>`);
}

function copyObject(value) {
  return JSON.parse(JSON.stringify(value));
}

function applyObjectSnapshot(target, snapshot) {
  const keep = { id: target.id, createdAt: target.createdAt, updatedAt: target.updatedAt, history: target.history };
  for (const key of Object.keys(target)) {
    if (key === 'id' || key === 'createdAt' || key === 'updatedAt' || key === 'history') continue;
    delete target[key];
  }
  for (const [key, value] of Object.entries(snapshot || {})) {
    if (key === 'id' || key === 'createdAt' || key === 'updatedAt' || key === 'history') continue;
    target[key] = copyObject(value);
  }
  target.id = keep.id;
  target.createdAt = keep.createdAt;
  target.updatedAt = keep.updatedAt;
  target.history = keep.history;
}

function revertNoteVersion(noteId, eventId) {
  const note = findActiveNote(noteId);
  if (!note) return;
  const event = (note.history || []).find((item) => item.id === eventId);
  if (!event || !event.snapshot) {
    toast('No saved copy for this change.');
    return;
  }
  mark('Version from ' + formatStamp(event.at), 'reverted');
  applyObjectSnapshot(note, event.snapshot);
  persist();
  renderAll();
  if ($('props-dialog')?.open) propsNote(note.id);
  toast('Card restored to the version from ' + formatStamp(event.at) + '.');
}

function revertLinkVersion(linkId, eventId) {
  const link = activeLinks().find((item) => item.id === linkId);
  if (!link) return;
  const event = (link.history || []).find((item) => item.id === eventId);
  if (!event || !event.snapshot) {
    toast('No saved copy for this change.');
    return;
  }
  const snap = event.snapshot;
  if (!findActiveNote(snap.from) || !findActiveNote(snap.to)) {
    toast('That version needs both cards on this board.');
    return;
  }
  if (activeLinks().some((item) => item.id !== link.id && item.from === snap.from && item.to === snap.to)) {
    toast('That string is already on this board.');
    return;
  }
  mark('Version from ' + formatStamp(event.at), 'reverted');
  applyObjectSnapshot(link, snap);
  persist();
  renderAll();
  if ($('props-dialog')?.open) propsLink(link.id);
  toast('String restored to the version from ' + formatStamp(event.at) + '.');
}

function restoreDeletedItem(boardId, entryId) {
  const board = boardForId(boardId);
  if (!board || !Array.isArray(board.deleted)) return;
  const at = board.deleted.findIndex((item) => item.id === entryId);
  if (at < 0) return;
  const entry = board.deleted[at];
  if (entry.kind === 'card' && entry.item) {
    if (!Array.isArray(board.notes)) board.notes = [];
    if (board.notes.some((note) => note.id === entry.item.id)) {
      toast('That card is already on this board.');
      return;
    }
    const copy = copyObject(entry.item);
    mark('Put back ' + (truncateTitle(copy.title) || 'card'), 'restored');
    if (copy.parentId && !board.notes.some((note) => note.id === copy.parentId)) copy.parentId = null;
    if (copy.frameGroup && !board.notes.some((note) => note.id === copy.frameGroup)) copy.frameGroup = null;
    board.notes.push(copy);
    let restoredLinks = 0;
    if (!Array.isArray(board.links)) board.links = [];
    const ids = new Set(board.notes.map((note) => note.id));
    const linkIds = new Set(board.links.map((link) => link.id));
    const pairs = new Set(board.links.map((link) => link.from + '>' + link.to));
    let nextNo = board.links.reduce((max, link) => Math.max(max, Number(link.no) || 0), 0);
    for (const raw of entry.links || []) {
      if (!raw || !ids.has(raw.from) || !ids.has(raw.to) || raw.from === raw.to) continue;
      if (linkIds.has(raw.id) || pairs.has(raw.from + '>' + raw.to)) continue;
      const link = copyObject(raw);
      const taken = new Set(board.links.map((item) => Number(item.no) || 0));
      if (!link.no || taken.has(Number(link.no))) {
        nextNo += 1;
        link.no = nextNo;
      }
      board.links.push(link);
      linkIds.add(link.id);
      pairs.add(link.from + '>' + link.to);
      restoredLinks += 1;
    }
    board.deleted.splice(at, 1);
    if (board === activeBoard()) {
      sel = copy.id;
      selected = new Set([copy.id]);
    }
    persist();
    renderAll();
    if ($('props-dialog')?.open) propsBoard();
    toast('Card put back.' + (restoredLinks ? ' ' + restoredLinks + ' string' + (restoredLinks === 1 ? '' : 's') + ' put back too.' : ''));
    return;
  }
  if (entry.kind === 'string' && entry.item) {
    const item = entry.item;
    if (!Array.isArray(board.links)) board.links = [];
    const ids = new Set((board.notes || []).map((note) => note.id));
    if (!ids.has(item.from) || !ids.has(item.to)) {
      toast('Put its cards back first.');
      return;
    }
    if (board.links.some((link) => link.id === item.id || (link.from === item.from && link.to === item.to))) {
      board.deleted.splice(at, 1);
      persist();
      renderAll();
      if ($('props-dialog')?.open) propsBoard();
      toast('That string is already on this board.');
      return;
    }
    mark('Put back string' + (item.no ? ' #' + item.no : ''), 'restored');
    const copy = copyObject(item);
    const taken = new Set(board.links.map((link) => Number(link.no) || 0));
    if (!copy.no || taken.has(Number(copy.no))) copy.no = board.links.reduce((max, link) => Math.max(max, Number(link.no) || 0), 0) + 1;
    board.links.push(copy);
    board.deleted.splice(at, 1);
    persist();
    renderAll();
    if ($('props-dialog')?.open) propsBoard();
    toast('String put back.');
  }
}

const propsDialogEl = $('props-dialog');
propsDialogEl?.addEventListener('click', (event) => {
  if (event.target.closest('[data-prop-back]')) {
    propsBoard();
    return;
  }
  if (event.target.closest('[data-prop-close]')) {
    propsDialogEl.close();
    return;
  }
  const orgColor = event.target.closest('[data-prop-org-color]');
  if (orgColor) {
    setOrgColour(orgColor.dataset.propOrgKind, orgColor.dataset.propOrgId, orgColor.dataset.propOrgColor);
    return;
  }
  const orgNote = event.target.closest('[data-prop-org-note]');
  if (orgNote) {
    noteShelf(orgNote.dataset.propOrgNote);
    return;
  }
  const orgOpen = event.target.closest('[data-prop-org-open]');
  if (orgOpen) {
    propsOrg(orgOpen.dataset.propOrgOpen, orgOpen.dataset.propOrgId);
    return;
  }
  const boardOpen = event.target.closest('[data-prop-board-open]');
  if (boardOpen) {
    const id = boardOpen.dataset.propBoardOpen;
    propsDialogEl.close();
    if (findPage(id)) selectPage(id);
    return;
  }
  const orgPut = event.target.closest('[data-org-undelete]');
  if (orgPut) {
    // Keep the dialog open when Put back cannot run yet, so the next click
    // still has its button after the missing binder, folder or parent is back.
    if (restoreOrgDeleted(orgPut.dataset.orgUndelete)) propsDialogEl.close();
    return;
  }
  const revertBtn = event.target.closest('[data-prop-revert]');
  if (revertBtn) {
    if (revertBtn.dataset.propKind === 'note') revertNoteVersion(revertBtn.dataset.propTarget, revertBtn.dataset.propRevert);
    else revertLinkVersion(revertBtn.dataset.propTarget, revertBtn.dataset.propRevert);
    return;
  }
  const deletedView = event.target.closest('[data-prop-deleted-view]');
  if (deletedView) {
    if (activeBoard()) propsDeletedEntry(active.kind === 'page' ? active.pageId : 'inbox', deletedView.dataset.propDeletedView);
    return;
  }
  const undeleteBtn = event.target.closest('[data-prop-undelete]');
  if (undeleteBtn) {
    const board = activeBoard();
    if (board) restoreDeletedItem(active.kind === 'page' ? active.pageId : 'inbox', undeleteBtn.dataset.propUndelete);
    return;
  }
  const noteBtn = event.target.closest('[data-prop-note]');
  if (noteBtn) {
    propsNote(noteBtn.dataset.propNote);
    return;
  }
  const lineBtn = event.target.closest('[data-prop-line]');
  if (lineBtn) {
    const cardId = lineBtn.dataset.propCard;
    $('props-dialog')?.close();
    requestAnimationFrame(() => openDocLineOnBoard(cardId, lineBtn.dataset.propLine));
    return;
  }
  const jumpBtn = event.target.closest('[data-prop-edit]');
  if (jumpBtn) {
    openPartFromProps(jumpBtn.dataset.propCard, jumpBtn.dataset.propEdit);
    return;
  }
  const orderBtn = event.target.closest('[data-prop-order]');
  if (orderBtn) {
    const groupId = orderBtn.dataset.propOrder;
    $('props-dialog')?.close();
    requestAnimationFrame(() => openGroupOrder(groupId));
    return;
  }
  const putBtn = event.target.closest('[data-prop-put]');
  if (putBtn) {
    openPutInGroup(putBtn.dataset.propPut);
    return;
  }
  const linkBtn = event.target.closest('[data-prop-link]');
  if (linkBtn) propsLink(linkBtn.dataset.propLink);
});

/* ------------------------------------------------------------ agent bridge */

// A clean read and write contract for another tool. It reads the app state,
// not the page, so a tool never has to scrape the DOM. The same JSON comes from
// window.__SYNCRAFT__, the ⋯ menu and the ?export=state URL.
const AGENT_VERSION = 1;

function agentCard(note) {
  return {
    id: note.id,
    class: note.class,
    kind: note.kind || 'note',
    title: displayTitle(note),
    text: String(note.text || ''),
    subcategory: note.subcategory || 'General',
    info: note.info || '',
    stage: note.stage || 'idea',
    color: note.color,
    x: note.x,
    y: note.y,
    w: note.w,
    h: note.h,
    parentId: note.parentId || null,
    num: Number(note.num) || 0,
    tags: cleanTags(note.tags),
    todos: cleanTodos(note.todos),
    loose: note.loose || null,
    rested: Boolean(note.restedAt),
    createdAt: note.createdAt || null,
    updatedAt: note.updatedAt || null,
    history: Array.isArray(note.history) ? JSON.parse(JSON.stringify(note.history)) : [],
  };
}

function agentTreeRows() {
  const page = activePage();
  const { rows } = finalTree(activeNotes(), activeLinks(), (page && page.tree) || { ignored: [] });
  return rows.map(({ note, depth, edge }) => ({
    id: note.id,
    title: displayTitle(note),
    depth,
    parentId: edge ? edge.parentId : null,
    source: edge ? edge.source : null,
    confidence: edge ? edge.confidence : null,
    reason: edge ? edge.reason : 'root',
  }));
}

function agentSnapshot() {
  const info = activeInfo();
  const page = activePage();
  const currentBoard = page || data.inbox || {};
  const notes = activeNotes();
  const links = activeLinks();
  const cards = notes.filter((note) => note.class === 'note');
  return {
    format: 'syncraft.snapshot',
    version: AGENT_VERSION,
    build: `${$('build-name')?.textContent || ''}${$('build-rev')?.textContent || ''}`.trim(),
    savedAt: Number((load() || {}).savedAt) || null,
    tags: tagTally().map(({ tag, count }) => ({ tag, count })),
    keywords: wordTally().map(([word, count]) => ({ word, count })),
    libraryDeleted: Array.isArray(data.deleted) ? JSON.parse(JSON.stringify(data.deleted)) : [],
    view: {
      kind: active.kind,
      pageId: active.pageId || null,
      title: info.title,
      zoom: Math.round(view.z * 1000) / 1000,
      simple: simpleView,
      strings: stringDepth,
      pins: pinsOn,
      tag: tagFilter || null,
      word: wordFilter || null,
    },
    counts: {
      cards: notes.length,
      ideas: cards.length,
      groups: notes.length - cards.length,
      loose: notes.filter((note) => note.loose).length,
      links: links.length,
      pins: pinsOn ? links.length : 0,
      ink: inkStrokes().length,
    },
    board: page
      ? {
        id: page.id, name: info.title,
        createdAt: page.createdAt || null, updatedAt: page.updatedAt || null,
        history: Array.isArray(page.history) ? JSON.parse(JSON.stringify(page.history)) : [],
        deleted: Array.isArray(page.deleted) ? JSON.parse(JSON.stringify(page.deleted)) : [],
      }
      : {
        id: null, name: 'Inbox',
        createdAt: currentBoard.createdAt || null, updatedAt: currentBoard.updatedAt || null,
        history: Array.isArray(currentBoard.history) ? JSON.parse(JSON.stringify(currentBoard.history)) : [],
        deleted: Array.isArray(currentBoard.deleted) ? JSON.parse(JSON.stringify(currentBoard.deleted)) : [],
      },
    cards: notes.map(agentCard),
    links: links.map((link) => ({
      id: link.id,
      no: link.no,
      from: link.from,
      to: link.to,
      two: Boolean(link.two),
      color: link.color,
      weight: link.w,
      pin: normalizePin(link.pin),
      kind: link.kind,
      dir: link.dir,
      createdAt: link.createdAt || null,
      updatedAt: link.updatedAt || null,
      history: Array.isArray(link.history) ? JSON.parse(JSON.stringify(link.history)) : [],
    })),
    inferredTree: agentTreeRows(),
    overrides: {
      tree: (page && page.tree) || { ignored: [] },
      ui: { strings: stringDepth, pins: pinsOn, zoom: Math.round(view.z * 1000) / 1000, simple: simpleView, tag: tagFilter || null, word: wordFilter || null },
    },
  };
}

// A tool sends tags as an array or as one comma-separated line.
function agentTags(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  return cleanTags(list.map((tag) => String(tag).replace(/^#/, '').trim()).filter(Boolean));
}

// Small, safe changes. Each one saves and redraws, then answers with the result.
// One save and one redraw for a whole batch. A tool sends a list of actions to
// make a patch in one call, and gets one result for each action.
let agentBatching = false;

function agentRedraw(all) {
  persist();
  if (agentBatching) return;
  if (all) renderAll();
  else renderBoard();
}

function agentDispatch(action) {
  const fail = (error) => ({ ok: false, error });
  if (Array.isArray(action)) {
    if (!action.length) return fail('The batch is empty.');
    const results = [];
    agentBatching = true;
    try {
      for (const one of action) {
        const result = agentDispatch(one);
        results.push(result);
        if (!result.ok) {
          agentBatching = false;
          renderAll();
          return { ok: false, error: result.error, at: results.length - 1, results };
        }
      }
    } finally {
      agentBatching = false;
    }
    renderAll();
    return { ok: true, count: results.length, results };
  }
  const type = String((action && action.type) || '');
  if (!type) return fail('Add a type.');
  const note = action.id ? findActiveNote(action.id) : null;
  const needsNote = ['moveCard', 'setCard', 'deleteCard'].includes(type);
  if (needsNote && !note) return fail('No card with that id on this board.');
  if (type === 'addCard') {
    const size = CARD_PRESETS[action.size] || CARD_PRESETS.card;
    const bx = Number.isFinite(action.x) ? action.x : boardCenter().x;
    const by = Number.isFinite(action.y) ? action.y : boardCenter().y;
    const p = freeSpot(bx, by, size.w, size.h);
    mark();
    const made = makeNote(
      String(action.text || ''),
      p.x - size.w / 2,
      p.y - size.h / 2,
      size.w,
      size.h,
      isColor(action.color) ? action.color : newColor,
      { parentId: viewParent || null },
    );
    made.title = truncateTitle(action.title || contentTitle(made));
    if (action.tags !== undefined) made.tags = agentTags(action.tags);
    activeNotes().push(made);
    agentRedraw(true);
    return { ok: true, id: made.id, num: made.num };
  }
  if (type === 'moveCard') {
    const x = Number(action.x);
    const y = Number(action.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fail('Add x and y numbers.');
    mark();
    note.x = x;
    note.y = y;
    agentRedraw(false);
    return { ok: true, id: note.id };
  }
  if (type === 'setCard') {
    mark();
    if (typeof action.title === 'string') note.title = truncateTitle(action.title);
    if (typeof action.text === 'string') note.text = action.text.slice(0, NOTE_TEXT_MAX);
    if (action.tags !== undefined) note.tags = agentTags(action.tags);
    if (isColor(action.color)) note.color = action.color;
    agentRedraw(true);
    return { ok: true, id: note.id };
  }
  if (type === 'deleteCard') {
    mark();
    const notes = activeNotes();
    const at = notes.indexOf(note);
    if (at >= 0) notes.splice(at, 1);
    selected.delete(note.id);
    if (sel === note.id) sel = null;
    agentRedraw(true);
    return { ok: true, id: note.id };
  }
  if (type === 'openBoard') {
    const hit = findPage(String(action.id || ''));
    if (!hit) return fail('No board with that id.');
    active = { kind: 'page', pageId: hit.page.id };
    lastBoardId = hit.page.id;
    sectionView = null;
    viewParent = null;
    indexStack = [];
    sel = null;
    selected.clear();
    agentRedraw(true);
    return { ok: true, id: hit.page.id, name: hit.page.name };
  }
  if (type === 'openSection') {
    if (action.section === null || action.section === 'board') {
      backToBoard();
      return { ok: true, section: 'board' };
    }
    openSection(String(action.section || ''));
    return { ok: true, section: action.section };
  }
  if (type === 'undo' || type === 'redo') {
    (type === 'undo' ? undo : redo)();
    return { ok: true };
  }
  return fail('Unknown type. Use addCard, moveCard, setCard, deleteCard, openBoard, openSection, undo or redo.');
}

function agentExportRequested() {
  const params = new URLSearchParams(location.search);
  return params.get('export') === 'state' || params.get('debug') === 'json';
}

function showAgentState() {
  const text = JSON.stringify(agentSnapshot(), null, 2);
  document.body.replaceChildren();
  const pre = document.createElement('pre');
  pre.id = 'agent-state';
  pre.style.cssText = 'margin:0;padding:16px;white-space:pre-wrap;font:12px/1.45 ui-monospace,monospace;background:#fff;color:#111';
  pre.textContent = text;
  document.body.append(pre);
  document.title = 'Syncraft state';
}

function snapshotText() {
  return JSON.stringify(agentSnapshot(), null, 2);
}

function copyAgentSnapshot() {
  const text = snapshotText();
  const done = () => toast('The snapshot is on the clipboard. Paste it into another tool.');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => downloadSnapshot(text));
    return;
  }
  downloadSnapshot(text);
}

function downloadSnapshot(text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'syncraft-state.json';
  a.click();
  URL.revokeObjectURL(url);
  toast('The snapshot was downloaded.');
}

window.__SYNCRAFT__ = {
  version: AGENT_VERSION,
  getState: agentSnapshot,
  getInferredTree: () => agentTreeRows(),
  exportSnapshot: snapshotText,
  dispatch: agentDispatch,
};

/* ------------------------------------------------------------------- sync */

// Sync is off until the user saves a server address. The server contract is
// in core/sync.js. The app keeps working with no server at all.
const SYNC_KEY = 'syncraft.sync';

function openSyncDialog() {
  const cfg = syncConfig();
  $('sync-url').value = cfg ? cfg.url : '';
  $('sync-token').value = cfg ? cfg.token : '';
  $('sync-board').value = cfg ? cfg.boardId : 'main';
  $('sync-status').textContent = cfg
    ? 'Sync is on. The app sends a copy after each change.'
    : 'Sync is off. Your work stays in this browser.';
  $('sync-dialog').showModal();
}

function readSyncForm() {
  const url = $('sync-url').value.trim();
  if (!/^https?:\/\//.test(url)) {
    toast('Add a server address that starts with http:// or https://.');
    return null;
  }
  return {
    url: url.replace(/\/+$/, ''),
    token: $('sync-token').value.trim(),
    boardId: $('sync-board').value.trim() || 'main',
  };
}

function saveSync() {
  const cfg = readSyncForm();
  if (!cfg) return;
  localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
  syncRev = 0;
  $('sync-status').textContent = 'Sync is on. The app sends a copy after each change.';
  startSync();
  toast('Sync is on. The app sends a copy after each change.');
}

function syncOff() {
  localStorage.removeItem(SYNC_KEY);
  $('sync-status').textContent = 'Sync is off. Your work stays in this browser.';
  toast('Sync is off. Your work stays in this browser.');
}

async function syncPullNow() {
  const cfg = syncConfig();
  if (!cfg) {
    toast('Save a server address first.');
    return;
  }
  try {
    const remote = await pullBoard(cfg);
    syncRev = remote.revision || 0;
    if (!remote.board) {
      $('sync-status').textContent = 'The server has no copy yet.';
      return;
    }
    applySaved(remote.board);
    renderAll();
    fitSoon();
    $('sync-status').textContent = 'The server copy is on this screen now.';
    toast('The server copy is on this screen now.');
  } catch {
    toast('The pull failed. Check the address and the token.');
  }
}

async function syncPushNow() {
  const cfg = syncConfig();
  if (!cfg) {
    toast('Save a server address first.');
    return;
  }
  const doc = load();
  if (!doc) {
    toast('There is no copy to send yet.');
    return;
  }
  try {
    const out = await pushBoard(cfg, doc, syncRev);
    if (out.conflict) {
      $('sync-status').textContent = 'The server copy is newer. Pull it first.';
      toast('The server copy is newer. Pull it first.');
      return;
    }
    syncRev = out.revision;
    $('sync-status').textContent = 'The server has the latest copy.';
    toast('The server has the latest copy.');
  } catch {
    toast('The push failed. Check the address and the token.');
  }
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
  ledgerBase = null;
  activeAction = null;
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
  stampMissingObjects();
  persist();
  resetLedger();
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
    ledgerBase = null;
    activeAction = null;
    data = normalize(incoming, { sample, cleanLinks });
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
    stampMissingObjects();
    persist();
    resetLedger();
    renderAll();
    fitSoon();
    toast('The copy is open.');
  } catch (error) {
    toast(error.message || 'That file could not be opened.');
  }
});

/* ----------------------------------------------------------------- dialog */

// Enter saves a name. The Cancel button comes first in the form, so the browser
// would pick Cancel for Enter.
nameInput?.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !nameInput.value.trim()) return;
  event.preventDefault();
  nameDialog.close('ok');
});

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

// A board with sub-boards asks one question: keep them or delete them too.
function askBoardDelete(boardCount, subCount) {
  return new Promise((resolve) => {
    boardDeleteTitle.textContent = boardCount === 1 ? 'Delete this board?' : 'Delete ' + boardCount + ' boards?';
    boardDeleteHint.textContent = (boardCount === 1 ? 'This board has ' : 'These boards have ') +
      plural(subCount, 'sub-board') + '. What do you want to do with ' + (subCount === 1 ? 'it' : 'them') + '?';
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
  if (event.key === 'Escape' && selInk !== null) {
    event.preventDefault();
    selInk = null;
    renderInk();
    renderChrome();
    return;
  }

  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (selInk !== null) {
      event.preventDefault();
      deleteInk(selInk);
      return;
    }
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

// Stay on the open group after undo or redo, if that group is still there.
function keepOpenView() {
  const ids = new Set(activeNotes().map((note) => note.id));
  if (viewParent && !ids.has(viewParent)) viewParent = null;
  indexStack = indexStack.filter((id) => ids.has(id));
  if (!viewParent && indexStack.length) viewParent = indexStack[indexStack.length - 1];
}

function undo() {
  if (!undoStack.length) {
    toast('Nothing to undo.');
    return;
  }
  clearStretchMarks();
  const undoneName = undoNames.pop() || '';
  redoStack.push(JSON.stringify({ data, active }));
  redoNames.push(undoneName);
  const prev = JSON.parse(undoStack.pop());
  ledgerBase = null;
  activeAction = null;
  data = normalize(prev.data, { sample, cleanLinks });
  active = prev.active;
  ensureActive();
  keepOpenView();
  sel = null;
  selected.clear();
  boardSel.clear();
  persist();
  resetLedger();
  renderAll();
}

function redo() {
  if (!redoStack.length) {
    toast('Nothing to redo.');
    return;
  }
  clearStretchMarks();
  const redoneName = redoNames.pop() || '';
  undoStack.push(JSON.stringify({ data, active }));
  undoNames.push(redoneName);
  const next = JSON.parse(redoStack.pop());
  ledgerBase = null;
  activeAction = null;
  data = normalize(next.data, { sample, cleanLinks });
  active = next.active;
  ensureActive();
  keepOpenView();
  sel = null;
  selected.clear();
  boardSel.clear();
  persist();
  resetLedger();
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
$('ink-erase').addEventListener('click', () => setEraser(!eraserOn));
inkLayer.addEventListener('pointerup', endRub);
window.addEventListener('pointerup', endRub);
$('ink-edit-color').innerHTML = inkColorEl.innerHTML;
$('ink-edit-color').addEventListener('change', (event) => changePickedInk({ color: event.target.value }));
$('ink-edit-width').addEventListener('change', (event) => changePickedInk({ width: Number(event.target.value) || 3 }));
inkColorEl.addEventListener('change', () => { penColor = String(inkColorEl.value || '#1f2228'); });
inkUndo.addEventListener('click', removeLastStroke);
inkClear.addEventListener('click', clearInk);
flowToggle.addEventListener('click', () => setFlow(!flowOn));
stringDepthSelect.addEventListener('change', () => setStringDepth(stringDepthSelect.value));
pinToggle.addEventListener('click', () => setPins(!pinsOn));
dockToggle.addEventListener('click', () => setDock(!dockTop));
trackDockHeight();
flowUnlink.addEventListener('click', unlinkFlow);

linkColorEl.innerHTML = LINK_COLORS.map((color) => `<option value="${color}">${LINK_COLOR_NAMES[color] || color}</option>`).join('');
linkWeightEl.innerHTML = LINK_WEIGHTS.map((weight) => `<option value="${weight.key}">${weight.name}</option>`).join('');
linkPinEl.innerHTML = LINK_PINS.map((pin) => `<option value="${pin.key}">${pin.name}</option>`).join('');
linkPinColorEl.innerHTML = '<option value="">Same as string</option>' +
  `<option value="${PIN_WHITE}">White</option>` +
  `<option value="${PIN_BLACK}">Black</option>` +
  LINK_COLORS.map((color) => `<option value="${color}">${LINK_COLOR_NAMES[color] || color}</option>`).join('');
linkColorEl.addEventListener('change', () => applyLinkStyle({ color: linkColorEl.value }));
linkWeightEl.addEventListener('change', () => applyLinkStyle({ weight: linkWeightEl.value }));
linkPinEl.addEventListener('change', () => applyLinkStyle({ pin: linkPinEl.value }));
linkPinColorEl.addEventListener('change', () => applyLinkStyle({ pinColor: linkPinColorEl.value }));
// A string can say what it does: one to three words on the line.
function updateLinkVerb(text) {
  const link = activeLinks().find((item) => item.id === selLink);
  if (!link) return;
  const label = String(text || '').trim().slice(0, 24);
  if ((link.label || '') === label) return;
  mark();
  if (label) link.label = label;
  else delete link.label;
  persist();
  renderAll();
}
linkVerbEl.addEventListener('change', () => updateLinkVerb(linkVerbEl.value));
linkVerbChipsEl.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-verb]');
  if (!chip) return;
  linkVerbEl.value = chip.dataset.verb;
  updateLinkVerb(chip.dataset.verb);
});
linkVerbEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    updateLinkVerb(linkVerbEl.value);
    linkVerbEl.blur();
  }
});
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
  // A heading or a bullet keeps a branch level. Other kinds sit flat.
  if (next === 'h1') sec.depth = 0;
  else if (next === 'h2' && !sec.depth) sec.depth = 1;
  else if (!['h2', 'bullet', 'num'].includes(next)) sec.depth = 0;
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
$('trillium-input').addEventListener('change', () => {
  const input = $('trillium-input');
  const file = input.files && input.files[0];
  input.value = '';
  importTrillium(file).catch(() => toast('The Trillium export could not be read.'));
});
$('book-input').addEventListener('change', () => {
  const input = $('book-input');
  const file = input.files && input.files[0];
  input.value = '';
  mapBookFromFile(file).catch(() => toast('That book could not be read.'));
});
$('add-note').addEventListener('click', centerNote);
$('empty-add').addEventListener('click', centerNote);
$('zoom-fit').addEventListener('click', (event) => {
  event.stopPropagation();
  if (zoomMenu.hidden) openZoomMenu();
  else closeZoomMenu();
});
$('zoom-label').addEventListener('click', (event) => {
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
  if (event.target.closest('#zoom-menu, #zoom-fit, #zoom-label')) return;
  closeZoomMenu();
}, true);
$('wrap').addEventListener('click', wrapSelected);
$('putin')?.addEventListener('click', () => openPutInGroup(null));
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
$('size-fit').addEventListener('click', fitSize);
$('tidy-btn')?.addEventListener('click', () => tidyBoard());
tidyGapSelect?.addEventListener('change', () => {
  const next = Number(tidyGapSelect.value);
  tidyGap = TIDY_GAPS.includes(next) ? next : 8;
  tidyGapSelect.value = String(tidyGap);
  persist();
});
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
  requestAnimationFrame(() => revealInTree(cat.dataset.cat));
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
  if (item.dataset.groupAct === 'info') openProperties({ kind: 'note', id });
  else if (item.dataset.groupAct === 'edit') openGroupEditor(id);
  else if (item.dataset.groupAct === 'open') openIndex(id);
  else if (item.dataset.groupAct === 'order') openGroupOrder(id);
  else if (item.dataset.groupAct === 'putin') openPutInGroup(id);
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
  const orgProps = event.target.closest('[data-org-props]');
  if (orgProps) {
    const kind = orgProps.dataset.orgKind;
    const id = orgProps.dataset.orgProps;
    closeBoardMenu();
    openProperties({ kind, id });
    return;
  }
  const boardProps = event.target.closest('[data-board-props]');
  if (boardProps) {
    const id = boardProps.dataset.boardProps;
    closeBoardMenu();
    openProperties({ kind: 'board', id });
    return;
  }
  const orgRename = event.target.closest('[data-org-rename]');
  if (orgRename) {
    const kind = orgRename.dataset.orgKind;
    const id = orgRename.dataset.orgRename;
    closeBoardMenu();
    renameOrg(kind, id);
    return;
  }
  const orgTo = event.target.closest('[data-org-to]');
  if (orgTo) {
    const kind = orgTo.dataset.orgKind;
    const id = orgTo.dataset.orgId;
    const to = orgTo.dataset.orgTo || null;
    closeBoardMenu();
    if (kind === 'folder' && to) moveFolderTo(id, to);
    else if (kind === 'binder') moveBinderTo(id, to);
    return;
  }
  const shelfColor = event.target.closest('[data-shelf-color]');
  if (shelfColor) {
    const id = shelfColor.dataset.orgId;
    const color = shelfColor.dataset.shelfColor;
    closeBoardMenu();
    setShelfColour(id, color);
    return;
  }
  const shelfNote = event.target.closest('[data-org-note]');
  if (shelfNote) {
    const id = shelfNote.dataset.orgNote;
    closeBoardMenu();
    noteShelf(id);
    return;
  }
  const orgAct = event.target.closest('[data-org-act]');
  if (orgAct) {
    const id = orgAct.dataset.orgId;
    const dir = orgAct.dataset.orgAct === 'up' ? -1 : 1;
    closeBoardMenu();
    moveShelfBy(id, dir);
    return;
  }
  const sub = event.target.closest('[data-board-new-sub]');
  if (sub) {
    const id = sub.dataset.boardNewSub;
    closeBoardMenu();
    addSubBoard(id);
    return;
  }
  const rename = event.target.closest('[data-board-rename]');
  if (rename) {
    const id = rename.dataset.boardRename;
    closeBoardMenu();
    renameInTree('page', id);
    return;
  }
  const del = event.target.closest('[data-board-del]');
  if (del) {
    const id = del.dataset.boardDel;
    closeBoardMenu();
    deleteBoards([id]);
    return;
  }
  const bulk = event.target.closest('[data-board-move-all]');
  if (bulk) {
    const ids = [...boardSel];
    const target = bulk.dataset.boardTarget || null;
    closeBoardMenu();
    moveBoards(ids, target);
    return;
  }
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
  if (!boardMenuEl.hidden && !event.target.closest('#board-menu') && !event.target.closest('[data-board-menu]') && !event.target.closest('[data-org-menu]') && !event.target.closest('[data-board-pick-move]')) closeBoardMenu();
});

// A press outside the menu closes it before a drag or a click starts.
document.addEventListener('pointerdown', (event) => {
  if (!boardMenuEl.hidden && !event.target.closest('#board-menu') && !event.target.closest('[data-board-menu]') && !event.target.closest('[data-org-menu]') && !event.target.closest('[data-board-pick-move]')) closeBoardMenu();
});

window.addEventListener('resize', closeGroupMenu);
window.addEventListener('resize', closeTreeMenu);
window.addEventListener('resize', closeBoardMenu);

sectionViewEl.addEventListener('click', (event) => {
  const sizeBtn = event.target.closest('[data-open-size]');
  if (sizeBtn) {
    event.preventDefault();
    event.stopPropagation();
    openSizeForCard(sizeBtn.dataset.openSize);
    return;
  }
  // A group row in the List view turns its cards, like the group card does.
  const flipBtn = event.target.closest('[data-row-flip]');
  if (flipBtn) {
    event.preventDefault();
    event.stopPropagation();
    stackPicks[flipBtn.dataset.rowGroup] = flipBtn.dataset.rowFlip;
    saveStackPicks();
    renderSection();
    return;
  }
  const upBtn = event.target.closest('[data-section-up]');
  if (upBtn) {
    const path = sectionPath.slice(0, -1);
    openSection(sectionKeyForPath(path), null, path);
    return;
  }
  const pickModeBtn = event.target.closest('[data-board-pick-mode]');
  if (pickModeBtn) {
    boardPick = !boardPick;
    if (!boardPick) boardSel.clear();
    renderSection();
    return;
  }
  if (event.target.closest('[data-board-pick-end]')) {
    boardPick = false;
    boardSel.clear();
    renderSection();
    return;
  }
  const pickMoveBtn = event.target.closest('[data-board-pick-move]');
  if (pickMoveBtn) {
    const box = pickMoveBtn.getBoundingClientRect();
    openBoardBulkMenu(box.left, box.bottom + 4);
    return;
  }
  if (event.target.closest('[data-board-pick-del]')) {
    deleteBoards([...boardSel]);
    return;
  }
  const pickBox = event.target.closest('[data-board-pick]');
  if (pickBox) {
    event.preventDefault();
    event.stopPropagation();
    toggleBoardPick(pickBox.dataset.boardPick);
    return;
  }
  const orgMenuBtn = event.target.closest('[data-org-menu]');
  if (orgMenuBtn) {
    event.stopPropagation();
    const box = orgMenuBtn.getBoundingClientRect();
    openOrgMenu(box.left, box.bottom + 4, orgMenuBtn.dataset.orgKind, orgMenuBtn.dataset.orgMenu);
    return;
  }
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
    // The fold lives in the saved work, so a reload keeps it.
    persist();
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
  const calLib = event.target.closest('[data-cal-lib]');
  if (calLib) {
    openCalendarLibraryHit(calLib.dataset.calLib);
    return;
  }
  const calProps = event.target.closest('[data-cal-props]');
  if (calProps) {
    sectionView = null;
    renderAll();
    openProperties({ kind: 'board' });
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
    if (modeBtn.dataset.viewMode === 'whiteboard') {
      showWhiteboard();
      return;
    }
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
  const boardChip = event.target.closest('[data-card-board]');
  if (boardChip) {
    event.preventDefault();
    event.stopPropagation();
    const holder = boardChip.closest('[data-card-kind]');
    if (holder) openCard(holder.dataset.cardKind, holder.dataset.cardId);
    return;
  }
  const card = event.target.closest('[data-card-kind]');
  if (!card) return;
  // While picking, a click on a board picks it instead of opening it.
  if (boardPick && card.dataset.cardKind === 'board') {
    toggleBoardPick(card.dataset.cardId);
    return;
  }
  openCard(card.dataset.cardKind, card.dataset.cardId);
});

// Drag one card onto another to organize in one step: a board under a board,
// a folder into a binder, a binder onto a shelf. A shelf is a target only.
let dragCard = null;
let dragRefusedId = null;

function draggedCard(event) {
  const card = event.target.closest('.section-card, .spine');
  if (!card) return null;
  const kind = card.dataset.cardKind;
  if (kind !== 'board' && kind !== 'folder' && kind !== 'binder') return null;
  return { kind, id: card.dataset.cardId };
}

// What a drop on this element would do. 'loop' is the one refusal.
function dragTarget(el, source) {
  if (!el || !source) return null;
  if (el.dataset.shelfRow) return source.kind === 'binder' ? 'move' : null;
  const kind = el.dataset.cardKind;
  const id = el.dataset.cardId;
  if (!id || id === source.id) return null;
  if (source.kind === 'board' && kind === 'board') return boardDescendants(source.id).has(id) ? 'loop' : 'nest';
  if (source.kind === 'folder' && kind === 'binder') return 'move';
  if (source.kind === 'binder' && kind === 'shelf') return 'move';
  return null;
}

function readDragCard(event) {
  const raw = event.dataTransfer && event.dataTransfer.getData('text/plain');
  if (!raw || !raw.includes(':')) return null;
  const [kind, id] = raw.split(':');
  return id ? { kind, id } : null;
}

function clearCardDrag() {
  dragCard = null;
  dragRefusedId = null;
  for (const el of sectionViewEl.querySelectorAll('.dragging, .drop-target')) el.classList.remove('dragging', 'drop-target');
}

sectionViewEl.addEventListener('dragstart', (event) => {
  const card = draggedCard(event);
  if (!card) return;
  if (!boardMenuEl.hidden) closeBoardMenu();
  dragCard = card;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', card.kind + ':' + card.id);
  }
  event.target.closest('.section-card, .spine')?.classList.add('dragging');
});

sectionViewEl.addEventListener('dragover', (event) => {
  if (!dragCard) return;
  const el = event.target.closest('[data-card-kind], [data-shelf-row]');
  const verdict = dragTarget(el, dragCard);
  if (verdict === 'loop') {
    const id = el && el.dataset.cardId;
    if (id && dragRefusedId !== id) {
      dragRefusedId = id;
      toast('A board cannot sit under itself or its own sub-board.');
    }
    return;
  }
  if (!verdict) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  el.classList.add('drop-target');
});

sectionViewEl.addEventListener('dragleave', (event) => {
  const el = event.target.closest('[data-card-kind], [data-shelf-row]');
  if (el && !el.contains(event.relatedTarget)) el.classList.remove('drop-target');
});

sectionViewEl.addEventListener('drop', (event) => {
  const el = event.target.closest('[data-card-kind], [data-shelf-row]');
  const source = dragCard || readDragCard(event);
  clearCardDrag();
  if (!el || !source) return;
  event.preventDefault();
  if (el.dataset.shelfRow) {
    moveBinderTo(source.id, el.dataset.shelfRow);
    return;
  }
  const target = el.dataset.cardId;
  if (!target || target === source.id) return;
  if (source.kind === 'board' && el.dataset.cardKind === 'board') {
    if (boardDescendants(source.id).has(target)) {
      toast('A board cannot sit under itself or its own sub-board.');
      return;
    }
    moveBoard(source.id, target);
  } else if (source.kind === 'folder' && el.dataset.cardKind === 'binder') {
    moveFolderTo(source.id, target);
  } else if (source.kind === 'binder' && el.dataset.cardKind === 'shelf') {
    moveBinderTo(source.id, target);
  }
});

sectionViewEl.addEventListener('dragend', clearCardDrag);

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
  // A long message stays longer, so there is time to read it.
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, Math.min(12000, Math.max(2400, String(message).length * 45)));
}

window.addEventListener('resize', applyView);

// The top bar names the build, and the link downloads that zip. The download
// page keeps the list of every version, so this text stays right after a build.
// Served inside the workspace, the page sits two folders up. In a zip alone
// there is no page, so the plain version text and the link stay as they are.
// The app folder carries its own build number, so the live site shows it too.
// Inside the workspace the download page has the full list.
async function loadBuild() {
  try {
    const local = await fetch('./build.json', { cache: 'no-store' });
    if (local.ok) {
      const one = await local.json();
      if (one && one.app === 'syncraft') return one;
    }
  } catch {
    /* the file is optional */
  }
  try {
    const res = await fetch('../../downloads/builds.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const builds = await res.json();
    return builds && Array.isArray(builds.apps)
      ? builds.apps.find((item) => item.app === 'syncraft')
      : null;
  } catch {
    return null;
  }
}

loadBuild().then((build) => {
  const link = document.getElementById('build-link');
  if (!link || !build) return;
  document.getElementById('build-name').textContent = `v${build.version}`;
  document.getElementById('build-rev').textContent = build.revision ? ` · ${build.revision}` : '';
  if (build.file) {
    link.href = `../../downloads/${build.file}`;
    link.title = `Download Syncraft v${build.version}, revision ${build.revision}`;
  }
});

renderAll();
// The board comes back at the saved zoom, not at a new fit.
requestAnimationFrame(() => { frameBoard(savedZoom || 0); clearFromDock(); });
if (!boot) {
  setTimeout(() => toast('Simple view is on. View → Simple view shows the tabs, ladder and layer column.'), 1400);
}
// ?export=state shows the same JSON that window.__SYNCRAFT__ returns, so another
// tool can fetch the page and read the board without the DOM.
if (agentExportRequested()) setTimeout(showAgentState, 900);

$('sync-save')?.addEventListener('click', saveSync);
$('sync-off')?.addEventListener('click', syncOff);
$('sync-pull')?.addEventListener('click', syncPullNow);
$('sync-push')?.addEventListener('click', syncPushNow);

// The work is in the SQL database now, so the old IndexedDB copy is read only
// once, in bootWork(), to move an older browser forward.
startSync();

// The meter reads the room the browser gives. It changes as the work grows, so
// it is measured again now and then.
measureStore();
setInterval(measureStore, 5000);

// The card rectangle comes from the card on screen, so a string follows the
// card while it moves. The drawing itself lives in cards.js.
function cardRect(note) {
  return rectOf(note, canvas.querySelector(`.note[data-id="${CSS.escape(note.id)}"]`));
}

function noteEl(note) {
  return renderNote(note, {
    selected,
    notes: activeNotes(),
    cardNumber,
    sanitizeRich,
    excerptSource,
    applyMarks,
    inkTarget: cardInkId,
    docShown,
    displayTitle,
    inlineNode,
    formatDate,
    colorHex,
    stackCard,
  });
}

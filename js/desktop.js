// Classic Desktop Menu Bar (File, Edit, View, Accounts, Transactions, Reports,
// Tools, Help), Top Global Search box, Keyboard Shortcuts modal, and bottom
// Office / Peachtree / MS Money Status Bar with Zoom Slider.

import { el, fmtMoney } from './lib.js';
import * as state from './state.js';
import * as model from './model.js';
import { isDebtType } from './accountTypes.js';
import { downloadBackup } from './backup.js';
import { toggleTheme, toggleTouchMode } from './qat.js';
import { toggleRail } from './rail.js';
import { openQuickAdd } from './quickadd.js';
import { onHistoryChange, redo, undo } from './history.js';

const ZOOM_KEY = 'moneycraft.zoom.v1';
const MIN_ZOOM = 75;
const MAX_ZOOM = 150;

let currentZoom = 100;
let statusEls = {};
let shortcutsDialog = null;

function clampZoom(v) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(Number(v) || 100)));
}

export function applyZoom(pct) {
  currentZoom = clampZoom(pct);
  const ws = document.querySelector('.workspace');
  if (ws) {
    ws.style.zoom = currentZoom === 100 ? '' : `${currentZoom}%`;
  }
  try {
    localStorage.setItem(ZOOM_KEY, String(currentZoom));
  } catch {
    /* ignore */
  }
  if (statusEls.zoomSlider) statusEls.zoomSlider.value = String(currentZoom);
  if (statusEls.zoomPct) statusEls.zoomPct.textContent = `${currentZoom}%`;
}

export function stepZoom(delta) {
  applyZoom(currentZoom + delta);
}

function closeAllMenus() {
  document.querySelectorAll('#mc-menubar details.mb-menu[open]').forEach((d) => {
    d.open = false;
  });
}

export function openShortcutsModal() {
  if (!shortcutsDialog) {
    const rows = [
      ['Ctrl + K  /  Alt + Q', 'Open Tell Me & Command Line'],
      ['Alt + A', 'Open Fast Quick Entry & Trial Validation'],
      ['Ctrl + Z  /  Ctrl + Y', 'Undo / Redo last ledger change'],
      ['/  or  Ctrl + Shift + F', 'Focus Top Global Search'],
      ['Alt + 1 … 6', 'Switch Ribbon Tabs (Home, Money, Invoices, Business, Reports, Tools)'],
      ['Alt + N', 'Open New Record menu'],
      ['Alt + G', 'Open Go To page menu'],
      ['Ctrl + P', 'Print current view / report'],
      ['Ctrl + +  /  Ctrl + −', 'Zoom workspace In / Out'],
      ['Ctrl + 0', 'Reset workspace zoom to 100%'],
      ['Shift + ?', 'Show this Keyboard Shortcuts reference'],
      ['Esc', 'Close open menus, search, or dialogs'],
    ];

    shortcutsDialog = el(
      'div',
      {
        class: 'mc-modal-backdrop no-print',
        id: 'mc-shortcuts-modal',
        onclick: (e) => {
          if (e.target === shortcutsDialog) shortcutsDialog.hidden = true;
        },
      },
      el(
        'div',
        { class: 'mc-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Keyboard shortcuts' },
        el(
          'div',
          { class: 'mc-modal-head' },
          el('strong', {}, 'Keyboard Shortcuts'),
          el(
            'button',
            {
              type: 'button',
              class: 'btn ghost',
              onclick: () => (shortcutsDialog.hidden = true),
            },
            '✕',
          ),
        ),
        el(
          'table',
          { class: 'mc-shortcuts-table' },
          el(
            'tbody',
            {},
            ...rows.map(([keys, desc]) =>
              el('tr', {}, el('td', {}, el('kbd', { class: 'mb-kbd' }, keys)), el('td', {}, desc)),
            ),
          ),
        ),
      ),
    );
    document.body.append(shortcutsDialog);
  }
  shortcutsDialog.hidden = false;
}

function menuItem(label, shortcut, onClick) {
  if (label === '---') return el('div', { class: 'mb-sep', role: 'separator' });
  return el(
    'button',
    {
      type: 'button',
      class: 'mb-item',
      role: 'menuitem',
      onclick: () => {
        closeAllMenus();
        onClick?.();
      },
    },
    el('span', { class: 'mb-item-lbl' }, label),
    shortcut ? el('span', { class: 'mb-item-sc' }, shortcut) : null,
  );
}

function buildMenuBar(host, { ctx, openCommand }) {
  if (!host) return;

  const menus = [
    {
      label: 'File',
      items: [
        ['New Transaction', 'Alt+N', () => ctx.navigate('transactions?new=1')],
        ['New Invoice', '', () => ctx.navigate('invoices?new=1')],
        ['New Vendor Bill', '', () => ctx.navigate('bills?new=1')],
        ['New Estimate', '', () => ctx.navigate('estimates?new=1')],
        ['---'],
        ['Import Bank Statement…', '', () => ctx.navigate('import')],
        ['Download JSON Backup', '', () => downloadBackup()],
        ['Sync Now', '', () => ctx.sync()],
        ['---'],
        ['Print…', 'Ctrl+P', () => window.print()],
      ],
    },
    {
      label: 'Edit',
      items: [
        ['Undo', 'Ctrl+Z', () => void undo(ctx)],
        ['Redo', 'Ctrl+Y', () => void redo(ctx)],
        ['---'],
        ['Global Search…', 'Ctrl+Shift+F', () => focusTopSearch()],
        ['Tell Me / Command Line', 'Ctrl+K', () => openCommand?.()],
        ['---'],
        ['Recurring Rules', '', () => ctx.navigate('recurring')],
        ['Recently Deleted (Trash)', '', () => ctx.navigate('trash')],
      ],
    },
    {
      label: 'View',
      items: [
        ['Toggle Accounts Rail', '◧', () => toggleRail()],
        ['Toggle Light / Dark Theme', '☀', () => toggleTheme()],
        ['Toggle Touch Mode', '', () => toggleTouchMode()],
        ['---'],
        ['Zoom In (+10%)', 'Ctrl++', () => stepZoom(10)],
        ['Zoom Out (−10%)', 'Ctrl+−', () => stepZoom(-10)],
        ['Reset Zoom (100%)', 'Ctrl+0', () => applyZoom(100)],
      ],
    },
    {
      label: 'Accounts',
      items: [
        ['Overview (Mint Home)', 'Alt+1', () => ctx.navigate('dashboard')],
        ['Add / Manage Accounts', '', () => ctx.navigate('settings')],
        ['Starting Balances', '', () => ctx.navigate('opening')],
        ['Reconcile Account', '', () => ctx.navigate('transactions?reconcile=1')],
      ],
    },
    {
      label: 'Transactions',
      items: [
        ['Quick Entry & Trial', 'Alt+A', () => openQuickAdd('expense')],
        ['Transfer Funds (Between Accounts)', '', () => openQuickAdd('transfer')],
        ['Checkbook Register', 'Alt+2', () => ctx.navigate('transactions')],
        ['Record New Transaction', '', () => ctx.navigate('transactions?new=1')],
        ['Calendar, Goals & What-If', '', () => ctx.navigate('planning')],
        ['POS / Counter Till', '', () => ctx.navigate('pos')],
        ['Scan Receipt / Document', '', () => ctx.navigate('scan')],
      ],
    },
    {
      label: 'Reports',
      items: [
        ['Profit & Loss & Reports', 'Alt+5', () => ctx.navigate('reports')],
        ['Double-Entry Trial Balance & Proofs', '', () => ctx.navigate('reports')],
        ['Search & Spending Trends', '', () => ctx.navigate('search')],
        ['Audit Log', '', () => ctx.navigate('audit')],
      ],
    },
    {
      label: 'Tools',
      items: [
        ['Categories & Budgets', '', () => ctx.navigate('settings')],
        ['Business & Contacts', 'Alt+4', () => ctx.navigate('business')],
        ['Products & Inventory', '', () => ctx.navigate('items')],
        ['Offline Office Shell', '', () => ctx.navigate('office')],
        ['---'],
        ['Run Browser Self-Test', '', () => window.open('./selftest.html', '_blank')],
      ],
    },
    {
      label: 'Help',
      items: [
        ['Keyboard Shortcuts', 'Shift+?', () => openShortcutsModal()],
        ['Command Line Help', 'Ctrl+K', () => openCommand?.()],
      ],
    },
  ];

  const menuNodes = menus.map((m) => {
    const details = el(
      'details',
      { class: 'mb-menu' },
      el('summary', { class: 'mb-trigger', role: 'menuitem' }, m.label),
      el(
        'div',
        { class: 'mb-dropdown', role: 'menu' },
        ...m.items.map(([lbl, sc, fn]) => menuItem(lbl, sc, fn)),
      ),
    );
    // Native desktop feel: hovering another menu while one is open switches smoothly.
    details.addEventListener('mouseenter', () => {
      const anyOpen = host.querySelector('details.mb-menu[open]');
      if (anyOpen && anyOpen !== details) {
        anyOpen.open = false;
        details.open = true;
      }
    });
    details.addEventListener('toggle', () => {
      if (details.open) {
        host.querySelectorAll('details.mb-menu[open]').forEach((other) => {
          if (other !== details) other.open = false;
        });
      }
    });
    return details;
  });

  const searchInput = el('input', {
    id: 'mc-top-search',
    type: 'search',
    class: 'mb-search-input',
    placeholder: 'Search ledger, payees, amount>100… (/)',
    'aria-label': 'Global ledger search',
    autocomplete: 'off',
  });

  const searchForm = el(
    'form',
    {
      class: 'mb-search-form',
      onsubmit: (e) => {
        e.preventDefault();
        const q = searchInput.value.trim();
        if (q) {
          location.hash = `#/search?q=${encodeURIComponent(q)}&n=${Date.now()}`;
        } else {
          ctx.navigate('search');
        }
      },
    },
    el('span', { class: 'mb-search-ico', 'aria-hidden': 'true' }, '🔍'),
    searchInput,
  );

  host.replaceChildren(
    el('div', { class: 'mb-menus', role: 'menubar' }, ...menuNodes),
    searchForm,
  );
}

export function focusTopSearch() {
  const input = document.getElementById('mc-top-search');
  if (input) {
    input.focus();
    input.select();
  }
}

function buildStatusBar(host, { ctx }) {
  if (!host) return;

  const sectionEl = el('span', { class: 'sb-item sb-section' }, 'Overview');
  const statsEl = el('span', { class: 'sb-item sb-stats' }, '0 accounts · 0 entries');
  const nwEl = el('span', { class: 'sb-item sb-nw num' }, 'Net Worth $0.00');
  const toastEl = el('span', { class: 'sb-toast', hidden: true });

  const railPill = el(
    'button',
    {
      type: 'button',
      class: 'sb-pill',
      title: 'Toggle Accounts Rail',
      onclick: () => {
        toggleRail();
        refreshStatusBar();
      },
    },
    'Rail: On',
  );
  const themePill = el(
    'button',
    {
      type: 'button',
      class: 'sb-pill',
      title: 'Toggle Light / Dark Theme',
      onclick: () => {
        toggleTheme();
        refreshStatusBar();
      },
    },
    'Dark',
  );
  const touchPill = el(
    'button',
    {
      type: 'button',
      class: 'sb-pill',
      title: 'Toggle Desktop / Touch Mode',
      onclick: () => {
        toggleTouchMode();
        refreshStatusBar();
      },
    },
    'Desktop',
  );

  const zoomOutBtn = el(
    'button',
    { type: 'button', class: 'sb-zoom-btn', title: 'Zoom Out (Ctrl+−)', onclick: () => stepZoom(-10) },
    '−',
  );
  const zoomSlider = el('input', {
    type: 'range',
    class: 'sb-zoom-slider',
    min: String(MIN_ZOOM),
    max: String(MAX_ZOOM),
    step: '5',
    value: String(currentZoom),
    'aria-label': 'Workspace zoom',
    oninput: (e) => applyZoom(e.target.value),
  });
  const zoomInBtn = el(
    'button',
    { type: 'button', class: 'sb-zoom-btn', title: 'Zoom In (Ctrl++)', onclick: () => stepZoom(10) },
    '+',
  );
  const zoomPct = el(
    'button',
    {
      type: 'button',
      class: 'sb-zoom-pct num',
      title: 'Reset zoom to 100% (Ctrl+0)',
      onclick: () => applyZoom(100),
    },
    `${currentZoom}%`,
  );
  const helpBtn = el(
    'button',
    {
      type: 'button',
      class: 'sb-pill',
      title: 'Keyboard Shortcuts (Shift+?)',
      onclick: () => openShortcutsModal(),
    },
    '? Shortcuts',
  );

  statusEls = { sectionEl, statsEl, nwEl, toastEl, railPill, themePill, touchPill, zoomSlider, zoomPct };

  host.replaceChildren(
    el('div', { class: 'sb-left' }, sectionEl, statsEl, nwEl, toastEl),
    el('div', { class: 'sb-center' }, railPill, themePill, touchPill),
    el(
      'div',
      { class: 'sb-right' },
      helpBtn,
      el('div', { class: 'sb-zoom' }, zoomOutBtn, zoomSlider, zoomInBtn, zoomPct),
    ),
  );
}

export function refreshStatusBar(sectionLabel = '') {
  if (!statusEls.statsEl) return;
  const data = state.data;
  const activeAccounts = (data.accounts || []).filter((a) => !a.deleted && !a.archived);
  const activeTx = (data.transactions || []).filter((t) => !t.deleted);
  const currency = activeAccounts[0]?.currency || 'USD';

  let assets = 0;
  let debts = 0;
  for (const acc of activeAccounts) {
    const bal = model.accountBalance(acc, data.transactions);
    if (isDebtType(acc.type) || bal < 0) debts += Math.abs(Math.min(0, bal));
    else assets += bal;
  }
  const nw = assets - debts;

  if (sectionLabel && statusEls.sectionEl) statusEls.sectionEl.textContent = sectionLabel;
  statusEls.statsEl.textContent = `${activeAccounts.length} acc · ${activeTx.length} tx`;
  statusEls.nwEl.textContent = `Net Worth ${fmtMoney(nw, currency)}`;

  if (statusEls.railPill) {
    statusEls.railPill.textContent = document.body.classList.contains('rail-collapsed')
      ? 'Rail: Off'
      : 'Rail: On';
  }
  if (statusEls.themePill) {
    statusEls.themePill.textContent =
      document.documentElement.dataset.theme === 'light' ? 'Light' : 'Dark';
  }
  if (statusEls.touchPill) {
    statusEls.touchPill.textContent = document.body.classList.contains('mc-touch')
      ? 'Touch'
      : 'Desktop';
  }
}

export function initDesktopChrome({ ctx, openCommand }) {
  try {
    const saved = localStorage.getItem(ZOOM_KEY);
    if (saved) currentZoom = clampZoom(saved);
  } catch {
    currentZoom = 100;
  }

  buildMenuBar(document.getElementById('mc-menubar'), { ctx, openCommand });
  buildStatusBar(document.getElementById('mc-statusbar'), { ctx });
  applyZoom(currentZoom);

  let toastTimer = null;
  onHistoryChange(({ notice }) => {
    if (!notice || !statusEls.toastEl) return;
    statusEls.toastEl.textContent = notice;
    statusEls.toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (statusEls.toastEl) statusEls.toastEl.hidden = true;
    }, 3500);
  });

  // Close menus on outside click or Escape
  document.addEventListener('click', (e) => {
    if (!e.target.closest?.('#mc-menubar')) closeAllMenus();
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    const inField = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

    if (e.key === 'Escape') {
      closeAllMenus();
      if (shortcutsDialog) shortcutsDialog.hidden = true;
      return;
    }

    // Ctrl+Shift+F or '/' (outside inputs) focuses top global search
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      focusTopSearch();
      return;
    }
    if (!inField && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/') {
      e.preventDefault();
      focusTopSearch();
      return;
    }
    if (!inField && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
      e.preventDefault();
      openShortcutsModal();
      return;
    }

    // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z global ledger Undo/Redo (outside text fields)
    if (!inField && (e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        void undo(ctx);
        return;
      }
      if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        void redo(ctx);
        return;
      }
    }

    // Ctrl + = / - / 0 for workspace zoom
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        stepZoom(10);
      } else if (e.key === '-') {
        e.preventDefault();
        stepZoom(-10);
      } else if (e.key === '0') {
        e.preventDefault();
        applyZoom(100);
      }
    }
  });
}

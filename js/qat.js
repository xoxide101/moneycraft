// Office-style Quick Access Toolbar (QAT), Light/Dark theme toggle, and
// Desktop-slim vs. Touch mode toggle. Shares its action catalog with the
// Tell-Me / Command Bar so any action can be pinned or unpinned to the upper-left bar.

import { el } from './lib.js';
import { downloadBackup } from './backup.js';
import { canRedo, canUndo, onHistoryChange, redo, redoLabel, undo, undoLabel } from './history.js';
import { openQuickAdd } from './quickadd.js';

const QAT_KEY = 'moneycraft.qat.v2';
const TOUCH_KEY = 'moneycraft.touch.v1';
const THEME_KEY = 'moneycraft.theme.v1';

const DEFAULT_PINS = ['undo', 'redo', 'quick-add', 'new-inv', 'planning', 'reports', 'backup', 'print'];

let currentCtx = null;
let currentOpenCommand = null;
let qatHost = null;

export function buildActionCatalog(ctx, openCommand) {
  return [
    {
      id: 'undo',
      icon: '↶',
      label: undoLabel() ? `Undo: ${undoLabel()} (Ctrl+Z)` : 'Undo (Ctrl+Z)',
      keywords: 'undo revert back ctrl z mistake',
      disabled: () => !canUndo(),
      run: () => void undo(ctx),
    },
    {
      id: 'redo',
      icon: '↷',
      label: redoLabel() ? `Redo: ${redoLabel()} (Ctrl+Y)` : 'Redo (Ctrl+Y)',
      keywords: 'redo reapply forward ctrl y',
      disabled: () => !canRedo(),
      run: () => void redo(ctx),
    },
    {
      id: 'quick-add',
      icon: '⚡',
      label: 'Quick Entry & Trial (Alt+A)',
      keywords: 'quick add spend expense income trial validate fast',
      run: () => openQuickAdd('expense'),
    },
    {
      id: 'new-tx',
      icon: '＋',
      label: 'New Transaction',
      keywords: 'spend income expense entry ledger register add',
      run: () => ctx.navigate('transactions?new=1'),
    },
    {
      id: 'new-inv',
      icon: '📄',
      label: 'New Invoice',
      keywords: 'bill customer sales receivable create',
      run: () => ctx.navigate('invoices?new=1'),
    },
    {
      id: 'new-bill',
      icon: '🧾',
      label: 'New Bill',
      keywords: 'vendor payable supplier expense invoice',
      run: () => ctx.navigate('bills?new=1'),
    },
    {
      id: 'planning',
      icon: '📅',
      label: 'Planning & Forecast',
      keywords: 'budget cashflow what-if scenario runway future bills',
      run: () => ctx.navigate('planning'),
    },
    {
      id: 'reports',
      icon: '📊',
      label: 'Reports & P&L',
      keywords: 'profit loss tax balance sheet net worth csv markdown',
      run: () => ctx.navigate('reports'),
    },
    {
      id: 'dashboard',
      icon: '🏠',
      label: 'Home Dashboard',
      keywords: 'overview snapshot balances accounts start',
      run: () => ctx.navigate('dashboard'),
    },
    {
      id: 'pos',
      icon: '🛒',
      label: 'POS / Till',
      keywords: 'point of sale register checkout cash',
      run: () => ctx.navigate('pos'),
    },
    {
      id: 'scan',
      icon: '📷',
      label: 'Scan Receipt',
      keywords: 'ocr document camera pdf upload',
      run: () => ctx.navigate('scan'),
    },
    {
      id: 'recurring',
      icon: '🔁',
      label: 'Recurring Rules',
      keywords: 'scheduled subscriptions repeat auto',
      run: () => ctx.navigate('recurring'),
    },
    {
      id: 'backup',
      icon: '💾',
      label: 'Download Backup',
      keywords: 'export json save archive snapshot',
      run: () => downloadBackup(),
    },
    {
      id: 'print',
      icon: '🖨',
      label: 'Print View',
      keywords: 'pdf paper report invoice print',
      run: () => window.print(),
    },
    {
      id: 'sync',
      icon: '↻',
      label: 'Sync Now',
      keywords: 'mariadb server push pull refresh',
      run: () => ctx.sync(),
    },
    {
      id: 'command',
      icon: '⌘',
      label: 'Command Line',
      keywords: 'cli terminal run tell me search',
      run: () => openCommand?.(),
    },
    {
      id: 'settings',
      icon: '⚙',
      label: 'Settings',
      keywords: 'accounts categories budgets connection server preferences',
      run: () => ctx.navigate('settings'),
    },
    {
      id: 'theme',
      icon: '☀',
      label: 'Toggle Light / Dark Theme',
      keywords: 'appearance mode white black office light dark',
      run: () => toggleTheme(),
    },
    {
      id: 'touch',
      icon: '👆',
      label: 'Toggle Touch Mode',
      keywords: 'tablet phone mobile compact desktop slim targets',
      run: () => toggleTouchMode(),
    },
  ];
}

export function getPinnedIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(QAT_KEY) || 'null');
    if (Array.isArray(raw)) return raw.filter((id) => typeof id === 'string');
  } catch {
    /* ignore */
  }
  return [...DEFAULT_PINS];
}

function savePinnedIds(ids) {
  try {
    localStorage.setItem(QAT_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

export function isPinned(id) {
  return getPinnedIds().includes(id);
}

export function togglePin(id) {
  const current = getPinnedIds();
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  savePinnedIds(next);
  renderQat();
  return next.includes(id);
}

export function getQuickActions() {
  if (!currentCtx) return [];
  return buildActionCatalog(currentCtx, currentOpenCommand);
}

/* ----------------------------------------------------- Theme & Touch Mode */

export function applyTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#f3f6fb' : '#0f1115');
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.textContent = resolved === 'light' ? '🌙' : '☀';
    btn.title = resolved === 'light' ? 'Switch to Dark theme' : 'Switch to Light Office theme';
    btn.setAttribute('aria-pressed', String(resolved === 'light'));
  }
}

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    /* ignore */
  }
  applyTheme(next);
  return next;
}

export function applyTouchMode(enabled) {
  document.body.classList.toggle('mc-touch', Boolean(enabled));
  const btn = document.getElementById('touch-toggle');
  if (btn) {
    btn.classList.toggle('active', Boolean(enabled));
    btn.setAttribute('aria-pressed', String(Boolean(enabled)));
    btn.title = enabled
      ? 'Touch Mode ON (larger targets) — click for slim Desktop mode'
      : 'Desktop Mode (slim) — click for Touch Mode';
  }
}

export function toggleTouchMode() {
  const next = !document.body.classList.contains('mc-touch');
  try {
    localStorage.setItem(TOUCH_KEY, next ? '1' : '0');
  } catch {
    /* ignore */
  }
  applyTouchMode(next);
  return next;
}

/* ----------------------------------------------------- QAT Rendering */

export function renderQat() {
  if (!qatHost || !currentCtx) return;
  const catalog = buildActionCatalog(currentCtx, currentOpenCommand);
  const pinned = getPinnedIds();
  const byId = new Map(catalog.map((item) => [item.id, item]));

  const buttons = pinned
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((item) => {
      const isDisabled = typeof item.disabled === 'function' && item.disabled();
      return el(
        'button',
        {
          type: 'button',
          class: 'qat-btn',
          title: item.label,
          'aria-label': item.label,
          disabled: isDisabled,
          onclick: () => item.run(),
        },
        item.icon,
      );
    });

  const menu = el(
    'details',
    { class: 'qat-customize' },
    el(
      'summary',
      {
        class: 'qat-btn qat-caret',
        title: 'Customize Quick Access Toolbar',
        'aria-label': 'Customize Quick Access Toolbar',
      },
      '▾',
    ),
    el(
      'div',
      { class: 'qat-menu', role: 'menu' },
      el('div', { class: 'qat-menu-title' }, 'Quick Access Toolbar'),
      ...catalog.map((item) => {
        const checked = pinned.includes(item.id);
        return el(
          'button',
          {
            type: 'button',
            class: `qat-menu-item${checked ? ' is-checked' : ''}`,
            role: 'menuitemcheckbox',
            'aria-checked': String(checked),
            onclick: (e) => {
              e.stopPropagation();
              togglePin(item.id);
            },
          },
          el('span', { class: 'qat-check' }, checked ? '✓' : ''),
          el('span', { class: 'qat-ico' }, item.icon),
          el('span', { class: 'qat-lbl' }, item.label),
        );
      }),
      el(
        'button',
        {
          type: 'button',
          class: 'qat-menu-reset',
          onclick: () => {
            savePinnedIds([...DEFAULT_PINS]);
            renderQat();
          },
        },
        'Reset defaults',
      ),
    ),
  );

  qatHost.replaceChildren(...buttons, menu);
}

export function initChrome({ ctx, openCommand }) {
  currentCtx = ctx;
  currentOpenCommand = openCommand;
  qatHost = document.getElementById('qat');

  // Restore theme & touch mode
  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    applyTheme(savedTheme === 'light' ? 'light' : 'dark');
    const savedTouch = localStorage.getItem(TOUCH_KEY);
    applyTouchMode(savedTouch === '1');
  } catch {
    applyTheme('dark');
    applyTouchMode(false);
  }

  document.getElementById('theme-toggle')?.addEventListener('click', () => toggleTheme());
  document.getElementById('touch-toggle')?.addEventListener('click', () => toggleTouchMode());
  document.getElementById('tellme-trigger')?.addEventListener('click', () => openCommand?.());

  // Close QAT customize menu when clicking outside or pressing Escape
  document.addEventListener('click', (event) => {
    const openMenu = document.querySelector('details.qat-customize[open]');
    if (openMenu && !openMenu.contains(event.target)) openMenu.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const openMenu = document.querySelector('details.qat-customize[open]');
      if (openMenu) openMenu.open = false;
    }
  });

  onHistoryChange(() => renderQat());
  renderQat();
}

// The command line: a panel available on every page (Ctrl+K, or the ribbon's
// Command button). It is only a shell around js/commands.js — the same engine
// is published as window.moneycraft.run() for an API or AI to drive.

import { el } from './lib.js';
import * as state from './state.js';
import { scheduleSync } from './sync.js';
import { COMMAND_HELP, runCommand } from './commands.js';
import { createUndoStore } from './undo.js';
import { getQuickActions, isPinned, togglePin } from './qat.js';

const HISTORY_KEY = 'moneycraft.command.history';

let history = [];
let historyAt = 0;
let panel = null;
let input = null;
let output = null;
let suggestionsEl = null;

function readHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (Array.isArray(saved)) history = saved.filter((row) => typeof row === 'string').slice(-50);
  } catch {
    history = [];
  }
}

function remember(text) {
  if (!text) return;
  history = [...history.filter((row) => row !== text), text].slice(-50);
  historyAt = history.length;
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    /* private mode: history just does not persist */
  }
}

function line(text, tone = '') {
  return el('div', { class: `cmd-line ${tone}`.trim() }, text);
}

function print(text, tone = '') {
  if (!output) return;
  output.append(line(text, tone));
  while (output.childElementCount > 200) output.firstElementChild?.remove();
  output.scrollTop = output.scrollHeight;
}

function printResult(result) {
  if (!result.ok) {
    print(`Error: ${result.error}`, 'error');
    if (/unknown command|usage|type help/i.test(result.error || '')) print('Type help for the command list.');
    return;
  }
  for (const text of result.lines || [result.summary]) print(text, 'ok');
  if (result.dryRun) print('Dry run: no rows were written.', 'muted');
}

function toggle() {
  if (!panel) return;
  if (panel.hidden) open();
  else close();
}

function renderSuggestions(query = '') {
  if (!suggestionsEl) return;
  const actions = getQuickActions();
  const q = String(query || '').trim().toLowerCase();
  const matches = q
    ? actions
        .filter((a) => `${a.label} ${a.keywords || ''}`.toLowerCase().includes(q))
        .slice(0, 6)
    : actions.slice(0, 6);

  if (!matches.length) {
    suggestionsEl.hidden = true;
    suggestionsEl.replaceChildren();
    return;
  }

  suggestionsEl.hidden = false;
  suggestionsEl.replaceChildren(
    ...matches.map((item) => {
      const pinned = isPinned(item.id);
      return el(
        'div',
        { class: 'cmd-suggest-row' },
        el(
          'button',
          {
            type: 'button',
            class: 'cmd-suggest-btn',
            onclick: () => {
              close();
              item.run();
            },
          },
          el('span', { class: 'cmd-suggest-ico' }, item.icon),
          el('span', { class: 'cmd-suggest-lbl' }, item.label),
        ),
        el(
          'button',
          {
            type: 'button',
            class: `cmd-pin-btn${pinned ? ' is-pinned' : ''}`,
            title: pinned ? 'Remove from Quick Access Toolbar' : 'Pin to Quick Access Toolbar',
            onclick: (e) => {
              e.stopPropagation();
              togglePin(item.id);
              renderSuggestions(input?.value || '');
            },
          },
          pinned ? '📌 Pinned' : '📌 Pin',
        ),
      );
    }),
  );
}

function open() {
  if (!panel) return;
  panel.hidden = false;
  input?.focus();
  renderSuggestions(input?.value || '');
  if (output && output.childElementCount === 0) {
    print('Tell Me & Command Line ready. Click a quick action above, or run a command:', 'muted');
    print('  balance', 'ok');
    print('  spend 12.50 at "Blue Bottle" from Chequing', 'ok');
  }
}

function close() {
  if (!panel) return;
  panel.hidden = true;
  input?.blur();
}

function build({ refresh }) {
  if (panel) return;

  input = el('input', {
    id: 'cmd-input',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    placeholder: 'Search actions (invoice, plan, print, theme) or run a command (spend 12.50…) — help',
    'aria-label': 'Tell me or command',
    oninput: (e) => renderSuggestions(e.target.value),
  });
  suggestionsEl = el('div', { class: 'cmd-suggest', id: 'cmd-suggest', hidden: true });
  output = el('div', { class: 'cmd-out', id: 'cmd-out', role: 'status', 'aria-live': 'polite' });

  const runButton = el(
    'button',
    { type: 'submit', class: 'btn primary cmd-run', title: 'Run (Enter)' },
    'Run',
  );
  const closeButton = el(
    'button',
    {
      type: 'button',
      class: 'btn ghost cmd-close',
      title: 'Close (Esc)',
      onclick: () => close(),
    },
    '✕',
  );

  const form = el(
    'form',
    { class: 'cmd-form', onsubmit: (event) => event.preventDefault() },
    el('span', { class: 'cmd-prompt' }, 'moneycraft ›'),
    input,
    runButton,
    closeButton,
  );

  panel = el(
    'section',
    { class: 'cmdbar no-print', id: 'cmdbar', hidden: true, 'aria-label': 'Tell me and command line' },
    el(
      'div',
      { class: 'cmd-head' },
      el('strong', {}, 'Tell me / Command line'),
      el('span', { class: 'cmd-hint' }, 'Ctrl+K or Alt+Q to open · Esc to close · 📌 pin actions to top bar'),
    ),
    form,
    suggestionsEl,
    output,
  );
  document.body.append(panel);

  const adapter = {
    data: state.data,
    commit: (...args) => state.commit(...args),
    commitMany: (...args) => state.commitMany(...args),
    schedule: scheduleSync,
    undo: createUndoStore({
      data: state.data,
      commitMany: state.commitMany,
    }),
  };

  async function execute(text) {
    const value = String(text || '').trim();
    if (!value) return;
    remember(value);
    print(`› ${value}`, 'prompt');
    const result = await runCommand(value, adapter);
    printResult(result);
    if (result.ok && !result.dryRun && result.records?.length) {
      scheduleSync();
      await refresh();
    }
    return result;
  }

  form.addEventListener('submit', () => {
    const value = input.value;
    input.value = '';
    void execute(value);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (!history.length) return;
    event.preventDefault();
    if (event.key === 'ArrowUp') historyAt = Math.max(historyAt - 1, 0);
    else historyAt = Math.min(historyAt + 1, history.length);
    input.value = history[historyAt] || '';
  });

  readHistory();
  historyAt = history.length;

  // The same executor for a person, an API or an AI. Returns JSON; no DOM.
  const current = window.moneycraft && typeof window.moneycraft === 'object' ? window.moneycraft : {};
  window.moneycraft = {
    ...current,
    run: async (value, options = {}) => {
      const result = await runCommand(value, adapter, options);
      if (result.ok && !result.dryRun && result.records?.length) {
        scheduleSync();
        await refresh();
      }
      return result;
    },
    help: () => COMMAND_HELP,
    open: () => open(),
    close: () => close(),
  };
}

export function createCommandBar({ refresh }) {
  build({ refresh });
  document.addEventListener('keydown', (event) => {
    const k = event.key.toLowerCase();
    if (((event.ctrlKey || event.metaKey) && !event.altKey && k === 'k') || (event.altKey && !event.ctrlKey && !event.metaKey && k === 'q')) {
      event.preventDefault();
      toggle();
    }
  });
  return { open, close, toggle };
}

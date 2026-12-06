// The command line: a panel available on every page (Ctrl+K, or the ribbon's
// Command button). It is only a shell around js/commands.js — the same engine
// is published as window.moneycraft.run() for an API or AI to drive.

import { el } from './lib.js';
import * as state from './state.js';
import { scheduleSync } from './sync.js';
import { COMMAND_HELP, runCommand } from './commands.js';
import { createUndoStore } from './undo.js';

const HISTORY_KEY = 'moneycraft.command.history';

let history = [];
let historyAt = 0;
let panel = null;
let input = null;
let output = null;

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

function open() {
  if (!panel) return;
  panel.hidden = false;
  input?.focus();
  if (output && output.childElementCount === 0) {
    print('Command line ready. Type help for the list, or try:', 'muted');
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
    placeholder: 'spend 12.50 at "Blue Bottle" from Chequing — or help',
    'aria-label': 'Command',
  });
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
    { class: 'cmdbar no-print', id: 'cmdbar', hidden: true, 'aria-label': 'Command line' },
    el(
      'div',
      { class: 'cmd-head' },
      el('strong', {}, 'Command line'),
      el('span', { class: 'cmd-hint' }, 'Ctrl+K to open · Esc to close · help for commands'),
    ),
    form,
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
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      toggle();
    }
  });
  return { open, close, toggle };
}

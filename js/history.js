// Global Ledger Undo / Redo manager (Ctrl+Z / Ctrl+Y / QAT / Edit Menu).
// Captures every user-initiated state.commitMany() and state.discard() batch
// so any transaction, invoice, bill, plan, or batch rule run can be undone
// and redone cleanly in one atomic IndexedDB transaction.

import * as state from './state.js';
import { scheduleSync } from './sync.js';

const MAX_STACK = 40;
const undoStack = [];
const redoStack = [];
const listeners = new Set();
let initialized = false;

function clone(row) {
  return row ? JSON.parse(JSON.stringify(row)) : null;
}

function summarize(changes) {
  if (!changes.length) return 'Edit';
  if (changes.length > 1) return `${changes.length} ${changes[0].entity} changes`;
  const c = changes[0];
  const row = c.after || c.before || {};
  const verb = !c.before ? 'Add' : c.after?.deleted ? 'Delete' : 'Update';
  const name = row.payee || row.name || row.number || row.description || c.entity;
  return `${verb} ${name}`;
}

function emit(notice = '') {
  for (const fn of listeners) fn({ canUndo: canUndo(), canRedo: canRedo(), undoLabel: undoLabel(), redoLabel: redoLabel(), notice });
}

export function onHistoryChange(fn) {
  listeners.add(fn);
  fn({ canUndo: canUndo(), canRedo: canRedo(), undoLabel: undoLabel(), redoLabel: redoLabel(), notice: '' });
  return () => listeners.delete(fn);
}

export function canUndo() {
  return undoStack.length > 0;
}

export function canRedo() {
  return redoStack.length > 0;
}

export function undoLabel() {
  return undoStack.length ? undoStack[undoStack.length - 1].label : '';
}

export function redoLabel() {
  return redoStack.length ? redoStack[redoStack.length - 1].label : '';
}

export function initHistory() {
  if (initialized) return;
  initialized = true;
  state.onCommit(({ changes }) => {
    if (!changes || !changes.length) return;
    undoStack.push({ label: summarize(changes), changes: changes.map((c) => ({ entity: c.entity, before: clone(c.before), after: clone(c.after) })) });
    if (undoStack.length > MAX_STACK) undoStack.shift();
    redoStack.length = 0;
    emit();
  });
}

export async function undo(ctx) {
  if (!undoStack.length) return false;
  const op = undoStack.pop();
  const entries = [...op.changes].reverse().map((c) => {
    if (!c.before) {
      // It was created -> soft-delete it
      return { entity: c.entity, row: { ...clone(c.after), deleted: true }, type: 'delete' };
    }
    // It was updated or deleted -> restore exact prior snapshot
    return { entity: c.entity, row: { ...clone(c.before), deleted: false }, type: 'update' };
  });
  await state.commitMany(entries, { history: false });
  redoStack.push(op);
  scheduleSync();
  await ctx?.refresh?.();
  emit(`↶ Undid: ${op.label}`);
  return true;
}

export async function redo(ctx) {
  if (!redoStack.length) return false;
  const op = redoStack.pop();
  const entries = op.changes.map((c) => {
    if (c.after?.deleted) {
      return { entity: c.entity, row: { ...clone(c.after), deleted: true }, type: 'delete' };
    }
    return {
      entity: c.entity,
      row: { ...clone(c.after), deleted: false },
      type: c.before ? 'update' : 'create',
    };
  });
  await state.commitMany(entries, { history: false });
  undoStack.push(op);
  scheduleSync();
  await ctx?.refresh?.();
  emit(`↷ Redid: ${op.label}`);
  return true;
}

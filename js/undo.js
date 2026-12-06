// Undo for command-line writes.
//
// A command records the rows it wrote, with the row that was there before it.
// Undoing a command removes rows it created and puts back rows it updated.
// Checkpoints are positions in that stack, so "undo to stocktake" reverses
// every command run since the checkpoint was set — it does not restore a full
// database snapshot.

import { ENTITY_STORE } from './store.js';

const KEY = 'moneycraft.undo.v1';
const LIMIT = 30;

function clone(row) {
  return row ? JSON.parse(JSON.stringify(row)) : null;
}

function read(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(KEY) || '');
    if (!parsed || !Array.isArray(parsed.commands)) return { commands: [], checkpoints: [] };
    return {
      commands: parsed.commands
        .filter((entry) => entry && Array.isArray(entry.entries))
        .slice(-LIMIT),
      checkpoints: Array.isArray(parsed.checkpoints) ? parsed.checkpoints : [],
    };
  } catch {
    return { commands: [], checkpoints: [] };
  }
}


export class UndoConflict extends Error {
  constructor(message) {
    super(message);
    this.name = 'UndoConflict';
  }
}

const META = new Set(['id', 'rev', 'createdAt', 'updatedAt', 'deleted']);

/** Compare row content, ignoring the revision bookkeeping every sync rewrites. */
function sameContent(left, right) {
  const fields = (row) =>
    Object.keys(row || {})
      .filter((key) => !META.has(key))
      .sort()
      .map((key) => [key, row[key]]);
  return JSON.stringify(fields(left)) === JSON.stringify(fields(right));
}

export function createUndoStore({
  storage = globalThis.localStorage,
  data,
  commitMany,
  limit = LIMIT,
} = {}) {
  let saved = { commands: [], checkpoints: [] };

  function persist() {
    try {
      storage?.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* storage full or private mode: undo works until reload */
    }
  }

  function trim() {
    while (saved.commands.length > limit) {
      saved.commands.shift();
      for (const point of saved.checkpoints) point.at -= 1;
    }
    saved.checkpoints = saved.checkpoints.filter((point) => point.at >= 0);
  }

  function load() {
    saved = read(storage);
    trim();
    return saved;
  }

  /**
   * Build the whole reversal first, then write it as one IndexedDB batch. If a
   * row changed after the command, refuse the reversal instead of quietly
   * overwriting the newer edit.
   */
  async function apply(commands) {
    if (typeof commitMany !== 'function') throw new Error('Undo is not connected to the books.');
    const entries = [];
    for (const command of [...commands].reverse()) {
      for (const entry of [...command.entries].reverse()) {
        const storeName = ENTITY_STORE[entry.entity];
        if (!storeName || !entry.id) continue;
        const live = (data?.[storeName] || []).find((row) => row.id === entry.id) || null;

        if (!entry.before) {
          // Created by the command. If it is already gone, there is nothing to
          // delete; if it changed, someone else owns it now.
          if (!live) continue;
          if (entry.after && !sameContent(live, entry.after)) {
            throw new UndoConflict(
              `Cannot undo: this ${entry.entity} was changed after the command. Undo the newer change first.`,
            );
          }
          entries.push({ entity: entry.entity, row: { ...live, deleted: true }, type: 'delete' });
          continue;
        }

        if (!live) {
          throw new UndoConflict(
            `Cannot undo: this ${entry.entity} was deleted after the command. Undo the newer change first.`,
          );
        }
        if (entry.after && !sameContent(live, entry.after)) {
          throw new UndoConflict(
            `Cannot undo: this ${entry.entity} was changed after the command. Undo the newer change first.`,
          );
        }
        entries.push({ entity: entry.entity, row: clone(entry.before), type: 'update' });
      }
    }
    if (entries.length) await commitMany(entries);
  }

  async function undo(count = 1) {
    load();
    const wanted = Math.max(1, Math.floor(Number(count) || 1));
    const n = Math.min(wanted, saved.commands.length);
    if (!n) return { count: 0, labels: [] };

    const removed = saved.commands.slice(saved.commands.length - n);
    await apply(removed);
    saved.commands.splice(saved.commands.length - n, n);
    saved.checkpoints = saved.checkpoints.filter((point) => point.at <= saved.commands.length);
    persist();
    return { count: n, labels: removed.map((command) => command.label) };
  }

  function checkpoint(name) {
    load();
    const label = String(name || '').trim().slice(0, 60) || `Checkpoint ${saved.checkpoints.length + 1}`;
    const existing = saved.checkpoints.find((point) => point.name.toLowerCase() === label.toLowerCase());
    const at = saved.commands.length;
    if (existing) existing.at = at;
    else saved.checkpoints.push({ name: label, at, atTime: new Date().toISOString() });
    persist();
    return { name: label, undoable: 0 };
  }

  async function undoTo(name) {
    load();
    const wanted = String(name || '').trim().toLowerCase();
    const point = [...saved.checkpoints]
      .reverse()
      .find((candidate) => candidate.name.toLowerCase() === wanted);
    if (!point) throw new Error(`No checkpoint named “${name}”. Type checkpoints to list them.`);
    const count = saved.commands.length - point.at;
    if (count <= 0) return { count: 0, labels: [], checkpoint: point.name };
    const outcome = await undo(count);
    return { ...outcome, checkpoint: point.name };
  }

  function list() {
    load();
    return saved.commands.map((command, index) => ({
      number: saved.commands.length - index,
      label: command.label,
      at: command.at,
    }));
  }

  function checkpoints() {
    load();
    return saved.checkpoints.map((point) => ({
      name: point.name,
      at: point.at,
      undoable: saved.commands.length - point.at,
    }));
  }

  function push(label, entries) {
    load();
    const rows = (entries || [])
      .filter((entry) => entry?.entity && entry?.id)
      .map((entry) => ({
        entity: entry.entity,
        id: entry.id,
        before: clone(entry.before),
        after: clone(entry.after),
      }));
    if (!rows.length) return null;
    saved.commands.push({
      label: String(label || 'command').slice(0, 300),
      at: new Date().toISOString(),
      entries: rows,
    });
    trim();
    persist();
    return saved.commands.length;
  }

  function clear() {
    saved = { commands: [], checkpoints: [] };
    persist();
  }

  load();

  return { push, undo, undoTo, checkpoint, list, checkpoints, clear };
}

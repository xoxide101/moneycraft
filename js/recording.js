// Capture the rows a command is about to write, so undo can put them back.
// Pure and DOM-free: the browser and the server-side command API both load it.

function clone(row) {
  return row ? JSON.parse(JSON.stringify(row)) : null;
}

export function recordingAdapter(adapter, writes) {
  const beforeOf = (id) => {
    for (const rows of Object.values(adapter.data || {})) {
      if (!Array.isArray(rows)) continue;
      const found = rows.find((row) => row.id === id && !row.deleted);
      if (found) return clone(found);
    }
    return null;
  };

  return {
    ...adapter,
    commit: async (entity, row, type) => {
      const before = beforeOf(row?.id);
      const saved = await adapter.commit(entity, row, type);
      writes.push({ entity, id: (saved || row)?.id, before, after: clone(saved || row) });
      return saved;
    },
    commitMany: async (entries) => {
      const before = entries.map((entry) => beforeOf(entry.row?.id));
      const saved = await adapter.commitMany(entries);
      entries.forEach((entry, index) => {
        const row = saved?.[index] || entry.row;
        writes.push({
          entity: entry.entity,
          id: row?.id,
          before: before[index],
          after: clone(row),
        });
      });
      return saved;
    },
  };
}

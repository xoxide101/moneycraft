// Syncraft strings: where a string meets a card, and the flow numbers of the
// tied work. Every function takes plain values, so a test can call it.

// A string attaches at one of eight places on a card: the four corners and the
// four middle edges.
export const LINK_SPOTS = [
  { key: 'tl', name: 'Top left', fx: 0, fy: 0 },
  { key: 'tm', name: 'Top middle', fx: 0.5, fy: 0 },
  { key: 'tr', name: 'Top right', fx: 1, fy: 0 },
  { key: 'rm', name: 'Right middle', fx: 1, fy: 0.5 },
  { key: 'br', name: 'Bottom right', fx: 1, fy: 1 },
  { key: 'bm', name: 'Bottom middle', fx: 0.5, fy: 1 },
  { key: 'bl', name: 'Bottom left', fx: 0, fy: 1 },
  { key: 'lm', name: 'Left middle', fx: 0, fy: 0.5 },
];

// Read a card rectangle from the card element when it is on screen. A card
// that is not drawn falls back to its saved place and size.
export function rectOf(note, el) {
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

// The flow map numbers the work like an outline: 1, 2 at the top, 1a and 1b
// under the first, 1a1 under that. The order follows the place on the board.
export function letterLabel(index) {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(97 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

export function flowMap(notes, links) {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const ups = new Map();
  for (const link of links) {
    if (!byId.has(link.from) || !byId.has(link.to)) continue;
    // A two-way pair is level: neither card sits under the other. A string that
    // closes a loop is left out too, so a chain still reads down.
    if (link.two || link.loop) continue;
    if (!ups.has(link.from)) ups.set(link.from, []);
    ups.get(link.from).push(link.to);
  }
  // A two-way pair sits level with itself. When one end hangs under a parent,
  // the other end joins it there, so both take a place under that parent.
  for (const link of links) {
    if (!link.two) continue;
    const a = ups.get(link.from) || [];
    const b = ups.get(link.to) || [];
    if (a.length === 1 && !b.length) ups.set(link.to, [a[0]]);
    else if (b.length === 1 && !a.length) ups.set(link.from, [b[0]]);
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
  // A pair joined only by a two-way string is tied work too, and each card of
  // the pair takes its own place.
  for (const link of links) if (link.two) {
    tied.add(link.from);
    tied.add(link.to);
  }
  const place = (a, b) => (a.y - b.y) || (a.x - b.x);
  const numbers = new Map();
  const order = [];
  const seen = new Set();
  // A group can hold an order of its own, made by a drag. That list wins over
  // the place on the board. A card that is not on the list keeps its place,
  // after the listed cards. No list means the place alone decides.
  const held = (parentId) => {
    const parent = parentId ? byId.get(parentId) : null;
    return parent && Array.isArray(parent.order) ? parent.order : null;
  };
  const walk = (list, prefix, depth, parentId) => {
    const pinned = held(parentId);
    list.sort((a, b) => {
      if (pinned) {
        const ia = pinned.indexOf(a.id);
        const ib = pinned.indexOf(b.id);
        const ra = ia < 0 ? Infinity : ia;
        const rb = ib < 0 ? Infinity : ib;
        if (ra !== rb) return ra < rb ? -1 : 1;
      }
      return place(a, b);
    });
    list.forEach((note, index) => {
      if (seen.has(note.id)) return;
      seen.add(note.id);
      const label = depth % 2 === 1 ? String(index + 1) : letterLabel(index);
      const number = prefix + label;
      numbers.set(note.id, number);
      order.push({ id: note.id, number, depth });
      walk(children.get(note.id) || [], number, depth + 1, note.id);
    });
  };
  walk(roots.filter((note) => tied.has(note.id)), '', 1, null);
  return { numbers, children, order };
}

export function spotPoint(rect, spot) {
  const at = LINK_SPOTS[spot] || LINK_SPOTS[0];
  return [rect.x + at.fx * rect.w, rect.y + at.fy * rect.h];
}

// Pick the spot on one card that looks at the middle of the other card.
export function nearestSpot(a, b) {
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

export function cleanSpot(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < LINK_SPOTS.length ? n : fallback;
}

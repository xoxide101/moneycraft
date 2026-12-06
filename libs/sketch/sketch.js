/*
 * sketch — the hand-made look, shared by the craft apps.
 *
 * Pure functions, no DOM, no dependencies. Every wobble is seeded from an id,
 * so a note or a box looks the same on every render and every reload.
 *
 * Apps do not import this file directly: scripts/sync-libs.sh vendors it into
 * <app>/js/vendor/sketch.js so each app stays a self-contained folder.
 */

export const round1 = (n) => Math.round(n * 10) / 10;

// A small deterministic random source.
export function randSource(seedText) {
  let h = 2166136261;
  for (const ch of String(seedText)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 10000) / 10000;
  };
}

// The angle a card or note sits at, in degrees. Uses the stored value when the
// app has one, otherwise a stable tilt derived from the id.
export function tiltOf(item) {
  if (typeof item.rot === 'number') return item.rot;
  const r = randSource(`rot-${item.id}`);
  return Math.round((r() * 3.6 - 1.8) * 10) / 10;
}

// Torn paper: a polygon with a little wobble on every edge, for CSS clip-path.
export function paperClip(id) {
  const r = randSource(`paper-${id}`);
  const j = (n) => Math.round(n * 10) / 10;
  const top = [0, 13, 29, 46, 63, 80, 92, 100].map((p) => `${j(p + r() * 1.2 - 0.6)}% ${j(r() * 1.2)}%`);
  const right = [14, 36, 60, 84].map((p) => `${j(100 - r() * 1.2)}% ${p}%`);
  const bottom = [100, 86, 70, 52, 34, 18, 8, 0].map((p) => `${j(p + r() * 1.2 - 0.6)}% ${j(100 - r() * 1.2)}%`);
  const left = [84, 60, 36, 14].map((p) => `${j(r() * 1.2)}% ${p}%`);
  return `polygon(${[...top, ...right, ...bottom, ...left].join(', ')})`;
}

// Wobbly rectangle: points along each edge, offset a little. Used for hand-drawn
// box outlines and for paper edges in the PNG export.
export function roughRectPoints(x, y, w, h, seedText, step = 30) {
  const r = randSource(`rough-${seedText}`);
  const points = [];
  const edge = (x1, y1, x2, y2) => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const count = Math.max(2, Math.round(length / step));
    for (let i = 0; i < count; i += 1) {
      const t = i / count;
      points.push([
        x1 + (x2 - x1) * t + (r() - 0.5) * 3.2,
        y1 + (y2 - y1) * t + (r() - 0.5) * 3.2,
      ]);
    }
  };
  edge(x, y, x + w, y);
  edge(x + w, y, x + w, y + h);
  edge(x + w, y + h, x, y + h);
  edge(x, y + h, x, y);
  return points;
}

// A closed SVG path from points.
export function pointsPath(points) {
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${round1(x)} ${round1(y)}`).join(' ')} Z`;
}

// A marker line, not a ruler: the link bows and the head is two strokes.
export function arrowSketch(p1, p2, id) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length;
  const ny = dx / length;
  const r = randSource(`arrow-${id}`);
  const bend = (0.05 + r() * 0.13) * length * (r() > 0.5 ? 1 : -1);
  const cx = (p1.x + p2.x) / 2 + nx * bend;
  const cy = (p1.y + p2.y) / 2 + ny * bend;
  const angle = Math.atan2(p2.y - cy, p2.x - cx);
  const head = Math.min(15, 8 + length * 0.06);
  const h1 = [p2.x - head * Math.cos(angle - 0.5), p2.y - head * Math.sin(angle - 0.5)];
  const h2 = [p2.x - head * Math.cos(angle + 0.5), p2.y - head * Math.sin(angle + 0.5)];
  return {
    curve: `M${round1(p1.x)} ${round1(p1.y)} Q${round1(cx)} ${round1(cy)} ${round1(p2.x)} ${round1(p2.y)}`,
    head: `M${round1(h1[0])} ${round1(h1[1])} L${round1(p2.x)} ${round1(p2.y)} L${round1(h2[0])} ${round1(h2[1])}`,
    control: { x: cx, y: cy },
  };
}

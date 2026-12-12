// Syncraft ink: the strokes drawn on a board, and the path that draws them.
// A stroke belongs to the board, so this module keeps no app state.

export const SVG_NS = 'http://www.w3.org/2000/svg';

// One path from the points of a stroke.
export function pathOf(points) {
  return (points || []).map((point, i) => (i ? 'L' : 'M') + point[0] + ' ' + point[1]).join('');
}

// One SVG path for one stroke.
export function strokeEl(stroke) {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathOf(stroke.points));
  path.setAttribute('stroke', stroke.color);
  path.setAttribute('stroke-width', String(stroke.width));
  return path;
}

// Draw the strokes of the open board on the ink layer. The picked stroke gets
// a dashed halo, so a drawing shows it is selected.
export function drawInk(layer, strokes, penOn, active = -1) {
  const nodes = [];
  (strokes || []).forEach((stroke, index) => {
    nodes.push(strokeEl(stroke));
    if (index === active) {
      const halo = strokeEl(stroke);
      halo.classList.add('ink-halo');
      nodes.push(halo);
    }
  });
  layer.replaceChildren(...nodes);
  layer.classList.toggle('pen', Boolean(penOn));
}

// Add a finished stroke to a board.
export function addStroke(board, stroke) {
  if (!board || !stroke) return false;
  if (!Array.isArray(board.ink)) board.ink = [];
  board.ink.push(stroke);
  return true;
}

// Take the last stroke off a board. A board with no ink keeps empty.
export function popStroke(board) {
  if (!board || !Array.isArray(board.ink) || !board.ink.length) return false;
  board.ink.pop();
  return true;
}

// Clear every stroke of a board.
export function clearStrokes(board) {
  if (!board || !Array.isArray(board.ink) || !board.ink.length) return false;
  board.ink = [];
  return true;
}

// A 3D look at one board: the cards of the board as planes, and the strings
// between them. The depth of a card comes from its place in the tree, so a
// chain reads away from you. The data is read only: this view changes nothing.

const TAU = Math.PI * 2;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// Dark ink for the words on a card, from the card colour.
function inkFor(hex) {
  const raw = String(hex || '#fef3c7').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const light = 0.299 * r + 0.587 * g + 0.114 * b;
  return light > 150 ? '#1f2228' : '#fffdf6';
}

export function openSpace(data) {
  const { cards, links, depthOf, title } = data;
  if (!cards.length) return null;
  const byId = new Map(cards.map((card) => [card.id, card]));
  // Centre the board on the middle of its cards, and scale it to the screen.
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const card of cards) {
    minX = Math.min(minX, card.x); minY = Math.min(minY, card.y);
    maxX = Math.max(maxX, card.x + card.w); maxY = Math.max(maxY, card.y + card.h);
  }
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const span = Math.max(maxX - minX, maxY - minY, 400);
  // One factor for the places and for the sizes, so the cards keep their gaps.
  const k = 900 / span;
  const nodes = cards.map((card) => {
    const z = clamp((depthOf(card.id) || 0) * -190, -1100, 260);
    return {
      id: card.id,
      title: card.title || 'Card',
      num: card.num || '',
      color: card.color,
      w: clamp(card.w * k, 40, 210),
      h: clamp(card.h * k, 30, 150),
      x: (card.x + card.w / 2 - midX) * k,
      y: (card.y + card.h / 2 - midY) * k,
      z,
    };
  });
  const edges = links
    .filter((link) => byId.has(link.from) && byId.has(link.to))
    .map((link) => ({ from: link.from, to: link.to, color: link.color || '#8a5526', two: Boolean(link.two), loop: Boolean(link.loop) }));

  const overlay = document.createElement('div');
  overlay.className = 'space3d';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', '3D map of ' + title);
  overlay.innerHTML = `
    <div class="space3d-head">
      <strong>${title}</strong>
      <span class="space3d-hint">Drag to turn · wheel to zoom · click a card</span>
      <button type="button" class="btn" data-space-reset>Reset</button>
      <button type="button" class="btn" data-space-close>Close</button>
    </div>
    <canvas class="space3d-canvas"></canvas>
    <div class="space3d-foot" hidden></div>
  `;
  const canvas = overlay.querySelector('canvas');
  const foot = overlay.querySelector('.space3d-foot');
  const ctx = canvas.getContext('2d');
  let yaw = -0.55;
  let pitch = 0.32;
  let zoom = 1.15;
  let drag = null;
  let chosen = null;
  let raf = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * scale));
    canvas.height = Math.max(1, Math.round(rect.height * scale));
    draw();
  };

  // Turn a point of the space into a point of the screen.
  const project = (node) => {
    const cosY = Math.cos(yaw); const sinY = Math.sin(yaw);
    const x1 = node.x * cosY - node.z * sinY;
    const z1 = node.x * sinY + node.z * cosY;
    const cosP = Math.cos(pitch); const sinP = Math.sin(pitch);
    const y1 = node.y * cosP - z1 * sinP;
    const z2 = node.y * sinP + z1 * cosP;
    const px = canvas.width / 2;
    const py = canvas.height / 2;
    const s = zoom * 2600 / (2600 + z2);
    return { x: px + x1 * s, y: py + y1 * s, s, z: z2 };
  };

  function roundRect(x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function lines(text, maxWidth, maxLines) {
    const words = String(text).split(/\s+/).filter(Boolean);
    const out = [];
    let line = '';
    for (const word of words) {
      const next = line ? line + ' ' + word : word;
      if (ctx.measureText(next).width <= maxWidth || !line) {
        line = next;
      } else {
        out.push(line);
        line = word;
        if (out.length === maxLines) break;
      }
    }
    if (out.length < maxLines && line) out.push(line);
    if (out.length === maxLines) {
      const rest = words.join(' ');
      if (ctx.measureText(out[maxLines - 1]).width > maxWidth || rest !== out.join(' ')) {
        let last = out[maxLines - 1];
        while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
        out[maxLines - 1] = last + '…';
      }
    }
    return out;
  }

  function draw() {
    raf = 0;
    const scale = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const seen = new Map();
    for (const node of nodes) seen.set(node.id, project(node));

    // The strings first, so a card covers its own end.
    for (const edge of edges) {
      const a = seen.get(edge.from);
      const b = seen.get(edge.to);
      if (!a || !b) continue;
      const hot = chosen && (edge.from === chosen || edge.to === chosen);
      ctx.strokeStyle = edge.color;
      ctx.globalAlpha = hot ? 0.95 : 0.5;
      ctx.lineWidth = (edge.two ? 3.2 : 2) * scale * Math.min(1.4, (a.s + b.s) / 2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (edge.loop) {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(255,253,246,0.85)';
        const r = 11 * scale;
        ctx.beginPath();
        ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, r, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#7a4a22';
        ctx.font = `${Math.round(13 * scale)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('↺', (a.x + b.x) / 2, (a.y + b.y) / 2 + 1 * scale);
      }
    }
    ctx.globalAlpha = 1;

    // Then the cards, the farthest first.
    const order = [...nodes].sort((a, b) => seen.get(b.id).z - seen.get(a.id).z);
    for (const node of order) {
      const at = seen.get(node.id);
      const w = node.w * at.s;
      const h = node.h * at.s;
      if (w < 8 || h < 8) continue;
      const left = at.x - w / 2;
      const top = at.y - h / 2;
      ctx.globalAlpha = clamp(1.25 - at.z / 4200, 0.35, 1);
      ctx.fillStyle = node.color || '#fef3c7';
      roundRect(left, top, w, h, 6 * scale);
      ctx.fill();
      if (chosen === node.id) {
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 3 * scale;
        ctx.stroke();
      }
      if (w > 54 && h > 34) {
        const pad = 7 * scale;
        ctx.fillStyle = inkFor(node.color);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const size = clamp(13 * scale * at.s, 9 * scale, 22 * scale);
        ctx.font = `600 ${Math.round(size)}px system-ui, sans-serif`;
        const rows = lines(node.title, w - pad * 2, h > 90 * at.s ? 4 : 2);
        rows.forEach((row, index) => ctx.fillText(row, left + pad, top + pad + index * size * 1.22));
        if (node.num && w > 90) {
          ctx.font = `${Math.round(size * 0.82)}px ui-monospace, monospace`;
          ctx.globalAlpha *= 0.75;
          ctx.fillText(node.num, left + pad, top + h - pad - size);
          ctx.globalAlpha = clamp(1.25 - at.z / 4200, 0.35, 1);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(draw);
  };

  const pick = (event) => {
    const rect = canvas.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    const x = (event.clientX - rect.left) * scale;
    const y = (event.clientY - rect.top) * scale;
    const order = [...nodes].sort((a, b) => project(a).z - project(b).z);
    for (const node of order) {
      const at = project(node);
      const w = node.w * at.s;
      const h = node.h * at.s;
      if (Math.abs(x - at.x) <= w / 2 && Math.abs(y - at.y) <= h / 2) return node;
    }
    return null;
  };

  const showFoot = (node) => {
    if (!node) {
      foot.hidden = true;
      foot.textContent = '';
      return;
    }
    const out = edges.filter((edge) => edge.from === node.id || edge.to === node.id).length;
    foot.hidden = false;
    foot.textContent = (node.num ? node.num + ' · ' : '') + node.title + ' — ' + out + (out === 1 ? ' string' : ' strings') + '.';
  };

  const onDown = (event) => {
    drag = { x: event.clientX, y: event.clientY, yaw, pitch, moved: false };
    canvas.setPointerCapture(event.pointerId);
  };
  const onMove = (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    yaw = drag.yaw + dx * 0.006;
    pitch = clamp(drag.pitch - dy * 0.005, -1.15, 1.15);
    schedule();
  };
  const onUp = (event) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    try { canvas.releasePointerCapture(event.pointerId); } catch (e) { /* the pointer is gone */ }
    if (moved) return;
    const node = pick(event);
    chosen = node ? node.id : null;
    showFoot(node);
    schedule();
  };
  const onWheel = (event) => {
    event.preventDefault();
    zoom = clamp(zoom * (event.deltaY < 0 ? 1.08 : 0.93), 0.35, 3);
    schedule();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'ArrowLeft') yaw -= 0.12;
    else if (event.key === 'ArrowRight') yaw += 0.12;
    else if (event.key === 'ArrowUp') pitch = clamp(pitch + 0.1, -1.15, 1.15);
    else if (event.key === 'ArrowDown') pitch = clamp(pitch - 0.1, -1.15, 1.15);
    else if (event.key === '+' || event.key === '=') zoom = clamp(zoom * 1.1, 0.35, 3);
    else if (event.key === '-') zoom = clamp(zoom / 1.1, 0.35, 3);
    else return;
    event.preventDefault();
    schedule();
  };

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', resize);
    overlay.remove();
    document.body.classList.remove('space3d-on');
    if (typeof data.onClose === 'function') data.onClose();
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  overlay.querySelector('[data-space-close]').addEventListener('click', close);
  overlay.querySelector('[data-space-reset]').addEventListener('click', () => {
    yaw = -0.55;
    pitch = 0.32;
    zoom = 1.15;
    chosen = null;
    showFoot(null);
    draw();
  });
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', resize);
  document.body.append(overlay);
  document.body.classList.add('space3d-on');
  overlay.querySelector('[data-space-close]').focus();
  resize();
  return { close };
}

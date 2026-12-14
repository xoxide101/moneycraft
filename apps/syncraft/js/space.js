// A 3D look at one board: the cards of the board as planes, and the strings
// between them. The most linked card, or the top of the tree, sits in the
// middle; its branches circle it, and each branch carries its own small
// system. A card with no path to the middle becomes a satellite. This view
// changes nothing on the board.

const TAU = Math.PI * 2;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function esc(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// A number that stays the same for one card id.
function hash(id) {
  let h = 2166136261;
  const text = String(id);
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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

  // The strings, and the neighbours of each card.
  const edges = links
    .filter((link) => byId.has(link.from) && byId.has(link.to))
    .map((link) => ({ from: link.from, to: link.to, color: link.color || '#8a5526', two: Boolean(link.two), loop: Boolean(link.loop), label: link.label || '' }));
  const arms = new Map(cards.map((card) => [card.id, []]));
  for (const edge of edges) {
    if (edge.loop) continue;
    arms.get(edge.from).push(edge.to);
    arms.get(edge.to).push(edge.from);
  }
  const depthOfCard = (id) => (typeof depthOf === 'function' ? depthOf(id) || 0 : 0);

  // The middle: the card with most strings, and the top of a chain on a tie.
  let core = cards[0];
  let best = -Infinity;
  for (const card of cards) {
    const depth = depthOfCard(card.id) || 0;
    const topped = card.num === '1' ? 2 : 0;
    const score = arms.get(card.id).length * 100 + topped - depth;
    if (score > best) { best = score; core = card; }
  }

  // Walk out from the middle along the strings.
  const parent = new Map([[core.id, null]]);
  const queue = [core.id];
  for (let i = 0; i < queue.length; i += 1) {
    for (const next of arms.get(queue[i])) {
      if (!parent.has(next)) { parent.set(next, queue[i]); queue.push(next); }
    }
  }
  const kids = new Map();
  for (const [id, pid] of parent) {
    if (!pid) continue;
    if (!kids.has(pid)) kids.set(pid, []);
    kids.get(pid).push(id);
  }

  // The first branches ride on a ring around the middle, half of them above
  // the plane and half below. Each branch then grows its own small system:
  // its cards sit in a ball around the card that holds them.
  // A small board keeps a small ring, so the middle does not float alone.
  const RING = clamp(150 + cards.length * 6, 190, 340);
  const STEP = clamp(110 + cards.length * 3, 130, 210);
  const place = new Map();
  place.set(core.id, { x: 0, y: 0, z: 0, angle: 0, elevation: 0 });
  const lay = (pid, sector, level) => {
    const list = (kids.get(pid) || []).slice();
    if (!list.length) return;
    const from = place.get(pid);
    const root = pid === core.id;
    const width = root ? TAU : Math.max(0.85, sector);
    const slice = width / Math.max(1, list.length);
    list.forEach((id, index) => {
      const jitter = ((hash(id) % 60) - 30) / 380;
      const angle = root
        ? (index / list.length) * TAU + jitter
        : from.angle - width / 2 + slice * (index + 0.5) + jitter;
      const elevation = root
        ? (index % 2 ? 1 : -1) * (0.55 + (hash(id) % 26) / 55)
        : clamp(from.elevation * 0.6 + Math.sin(angle * 1.7 + index) * 0.55, -1.1, 1.1);
      // Each step out is a little shorter, so a long chain keeps a small map.
      const distance = root ? RING : STEP * Math.pow(0.82, level) * (0.85 + (hash(id) % 28) / 90);
      const x = from.x + Math.cos(angle) * Math.cos(elevation) * distance;
      const y = from.y + Math.sin(elevation) * distance * 1.25;
      const z = from.z + Math.sin(angle) * Math.cos(elevation) * distance;
      place.set(id, { x, y, z, angle, elevation });
      lay(id, slice, level + 1);
    });
  };
  lay(core.id, TAU, 0);

  // A card with no path to the middle is a satellite on an outer shell.
  const loose = cards.filter((card) => !place.has(card.id));
  let maxRadius = RING;
  for (const at of place.values()) maxRadius = Math.max(maxRadius, Math.hypot(at.x, at.z, at.y));
  loose.forEach((card, index) => {
    const angle = (index / Math.max(1, loose.length)) * TAU + 0.35;
    const elevation = ((hash(card.id) % 180) - 90) / 110;
    const radius = maxRadius + 180;
    place.set(card.id, {
      x: Math.cos(angle) * Math.cos(elevation) * radius,
      y: Math.sin(elevation) * radius,
      z: Math.sin(angle) * Math.cos(elevation) * radius,
      angle,
      elevation,
      satellite: true,
    });
  });
  if (loose.length) maxRadius += 180;

  const nodes = cards.map((card) => {
    const at = place.get(card.id);
    const isCore = card.id === core.id;
    const scale = isCore ? 0.6 : at.satellite ? 0.38 : 0.5;
    return {
      id: card.id,
      title: card.title || 'Card',
      num: card.num || '',
      color: card.color,
      w: clamp(card.w * scale, isCore ? 110 : 62, isCore ? 220 : 190),
      h: clamp(card.h * scale, isCore ? 80 : 38, isCore ? 150 : 130),
      x: at.x,
      y: at.y,
      z: at.z,
      core: isCore,
      satellite: Boolean(at.satellite),
      text: String(card.text || ''),
      kind: String(card.kind || ''),
    };
  });

  const overlay = document.createElement('div');
  overlay.className = 'space3d';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', '3D map of ' + title);
  overlay.innerHTML = `
    <div class="space3d-head">
      <strong>${esc(title)}</strong>
      <span class="space3d-hint">Centre: ${esc(core.title || 'Card')} · drag to turn · wheel to zoom · click a card</span>
      <button type="button" class="btn" data-space-reset>Reset</button>
      <button type="button" class="btn" data-space-close>Close</button>
    </div>
    <canvas class="space3d-canvas"></canvas>
    <div class="space3d-tip" hidden></div>
    <div class="space3d-foot" hidden></div>
  `;
  const canvas = overlay.querySelector('canvas');
  const foot = overlay.querySelector('.space3d-foot');
  const tip = overlay.querySelector('.space3d-tip');
  const hint = overlay.querySelector('.space3d-hint');
  const restHint = hint.textContent;
  const ctx = canvas.getContext('2d');
  let yaw = -0.55;
  let pitch = 0.42;
  let zoom = 1;
  let fit = 0.5;
  let drag = null;
  let chosen = null;
  let hoverId = null;
  let focusId = null;
  let raf = 0;

  const nodeOf = (id) => nodes.find((node) => node.id === id) || null;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * scale));
    canvas.height = Math.max(1, Math.round(rect.height * scale));
    draw();
  };

  // Turn a point of the space into a point of the screen. The view turns
  // around the picked card, so its place is taken off every point.
  const projectPoint = (x, y, z) => {
    const focus = focusId ? nodeOf(focusId) : null;
    const fx = x - (focus ? focus.x : 0);
    const fy = y - (focus ? focus.y : 0);
    const fz = z - (focus ? focus.z : 0);
    const cosY = Math.cos(yaw); const sinY = Math.sin(yaw);
    const x1 = fx * cosY - fz * sinY;
    const z1 = fx * sinY + fz * cosY;
    const cosP = Math.cos(pitch); const sinP = Math.sin(pitch);
    const y1 = fy * cosP - z1 * sinP;
    const z2 = fy * sinP + z1 * cosP;
    const s = zoom * fit * 4200 / (4200 + z2);
    return { x: canvas.width / 2 + x1 * s, y: canvas.height / 2 + y1 * s, s, z: z2 };
  };
  const project = (node) => projectPoint(node.x, node.y, node.z);

  // The scale that keeps the whole map on the screen, for the angle in use.
  const measureFit = () => {
    const focus = focusId ? nodeOf(focusId) : null;
    const ox = focus ? focus.x : 0;
    const oy = focus ? focus.y : 0;
    const oz = focus ? focus.z : 0;
    const cosY = Math.cos(yaw); const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch); const sinP = Math.sin(pitch);
    // A focused card fills the view with its own neighbours, not the whole map.
    let watched = nodes;
    if (focusId) {
      const keep = new Set([focusId]);
      for (const edge of edges) {
        if (edge.from === focusId) keep.add(edge.to);
        else if (edge.to === focusId) keep.add(edge.from);
      }
      const near = nodes.filter((node) => keep.has(node.id));
      if (near.length > 1) watched = near;
    }
    let extX = 1;
    let extY = 1;
    for (const node of watched) {
      const nx = node.x - ox;
      const nz = node.z - oz;
      const x1 = nx * cosY - nz * sinY;
      const z1 = nx * sinY + nz * cosY;
      const y1 = (node.y - oy) * cosP - z1 * sinP;
      const half = Math.hypot(node.w, node.h) / 2;
      extX = Math.max(extX, Math.abs(x1) + half);
      extY = Math.max(extY, Math.abs(y1) + half);
    }
    const side = Math.min(canvas.width, canvas.height);
    return clamp(Math.min((canvas.width / 2 - 30) / extX, (side / 2 - 30) / extY), 0.08, 8);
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

  // The ring of the first branches.
  const rings = [RING];

  function draw() {
    raf = 0;
    const scale = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    fit = measureFit();
    const seen = new Map();
    for (const node of nodes) seen.set(node.id, project(node));

    // A faint ring for each step out from the middle.
    ctx.strokeStyle = 'rgba(138, 85, 38, 0.16)';
    ctx.lineWidth = 1.2 * scale;
    for (const radius of rings) {
      ctx.beginPath();
      for (let i = 0; i <= 96; i += 1) {
        const angle = (i / 96) * TAU;
        const at = projectPoint(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
        if (i === 0) ctx.moveTo(at.x, at.y);
        else ctx.lineTo(at.x, at.y);
      }
      ctx.stroke();
    }

    // The core gets a soft glow, so the middle reads at a glance.
    const coreAt = seen.get(core.id);
    if (coreAt) {
      const glow = ctx.createRadialGradient(coreAt.x, coreAt.y, 0, coreAt.x, coreAt.y, 190 * scale * coreAt.s);
      glow.addColorStop(0, 'rgba(180, 83, 9, 0.22)');
      glow.addColorStop(1, 'rgba(180, 83, 9, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(coreAt.x, coreAt.y, 190 * scale * coreAt.s, 0, TAU);
      ctx.fill();
    }

    // The strings first, so a card covers its own end.
    for (const edge of edges) {
      const a = seen.get(edge.from);
      const b = seen.get(edge.to);
      if (!a || !b) continue;
      const hot = chosen && (edge.from === chosen || edge.to === chosen);
      ctx.strokeStyle = edge.color;
      ctx.globalAlpha = hot ? 0.95 : chosen ? 0.22 : 0.45;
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
    // The words of a relationship. They show for the picked card, or for the
    // whole map when no card is picked.
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(12 * scale)}px system-ui, sans-serif`;
    for (const edge of edges) {
      if (!edge.label) continue;
      const a = seen.get(edge.from);
      const b = seen.get(edge.to);
      if (!a || !b) continue;
      const hot = chosen && (edge.from === chosen || edge.to === chosen);
      if (chosen && !hot) continue;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.globalAlpha = hot ? 0.95 : 0.62;
      ctx.lineWidth = 3.5 * scale;
      ctx.strokeStyle = '#12141a';
      ctx.strokeText(edge.label, mx, my);
      ctx.fillStyle = '#f4ead6';
      ctx.fillText(edge.label, mx, my);
    }
    ctx.globalAlpha = 1;

    // Then the cards, the farthest first.
    const order = [...nodes].sort((a, b) => seen.get(b.id).z - seen.get(a.id).z);
    for (const node of order) {
      const at = seen.get(node.id);
      const w = node.w * at.s;
      const h = node.h * at.s;
      // A card too small to read keeps a dot, so it is still seen and picked.
      if (w < 8 || h < 8) {
        ctx.globalAlpha = clamp(1.2 - at.z / 4200, 0.4, 1);
        ctx.fillStyle = node.color || '#fef3c7';
        ctx.beginPath();
        ctx.arc(at.x, at.y, 3.2 * scale, 0, TAU);
        ctx.fill();
        if (hoverId === node.id || chosen === node.id) {
          ctx.strokeStyle = '#f2c14e';
          ctx.lineWidth = 2 * scale;
          ctx.beginPath();
          ctx.arc(at.x, at.y, 6 * scale, 0, TAU);
          ctx.stroke();
        }
        continue;
      }
      const left = at.x - w / 2;
      const top = at.y - h / 2;
      const fade = clamp(1.25 - at.z / 4200, 0.32, 1);
      ctx.globalAlpha = node.satellite ? fade * 0.8 : fade;
      ctx.fillStyle = node.color || '#fef3c7';
      roundRect(left, top, w, h, 6 * scale);
      ctx.fill();
      if (node.core) {
        ctx.strokeStyle = 'rgba(180, 83, 9, 0.85)';
        ctx.lineWidth = 2.5 * scale;
        ctx.stroke();
      }
      if (chosen === node.id) {
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 3 * scale;
        ctx.stroke();
      }
      if (hoverId === node.id && chosen !== node.id) {
        ctx.strokeStyle = '#f2c14e';
        ctx.lineWidth = 2.5 * scale;
        ctx.stroke();
      }
      // The card the view turns around keeps a ring, so the middle is clear.
      if (focusId === node.id) {
        ctx.strokeStyle = 'rgba(242, 193, 78, 0.9)';
        ctx.lineWidth = 2 * scale;
        ctx.setLineDash([6 * scale, 5 * scale]);
        roundRect(left - 6 * scale, top - 6 * scale, w + 12 * scale, h + 12 * scale, 9 * scale);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (w > 44 && h > 26) {
        const pad = 6 * scale;
        ctx.fillStyle = inkFor(node.color);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const size = clamp(12 * scale * at.s, 8 * scale, 20 * scale);
        ctx.font = `600 ${Math.round(size)}px system-ui, sans-serif`;
        const rows = lines(node.title, w - pad * 2, h > 80 * at.s ? 4 : 2);
        rows.forEach((row, index) => ctx.fillText(row, left + pad, top + pad + index * size * 1.22));
        if (node.num && w > 100) {
          ctx.font = `${Math.round(size * 0.82)}px ui-monospace, monospace`;
          ctx.globalAlpha *= 0.75;
          ctx.fillText(node.num, left + pad, top + h - pad - size);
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
      // A small card still needs a big enough target for a finger or a mouse.
      const w = Math.max(node.w * at.s, 20 * scale);
      const h = Math.max(node.h * at.s, 20 * scale);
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
    const where = node.core ? ' The centre of this map.' : node.satellite ? ' No string to the centre.' : '';
    const turn = focusId === node.id ? ' The view turns around this card.' : '';
    foot.hidden = false;
    foot.textContent = (node.num ? node.num + ' · ' : '') + node.title + ' — ' + out + (out === 1 ? ' string' : ' strings') + '.' + where + turn;
  };

  // The card under the pointer tells its own story, even when it is a dot.
  const showTip = (node, event) => {
    if (!node) {
      tip.hidden = true;
      return;
    }
    const strings = edges.filter((edge) => edge.from === node.id || edge.to === node.id).length;
    const where = node.core ? 'the centre of this map' : node.satellite ? 'no string to the centre' : 'in a branch';
    const parts = [
      '<b>' + esc((node.num ? node.num + ' · ' : '') + node.title) + '</b>',
      esc(strings + (strings === 1 ? ' string' : ' strings') + ' · ' + where),
    ];
    if (node.kind) parts.push(esc('Note type: ' + node.kind));
    if (node.text) parts.push('<i>' + esc(node.text.slice(0, 180)) + '</i>');
    tip.innerHTML = parts.join('<br>');
    tip.hidden = false;
    const box = overlay.getBoundingClientRect();
    const left = Math.max(8, Math.min(event.clientX - box.left + 16, box.width - tip.offsetWidth - 10));
    const top = Math.max(8, Math.min(event.clientY - box.top + 16, box.height - tip.offsetHeight - 10));
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  };

  const onDown = (event) => {
    drag = { x: event.clientX, y: event.clientY, yaw, pitch, moved: false };
    canvas.setPointerCapture(event.pointerId);
  };
  const onMove = (event) => {
    if (!drag) {
      const node = pick(event);
      const id = node ? node.id : null;
      if (id !== hoverId) {
        hoverId = id;
        canvas.style.cursor = id ? 'pointer' : 'grab';
        schedule();
      }
      showTip(node, event);
      return;
    }
    tip.hidden = true;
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
    // A click makes the card the middle of the turn. A click on the empty
    // space puts the middle back.
    focusId = node ? node.id : null;
    hint.textContent = node
      ? 'Focus: ' + (node.num ? node.num + ' · ' : '') + node.title + ' · drag to turn · wheel to zoom · click the empty space to go back'
      : restHint;
    showFoot(node);
    tip.hidden = true;
    schedule();
  };
  const onWheel = (event) => {
    event.preventDefault();
    zoom = clamp(zoom * (event.deltaY < 0 ? 1.08 : 0.93), 0.35, 6);
    schedule();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'ArrowLeft') yaw -= 0.12;
    else if (event.key === 'ArrowRight') yaw += 0.12;
    else if (event.key === 'ArrowUp') pitch = clamp(pitch + 0.1, -1.15, 1.15);
    else if (event.key === 'ArrowDown') pitch = clamp(pitch - 0.1, -1.15, 1.15);
    else if (event.key === '+' || event.key === '=') zoom = clamp(zoom * 1.1, 0.35, 6);
    else if (event.key === '-') zoom = clamp(zoom / 1.1, 0.35, 6);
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
  canvas.addEventListener('pointerleave', () => {
    hoverId = null;
    tip.hidden = true;
    schedule();
  });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  overlay.querySelector('[data-space-close]').addEventListener('click', close);
  overlay.querySelector('[data-space-reset]').addEventListener('click', () => {
    yaw = -0.55;
    pitch = 0.42;
    zoom = 1;
    chosen = null;
    focusId = null;
    hint.textContent = restHint;
    showFoot(null);
    tip.hidden = true;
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

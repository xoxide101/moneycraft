/* MoneyCraft Financial Data Layering Engine (js/moneycraft-studio-layers.js)
 * Provides layered visibility & presentation controls across MoneyCraft views:
 * - Semantic Financial Data Layers (Cash & Banking, Income & Invoices, Expenses & Bills,
 *   Tax & Compliance, Forecasts & Budgets)
 * - Privacy / Presentation Mask Layer (blurs dollar figures until hovered)
 * - Pro Compact Ledger Density mode */
(function () {
  'use strict';

  const KEY = 'moneycraft-data-layers-v1';
  const LAYERS = [
    { id: 'cash', name: 'Cash & Banking', color: '#0d9488', rx: /\b(cash|checking|savings|bank|balance|account|transfer|reconcil)/i },
    { id: 'income', name: 'Income & Invoices', color: '#16a34a', rx: /\b(income|revenue|invoice|sales|deposit|receivable|client|paid|payment received)/i },
    { id: 'expenses', name: 'Expenses & Bills', color: '#dc2626', rx: /\b(expense|bill|purchase|vendor|cost|subscription|rent|payroll|utilities|refund)/i },
    { id: 'tax', name: 'Tax & Compliance', color: '#d97706', rx: /\b(tax|deduct|irs|vat|gst|audit|1099|withholding)/i },
    { id: 'forecast', name: 'Budgets & Forecasts', color: '#6366f1', rx: /\b(budget|forecast|goal|recurring|planned|projection|target)/i },
  ];

  let state = { compact: false, privacy: false, hidden: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') state = { ...state, ...saved };
  } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };

  function applyLayers() {
    document.body.classList.toggle('mc-compact-ledger', !!state.compact);
    document.body.classList.toggle('mc-privacy-mask', !!state.privacy);

    const view = document.getElementById('view');
    if (!view) return;

    // Privacy Mask: tag currency cells/values cleanly
    view.querySelectorAll('td, .stat-value, .kpi-value, .metric, strong, .amount').forEach((el) => {
      if (el.children.length === 0 && /\$[\d,.]+/.test(el.textContent || '')) {
        el.classList.toggle('mc-amt-masked', !!state.privacy);
      }
    });

    // Semantic Financial Layer filtering across cards and ledger rows
    const hiddenLayers = LAYERS.filter((l) => state.hidden.includes(l.id));
    let total = 0, dimmed = 0;
    view.querySelectorAll('tbody tr, .card, .kpi, .stat-card').forEach((item) => {
      item.classList.remove('mc-layer-dimmed');
      if (!hiddenLayers.length) { total++; return; }
      const txt = item.textContent || '';
      const hide = hiddenLayers.some((l) => l.rx.test(txt));
      if (hide) { item.classList.add('mc-layer-dimmed'); dimmed++; }
      total++;
    });

    const stat = document.getElementById('mc-dl-stat');
    if (stat) stat.textContent = hiddenLayers.length ? `${total - dimmed} active · ${dimmed} dimmed by hidden layer(s)` : `All ${LAYERS.length} financial layers visible`;
  }

  function openPanel() {
    const old = document.getElementById('mc-dl-pop');
    if (old) { old.remove(); return; }

    const pop = document.createElement('div');
    pop.id = 'mc-dl-pop';
    pop.className = 'mc-dl-pop';

    const hd = document.createElement('div');
    hd.className = 'mc-dl-head';
    hd.innerHTML = '<strong>Financial Data Layers</strong>';
    const x = document.createElement('button'); x.type = 'button'; x.className = 'mc-dl-btn'; x.textContent = '✕';
    x.onclick = () => pop.remove();
    hd.appendChild(x);

    const list = document.createElement('div');
    list.style.cssText = 'display:grid;gap:5px';

    LAYERS.forEach((l) => {
      const row = document.createElement('div'); row.className = 'mc-dl-row';
      const dot = document.createElement('span'); dot.className = 'mc-dl-dot'; dot.style.background = l.color;
      const lbl = document.createElement('label');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !state.hidden.includes(l.id);
      cb.onchange = () => {
        if (cb.checked) state.hidden = state.hidden.filter((id) => id !== l.id);
        else if (!state.hidden.includes(l.id)) state.hidden.push(l.id);
        save(); applyLayers();
      };
      lbl.append(cb, dot, document.createTextNode(l.name));

      const bSolo = document.createElement('button'); bSolo.type = 'button'; bSolo.className = 'mc-dl-btn'; bSolo.textContent = 'Solo';
      bSolo.onclick = () => {
        state.hidden = LAYERS.filter((o) => o.id !== l.id).map((o) => o.id);
        save(); pop.remove(); applyLayers(); openPanel();
      };
      row.append(lbl, bSolo);
      list.appendChild(row);
    });

    const mkOpt = (txt, key) => {
      const row = document.createElement('div'); row.className = 'mc-dl-row';
      const lbl = document.createElement('label');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!state[key];
      cb.onchange = () => { state[key] = cb.checked; save(); applyLayers(); };
      lbl.append(cb, document.createTextNode(txt));
      row.appendChild(lbl); return row;
    };

    const stat = document.createElement('div');
    stat.id = 'mc-dl-stat';
    stat.style.cssText = 'font-size:11px;opacity:0.75';

    const foot = document.createElement('div');
    foot.style.cssText = 'display:flex;gap:6px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.3)';
    const bAll = document.createElement('button'); bAll.type = 'button'; bAll.className = 'mc-dl-btn pri'; bAll.style.flex = '1'; bAll.textContent = 'Show All Layers';
    bAll.onclick = () => { state.hidden = []; state.privacy = false; save(); pop.remove(); applyLayers(); openPanel(); };
    foot.appendChild(bAll);

    pop.append(
      hd,
      list,
      mkOpt('Privacy Mask (Blur $ Amounts)', 'privacy'),
      mkOpt('Compact Pro Ledger Density', 'compact'),
      stat,
      foot,
    );
    document.body.appendChild(pop);
    applyLayers();
  }

  function injectFab() {
    if (document.getElementById('mc-dl-fab')) return;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'mc-dl-fab'; btn.className = 'mc-dl-fab';
    btn.title = 'Financial Data Layers & Privacy Mask';
    btn.innerHTML = '<svg viewBox="0 0 16 16"><polygon points="8,2 14,5.5 8,9 2,5.5"/><polyline points="2,8.5 8,12 14,8.5"/><polyline points="2,11.5 8,15 14,11.5"/></svg><span>Data Layers</span>';
    btn.onclick = openPanel;
    document.body.appendChild(btn);
  }

  function init() {
    injectFab();
    applyLayers();
    const view = document.getElementById('view');
    if (view) {
      const obs = new MutationObserver(() => { if (state.hidden.length || state.privacy) applyLayers(); });
      obs.observe(view, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.MoneyCraftDataLayers = { open: openPanel, apply: applyLayers };
})();

// The offline shell's status: a newer version waiting to take over, and any
// file that failed to cache on install. Nothing here is critical to the app;
// it exists so the browser never swaps code mid-session and a partial offline
// copy is visible instead of silently breaking later.

import { el } from './lib.js';

export const pwa = {
  updateReady: false,
  incomplete: [],
  checked: false,
};

let reloading = false;

function showUpdateBanner() {
  if (typeof document === 'undefined' || document.getElementById('pwa-update')) return;
  const bar = el(
    'div',
    {
      id: 'pwa-update',
      class: 'banner info',
      role: 'status',
      style: {
        position: 'fixed',
        left: '16px',
        right: '16px',
        bottom: '16px',
        zIndex: '50',
        display: 'flex',
        gap: '10px',
        alignItems: 'center',
        flexWrap: 'wrap',
      },
    },
    el('span', {}, 'A newer version of Moneycraft is ready.'),
    el(
      'button',
      {
        class: 'btn primary',
        type: 'button',
        onclick: () => applyUpdate(),
      },
      'Reload now',
    ),
    el(
      'button',
      {
        class: 'btn ghost',
        type: 'button',
        onclick: () => document.getElementById('pwa-update')?.remove(),
      },
      'Later',
    ),
  );
  document.body.append(bar);
}

export function applyUpdate() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) {
    if (typeof location !== 'undefined') location.reload();
    return;
  }
  navigator.serviceWorker
    .getRegistration()
    .then((registration) => {
      const waiting = registration?.waiting;
      if (!waiting) {
        location.reload();
        return;
      }
      waiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => {
        if (!reloading) location.reload();
      }, 3000);
    })
    .catch(() => location.reload());
}

export function initPwa() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'shell-status') {
      pwa.incomplete = Array.isArray(data.missing) ? data.missing : [];
      pwa.checked = true;
    }
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });

  navigator.serviceWorker.ready
    .then((registration) => {
      if (registration.waiting) {
        pwa.updateReady = true;
        showUpdateBanner();
      }
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            pwa.updateReady = true;
            showUpdateBanner();
          }
        });
      });
    })
    .catch(() => {
      /* no service worker here: the app still works online */
    });
}

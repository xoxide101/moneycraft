// Offline app shell. Never cache the API or the server's PHP gate.
const CACHE = 'moneycraft-shell-v54';

const SHELL = [
  './',
  './index.html',
  './app.css',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './test-data.json',
  './js/activity.js',
  './js/app.js',
  './js/health.js',
  './js/home.js',
  './js/search.js',
  './js/pwa.js',
  './js/reconcile.js',
  './js/purchasing.js',
  './js/pdftext.js',
  './js/scandocs.js',
  './js/fingerprint.js',
  './js/inventory.js',
  './js/delivery.js',
  './js/accounting.js',
  './js/doubleEntry.js',
  './js/attachments.js',
  './js/audit.js',
  './js/accountTypes.js',
  './js/accountForm.js',
  './js/backup.js',
  './js/chart.js',
  './js/charts.js',
  './js/codes.js',
  './js/commands.js',
  './js/commandbar.js',
  './js/qat.js',
  './js/rail.js',
  './js/desktop.js',
  './js/goals.js',
  './js/rules.js',
  './js/quickadd.js',
  './js/history.js',
  './js/trial.js',
  './js/subscriptions.js',
  './js/checkprint.js',
  './js/insights.js',
  './js/payments.js',
  './js/personalcatalog.js',
  './js/planning.js',
  './js/recoding.js',
  './js/recording.js',
  './js/undo.js',
  './js/config.js',
  './js/connection.js',
  './js/demo.js',
  './js/documents.js',
  './js/importers.js',
  './js/integrations.js',
  './js/ledger.js',
  './js/linePositions.js',
  './js/lib.js',
  './js/model.js',
  './js/nav.js',
  './js/purchases.js',
  './js/recurring.js',
  './js/refunds.js',
  './js/ribbon.js',
  './js/sales.js',
  './js/selftest.js',
  './js/snapshots.js',
  './js/sort.js',
  './js/splits.js',
  './js/staff.js',
  './js/state.js',
  './js/storage.js',
  './js/store.js',
  './js/sync.js',
  './js/tabs.js',
  './js/taxes.js',
  './js/testdata.js',
  './js/ui.js',
  './js/validate.js',
  './js/views/account.js',
  './js/views/audit.js',
  './js/views/bills.js',
  './js/views/business.js',
  './js/views/dashboard.js',
  './js/views/estimates.js',
  './js/views/import.js',
  './js/views/invoices.js',
  './js/views/items.js',
  './js/views/office.js',
  './js/views/planning.js',
  './js/views/opening.js',
  './js/views/pos.js',
  './js/views/recurring.js',
  './js/views/reports.js',
  './js/views/scan.js',
  './js/views/reports/aging.js',
  './js/views/reports/categories.js',
  './js/views/reports/chart.js',
  './js/views/reports/cheques.js',
  './js/views/reports/controls.js',
  './js/views/reports/management.js',
  './js/views/reports/networth.js',
  './js/views/reports/reconciliation.js',
  './js/views/reports/statement.js',
  './js/views/reports/summary.js',
  './js/views/reports/tax.js',
  './js/views/reports/doubleentry.js',
  './js/views/reports/sankey.js',
  './js/views/reports/taxpacket.js',
  './js/views/search.js',
  './js/views/settings.js',
  './js/views/settings/accounts.js',
  './js/views/settings/categories.js',
  './js/views/settings/connection.js',
  './js/views/settings/data.js',
  './js/views/settings/finance.js',
  './js/views/settings/shared.js',
  './js/views/transactions.js',
  './js/views/trash.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Record anything that could not be cached, so a partial offline copy is
      // visible in Office instead of failing silently the first time it matters.
      const results = await Promise.allSettled(
        SHELL.map(async (url) => {
          const response = await fetch(url, { cache: 'no-store' });
          if (!response.ok) throw new Error(`${url} answered ${response.status}`);
          await cache.put(url, response);
        }),
      );
      const missing = results
        .map((result, index) => (result.status === 'rejected' ? SHELL[index] : null))
        .filter(Boolean);
      if (missing.length) {
        await cache.put(
          './__shell-status',
          new Response(JSON.stringify({ missing }), {
            headers: { 'content-type': 'application/json' },
          }),
        );
      }
      // No skipWaiting here: the app offers a reload, so a running page never
      // mixes old and new modules.
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
      const status = await caches.match('./__shell-status');
      if (status) {
        const data = await status.json().catch(() => ({}));
        const clients = await self.clients.matchAll({ type: 'window' });
        for (const client of clients) {
          client.postMessage({ type: 'shell-status', missing: data.missing || [] });
        }
      }
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The API and the server-side gate are always live.
  if (url.pathname.includes('/api/') || url.pathname.startsWith('/dev/') || /\.php$/i.test(url.pathname)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(async () => (await caches.match(request)) || caches.match('./index.html')),
    );
    return;
  }

  // Test data is refreshed from the network when possible, with the cached
  // copy as the offline fallback.
  if (url.pathname.endsWith('/test-data.json')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(async () => (await caches.match(request)) || Response.error()),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        // Stale-while-revalidate: the page opens offline immediately, and the
        // next load gets a newer file when the server has one.
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
          })
          .catch(() => {});
        return cached;
      }
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    }),
  );
});

import { clear } from './lib.js';
import * as state from './state.js';
import { dismissRejectedOps, onStatus, retryRejectedOps, startAutoSync, syncNow } from './sync.js';
import { paintRibbon, sectionName } from './ribbon.js';
import * as dashboard from './views/dashboard.js';
import * as account from './views/account.js';
import * as opening from './views/opening.js';
import * as search from './views/search.js';
import * as transactions from './views/transactions.js';
import * as planning from './views/planning.js';
import * as pos from './views/pos.js';
import * as items from './views/items.js';
import * as invoices from './views/invoices.js';
import * as estimates from './views/estimates.js';
import * as bills from './views/bills.js';
import * as scan from './views/scan.js';
import * as business from './views/business.js';
import * as reports from './views/reports.js';
import * as settings from './views/settings.js';
import * as importView from './views/import.js';
import * as recurring from './views/recurring.js';
import * as trash from './views/trash.js';
import * as office from './views/office.js';
import * as audit from './views/audit.js';
import { ensureDailySnapshot } from './snapshots.js';
import { backfillLinePositions } from './linePositions.js';
import { onOtherTabChange } from './tabs.js';
import { runHealthCheck } from './health.js';
import { initPwa } from './pwa.js';
import { createCommandBar } from './commandbar.js';
import { initChrome } from './qat.js';
import { initRailChrome, paintRail } from './rail.js';
import { initDesktopChrome, refreshStatusBar } from './desktop.js';
import { initQuickAdd } from './quickadd.js';
import { initHistory } from './history.js';

const routes = {
  dashboard,
  account,
  opening,
  search,
  transactions,
  planning,
  pos,
  items,
  recurring,
  invoices,
  estimates,
  bills,
  scan,
  business,
  reports,
  settings,
  import: importView,
  trash,
  office,
  audit,
};

const els = {
  view: document.getElementById('view'),
  rail: document.getElementById('money-rail'),
  pill: document.getElementById('sync-pill'),
  pillText: document.getElementById('sync-text'),
  pillSub: document.getElementById('sync-sub'),
  section: document.getElementById('section-name'),
  tabs: document.getElementById('ribbon-tabs'),
  groups: document.getElementById('ribbon-groups'),
  banner: document.getElementById('setup-banner'),
  alert: document.getElementById('sync-alert'),
  alertText: document.getElementById('sync-alert-text'),
  retry: document.getElementById('sync-retry'),
  dismiss: document.getElementById('sync-dismiss'),
};

els.retry?.addEventListener('click', () => {
  void retryRejectedOps().then(() => paint());
});

els.dismiss?.addEventListener('click', () => {
  void dismissRejectedOps().then(() => paint());
});

const ctx = {
  refresh: () => paint(),
  navigate: (route) => {
    location.hash = `#/${route}`;
  },
  sync: () => void syncNow({ force: true }).then(() => paint()),
  openCommand: () => {},
};

const commandBar = createCommandBar({ refresh: () => paint() });
ctx.openCommand = () => commandBar.open();
initHistory();
initChrome({ ctx, openCommand: ctx.openCommand });
initRailChrome();
initDesktopChrome({ ctx, openCommand: ctx.openCommand });
initQuickAdd({ ctx });

function routeName() {
  const name = (location.hash || '#/dashboard').replace(/^#\/?/, '').split('?')[0];
  return routes[name] ? name : 'dashboard';
}

let painting = false;
let lastRoute = null;

async function paint() {
  if (painting) return;
  painting = true;
  try {
    await state.load();
    const route = routeName();
    const routeChanged = route !== lastRoute;
    lastRoute = route;

    if (els.section) els.section.textContent = sectionName(route);
    paintRibbon({
      tabsEl: els.tabs,
      groupsEl: els.groups,
      route,
      groups: routes[route].commands?.(ctx) || [],
      ctx,
    });
    paintRail(els.rail, { route, ctx });
    refreshStatusBar(sectionName(route));

    clear(els.view);
    delete document.body.dataset.till;
    await routes[route].render(els.view, ctx);
    if (routeChanged) window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (err) {
    console.error(err);
    clear(els.view).append(
      Object.assign(document.createElement('div'), {
        className: 'banner danger',
        textContent: `Something broke while drawing this page: ${err.message}`,
      }),
    );
  } finally {
    painting = false;
  }
}

function paintStatus(status) {
  els.pill.dataset.state = status.state;
  const queued = status.pending > 0 ? ` · ${status.pending} queued` : '';
  const rejected = status.rejected || [];
  const unsent = rejected.filter((row) => !row.dismissed);
  const dismissed = rejected.length - unsent.length;

  // Browser-only mode sends nothing, so an operation refused while a server was
  // configured is not a sync failure here; it waits quietly for a server.
  const browserOnly = status.mode === 'local';

  if (els.alert) {
    els.alert.hidden = browserOnly || !unsent.length;
    if (!browserOnly && unsent.length && els.alertText) {
      els.alertText.textContent = `${unsent.length} change${
        unsent.length === 1 ? '' : 's'
      } could not be saved: ${unsent[0].error}`;
    }
  }

  if (browserOnly) {
    els.pill.dataset.state = 'local';
    els.pillText.textContent = 'Browser only';
    els.pillSub.textContent = `${status.message || 'Stored in this browser'}${queued}`;
  } else if (unsent.length) {
    els.pill.dataset.state = 'error';
    els.pillText.textContent = 'Not fully synced';
    els.pillSub.textContent = `${unsent.length} rejected by the server${
      dismissed ? ` · ${dismissed} kept only here` : ''
    }${queued}`;
  } else if (dismissed) {
    // Dismissed changes are still only in this browser, so the pill must not
    // claim everything got through.
    els.pill.dataset.state = 'offline';
    els.pillText.textContent = 'Not fully synced';
    els.pillSub.textContent = `${dismissed} change${
      dismissed === 1 ? '' : 's'
    } kept only here${queued}`;
  } else if (status.state === 'local') {
    els.pillText.textContent = 'Browser only';
    els.pillSub.textContent = `${status.message || 'Stored in this browser'}${queued}`;
  } else if (status.state === 'offline') {
    els.pillText.textContent = 'Offline';
    els.pillSub.textContent = `Working from local cache${queued}`;
  } else if (status.state === 'syncing') {
    els.pillText.textContent = 'Syncing…';
    els.pillSub.textContent = `Local copy is current${queued}`;
  } else if (status.state === 'error') {
    els.pillText.textContent = 'Server unreachable';
    els.pillSub.textContent = `${status.message}${queued}`;
  } else if (status.state === 'synced') {
    els.pillText.textContent = 'Synced to MariaDB';
    els.pillSub.textContent = `${status.syncedAt.toLocaleTimeString()}${queued}`;
  } else {
    els.pillText.textContent = 'Starting…';
    els.pillSub.textContent = '';
  }

  if (els.banner) {
    const dismissedBanner = localStorage.getItem('moneycraft.hideLocalBanner') === '1';
    els.banner.hidden = dismissedBanner || !(status.state === 'local' && status.mode === 'auto');
  }
  if (els.pill) {
    els.pill.title = `${els.pillText.textContent}${els.pillSub.textContent ? ` — ${els.pillSub.textContent}` : ''} (Click for Connection Settings)`;
  }
}

els.pill?.addEventListener('click', () => ctx.navigate('settings'));
document.getElementById('setup-banner-dismiss')?.addEventListener('click', () => {
  try {
    localStorage.setItem('moneycraft.hideLocalBanner', '1');
  } catch {
    /* ignore */
  }
  if (els.banner) els.banner.hidden = true;
});

let lastSynced = null;

onStatus((status) => {
  paintStatus(status);
  // Pick up changes made on another device without wiping a half-typed form.
  if (status.state === 'synced' && status.syncedAt && status.syncedAt !== lastSynced) {
    lastSynced = status.syncedAt;
    if (!document.querySelector('input:focus, select:focus, textarea:focus')) void paint();
  }
});

window.addEventListener('hashchange', () => void paint());

// Another tab wrote: repaint here too, unless a form is being typed into.
onOtherTabChange(() => {
  if (!document.querySelector('input:focus, select:focus, textarea:focus')) void paint();
});

startAutoSync();
initPwa();
void ensureDailySnapshot().catch((err) => console.warn('Automatic backup skipped:', err.message));

// Rows saved before lines carried a position get one before the first paint,
// so the chart and the editors agree on "line 2" from the start.
await state.load();
await backfillLinePositions(state.data).catch((err) =>
  console.warn('Line positions:', err.message),
);
await paint();
runHealthCheck(state.data);
await syncNow();
await paint();

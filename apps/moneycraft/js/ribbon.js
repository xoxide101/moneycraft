// Office-style ribbon: a row of category tabs (Home, Money, Invoices & bills,
// Business, Reports, Tools) and, underneath, that category's function bar.
//
// Every bar starts with Create (a new record of any kind) and Go to (every page
// in the app), then the commands the open page owns, then the rest of the
// category's tools. Alt+1..6 jump between categories and Alt+N / Alt+G open the
// two menus.

import { el } from './lib.js';
import { downloadBackup } from './backup.js';
import { CATEGORIES, NEW_ITEMS, categoryFor, goToMenu } from './nav.js';

export { CATEGORIES, PAGES, categoryFor, sectionName } from './nav.js';

let menusWired = false;
let keyboardWired = false;
let scrollUI = null;

function closeMenus({ restoreFocus = false, except = null } = {}) {
  document.querySelectorAll('details.ribbon-menu[open]').forEach((details) => {
    if (details === except) return;
    const hadFocus = details.contains(document.activeElement);
    details.open = false;
    details.querySelector('.ribbon-menu-panel')?.classList.remove('placed');
    if (restoreFocus && hadFocus) details.querySelector('summary')?.focus();
  });
}

/** Show chevrons when the function bar has more commands off either edge. */
function syncScrollButtons() {
  if (!scrollUI) return;
  const { groupsEl, left, right } = scrollUI;
  const max = groupsEl.scrollWidth - groupsEl.clientWidth;
  const editable = !groupsEl.hidden && max > 2;
  if (groupsEl.scrollLeft > max) groupsEl.scrollLeft = Math.max(0, max);
  const showLeft = editable && groupsEl.scrollLeft > 2;
  const showRight = editable && groupsEl.scrollLeft < max - 2;
  left.classList.toggle('show', showLeft);
  right.classList.toggle('show', showRight);
  left.tabIndex = showLeft ? 0 : -1;
  right.tabIndex = showRight ? 0 : -1;
  left.setAttribute('aria-hidden', String(!showLeft));
  right.setAttribute('aria-hidden', String(!showRight));
}

function wireScrollButtons(groupsEl) {
  if (scrollUI) return;
  const ribbon = groupsEl.parentElement;
  const left = el(
    'button',
    {
      type: 'button',
      class: 'ribbon-scroll left',
      'aria-label': 'Scroll ribbon left',
      'aria-controls': 'ribbon-groups',
      onclick: () =>
        groupsEl.scrollBy({ left: -Math.max(240, groupsEl.clientWidth * 0.6), behavior: 'smooth' }),
    },
    '\u2039',
  );
  const right = el(
    'button',
    {
      type: 'button',
      class: 'ribbon-scroll right',
      'aria-label': 'Scroll ribbon right',
      'aria-controls': 'ribbon-groups',
      onclick: () =>
        groupsEl.scrollBy({ left: Math.max(240, groupsEl.clientWidth * 0.6), behavior: 'smooth' }),
    },
    '\u203a',
  );
  ribbon.append(left, right);
  scrollUI = { groupsEl, left, right };
  groupsEl.addEventListener('scroll', syncScrollButtons);
  window.addEventListener('resize', syncScrollButtons);
}

/** Put a menu against the viewport, flipping above the trigger when needed. */
function placeMenu(details) {
  const summary = details.querySelector('summary');
  const panel = details.querySelector('.ribbon-menu-panel');
  if (!summary || !panel) return;

  const trigger = summary.getBoundingClientRect();
  const margin = 12;
  const gap = 6;

  // Measure while still transparent, then clamp the left edge to the viewport.
  panel.style.top = `${Math.round(trigger.bottom + gap)}px`;
  panel.style.bottom = 'auto';
  panel.style.left = `${margin}px`;
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const maxLeft = window.innerWidth - width - margin;
  panel.style.left = `${Math.round(Math.max(margin, Math.min(trigger.left, maxLeft)))}px`;

  if (
    trigger.bottom + gap + height > window.innerHeight - margin &&
    trigger.top - gap - height > margin
  ) {
    panel.style.top = 'auto';
    panel.style.bottom = `${Math.round(window.innerHeight - trigger.top + gap)}px`;
  }

  panel.classList.add('placed');
}

function menuItem(entry) {
  if (entry.heading) return el('div', { class: 'ribbon-menu-heading' }, entry.heading);
  return el(
    'a',
    {
      class: 'ribbon-menu-item',
      href: entry.href,
      title: entry.hint || null,
      onclick: () => closeMenus(),
    },
    entry.label,
  );
}

function renderItem(item) {
  if (item.menu) {
    const details = el(
      'details',
      {
        class: 'ribbon-menu',
        dataset: { menu: item.id || '' },
      },
      el(
        'summary',
        { class: 'ribbon-btn', title: item.hint || item.label },
        `${item.label} ▾`,
      ),
      el('div', { class: 'ribbon-menu-panel' }, ...item.menu.map((entry) => menuItem(entry))),
    );
    details.addEventListener('toggle', () => {
      if (!details.open) {
        details.querySelector('.ribbon-menu-panel')?.classList.remove('placed');
        return;
      }
      closeMenus({ except: details });
      placeMenu(details);
    });
    return details;
  }

  if (item.href) {
    return el(
      'a',
      { class: 'ribbon-btn', href: item.href, title: item.hint || item.label },
      item.label,
    );
  }

  return el(
    'button',
    {
      type: 'button',
      class: 'ribbon-btn',
      title: item.hint || item.label,
      onclick: () => {
        closeMenus();
        item.run?.();
      },
    },
    item.label,
  );
}

/** Links that change the query get a nonce, so the same command works twice. */
function wireRibbon(groupsEl) {
  if (menusWired) return;
  menusWired = true;

  groupsEl.addEventListener('click', (event) => {
    const link = event.target.closest('a[href*="?"]');
    if (!link) return;
    const href = link.getAttribute('href');
    // Leave a plain in-page anchor alone; only hash routes with a query need
    // a fresh nonce so a second click is a new navigation.
    if (!href.startsWith('#/') || !href.includes('?')) return;
    event.preventDefault();
    closeMenus();
    location.hash = `${href.slice(1)}&n=${Date.now()}`;
  });

  groupsEl.addEventListener('keydown', (event) => {
    const summary = event.target.closest('summary.ribbon-btn');
    if (summary && event.key === 'ArrowDown') {
      event.preventDefault();
      const details = summary.parentElement;
      details.open = true;
      placeMenu(details);
      requestAnimationFrame(() => details.querySelector('.ribbon-menu-item')?.focus());
      return;
    }

    const item = event.target.closest('.ribbon-menu-item');
    if (!item) return;
    const items = [...item.closest('.ribbon-menu-panel').querySelectorAll('.ribbon-menu-item')];
    const index = items.indexOf(item);
    let next = null;
    if (event.key === 'ArrowDown') next = items[(index + 1) % items.length];
    else if (event.key === 'ArrowUp') next = items[(index - 1 + items.length) % items.length];
    else if (event.key === 'Home') next = items[0];
    else if (event.key === 'End') next = items[items.length - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  });
}

function wireKeyboard() {
  if (keyboardWired) return;
  keyboardWired = true;

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeMenus({ restoreFocus: true });
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey) return;

    const index = Number(event.key);
    if (Number.isInteger(index) && index >= 1 && index <= CATEGORIES.length) {
      event.preventDefault();
      location.hash = `#/${CATEGORIES[index - 1].route}`;
      return;
    }

    const key = event.key.toLowerCase();
    if (key !== 'n' && key !== 'g') return;
    const menu = document.querySelector(`details.ribbon-menu[data-menu="${key}"]`);
    if (!menu) return;
    event.preventDefault();
    menu.open = !menu.open;
    if (menu.open) {
      placeMenu(menu);
      menu.querySelector('a, button')?.focus();
    }
  });

  window.addEventListener('resize', () => closeMenus());
  document.addEventListener(
    'scroll',
    (event) => {
      // Scrolling inside an open menu is the reader moving through it, not the
      // page moving away from its trigger.
      if (event.target instanceof Element && event.target.closest('.ribbon-menu-panel')) return;
      closeMenus();
    },
    true,
  );

  document.addEventListener('click', (event) => {
    document.querySelectorAll('details.ribbon-menu[open]').forEach((details) => {
      if (!details.contains(event.target)) details.open = false;
    });
  });
}

export function paintRibbon({ tabsEl, groupsEl, route, groups, ctx }) {
  wireRibbon(groupsEl);
  wireScrollButtons(groupsEl);
  wireKeyboard();

  const category = categoryFor(route);

  tabsEl.replaceChildren(
    ...CATEGORIES.map((tab) =>
      el(
        'a',
        {
          href: `#/${tab.route}`,
          class: tab.id === category.id ? 'active' : '',
          dataset: { category: tab.id },
          'aria-current': tab.id === category.id ? 'page' : null,
          title: `Alt+${CATEGORIES.indexOf(tab) + 1}`,
        },
        tab.label,
      ),
    ),
  );

  // On a narrow screen the active category can be scrolled out of view.
  const activeTab = tabsEl.querySelector('a.active');
  if (activeTab) {
    tabsEl.scrollLeft = Math.max(
      0,
      activeTab.offsetLeft - (tabsEl.clientWidth - activeTab.offsetWidth) / 2,
    );
  }

  const start = {
    label: 'Start',
    items: [
      { id: 'n', label: 'New', hint: 'New record (Alt+N)', menu: NEW_ITEMS },
      { id: 'g', label: 'Go to', hint: 'Every page (Alt+G)', menu: goToMenu() },
      { label: 'Command', hint: 'Command line (Ctrl+K)', run: () => ctx?.openCommand?.() },
    ],
  };

  const data = {
    label: 'File',
    items: [
      { label: 'Sync now', run: () => ctx?.sync(), hint: 'Send queued changes to the server' },
      { label: 'Download backup', run: () => downloadBackup(), hint: 'Save a JSON backup of every row' },
      { label: 'Print', run: () => window.print(), hint: 'Print this page (Ctrl+P)' },
    ],
  };

  // A command shown by the page itself is not repeated in the category bar or
  // the File group; the first occurrence keeps its place.
  const seen = new Set();
  const allGroups = [
    start,
    ...(groups || []),
    { label: category.id === 'tools' ? 'More tools' : `${category.label} tools`, items: category.actions },
    data,
  ]
    .map((group) => ({
      ...group,
      items: (group.items || []).filter((item) => {
        const key = String(item.label).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
    }))
    .filter((group) => group.items.length);

  groupsEl.hidden = allGroups.length === 0;
  groupsEl.replaceChildren(
    ...allGroups.map((group) =>
      el(
        'div',
        { class: 'ribbon-group', role: 'group', 'aria-label': group.label },
        el(
          'div',
          { class: 'ribbon-buttons' },
          ...group.items.map((item) => renderItem(item)),
        ),
        el('span', { class: 'ribbon-caption' }, group.label),
      ),
    ),
  );

  requestAnimationFrame(syncScrollButtons);
}

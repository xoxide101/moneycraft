// Settings composes one card per module; the cards live in ./settings/.
// Everything a card needs that survives a repaint is in ./settings/shared.js.

import { el, monthKey, todayISO } from '../lib.js';
import { banner } from '../ui.js';
import * as state from '../state.js';
import { downloadBackup, downloadCsvBundle } from '../backup.js';
import { connectionCard } from './settings/connection.js';
import { accountCard } from './settings/accounts.js';
import { applyRouteParams, categoryCard } from './settings/categories.js';
import {
  budgetCard,
  identityCard,
  integrationsCard,
  personalStarterCard,
  recodeCard,
} from './settings/finance.js';
import { dataCard, integrityCard, pickRestoreFile, testDataCard } from './settings/data.js';
import { ui } from './settings/shared.js';

const SECTIONS = [
  { id: 'connection', label: 'Connection' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'categories', label: 'Categories' },
  { id: 'recode', label: 'Recode codes' },
  { id: 'personal', label: 'Personal pack' },
  { id: 'budgets', label: 'Budgets' },
  { id: 'identity', label: 'Your details' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'test-data', label: 'Test data' },
  { id: 'integrity', label: 'Check data' },
  { id: 'local-data', label: 'Local data' },
];

function jumpTo(id) {
  const target = document.getElementById(`settings-${id}`);
  if (!target) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

function sectionNav() {
  return el(
    'nav',
    { class: 'jump-nav', 'aria-label': 'Settings sections' },
    el('span', { class: 'jump-label' }, 'On this page'),
    ...SECTIONS.map((section) =>
      el(
        'button',
        { type: 'button', class: 'jump-link', onclick: () => jumpTo(section.id) },
        section.label,
      ),
    ),
  );
}

export function render(root, ctx) {
  applyRouteParams();
  if (!ui.month) ui.month = monthKey(todayISO());
  const currency = state.data.accounts[0]?.currency || 'USD';

  if (ui.error) root.append(banner(ui.error, 'danger'));
  if (ui.notice) root.append(banner(ui.notice, 'info'));

  const cards = [
    ['connection', connectionCard(ctx)],
    ['accounts', accountCard(ctx, currency)],
    ['categories', categoryCard(ctx)],
    ['recode', recodeCard(ctx)],
    ['personal', personalStarterCard(ctx)],
    ['budgets', budgetCard(ctx, currency)],
    ['identity', identityCard(ctx)],
    ['integrations', integrationsCard()],
    ['test-data', testDataCard(ctx)],
    ['integrity', integrityCard(ctx)],
    ['local-data', dataCard(ctx)],
  ];

  root.append(sectionNav());
  for (const [id, node] of cards) {
    node.id = `settings-${id}`;
    root.append(node);
  }
}

/* ------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Backup',
      items: [
        { label: 'Download backup', run: () => downloadBackup() },
        { label: 'Restore backup', run: () => pickRestoreFile(ctx) },
        { label: 'Export transactions', run: () => downloadCsvBundle() },
      ],
    },
    {
      label: 'Maintain',
      items: [
        { label: 'Recently deleted', run: () => ctx.navigate('trash') },
        { label: 'Sync now', run: () => ctx.sync() },
      ],
    },
  ];
}

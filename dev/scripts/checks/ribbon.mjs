// The ribbon's map: every page in exactly one category, every category with a
// default page and a useful function bar, and menus that cover the whole app.

import {
  CATEGORIES,
  NEW_ITEMS,
  PAGES,
  categoryFor,
  goToMenu,
  sectionName,
} from '../../../js/nav.js';

const EXPECTED_PAGES = [
  'dashboard',
  'transactions',
  'planning',
  'account',
  'opening',
  'recurring',
  'invoices',
  'estimates',
  'bills',
  'scan',
  'business',
  'items',
  'pos',
  'office',
  'reports',
  'settings',
  'search',
  'import',
  'trash',
];

export default async function ribbonChecks(check) {
  check(
    'ribbon: six main categories',
    CATEGORIES.length === 6,
    CATEGORIES.map((category) => category.label).join(','),
  );
  check(
    'ribbon: category ids are unique',
    new Set(CATEGORIES.map((category) => category.id)).size === CATEGORIES.length,
  );
  check(
    'ribbon: each category has a default page inside itself',
    CATEGORIES.every(
      (category) => category.route && category.pages.some((page) => page.route === category.route),
    ),
  );
  check(
    'ribbon: each category shows at least five functions',
    CATEGORIES.every((category) => (category.actions || []).length >= 5),
    CATEGORIES.map((category) => `${category.id}:${category.actions?.length}`).join(','),
  );
  check('ribbon: nineteen pages are mapped', PAGES.length === 19, String(PAGES.length));
  check(
    'ribbon: the map covers every page once',
    PAGES.length === new Set(PAGES.map((page) => page.route)).size &&
      EXPECTED_PAGES.every((route) => PAGES.some((page) => page.route === route)) &&
      PAGES.every((page) => EXPECTED_PAGES.includes(page.route)),
    PAGES.map((page) => page.route).join(','),
  );
  check(
    'ribbon: every page belongs to a declared category',
    PAGES.every((page) => CATEGORIES.some((category) => category.id === page.category)),
  );
  check(
    'ribbon: labels are the page names people see',
    sectionName('account') === 'Account ledger' &&
      sectionName('opening') === 'Starting balances' &&
      sectionName('transactions') === 'Register' &&
      sectionName('business') === 'Contacts & projects',
    [sectionName('account'), sectionName('opening'), sectionName('transactions')].join(','),
  );
  check('ribbon: an unknown route falls back safely', sectionName('nope') === 'Moneycraft');
  check(
    'ribbon: categories follow the open page',
    categoryFor('account').id === 'money' &&
      categoryFor('estimates').id === 'invoices' &&
      categoryFor('pos').id === 'business' &&
      categoryFor('trash').id === 'tools',
    ['account', 'estimates', 'pos', 'trash'].map((route) => categoryFor(route).id).join(','),
  );

  const newHrefs = NEW_ITEMS.filter((item) => item.href).map((item) => item.href);
  check(
    'ribbon: New menu covers the record types',
    ['Transaction', 'Transfer', 'Invoice', 'Estimate', 'Bill', 'Item'].every((label) =>
      NEW_ITEMS.some((item) => item.label === label),
    ),
    NEW_ITEMS.map((item) => item.label).join(','),
  );
  check(
    'ribbon: New menu links open a form or a page',
    newHrefs.every((href) => href.startsWith('#/') && href.length > 3),
    newHrefs.join(','),
  );
  check(
    'ribbon: New menu includes transfer and recurring shortcuts',
    newHrefs.includes('#/transactions?new=transfer') &&
      newHrefs.includes('#/recurring?new=1'),
  );

  const goTo = goToMenu();
  check(
    'ribbon: Go to menu groups every page',
    goTo.filter((entry) => entry.heading).length === CATEGORIES.length &&
      goTo.filter((entry) => entry.href).length === PAGES.length,
    `${goTo.filter((entry) => entry.heading).length}/${goTo.filter((entry) => entry.href).length}`,
  );
}

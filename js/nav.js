// What the ribbon can reach, kept as plain data so the offline checks can prove
// that every page is in a category and that the menus cover the whole app.
//
// The app is organised the way Money and Quicken did it: a handful of big
// categories, each with its own function bar, rather than one tab per screen.

export const CATEGORIES = [
  {
    id: 'home',
    label: 'Home',
    route: 'dashboard',
    pages: [{ route: 'dashboard', label: 'Home' }],
    actions: [
      { label: 'New transaction', href: '#/transactions?new=1' },
      { label: 'New invoice', href: '#/invoices?new=1' },
      { label: 'New bill', href: '#/bills?new=1' },
      { label: 'Reconcile', href: '#/transactions?reconcile=1' },
      { label: 'Search', href: '#/search' },
      { label: 'Reports', href: '#/reports' },
    ],
  },
  {
    id: 'money',
    label: 'Money',
    route: 'transactions',
    pages: [
      { route: 'transactions', label: 'Register' },
      { route: 'planning', label: 'Planning' },
      { route: 'account', label: 'Account ledger' },
      { route: 'opening', label: 'Starting balances' },
      { route: 'recurring', label: 'Recurring' },
    ],
    actions: [
      { label: 'New transaction', href: '#/transactions?new=1' },
      { label: 'Planned bill', href: '#/planning' },
      { label: 'Transfer', href: '#/transactions?new=transfer' },
      { label: 'Reconcile', href: '#/transactions?reconcile=1' },
      { label: 'Account ledger', href: '#/account' },
      { label: 'Starting balances', href: '#/opening' },
      { label: 'Recurring', href: '#/recurring' },
      { label: 'Import statement', href: '#/import' },
    ],
  },
  {
    id: 'invoices',
    label: 'Invoices & bills',
    route: 'invoices',
    pages: [
      { route: 'invoices', label: 'Invoices' },
      { route: 'estimates', label: 'Estimates' },
      { route: 'bills', label: 'Bills' },
      { route: 'scan', label: 'Scan & match' },
      { route: 'business', label: 'Contacts & projects' },
    ],
    actions: [
      { label: 'New invoice', href: '#/invoices?new=1' },
      { label: 'New estimate', href: '#/estimates?new=1' },
      { label: 'New bill', href: '#/bills?new=1' },
      { label: 'Scan document', href: '#/scan' },
      { label: 'Contacts', href: '#/business' },
      { label: 'Register', href: '#/transactions' },
      { label: 'Reports', href: '#/reports' },
    ],
  },
  {
    id: 'business',
    label: 'Business',
    route: 'items',
    pages: [
      { route: 'items', label: 'Items' },
      { route: 'pos', label: 'Till' },
      { route: 'office', label: 'Office' },
    ],
    actions: [
      { label: 'New sale', href: '#/pos' },
      { label: 'New item', href: '#/items?new=1' },
      { label: 'Till', href: '#/pos' },
      { label: 'Register', href: '#/transactions' },
      { label: 'Office', href: '#/office' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    route: 'reports',
    pages: [{ route: 'reports', label: 'Reports' }],
    actions: [
      { label: 'Register', href: '#/transactions' },
      { label: 'Invoices', href: '#/invoices' },
      { label: 'Bills', href: '#/bills' },
      { label: 'Accounts', href: '#/settings' },
      { label: 'Search', href: '#/search' },
    ],
  },
  {
    id: 'tools',
    label: 'Tools',
    route: 'settings',
    pages: [
      { route: 'settings', label: 'Settings' },
      { route: 'search', label: 'Search' },
      { route: 'import', label: 'Import' },
      { route: 'trash', label: 'Deleted' },
    ],
    actions: [
      { label: 'Search', href: '#/search' },
      { label: 'Import statement', href: '#/import' },
      { label: 'Recently deleted', href: '#/trash' },
      { label: 'Office', href: '#/office' },
      { label: 'Settings', href: '#/settings' },
      { label: 'Register', href: '#/transactions' },
    ],
  },
];

export const PAGES = CATEGORIES.flatMap((category) =>
  category.pages.map((page) => ({ ...page, category: category.id })),
);

/** Every \"new record\" shortcut, in one menu. Headings separate the groups. */
export const NEW_ITEMS = [
  { label: 'Transaction', href: '#/transactions?new=1', hint: 'Money in or out of an account' },
  { label: 'Planned bill', href: '#/planning', hint: 'Car payment, insurance, rent or a purchase you are planning' },
  { label: 'Transfer', href: '#/transactions?new=transfer', hint: 'Move money between two accounts' },
  { label: 'Invoice', href: '#/invoices?new=1', hint: 'Bill a customer' },
  { label: 'Estimate', href: '#/estimates?new=1', hint: 'Quote a customer' },
  { label: 'Bill', href: '#/bills?new=1', hint: 'Record what a vendor is owed' },
  { label: 'Scan document', href: '#/scan', hint: 'Invoice, receipt or delivery note, matched to items and POs' },
  { label: 'Item', href: '#/items?new=1', hint: 'Something you sell or stock' },
  { label: 'Recurring schedule', href: '#/recurring?new=1', hint: 'Post the same entry on a schedule' },
  { heading: 'People & accounts' },
  { label: 'Contact', href: '#/business', hint: 'Customer, vendor or both' },
  { label: 'Account', href: '#/settings', hint: 'Bank, card, loan or equity account' },
];

/** Go-to menu, grouped by category, so every page is reachable from anywhere. */
export function goToMenu() {
  return CATEGORIES.flatMap((category) => [
    { heading: category.label },
    ...category.pages.map((page) => ({
      label: page.label,
      href: `#/${page.route}`,
    })),
  ]);
}

export function pageFor(route) {
  return PAGES.find((page) => page.route === route) || null;
}

export function sectionName(route) {
  return pageFor(route)?.label ?? 'Moneycraft';
}

export function categoryFor(route) {
  return CATEGORIES.find((category) => category.pages.some((page) => page.route === route)) || CATEGORIES[0];
}

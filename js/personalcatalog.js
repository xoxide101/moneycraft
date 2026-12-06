// A personal-finance starter chart: the categories most budgeting apps ship,
// coded so they can be read next to the account codes (1010 chequing,
// 1020 savings). Income sits in 4300s and personal expenses in 7xxx and 8xxx,
// leaving 1xxx–2xxx for assets and liabilities and 5xxx–6xxx for a business
// cost-of-sales and overhead set. Equity is derived (3000) rather than a
// category, so no personal category is coded there.
//
// Nothing here writes anything: starterPlan() only says what is missing, so
// adding the pack twice never duplicates a category or account.

import { uid } from './lib.js';

export const PERSONAL_ACCOUNTS = [
  { name: 'Personal chequing', code: '1010', type: 'checking' },
  { name: 'Personal savings', code: '1020', type: 'savings' },
];

const COLORS = {
  Income: '#4ecb8b',
  Housing: '#f0776a',
  Food: '#f6ad55',
  Transport: '#4fd1c5',
  Health: '#68d391',
  Insurance: '#63b3ed',
  'Debt & finance': '#a0aec0',
  'Personal & family': '#b794f4',
  'Travel & leisure': '#f687b3',
  Taxes: '#fc8181',
  'Work & other': '#cbd5e0',
};

const RAW = [
  ['Income', 'income', '4300', 'Salary & wages'],
  ['Income', 'income', '4310', 'Self-employment income'],
  ['Income', 'income', '4320', 'Bonuses & commissions'],
  ['Income', 'income', '4330', 'Interest income'],
  ['Income', 'income', '4340', 'Dividends'],
  ['Income', 'income', '4350', 'Rental income'],
  ['Income', 'income', '4360', 'Government benefits'],
  ['Income', 'income', '4370', 'Tax refunds'],
  ['Income', 'income', '4380', 'Gifts received'],
  ['Income', 'income', '4390', 'Other income'],

  ['Housing', 'expense', '7000', 'Rent / mortgage'],
  ['Housing', 'expense', '7010', 'Property tax'],
  ['Housing', 'expense', '7020', 'Home insurance'],
  ['Housing', 'expense', '7030', 'Electricity'],
  ['Housing', 'expense', '7040', 'Heat / gas'],
  ['Housing', 'expense', '7050', 'Water & sewer'],
  ['Housing', 'expense', '7060', 'Internet'],
  ['Housing', 'expense', '7070', 'Mobile phone'],
  ['Housing', 'expense', '7080', 'Home maintenance'],
  ['Housing', 'expense', '7090', 'Home improvements'],
  ['Housing', 'expense', '7100', 'Furniture & appliances'],
  ['Housing', 'expense', '7110', 'Condo / HOA fees'],
  ['Housing', 'expense', '7120', 'Lawn & garden'],
  ['Housing', 'expense', '7130', 'Home security'],

  ['Food', 'expense', '7200', 'Groceries'],
  ['Food', 'expense', '7210', 'Restaurants & takeout'],
  ['Food', 'expense', '7220', 'Coffee & snacks'],
  ['Food', 'expense', '7230', 'Food delivery'],
  ['Food', 'expense', '7240', 'Alcohol'],

  ['Transport', 'expense', '7300', 'Fuel'],
  ['Transport', 'expense', '7310', 'Public transit'],
  ['Transport', 'expense', '7320', 'Parking & tolls'],
  ['Transport', 'expense', '7330', 'Taxi & rideshare'],
  ['Transport', 'expense', '7340', 'Vehicle insurance'],
  ['Transport', 'expense', '7350', 'Vehicle maintenance'],
  ['Transport', 'expense', '7360', 'Vehicle registration'],
  ['Transport', 'expense', '7370', 'Vehicle loan / lease'],
  ['Transport', 'expense', '7380', 'Vehicle purchase'],

  ['Health', 'expense', '7400', 'Pharmacy'],
  ['Health', 'expense', '7410', 'Dental'],
  ['Health', 'expense', '7420', 'Vision'],
  ['Health', 'expense', '7430', 'Medical & hospital'],
  ['Health', 'expense', '7440', 'Health insurance'],
  ['Health', 'expense', '7450', 'Fitness & gym'],
  ['Health', 'expense', '7460', 'Counselling & therapy'],
  ['Health', 'expense', '7470', 'Alternative care'],

  ['Insurance', 'expense', '7500', 'Life insurance'],
  ['Insurance', 'expense', '7510', 'Disability insurance'],
  ['Insurance', 'expense', '7520', 'Critical illness insurance'],
  ['Insurance', 'expense', '7530', 'Liability insurance'],

  ['Debt & finance', 'expense', '7600', 'Credit card interest'],
  ['Debt & finance', 'expense', '7610', 'Loan interest'],
  ['Debt & finance', 'expense', '7620', 'Bank fees'],
  ['Debt & finance', 'expense', '7630', 'Credit card fees'],
  ['Debt & finance', 'expense', '7640', 'Student loan payment'],
  ['Debt & finance', 'expense', '7650', 'Line of credit payment'],
  ['Debt & finance', 'expense', '7660', 'Other debt payment'],
  ['Debt & finance', 'expense', '7670', 'Financial advice'],

  ['Personal & family', 'expense', '7700', 'Clothing'],
  ['Personal & family', 'expense', '7710', 'Shoes & accessories'],
  ['Personal & family', 'expense', '7720', 'Personal care'],
  ['Personal & family', 'expense', '7730', 'Hair & salon'],
  ['Personal & family', 'expense', '7740', 'Laundry & dry cleaning'],
  ['Personal & family', 'expense', '7750', 'Childcare'],
  ['Personal & family', 'expense', '7760', 'School supplies'],
  ['Personal & family', 'expense', '7770', 'Tuition'],
  ['Personal & family', 'expense', '7780', 'Books & courses'],
  ['Personal & family', 'expense', '7790', 'Toys & hobbies'],
  ['Personal & family', 'expense', '7800', 'Gifts'],
  ['Personal & family', 'expense', '7810', 'Donations'],
  ['Personal & family', 'expense', '7820', 'Pet food & supplies'],
  ['Personal & family', 'expense', '7830', 'Veterinary'],
  ['Personal & family', 'expense', '7840', 'Pet insurance'],
  ['Personal & family', 'expense', '7850', 'Subscriptions'],
  ['Personal & family', 'expense', '7860', 'Streaming & media'],
  ['Personal & family', 'expense', '7870', 'Software & apps'],
  ['Personal & family', 'expense', '7880', 'Memberships & clubs'],
  ['Personal & family', 'expense', '7890', 'Entertainment & events'],

  ['Travel & leisure', 'expense', '7900', 'Travel'],
  ['Travel & leisure', 'expense', '7910', 'Hotels & lodging'],
  ['Travel & leisure', 'expense', '7920', 'Airfare'],
  ['Travel & leisure', 'expense', '7930', 'Vacations'],
  ['Travel & leisure', 'expense', '7940', 'Sports & recreation'],
  ['Travel & leisure', 'expense', '7950', 'Outdoor & camping'],
  ['Travel & leisure', 'expense', '7960', 'Gaming'],

  ['Taxes', 'expense', '8000', 'Income tax'],
  ['Taxes', 'expense', '8010', 'Sales tax paid'],
  ['Taxes', 'expense', '8020', 'Payroll tax'],
  ['Taxes', 'expense', '8030', 'Capital gains tax'],
  ['Taxes', 'expense', '8040', 'Tax preparation'],
  ['Taxes', 'expense', '8050', 'Tax penalties & interest'],

  ['Work & other', 'expense', '8100', 'Professional dues'],
  ['Work & other', 'expense', '8110', 'Union dues'],
  ['Work & other', 'expense', '8120', 'Legal fees'],
  ['Work & other', 'expense', '8130', 'Accounting fees'],
  ['Work & other', 'expense', '8140', 'Business expenses'],
  ['Work & other', 'expense', '8150', 'Storage'],
  ['Work & other', 'expense', '8160', 'Postage & courier'],
  ['Work & other', 'expense', '8170', 'Printing'],
  ['Work & other', 'expense', '8180', 'Office supplies'],
  ['Work & other', 'expense', '8190', 'Tools & equipment'],
  ['Work & other', 'expense', '8200', 'Safety equipment'],
  ['Work & other', 'expense', '8210', 'Uniforms & workwear'],
  ['Work & other', 'expense', '8220', 'Relocation'],
  ['Work & other', 'expense', '8230', 'Wedding'],
  ['Work & other', 'expense', '8240', 'Funeral'],
  ['Work & other', 'expense', '8250', 'Child support'],
  ['Work & other', 'expense', '8260', 'Alimony'],
  ['Work & other', 'expense', '8270', 'Fines'],
  ['Work & other', 'expense', '8280', 'Cash withdrawals'],
  ['Work & other', 'expense', '8290', 'Miscellaneous'],
];

export const PERSONAL_CATEGORIES = RAW.map(([group, kind, code, name]) => ({
  group,
  kind,
  code,
  name,
  color: COLORS[group] || '#6aa9ff',
}));

const norm = (value) => String(value || '').trim().toLowerCase();

const PERSONAL_INCOME = PERSONAL_CATEGORIES.filter((row) => row.kind === 'income');

/**
 * Personal income categories still coded 3xxx, as the pack now codes them 43xx.
 * Equity is derived at 3000, so an income category there reads as equity in the
 * chart. This finds the existing rows to move and leaves one alone when its
 * 43xx code is already taken by another category.
 */
export function personalIncomeRecodePlan(categories = []) {
  const live = (categories || []).filter((row) => row && !row.deleted);
  const taken = new Set(live.map((row) => String(row.code || '').trim()));
  const moves = [];
  const skipped = [];
  for (const category of live) {
    if (category.kind !== 'income') continue;
    const code = String(category.code || '').trim();
    if (!/^3\d{3}$/.test(code)) continue;
    const target = PERSONAL_INCOME.find((row) => norm(row.name) === norm(category.name))?.code || '';
    if (!target) continue;
    if (taken.has(target)) {
      skipped.push({ category, from: code, to: target });
      continue;
    }
    taken.add(target);
    moves.push({ category, from: code, to: target });
  }
  return { moves, skipped };
}

/**
 * What the starter pack would add to this browser. A category is skipped when
 * its name or its code already exists, so a second click adds nothing.
 */
export function starterPlan(data = {}) {
  const categories = data.categories || [];
  const accounts = data.accounts || [];
  const names = new Set(categories.map((row) => norm(row.name)));
  const codes = new Set(categories.map((row) => String(row.code || '').trim()));
  const accountNames = new Set(accounts.map((row) => norm(row.name)));
  const currency = accounts[0]?.currency || 'USD';
  const now = new Date().toISOString();

  const newCategories = PERSONAL_CATEGORIES.filter(
    (row) => !names.has(norm(row.name)) && !codes.has(row.code),
  ).map((row) => ({
    id: uid(),
    name: row.name,
    code: row.code,
    kind: row.kind,
    color: row.color,
    group: row.group,
    rev: 0,
    createdAt: now,
  }));

  const newAccounts = PERSONAL_ACCOUNTS.filter(
    (row) => !accountNames.has(norm(row.name)),
  ).map((row) => ({
    id: uid(),
    name: row.name,
    code: row.code,
    type: row.type,
    currency,
    openingBalance: 0,
    overdraftLimit: 0,
    archived: false,
    rev: 0,
    createdAt: now,
  }));

  return {
    categories: newCategories,
    accounts: newAccounts,
    skippedCategories: PERSONAL_CATEGORIES.length - newCategories.length,
    skippedAccounts: PERSONAL_ACCOUNTS.length - newAccounts.length,
  };
}

export const PERSONAL_GROUP_COUNT = new Set(PERSONAL_CATEGORIES.map((row) => row.group)).size;

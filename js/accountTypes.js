// The built-in account types, built the way accounting standardises them:
// every type belongs to one of the five classes — Asset, Liability, Equity,
// Income or Expense — and carries its normal balance, a suggested
// chart-of-accounts code and a plain-English description for people who have
// not done bookkeeping.
//
// Moneycraft records income and expenses as Categories, so the account pickers
// use the balance-sheet classes (Assets, Liabilities, Equity). The Income and
// Expense classes still exist in ACCOUNT_CLASSES for the reference table and
// for anything that classifies a category.
//
// Values are stored in the database, so never rename one; add a new type
// instead and let the old value keep working.

export const ACCOUNT_CLASSES = [
  {
    value: 'asset',
    label: 'Asset',
    plural: 'Assets',
    normal: 'debit',
    statement: 'Balance sheet',
    hint: 'what you own',
    summary:
      'What the business owns: money in the bank, money customers owe you, stock, equipment and investments.',
  },
  {
    value: 'liability',
    label: 'Liability',
    plural: 'Liabilities',
    normal: 'credit',
    statement: 'Balance sheet',
    hint: 'what you owe',
    summary:
      'What the business owes: credit cards, loans, unpaid bills, tax collected and money taken in advance.',
  },
  {
    value: 'equity',
    label: 'Equity',
    plural: 'Equity',
    normal: 'credit',
    statement: 'Balance sheet',
    hint: "the owner's stake",
    summary:
      "The owner's stake in the business: capital put in, draws taken out and profit kept in the business.",
  },
  {
    value: 'income',
    label: 'Income',
    plural: 'Income',
    normal: 'credit',
    statement: 'Profit and loss',
    hint: 'what you earn',
    summary:
      'Money earned from sales, services and other income. Moneycraft records these as Categories with kind Income.',
  },
  {
    value: 'expense',
    label: 'Expense',
    plural: 'Expenses',
    normal: 'debit',
    statement: 'Profit and loss',
    hint: 'what you spend',
    summary:
      'Money spent running the business, including cost of goods sold. Moneycraft records these as Categories with kind Expense.',
  },
];

export const ACCOUNT_CLASS_VALUES = ACCOUNT_CLASSES.map((row) => row.value);

const CLASS_BY_VALUE = new Map(ACCOUNT_CLASSES.map((row) => [row.value, row]));

export const ACCOUNT_TYPE_GROUPS = [
  {
    label: 'Assets',
    classification: 'asset',
    types: [
      {
        value: 'checking',
        label: 'Chequing',
        code: '1010',
        cash: true,
        description: 'The everyday bank account money is paid from and into.',
      },
      {
        value: 'savings',
        label: 'Savings',
        code: '1020',
        cash: true,
        description: 'A bank savings account, still spendable cash.',
      },
      {
        value: 'money-market',
        label: 'Money market',
        code: '1030',
        cash: true,
        description: 'A savings account that holds cash at a slightly better rate.',
      },
      {
        value: 'cd',
        label: 'Certificate of deposit (CD)',
        code: '1040',
        cash: true,
        description: 'Cash locked with the bank for a fixed term.',
      },
      {
        value: 'cash',
        label: 'Cash / till',
        code: '1000',
        cash: true,
        description: 'Notes and coins on hand, including the till float.',
      },
      {
        value: 'receivable',
        label: 'Accounts receivable',
        code: '1100',
        derived: true,
        description:
          'Money customers owe you, usually from unpaid invoices. Invoices already report this, so the account is for reference and opening balances.',
      },
      {
        value: 'inventory',
        label: 'Inventory',
        code: '1200',
        derived: true,
        description:
          'Stock held for sale, at cost. Moneycraft values stock from Items and stock movements already.',
      },
      {
        value: 'prepaid',
        label: 'Prepaid expenses',
        code: '1300',
        reports: true,
        description:
          'Already paid for something not used yet, such as insurance or rent for next year.',
      },
      {
        value: 'investment',
        label: 'Brokerage / investments',
        code: '1500',
        investment: true,
        description: 'Stocks, funds and other investments held outside a retirement account.',
      },
      {
        value: 'ira',
        label: 'Traditional IRA',
        code: '1510',
        investment: true,
        description: 'A US retirement account funded with pre-tax money.',
      },
      {
        value: 'roth-ira',
        label: 'Roth IRA',
        code: '1520',
        investment: true,
        description: 'A US retirement account funded with money already taxed.',
      },
      {
        value: 'sep-ira',
        label: 'SEP IRA',
        code: '1530',
        investment: true,
        description: 'A retirement plan for self-employed people and small businesses.',
      },
      {
        value: '401k',
        label: '401(k)',
        code: '1540',
        investment: true,
        description: 'An employer-sponsored retirement plan.',
      },
      {
        value: '403b',
        label: '403(b)',
        code: '1550',
        investment: true,
        description: 'A retirement plan for schools, hospitals and non-profits.',
      },
      {
        value: '529',
        label: '529 education',
        code: '1560',
        investment: true,
        description: 'A tax-advantaged savings plan for education costs.',
      },
      {
        value: 'hsa',
        label: 'Health savings (HSA)',
        code: '1570',
        investment: true,
        description: 'A tax-advantaged account for medical costs.',
      },
      {
        value: 'fixed-asset',
        label: 'Fixed assets',
        code: '1600',
        reports: true,
        description:
          'Equipment, vehicles, furniture and fittings used in the business rather than sold.',
      },
      {
        value: 'accumulated-depreciation',
        label: 'Accumulated depreciation',
        code: '1700',
        reports: true,
        normal: 'credit',
        contra: true,
        description:
          'Depreciation already charged against fixed assets. A negative asset that reduces their value.',
      },
      {
        value: 'other-asset',
        label: 'Other assets',
        code: '1800',
        reports: true,
        description: 'Anything else the business owns that has value, such as deposits.',
      },
    ],
  },
  {
    label: 'Liabilities',
    classification: 'liability',
    types: [
      {
        value: 'credit',
        label: 'Credit card (other)',
        code: '2010',
        card: true,
        description: 'A credit card balance you owe, for a card with no brand listed.',
      },
      {
        value: 'visa',
        label: 'Visa',
        code: '2020',
        card: true,
        description: 'A Visa credit card balance you owe.',
      },
      {
        value: 'mastercard',
        label: 'Mastercard',
        code: '2030',
        card: true,
        description: 'A Mastercard credit card balance you owe.',
      },
      {
        value: 'amex',
        label: 'American Express',
        code: '2040',
        card: true,
        description: 'An American Express card balance you owe.',
      },
      {
        value: 'discover',
        label: 'Discover',
        code: '2050',
        card: true,
        description: 'A Discover card balance you owe.',
      },
      {
        value: 'unionpay',
        label: 'UnionPay',
        code: '2060',
        card: true,
        description: 'A UnionPay card balance you owe.',
      },
      {
        value: 'jcb',
        label: 'JCB',
        code: '2070',
        card: true,
        description: 'A JCB card balance you owe.',
      },
      {
        value: 'diners',
        label: 'Diners Club',
        code: '2080',
        card: true,
        description: 'A Diners Club card balance you owe.',
      },
      {
        value: 'payable',
        label: 'Accounts payable',
        code: '2100',
        derived: true,
        description:
          'Money you owe suppliers, usually from unpaid bills. Bills already report this; the account is for reference and opening balances.',
      },
      {
        value: 'tax-payable',
        label: 'Sales tax payable',
        code: '2200',
        reports: true,
        description: 'Tax collected on sales that you still owe the tax authority.',
      },
      {
        value: 'payroll-payable',
        label: 'Payroll liabilities',
        code: '2300',
        reports: true,
        description: 'Wages, payroll tax and deductions withheld but not paid out yet.',
      },
      {
        value: 'deferred-revenue',
        label: 'Deferred revenue',
        code: '2400',
        reports: true,
        description: 'Money a customer paid in advance for work you have not done yet.',
      },
      {
        value: 'loan',
        label: 'Loan (other)',
        code: '2500',
        debt: true,
        description: 'A loan balance you owe, for a loan with no specific type.',
      },
      {
        value: 'mortgage',
        label: 'Mortgage',
        code: '2600',
        debt: true,
        description: 'A mortgage on property, usually repaid over many years.',
      },
      {
        value: 'auto-loan',
        label: 'Auto loan',
        code: '2510',
        debt: true,
        description: 'A loan secured on a vehicle.',
      },
      {
        value: 'student-loan',
        label: 'Student loan',
        code: '2520',
        debt: true,
        description: 'A loan for education costs.',
      },
      {
        value: 'personal-loan',
        label: 'Personal loan',
        code: '2530',
        debt: true,
        description: 'An unsecured loan repaid in fixed instalments.',
      },
      {
        value: 'heloc',
        label: 'Home equity line (HELOC)',
        code: '2540',
        debt: true,
        description: 'A flexible credit line secured on property.',
      },
      {
        value: 'line-of-credit',
        label: 'Line of credit',
        code: '2550',
        debt: true,
        description: 'A credit limit you can draw on and repay as needed.',
      },
    ],
  },
  {
    label: 'Equity',
    classification: 'equity',
    types: [
      {
        value: 'equity',
        label: "Owner's equity",
        code: '3000',
        description: 'What the owner has put into the business, plus profit left in it.',
      },
      {
        value: 'retained-earnings',
        label: 'Retained earnings',
        code: '3100',
        description: 'Profit kept in the business instead of being paid out to the owner.',
      },
      {
        value: 'owner-draw',
        label: 'Owner draws',
        code: '3200',
        normal: 'debit',
        contra: true,
        description: 'Money the owner took out of the business. It reduces equity.',
      },
    ],
  },
];

export const ACCOUNT_TYPES = ACCOUNT_TYPE_GROUPS.flatMap((group) => group.types);
export const ACCOUNT_TYPE_VALUES = ACCOUNT_TYPES.map((type) => type.value);

// A little room for a name of your own: at most two per balance-sheet class.
// The stored value carries the class and a slug of the name, so it syncs with
// the account and needs no separate list: x-a-office-equipment.
export const CUSTOM_TYPE_PREFIX = {
  asset: 'x-a-',
  liability: 'x-l-',
  equity: 'x-e-',
};
export const CUSTOM_TYPE_LIMIT = 2;
export const CUSTOM_TYPE_NAME_MAX = 20;

export function customTypeSlug(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, CUSTOM_TYPE_NAME_MAX)
    .replace(/-+$/g, '');
}

/** The stored value for a custom type, or '' when the name has no letters. */
export function customTypeValue(classification, name) {
  const prefix = CUSTOM_TYPE_PREFIX[String(classification ?? '')];
  const slug = customTypeSlug(name);
  return prefix && slug ? `${prefix}${slug}` : '';
}

export function isCustomType(value) {
  const text = String(value ?? '');
  return Object.values(CUSTOM_TYPE_PREFIX).some((prefix) => text.startsWith(prefix));
}

function customTypeClassification(value) {
  const text = String(value ?? '');
  for (const [classification, prefix] of Object.entries(CUSTOM_TYPE_PREFIX)) {
    if (text.startsWith(prefix)) return classification;
  }
  return '';
}

/** The words behind a custom value: x-a-office-equipment -> office equipment. */
export function customTypeName(value) {
  if (!isCustomType(value)) return '';
  const prefix = Object.values(CUSTOM_TYPE_PREFIX).find((row) =>
    String(value).startsWith(row),
  );
  return String(value)
    .slice(prefix.length)
    .replace(/-+/g, ' ')
    .trim();
}

const BY_VALUE = new Map(ACCOUNT_TYPES.map((type) => [type.value, type]));
const GROUP_OF = new Map(
  ACCOUNT_TYPE_GROUPS.flatMap((group) => group.types.map((type) => [type.value, group])),
);

/** The full record for a stored value, or null for a type this build dropped. */
export function accountTypeInfo(value) {
  return BY_VALUE.get(String(value ?? '')) || null;
}

/** A readable name for any stored value, including old or unknown ones. */
export function accountTypeLabel(value) {
  const info = accountTypeInfo(value);
  if (info) return info.label;
  if (isCustomType(value)) {
    const name = customTypeName(value);
    return name
      ? name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
      : 'Custom type';
  }
  const text = String(value ?? '').trim();
  if (!text) return 'Account';
  return text
    .replace(/[-_]+/g, ' ')
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export function accountTypeCode(value) {
  return accountTypeInfo(value)?.code || '';
}

export function accountTypeDescription(value) {
  const info = accountTypeInfo(value);
  if (info) return info.description;
  if (isCustomType(value)) {
    const cls = accountTypeClass(value);
    return `A custom ${cls ? cls.label.toLowerCase() : 'account'} type you named. It is saved with the account and sorts under that class.`;
  }
  return '';
}

/** The class record (Asset, Liability, …) for a stored type value. */
export function accountTypeClass(value) {
  if (isCustomType(value)) {
    return CLASS_BY_VALUE.get(customTypeClassification(value)) || null;
  }
  const group = GROUP_OF.get(String(value ?? ''));
  return group ? CLASS_BY_VALUE.get(group.classification) || null : null;
}

export function accountTypeClassLabel(value) {
  return accountTypeClass(value)?.label || '';
}

/** Debit or credit: the side this type normally increases on. */
export function accountTypeNormal(value) {
  const info = accountTypeInfo(value);
  return info?.normal || accountTypeClass(value)?.normal || '';
}

export function accountClassInfo(value) {
  return CLASS_BY_VALUE.get(String(value ?? '')) || null;
}

/**
 * Options for select(), grouped by accounting class. The label carries the
 * plain-English hint so a picker reads "Assets — what you own" rather than a
 * bare accounting term.
 */
export function accountTypeOptions(extraTypes = []) {
  return ACCOUNT_TYPE_GROUPS.filter((group) => group.types.length).map((group) => {
    const cls = CLASS_BY_VALUE.get(group.classification);
    const custom = extraTypes
      .filter(
        (value) =>
          isCustomType(value) && customTypeClassification(value) === group.classification,
      )
      .map((value) => ({ value, label: accountTypeLabel(value) }));
    return {
      label: cls ? `${cls.plural} — ${cls.hint}` : group.label,
      options: [
        ...group.types.map((type) => ({ value: type.value, label: type.label })),
        ...custom,
      ],
    };
  });
}

/** A grouped reference list for the "what do these mean" table. */
export function accountTypeReference() {
  return ACCOUNT_TYPE_GROUPS.map((group) => ({
    classification: group.classification,
    label: CLASS_BY_VALUE.get(group.classification)?.label || group.label,
    types: group.types.map((type) => ({
      value: type.value,
      label: type.label,
      code: type.code,
      normal: type.normal || CLASS_BY_VALUE.get(group.classification)?.normal || '',
      description: type.description,
    })),
  }));
}

export function isCreditCardType(value) {
  return accountTypeInfo(value)?.card === true;
}

export function isCashType(value) {
  return accountTypeInfo(value)?.cash === true;
}

export function isAssetType(value) {
  return accountTypeClass(value)?.value === 'asset';
}

export function isLoanType(value) {
  const info = accountTypeInfo(value);
  return Boolean(info?.debt) && !info?.card;
}

export function isDebtType(value) {
  const info = accountTypeInfo(value);
  return Boolean(info?.card || info?.debt);
}

export function isInvestmentType(value) {
  return accountTypeInfo(value)?.investment === true;
}

export function isEquityType(value) {
  return accountTypeClass(value)?.value === 'equity';
}

/** Credit cards and loans are liabilities; investments normally hold assets. */
export function isLiabilityType(value) {
  return accountTypeClass(value)?.value === 'liability';
}

/**
 * The code follows a newly chosen type, unless the number was typed by hand.
 * Both the type picker and the custom-type panel use this rule.
 */
export function followTypeCode(draft, type) {
  const previous = accountTypeCode(draft.type);
  draft.type = type;
  if (!draft.code || draft.code === previous) draft.code = accountTypeCode(type);
  return draft;
}

/**
 * A liability's opening figure is typed the way a statement shows it — what you
 * owe, positive — and stored as a credit balance. Everything else keeps its
 * signed value. The account editor and Starting balances share this rule so a
 * card cannot be entered as an asset in one place and a debt in the other.
 */
export function openingBalanceFor(type, cents) {
  const value = Number(cents) || 0;
  return isLiabilityType(type) ? -Math.abs(value) : value;
}

/** The figure to put back in an input: liabilities read as money owed. */
export function openingBalanceInput(type, cents) {
  const value = Number(cents) || 0;
  return isLiabilityType(type) ? Math.abs(value) : value;
}

/** Whether this balance-sheet type's own balance belongs in the report. */
export function accountTypeReportsValue(value) {
  return accountTypeInfo(value)?.reports === true;
}

/** Receivables, inventory and payables are calculated from documents instead. */
export function isDerivedType(value) {
  return accountTypeInfo(value)?.derived === true;
}

/**
 * A negative balance is expected on cards, loans, equity draws and
 * investments, so an overdraft limit would be meaningless there (and would
 * block ordinary use).
 */
export function overdraftExemptType(value) {
  return isLiabilityType(value) || isInvestmentType(value) || isEquityType(value);
}

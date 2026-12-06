// The built-in chart of account types: the five accounting classes, every
// type's label, code, normal balance and plain-English description, the grouped
// pickers, the server enum, and how the classes drive the balance sheet.

import {
  ACCOUNT_CLASSES,
  ACCOUNT_CLASS_VALUES,
  ACCOUNT_TYPES,
  CUSTOM_TYPE_LIMIT,
  ACCOUNT_TYPE_GROUPS,
  ACCOUNT_TYPE_VALUES,
  accountClassInfo,
  accountTypeClass,
  accountTypeClassLabel,
  accountTypeCode,
  accountTypeDescription,
  accountTypeInfo,
  accountTypeLabel,
  accountTypeNormal,
  accountTypeOptions,
  accountTypeReference,
  accountTypeReportsValue,
  customTypeValue,
  isAssetType,
  isCashType,
  isCreditCardType,
  isCustomType,
  isDebtType,
  isEquityType,
  isInvestmentType,
  isLiabilityType,
  isLoanType,
  followTypeCode,
  openingBalanceFor,
  openingBalanceInput,
  overdraftExemptType,
} from '../../../js/accountTypes.js';
import { accountOverdraft } from '../../../js/model.js';
import { balanceSheet } from '../../../js/accounting.js';
import { ENTITIES } from '../../server/entities.js';

const has = (value) => ACCOUNT_TYPE_VALUES.includes(value);

export default async function accountTypeChecks(check) {
  /* ------------------------------------------------------------- classes */

  check(
    'account types: all five accounting classes are defined',
    ACCOUNT_CLASS_VALUES.join(',') === 'asset,liability,equity,income,expense',
    ACCOUNT_CLASS_VALUES.join(','),
  );
  check(
    'account types: each class carries its normal balance and an explanation',
    ACCOUNT_CLASSES.every(
      (row) =>
        ['debit', 'credit'].includes(row.normal) &&
        row.label &&
        row.summary.length > 40 &&
        row.statement,
    ),
    JSON.stringify(ACCOUNT_CLASSES.map((row) => `${row.value}:${row.normal}`)),
  );

  /* --------------------------------------------------------------- types */

  check(
    'account types: card brands are their own types',
    ['visa', 'mastercard', 'amex', 'discover'].every(has) &&
      accountTypeLabel('visa') === 'Visa' &&
      accountTypeLabel('mastercard') === 'Mastercard' &&
      accountTypeLabel('amex') === 'American Express',
    ACCOUNT_TYPE_VALUES.join(','),
  );
  check(
    'account types: standard balance-sheet types are built in',
    [
      'checking',
      'savings',
      'money-market',
      'cd',
      'cash',
      'receivable',
      'inventory',
      'prepaid',
      'fixed-asset',
      'accumulated-depreciation',
      'other-asset',
      'payable',
      'tax-payable',
      'payroll-payable',
      'deferred-revenue',
      'equity',
      'retained-earnings',
      'owner-draw',
      'mortgage',
      'heloc',
      'ira',
      'roth-ira',
      '401k',
      '529',
      'hsa',
    ].every(has),
    ACCOUNT_TYPE_VALUES.join(','),
  );
  check(
    'account types: every type has a class, code, label and description',
    ACCOUNT_TYPES.every(
      (type) =>
        ACCOUNT_CLASS_VALUES.includes(accountTypeClass(type.value)?.value) &&
        /^\d{4}$/.test(type.code) &&
        type.label.trim().length > 1 &&
        type.description.length > 20 &&
        accountTypeInfo(type.value) === type,
    ),
    ACCOUNT_TYPES.filter((type) => !type.description || type.description.length <= 20)
      .map((type) => type.value)
      .join(','),
  );
  check(
    'account types: values are unique and fit the database column',
    new Set(ACCOUNT_TYPE_VALUES).size === ACCOUNT_TYPE_VALUES.length &&
      ACCOUNT_TYPE_VALUES.every((value) => value.length <= 24),
  );
  check(
    'account types: normal balances follow the class, with contra overrides',
    accountTypeNormal('checking') === 'debit' &&
      accountTypeNormal('visa') === 'credit' &&
      accountTypeNormal('equity') === 'credit' &&
      accountTypeNormal('accumulated-depreciation') === 'credit' &&
      accountTypeNormal('owner-draw') === 'debit',
    ACCOUNT_TYPES.map((type) => `${type.value}:${accountTypeNormal(type.value)}`).join(','),
  );

  /* -------------------------------------------------------------- pickers */

  check(
    'account types: the picker groups by asset, liability and equity',
    accountTypeOptions().length === ACCOUNT_TYPE_GROUPS.length &&
      accountTypeOptions().map((group) => group.label).join('|') ===
        'Assets — what you own|Liabilities — what you owe|Equity — the owner\'s stake',
    JSON.stringify(accountTypeOptions().map((group) => group.label)),
  );
  check(
    'account types: the grouped picker shows every type once',
    accountTypeOptions()
      .flatMap((group) => group.options)
      .map((option) => option.value)
      .join(',') === ACCOUNT_TYPE_VALUES.join(','),
  );
  check(
    'account types: the reference covers every type with its description',
    accountTypeReference().flatMap((group) => group.types).length === ACCOUNT_TYPES.length &&
      accountTypeReference().every((group) => group.types.every((type) => type.description)),
  );
  check(
    'account types: a legacy or unknown value still reads sensibly',
    accountTypeLabel('other') === 'Other' &&
      accountTypeLabel('business-credit-line') === 'Business Credit Line' &&
      accountTypeLabel('') === 'Account' &&
      accountTypeCode('visa') === '2020' &&
      accountTypeCode('nope') === '' &&
      accountClassInfo('income')?.label === 'Income',
  );

  /* ----------------------------------------------------------- behaviour */

  check(
    'account types: classes and predicates agree',
    accountTypeClass('visa')?.value === 'liability' &&
      accountTypeClassLabel('fixed-asset') === 'Asset' &&
      isCreditCardType('visa') &&
      isCashType('money-market') &&
      isCashType('cd') &&
      isAssetType('fixed-asset') &&
      isLoanType('mortgage') &&
      isDebtType('heloc') &&
      isDebtType('amex') &&
      isInvestmentType('roth-ira') &&
      isEquityType('owner-draw') &&
      isLiabilityType('tax-payable') &&
      !isLiabilityType('savings') &&
      !isCashType('credit'),
  );
  check(
    'account types: only hand-kept balance-sheet types report their own value',
    accountTypeReportsValue('fixed-asset') &&
      accountTypeReportsValue('tax-payable') &&
      accountTypeReportsValue('deferred-revenue') &&
      !accountTypeReportsValue('receivable') &&
      !accountTypeReportsValue('inventory') &&
      !accountTypeReportsValue('payable') &&
      !accountTypeReportsValue('visa') &&
      !accountTypeReportsValue('checking'),
  );

  /* -------------------------------------------------------- custom types */

  check(
    'account types: two custom names fit per class',
    CUSTOM_TYPE_LIMIT === 2 &&
      customTypeValue('asset', 'Office equipment') === 'x-a-office-equipment' &&
      customTypeValue('liability', 'Business & credit') === 'x-l-business-and-credit' &&
      customTypeValue('equity', 'Owner loan') === 'x-e-owner-loan' &&
      customTypeValue('asset', '!!!') === '' &&
      customTypeValue('income', 'Revenue') === '',
    [
      customTypeValue('asset', 'Office equipment'),
      customTypeValue('liability', 'Business & credit'),
    ].join(','),
  );
  check(
    'account types: a custom value stays inside the 24-character column',
    customTypeValue('asset', 'A'.repeat(40)).length === 24 &&
      customTypeValue('asset', 'A'.repeat(40)).length <= 24,
    customTypeValue('asset', 'A'.repeat(40)),
  );
  check(
    'account types: a custom type reads back with its name, class and balance',
    isCustomType('x-a-office-equipment') &&
      !isCustomType('checking') &&
      accountTypeLabel('x-a-office-equipment') === 'Office Equipment' &&
      accountTypeClass('x-a-office-equipment')?.value === 'asset' &&
      accountTypeClassLabel('x-l-tax-debt') === 'Liability' &&
      accountTypeNormal('x-l-tax-debt') === 'credit' &&
      accountTypeNormal('x-e-owner-loan') === 'credit' &&
      /custom/i.test(accountTypeDescription('x-a-office-equipment')),
  );
  check(
    'account types: custom types join the picker under their class',
    (() => {
      const options = accountTypeOptions([
        'x-a-office-equipment',
        'x-l-tax-debt',
        'x-e-owner-loan',
      ]);
      const assets = options.find((group) => group.label.startsWith('Assets'));
      const liabilities = options.find((group) => group.label.startsWith('Liabilities'));
      const equity = options.find((group) => group.label.startsWith('Equity'));
      return (
        assets.options.at(-1)?.value === 'x-a-office-equipment' &&
        assets.options.at(-1)?.label === 'Office Equipment' &&
        liabilities.options.at(-1)?.value === 'x-l-tax-debt' &&
        equity.options.at(-1)?.value === 'x-e-owner-loan' &&
        options.flatMap((group) => group.options).length === ACCOUNT_TYPE_VALUES.length + 3
      );
    })(),
  );
  check(
    'account types: the server pattern accepts custom values only',
    (() => {
      const pattern = ENTITIES.account.fields.type.pattern;
      return (
        pattern instanceof RegExp &&
        pattern.test(customTypeValue('asset', 'Office equipment')) &&
        pattern.test(customTypeValue('liability', 'Business & credit')) &&
        pattern.test(customTypeValue('asset', 'A'.repeat(40))) &&
        !pattern.test('x-z-nope') &&
        !pattern.test('custom-asset') &&
        !pattern.test('my own type')
      );
    })(),
  );
  check(
    'account types: custom liabilities and equity are exempt from overdraft, assets are not',
    overdraftExemptType('x-l-tax-debt') &&
      overdraftExemptType('x-e-owner-loan') &&
      !overdraftExemptType('x-a-office-equipment') &&
      accountOverdraft(
        { type: 'x-l-tax-debt', openingBalance: -5000, overdraftLimit: 0 },
        [],
        -1000,
      ).exceeded === false,
  );

  const savings = { type: 'savings', openingBalance: 0, overdraftLimit: 0 };
  const visa = { type: 'visa', openingBalance: -50000, overdraftLimit: 0 };
  const mortgage = { type: 'mortgage', openingBalance: -9000000, overdraftLimit: 0 };
  const ira = { type: 'roth-ira', openingBalance: -100, overdraftLimit: 0 };
  check(
    'account types: a chequing account is still held to its limit',
    accountOverdraft(savings, [], -1000).exceeded === true,
  );
  check(
    'account types: every card brand, loan, investment and equity is exempt',
    accountOverdraft(visa, [], -1000).exceeded === false &&
      accountOverdraft(mortgage, [], -1000).exceeded === false &&
      accountOverdraft(ira, [], -1000).exceeded === false &&
      overdraftExemptType('discover') &&
      overdraftExemptType('auto-loan') &&
      overdraftExemptType('401k') &&
      overdraftExemptType('owner-draw') &&
      !overdraftExemptType('checking'),
  );
  check(
    'account types: the server accepts exactly the built-in list',
    ENTITIES.account.fields.type.values.join(',') === ACCOUNT_TYPE_VALUES.join(','),
    JSON.stringify(ENTITIES.account.fields.type.values),
  );

  // The type picker and the custom-type panel share this rule, so a stale
  // suggested number follows the new type but a hand-typed number is kept.
  const follow = { type: 'checking', code: '1010' };
  const kept = { type: 'checking', code: '1999' };
  const blank = { type: 'checking', code: '' };
  followTypeCode(follow, 'visa');
  followTypeCode(kept, 'visa');
  followTypeCode(blank, 'visa');
  check(
    'account types: the code follows the type unless it was typed by hand',
    follow.code === '2020' && kept.code === '1999' && blank.code === '2020',
    JSON.stringify({ follow, kept, blank }),
  );

  /* --------------------------------------------------- opening balances */

  // One rule for the account editor and Starting balances: a liability's figure
  // is typed as what you owe and stored as a credit, so the chart shows debt.
  check(
    'account types: a liability opening figure is typed positive and stored as a credit',
    openingBalanceFor('visa', 50000) === -50000 &&
      openingBalanceFor('mortgage', -50000) === -50000 &&
      openingBalanceFor('tax-payable', 2500) === -2500 &&
      openingBalanceFor('x-l-tax-debt', 2500) === -2500 &&
      openingBalanceFor('checking', 50000) === 50000 &&
      openingBalanceFor('equity', -50000) === -50000,
    ['visa', 'mortgage', 'tax-payable', 'checking', 'equity']
      .map((type) => `${type}:${openingBalanceFor(type, 50000)}`)
      .join(','),
  );
  check(
    'account types: an opening figure reads back the way it was typed',
    openingBalanceInput('visa', -50000) === 50000 &&
      openingBalanceInput('tax-payable', -20000) === 20000 &&
      openingBalanceInput('x-l-tax-debt', -2500) === 2500 &&
      openingBalanceInput('checking', 50000) === 50000 &&
      openingBalanceInput('checking', -50000) === -50000,
    ['visa', 'tax-payable', 'checking'].map((type) => `${type}:${openingBalanceInput(type, -50000)}`).join(','),
  );

  /* ------------------------------------------------------- balance sheet */

  const sheet = balanceSheet(
    {
      accounts: [
        { id: 'a1', name: 'Bank', type: 'checking', openingBalance: 100000, currency: 'USD' },
        { id: 'a2', name: 'Van', type: 'fixed-asset', openingBalance: 500000, currency: 'USD' },
        { id: 'a3', name: 'GST owed', type: 'tax-payable', openingBalance: -20000, currency: 'USD' },
        { id: 'a4', name: 'A/P', type: 'payable', openingBalance: -90000, currency: 'USD' },
        { id: 'a5', name: 'Owner', type: 'equity', openingBalance: 0, currency: 'USD' },
      ],
      transactions: [],
      invoices: [],
      invoiceLines: [],
      payments: [],
      bills: [],
      billLines: [],
      billPayments: [],
      products: [],
      stockMovements: [],
      clients: [],
    },
    '2026-12-05',
  );
  check(
    'account types: the balance sheet includes fixed assets and hand-kept liabilities',
    sheet.assets.some((row) => row.label === 'Van') &&
      sheet.liabilities.some((row) => row.label === 'GST owed') &&
      sheet.totalAssets === 600000 &&
      sheet.totalLiabilities === 20000,
    `${sheet.totalAssets}/${sheet.totalLiabilities}`,
  );
  check(
    'account types: derived receivables and payables are not counted twice',
    !sheet.assets.some((row) => row.label === 'A/P') &&
      !sheet.liabilities.some((row) => row.label === 'A/P'),
    JSON.stringify(sheet.liabilities),
  );
}

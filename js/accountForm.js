// The one account form. First-run setup and Settings both build their fields
// and their saved row here, so a card's opening figure is a credit in both
// places, the code follows the type in both places, and a field added later
// cannot be forgotten by one of the two.

import { currencyProblem, parseMoney, uid } from './lib.js';
import {
  accountTypeClassLabel,
  accountTypeCode,
  accountTypeDescription,
  accountTypeNormal,
  accountTypeOptions,
  followTypeCode,
  isLiabilityType,
  openingBalanceFor,
  openingBalanceInput,
} from './accountTypes.js';
import { field, input, select } from './ui.js';

/** A blank account, in the book's currency unless one is given. */
export function accountDraft(currency = 'USD') {
  return {
    name: '',
    code: '',
    type: 'checking',
    currency: currency || 'USD',
    openingBalance: 0,
    overdraftLimit: 0,
    interestRateBp: 0,
  };
}

/** The first problem with the draft, or '' when it can be saved. */
export function accountProblem(draft) {
  if (!String(draft?.name || '').trim()) return 'An account needs a name.';
  return currencyProblem(draft?.currency, { required: true }) || '';
}

/**
 * The shared fields, in the order both forms show them. `onRefresh` is called
 * when the type changes, because the hint and the opening sign follow it.
 */
export function accountFields(
  draft,
  { onRefresh = null, customTypes = [], currency = draft.currency } = {},
) {
  const liability = isLiabilityType(draft.type);
  const shown = openingBalanceInput(draft.type, draft.openingBalance);
  return [
    field(
      'Name',
      input({
        value: draft.name,
        placeholder: 'Everyday chequing',
        oninput: (event) => (draft.name = event.target.value),
      }),
    ),
    field(
      'Code',
      input({
        value: draft.code || '',
        placeholder: accountTypeCode(draft.type) || '1010',
        oninput: (event) => (draft.code = event.target.value),
      }),
      'Leave it empty and it takes the suggested number for the type.',
    ),
    field(
      'Type',
      select(accountTypeOptions(customTypes), draft.type, (value) => {
        followTypeCode(draft, value);
        onRefresh?.();
      }),
      `${accountTypeClassLabel(draft.type)} · normal ${accountTypeNormal(draft.type)} balance. ${accountTypeDescription(draft.type)}`,
    ),
    field(
      'Currency',
      input({
        value: draft.currency,
        maxlength: 3,
        oninput: (event) => (draft.currency = event.target.value.toUpperCase()),
      }),
    ),
    field(
      'Opening balance',
      input({
        value: shown ? (shown / 100).toFixed(2) : '',
        placeholder: '0.00',
        inputmode: 'decimal',
        oninput: (event) => (draft.openingBalance = parseMoney(event.target.value) || 0),
      }),
      liability
        ? 'What you owe on this card or loan. Type it as a positive amount; it is stored as a credit balance.'
        : 'What the account held when the books start.',
    ),
    field(
      'Overdraft limit',
      input({
        value: draft.overdraftLimit ? (draft.overdraftLimit / 100).toFixed(2) : '',
        placeholder: '0.00 — no overdraft',
        inputmode: 'decimal',
        oninput: (event) => (draft.overdraftLimit = parseMoney(event.target.value) || 0),
      }),
      `How far ${draft.name || 'this account'} may go below zero. 0 blocks an overdraft; credit cards and loans are exempt.`,
    ),
    field(
      'Interest rate (APR)',
      input({
        value: draft.interestRateBp ? (draft.interestRateBp / 100).toFixed(2) : '',
        placeholder: '0.00 — no interest',
        inputmode: 'decimal',
        oninput: (event) => (draft.interestRateBp = Math.abs(parseMoney(event.target.value) || 0)),
      }),
      'Only used by the debt payoff calculator on Reports. A card or loan rate goes here; leave 0 when there is none.',
    ),
  ];
}

/**
 * The row both forms save: a new id and defaults for a create, and for an edit
 * every field the form does not show (reconciledThrough, most importantly) is
 * kept from the row being edited.
 */
export function accountRow(draft, editing = null) {
  return {
    ...(editing || {}),
    id: editing?.id || uid(),
    name: String(draft.name).trim(),
    code: String(draft.code || '').trim() || accountTypeCode(draft.type),
    type: draft.type,
    currency: String(draft.currency || '').trim().toUpperCase(),
    openingBalance: openingBalanceFor(draft.type, draft.openingBalance),
    overdraftLimit: Math.max(0, Number(draft.overdraftLimit) || 0),
    interestRateBp: Math.max(0, Math.round(Number(draft.interestRateBp) || 0)),
    archived: editing?.archived ?? false,
    rev: editing?.rev ?? 0,
    createdAt: editing?.createdAt ?? new Date().toISOString(),
  };
}

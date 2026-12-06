// Format checks: one date format everywhere, and the other fields that only
// make sense in one shape (tax rates, currency codes, email addresses).

import {
  currencyProblem,
  dateFieldsProblem,
  dateProblem,
  emailProblem,
  isIsoDate,
  lineTaxProblem,
  monthProblem,
  parseDate,
  percentProblem,
  rowFormatProblem,
  taxBpFieldProblem,
  taxBpProblem,
} from '../../../js/lib.js';

export default function formatChecks(check) {
  check(
    'format: an ISO date must be a real day in YYYY-MM-DD',
    isIsoDate('2026-12-04') &&
      !isIsoDate('2026-02-30') &&
      !isIsoDate('2026-2-4') &&
      !isIsoDate('12/04/2026') &&
      !isIsoDate('2026-12-04T00:00:00Z') &&
      !isIsoDate('') &&
      !isIsoDate(null),
  );
  check(
    'format: typed dates normalise to ISO and impossible days are refused',
    parseDate('2026-12-04') === '2026-12-04' &&
      parseDate('2026-2-4') === '2026-02-04' &&
      parseDate('12/4/2026') === '2026-12-04' &&
      parseDate('4/12/2026', { dayFirst: true }) === '2026-12-04' &&
      parseDate('2026-02-30') === null &&
      parseDate('2/30/2026') === null,
  );
  check(
    'format: a required date cannot be blank, and a bad one is named',
    dateProblem('', { field: 'Issue date' }) === 'Issue date is required.' &&
      dateProblem('', { field: 'Due date', required: false }) === '' &&
      dateProblem('2026-12-04', { field: 'Issue date' }) === '' &&
      dateProblem('12/04/2026', { field: 'Issue date' }).includes('Issue date') &&
      dateProblem('2026-02-30', { field: 'Issue date' }) !== '',
  );
  check(
    'format: a malformed date anywhere on a row is caught and named',
    dateFieldsProblem({ issueDate: '2026-12-04', sentOn: null }) === '' &&
      dateFieldsProblem({ date: '2026-12-04', createdAt: 'whenever' }) === '' &&
      dateFieldsProblem({ expectedDate: 'next week' }) ===
        'Expected date must be a real date (YYYY-MM-DD).' &&
      dateFieldsProblem({ reconciledThrough: '2026-02-30' }) !== '',
  );
  check(
    'format: percentages and stored tax rates stay inside their range',
    percentProblem('8') === '' &&
      percentProblem('8.25') === '' &&
      percentProblem('') === '' &&
      percentProblem('101') !== '' &&
      percentProblem('8%') !== '' &&
      taxBpProblem(800) === '' &&
      taxBpProblem(10000) === '' &&
      taxBpProblem(10001) !== '' &&
      taxBpProblem(8.5) !== '' &&
      taxBpProblem(-1) !== '',
  );
  check(
    'format: a stored tax rate may be blank (inherit) but otherwise stays 0–100%',
    taxBpFieldProblem(null) === '' &&
      taxBpFieldProblem(undefined) === '' &&
      taxBpFieldProblem(900) === '' &&
      taxBpFieldProblem(10001) !== '' &&
      taxBpFieldProblem(8.5) !== '',
  );
  check(
    'format: budget months are YYYY-MM and the row checker combines the rules',
    monthProblem('2026-12') === '' &&
      monthProblem('2026-13') !== '' &&
      monthProblem('12/2026') !== '' &&
      monthProblem('', { required: false }) === '' &&
      rowFormatProblem({ date: '2026-12-04', month: '2026-12', taxBp: 1300 }) === '' &&
      rowFormatProblem({ month: '2026-13' }) !== '' &&
      rowFormatProblem({ taxBp: 10001 }) !== '' &&
      rowFormatProblem({ date: '12/04/2026' }) !== '',
  );
  check(
    'format: a line tax rate is named by its position',
    lineTaxProblem([{ taxBp: null }, { taxBp: 500 }]) === '' &&
      lineTaxProblem([]) === '' &&
      lineTaxProblem([{ taxBp: null }, { taxBp: 20000 }]) ===
        'Line 2 tax % must be between 0 and 100.',
  );
  check(
    'format: currency codes are three letters',
    currencyProblem('USD') === '' &&
      currencyProblem('usd') === '' &&
      currencyProblem('', { required: false }) === '' &&
      currencyProblem('', { required: true }) !== '' &&
      currencyProblem('US') !== '' &&
      currencyProblem('USDD') !== '',
  );
  check(
    'format: an optional email is checked only when it is present',
    emailProblem('') === '' &&
      emailProblem('billing@acme.com') === '' &&
      emailProblem('not-an-email') !== '' &&
      emailProblem('a@b') !== '',
  );
}

// Net worth over time and the debt payoff calculator: pure arithmetic shared
// by the Reports cards, the check suite and the browser.
import * as accounting from '../../../js/accounting.js';
import { debtPayoff } from '../../../js/planning.js';

function book(accounts, transactions) {
  return {
    accounts,
    transactions,
    invoices: [],
    invoiceLines: [],
    bills: [],
    billLines: [],
    payments: [],
    billPayments: [],
    products: [],
    stockMovements: [],
    clients: [],
  };
}

export default function netWorthChecks(check) {
  const data = book(
    [
      { id: 'checking', name: 'Checking', type: 'checking', openingBalance: 100000, currency: 'USD' },
      { id: 'card', name: 'Card', type: 'credit', openingBalance: -20000, currency: 'USD' },
    ],
    [
      { id: 'tx-1', accountId: 'checking', date: '2026-02-10', amount: 50000, cleared: true },
      { id: 'tx-2', accountId: 'checking', date: '2026-04-02', amount: 99900, cleared: true },
    ],
  );
  const trend = accounting.netWorthTrend(data, { months: 3, anchor: '2026-03-15' });
  check(
    'net worth trend: one point per month end, ending on the anchor month',
    trend.rows.length === 3 &&
      trend.rows.map((row) => row.month).join(',') === '2026-01,2026-02,2026-03' &&
      trend.rows[2].asOf === '2026-03-31',
    JSON.stringify(trend.rows.map((row) => [row.month, row.asOf])),
  );
  check(
    'net worth trend: each month is assets less liabilities from the balance sheet',
    trend.rows[0].net === 80000 &&
      trend.rows[0].assets === 100000 &&
      trend.rows[0].liabilities === 20000 &&
      trend.rows[1].net === 130000 &&
      trend.rows[1].change === 50000 &&
      trend.current === 130000 &&
      trend.change === 50000 &&
      trend.high === 130000 &&
      trend.low === 80000,
    JSON.stringify(trend.rows),
  );
  check(
    'net worth trend: a row after the anchor month end is not counted',
    trend.rows[2].net === 130000,
    JSON.stringify(trend.rows[2]),
  );

  const debts = [
    { id: 'card', name: 'Card', balance: 400000, rateBp: 1999 },
    { id: 'loan', name: 'Loan', balance: 100000, rateBp: 500 },
  ];
  const avalanche = debtPayoff(debts, { monthlyPayment: 50000, strategy: 'avalanche' });
  const snowball = debtPayoff(debts, { monthlyPayment: 50000, strategy: 'snowball' });
  check(
    'debt payoff: avalanche orders by rate, snowball by balance',
    avalanche.debts.map((debt) => debt.name).join(',') === 'Card,Loan' &&
      snowball.debts.map((debt) => debt.name).join(',') === 'Loan,Card',
    JSON.stringify([avalanche.debts.map((debt) => debt.name), snowball.debts.map((debt) => debt.name)]),
  );

  const noInterest = debtPayoff([{ name: 'Loan', balance: 100000, rateBp: 0 }], {
    monthlyPayment: 50000,
  });
  check(
    'debt payoff: an interest-free balance clears in whole payments',
    noInterest.months === 2 &&
      noInterest.totalInterest === 0 &&
      noInterest.totalPaid === 100000 &&
      noInterest.schedule[0].remaining === 50000 &&
      noInterest.problem === '',
    JSON.stringify(noInterest),
  );

  const withInterest = debtPayoff([{ name: 'Card', balance: 100000, rateBp: 1200 }], {
    monthlyPayment: 10000,
  });
  check(
    'debt payoff: interest stretches the plan and is reported separately',
    withInterest.months > 10 &&
      withInterest.months !== null &&
      withInterest.totalInterest > 0 &&
      withInterest.totalPaid > 100000,
    JSON.stringify({
      months: withInterest.months,
      interest: withInterest.totalInterest,
      paid: withInterest.totalPaid,
    }),
  );

  const tooLow = debtPayoff([{ name: 'Card', balance: 100000, rateBp: 1200 }], {
    monthlyPayment: 500,
  });
  check(
    'debt payoff: a payment below the interest is refused, not simulated forever',
    tooLow.months === null && tooLow.problem.includes('does not cover') && tooLow.schedule.length >= 2,
    JSON.stringify({ months: tooLow.months, problem: tooLow.problem }),
  );

  check(
    'debt payoff: no debts is a clean zero',
    debtPayoff([], { monthlyPayment: 1000 }).months === 0 &&
      debtPayoff([{ name: 'Paid', balance: 0 }], { monthlyPayment: 1000 }).months === 0,
    '',
  );
}

// Net worth over the last twelve months and a debt payoff calculator.
// The trend reuses accounting.balanceSheet at each month end, so it can never
// disagree with the point-in-time estimate in the card above it. The calculator
// is planning.debtPayoff with the balances and APRs from the liability
// accounts, so its arithmetic is checked without a browser.

import { el, fmtDate, fmtMoney, monthLabel, todayISO } from '../../lib.js';
import * as accounting from '../../accounting.js';
import * as model from '../../model.js';
import * as state from '../../state.js';
import { isDebtType } from '../../accountTypes.js';
import { debtPayoff } from '../../planning.js';
import { banner, card, kpi, table } from '../../ui.js';

// Kept outside the render so typing a payment and repainting the page does not
// reset the calculator.
const view = {
  monthlyPayment: 0,
  strategy: 'avalanche',
};

function payoffLabel(months) {
  if (!months) return '—';
  const [year, month] = todayISO().slice(0, 7).split('-').map(Number);
  return new Date(year, month - 1 + months - 1, 1, 12).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
}

export function netWorthCard(root, ctx, currency) {
  const { data } = state;
  const trend = accounting.netWorthTrend(data, { months: 12 });
  const debts = data.accounts
    .filter((account) => !account.deleted && !account.archived && isDebtType(account.type))
    .map((account) => {
      const balance = model.accountBalance(account, data.transactions);
      return {
        id: account.id,
        name: account.name,
        balance: Math.abs(Math.min(0, balance)),
        rateBp: Math.max(0, Math.round(Number(account.interestRateBp) || 0)),
      };
    })
    .filter((debt) => debt.balance > 0);
  const totalDebt = debts.reduce((total, debt) => total + debt.balance, 0);

  // A starting payment that would clear the balance in about three years.
  if (!view.monthlyPayment && totalDebt) view.monthlyPayment = Math.max(2500, Math.round(totalDebt / 36));

  const plan = debtPayoff(debts, {
    monthlyPayment: view.monthlyPayment,
    strategy: view.strategy,
  });

  const trendRows = trend.rows.map((row) => [
    monthLabel(row.month),
    el('span', { class: 'num' }, fmtMoney(row.assets, currency)),
    el('span', { class: 'num' }, fmtMoney(row.liabilities, currency)),
    el(
      'span',
      { class: `num ${row.net < 0 ? 'amount-neg' : 'amount-pos'}` },
      fmtMoney(row.net, currency),
    ),
    el(
      'span',
      { class: `num ${row.change < 0 ? 'amount-neg' : row.change > 0 ? 'amount-pos' : 'muted'}` },
      row.change === 0 ? '—' : `${row.change > 0 ? '+' : ''}${fmtMoney(row.change, currency)}`,
    ),
  ]);

  root.append(
    card(
      `Net worth & debt payoff · ${monthed(trend.from)} → ${monthed(trend.to)}`,
      el(
        'p',
        { class: 'muted' },
        'Assets less liabilities at each month end, from the same estimate as the balance sheet above. An invoice counts from its issue date; an early payment is not rewound, so older months can read a little high.',
      ),
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Net worth now', fmtMoney(trend.current, currency), 'assets less liabilities', trend.current < 0 ? 'danger' : 'ok'),
        kpi(
          '12-month change',
          `${trend.change > 0 ? '+' : ''}${fmtMoney(trend.change, currency)}`,
          `from ${monthed(trend.from)}`,
          trend.change < 0 ? 'danger' : 'ok',
        ),
        kpi('Twelve-month high', fmtMoney(trend.high, currency), 'best month end'),
        kpi('Twelve-month low', fmtMoney(trend.low, currency), 'worst month end'),
      ),
      table(['Month', 'Assets', 'Liabilities', 'Net worth', 'Change'], trendRows),
      el(
        'p',
        { class: 'muted' },
        'Accounts, open documents and weighted stock. Not a double-entry balance sheet.',
      ),
    ),
  );

  root.append(
    card(
      'Debt payoff calculator',
      el(
        'p',
        { class: 'muted' },
        'Every card and loan account with a balance. Set its APR in Settings → Accounts; a rate left at 0 still pays off, it just accrues no interest. Avalanche pays the highest rate first, snowball the smallest balance.',
      ),
      debts.length
        ? el(
            'div',
            { class: 'form-grid' },
            el(
              'label',
              { class: 'field' },
              el('span', {}, 'Monthly payment'),
              el(
                'input',
                {
                  type: 'text',
                  inputmode: 'decimal',
                  value: view.monthlyPayment ? (view.monthlyPayment / 100).toFixed(2) : '',
                  placeholder: '0.00',
                  oninput: (event) => {
                    view.monthlyPayment = Math.abs(
                      Math.round(Number(String(event.target.value).replace(/[^0-9.]/g, '')) * 100) || 0,
                    );
                  },
                  onchange: () => ctx.refresh(),
                },
              ),
              el('small', {}, `Total across all debts, in ${currency}.`),
            ),
            el(
              'label',
              { class: 'field' },
              el('span', {}, 'Order'),
              el(
                'select',
                {
                  onchange: (event) => {
                    view.strategy = event.target.value;
                    ctx.refresh();
                  },
                },
                el('option', { value: 'avalanche' }, 'Avalanche · highest rate first'),
                el('option', { value: 'snowball' }, 'Snowball · smallest balance first'),
              ),
              el('small', {}, `Order: ${plan.debts.map((debt) => debt.name).join(' → ') || '—'}`),
            ),
          )
        : null,
      debts.length ? null : el('p', { class: 'muted' }, 'No card or loan account carries a balance.'),
      plan.problem ? banner(plan.problem, 'warn') : null,
      debts.length
        ? el(
            'div',
            { class: 'grid cols-4' },
            kpi(
              'Debt today',
              fmtMoney(totalDebt, currency),
              `${debts.length} account${debts.length === 1 ? '' : 's'}`,
            ),
            kpi('Months to clear', plan.months === null ? '—' : String(plan.months), 'at this payment'),
            kpi('Interest paid', fmtMoney(plan.totalInterest, currency), 'over the payoff'),
            kpi('Debt-free', payoffLabel(plan.months), payoffLabel(plan.months) === '—' ? 'raise the payment' : 'if nothing changes'),
          )
        : null,
      debts.length
        ? table(
            ['Order', 'Account', 'Balance', 'APR', 'Monthly interest'],
            plan.debts.map((debt, index) => [
              el('span', { class: 'muted' }, String(index + 1)),
              debt.name,
              el('span', { class: 'num' }, fmtMoney(debt.balance, currency)),
              debt.rateBp ? `${(debt.rateBp / 100).toFixed(2)}%` : el('span', { class: 'muted' }, '—'),
              el(
                'span',
                { class: 'num' },
                fmtMoney(Math.round((debt.balance * debt.rateBp) / 10000 / 12), currency),
              ),
            ]),
          )
        : null,
      plan.schedule.length
        ? el(
            'details',
            {},
            el('summary', {}, `First ${Math.min(12, plan.schedule.length)} months`),
            table(
              ['Month', 'Paid', 'Interest', 'Balance left'],
              plan.schedule.slice(0, 12).map((row) => [
                String(row.month),
                el('span', { class: 'num' }, fmtMoney(row.paid, currency)),
                el('span', { class: 'num' }, fmtMoney(row.interest, currency)),
                el('span', { class: 'num' }, fmtMoney(row.remaining, currency)),
              ]),
            ),
          )
        : null,
      el('p', { class: 'muted' }, `Calculator as at ${fmtDate(todayISO())}. Payments are applied monthly; there are no fees or minimum-payment rules.`),
    ),
  );
}

/** "2026-11" -> "Nov 2026". */
function monthed(month) {
  return monthLabel(`${month}-01`);
}

// CPA-Ready Year-End Tax Packet & Quarterly Estimated Tax Calculator.
// Bundles Profit & Loss, Category Deduction Schedule, Sales Tax Collected vs. Paid,
// Quarterly Estimated Tax Payments, and Double-Entry Trial Balance verification.

import { csvMoney, download, el, fmtMoney, toCsv, todayISO } from '../../lib.js';
import * as state from '../../state.js';
import { taxSummary } from '../../taxes.js';
import { auditBooksIntegrity } from '../../doubleEntry.js';
import { button, card, kpi, table } from '../../ui.js';

const ui = { effectiveRatePct: 25 };

function downloadCpaPacket(pl, tax, audit, currency, estTax, quarterly) {
  const lines = [
    `# MoneyCraft CPA Tax Packet (${pl.from} → ${pl.to})`,
    `Generated: ${todayISO()}`,
    '',
    '## 1. Executive Income & Estimated Tax Summary',
    `- **Gross Income:** ${fmtMoney(pl.totalIncome, currency)}`,
    `- **Total Deductible Expenses:** ${fmtMoney(pl.totalExpenses, currency)}`,
    `- **Estimated Net Taxable Profit:** ${fmtMoney(pl.net, currency)}`,
    `- **Assumed Effective Tax Rate:** ${ui.effectiveRatePct}%`,
    `- **Estimated Annual Income Tax:** ${fmtMoney(estTax, currency)}`,
    `- **Suggested Quarterly Estimated Payment (4×):** ${fmtMoney(quarterly, currency)} (Apr 15 · Jun 15 · Sep 15 · Jan 15)`,
    '',
    '## 2. Sales Tax / VAT Summary',
    `- **Tax Collected (Invoices):** ${fmtMoney(tax.collected, currency)} (${tax.invoiceCount} docs)`,
    `- **Tax Paid (Bills & Register):** ${fmtMoney(tax.paid, currency)}`,
    `- **Net Sales Tax Payable / (Refund):** ${fmtMoney(tax.net, currency)}`,
    '',
    '## 3. Expense Deduction Schedule by Category',
    '| Category | Amount |',
    '| --- | ---: |',
    ...(pl.expenses.length
      ? pl.expenses.map((r) => `| ${r.label} | ${fmtMoney(r.amount, currency)} |`)
      : ['| None recorded | — |']),
    '',
    '## 4. Books Quality Control & Double-Entry Proof',
    `- **Proofs Passed:** ${audit.passed}/${audit.total}`,
    `- **Trial Balance:** ${fmtMoney(audit.trialBalance.totalDebits, currency)} Dr = ${fmtMoney(audit.trialBalance.totalCredits, currency)} Cr (Diff ${fmtMoney(audit.trialBalance.difference, currency)})`,
  ];
  download(`moneycraft-cpa-tax-packet-${pl.from}-to-${pl.to}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
}

function downloadDeductionCsv(pl) {
  const rows = [['section', 'category', 'amount']];
  for (const r of pl.income) rows.push(['income', r.label, csvMoney(r.amount)]);
  for (const r of pl.expenses) rows.push(['deductible_expense', r.label, csvMoney(r.amount)]);
  rows.push(['summary', 'Net Taxable Profit', csvMoney(pl.net)]);
  download(`moneycraft-tax-deductions-${pl.from}-to-${pl.to}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

export function taxPacketCard(ctx, pl, currency, range) {
  const tax = taxSummary(state.data, range);
  const audit = auditBooksIntegrity(state.data, { asOf: range?.to || todayISO() });
  const taxable = Math.max(0, pl.net);
  const estTax = Math.round((taxable * ui.effectiveRatePct) / 100);
  const quarterly = Math.round(estTax / 4);

  return card(
    `CPA Tax Packet & Quarterly Estimator · ${pl.from} → ${pl.to}`,
    el(
      'p',
      { class: 'muted' },
      'Estimate quarterly income tax payments and export a clean CPA packet combining your P&L, deduction schedule, sales tax summary, and Double-Entry Trial Balance proof.',
    ),
    el(
      'div',
      { class: 'grid cols-4' },
      kpi('Gross Income', fmtMoney(pl.totalIncome, currency), 'taxable inflows'),
      kpi('Deductible Expenses', fmtMoney(pl.totalExpenses, currency), `${pl.expenses.length} categories`),
      kpi('Est. Annual Tax', fmtMoney(estTax, currency), `at ${ui.effectiveRatePct}% effective rate`, estTax > 0 ? 'warn' : 'ok'),
      kpi('Quarterly Estimate', fmtMoney(quarterly, currency), 'Apr 15 · Jun 15 · Sep 15 · Jan 15', quarterly > 0 ? 'warn' : 'ok'),
    ),
    el(
      'div',
      { class: 'whatif-grid' },
      el(
        'label',
        { class: 'whatif-slider' },
        el(
          'div',
          { class: 'whatif-slider-head' },
          el('span', {}, 'Assumed Effective Tax Rate'),
          el('strong', { class: 'num' }, `${ui.effectiveRatePct}%`),
        ),
        el('input', {
          type: 'range',
          min: '10',
          max: '45',
          step: '1',
          value: String(ui.effectiveRatePct),
          oninput: (e) => {
            ui.effectiveRatePct = Number(e.target.value);
            ctx.refresh();
          },
        }),
      ),
    ),
    pl.expenses.length
      ? table(
          ['Deductible Category', 'Amount'],
          pl.expenses.slice(0, 8).map((r) => [r.label, el('span', { class: 'num' }, fmtMoney(r.amount, currency))]),
        )
      : null,
    el(
      'div',
      { class: 'row-actions' },
      button(
        'Download CPA Tax Packet (Markdown)',
        () => downloadCpaPacket(pl, tax, audit, currency, estTax, quarterly),
        'primary',
      ),
      button('Export Deduction Schedule CSV', () => downloadDeductionCsv(pl), 'ghost'),
    ),
  );
}

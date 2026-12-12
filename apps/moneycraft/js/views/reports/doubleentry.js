// Peachtree-grade Double-Entry Trial Balance & Books Integrity Proof Card.
// Renders live math proofs (8 accounting invariants) and a full Dr = Cr
// General Ledger Trial Balance with CSV export.

import { csvMoney, download, el, fmtMoney, toCsv, todayISO } from '../../lib.js';
import * as state from '../../state.js';
import { auditBooksIntegrity } from '../../doubleEntry.js';
import { banner, button, card, chip, kpi, table } from '../../ui.js';

function exportTrialBalanceCsv(tb) {
  const rows = [['code', 'account', 'class', 'debit', 'credit']];
  for (const r of tb.rows) {
    rows.push([
      r.code,
      r.name,
      r.classification,
      r.debitBalance ? csvMoney(r.debitBalance) : '0.00',
      r.creditBalance ? csvMoney(r.creditBalance) : '0.00',
    ]);
  }
  rows.push(['', 'TOTAL', '', csvMoney(tb.totalDebits), csvMoney(tb.totalCredits)]);
  download(`moneycraft-trial-balance-${tb.asOf}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

export function doubleEntryCards(root, currency, range) {
  const asOf = range?.to || todayISO();
  const audit = auditBooksIntegrity(state.data, { asOf });
  const tb = audit.trialBalance;

  // 1. Quality Control & Math Proofs Card
  root.append(
    card(
      `Books Quality Control & Math Proofs · ${audit.passed}/${audit.total} Passed`,
      audit.allPassed
        ? banner(
            `All ${audit.total} accounting proofs passed as of ${audit.asOf}. Double-entry debits equal credits to the cent ($0.00 difference).`,
            'info',
          )
        : banner(
            `${audit.total - audit.passed} accounting integrity check${
              audit.total - audit.passed === 1 ? '' : 's'
            } need attention. Review the flagged rows below.`,
            'danger',
          ),
      table(
        ['Proof / Invariant', 'Status', 'Verification Detail'],
        audit.checks.map((c) => [
          el('strong', {}, c.title),
          chip(c.ok ? 'PASS' : 'CHECK', c.ok ? 'ok' : c.severity === 'warn' ? 'warn' : 'danger'),
          c.detail,
        ]),
      ),
    ),
  );

  // 2. Double-Entry Trial Balance Card
  root.append(
    card(
      `Double-Entry Trial Balance (as of ${tb.asOf})`,
      el(
        'div',
        { class: 'grid cols-4' },
        kpi('Total Debits (Dr)', fmtMoney(tb.totalDebits, currency), `${tb.entryCount} journal postings`),
        kpi('Total Credits (Cr)', fmtMoney(tb.totalCredits, currency), `${tb.rows.length} GL accounts`),
        kpi(
          'Difference',
          fmtMoney(tb.difference, currency),
          tb.balanced ? 'Balanced to the cent' : 'Out of balance!',
          tb.balanced ? 'ok' : 'danger',
        ),
        kpi('Proof Status', tb.balanced ? 'BALANCED' : 'CHECK', '∑ Debits ≡ ∑ Credits', tb.balanced ? 'ok' : 'danger'),
      ),
      tb.rows.length
        ? table(
            ['Code', 'GL Account', 'Class', 'Debit (Dr)', 'Credit (Cr)'],
            [
              ...tb.rows.map((r) => {
                const drillHref = r.key.startsWith('acc:')
                  ? `#/account?account=${r.key.slice(4)}`
                  : r.key.startsWith('cat:')
                    ? `#/search?q=${encodeURIComponent(`category:"${r.name}"`)}`
                    : null;
                return [
                  el('span', { class: 'muted num' }, r.code),
                  drillHref ? el('a', { href: drillHref, title: 'Drill down to GL ledger entries' }, r.name) : r.name,
                  chip(r.classification[0].toUpperCase() + r.classification.slice(1)),
                  el('span', { class: 'num' }, r.debitBalance ? fmtMoney(r.debitBalance, currency) : '—'),
                  el('span', { class: 'num' }, r.creditBalance ? fmtMoney(r.creditBalance, currency) : '—'),
                ];
              }),
              [
                '',
                el('strong', {}, 'TOTAL TRIAL BALANCE'),
                chip(tb.balanced ? 'BALANCED' : 'OUT OF BALANCE', tb.balanced ? 'ok' : 'danger'),
                el('strong', { class: 'num' }, fmtMoney(tb.totalDebits, currency)),
                el('strong', { class: 'num' }, fmtMoney(tb.totalCredits, currency)),
              ],
            ],
          )
        : el('p', { class: 'muted' }, 'No posted entries yet for this period.'),
      el(
        'div',
        { class: 'row-actions' },
        button('Export Trial Balance CSV', () => exportTrialBalanceCsv(tb), 'ghost'),
      ),
    ),
  );
}

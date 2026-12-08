// Pre-Commit Transaction Trial & Validation Engine (Dry Run before Posting).
// Pure arithmetic (zero writes) so users can inspect exact double-entry Dr/Cr
// postings, account balance impact, budget impact, overdraft/reconciled locks,
// and duplicate-entry warnings before committing to the ledger.

import { dateProblem, daysBetween, fmtDate, fmtMoney, monthKey, todayISO } from './lib.js';
import * as model from './model.js';
import { accountTypeCode } from './accountTypes.js';

export function trialTransaction(draft, data = {}) {
  const errors = [];
  const warnings = [];

  const cents = Math.abs(Math.round(Number(draft.cents) || 0));
  const kind = draft.kind === 'income' ? 'income' : 'expense';
  const signed = kind === 'income' ? cents : -cents;
  const date = String(draft.date || todayISO()).slice(0, 10);
  const payee = String(draft.payee || '').trim();

  if (!cents) errors.push('Amount must be greater than $0.00.');
  const dateErr = dateProblem(date, { field: 'Date' });
  if (dateErr) errors.push(dateErr);

  const accounts = (data.accounts || []).filter((a) => !a.deleted);
  const account = accounts.find((a) => a.id === draft.accountId) || null;
  if (!account) errors.push('Choose a valid account before posting.');

  const currency = account?.currency || accounts[0]?.currency || 'USD';
  const beforeBalance = account ? model.accountBalance(account, data.transactions || []) : 0;
  const afterBalance = beforeBalance + signed;

  if (account) {
    if (account.reconciledThrough && date <= String(account.reconciledThrough).slice(0, 10)) {
      errors.push(
        `${account.name} is reconciled through ${fmtDate(account.reconciledThrough)}. Choose a later date to protect the reconciled period.`,
      );
    }
    if (signed < 0) {
      const overdraft = model.accountFundsError(account, data.transactions || [], signed, currency);
      if (overdraft) errors.push(overdraft);
    }
  }

  // Category & Budget Impact
  const category = (data.categories || []).find((c) => !c.deleted && c.id === draft.categoryId) || null;
  if (!category) {
    warnings.push('No category selected — entry will post to Uncategorised (will not count toward a specific Mint budget).');
  }

  let budgetImpact = null;
  if (category && kind === 'expense') {
    const month = monthKey(date);
    const budgets = model.budgetProgress(data.budgets || [], data.transactions || [], data.categories || [], month);
    const match = budgets.find((b) => b.category?.id === category.id);
    if (match && (match.available || match.amount)) {
      const limit = match.available || match.amount;
      const nextSpent = match.spent + cents;
      const nextRemaining = limit - nextSpent;
      budgetImpact = { categoryName: category.name, limit, beforeSpent: match.spent, afterSpent: nextSpent, nextRemaining };
      if (nextRemaining < 0) {
        warnings.push(
          `Budget alert: ${category.name} will reach ${fmtMoney(nextSpent, currency)} of ${fmtMoney(limit, currency)} (${fmtMoney(Math.abs(nextRemaining), currency)} over budget).`,
        );
      }
    }
  }

  // Duplicate Detection (same account, exact same signed amount, within ±1 day)
  if (account && cents) {
    const dup = (data.transactions || []).find((tx) => {
      if (tx.deleted || tx.accountId !== account.id) return false;
      if (Math.round(Number(tx.amount) || 0) !== signed) return false;
      const diff = Math.abs(daysBetween(String(tx.date || '').slice(0, 10), date));
      return diff <= 1;
    });
    if (dup) {
      warnings.push(
        `Possible duplicate: ${fmtMoney(signed, currency)} already exists on ${fmtDate(dup.date)} (${dup.payee || 'Unnamed'}) in ${account.name}.`,
      );
    }
  }

  // Double-Entry Journal Preview (Dr === Cr)
  const accCode = account?.code || accountTypeCode(account?.type) || '1000';
  const accName = account ? `${accCode} ${account.name}` : 'Account';
  const catCode = category?.code || (kind === 'income' ? '4999' : '5999');
  const catName = category ? `${catCode} ${category.name}` : kind === 'income' ? '4999 Uncategorised Income' : '5999 Uncategorised Expense';

  const journal =
    kind === 'income'
      ? { debit: accName, credit: catName, amount: cents }
      : { debit: catName, credit: accName, amount: cents };

  return {
    ok: errors.length === 0,
    currency,
    signed,
    cents,
    beforeBalance,
    afterBalance,
    accountName: account?.name || '—',
    payee: payee || (kind === 'income' ? 'Deposit' : 'Quick Expense'),
    journal,
    budgetImpact,
    errors,
    warnings,
  };
}

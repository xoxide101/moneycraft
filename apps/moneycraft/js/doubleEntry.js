// Peachtree / Sage 50-grade Double-Entry General Ledger, Trial Balance, and
// Automated Books Integrity Proof Engine.
//
// Pure arithmetic (zero DOM, zero external deps) so it runs identically in the
// browser Reports view and in the Node.js automated proof suite.

import { todayISO } from './lib.js';
import * as model from './model.js';
import * as accounting from './accounting.js';
import { accountLedger } from './ledger.js';
import { accountTypeClass, accountTypeCode, isDebtType } from './accountTypes.js';

function dateOf(value) {
  return String(value || '').slice(0, 10);
}

function defaultAccountClass(account) {
  const cls = accountTypeClass(account?.type)?.value;
  if (cls) return cls;
  return isDebtType(account?.type) ? 'liability' : 'asset';
}

/**
 * Derive balanced double-entry journal postings (Debits === Credits) from
 * every live account opening balance, register transaction, and transfer pair.
 *
 * Sign convention in MoneyCraft register:
 *   +amount on an account => Debit that account (increases Asset / reduces Liability)
 *   -amount on an account => Credit that account (reduces Asset / increases Liability)
 *
 * Balancing contra leg:
 *   - Opening balances => 3000 Opening Balance Equity
 *   - Ordinary income (+amount) => Credit 4xxx Category (or 4999 Uncategorised Income)
 *   - Ordinary expense (-amount) => Debit 5xxx Category (or 5999 Uncategorised Expense)
 *   - Transfers => Paired directly against each other via transferId (net 0 across bank accounts;
 *     any orphaned transfer leg posts to 3999 Transfer Suspense so it is immediately visible!)
 */
export function buildDoubleEntryTrialBalance(data = {}, { asOf = todayISO() } = {}) {
  const cutoff = dateOf(asOf) || todayISO();
  const accounts = (data.accounts || []).filter((a) => !a.deleted);
  const categories = (data.categories || []).filter((c) => !c.deleted);
  const txs = (data.transactions || []).filter((t) => !t.deleted && dateOf(t.date) <= cutoff);

  const accById = new Map(accounts.map((a) => [a.id, a]));
  const catById = new Map(categories.map((c) => [c.id, c]));

  const gl = new Map();
  const ensureGl = (key, { code, name, classification }) => {
    if (!gl.has(key)) {
      gl.set(key, { key, code, name, classification, debits: 0, credits: 0, net: 0 });
    }
    return gl.get(key);
  };

  const post = (glEntry, debit, credit) => {
    glEntry.debits += Math.round(debit);
    glEntry.credits += Math.round(credit);
    glEntry.net = glEntry.debits - glEntry.credits;
  };

  const equityOpening = ensureGl('sys:3000', {
    code: '3000',
    name: 'Opening Balance Equity',
    classification: 'equity',
  });

  const glForAccount = (account) => {
    const code = account.code || accountTypeCode(account.type) || '1000';
    return ensureGl(`acc:${account.id}`, {
      code,
      name: account.name,
      classification: defaultAccountClass(account),
    });
  };

  const glForCategory = (categoryId, isIncome) => {
    const cat = categoryId ? catById.get(categoryId) : null;
    if (cat) {
      return ensureGl(`cat:${cat.id}`, {
        code: cat.code || (cat.kind === 'income' ? '4000' : '5000'),
        name: cat.name,
        classification: cat.kind === 'income' ? 'income' : 'expense',
      });
    }
    return isIncome
      ? ensureGl('sys:4999', { code: '4999', name: 'Uncategorised Income', classification: 'income' })
      : ensureGl('sys:5999', { code: '5999', name: 'Uncategorised Expense', classification: 'expense' });
  };

  let entryCount = 0;

  // 1. Opening balances: Dr Account / Cr Opening Balance Equity (or reverse if negative)
  for (const acc of accounts) {
    const open = Math.round(Number(acc.openingBalance) || 0);
    if (!open) continue;
    const target = glForAccount(acc);
    if (open > 0) {
      post(target, open, 0);
      post(equityOpening, 0, open);
    } else {
      post(target, 0, Math.abs(open));
      post(equityOpening, Math.abs(open), 0);
    }
    entryCount += 1;
  }

  // 2. Non-transfer transactions: balanced against their Income/Expense GL account
  const transferGroups = new Map();
  for (const tx of txs) {
    const amt = Math.round(Number(tx.amount) || 0);
    if (!amt) continue;
    if (tx.transferId) {
      if (!transferGroups.has(tx.transferId)) transferGroups.set(tx.transferId, []);
      transferGroups.get(tx.transferId).push(tx);
      continue;
    }
    const acc = accById.get(tx.accountId);
    const accGl = acc
      ? glForAccount(acc)
      : ensureGl('sys:1999', { code: '1999', name: 'Orphaned Account Suspense', classification: 'asset' });
    const catGl = glForCategory(tx.categoryId, amt > 0);

    if (amt > 0) {
      // Cash/Account IN: Dr Account, Cr Income
      post(accGl, amt, 0);
      post(catGl, 0, amt);
    } else {
      // Cash/Account OUT: Dr Expense, Cr Account
      const abs = Math.abs(amt);
      post(catGl, abs, 0);
      post(accGl, 0, abs);
    }
    entryCount += 1;
  }

  // 3. Transfers: paired directly across accounts; any imbalance posts to 3999 Suspense
  for (const [transferId, legs] of transferGroups.entries()) {
    let legSum = 0;
    for (const tx of legs) {
      const amt = Math.round(Number(tx.amount) || 0);
      legSum += amt;
      const acc = accById.get(tx.accountId);
      const accGl = acc
        ? glForAccount(acc)
        : ensureGl('sys:1999', { code: '1999', name: 'Orphaned Account Suspense', classification: 'asset' });
      if (amt > 0) post(accGl, amt, 0);
      else post(accGl, 0, Math.abs(amt));
    }
    if (legSum !== 0) {
      const suspense = ensureGl('sys:3999', {
        code: '3999',
        name: 'Transfer Imbalance Suspense',
        classification: 'equity',
      });
      if (legSum > 0) post(suspense, 0, legSum);
      else post(suspense, Math.abs(legSum), 0);
    }
    entryCount += 1;
  }

  const classOrder = { asset: 1, liability: 2, equity: 3, income: 4, expense: 5 };
  const rows = [...gl.values()]
    .filter((r) => r.debits !== 0 || r.credits !== 0)
    .map((r) => ({
      ...r,
      debitBalance: r.net > 0 ? r.net : 0,
      creditBalance: r.net < 0 ? Math.abs(r.net) : 0,
    }))
    .sort(
      (a, b) =>
        (classOrder[a.classification] || 9) - (classOrder[b.classification] || 9) ||
        String(a.code).localeCompare(String(b.code)) ||
        String(a.name).localeCompare(String(b.name)),
    );

  const totalDebits = rows.reduce((s, r) => s + r.debitBalance, 0);
  const totalCredits = rows.reduce((s, r) => s + r.creditBalance, 0);
  const grossDebits = rows.reduce((s, r) => s + r.debits, 0);
  const grossCredits = rows.reduce((s, r) => s + r.credits, 0);
  const difference = totalDebits - totalCredits;

  return {
    asOf: cutoff,
    entryCount,
    rows,
    totalDebits,
    totalCredits,
    grossDebits,
    grossCredits,
    difference,
    balanced: difference === 0 && grossDebits === grossCredits,
  };
}

/**
 * Peachtree-style automated Books Integrity & Math Proof Suite.
 * Runs 8 strict accounting invariant checks across the entire dataset.
 */
export function auditBooksIntegrity(data = {}, { asOf = todayISO() } = {}) {
  const checks = [];
  const addCheck = (id, title, ok, detail, severity = 'ok') => {
    checks.push({ id, title, ok, detail, severity: ok ? 'ok' : severity });
  };

  const accounts = (data.accounts || []).filter((a) => !a.deleted);
  const categories = (data.categories || []).filter((c) => !c.deleted);
  const txs = (data.transactions || []).filter((t) => !t.deleted);
  const invoices = (data.invoices || []).filter((i) => !i.deleted);
  const bills = (data.bills || []).filter((b) => !b.deleted);
  const accIds = new Set(accounts.map((a) => a.id));
  const catIds = new Set(categories.map((c) => c.id));

  // 1. Double-Entry Trial Balance Proof (Total Debits === Total Credits)
  const tb = buildDoubleEntryTrialBalance(data, { asOf });
  const hasSuspense = tb.rows.some((r) => r.key === 'sys:3999' || r.key === 'sys:1999');
  addCheck(
    'trial-balance',
    'Double-Entry Trial Balance (Dr = Cr)',
    tb.balanced && !hasSuspense,
    tb.balanced && !hasSuspense
      ? `Balanced across ${tb.rows.length} GL accounts (${tb.entryCount} postings, $0.00 diff)`
      : hasSuspense
        ? 'Balanced via Suspense account — orphaned transfer or missing account detected'
        : `Out of balance by ${tb.difference}¢`,
    'danger',
  );

  // 2. Balance Sheet Accounting Equation Proof (Assets - Liabilities === Equity)
  const bs = accounting.balanceSheet(data, asOf);
  const eqDiff = bs.totalAssets - bs.totalLiabilities - bs.equity;
  addCheck(
    'accounting-equation',
    'Balance Sheet Equation (Assets − Liabilities = Equity)',
    eqDiff === 0,
    eqDiff === 0
      ? `Exact match as of ${bs.asOf} (${bs.assets.length} asset rows, ${bs.liabilities.length} liability rows)`
      : `Equation mismatch of ${eqDiff}¢`,
    'danger',
  );

  // 3. Transfer Pair Zero-Sum Symmetry Proof
  const transfers = new Map();
  for (const tx of txs) {
    if (!tx.transferId) continue;
    if (!transfers.has(tx.transferId)) transfers.set(tx.transferId, []);
    transfers.get(tx.transferId).push(tx);
  }
  const badTransfers = [];
  for (const [id, legs] of transfers.entries()) {
    const sum = legs.reduce((s, r) => s + Math.round(Number(r.amount) || 0), 0);
    if (legs.length !== 2 || sum !== 0) badTransfers.push({ id, count: legs.length, sum });
  }
  addCheck(
    'transfer-symmetry',
    'Transfer Double-Leg Symmetry',
    badTransfers.length === 0,
    badTransfers.length === 0
      ? `${transfers.size} transfer pair${transfers.size === 1 ? '' : 's'} verified (every pair sums to $0.00)`
      : `${badTransfers.length} broken transfer${badTransfers.length === 1 ? '' : 's'} (orphaned or non-zero sum)`,
    'danger',
  );

  // 4. Split Transaction Group Integrity Proof
  const splits = new Map();
  for (const tx of txs) {
    if (!tx.splitGroupId) continue;
    if (!splits.has(tx.splitGroupId)) splits.set(tx.splitGroupId, []);
    splits.get(tx.splitGroupId).push(tx);
  }
  const badSplits = [];
  for (const [id, rows] of splits.entries()) {
    const sameAcc = new Set(rows.map((r) => r.accountId)).size === 1;
    const sameSign = new Set(rows.map((r) => Math.sign(Number(r.amount) || 0))).size === 1;
    if (rows.length < 2 || !sameAcc || !sameSign) badSplits.push(id);
  }
  addCheck(
    'split-integrity',
    'Split Transaction Group Integrity',
    badSplits.length === 0,
    badSplits.length === 0
      ? `${splits.size} split group${splits.size === 1 ? '' : 's'} verified (same account & sign)`
      : `${badSplits.length} malformed split group${badSplits.length === 1 ? '' : 's'}`,
    'warn',
  );

  // 5. Running Account Ledger vs. Account Balance Proof
  let ledgerMismatches = 0;
  for (const acc of accounts) {
    const led = accountLedger(acc, data.transactions || [], { limit: 100000 });
    const bal = model.accountBalance(acc, data.transactions || []);
    if (led.balance !== bal || led.clearedBalance + led.uncleared !== led.balance) {
      ledgerMismatches += 1;
    }
  }
  addCheck(
    'running-ledger',
    'Account Running Ledger & Cleared Reconciliation Proof',
    ledgerMismatches === 0,
    ledgerMismatches === 0
      ? `All ${accounts.length} account ledgers agree to the cent (cleared + uncleared = book balance)`
      : `${ledgerMismatches} account ledger mismatch${ledgerMismatches === 1 ? '' : 'es'}`,
    'danger',
  );

  // 6. Invoice & Bill Arithmetic Proof (netSubtotal + tax === total)
  let docErrors = 0;
  for (const inv of invoices) {
    if (inv.creditOf) continue;
    const t = model.invoiceTotals(inv, data.invoiceLines || [], data.payments || []);
    if (t.netSubtotal + t.tax !== t.total || t.total - t.paid !== t.due) docErrors += 1;
  }
  for (const bill of bills) {
    if (bill.creditOf) continue;
    const t = model.billTotals(bill, data.billLines || [], data.billPayments || []);
    const base = t.netSubtotal ?? t.subtotal;
    if (base + t.tax !== t.total || t.total - t.paid !== t.due) docErrors += 1;
  }
  addCheck(
    'document-math',
    'Invoice & Bill Line/Tax/Payment Arithmetic Proof',
    docErrors === 0,
    docErrors === 0
      ? `${invoices.length} invoices and ${bills.length} bills verified (net + tax = total; total − paid = due)`
      : `${docErrors} document total mismatch${docErrors === 1 ? '' : 'es'}`,
    'danger',
  );

  // 7. Integer-Cent Precision Proof (Zero Floating-Point Drift)
  let floatCount = 0;
  const checkInt = (v) => {
    if (v !== null && v !== undefined && v !== '' && !Number.isInteger(Number(v))) floatCount += 1;
  };
  for (const a of accounts) checkInt(a.openingBalance);
  for (const t of txs) {
    checkInt(t.amount);
    checkInt(t.taxCents);
  }
  for (const l of data.invoiceLines || []) if (!l.deleted) checkInt(l.unitPrice);
  for (const l of data.billLines || []) if (!l.deleted) checkInt(l.unitPrice);
  addCheck(
    'integer-cents',
    'Integer-Cent Precision (Zero Floating-Point Drift)',
    floatCount === 0,
    floatCount === 0
      ? 'Every stored monetary amount is an exact integer cent'
      : `${floatCount} non-integer cent value${floatCount === 1 ? '' : 's'} detected`,
    'warn',
  );

  // 8. Referential Integrity Proof (No Orphan Account/Category Links)
  let orphanAcc = 0;
  let orphanCat = 0;
  for (const tx of txs) {
    if (tx.accountId && !accIds.has(tx.accountId)) orphanAcc += 1;
    if (tx.categoryId && !catIds.has(tx.categoryId)) orphanCat += 1;
  }
  addCheck(
    'referential-integrity',
    'Referential Integrity (Accounts & Categories)',
    orphanAcc === 0 && orphanCat === 0,
    orphanAcc === 0 && orphanCat === 0
      ? 'Zero orphaned account or category references'
      : `${orphanAcc} orphaned account link(s), ${orphanCat} orphaned category link(s)`,
    'warn',
  );

  const passed = checks.filter((c) => c.ok).length;
  return {
    asOf,
    passed,
    total: checks.length,
    allPassed: passed === checks.length,
    checks,
    trialBalance: tb,
  };
}

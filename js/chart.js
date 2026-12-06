// One chart-of-accounts view over the books that already exist. Balance-sheet
// lines come from accounts, open invoices, open bills and stock; income and
// expenses come from the register's categories. Every line keeps its code so a
// category, an account and a document can be read against the same chart.
//
// This is still a management view, not a double-entry ledger: it does not post
// journal entries and it does not rewind payments by date.

import { todayISO } from './lib.js';
import * as accounting from './accounting.js';
import * as model from './model.js';
import { taxSummary } from './taxes.js';

export const CHART_SOURCE_LABELS = {
  account: 'Account balance',
  invoice: 'Open invoice',
  bill: 'Open bill',
  'stock movements': 'Stock movements',
  'credit notes': 'Credit notes',
  'supplier credits': 'Supplier credits',
  register: 'Register',
  invoices: 'Sales invoices',
  bills: 'Vendor bills',
  derived: 'Derived',
};

function dateOf(value) {
  return String(value || '').slice(0, 10);
}

/** Shift an ISO day by whole days, staying in UTC so the day never slips. */
function shiftDays(iso, days) {
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The equally long period immediately before the one on screen. */
function previousPeriod(from, to) {
  const start = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  const days = Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  const previousTo = shiftDays(from, -1);
  return { from: shiftDays(previousTo, -(days - 1)), to: previousTo };
}

function live(rows) {
  return (rows || []).filter((row) => !row.deleted);
}

/** "2", "2 and 4", "2, 4 and 6" — line numbers read as a sentence. */
function listNumbers(values) {
  if (!values.length) return '';
  if (values.length === 1) return String(values[0]);
  return `${values.slice(0, -1).join(', ')} and ${values[values.length - 1]}`;
}

/**
 * A document's lines in the order its editor shows them. Stored rows come back
 * in key order, and a document whose lines were reordered keeps its old ids,
 * so "line 2" must follow position, not storage.
 */
function linesInOrder(lines, foreignKey, documentId) {
  return lines
    .filter((line) => line[foreignKey] === documentId)
    .sort(
      (a, b) =>
        (Number(a.position) || 0) - (Number(b.position) || 0) ||
        String(a.id).localeCompare(String(b.id)),
    );
}

/**
 * The codes a section actually uses, so a personal pack (7xxx/8xxx) and a
 * business pack (5xxx/6xxx) do not both have to fit one hard-coded band.
 */
function codeRange(lines, fallback) {
  const codes = lines
    .map((line) => Number(String(line.code || '').trim()))
    .filter((code) => Number.isFinite(code) && code > 0);
  if (!codes.length) return fallback;
  const low = Math.min(...codes);
  const high = Math.max(...codes);
  return low === high ? String(low) : `${low}–${high}`;
}

/** The chart, its totals and how much of it is actually mapped. */
export function chartOfAccounts(data = {}, { from = '', to = '', compare = true } = {}) {
  const asOf = dateOf(to) || todayISO();
  const start = dateOf(from) || '0000-01-01';
  const sheet = accounting.balanceSheet(data, asOf);
  const pl = model.profitAndLoss(data.transactions || [], data.categories || [], {
    from: start,
    to: asOf,
  });
  const tax = taxSummary(data, { from: start, to: asOf });
  const categories = live(data.categories);
  const categoryById = new Map(categories.map((row) => [row.id, row]));

  const income = pl.income.map((row) => {
    const category = categoryById.get(row.categoryId);
    return {
      code: row.code || category?.code || '',
      label: row.label,
      value: row.amount,
      source: 'register',
      group: category?.group || '',
      categoryId: row.categoryId,
    };
  });
  const expenses = pl.expenses.map((row) => {
    const category = categoryById.get(row.categoryId);
    return {
      code: row.code || category?.code || '',
      label: row.label,
      value: row.amount,
      source: 'register',
      group: category?.group || '',
      categoryId: row.categoryId,
    };
  });

  const assets = sheet.assets.filter((row) => row.value !== 0);
  const liabilities = sheet.liabilities.filter((row) => row.value !== 0);
  const equity = {
    code: '3000',
    label: 'Equity (assets less liabilities)',
    value: sheet.equity,
    source: 'derived',
  };
  const taxLines = [
    {
      code: '2200',
      label: 'Sales tax collected',
      value: tax.collected,
      source: 'invoices',
    },
    {
      code: '8010',
      label: 'Tax paid on bills',
      value: -tax.billTax,
      source: 'bills',
    },
    {
      code: '8010',
      label: 'Tax paid on register rows',
      value: -tax.registerTax,
      source: 'register',
    },
    {
      code: '—',
      label: 'Net tax collected less paid',
      value: tax.net,
      source: 'derived',
    },
  ];

  const sections = [
    {
      key: 'assets',
      label: 'Assets',
      range: codeRange(assets, '1000–1999'),
      lines: assets,
      total: sheet.totalAssets,
    },
    {
      key: 'liabilities',
      label: 'Liabilities',
      range: codeRange(liabilities, '2000–2999'),
      lines: liabilities,
      total: sheet.totalLiabilities,
    },
    {
      key: 'equity',
      label: 'Equity',
      range: codeRange([equity], '3000–3999'),
      lines: [equity],
      total: sheet.equity,
    },
    {
      key: 'income',
      label: 'Income',
      range: codeRange(income, '4000–6999'),
      lines: income,
      total: pl.totalIncome,
    },
    {
      key: 'expenses',
      label: 'Expenses',
      range: codeRange(expenses, '5000–8999'),
      lines: expenses,
      total: pl.totalExpenses,
    },
    {
      key: 'tax',
      label: 'Tax memo',
      range: '2200 / 8010',
      lines: taxLines,
      total: tax.net,
      memo: true,
    },
  ];

  // Open documents only, matching the balance sheet: a draft is not yet a
  // receivable, and a credit note is not a sale that needs an income account.
  const activeInvoices = live(data.invoices).filter(
    (row) => !row.creditOf && !['draft', 'void'].includes(row.status),
  );
  const activeBills = live(data.bills).filter(
    (row) => !row.creditOf && !['draft', 'void'].includes(row.status),
  );
  const invoiceLines = live(data.invoiceLines);
  const billLines = live(data.billLines);

  // One rule for the KPI, the drill-down and the editor hint: a document is
  // mapped when its own account is right for the document, or when it has
  // lines and every one of them names one. The document account wins when both
  // are set, which is the account a payment posts to; with it blank (the
  // default for a new document) the line accounts carry the mapping. A document
  // with no lines and no account has nowhere to post, so it stays unmapped.
  const coverage = (documents, lines, foreignKey, kind) => {
    const valid = (id) => categoryById.get(id)?.kind === kind;
    // Value is the document total, tax included, because that is the paper a
    // payment covers. Counting documents alone lets one large uncoded invoice
    // hide behind a healthy 6/7, so the dollars are reported beside the count.
    const valueOf = (document) =>
      Math.abs(
        (kind === 'income'
          ? model.invoiceTotals(document, lines, [])
          : model.billTotals(document, lines, [])
        ).total,
      );
    const mapped = [];
    const unmapped = [];
    for (const document of documents) {
      const own = linesInOrder(lines, foreignKey, document.id);
      const header = categoryById.get(document.categoryId);
      const headerMapped = header?.kind === kind;
      const uncoded = own
        .map((line, index) => ({ line, number: index + 1 }))
        .filter((row) => !valid(row.line.categoryId));
      const everyLineMapped = own.length > 0 && uncoded.length === 0;
      if (headerMapped || everyLineMapped) {
        mapped.push(document);
        continue;
      }
      // Why it is on the list, in the document's own terms: a header account
      // that is missing or of the wrong kind, and which lines have no account.
      // A shared "needs mapping" sentence would hide which one to fix.
      const reasons = [];
      if (!headerMapped) {
        reasons.push(
          header
            ? `document account is not ${kind === 'income' ? 'an income' : 'an expense'} category`
            : own.length
              ? 'no document account'
              : 'no document account and no lines',
        );
      }
      if (uncoded.length) {
        reasons.push(
          `${uncoded.length === 1 ? 'line' : 'lines'} ${listNumbers(
            uncoded.map((row) => row.number),
          )} uncoded`,
        );
      }
      // The drill-down list repeats the dollars per row, so the biggest hole is
      // visible without adding up the KPI by hand.
      unmapped.push({ ...document, amount: valueOf(document), reason: reasons.join(', ') });
    }
    const ids = new Set(documents.map((document) => document.id));
    const ownLines = lines.filter((line) => ids.has(line[foreignKey]));
    return {
      total: documents.length,
      mapped: mapped.length,
      unmapped,
      value: {
        total: documents.reduce((sum, document) => sum + valueOf(document), 0),
        unmapped: unmapped.reduce((sum, document) => sum + valueOf(document), 0),
      },
      lines: {
        total: ownLines.length,
        mapped: ownLines.filter((line) => valid(line.categoryId)).length,
      },
    };
  };

  // A code-less category still moves money; carry its register total so the
  // drill-down list can name the uncoded category that carries the dollars.
  const categoryValues = new Map(
    [...income, ...expenses].map((line) => [line.categoryId, line.value]),
  );
  const coded = categories.filter((row) => String(row.code || '').trim());
  const uncoded = categories
    .filter((row) => !String(row.code || '').trim())
    .map((row) => ({ ...row, value: categoryValues.get(row.id) || 0 }));

  // Document lines are the drill-down the chart CSV carries: every invoice and
  // bill line with the account it posts to, so a figure can be traced to paper.
  const spendCategory = (document, line, kind) => {
    const own = categoryById.get(line.categoryId);
    if (own?.kind === kind) return own;
    const header = categoryById.get(document.categoryId);
    return header?.kind === kind ? header : null;
  };
  const documentLines = [];
  const collect = (documents, lines, foreignKey, kind, label) => {
    for (const document of documents) {
      for (const line of linesInOrder(lines, foreignKey, document.id)) {
        const category = spendCategory(document, line, kind);
        documentLines.push({
          kind: label,
          number: document.number || document.id,
          date: dateOf(document.issueDate),
          description: line.description || '',
          code: category?.code || '',
          category: category?.name || '',
          amount: Math.round((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)),
        });
      }
    }
  };
  collect(activeInvoices, invoiceLines, 'invoiceId', 'income', 'Sales invoice line');
  collect(activeBills, billLines, 'billId', 'expense', 'Vendor bill line');

  // A prior period of the same length gives every line something to compare
  // against; the balance-sheet lines are then as they stood at that period end.
  const previous = compare && dateOf(from) ? previousPeriod(start, asOf) : null;
  const prior = previous
    ? chartOfAccounts(data, { from: previous.from, to: previous.to, compare: false })
    : null;
  if (prior) {
    const lineKey = (section, line) => `${section.key}|${line.code || ''}|${line.label}`;
    const priorLines = new Map();
    for (const section of prior.sections) {
      for (const line of section.lines) {
        priorLines.set(lineKey(section, line), line.value);
      }
    }
    const priorTotals = new Map(prior.sections.map((section) => [section.key, section.total]));
    for (const section of sections) {
      for (const line of section.lines) {
        line.previous = priorLines.get(lineKey(section, line)) || 0;
        line.change = line.value - line.previous;
      }
      section.previousTotal = priorTotals.get(section.key) || 0;
      section.change = section.total - section.previousTotal;
    }
  }

  return {
    from: start,
    to: asOf,
    asOf,
    previous,
    documentLines,
    sections,
    totals: {
      assets: sheet.totalAssets,
      liabilities: sheet.totalLiabilities,
      equity: sheet.equity,
      income: pl.totalIncome,
      expenses: pl.totalExpenses,
      net: pl.net,
      receivable: sheet.receivable,
      payable: sheet.payable,
      billCount: sheet.billCount,
      invoiceCount: sheet.invoiceCount,
    },
    tax,
    mapping: {
      categories: {
        total: categories.length,
        coded: coded.length,
        uncoded,
      },
      invoices: coverage(activeInvoices, invoiceLines, 'invoiceId', 'income'),
      bills: coverage(activeBills, billLines, 'billId', 'expense'),
    },
    note: 'Management chart, not a posted double-entry ledger. Receivables and payables are open documents; income and expenses are register rows in the period.',
  };
}

/**
 * The unmapped categories and documents as flat rows, in the same largest-first
 * order as the drill-down lists. The chart view turns these into a CSV, so the
 * work of assigning accounts can be handed to someone else.
 */
export function unmappedRows(mapping = {}) {
  const rows = [];
  for (const row of [...(mapping.categories?.uncoded || [])].sort(
    (a, b) => Math.abs(b.value || 0) - Math.abs(a.value || 0),
  )) {
    rows.push({
      kind: 'category',
      label: row.name,
      id: row.id,
      date: '',
      status: row.kind || '',
      amount: row.value || 0,
      reason: 'no chart code',
    });
  }
  for (const [kind, group] of [
    ['invoice', mapping.invoices],
    ['bill', mapping.bills],
  ]) {
    for (const row of [...(group?.unmapped || [])].sort(
      (a, b) => (b.amount || 0) - (a.amount || 0),
    )) {
      rows.push({
        kind,
        label: row.number || row.id,
        id: row.id,
        date: dateOf(row.issueDate),
        status: row.status || '',
        amount: row.amount || 0,
        reason: row.reason || '',
      });
    }
  }
  return rows;
}

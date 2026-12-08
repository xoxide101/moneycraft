// Management reports that sit on top of the existing ledger: gross margin,
// inventory value, cash forecast, a simple balance sheet, tax by rate and
// jurisdiction, and a month-end close checklist.
//
// These are views, not a second set of books. Nothing here writes a row or
// changes an existing total. Every number exposes the rows behind it so a
// report can be traced back to invoices, bills, stock movements and payments.

import { daysBetween, monthKey, todayISO } from './lib.js';
import * as model from './model.js';
import {
  accountTypeCode,
  accountTypeReportsValue,
  isAssetType,
  isCashType,
  isDebtType,
  isInvestmentType,
  isLiabilityType,
} from './accountTypes.js';

function iso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  date.setDate(date.getDate() + Number(days || 0));
  return iso(date);
}

function dateOf(value) {
  return String(value || '').slice(0, 10);
}

function inRange(value, from, to) {
  const date = dateOf(value);
  return (!from || date >= from) && (!to || date <= to);
}

function lineTotal(line) {
  return Math.round(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100);
}

function nextDate(value, frequency) {
  const date = new Date(`${dateOf(value)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateOf(value);
  if (frequency === 'weekly') date.setDate(date.getDate() + 7);
  else if (frequency === 'yearly') date.setFullYear(date.getFullYear() + 1);
  else {
    const months = frequency === 'quarterly' ? 3 : 1;
    date.setMonth(date.getMonth() + months);
  }
  return iso(date);
}

/**
 * Revenue net of tax against the cost of the stock that was sold. Credit notes
 * are deliberately not added as negative revenue: the original invoice keeps
 * its sale, exactly as the till's day report does. That makes this a gross
 * management view, not a refund-adjusted P&L.
 */
export function grossMarginReport(data, { from, to } = {}) {
  const start = dateOf(from) || '0000-01-01';
  const end = dateOf(to) || '9999-12-31';
  const invoices = (data.invoices || []).filter(
    (invoice) =>
      !invoice.deleted &&
      !invoice.creditOf &&
      !['draft', 'void'].includes(invoice.status) &&
      inRange(invoice.issueDate, start, end),
  );
  const ids = new Set(invoices.map((invoice) => invoice.id));
  const lineRows = (data.invoiceLines || []).filter(
    (line) => !line.deleted && ids.has(line.invoiceId),
  );
  const productRows = new Map((data.products || []).map((product) => [product.id, product]));

  const byMonth = new Map();
  const byItem = new Map();
  let revenue = 0;
  let cogs = 0;
  let allocatedLines = 0;
  let movementCount = 0;

  const monthRow = (month) => {
    if (!byMonth.has(month)) {
      byMonth.set(month, {
        month,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        margin: null,
        invoices: 0,
        lines: 0,
        movements: 0,
      });
    }
    return byMonth.get(month);
  };

  // A month with no sales still gets a row, so this table covers the whole
  // period and lines up with the category report above it.
  for (const month of model.monthsBetweenDates(start, end) || []) monthRow(month);

  const itemRow = (key, name) => {
    if (!byItem.has(key)) {
      byItem.set(key, { key, name, revenue: 0, cogs: 0, grossProfit: 0, margin: null, lines: 0, movements: 0 });
    }
    return byItem.get(key);
  };

  for (const invoice of invoices) {
    const totals = model.invoiceTotals(invoice, data.invoiceLines || [], data.payments || []);
    const month = monthKey(invoice.issueDate);
    const monthEntry = monthRow(month);
    monthEntry.invoices += 1;
    monthEntry.revenue += totals.netSubtotal;
    revenue += totals.netSubtotal;

    const lines = lineRows.filter((line) => line.invoiceId === invoice.id);
    if (!lines.length && totals.netSubtotal) {
      const item = itemRow('__unallocated', 'Unallocated invoice total');
      item.revenue += totals.netSubtotal;
    }

    let allocated = 0;
    lines.forEach((line, index) => {
      const gross = lineTotal(line);
      // Put the rounding remainder on the last line, so line revenue adds back
      // to the invoice's net subtotal rather than leaving a mystery cent.
      const share = totals.subtotal > 0
        ? index === lines.length - 1
          ? totals.netSubtotal - allocated
          : Math.round((gross * totals.netSubtotal) / totals.subtotal)
        : 0;
      allocated += share;
      allocatedLines += 1;
      const product = line.productId ? productRows.get(line.productId) : null;
      const key = line.productId || `line:${String(line.description || 'Unlabelled').toLowerCase()}`;
      const item = itemRow(key, product?.name || line.description || 'Unlabelled line');
      item.revenue += share;
      item.lines += 1;
      monthEntry.lines += 1;
    });
  }

  for (const movement of data.stockMovements || []) {
    if (movement.deleted || movement.reason !== 'sale' || !ids.has(movement.refId)) continue;
    const invoice = invoices.find((row) => row.id === movement.refId);
    if (!invoice) continue;
    const month = monthKey(invoice.issueDate);
    const monthEntry = monthRow(month);
    const product = productRows.get(movement.productId);
    const value = Math.abs(
      (Number(movement.quantity) || 0) * (Number(movement.unitCost) || 0),
    );
    cogs += value;
    movementCount += 1;
    monthEntry.cogs += value;
    monthEntry.movements += 1;
    const item = itemRow(movement.productId || `movement:${movement.productId}`, product?.name || 'Stock item');
    item.cogs += value;
    item.movements += 1;
  }

  for (const row of byMonth.values()) {
    row.grossProfit = row.revenue - row.cogs;
    row.margin = row.revenue > 0 ? row.grossProfit / row.revenue : null;
  }
  for (const row of byItem.values()) {
    row.grossProfit = row.revenue - row.cogs;
    row.margin = row.revenue > 0 ? row.grossProfit / row.revenue : null;
  }

  return {
    from: start,
    to: end,
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    margin: revenue > 0 ? (revenue - cogs) / revenue : null,
    invoiceCount: invoices.length,
    lineCount: allocatedLines,
    movementCount,
    byMonth: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
    byItem: [...byItem.values()].sort((a, b) => b.grossProfit - a.grossProfit),
    note: 'Gross sales before refunds; credit notes are not subtracted. COGS comes from the sale stock movements.',
  };
}

/**
 * Weighted-average inventory value from the movement history. Negative stock
 * still reports its quantity but is valued at zero, because a shelf cannot hold
 * a negative number of units. Pass `asOf` to value the shelves on that day:
 * stock received or sold later is left out, so an as-of balance sheet does not
 * count goods that had not arrived yet.
 */
export function inventoryValuation(products = [], movements = [], { asOf } = {}) {
  const limit = dateOf(asOf);
  const rows = [];
  for (const product of products.filter((row) => !row.deleted && row.trackStock !== false)) {
    const history = movements
      .filter(
        (row) =>
          !row.deleted &&
          row.productId === product.id &&
          (!limit || dateOf(row.date) <= limit),
      )
      .sort(
        (a, b) =>
          dateOf(a.date).localeCompare(dateOf(b.date)) ||
          String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
      );
    let quantity = 0;
    let value = 0;
    let additions = 0;
    let reductions = 0;
    for (const movement of history) {
      const qty = Number(movement.quantity) || 0;
      if (!qty) continue;
      if (qty > 0) {
        quantity += qty;
        value += qty * (Number(movement.unitCost) || 0);
        additions += 1;
      } else {
        const average = quantity > 0 ? value / quantity : 0;
        quantity += qty;
        if (quantity <= 0) value = 0;
        else value = Math.max(0, value + qty * average);
        reductions += 1;
      }
    }
    const averageCost = quantity > 0 ? value / quantity : 0;
    rows.push({
      product,
      quantity,
      value: Math.max(0, Math.round(value)),
      averageCost: Math.round(averageCost),
      currentCost: Number(product.cost) || 0,
      movements: history.length,
      additions,
      reductions,
    });
  }

  rows.sort((a, b) => b.value - a.value);
  return {
    rows,
    quantity: rows.reduce((total, row) => total + row.quantity, 0),
    value: rows.reduce((total, row) => total + row.value, 0),
    itemCount: rows.length,
    negativeCount: rows.filter((row) => row.quantity < 0).length,
    note: 'Weighted-average cost from stock movements. This is a management estimate, not a second ledger.',
  };
}

/** One cash-flow row per week from open receivables, payables and schedules. */
export function cashFlowForecast(data, { from, weeks = 13 } = {}) {
  const start = dateOf(from) || todayISO();
  const count = Math.max(1, Math.min(52, Number(weeks) || 13));
  const opening = (data.accounts || [])
    .filter((account) => !account.deleted && !account.archived && isCashType(account.type))
    .reduce((total, account) => total + model.accountBalance(account, data.transactions || []), 0);

  const buckets = Array.from({ length: count }, (_, index) => {
    const weekStart = addDays(start, index * 7);
    return {
      index,
      start: weekStart,
      end: addDays(weekStart, 6),
      label: `${weekStart} → ${addDays(weekStart, 6)}`,
      opening: 0,
      inflow: 0,
      outflow: 0,
      closing: 0,
      items: [],
    };
  });
  const undated = [];

  const bucketFor = (date) => {
    if (!date) return 0;
    const index = Math.floor(daysBetween(start, date) / 7);
    return Math.max(0, Math.min(count - 1, index));
  };

  const add = (item) => {
    const index = bucketFor(item.date);
    const bucket = buckets[index];
    bucket.items.push(item);
    if (item.amount >= 0) bucket.inflow += item.amount;
    else bucket.outflow += Math.abs(item.amount);
  };

  for (const invoice of data.invoices || []) {
    if (invoice.deleted || invoice.creditOf || ['draft', 'void'].includes(invoice.status)) continue;
    const totals = model.invoiceTotals(invoice, data.invoiceLines || [], data.payments || []);
    if (totals.due <= 0) continue;
    const date = dateOf(invoice.dueDate);
    if (!date) undated.push(`Invoice ${invoice.number || ''} has no due date`);
    add({
      kind: 'invoice',
      date: date || start,
      label: `Invoice ${invoice.number || ''}`.trim(),
      amount: totals.due,
      source: 'receivable',
      id: invoice.id,
    });
  }

  for (const bill of data.bills || []) {
    if (bill.deleted || bill.creditOf || ['draft', 'void'].includes(bill.status)) continue;
    const totals = model.billTotals(bill, data.billLines || [], data.billPayments || []);
    if (totals.due <= 0) continue;
    const date = dateOf(bill.dueDate);
    if (!date) undated.push(`Bill ${bill.number || ''} has no due date`);
    add({
      kind: 'bill',
      date: date || start,
      label: `Bill ${bill.number || ''}`.trim(),
      amount: -totals.due,
      source: 'payable',
      id: bill.id,
    });
  }

  for (const rule of data.recurring || []) {
    if (rule.deleted || rule.active === false) continue;
    let date = dateOf(rule.nextDate);
    if (!date) {
      undated.push(`Recurring ${rule.payee || rule.notes || 'item'} has no next date`);
      date = start;
    }
    let guard = 0;
    while (date <= addDays(start, count * 7 - 1) && guard < 60) {
      if (date >= start) {
        add({
          kind: 'recurring',
          date,
          label: rule.payee || (rule.kind === 'invoice' ? 'Recurring invoice' : 'Recurring expense'),
          amount: Number(rule.amount) || 0,
          source: rule.kind === 'invoice' ? 'recurring income' : 'recurring expense',
          id: rule.id,
        });
      }
      date = nextDate(date, rule.frequency);
      guard += 1;
    }
  }

  let running = opening;
  for (const bucket of buckets) {
    bucket.opening = running;
    bucket.items.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
    running += bucket.inflow - bucket.outflow;
    bucket.closing = running;
  }

  return {
    from: start,
    weeks: buckets,
    opening,
    totalIn: buckets.reduce((total, row) => total + row.inflow, 0),
    totalOut: buckets.reduce((total, row) => total + row.outflow, 0),
    closing: running,
    undated,
    note: 'Cash/bank accounts only. Undated items land in the first week and are listed separately.',
  };
}

/** A simple, labelled estimate of assets, liabilities and net worth. */
export function balanceSheet(data, asOf = todayISO()) {
  const date = dateOf(asOf) || todayISO();
  const live = (rows) => (rows || []).filter((row) => !row.deleted);
  const accounts = live(data.accounts);
  const invoices = live(data.invoices).filter(
    (invoice) =>
      !invoice.creditOf &&
      !['draft', 'void'].includes(invoice.status) &&
      dateOf(invoice.issueDate) <= date,
  );
  const bills = live(data.bills).filter(
    (bill) =>
      !bill.creditOf &&
      !['draft', 'void'].includes(bill.status) &&
      dateOf(bill.issueDate) <= date,
  );

  const codeOf = (account) => account.code || accountTypeCode(account.type);
  const cash = accounts
    .filter((account) => isCashType(account.type))
    .map((account) => ({
      code: codeOf(account),
      label: account.name,
      value: model.bookBalanceTo(account, data.transactions || [], date),
      source: 'account',
    }));
  const investments = accounts
    .filter((account) => isInvestmentType(account.type))
    .map((account) => ({
      code: codeOf(account),
      label: account.name,
      value: model.bookBalanceTo(account, data.transactions || [], date),
      source: 'account',
    }));
  const creditAccounts = [];
  const overpaidCreditAssets = [];
  for (const account of accounts.filter((a) => isDebtType(a.type))) {
    const bal = model.bookBalanceTo(account, data.transactions || [], date);
    if (bal < 0) {
      creditAccounts.push({
        code: codeOf(account),
        label: account.name,
        value: Math.abs(bal),
        source: 'account',
      });
    } else if (bal > 0) {
      // An overpaid credit card or loan carries a credit in your favor (asset).
      overpaidCreditAssets.push({
        code: codeOf(account),
        label: `${account.name} (credit balance)`,
        value: bal,
        source: 'account',
      });
    }
  }
  // Standard balance-sheet accounts that are not already covered by bank
  // balances, open invoices or stock: fixed assets, prepaid costs and the
  // liability accounts kept by hand (tax, payroll, deferred revenue).
  const otherAssets = accounts
    .filter((account) => isAssetType(account.type) && accountTypeReportsValue(account.type))
    .map((account) => ({
      code: codeOf(account),
      label: account.name,
      value: model.bookBalanceTo(account, data.transactions || [], date),
      source: 'account',
    }));
  const otherLiabilities = accounts
    .filter((account) => isLiabilityType(account.type) && accountTypeReportsValue(account.type))
    .map((account) => ({
      code: codeOf(account),
      label: account.name,
      value: Math.abs(
        Math.min(0, model.bookBalanceTo(account, data.transactions || [], date)),
      ),
      source: 'account',
    }));

  // Only count payments made on or before `date` so historical as-of balance
  // sheets and net-worth trends never drop receivables/payables early.
  const paymentsToDate = live(data.payments).filter((p) => dateOf(p.date) <= date);
  const billPaymentsToDate = live(data.billPayments).filter((p) => dateOf(p.date) <= date);

  let receivable = 0;
  const receivableRows = [];
  for (const invoice of invoices) {
    const totals = model.invoiceTotals(invoice, data.invoiceLines || [], paymentsToDate);
    if (totals.due > 0) {
      receivable += totals.due;
      receivableRows.push({
        code: '1100',
        label: invoice.number || 'Invoice',
        value: totals.due,
        source: 'invoice',
        documentId: invoice.id,
        categoryId: invoice.categoryId || null,
      });
    }
  }

  let payable = 0;
  const payableRows = [];
  for (const bill of bills) {
    const totals = model.billTotals(bill, data.billLines || [], billPaymentsToDate);
    if (totals.due > 0) {
      payable += totals.due;
      payableRows.push({
        code: '2100',
        label: bill.number || 'Bill',
        value: totals.due,
        source: 'bill',
        documentId: bill.id,
        categoryId: bill.categoryId || null,
      });
    }
  }

  // The sheet is as of `date`, so later stock deliveries must not be counted.
  const inventory = inventoryValuation(data.products || [], data.stockMovements || [], {
    asOf: date,
  });
  const supplierCredit = model.supplierCredits(data).reduce((total, row) => total + row.remaining, 0);
  const customerCredit = (data.clients || []).reduce(
    (total, client) => total + model.availableCredit(client.id, data).total,
    0,
  );

  // Supplier credits held are amounts vendors owe you (Asset / prepaid credit),
  // whereas customer account credits are amounts you owe customers (Liability).
  const assets = [
    ...cash,
    ...investments,
    ...otherAssets,
    ...overpaidCreditAssets,
    ...receivableRows,
    ...(supplierCredit > 0
      ? [{ code: '1150', label: 'Supplier credit held', value: supplierCredit, source: 'supplier credits' }]
      : []),
    { code: '1200', label: 'Inventory at weighted cost', value: inventory.value, source: 'stock movements' },
  ];
  const liabilities = [
    ...creditAccounts,
    ...otherLiabilities,
    ...payableRows,
    ...(customerCredit > 0
      ? [{ code: '2400', label: 'Customer account credit', value: customerCredit, source: 'credit notes' }]
      : []),
  ];
  const totalAssets = assets.reduce((total, row) => total + row.value, 0);
  const totalLiabilities = liabilities.reduce((total, row) => total + row.value, 0);

  return {
    asOf: date,
    assets,
    liabilities,
    totalAssets,
    totalLiabilities,
    equity: totalAssets - totalLiabilities,
    cash: cash.reduce((total, row) => total + row.value, 0),
    receivable,
    payable,
    inventoryValue: inventory.value,
    accountCount: accounts.length,
    invoiceCount: invoices.length,
    billCount: bills.length,
    note: 'Estimates from accounts, open documents and stock. Not a double-entry balance sheet.',
  };
}

/**
 * Net worth at the end of each of the last `months` months. Every point is the
 * same balance-sheet estimate the report shows, so the trend cannot disagree
 * with the point-in-time figure. Open documents count from their issue date;
 * payments are not rewound, so an invoice paid early still reads as receivable
 * in an older month.
 */
export function netWorthTrend(data, { months = 12, anchor = todayISO() } = {}) {
  const count = Math.max(1, Math.min(36, Math.round(Number(months) || 12)));
  const [year, month] = (dateOf(anchor) || todayISO()).split('-').map(Number);
  const rows = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    // Day 0 of the following month is the last day of this one.
    const end = new Date(Date.UTC(year, month - back, 0));
    const asOf = `${end.getUTCFullYear()}-${String(end.getUTCMonth() + 1).padStart(2, '0')}-${String(
      end.getUTCDate(),
    ).padStart(2, '0')}`;
    const sheet = balanceSheet(data, asOf);
    const previous = rows[rows.length - 1];
    rows.push({
      month: asOf.slice(0, 7),
      asOf,
      assets: sheet.totalAssets,
      liabilities: sheet.totalLiabilities,
      net: sheet.equity,
      change: previous ? sheet.equity - previous.net : 0,
    });
  }
  const current = rows[rows.length - 1];
  const values = rows.map((row) => row.net);
  return {
    months: count,
    rows,
    current: current.net,
    change: current.net - rows[0].net,
    high: Math.max(...values),
    low: Math.min(...values),
    from: rows[0].month,
    to: current.month,
  };
}

/** Tax charged by rate and jurisdiction, reconciled back to invoice tax. */
export function taxBreakdown(invoices = [], invoiceLines = [], { from, to } = {}) {
  const start = dateOf(from) || '0000-01-01';
  const end = dateOf(to) || '9999-12-31';
  const rows = invoices.filter(
    (invoice) =>
      !invoice.deleted &&
      !['draft', 'void'].includes(invoice.status) &&
      inRange(invoice.issueDate, start, end),
  );
  const groups = new Map();
  let expectedTax = 0;
  let computedTax = 0;
  let lineCount = 0;

  for (const invoice of rows) {
    const totals = model.invoiceTotals(invoice, invoiceLines, []);
    expectedTax += totals.tax;
    const lines = invoiceLines.filter(
      (line) => !line.deleted && line.invoiceId === invoice.id,
    );
    const grossSubtotal = Math.abs(totals.subtotal);
    const discountRatio = grossSubtotal > 0
      ? Math.max(0, (grossSubtotal - Math.abs(totals.discount)) / grossSubtotal)
      : 0;
    const groupsForInvoice = new Map();
    const sign = invoice.creditOf ? -1 : 1;
    let taxWeightTotal = 0;

    for (const line of lines) {
      const rate = line.taxable === false ? 0 : Number(line.taxBp ?? invoice.taxBp) || 0;
      const jurisdiction = line.taxJurisdiction || 'Default';
      const key = `${rate}|${jurisdiction}`;
      const gross = Math.max(0, Math.round(lineTotal(line) * discountRatio));
      const net = invoice.pricesIncludeTax && rate
        ? Math.round((gross * 10000) / (10000 + rate))
        : gross;
      const lineTax = invoice.pricesIncludeTax && rate
        ? gross - net
        : Math.round((net * rate) / 10000);
      const entry = groupsForInvoice.get(key) || { gross: 0, taxWeight: 0 };
      entry.gross += gross * sign;
      entry.taxWeight += lineTax * sign;
      groupsForInvoice.set(key, entry);
      taxWeightTotal += lineTax * sign;
      lineCount += 1;
    }

    if (!groupsForInvoice.size && totals.tax) {
      groupsForInvoice.set(`${Number(invoice.taxBp) || 0}|Unallocated`, {
        gross: 0,
        taxWeight: 0,
      });
    }
    if (!taxWeightTotal && totals.tax) {
      groupsForInvoice.set(`${Number(invoice.taxBp) || 0}|Unallocated`, {
        gross: 0,
        taxWeight: totals.tax,
      });
      taxWeightTotal = totals.tax;
    }

    let allocated = 0;
    const entries = [...groupsForInvoice.entries()];
    const lastTaxIndex = entries
      .map(([, value]) => value.taxWeight !== 0)
      .lastIndexOf(true);
    entries.forEach(([key, value], index) => {
      const [rate, jurisdiction] = key.split('|');
      const hasTax = value.taxWeight !== 0;
      const isLastTax = hasTax && index === lastTaxIndex;
      const tax = hasTax && taxWeightTotal !== 0
        ? isLastTax
          ? totals.tax - allocated
          : Math.round((totals.tax * value.taxWeight) / taxWeightTotal)
        : 0;
      allocated += tax;
      const net = jurisdiction === 'Unallocated'
        ? 0
        : invoice.pricesIncludeTax
          ? value.gross - tax
          : value.gross;
      const entry = groups.get(key) || {
        key,
        rate: Number(rate) || 0,
        jurisdiction,
        invoices: new Set(),
        subtotal: 0,
        tax: 0,
        total: 0,
        lines: 0,
      };
      entry.invoices.add(invoice.id);
      entry.subtotal += net;
      entry.tax += tax;
      entry.total += net + tax;
      entry.lines += 1;
      computedTax += tax;
      groups.set(key, entry);
    });
  }

  const rates = [...groups.values()]
    .map((row) => ({
      ...row,
      count: row.invoices.size,
      invoices: undefined,
    }))
    .sort((a, b) => b.rate - a.rate || a.jurisdiction.localeCompare(b.jurisdiction));

  return {
    from: start,
    to: end,
    count: rows.length,
    lineCount,
    rates,
    subtotal: rates.reduce((total, row) => total + row.subtotal, 0),
    tax: rates.reduce((total, row) => total + row.tax, 0),
    total: rates.reduce((total, row) => total + row.total, 0),
    expectedTax,
    computedTax,
    rounding: expectedTax - computedTax,
    note: 'Grouped by line rate and jurisdiction. Rounding is shown separately, never forced into a rate.',
  };
}

/** What still needs doing before a period can be called closed. */
export function closeChecklist(data, asOf = todayISO()) {
  const date = dateOf(asOf) || todayISO();
  const items = [];
  const accounts = (data.accounts || []).filter((row) => !row.deleted && !row.archived);
  const bankIds = new Set(
    accounts.filter((account) => isCashType(account.type)).map((account) => account.id),
  );

  const uncleared = (data.transactions || []).filter(
    (tx) =>
      !tx.deleted &&
      bankIds.has(tx.accountId) &&
      !tx.cleared &&
      dateOf(tx.date) <= date,
  );
  items.push({
    key: 'uncleared',
    label: 'Uncleared bank transactions',
    severity: uncleared.length ? 'warn' : 'ok',
    status: uncleared.length ? `${uncleared.length} pending` : 'Clear',
    detail: uncleared.length
      ? `${uncleared.length} transaction${uncleared.length === 1 ? '' : 's'} not marked cleared.`
      : 'Every bank transaction is cleared.',
    count: uncleared.length,
    route: 'transactions',
    rows: uncleared.slice(0, 12).map((tx) => ({
      label: tx.payee || tx.notes || 'Transaction',
      value: tx.amount,
      date: tx.date,
    })),
  });

  const drafts = (data.invoices || []).filter(
    (invoice) => !invoice.deleted && invoice.status === 'draft',
  );
  items.push({
    key: 'drafts',
    label: 'Draft invoices',
    severity: drafts.length ? 'warn' : 'ok',
    status: drafts.length ? `${drafts.length} draft` : 'Clear',
    detail: drafts.length
      ? 'Draft invoices are not in receivables or tax until sent.'
      : 'No invoices are waiting to be sent.',
    count: drafts.length,
    route: 'invoices',
    rows: drafts.slice(0, 12).map((invoice) => ({
      label: invoice.number || 'Draft',
      value: model.invoiceTotals(invoice, data.invoiceLines || [], []).total,
      date: invoice.issueDate,
    })),
  });

  const overdue = (data.invoices || [])
    .filter((invoice) => !invoice.deleted && !invoice.creditOf && !['draft', 'void'].includes(invoice.status))
    .map((invoice) => ({
      invoice,
      totals: model.invoiceTotals(invoice, data.invoiceLines || [], data.payments || []),
    }))
    .filter(
      (row) =>
        row.totals.due > 0 &&
        row.invoice.dueDate &&
        dateOf(row.invoice.dueDate) < date,
    );
  items.push({
    key: 'overdue',
    label: 'Overdue invoices',
    severity: overdue.length ? 'danger' : 'ok',
    status: overdue.length ? `${overdue.length} overdue` : 'Clear',
    detail: overdue.length
      ? 'Send a reminder or record why payment is late.'
      : 'Nothing is past its due date.',
    count: overdue.length,
    route: 'invoices',
    rows: overdue.slice(0, 12).map((row) => ({
      label: row.invoice.number || 'Invoice',
      value: row.totals.due,
      date: row.invoice.dueDate,
    })),
  });

  const uncategorised = (data.transactions || []).filter(
    (tx) =>
      !tx.deleted &&
      !tx.transferId &&
      !tx.categoryId &&
      dateOf(tx.date) <= date,
  );
  items.push({
    key: 'uncategorised',
    label: 'Uncategorised transactions',
    severity: uncategorised.length ? 'warn' : 'ok',
    status: uncategorised.length ? `${uncategorised.length} open` : 'Clear',
    detail: uncategorised.length
      ? 'A category keeps the P&L and budgets honest.'
      : 'Every transaction has a category.',
    count: uncategorised.length,
    route: 'transactions',
    rows: uncategorised.slice(0, 12).map((tx) => ({
      label: tx.payee || 'Transaction',
      value: tx.amount,
      date: tx.date,
    })),
  });

  const low = model.lowStockItems(data.products || [], data.stockMovements || []);
  items.push({
    key: 'lowstock',
    label: 'Low stock',
    severity: low.length ? 'warn' : 'ok',
    status: low.length ? `${low.length} item${low.length === 1 ? '' : 's'}` : 'Clear',
    detail: low.length
      ? 'At or under the reorder level. Review before the next sales period.'
      : 'No item is at its reorder level.',
    count: low.length,
    route: 'items',
    rows: low.slice(0, 12).map((product) => ({
      label: product.name,
      value: product.reorderLevel || 0,
      date: '',
    })),
  });

  const recent = new Map();
  for (const row of data.reconciliations || []) {
    if (row.deleted) continue;
    const current = recent.get(row.accountId);
    if (!current || dateOf(row.statementDate) > current) recent.set(row.accountId, dateOf(row.statementDate));
  }
  const unreconciled = accounts
    .filter((account) => isCashType(account.type))
    .filter((account) => {
      const last = recent.get(account.id) || dateOf(account.reconciledThrough);
      return !last || daysBetween(last, date) > 31;
    });
  items.push({
    key: 'reconciliation',
    label: 'Accounts needing reconciliation',
    severity: unreconciled.length ? 'warn' : 'ok',
    status: unreconciled.length ? `${unreconciled.length} account${unreconciled.length === 1 ? '' : 's'}` : 'Clear',
    detail: unreconciled.length
      ? 'No reconciliation in the last 31 days.'
      : 'Every bank account has a recent reconciliation.',
    count: unreconciled.length,
    route: 'transactions',
    rows: unreconciled.map((account) => ({
      label: account.name,
      value: model.bookBalanceTo(account, data.transactions || [], date),
      date: '',
    })),
  });

  const billsWithoutFiles = (data.bills || []).filter(
    (bill) =>
      !bill.deleted &&
      !bill.creditOf &&
      !['draft', 'void'].includes(bill.status) &&
      !(data.attachments || []).some(
        (file) => !file.deleted && file.entityType === 'bill' && file.entityId === bill.id,
      ),
  );
  items.push({
    key: 'billfiles',
    label: 'Vendor bills without a file',
    severity: billsWithoutFiles.length ? 'info' : 'ok',
    status: billsWithoutFiles.length ? `${billsWithoutFiles.length} open` : 'Clear',
    detail: billsWithoutFiles.length
      ? 'A PDF or photo makes the bill easier to audit.'
      : 'Every open bill has an attachment.',
    count: billsWithoutFiles.length,
    route: 'bills',
    rows: billsWithoutFiles.slice(0, 12).map((bill) => ({
      label: bill.number || 'Bill',
      value: model.billTotals(bill, data.billLines || [], data.billPayments || []).due,
      date: bill.issueDate,
    })),
  });

  const issues = items.filter((item) => item.severity !== 'ok');
  return {
    asOf: date,
    items,
    issues,
    ok: issues.length === 0,
    top: issues.slice(0, 3),
    counts: {
      danger: items.filter((item) => item.severity === 'danger').length,
      warn: items.filter((item) => item.severity === 'warn').length,
      info: items.filter((item) => item.severity === 'info').length,
    },
  };
}

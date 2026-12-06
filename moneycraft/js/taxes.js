// Year-end tax gathering: sales tax charged on invoices, tax on vendor bills
// and the tax recorded on ordinary register rows. This is a summary of what
// the books already say, not a filed return.

import * as model from './model.js';

function dateOf(value) {
  return String(value || '').slice(0, 10);
}

function inRange(value, from, to) {
  const date = dateOf(value);
  return (!from || date >= from) && (!to || date <= to);
}

function quarterOf(value) {
  const month = Number(dateOf(value).slice(5, 7)) || 1;
  return `Q${Math.ceil(month / 3)}`;
}

function emptyQuarter(label) {
  return { label, collected: 0, paid: 0, net: 0 };
}

export function taxSummary(data = {}, { from = '', to = '' } = {}) {
  const quarters = new Map(['Q1', 'Q2', 'Q3', 'Q4'].map((key) => [key, emptyQuarter(key)]));
  const add = (date, collected, paid) => {
    const quarter = quarters.get(quarterOf(date));
    if (!quarter) return;
    quarter.collected += collected;
    quarter.paid += paid;
    quarter.net += collected - paid;
  };

  let collected = 0;
  let invoiceCount = 0;
  let invoiceCredit = 0;
  const invoices = (data.invoices || []).filter(
    (invoice) =>
      !invoice.deleted &&
      !['draft', 'void'].includes(invoice.status) &&
      inRange(invoice.issueDate, from, to),
  );
  for (const invoice of invoices) {
    const tax = Math.round(Number(model.invoiceTotals(invoice, data.invoiceLines || [], data.payments || []).tax) || 0);
    collected += tax;
    invoiceCount += 1;
    if (invoice.creditOf) invoiceCredit += tax;
    add(invoice.issueDate, tax, 0);
  }

  let billTax = 0;
  let billCount = 0;
  const bills = (data.bills || []).filter(
    (bill) =>
      !bill.deleted &&
      !['draft', 'void'].includes(bill.status) &&
      inRange(bill.issueDate, from, to),
  );
  for (const bill of bills) {
    const tax = Math.round(
      Number(model.billTotals(bill, data.billLines || [], data.billPayments || []).tax) || 0,
    );
    billTax += tax;
    billCount += 1;
    add(bill.issueDate, 0, tax);
  }

  let registerTax = 0;
  let registerCount = 0;
  const categoryTax = new Map();
  for (const row of data.transactions || []) {
    if (row.deleted || !inRange(row.date, from, to)) continue;
    const tax = Math.abs(Math.round(Number(row.taxCents) || 0));
    if (!tax) continue;
    registerTax += tax;
    registerCount += 1;
    add(row.date, 0, tax);
    const key = row.categoryId || '';
    categoryTax.set(key, (categoryTax.get(key) || 0) + tax);
  }

  const categories = [...categoryTax.entries()]
    .map(([categoryId, tax]) => ({
      categoryId,
      name: (data.categories || []).find((row) => row.id === categoryId)?.name || 'Uncategorised',
      tax,
    }))
    .sort((a, b) => b.tax - a.tax);

  const paid = billTax + registerTax;
  return {
    from,
    to,
    collected,
    paid,
    net: collected - paid,
    billTax,
    registerTax,
    invoiceCount,
    invoiceCredit,
    billCount,
    registerCount,
    quarters: [...quarters.values()],
    categories,
  };
}

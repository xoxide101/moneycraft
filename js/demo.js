// The canonical test company: an office/repair shop that stocks parts, builds
// PCs and sells at the counter. Everything here is ordinary app data — accounts,
// contacts, invoices, bills, products with stock movements, register rows — so
// exercising it hits the same code paths as real work.
//
// The app imports test-data.json (see js/testdata.js); this builder keeps the
// dates readable and relative to the day it runs. Run `npm run test-data` in
// dev/ to regenerate the JSON after changing anything here.

import { restoreBackup } from './backup.js';
import { getIdentities, removeIdentity, saveIdentity, setActiveIdentityId } from './config.js';
import * as state from './state.js';
import * as store from './store.js';

export const DEMO_NAME = 'Northline Computer Co.';
export const COMPANY_ID = 'identity-northline';
const HST = 1500; // 15%

function pad(value) {
  return String(value).padStart(2, '0');
}

/** Local calendar date `offset` days from today. */
function day(offset) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** ISO timestamp `offset` days from today, at a local wall-clock time. */
function at(offset, hour = 12, minute = 0) {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  date.setDate(date.getDate() + offset);
  return date.toISOString();
}

function firstOfNextMonth() {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-01`;
}

function meta(id, offset, hour = 9) {
  return { id, rev: 0, createdAt: at(offset, hour) };
}

function makeInvoice({ id, number, clientId, projectId = null, issue, due, status = 'sent', channel = '', notes = '', lines }) {
  const invoice = {
    ...meta(id, issue, 11),
    number,
    categoryId: 'cat-4000',
    clientId,
    projectId,
    issueDate: day(issue),
    dueDate: day(due),
    currency: 'USD',
    taxBp: HST,
    status,
    issuerId: COMPANY_ID,
    channel,
    notes,
  };
  const invoiceLines = lines.map((line, index) => ({
    ...meta(`${id}-l${index + 1}`, issue, 11),
    invoiceId: id,
    description: line.description,
    quantity: line.qty * 100,
    unitPrice: line.price,
    taxable: line.taxable !== false,
    position: index,
  }));
  return { invoice, lines: invoiceLines };
}

function makeBill({ id, number, clientId, projectId = null, issue, due, status = 'open', notes = '', lines }) {
  const bill = {
    ...meta(id, issue, 10),
    number,
    categoryId: 'cat-5000',
    clientId,
    projectId,
    issueDate: day(issue),
    dueDate: day(due),
    currency: 'USD',
    taxBp: 0,
    status,
    paidDate: null,
    accountId: null,
    transactionId: null,
    issuerId: COMPANY_ID,
    notes,
  };
  const billLines = lines.map((line, index) => ({
    ...meta(`${id}-l${index + 1}`, issue, 10),
    billId: id,
    description: line.description,
    quantity: line.qty * 100,
    unitPrice: line.price,
    position: index,
  }));
  return { bill, lines: billLines };
}

/**
 * One customer receipt: the payment and the income row it wrote, linked both
 * ways the way the invoice screen does it.
 */
function makeInvoicePayment({ id, invoice, clientName, offset, amount, method, accountId, categoryId, notes = '', tendered = null, changeCents = null }) {
  const transactionId = `${id}-tx`;
  const payment = {
    ...meta(id, offset, 14),
    invoiceId: invoice.id,
    projectId: invoice.projectId || null,
    accountId,
    transactionId,
    date: day(offset),
    amount,
    method,
    tendered,
    changeCents,
    notes,
  };
  const transaction = {
    ...meta(transactionId, offset, 14),
    accountId,
    categoryId,
    projectId: invoice.projectId || null,
    contactId: invoice.clientId,
    date: day(offset),
    payee: clientName,
    notes: `[payment] Invoice ${invoice.number}`,
    amount,
    cleared: true,
  };
  return { payment, transaction };
}

function makeBillPayment({ id, bill, vendorName, offset, amount, accountId, categoryId, notes = '' }) {
  const transactionId = `${id}-tx`;
  const payment = {
    ...meta(id, offset, 15),
    billId: bill.id,
    accountId,
    transactionId,
    date: day(offset),
    amount,
    notes,
  };
  const transaction = {
    ...meta(transactionId, offset, 15),
    accountId,
    categoryId,
    projectId: bill.projectId || null,
    contactId: bill.clientId,
    date: day(offset),
    payee: vendorName,
    notes: `[bill] ${bill.number}${notes ? ` ${notes}` : ''}`,
    amount: -Math.abs(amount),
    cleared: true,
  };
  return { payment, transaction };
}

function makeEstimate({ id, number, clientId, projectId = null, issue, expiry, status = 'sent', lines, notes = '' }) {
  const estimate = {
    ...meta(id, issue, 10),
    number,
    clientId,
    projectId,
    issueDate: day(issue),
    expiryDate: day(expiry),
    currency: 'USD',
    taxBp: HST,
    status,
    invoiceId: null,
    issuerId: COMPANY_ID,
    notes,
  };
  const estimateLines = lines.map((line, index) => ({
    ...meta(`${id}-l${index + 1}`, issue, 10),
    estimateId: id,
    description: line.description,
    quantity: line.qty * 100,
    unitPrice: line.price,
    position: index,
  }));
  return { estimate, lines: estimateLines };
}

export function buildDemo() {
  /* ------------------------------------------------------------ identities */

  const identities = [
    {
      id: COMPANY_ID,
      label: 'Northline',
      name: DEMO_NAME,
      email: 'hello@northline.example',
      phone: '(902) 555-0148',
      address: '1487 Gottingen St, Halifax, NS B3K 3B5',
      website: 'northline.example',
      bank: 'Business chequing ···· 4821 · e-transfer hello@northline.example',
      terms: 'Payment due within 30 days. HST 15% where shown.',
    },
    {
      id: 'identity-alex',
      label: 'Personal',
      name: 'Alex Morgan',
      email: 'alex@northline.example',
      phone: '(902) 555-0172',
      address: '1123 Robie St, Halifax, NS B3H 3C5',
      website: '',
      bank: '',
      terms: 'Thanks!',
    },
  ];

  /* -------------------------------------------------------------- accounts */

  const accounts = [
    { ...meta('acc-chequing', -90), name: 'Business chequing', code: '1010', type: 'checking', currency: 'USD', openingBalance: 1850000, archived: false },
    { ...meta('acc-savings', -90), name: 'Tax reserve', code: '1020', type: 'savings', currency: 'USD', openingBalance: 600000, archived: false },
    { ...meta('acc-cash', -90), name: 'Counter cash', code: '1000', type: 'cash', currency: 'USD', openingBalance: 30000, archived: false },
    { ...meta('acc-card', -90), name: 'Business Mastercard', code: '2010', type: 'credit', currency: 'USD', openingBalance: -120000, archived: false },
  ];

  /* ------------------------------------------------------------ categories */

  const categories = [
    { ...meta('cat-4000', -90), name: 'Computer sales', code: '4000', kind: 'income', group: 'Sales', color: '#4ecb8b' },
    { ...meta('cat-4100', -90), name: 'Parts & upgrades', code: '4100', kind: 'income', group: 'Sales', color: '#6aa9ff' },
    { ...meta('cat-4200', -90), name: 'Service & repairs', code: '4200', kind: 'income', group: 'Services', color: '#b48ef0' },
    { ...meta('cat-5000', -90), name: 'Parts & components', code: '5000', kind: 'expense', group: 'Cost of sales', color: '#f0b35b' },
    { ...meta('cat-5100', -90), name: 'Rent', code: '5100', kind: 'expense', group: 'Operating expenses', color: '#f0776a' },
    { ...meta('cat-5200', -90), name: 'Utilities', code: '5200', kind: 'expense', group: 'Operating expenses', color: '#e8a33d' },
    { ...meta('cat-5300', -90), name: 'Internet & phone', code: '5300', kind: 'expense', group: 'Operating expenses', color: '#7f9cf5' },
    { ...meta('cat-5400', -90), name: 'Shipping & courier', code: '5400', kind: 'expense', group: 'Operating expenses', color: '#5fbf8f' },
    { ...meta('cat-5500', -90), name: 'Tools & shop supplies', code: '5500', kind: 'expense', group: 'Operating expenses', color: '#c08457' },
    { ...meta('cat-5600', -90), name: 'Software & subscriptions', code: '5600', kind: 'expense', group: 'Operating expenses', color: '#9f7aea' },
    { ...meta('cat-5700', -90), name: 'Insurance', code: '5700', kind: 'expense', group: 'Operating expenses', color: '#4fd1c5' },
    { ...meta('cat-5800', -90), name: 'Meals & entertainment', code: '5800', kind: 'expense', group: 'Operating expenses', color: '#f6ad55' },
    { ...meta('cat-5900', -90), name: 'Fuel & travel', code: '5900', kind: 'expense', group: 'Operating expenses', color: '#fc8181' },
    { ...meta('cat-6000', -90), name: 'Bank & fees', code: '6000', kind: 'expense', group: 'Operating expenses', color: '#a0aec0' },
    { ...meta('cat-6100', -90), name: 'Refunds & returns', code: '6100', kind: 'expense', group: 'Refunds', color: '#f0776a' },
  ];

  /* --------------------------------------------------------------- contacts */

  const clients = [
    {
      ...meta('cli-cedar', -80),
      name: 'Cedar & Co.',
      kind: 'customer',
      accountNumber: 'C-1042',
      email: 'accounts@cedarandco.example',
      phone: '(902) 555-0110',
      address: '1588 Barrington St, Halifax, NS B3J 1Z6',
      notes: 'Office fit-out. NET 30, PO required.',
    },
    {
      ...meta('cli-riverside', -75),
      name: 'Riverside Dental',
      kind: 'customer',
      accountNumber: 'C-1055',
      email: 'office@riversidedental.example',
      phone: '(902) 555-0134',
      address: '6009 Quinpool Rd, Halifax, NS B3L 1A2',
      notes: 'Two chairs. Prefers on-site visits after 4pm.',
    },
    {
      ...meta('cli-harbor', -70),
      name: 'Harbor Design Studio',
      kind: 'customer',
      accountNumber: 'C-1061',
      email: 'studio@harbordesign.example',
      phone: '(902) 555-0198',
      address: '2251 Agricola St, Halifax, NS B3K 2Y7',
      notes: 'Quote for a 2-seat render station.',
    },
    {
      ...meta('cli-cafe', -65),
      name: 'Maple Street Cafe',
      kind: 'customer',
      accountNumber: 'C-1068',
      email: 'owner@maplestreetcafe.example',
      phone: '(902) 555-0157',
      address: '1490 Queen St, Halifax, NS B3J 2H9',
      notes: 'POS and network; invoice on completion.',
    },
    {
      ...meta('cli-bakery', -60),
      name: 'North End Bakery',
      kind: 'customer',
      accountNumber: 'C-1074',
      email: 'hello@northendbakery.example',
      phone: '(902) 555-0129',
      address: '2560 Agricola St, Halifax, NS B3K 4C9',
      notes: 'New counter terminal; 30-day terms.',
    },
    {
      ...meta('cli-pacific', -85),
      name: 'Pacific Components',
      kind: 'vendor',
      accountNumber: 'PC-1187',
      email: 'orders@pacificcomponents.example',
      phone: '(800) 555-0166',
      address: 'Unit 4, 2200 Boundary Rd, Burnaby, BC V5M 4A1',
      notes: 'Parts distributor. NET 30, HST extra.',
    },
    {
      ...meta('cli-volt', -85),
      name: 'Volt Distribution',
      kind: 'vendor',
      accountNumber: 'VD-3320',
      email: 'sales@voltdistribution.example',
      phone: '(800) 555-0188',
      address: '90 West Beaver Creek Rd, Richmond Hill, ON L4B 1E3',
      notes: 'GPUs, cases and PSUs.',
    },
    {
      ...meta('cli-utilities', -85),
      name: 'City Utilities',
      kind: 'vendor',
      email: 'billing@cityutilities.example',
      phone: '(902) 555-0100',
      address: 'PO Box 9000, Halifax, NS B3J 3A5',
      notes: 'Power for the shop.',
    },
    {
      ...meta('cli-halifax', -85),
      name: 'Halifax Properties',
      kind: 'vendor',
      email: 'rent@halifaxproperties.example',
      phone: '(902) 555-0177',
      address: '1710 Granville St, Halifax, NS B3J 1W7',
      notes: 'Landlord — 1487 Gottingen St. Rent due the 1st.',
    },
    {
      ...meta('cli-cloud', -85),
      name: 'CloudStation',
      kind: 'vendor',
      email: 'billing@cloudstation.example',
      phone: '',
      address: '',
      notes: 'Hosting, backup and email.',
    },
  ];

  const clientName = Object.fromEntries(clients.map((row) => [row.id, row.name]));

  /* --------------------------------------------------------------- projects */

  const projects = [
    {
      ...meta('proj-dental', -25),
      name: 'Dental office rollout',
      clientId: 'cli-riverside',
      status: 'active',
      budget: 500000,
      startDate: day(-25),
      notes: 'Network cabling, two gaming PCs and on-site setup.',
    },
    {
      ...meta('proj-cafe', -20),
      name: 'Cafe POS upgrade',
      clientId: 'cli-cafe',
      status: 'done',
      budget: 120000,
      startDate: day(-20),
      notes: 'New terminal, network and receipt printer.',
    },
    {
      ...meta('proj-shop', -60),
      name: 'Shop build — winter',
      clientId: null,
      status: 'active',
      budget: 250000,
      startDate: day(-60),
      notes: 'Bench, shelving, test rig and cable management.',
    },
  ];

  /* --------------------------------------------------------------- products */

  const product = (id, sku, name, group, price, cost, reorderLevel, extra = {}) => ({
    ...meta(id, -60),
    sku,
    name,
    group,
    price,
    cost,
    reorderLevel,
    taxable: true,
    trackStock: true,
    active: true,
    notes: '',
    ...extra,
  });

  const products = [
    product('prd-cpu-5600', 'CPU-5600', 'AMD Ryzen 5 5600', 'Parts', 16900, 12000, 3),
    product('prd-mb-b550', 'MB-B550M', 'B550M Motherboard', 'Parts', 12900, 8500, 3),
    product('prd-ram-16', 'RAM-16-3200', '16GB DDR4-3200', 'Parts', 6900, 4200, 6),
    product('prd-ssd-1tb', 'SSD-1TB-NVME', '1TB NVMe SSD', 'Parts', 8900, 5200, 5),
    product('prd-psu-650', 'PSU-650B', '650W 80+ Bronze PSU', 'Parts', 7900, 4800, 4),
    product('prd-case-matx', 'CASE-M1', 'mATX Case', 'Parts', 5900, 3200, 3),
    product('prd-gpu-7600', 'GPU-RX7600', 'Radeon RX 7600', 'Parts', 32900, 24900, 2),
    product('prd-fan-120', 'FAN-120', '120mm Case Fan', 'Parts', 1500, 800, 5),
    product('prd-hdmi-2m', 'CABLE-HDMI-2M', 'HDMI Cable 2m', 'Accessories', 1200, 400, 10),
    product('prd-mon-27', 'MON-27-IPS', '27" IPS Monitor', 'Accessories', 22900, 16000, 2),
    product('prd-pc-office', 'PC-OFFICE', 'Office PC — Ryzen 5 / 16GB / 1TB', 'Systems', 64900, 37900, 1),
    product('prd-pc-gamer', 'PC-GAMER', 'Gaming PC — Ryzen 5 / 32GB / RX 7600', 'Systems', 109900, 67800, 1),
    product('prd-pc-demo', 'PC-DEMO', 'Demo unit — mATX', 'Systems', 39900, 21000, 1),
    product('svc-build', 'SVC-BUILD', 'Assembly & burn-in', 'Services', 15000, 0, 0, { trackStock: false }),
    product('svc-diag', 'SVC-DIAG', 'Diagnostic & cleanup', 'Services', 7500, 0, 0, { trackStock: false }),
    product('svc-onsite', 'SVC-ONSITE', 'On-site setup', 'Services', 12000, 0, 0, { trackStock: false }),
    // Exempt so the till can prove mixed taxable / exempt carts end to end.
    product('svc-recycle', 'SVC-RECYCLE', 'Recycling & disposal', 'Services', 1000, 0, 0, {
      trackStock: false,
      taxable: false,
    }),
  ];

  /* --------------------------------------------------------- stock history */

  const stockMovements = [];
  let movementSeq = 0;
  const movement = (offset, productId, quantity, reason, unitCost, refId = '', notes = '') => {
    movementSeq += 1;
    stockMovements.push({
      ...meta(`stk-${String(movementSeq).padStart(3, '0')}`, offset, 9),
      productId,
      quantity,
      reason,
      unitCost,
      refId,
      date: day(offset),
      notes,
    });
  };

  const opening = [
    ['prd-cpu-5600', 6], ['prd-mb-b550', 5], ['prd-ram-16', 10], ['prd-ssd-1tb', 8],
    ['prd-psu-650', 6], ['prd-case-matx', 4], ['prd-gpu-7600', 1], ['prd-fan-120', 2],
    ['prd-hdmi-2m', 30], ['prd-mon-27', 5], ['prd-pc-office', 2], ['prd-pc-gamer', 1],
  ];
  for (const [id, quantity] of opening) {
    const row = products.find((item) => item.id === id);
    movement(-60, id, quantity, 'opening', row.cost, '', 'Opening count');
  }

  // Purchase 1, from the Pacific Components bill below.
  movement(-32, 'prd-cpu-5600', 10, 'purchase', 12000, 'bill-0001', 'BILL-2026-0001');
  movement(-32, 'prd-mb-b550', 10, 'purchase', 8500, 'bill-0001', 'BILL-2026-0001');
  movement(-32, 'prd-ram-16', 20, 'purchase', 4200, 'bill-0001', 'BILL-2026-0001');
  movement(-32, 'prd-ssd-1tb', 20, 'purchase', 5200, 'bill-0001', 'BILL-2026-0001');
  // Purchase 2, from Volt.
  movement(-20, 'prd-gpu-7600', 3, 'purchase', 24900, 'bill-0002', 'BILL-2026-0002');
  movement(-20, 'prd-psu-650', 10, 'purchase', 4800, 'bill-0002', 'BILL-2026-0002');
  movement(-20, 'prd-case-matx', 10, 'purchase', 3200, 'bill-0002', 'BILL-2026-0002');
  movement(-20, 'prd-fan-120', 6, 'purchase', 800, 'bill-0002', 'BILL-2026-0002');

  // Build B-1041: three Office PCs consumed three of each part.
  for (const id of ['prd-cpu-5600', 'prd-mb-b550', 'prd-ram-16', 'prd-ssd-1tb', 'prd-psu-650', 'prd-case-matx', 'prd-fan-120']) {
    const row = products.find((item) => item.id === id);
    movement(-12, id, -3, 'adjustment', row.cost, 'build-B-1041', 'Build B-1041 · 3 × Office PC');
  }
  movement(-12, 'prd-pc-office', 3, 'adjustment', 37900, 'build-B-1041', 'Build B-1041 · 3 × Office PC');

  // Build B-1042: one Gaming PC.
  const gamingParts = [
    ['prd-cpu-5600', 1], ['prd-mb-b550', 1], ['prd-ram-16', 2], ['prd-ssd-1tb', 1],
    ['prd-psu-650', 1], ['prd-case-matx', 1], ['prd-gpu-7600', 1], ['prd-fan-120', 1],
  ];
  for (const [id, quantity] of gamingParts) {
    const row = products.find((item) => item.id === id);
    movement(-6, id, -quantity, 'adjustment', row.cost, 'build-B-1042', 'Build B-1042 · 1 × Gaming PC');
  }
  movement(-6, 'prd-pc-gamer', 1, 'adjustment', 67800, 'build-B-1042', 'Build B-1042 · 1 × Gaming PC');

  movement(-4, 'prd-hdmi-2m', 1, 'return', 400, '', 'Customer return — unopened');
  movement(-3, 'prd-fan-120', -2, 'adjustment', 800, '', 'Damaged in transit');

  /* -------------------------------------------------------------- invoices */

  const invoices = [];
  const invoiceLines = [];
  const payments = [];
  const transactions = [];

  const addInvoice = (spec) => {
    const built = makeInvoice(spec);
    invoices.push(built.invoice);
    invoiceLines.push(...built.lines);
    return built.invoice;
  };
  const addPayment = (spec) => {
    const built = makeInvoicePayment(spec);
    payments.push(built.payment);
    transactions.push(built.transaction);
  };

  // 1. Oldest receivable: cabling work, 40 days past due.
  const invCabling = addInvoice({
    id: 'inv-0001',
    number: 'INV-2026-0001',
    clientId: 'cli-riverside',
    projectId: 'proj-dental',
    issue: -70,
    due: -40,
    lines: [
      { description: 'Network cabling — 6 drops', qty: 1, price: 98000 },
      { description: 'Access point installation', qty: 2, price: 24000 },
    ],
    notes: 'Cabling and two access points for the second chair.',
  });

  // 2. Cedar fit-out, part paid.
  const invCedar = addInvoice({
    id: 'inv-0002',
    number: 'INV-2026-0002',
    clientId: 'cli-cedar',
    issue: -45,
    due: -15,
    lines: [
      { description: 'Office PC — Ryzen 5 / 16GB / 1TB', qty: 4, price: 64900 },
      { description: 'On-site setup', qty: 1, price: 12000 },
    ],
    notes: 'Four desks, imaged and joined to the office network.',
  });
  addPayment({
    id: 'pay-0001',
    invoice: invCedar,
    clientName: clientName['cli-cedar'],
    offset: -30,
    amount: 150000,
    method: 'transfer',
    accountId: 'acc-chequing',
    categoryId: 'cat-4000',
    notes: 'Part payment — PO 4471',
  });

  // 3. Riverside PCs, not due yet.
  addInvoice({
    id: 'inv-0003',
    number: 'INV-2026-0003',
    clientId: 'cli-riverside',
    projectId: 'proj-dental',
    issue: -20,
    due: 10,
    lines: [
      { description: 'Gaming PC — Ryzen 5 / 32GB / RX 7600', qty: 2, price: 109900 },
      { description: 'On-site setup', qty: 2, price: 12000 },
    ],
    notes: 'Two workstations for the back office.',
  });

  // 4. Cafe install, paid in full.
  const invCafe = addInvoice({
    id: 'inv-0004',
    number: 'INV-2026-0004',
    clientId: 'cli-cafe',
    projectId: 'proj-cafe',
    issue: -12,
    due: 18,
    lines: [
      { description: 'POS terminal install', qty: 1, price: 48000 },
      { description: 'On-site setup', qty: 1, price: 12000 },
    ],
    notes: 'Terminal, network drop and receipt printer.',
  });
  addPayment({
    id: 'pay-0002',
    invoice: invCafe,
    clientName: clientName['cli-cafe'],
    offset: -10,
    amount: 69000,
    method: 'transfer',
    accountId: 'acc-chequing',
    categoryId: 'cat-4200',
    notes: 'Paid on completion',
  });

  // 5. Duplicate that was voided — must stay out of AR and aging.
  addInvoice({
    id: 'inv-0005',
    number: 'INV-2026-0005',
    clientId: 'cli-bakery',
    issue: -8,
    due: 22,
    status: 'void',
    lines: [{ description: 'Office PC — Ryzen 5 / 16GB / 1TB', qty: 1, price: 64900 }],
    notes: 'Voided — duplicate of INV-2026-0005 replacement.',
  });

  // 6–9. Till sales.
  const posGaming = addInvoice({
    id: 'inv-0006',
    number: 'INV-2026-0006',
    clientId: 'cli-riverside',
    projectId: 'proj-dental',
    issue: -3,
    due: 27,
    channel: 'pos',
    lines: [{ description: 'Gaming PC — Ryzen 5 / 32GB / RX 7600', qty: 1, price: 109900 }],
    notes: 'Point of sale',
  });
  addPayment({
    id: 'pay-0003',
    invoice: posGaming,
    clientName: clientName['cli-riverside'],
    offset: -3,
    amount: 126385,
    method: 'card',
    accountId: 'acc-chequing',
    categoryId: 'cat-4000',
    notes: 'POS · card',
  });

  const posOffice = addInvoice({
    id: 'inv-0007',
    number: 'INV-2026-0007',
    issue: -1,
    due: 29,
    channel: 'pos',
    lines: [{ description: 'Office PC — Ryzen 5 / 16GB / 1TB', qty: 1, price: 64900 }],
    notes: 'Point of sale',
  });
  addPayment({
    id: 'pay-0004',
    invoice: posOffice,
    clientName: 'Walk-in sale',
    offset: -1,
    amount: 74635,
    method: 'cash',
    accountId: 'acc-cash',
    categoryId: 'cat-4000',
    tendered: 80000,
    changeCents: 5365,
    notes: 'POS · cash $800.00 · change $53.65',
  });

  const posCash = addInvoice({
    id: 'inv-0008',
    number: 'INV-2026-0008',
    issue: 0,
    due: 30,
    channel: 'pos',
    lines: [
      { description: 'HDMI Cable 2m', qty: 1, price: 1200 },
      { description: '120mm Case Fan', qty: 1, price: 1500 },
    ],
    notes: 'Point of sale',
  });
  addPayment({
    id: 'pay-0005',
    invoice: posCash,
    clientName: 'Walk-in sale',
    offset: 0,
    amount: 3105,
    method: 'cash',
    accountId: 'acc-cash',
    categoryId: 'cat-4100',
    tendered: 4000,
    changeCents: 895,
    notes: 'POS · cash $40.00 · change $8.95',
  });

  const posParts = addInvoice({
    id: 'inv-0009',
    number: 'INV-2026-0009',
    clientId: 'cli-cedar',
    issue: 0,
    due: 30,
    channel: 'pos',
    lines: [
      { description: '16GB DDR4-3200', qty: 2, price: 6900 },
      { description: '1TB NVMe SSD', qty: 1, price: 8900 },
    ],
    notes: 'Point of sale',
  });
  addPayment({
    id: 'pay-0006',
    invoice: posParts,
    clientName: clientName['cli-cedar'],
    offset: 0,
    amount: 26105,
    method: 'card',
    accountId: 'acc-chequing',
    categoryId: 'cat-4100',
    notes: 'POS · card',
  });

  // 9a. A part refund against that sale: one RAM stick came back. The original
  // sale and payment stay as they were; the credit note is the document the
  // customer is sent, and its register row is the money paid back.
  const posPartsLine = invoiceLines.find(
    (line) => line.invoiceId === posParts.id && line.description === '16GB DDR4-3200',
  );
  if (posPartsLine) posPartsLine.refundedQuantity = 100;
  const creditSale = makeInvoice({
    id: 'inv-cn-0001',
    number: 'CN-2026-0001',
    clientId: 'cli-cedar',
    issue: 0,
    due: 0,
    channel: 'credit',
    notes: 'Credit note for INV-2026-0009 (part refund)',
    lines: [{ description: '16GB DDR4-3200', qty: 1, price: 6900 }],
  });
  creditSale.invoice.creditOf = posParts.id;
  creditSale.invoice.transactionId = 'tx-refund-0009';
  creditSale.invoice.creditTotal = 7935;
  creditSale.invoice.refundReason = 'Customer returned one RAM stick';
  creditSale.invoice.dueDate = null;
  // The note travels with the original, not just with the credit note.
  posParts.notes =
    `Point of sale · Part refunded $79.35 on ${day(0)} · CN-2026-0001 — ` +
    'Customer returned one RAM stick';
  invoices.push(creditSale.invoice);
  invoiceLines.push(...creditSale.lines);

  transactions.push({
    ...meta('tx-refund-0009', 0, 16),
    accountId: 'acc-chequing',
    categoryId: 'cat-6100',
    projectId: null,
    contactId: 'cli-cedar',
    date: day(0),
    payee: clientName['cli-cedar'],
    notes: '[refund] Invoice INV-2026-0009 · CN-2026-0001 — Customer returned one RAM stick',
    amount: -7935,
    cleared: true,
  });

  // 10. A fresh invoice issued today.
  addInvoice({
    id: 'inv-0010',
    number: 'INV-2026-0010',
    clientId: 'cli-bakery',
    issue: 0,
    due: 30,
    lines: [
      { description: 'Office PC — Ryzen 5 / 16GB / 1TB', qty: 1, price: 64900 },
      { description: 'Diagnostic & cleanup', qty: 1, price: 7500 },
      { description: 'On-site setup', qty: 1, price: 12000 },
    ],
    notes: 'Counter terminal and setup.',
  });

  // 11. A quote still in draft — should not appear in receivables.
  addInvoice({
    id: 'inv-0011',
    number: 'INV-2026-0011',
    clientId: 'cli-harbor',
    issue: 0,
    due: 30,
    status: 'draft',
    lines: [
      { description: 'Gaming PC — Ryzen 5 / 32GB / RX 7600', qty: 2, price: 109900 },
      { description: '27" IPS Monitor', qty: 2, price: 22900 },
    ],
    notes: 'Render station quote — waiting on approval.',
  });

  /* ----------------------------------------------------------------- bills */

  const bills = [];
  const billLines = [];
  const billPayments = [];

  const addBill = (spec) => {
    const built = makeBill(spec);
    bills.push(built.bill);
    billLines.push(...built.lines);
    return built.bill;
  };
  const addBillPayment = (spec) => {
    const built = makeBillPayment(spec);
    billPayments.push(built.payment);
    transactions.push(built.transaction);
    return built;
  };

  const billPacific = addBill({
    id: 'bill-0001',
    number: 'BILL-2026-0001',
    clientId: 'cli-pacific',
    issue: -32,
    due: -2,
    lines: [
      { description: 'AMD Ryzen 5 5600', qty: 10, price: 12000 },
      { description: 'B550M Motherboard', qty: 10, price: 8500 },
      { description: '16GB DDR4-3200', qty: 20, price: 4200 },
      { description: '1TB NVMe SSD', qty: 20, price: 5200 },
    ],
    notes: 'Stock order — received into inventory.',
  });
  addBillPayment({
    id: 'bp-0001',
    bill: billPacific,
    vendorName: 'Pacific Components',
    offset: -25,
    amount: 200000,
    accountId: 'acc-chequing',
    categoryId: 'cat-5000',
    notes: 'Part payment',
  });
  billPacific.status = 'open';
  billPacific.accountId = 'acc-chequing';
  billPacific.transactionId = 'bp-0001-tx';
  billPacific.paidDate = day(-25);

  const purchaseOrders = [
    {
      ...meta('po-0001', -34, 9),
      number: 'PO-2026-0001',
      clientId: 'cli-pacific',
      projectId: null,
      issueDate: day(-34),
      expectedDate: day(-32),
      currency: 'USD',
      amount: 442000,
      description: 'Monthly parts restock',
      status: 'received',
      billId: 'bill-0001',
      notes: 'Received into inventory against BILL-2026-0001.',
    },
    {
      ...meta('po-0002', -6, 9),
      number: 'PO-2026-0002',
      clientId: 'cli-cloud',
      projectId: null,
      issueDate: day(-6),
      expectedDate: day(9),
      currency: 'USD',
      amount: 9900,
      description: 'Cloud backup renewal — annual',
      status: 'open',
      billId: null,
      notes: '',
    },
  ];

  addBill({
    id: 'bill-0002',
    number: 'BILL-2026-0002',
    clientId: 'cli-volt',
    issue: -20,
    due: 10,
    lines: [
      { description: 'Radeon RX 7600', qty: 3, price: 24900 },
      { description: '650W 80+ Bronze PSU', qty: 10, price: 4800 },
      { description: 'mATX Case', qty: 10, price: 3200 },
      { description: '120mm Case Fan', qty: 6, price: 800 },
    ],
    notes: 'GPU and case restock.',
  });

  const billUtilities = addBill({
    id: 'bill-0003',
    number: 'BILL-2026-0003',
    clientId: 'cli-utilities',
    issue: -8,
    due: 12,
    lines: [{ description: 'Electricity — shop, November', qty: 1, price: 18640 }],
    notes: 'Paid by pre-authorized debit.',
  });
  addBillPayment({
    id: 'bp-0002',
    bill: billUtilities,
    vendorName: 'City Utilities',
    offset: -6,
    amount: 18640,
    accountId: 'acc-chequing',
    categoryId: 'cat-5200',
  });
  billUtilities.status = 'paid';
  billUtilities.paidDate = day(-6);
  billUtilities.accountId = 'acc-chequing';
  billUtilities.transactionId = 'bp-0002-tx';

  const billRent = addBill({
    id: 'bill-0004',
    number: 'BILL-2026-0004',
    clientId: 'cli-halifax',
    issue: -2,
    due: 28,
    lines: [{ description: 'Rent — 1487 Gottingen St', qty: 1, price: 220000 }],
    notes: 'Monthly rent.',
  });
  addBillPayment({
    id: 'bp-0003',
    bill: billRent,
    vendorName: 'Halifax Properties',
    offset: -1,
    amount: 220000,
    accountId: 'acc-chequing',
    categoryId: 'cat-5100',
  });
  billRent.status = 'paid';
  billRent.paidDate = day(-1);
  billRent.accountId = 'acc-chequing';
  billRent.transactionId = 'bp-0003-tx';

  addBill({
    id: 'bill-0005',
    number: 'BILL-2026-0005',
    clientId: 'cli-cloud',
    issue: -5,
    due: 25,
    lines: [{ description: 'Hosting, backup & email', qty: 1, price: 7900 }],
    notes: 'Monthly hosting.',
  });

  /* ---------------------------------------------------------- register rows */

  const tx = (id, offset, accountId, categoryId, payee, amount, extra = {}) => {
    transactions.push({
      ...meta(id, offset, 16),
      accountId,
      categoryId,
      projectId: null,
      contactId: null,
      date: day(offset),
      payee,
      notes: '',
      amount,
      cleared: true,
      ...extra,
    });
  };

  tx('tx-internet', -10, 'acc-chequing', 'cat-5300', 'Eastlink Business Internet', -9450, { contactId: null });
  tx('tx-insurance', -14, 'acc-chequing', 'cat-5700', 'Zensurance', -21000);
  tx('tx-shipping', -9, 'acc-card', 'cat-5400', 'Purolator', -6420);
  tx('tx-tools', -4, 'acc-card', 'cat-5500', 'Canadian Tire', -14375, { projectId: 'proj-shop' });
  tx('tx-meals', -2, 'acc-card', 'cat-5800', 'The Economy Shoe Shop', -4860);
  tx('tx-fuel', -1, 'acc-card', 'cat-5900', 'Shell', -7230);
  tx('tx-bankfee', -3, 'acc-chequing', 'cat-6000', 'Bank service charge', -2500);
  tx('tx-github', -11, 'acc-card', 'cat-5600', 'GitHub', -2900);
  tx('tx-amazon', -2, 'acc-card', 'cat-5500', 'Amazon Business', -12840, { cleared: false });

  // Two transfers: money between accounts, never income or spending.
  const transfer = (id, offset, from, to, amount, notes) => {
    const transferId = id;
    transactions.push({
      ...meta(`${id}-out`, offset, 12),
      accountId: from,
      categoryId: null,
      projectId: null,
      contactId: null,
      transferId,
      date: day(offset),
      payee: 'Transfer',
      notes,
      amount: -Math.abs(amount),
      cleared: true,
    });
    transactions.push({
      ...meta(`${id}-in`, offset, 12),
      accountId: to,
      categoryId: null,
      projectId: null,
      contactId: null,
      transferId,
      date: day(offset),
      payee: 'Transfer',
      notes,
      amount: Math.abs(amount),
      cleared: true,
    });
  };
  transfer('trf-tax', -15, 'acc-chequing', 'acc-savings', 100000, 'Monthly HST set-aside');
  transfer('trf-float', -30, 'acc-chequing', 'acc-cash', 30000, 'Counter float');

  /* ------------------------------------------------------------- estimates */

  const estimates = [];
  const estimateLines = [];
  const addEstimate = (spec) => {
    const built = makeEstimate(spec);
    estimates.push(built.estimate);
    estimateLines.push(...built.lines);
  };

  addEstimate({
    id: 'est-0001',
    number: 'EST-2026-0001',
    clientId: 'cli-harbor',
    issue: -5,
    expiry: 25,
    lines: [
      { description: 'Office PC — Ryzen 5 / 16GB / 1TB', qty: 4, price: 64900 },
      { description: 'On-site setup', qty: 4, price: 12000 },
    ],
    notes: 'Four-seat render station, including setup.',
  });

  addEstimate({
    id: 'est-0002',
    number: 'EST-2026-0002',
    clientId: 'cli-bakery',
    issue: -18,
    expiry: 12,
    status: 'accepted',
    lines: [
      { description: 'Network cabling — 4 drops', qty: 1, price: 98000 },
      { description: 'Access point installation', qty: 2, price: 24000 },
    ],
    notes: 'Accepted — booking for next week.',
  });

  addEstimate({
    id: 'est-0003',
    number: 'EST-2026-0003',
    clientId: 'cli-cedar',
    issue: 0,
    expiry: 30,
    status: 'draft',
    lines: [{ description: '27" IPS Monitor', qty: 2, price: 22900 }],
    notes: 'Optional second monitor per desk.',
  });

  /* ---------------------------------------------------------------- budgets */

  const month = day(0).slice(0, 7);
  const budgets = [
    ['cat-5000', 400000, false],
    ['cat-5100', 220000, false],
    ['cat-5200', 25000, false],
    ['cat-5300', 10000, false],
    ['cat-5400', 15000, true],
    ['cat-5500', 20000, true],
    ['cat-5600', 10000, false],
  ].map(([categoryId, amount, rollover], index) => ({
    ...meta(`budget-${index + 1}`, 0, 8),
    categoryId,
    month,
    amount,
    rollover,
  }));

  /* -------------------------------------------------------------- recurring */

  const recurring = [
    { ...meta('rec-rent', -60), accountId: 'acc-chequing', categoryId: 'cat-5100', projectId: null, payee: 'Halifax Properties', notes: 'Shop rent', amount: 220000, frequency: 'monthly', nextDate: firstOfNextMonth(), active: true },
    { ...meta('rec-internet', -60), accountId: 'acc-chequing', categoryId: 'cat-5300', projectId: null, payee: 'Eastlink Business Internet', notes: 'Fibre 300', amount: 9450, frequency: 'monthly', nextDate: firstOfNextMonth(), active: true },
    { ...meta('rec-insurance', -60), accountId: 'acc-chequing', categoryId: 'cat-5700', projectId: null, payee: 'Zensurance', notes: 'Shop liability', amount: 63000, frequency: 'quarterly', nextDate: firstOfNextMonth(), active: true },
    { ...meta('rec-accounting', -60), accountId: 'acc-chequing', categoryId: 'cat-5600', projectId: null, payee: 'Morgan Bookkeeping', notes: 'Monthly books', amount: 15000, frequency: 'monthly', nextDate: firstOfNextMonth(), active: true },
  ];

  /* --------------------------------------------------------------- plans */

  const plans = [
    { ...meta('plan-rent', -20), name: 'Shop rent', payee: 'Halifax Properties', categoryId: 'cat-5100', accountId: 'acc-chequing', amount: 220000, dueDate: day(-2), frequency: 'monthly', status: 'planned', lastPaidOn: null, notes: 'Next month\'s rent' },
    { ...meta('plan-insurance', -20), name: 'Shop insurance', payee: 'Zensurance', categoryId: 'cat-5700', accountId: 'acc-chequing', amount: 63000, dueDate: day(10), frequency: 'quarterly', status: 'planned', lastPaidOn: null, notes: 'Quarterly premium' },
    { ...meta('plan-laptop', -20), name: 'Replacement laptop', payee: 'Best Buy', categoryId: 'cat-5600', accountId: 'acc-chequing', amount: 180000, dueDate: day(45), frequency: 'once', status: 'planned', lastPaidOn: null, notes: 'When the old one dies' },
  ];

  /* ------------------------------------------------------- stock movements */

  // Till sales take stock out through the same movement log as everything else.
  const sale = (offset, productId, quantity, unitCost, invoiceId) => {
    movement(offset, productId, -quantity, 'sale', unitCost, invoiceId, `Invoice ${invoiceId}`);
  };
  sale(-3, 'prd-pc-gamer', 1, 67800, 'inv-0006');
  sale(-1, 'prd-pc-office', 1, 37900, 'inv-0007');
  sale(0, 'prd-hdmi-2m', 1, 400, 'inv-0008');
  sale(0, 'prd-fan-120', 1, 800, 'inv-0008');
  sale(0, 'prd-ram-16', 2, 4200, 'inv-0009');
  sale(0, 'prd-ssd-1tb', 1, 5200, 'inv-0009');
  // One of those RAM sticks came back on the credit note above.
  movement(
    0,
    'prd-ram-16',
    1,
    'return',
    4200,
    'inv-0009',
    'Part refund INV-2026-0009 · CN-2026-0001 — Customer returned one RAM stick',
  );

  const data = {
    accounts,
    categories,
    transactions,
    budgets,
    plans,
    recurring,
    clients,
    projects,
    estimates,
    estimateLines,
    bills,
    billLines,
    billPayments,
    purchaseOrders,
    invoices,
    invoiceLines,
    payments,
    products,
    stockMovements,
    recurringLines: [],
    purchaseOrderLines: [],
    attachments: [],
    staff: [],
    reconciliations: [],
  };

  return { identities, data };
}

/** Replace this browser's data with the demo company and return the load count. */
export async function loadDemoData() {
  const demo = buildDemo();

  await store.resetLocal();
  await state.load();

  // Identities live in localStorage rather than the sync tables.
  const demoIds = new Set(demo.identities.map((row) => row.id));
  const existing = getIdentities().map((row) => row.id);
  for (const identity of demo.identities) saveIdentity(identity);
  for (const id of existing) if (!demoIds.has(id)) removeIdentity(id);
  setActiveIdentityId(COMPANY_ID);

  const result = await restoreBackup({
    app: 'moneycraft',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: demo.data,
  });
  await state.load();
  return result;
}


// The scan workflow's shared services: a delivery receipt batch, the draft bill
// or paid receipt built from a scanned document, stock for a receipt, and the
// text parser that turns a PDF or order email into suggested lines. All pure, so
// the browser view and the checks exercise the same rows.

import * as purchasing from '../../../js/purchasing.js';
import { threeWayMatch } from '../../../js/purchasing.js';
import * as payments from '../../../js/payments.js';
import * as scandocs from '../../../js/scandocs.js';
import { contentText, extractPdfText } from '../../../js/pdftext.js';
import { crc32, fileFingerprint, findDuplicate, sameDocument } from '../../../js/fingerprint.js';

function world() {
  const po = {
    id: 'po-1',
    number: 'PO-1',
    clientId: 'vendor-1',
    projectId: 'project-1',
    issueDate: '2026-12-01',
    currency: 'USD',
    taxBp: 0,
    status: 'open',
  };
  const line = {
    id: 'pol-1',
    poId: 'po-1',
    productId: 'prod-1',
    description: 'Widget',
    quantity: 200,
    quantityReceived: 0,
    unitCost: 500,
    taxBp: null,
    position: 0,
  };
  return {
    po,
    line,
    products: [{ id: 'prod-1', name: 'Widget', trackStock: true, location: 'Main', cost: 400 }],
  };
}

const ORDER_TEXT = [
  'Acme Supply',
  'Invoice',
  'Invoice Number: INV-2044',
  'Invoice Date: November 3, 2026',
  'Due Date: December 3, 2026',
  'Bill To: Northline Studio',
  'Item Description Quantity Price Amount',
  'Widget 12 Pack',
  '$24.99',
  'Qty: 2',
  '1 of: Widget Pro, black',
  '$75.00',
  'Thank you for your order',
  'Subtotal $124.98',
  'Sales Tax $10.00',
  'Total $134.98',
  'Sold by: Acme Supply',
].join('\n');

const PRODUCTS = [
  { id: 'prod-widget', name: 'Widget', sku: 'WID-1', cost: 1000, trackStock: true },
  { id: 'prod-pro', name: 'Widget Pro', sku: 'WID-PRO', cost: 5000, trackStock: true },
];

function latin1Bytes(value) {
  return Uint8Array.from(Array.from(value, (char) => char.charCodeAt(0) & 0xff));
}

async function inflateBytes(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export default async function scanChecks(check) {
  let fixture = world();
  let plan = purchasing.receiveEntries(fixture.po, [fixture.line], [{ line: fixture.line, quantity: 100 }], {
    date: '2026-12-05',
    location: 'Main',
    products: fixture.products,
  });
  const movement = plan.entries.find((entry) => entry.entity === 'stockMovement')?.row;
  const lineRow = plan.entries.find((entry) => entry.entity === 'purchaseOrderLine')?.row;
  const productRow = plan.entries.find((entry) => entry.entity === 'product')?.row;
  const poRow = plan.entries.find((entry) => entry.entity === 'purchaseOrder')?.row;
  check(
    'scan: a delivery batch adds stock, a line count, an item cost and the PO status',
    plan.entries.length === 4 &&
      movement?.quantity === 100 &&
      movement?.refId === 'po-1' &&
      lineRow?.quantityReceived === 100 &&
      productRow?.cost === 500 &&
      poRow?.status === 'partial' &&
      plan.remaining === 100,
    JSON.stringify(plan),
  );
  check(
    'scan: a delivery note cannot receive more than is left',
    (() => {
      try {
        purchasing.receiveEntries(fixture.po, [fixture.line], [{ line: fixture.line, quantity: 201 }], {
          date: '2026-12-05',
          products: fixture.products,
        });
        return false;
      } catch (error) {
        return /only 200 left/i.test(error.message);
      }
    })(),
  );

  check(
    'scan: a cancelled PO refuses a delivery',
    (() => {
      const cancelled = { ...fixture.po, status: 'cancelled' };
      try {
        purchasing.receiveEntries(cancelled, [fixture.line], [{ line: fixture.line, quantity: 1 }], {
          date: '2026-12-05',
          products: fixture.products,
        });
        return false;
      } catch (error) {
        return /cancelled/i.test(error.message);
      }
    })(),
  );

  fixture = world();
  plan = purchasing.receiveEntries(fixture.po, [fixture.line], [{ line: fixture.line, quantity: 200 }], {
    date: '2026-12-05',
    products: fixture.products,
  });
  check(
    'scan: receiving the last unit closes the PO',
    plan.remaining === 0 &&
      plan.status === 'received' &&
      plan.entries.find((entry) => entry.entity === 'purchaseOrder')?.row.receivedDate === '2026-12-05',
    JSON.stringify(plan),
  );

  const existingBills = [
    { id: 'bill-open', clientId: 'vendor-1', number: ' INV-9 ', status: 'open' },
    { id: 'bill-void', clientId: 'vendor-1', number: 'INV-10', status: 'void' },
  ];
  check(
    'scan: a vendor invoice number can only be entered once',
    purchasing.duplicateBillFor(existingBills, { clientId: 'vendor-1', number: 'inv-9' })?.id ===
      'bill-open' &&
      purchasing.duplicateBillFor(existingBills, { clientId: 'vendor-2', number: 'INV-9' }) === null &&
      purchasing.duplicateBillFor(existingBills, {
        clientId: 'vendor-1',
        number: 'INV-9',
        exceptId: 'bill-open',
      }) === null &&
      purchasing.duplicateBillFor(existingBills, { clientId: 'vendor-1', number: 'INV-10' }) === null,
  );

  const bill = purchasing.scannedBillEntries({
    po: fixture.po,
    clientId: 'vendor-1',
    number: 'BILL-SCAN-1',
    issueDate: '2026-12-05',
    dueDate: '2026-12-31',
    currency: 'USD',
    taxBp: 500,
    issuerId: 'biz-1',
    lines: [
      { description: 'Widget', quantity: 200, unitPrice: 500, productId: 'prod-1', taxBp: null },
      { description: 'Freight', quantity: 100, unitPrice: 2500 },
    ],
  });
  check(
    'scan: a scanned invoice becomes a draft bill linked to the PO',
    bill.bill.status === 'draft' &&
      bill.bill.poId === 'po-1' &&
      bill.bill.taxBp === 500 &&
      bill.lines.length === 2 &&
      bill.entries.length === 3 &&
      bill.lines.every((line) => line.billId === bill.bill.id) &&
      bill.lines[0].unitPrice === 500,
    JSON.stringify({ bill: bill.bill, lines: bill.lines }),
  );
  check(
    'scan: an invoice with no lines is refused',
    (() => {
      try {
        purchasing.scannedBillEntries({ clientId: 'vendor-1', number: 'B-1', lines: [] });
        return false;
      } catch (error) {
        return /at least one line/i.test(error.message);
      }
    })(),
  );

  const match = threeWayMatch(
    { id: 'scan-bill' },
    [{ billId: 'scan-bill', description: 'Widget', quantity: 250, unitPrice: 500, productId: 'prod-1' }],
    fixture.po,
    [fixture.line],
  );
  check(
    'scan: the PO check flags an invoice above what was received and ordered',
    !match.ok &&
      match.rows[0].issues.includes('billed more than received') &&
      match.rows[0].issues.includes('billed more than ordered'),
    JSON.stringify(match),
  );

  /* --------------------------------------------------- a paid receipt */

  const receipt = purchasing.scannedBillEntries({
    status: 'open',
    clientId: 'vendor-1',
    number: 'RCPT-1',
    issueDate: '2026-12-05',
    currency: 'USD',
    taxBp: 800,
    lines: [{ description: 'Widget', quantity: 200, unitPrice: 500, productId: 'prod-1' }],
  });
  check(
    'scan: a receipt is an open bill, ready to be paid in the same session',
    receipt.bill.status === 'open' && receipt.bill.poId === null && receipt.lines.length === 1,
    JSON.stringify(receipt.bill),
  );

  const stockPlan = purchasing.receiptStockEntries({
    bill: { id: 'bill-1', number: 'BILL-1' },
    lines: [
      { productId: 'prod-1', quantity: 200, unitPrice: 450 },
      { productId: 'prod-1', quantity: 100, unitPrice: 450 },
      { productId: 'prod-service', quantity: 100, unitPrice: 900 },
      { description: 'Freight', quantity: 100, unitPrice: 2500 },
    ],
    products: [
      { id: 'prod-1', name: 'Widget', trackStock: true, location: 'Main', cost: 400 },
      { id: 'prod-service', name: 'Assembly', trackStock: false, location: 'Main', cost: 0 },
    ],
    date: '2026-12-05',
    location: 'Shelf B',
  });
  const stockMovement = stockPlan.find((entry) => entry.entity === 'stockMovement')?.row;
  const stockProduct = stockPlan.find((entry) => entry.entity === 'product')?.row;
  check(
    'scan: a receipt adds matched items to stock, summing repeated lines',
    stockPlan.length === 2 &&
      stockMovement?.quantity === 300 &&
      stockMovement?.unitCost === 450 &&
      stockMovement?.location === 'Shelf B' &&
      stockMovement?.refId === 'bill-1' &&
      stockMovement?.reason === 'purchase' &&
      stockProduct?.cost === 450,
    JSON.stringify(stockPlan),
  );
  check(
    'scan: unstocked and unmatched receipt lines leave no movement',
    purchasing.receiptStockEntries({
      lines: [
        { productId: 'prod-service', quantity: 100, unitPrice: 900 },
        { description: 'Delivery', quantity: 100, unitPrice: 2500 },
      ],
      products: [{ id: 'prod-service', name: 'Assembly', trackStock: false }],
    }).length === 0,
  );

  /* ------------------------------------------ stock that could not post */

  check(
    'scan: a delivery to a deleted item reports the stock it could not add',
    (() => {
      const gap = world();
      const gone = { ...gap.products[0], deleted: true };
      const gapPlan = purchasing.receiveEntries(
        gap.po,
        [gap.line],
        [{ line: gap.line, quantity: 100 }],
        { date: '2026-12-05', products: [gone] },
      );
      return (
        gapPlan.skippedStock.length === 1 &&
        gapPlan.skippedStock[0].productId === 'prod-1' &&
        gapPlan.skippedStock[0].description === 'Widget' &&
        !gapPlan.entries.some((entry) => entry.entity === 'stockMovement')
      );
    })(),
  );
  check(
    'scan: an unlinked line or a live item is not a skipped stock line',
    purchasing.stockGaps([{ description: 'Freight', quantity: 100 }], []).length === 0 &&
      purchasing.stockGaps([{ productId: 'prod-1', description: 'Widget' }], [
        { id: 'prod-1', name: 'Widget' },
      ]).length === 0 &&
      purchasing.stockGaps(
        [
          { productId: 'prod-1', description: 'Widget' },
          { productId: 'prod-1', description: 'Widget again' },
          { productId: 'prod-2', description: 'Gone' },
        ],
        [{ id: 'prod-1', name: 'Widget' }],
      ).length === 1,
  );

  /* ------------------------------------------ the same document twice */

  check('scan: the CRC-32 matches the standard check value', crc32(latin1Bytes('123456789')) === 'cbf43926');
  const abc = await fileFingerprint(new Blob([latin1Bytes('abc')]));
  check(
    'scan: a file fingerprint carries its size, CRC and SHA-256 when available',
    abc.size === 3 &&
      abc.crc32 === crc32(latin1Bytes('abc')) &&
      (abc.sha256 === null ||
        abc.sha256 === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'),
    JSON.stringify(abc),
  );
  const attached = { id: 'att-1', sha256: 'aa', crc32: '11111111', size: 10 };
  check(
    'scan: a duplicate scan is found by hash, or by CRC and size without one',
    findDuplicate([attached], { sha256: 'aa' })?.id === 'att-1' &&
      findDuplicate([{ ...attached, sha256: null }], { sha256: null, crc32: '11111111', size: 10 })
        ?.id === 'att-1' &&
      findDuplicate([{ ...attached, sha256: null }], { sha256: null, crc32: '11111111', size: 11 }) ===
        null &&
      findDuplicate([{ ...attached, deleted: true }], { sha256: 'aa' }) === null &&
      !sameDocument({ sha256: 'aa' }, { sha256: 'bb' }),
  );

  /* ----------------------------------- the total printed on the paper */

  check(
    'scan: a document total that disagrees with the lines is reported',
    scandocs.totalGap(13498, 12598) === -900 &&
      scandocs.totalGap(13498, 13499) === 0 &&
      scandocs.totalGap(13498, 13000) === -498 &&
      scandocs.totalGap(0, 5000) === 0 &&
      scandocs.totalGap(13498, undefined) === 0,
  );

  /* ---------------------------------------- receipt category and match */

  const book = (openingBalance = 500000) => {
    const bill = {
      id: 'bill-pay',
      number: 'BILL-9',
      clientId: 'vendor-1',
      projectId: null,
      currency: 'USD',
      taxBp: 0,
      status: 'open',
    };
    return {
      bill,
      data: {
        accounts: [{ id: 'acc-1', name: 'Chequing', currency: 'USD', openingBalance }],
        categories: [
          { id: 'cat-1', name: 'Shop supplies', kind: 'expense' },
          { id: 'cat-2', name: 'Sales', kind: 'income' },
        ],
        clients: [{ id: 'vendor-1', name: 'Acme Supply' }],
        transactions: [],
        billLines: [
          { billId: 'bill-pay', description: 'Widget', quantity: 100, unitPrice: 1000, deleted: false },
        ],
        billPayments: [],
        payments: [],
        bills: [bill],
      },
    };
  };

  const fresh = book();
  const freshPlan = payments.billPaymentEntries({
    bill: fresh.bill,
    data: fresh.data,
    amountCents: 1000,
    date: '2026-12-05',
    accountId: 'acc-1',
    method: 'card',
    categoryId: 'cat-1',
  });
  check(
    'scan: a receipt expense uses the category chosen on the form',
    freshPlan.entries.find((entry) => entry.entity === 'transaction')?.row.categoryId === 'cat-1' &&
      freshPlan.matched === false,
  );

  const linked = book(0);
  linked.data.transactions.push({
    id: 'tx-1',
    accountId: 'acc-1',
    amount: -1000,
    date: '2026-12-03',
    payee: 'ACME STORE',
    cleared: false,
    notes: 'CARD 1234',
    deleted: false,
  });
  const linkedPlan = payments.billPaymentEntries({
    bill: linked.bill,
    data: linked.data,
    amountCents: 1000,
    date: '2026-12-05',
    accountId: 'acc-1',
    method: 'card',
    categoryId: 'cat-1',
    transactionId: 'tx-1',
  });
  const linkedRow = linkedPlan.entries.find((entry) => entry.entity === 'transaction');
  check(
    'scan: matching a bank row links it, files its category and skips the funds check again',
    linkedPlan.entries.filter((entry) => entry.entity === 'transaction').length === 1 &&
      linkedRow?.type === 'update' &&
      linkedRow.row.id === 'tx-1' &&
      linkedRow.row.cleared === true &&
      linkedRow.row.categoryId === 'cat-1' &&
      linkedRow.row.notes.includes('CARD 1234') &&
      linkedRow.row.notes.includes('BILL-9') &&
      linkedPlan.payment.transactionId === 'tx-1' &&
      linkedPlan.remaining === 0 &&
      linkedPlan.matched === true,
    JSON.stringify(linkedPlan.entries),
  );
  check(
    'scan: a bank row for a different amount cannot be matched',
    (() => {
      try {
        payments.billPaymentEntries({
          bill: linked.bill,
          data: linked.data,
          amountCents: 900,
          date: '2026-12-05',
          accountId: 'acc-1',
          method: 'card',
          transactionId: 'tx-1',
        });
        return false;
      } catch (error) {
        return /not the .* this payment needs/i.test(error.message);
      }
    })(),
  );

  const bank = book().data;
  bank.transactions.push(
    { id: 'tx-ok', accountId: 'acc-1', amount: -1000, date: '2026-12-04', payee: 'ACME', deleted: false },
    { id: 'tx-other-account', accountId: 'acc-2', amount: -1000, date: '2026-12-04', deleted: false },
    { id: 'tx-used', accountId: 'acc-1', amount: -1000, date: '2026-12-04', deleted: false },
    { id: 'tx-old', accountId: 'acc-1', amount: -1000, date: '2026-11-01', deleted: false },
    { id: 'tx-income', accountId: 'acc-1', amount: 1000, date: '2026-12-04', deleted: false },
    { id: 'tx-gone', accountId: 'acc-1', amount: -1000, date: '2026-12-04', deleted: true },
  );
  bank.billPayments.push({ id: 'bp-x', billId: 'other', transactionId: 'tx-used', amount: 1000 });
  const candidates = payments.receiptMatchCandidates({
    data: bank,
    accountId: 'acc-1',
    amountCents: 1000,
    date: '2026-12-05',
  });
  check(
    'scan: bank rows offered for a receipt match amount, account and date, and are unused',
    candidates.length === 1 &&
      candidates[0].transaction.id === 'tx-ok' &&
      candidates[0].daysAway === 1,
    JSON.stringify(candidates.map((row) => row.transaction.id)),
  );

  /* ------------------------------------------------ text from a document */

  const parsed = scandocs.readDocument(ORDER_TEXT, {
    products: PRODUCTS,
    clients: [
      { id: 'acme', name: 'Acme Supply', kind: 'vendor' },
      { id: 'northline', name: 'Northline Studio', kind: 'customer' },
    ],
  });
  check(
    'scan: the text parser reads both line shapes and skips totals',
    parsed.lines.length === 2 &&
      parsed.lines[0].description === 'Widget 12 Pack' &&
      parsed.lines[0].quantity === 200 &&
      parsed.lines[0].unitPrice === 1250 &&
      parsed.lines[1].description === 'Widget Pro, black' &&
      parsed.lines[1].unitPrice === 7500,
    JSON.stringify(parsed.lines),
  );
  check(
    'scan: parsed lines are matched to inventory items by name',
    parsed.lines[0].productId === 'prod-widget' &&
      parsed.lines[0].match?.score >= 0.6 &&
      parsed.lines[1].productId === 'prod-pro' &&
      parsed.matched === 2,
    JSON.stringify(parsed.lines.map((line) => [line.description, line.productId, line.match?.score])),
  );
  check(
    'scan: the text also suggests the vendor, number and tax rate',
    parsed.vendorId === 'acme' &&
      parsed.number === 'INV-2044' &&
      parsed.issueDate === '2026-11-03' &&
      parsed.dueDate === '2026-12-03' &&
      parsed.taxPct === 8 &&
      parsed.subtotal === 12498 &&
      parsed.tax === 1000 &&
      parsed.total === 13498,
    JSON.stringify(parsed),
  );
  check(
    'scan: a line with a quantity after it keeps its line total',
    (() => {
      const rows = scandocs.parseItemLines('Widget Pro\n$50.00\nQty: 2');
      return rows.length === 1 && rows[0].quantity === 200 && rows[0].unitPrice === 2500;
    })(),
  );
  check(
    'scan: an SKU in the text links the line even when the name differs',
    (() => {
      const rows = scandocs.parseItemLines('WID-PRO spare unit  $50.00', { products: PRODUCTS });
      return rows.length === 1 && rows[0].productId === 'prod-pro';
    })(),
  );
  check(
    'scan: text with nothing to post parses to no lines',
    scandocs.parseItemLines('Thank you for your order\nWe hope to see you again').length === 0,
  );

  const packingText = [
    'Packing slip PO-1',
    '120mm Case Fan',
    'Qty: 10',
    '16GB DDR4-3200   4',
    'AMD Ryzen 5 5600',
    'Warranty card 1',
  ].join('\n');
  const targets = [
    { id: 'pol-fan', description: '120mm Case Fan', productId: 'prod-fan' },
    { id: 'pol-ram', description: '16GB DDR4-3200', productId: 'prod-ram' },
    { id: 'pol-cpu', description: 'AMD Ryzen 5 5600', productId: 'prod-cpu' },
    { id: 'pol-psu', description: '650W 80+ Bronze PSU', productId: 'prod-psu' },
  ];
  const quantityMatches = scandocs.matchQuantities(packingText, targets, {
    products: [
      { id: 'prod-fan', name: '120mm Case Fan' },
      { id: 'prod-ram', name: '16GB DDR4-3200' },
      { id: 'prod-cpu', name: 'AMD Ryzen 5 5600' },
      { id: 'prod-psu', name: '650W 80+ Bronze PSU' },
    ],
  });
  check(
    'scan: a packing slip fills the PO lines it mentions, and only those',
    quantityMatches.length === 2 &&
      quantityMatches.find((row) => row.id === 'pol-fan')?.quantity === 1000 &&
      quantityMatches.find((row) => row.id === 'pol-ram')?.quantity === 400 &&
      !quantityMatches.some((row) => row.id === 'pol-cpu' || row.id === 'pol-psu'),
    JSON.stringify(quantityMatches),
  );
  check(
    'scan: a trailing model number is not read as a packing-slip quantity',
    scandocs.parseQuantityLines('AMD Ryzen 5 5600\nQty: 2').length === 1 &&
      scandocs.parseQuantityLines('AMD Ryzen 5 5600\nQty: 2')[0].quantity === 200 &&
      scandocs.parseQuantityLines('AMD Ryzen 5 5600').length === 0,
  );

  check(
    'scan: a PDF content stream is read, including escaped and hex strings',
    (() => {
      const text = contentText(
        'BT /F1 12 Tf 72 720 Td (Invoice Number: INV-9) Tj 0 -14 Td (Widget \\(12 Pack\\)) Tj 0 -14 Td <576964676574> Tj ET',
      );
      return (
        text.includes('Invoice Number: INV-9') &&
        text.includes('Widget (12 Pack)') &&
        text.includes('Widget')
      );
    })(),
  );

  const plainPdf = latin1Bytes(
    '%PDF-1.4\n1 0 obj << /Length 120 >>\nstream\nBT /F1 12 Tf 72 720 Td (Order Number: 113-1234567-1234567) Tj 0 -14 Td (Widget 12 Pack) Tj 0 -14 Td (24.99) Tj ET\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
  );
  const plain = await extractPdfText(plainPdf);
  check(
    'scan: a plain PDF yields readable text',
    plain.text.includes('Order Number: 113-1234567-1234567') &&
      plain.text.includes('Widget 12 Pack') &&
      plain.text.includes('24.99'),
    JSON.stringify(plain),
  );

  const compressed = await inflateBytes(
    latin1Bytes('BT /F1 12 Tf 72 720 Td (Compressed invoice INV-77) Tj ET'),
  );
  const header = latin1Bytes(
    `%PDF-1.5\n1 0 obj << /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
  );
  const footer = latin1Bytes('\nendstream\nendobj\n%%EOF\n');
  const zipped = new Uint8Array(header.length + compressed.length + footer.length);
  zipped.set(header, 0);
  zipped.set(compressed, header.length);
  zipped.set(footer, header.length + compressed.length);
  const zippedText = await extractPdfText(zipped);
  check(
    'scan: a Flate-compressed PDF stream is inflated and read',
    zippedText.text.includes('Compressed invoice INV-77'),
    JSON.stringify(zippedText),
  );
  check(
    'scan: a PDF with no text layer says so instead of guessing',
    (await extractPdfText(latin1Bytes('%PDF-1.4\n1 0 obj << /Type /XObject >>\nstream\nÿØÿà\nendstream\n%%EOF\n')))
      .note.length > 0,
  );
  check(
    'scan: something that is not a PDF is refused',
    (await extractPdfText(latin1Bytes('just a text file'))).text === '',
  );
}

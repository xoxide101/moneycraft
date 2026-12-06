// Purchase-order maths, receiving status and the bridge to a vendor bill.
//
// A PO can still be header-only (the pre-lines format), so every helper falls
// back to its amount/description when no purchaseOrderLine rows exist. Money is
// integer cents and quantities are hundredths, the same as bills and invoices.

import { todayISO, uid } from './lib.js';

function lineValue(line) {
  return Math.round(((Number(line.quantity) || 0) * (Number(line.unitCost) || 0)) / 100);
}

/** Lines belonging to a PO, in display order. */
export function poLines(poId, purchaseOrderLines = []) {
  return purchaseOrderLines
    .filter((line) => line.poId === poId && !line.deleted)
    .sort((a, b) => (a.position || 0) - (b.position || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
}

export function remainingQuantity(line) {
  return Math.max(
    0,
    (Number(line.quantity) || 0) - (Number(line.quantityReceived) || 0),
  );
}

/** Subtotal, tax and total for a PO, with a legacy header amount fallback. */
export function poTotals(po, purchaseOrderLines = []) {
  const lines = poLines(po.id, purchaseOrderLines);
  if (!lines.length) {
    const subtotal = Math.max(0, Number(po.amount) || 0);
    const tax = Math.round((subtotal * (Number(po.taxBp) || 0)) / 10000);
    return {
      subtotal,
      tax,
      total: subtotal + tax,
      lines,
      legacy: true,
      receivedCost: po.status === 'received' ? subtotal + tax : 0,
    };
  }

  let subtotal = 0;
  let tax = 0;
  let receivedCost = 0;
  for (const line of lines) {
    const value = lineValue(line);
    subtotal += value;
    const rate = Number(line.taxBp ?? po.taxBp) || 0;
    tax += Math.round((value * rate) / 10000);
    if (Number(line.quantityReceived) > 0) {
      const receivedValue = Math.round(
        ((Number(line.quantityReceived) || 0) * (Number(line.unitCost) || 0)) / 100,
      );
      receivedCost += receivedValue + Math.round((receivedValue * rate) / 10000);
    }
  }
  return { subtotal, tax, total: subtotal + tax, lines, legacy: false, receivedCost };
}

/** Display state. Received quantities win over a manually stored status. */
export function poState(po, purchaseOrderLines = []) {
  if (po.status === 'cancelled') return { key: 'cancelled', label: 'Cancelled', tone: 'muted' };
  const lines = poLines(po.id, purchaseOrderLines);
  if (!lines.length) {
    return po.status === 'received'
      ? { key: 'received', label: 'Received', tone: 'ok' }
      : { key: 'open', label: 'Open', tone: 'info' };
  }
  const remaining = lines.reduce((total, line) => total + remainingQuantity(line), 0);
  const received = lines.some((line) => Number(line.quantityReceived) > 0);
  if (remaining === 0) return { key: 'received', label: 'Received', tone: 'ok' };
  if (received) return { key: 'partial', label: 'Part received', tone: 'warn' };
  return { key: 'open', label: 'Open', tone: 'info' };
}

/** A line can be keyed by product, otherwise by its normalised description. */
function lineKey(line) {
  return line.productId
    ? `p:${line.productId}`
    : `d:${String(line.description || '').trim().toLowerCase()}`;
}

/**
 * Ordered vs received vs billed. The match is a review aid: a difference is
 * flagged on the bill, never used to block payment or posting.
 */
export function threeWayMatch(bill, billLines, po, purchaseOrderLines) {
  const ordered = poLines(po.id, purchaseOrderLines);
  const billed = billLines.filter((line) => line.billId === bill.id && !line.deleted);
  const billGroups = new Map();
  for (const line of billed) {
    const key = lineKey(line);
    const entry = billGroups.get(key) || { quantity: 0, value: 0, description: line.description };
    entry.quantity += Number(line.quantity) || 0;
    entry.value += Math.round(
      ((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) / 100,
    );
    billGroups.set(key, entry);
  }

  const rows = ordered.map((line) => {
    const key = lineKey(line);
    const group = billGroups.get(key) || { quantity: 0, value: 0, description: line.description };
    billGroups.delete(key);
    const orderedQuantity = Number(line.quantity) || 0;
    const receivedQuantity = Number(line.quantityReceived) || 0;
    const billedQuantity = group.quantity;
    const orderedCost = Number(line.unitCost) || 0;
    const billedCost = billedQuantity ? Math.round((group.value * 100) / billedQuantity) : 0;
    const priceDifference = ((billedCost - orderedCost) * Math.min(billedQuantity, orderedQuantity)) / 100;
    const issues = [];
    if (billedQuantity > receivedQuantity) issues.push('billed more than received');
    if (billedQuantity > orderedQuantity) issues.push('billed more than ordered');
    if (billedQuantity && billedCost !== orderedCost) issues.push('price differs');
    return {
      key,
      description: line.description || '',
      ordered: orderedQuantity,
      received: receivedQuantity,
      billed: billedQuantity,
      orderedCost,
      billedCost,
      priceDifference: Math.round(priceDifference) || 0,
      issues,
    };
  });

  // A bill line with no PO line is still visible; it is the easiest place for a
  // vendor to add an unexpected charge.
  for (const [key, group] of billGroups) {
    const billedCost = group.quantity ? Math.round((group.value * 100) / group.quantity) : 0;
    rows.push({
      key,
      description: group.description || 'Not on the PO',
      ordered: 0,
      received: 0,
      billed: group.quantity,
      orderedCost: 0,
      billedCost,
      priceDifference: group.value,
      issues: ['not on the PO'],
    });
  }

  const orderedTotal = rows.reduce((total, row) => total + row.ordered, 0);
  const receivedTotal = rows.reduce((total, row) => total + row.received, 0);
  const billedTotal = rows.reduce((total, row) => total + row.billed, 0);
  const priceDifference = rows.reduce((total, row) => total + row.priceDifference, 0);
  return {
    rows,
    totals: { ordered: orderedTotal, received: receivedTotal, billed: billedTotal, priceDifference },
    ok: rows.every((row) => row.issues.length === 0),
  };
}

/** A bill draft that copies every PO line, not just the approved amount. */
export function billDraftFromPo(
  po,
  purchaseOrderLines,
  {
    number,
    issueDate = todayISO(),
    dueDate = issueDate,
    issuerId = '',
    products = [],
  } = {},
) {
  const lines = poLines(po.id, purchaseOrderLines);
  const copied = lines.length
    ? lines.map((line, index) => {
        const product = line.productId
          ? products.find((row) => row.id === line.productId && !row.deleted)
          : null;
        return {
          id: uid(),
          description: line.description || `PO ${po.number}`,
          quantity: Number(line.quantity) || 0,
          unitPrice: Number(line.unitCost) || 0,
          productId: line.productId || null,
          categoryId: product?.expenseCategoryId || null,
          taxBp: line.taxBp ?? po.taxBp ?? null,
          position: index,
          isNew: true,
        };
      })
    : [
        {
          id: uid(),
          description: po.description || `PO ${po.number}`,
          quantity: 100,
          unitPrice: Number(po.amount) || 0,
          productId: null,
          position: 0,
          isNew: true,
        },
      ];

  return {
    isNew: true,
    id: uid(),
    number,
    clientId: po.clientId || '',
    projectId: po.projectId || '',
    issueDate,
    dueDate,
    currency: po.currency || 'USD',
    taxBp: Number(po.taxBp) || 0,
    status: 'draft',
    issuerId,
    poId: po.id,
    notes: `Against ${po.number}`,
    rev: 0,
    createdAt: new Date().toISOString(),
    lines: copied,
    removedLineIds: [],
  };
}

/**
 * Posting lines whose inventory item is gone. A deleted item cannot receive
 * stock, so the caller must say so instead of letting a PO close as if it had.
 * A line with no item link is a service or a one-off; that is not a gap.
 */
export function stockGaps(lines = [], products = []) {
  const live = new Set(
    (products || []).filter((item) => item && !item.deleted).map((item) => item.id),
  );
  const seen = new Set();
  const gaps = [];
  for (const line of lines || []) {
    if (!line || !line.productId || seen.has(line.productId)) continue;
    if (live.has(line.productId)) continue;
    seen.add(line.productId);
    gaps.push({ productId: line.productId, description: line.description || 'Item' });
  }
  return gaps;
}

/**
 * The rows for a receipt against a PO. Stock movements, line counters, item
 * costs and the PO status are one batch, so a partial failure cannot leave a
 * delivery half-posted. Used by the Bills receiving form and the scan inbox.
 * `skippedStock` names the lines that could not reach inventory because their
 * item was deleted or is missing, so the caller can report it honestly.
 */
export function receiveEntries(po, lines, posting, { date, location = 'Main', products = [] } = {}) {
  const rows = (posting || [])
    .map((row) => ({
      line: row.line,
      quantity: Math.max(0, Math.round(Number(row.quantity) || 0)),
    }))
    .filter((row) => row.quantity > 0);
  if (!rows.length) throw new Error('Enter at least one quantity being received.');
  if (!po) throw new Error('Choose the purchase order this delivery belongs to.');
  if (po.status === 'cancelled') throw new Error(`${po.number || 'That purchase order'} is cancelled.`);
  const foreign = rows.find((row) => row.line.poId !== po.id);
  if (foreign) throw new Error('A delivery line does not belong to this purchase order.');

  const tooMuch = rows.find((row) => row.quantity > remainingQuantity(row.line));
  if (tooMuch) {
    throw new Error(
      `${tooMuch.line.description || 'A line'} has only ${remainingQuantity(tooMuch.line)} left to receive.`,
    );
  }

  const now = new Date().toISOString();
  const entries = [];
  const received = new Map();

  for (const row of rows) {
    const product = row.line.productId
      ? products.find((item) => item.id === row.line.productId && !item.deleted)
      : null;
    const unitCost = Math.max(0, Number(row.line.unitCost) || 0);
    if (product && product.trackStock !== false) {
      entries.push({
        entity: 'stockMovement',
        type: 'create',
        row: {
          id: uid(),
          productId: product.id,
          quantity: row.quantity,
          reason: 'purchase',
          unitCost,
          refId: po.id,
          location: location || product.location || 'Main',
          date,
          notes: `Received against ${po.number}`,
          rev: 0,
          createdAt: now,
        },
      });
    }

    received.set(row.line.id, (Number(row.line.quantityReceived) || 0) + row.quantity);
    entries.push({
      entity: 'purchaseOrderLine',
      type: 'update',
      row: { ...row.line, quantityReceived: received.get(row.line.id) },
    });

    if (product && unitCost > 0) {
      entries.push({ entity: 'product', type: 'update', row: { ...product, cost: unitCost } });
    }
  }

  const remaining = lines.reduce(
    (total, line) =>
      total +
      remainingQuantity({ ...line, quantityReceived: received.get(line.id) ?? line.quantityReceived }),
    0,
  );
  const status = remaining === 0 ? 'received' : 'partial';
  entries.push({
    entity: 'purchaseOrder',
    type: 'update',
    row: {
      ...po,
      status,
      receivedDate: remaining === 0 ? date : po.receivedDate || null,
    },
  });

  return {
    entries,
    remaining,
    status,
    received: rows.length,
    skippedStock: stockGaps(
      rows.map((row) => row.line),
      products,
    ),
  };
}

/**
 * Stock for a receipt that was bought outright, with no purchase order: one
 * movement per stocked item, repeated lines summed so an item row is updated
 * once. Matched, stocked items only; an untracked line leaves no movement.
 */
export function receiptStockEntries({
  bill = null,
  lines = [],
  products = [],
  date = todayISO(),
  location = 'Main',
} = {}) {
  const byProduct = new Map();
  for (const line of lines) {
    const product = line.productId
      ? products.find((item) => item.id === line.productId && !item.deleted)
      : null;
    if (!product || product.trackStock === false) continue;
    const quantity = Math.max(0, Math.round(Number(line.quantity) || 0));
    if (!quantity) continue;
    const unitCost = Math.max(0, Math.round(Number(line.unitPrice) || 0));
    const entry = byProduct.get(product.id) || { product, quantity: 0, unitCost: 0 };
    entry.quantity += quantity;
    if (unitCost > 0) entry.unitCost = unitCost;
    byProduct.set(product.id, entry);
  }

  const now = new Date().toISOString();
  const entries = [];
  for (const { product, quantity, unitCost } of byProduct.values()) {
    entries.push({
      entity: 'stockMovement',
      type: 'create',
      row: {
        id: uid(),
        productId: product.id,
        quantity,
        reason: 'purchase',
        unitCost,
        refId: bill?.id || '',
        location: location || product.location || 'Main',
        date,
        notes: `Bought on receipt${bill?.number ? ` ${bill.number}` : ''}`,
        rev: 0,
        createdAt: now,
      },
    });
    if (unitCost > 0) {
      entries.push({ entity: 'product', type: 'update', row: { ...product, cost: unitCost } });
    }
  }
  return entries;
}

/**
 * The same vendor invoice number should only be entered once. Voided bills do
 * not count, so a cancelled invoice can be re-entered from a fresh scan.
 */
export function duplicateBillFor(bills, { clientId, number, exceptId = null } = {}) {
  const wanted = String(number || '').trim().toLowerCase();
  if (!wanted) return null;
  return (
    (bills || []).find(
      (row) =>
        !row.deleted &&
        !row.creditOf &&
        row.status !== 'void' &&
        row.id !== exceptId &&
        row.clientId === clientId &&
        String(row.number || '').trim().toLowerCase() === wanted,
    ) || null
  );
}

/**
 * A draft bill from a scanned invoice. The caller supplies the confirmed lines;
 * this only normalises them and builds the bill and its lines as one batch.
 */
export function scannedBillEntries({
  po = null,
  clientId,
  projectId = null,
  number,
  issueDate = todayISO(),
  dueDate = issueDate,
  currency = 'USD',
  taxBp = 0,
  issuerId = '',
  lines = [],
  products = [],
  notes = '',
  status = 'draft',
}) {
  const clean = lines
    .filter((line) => String(line.description || '').trim())
    .map((line, index) => {
      const product = line.productId
        ? products.find((row) => row.id === line.productId && !row.deleted)
        : null;
      return {
        description: String(line.description).trim(),
        quantity: Math.max(0, Math.round(Number(line.quantity) || 0)),
        unitPrice: Math.max(0, Math.round(Number(line.unitPrice) || 0)),
        productId: line.productId || null,
        // A matched item carries its own expense account, so the eventual
        // payment splits over the right ledgers instead of the first expense.
        categoryId: line.categoryId || product?.expenseCategoryId || null,
        taxBp: line.taxBp ?? null,
        position: index,
      };
    });
  if (!clean.length) throw new Error('Add at least one line from the scanned invoice.');
  if (clean.some((line) => !line.quantity)) throw new Error('Every line needs a quantity above zero.');

  const id = uid();
  const createdAt = new Date().toISOString();
  const bill = {
    id,
    number,
    clientId,
    projectId: projectId || null,
    issueDate,
    dueDate: dueDate || null,
    currency: currency || 'USD',
    taxBp: Math.max(0, Math.round(Number(taxBp) || 0)),
    discountType: '',
    discountValue: 0,
    status,
    issuerId: issuerId || '',
    poId: po?.id || null,
    notes: notes || (po ? `Scanned invoice against ${po.number}` : 'Scanned invoice'),
    rev: 0,
    createdAt,
  };
  const billLines = clean.map((line) => ({
    id: uid(),
    billId: id,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    productId: line.productId,
    categoryId: line.categoryId || null,
    taxBp: line.taxBp,
    taxJurisdiction: '',
    position: line.position,
    rev: 0,
    createdAt,
  }));

  return {
    bill,
    lines: billLines,
    entries: [
      { entity: 'bill', type: 'create', row: bill },
      ...billLines.map((line) => ({ entity: 'billLine', type: 'create', row: line })),
    ],
  };
}

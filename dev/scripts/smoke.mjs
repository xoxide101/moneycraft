// Exercises the API and sync protocol against a running server.
//   npm start            (in another terminal)
//   node scripts/smoke.mjs

const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
const results = [];
const uuid = () => crypto.randomUUID();

async function call(method, path, body, headers) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(headers || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition) });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${condition ? '' : ` — ${detail}`}`);
}

const health = await call('GET', '/api/health');
check('health reports a live database', health.status === 200 && health.data?.ok, JSON.stringify(health.data));

const clientId = uuid();
const projectId = uuid();
const invoiceId = uuid();
const lineId = uuid();
const paymentId = uuid();

const first = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'client', type: 'create', entityId: clientId, payload: { name: 'Acme Ltd', email: 'billing@acme.test' } },
    { opId: uuid(), entity: 'project', type: 'create', entityId: projectId, payload: { name: 'Website rebuild', clientId, status: 'active', budget: 250000 } },
    { opId: uuid(), entity: 'invoice', type: 'create', entityId: invoiceId, payload: { number: 'INV-SMOKE-1', clientId, projectId, issueDate: '2026-12-01', dueDate: '2026-12-31', currency: 'USD', taxBp: 1300, status: 'sent' } },
    { opId: uuid(), entity: 'invoiceLine', type: 'create', entityId: lineId, payload: { invoiceId, description: 'Design', quantity: 150, unitPrice: 2000, position: 0 } },
    { opId: uuid(), entity: 'payment', type: 'create', entityId: paymentId, payload: { invoiceId, projectId, date: '2026-12-02', amount: 1000, method: 'transfer' } },
  ],
});
check('five entities accepted', first.status === 200 && first.data?.applied?.every((entry) => entry.ok), JSON.stringify(first.data?.applied));

const changes = first.data?.changes || {};
check('client pulled', changes.client?.some((row) => row.id === clientId && row.name === 'Acme Ltd'), JSON.stringify(changes.client?.[0]));
const line = changes.invoiceLine?.find((row) => row.id === lineId);
check('line quantity in hundredths survives', line?.quantity === 150, JSON.stringify(line));
const invoice = changes.invoice?.find((row) => row.id === invoiceId);
check('invoice tax basis points survive', invoice?.taxBp === 1300, JSON.stringify(invoice));
const payment = changes.payment?.find((row) => row.id === paymentId);
check('payment amount in cents survives', payment?.amount === 1000, JSON.stringify(payment));

const rev = first.data?.rev || 0;
const quiet = await call('POST', '/api/sync', { since: rev, ops: [] });
check(
  'second pull is empty',
  quiet.data?.changes && Object.values(quiet.data.changes).every((rows) => rows.length === 0),
  JSON.stringify(quiet.data?.changes),
);
check('cursor does not move without changes', quiet.data?.rev === rev, `${quiet.data?.rev} vs ${rev}`);

const updated = await call('POST', '/api/sync', {
  since: rev,
  ops: [{ opId: uuid(), entity: 'invoiceLine', type: 'update', entityId: lineId, payload: { quantity: 200 } }],
});
const updatedLine = updated.data?.changes?.invoiceLine?.find((row) => row.id === lineId);
check('partial update keeps other fields', updatedLine?.quantity === 200 && updatedLine?.description === 'Design', JSON.stringify(updatedLine));

const bad = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'account', type: 'create', entityId: uuid(), payload: { name: 'Crypto', type: 'bitcoin' } },
    { opId: uuid(), entity: 'nonsense', type: 'create', entityId: uuid(), payload: {} },
    { opId: uuid(), entity: 'invoice', type: 'create', entityId: 'not-a-uuid', payload: {} },
  ],
});
check('invalid operations are rejected individually', bad.data?.applied?.filter((entry) => !entry.ok).length === 3, JSON.stringify(bad.data?.applied));

await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'payment', type: 'delete', entityId: paymentId, payload: {} }],
});
const afterDelete = await call('POST', '/api/sync', { since: 0, ops: [] });
const tombstone = afterDelete.data?.changes?.payment?.find((row) => row.id === paymentId);
check('delete becomes a pullable tombstone', tombstone?.deleted === true, JSON.stringify(tombstone));

const listed = await call('GET', '/api/payments');
check('REST list hides tombstones', listed.status === 200 && !(listed.data?.payments || []).some((row) => row.id === paymentId));
check('REST invoices endpoint responds', (await call('GET', '/api/invoices')).status === 200);

// A POS sale writes its header first and its lines after, so the contact's credit
// limit has to be enforced on the line inserts, including the line arriving now
// rather than only the lines already stored.
const limitClientId = uuid();
const limitInvoiceId = uuid();
const withinLineId = uuid();
const overLineId = uuid();

const limitHeader = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'client', type: 'create', entityId: limitClientId, payload: { name: 'Limit Co', creditLimit: 10000 } },
    { opId: uuid(), entity: 'invoice', type: 'create', entityId: limitInvoiceId, payload: { number: `POS-SMOKE-${Date.now()}`, clientId: limitClientId, issueDate: '2026-12-01', dueDate: '2026-12-01', currency: 'USD', taxBp: 0, status: 'sent', channel: 'pos' } },
  ],
});
check('a POS sale writes its header before its lines', limitHeader.data?.applied?.every((entry) => entry.ok), JSON.stringify(limitHeader.data?.applied));

const withinLimit = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'invoiceLine', type: 'create', entityId: withinLineId, payload: { invoiceId: limitInvoiceId, description: 'Within limit', quantity: 100, unitPrice: 6000, position: 0 } }],
});
check('a POS line inside the credit limit is accepted', withinLimit.data?.applied?.[0]?.ok === true, JSON.stringify(withinLimit.data?.applied));

const overLimit = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'invoiceLine', type: 'create', entityId: overLineId, payload: { invoiceId: limitInvoiceId, description: 'Over limit', quantity: 100, unitPrice: 6000, position: 1 } }],
});
check(
  'a second POS line over the credit limit is refused',
  overLimit.data?.applied?.[0]?.ok === false && /credit limit/.test(overLimit.data?.applied?.[0]?.error || ''),
  JSON.stringify(overLimit.data?.applied),
);

const limitLines = await call('GET', '/api/invoice-lines');
check(
  'the refused POS line is not stored',
  (limitLines.data?.invoiceLine || []).filter((row) => row.invoiceId === limitInvoiceId).length === 1,
  JSON.stringify((limitLines.data?.invoiceLine || []).filter((row) => row.invoiceId === limitInvoiceId)),
);

// The same limit on the payable side: a bill's header arrives before its lines,
// so the supplier limit is enforced when each line is inserted.
const vendorId = uuid();
const billId = uuid();

const vendorHeader = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'client', type: 'create', entityId: vendorId, payload: { name: 'Parts Ltd', kind: 'vendor', creditLimit: 10000 } },
    { opId: uuid(), entity: 'bill', type: 'create', entityId: billId, payload: { number: `BILL-SMOKE-${Date.now()}`, clientId: vendorId, issueDate: '2026-12-01', dueDate: '2026-12-31', currency: 'USD', taxBp: 0, status: 'open' } },
  ],
});
check('an open bill is written before its lines', vendorHeader.data?.applied?.every((entry) => entry.ok), JSON.stringify(vendorHeader.data?.applied));

const billWithin = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId, description: 'Bolts', quantity: 100, unitPrice: 6000, position: 0 } }],
});
check('a bill line inside the supplier limit is accepted', billWithin.data?.applied?.[0]?.ok === true, JSON.stringify(billWithin.data?.applied));

const billOver = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId, description: 'More bolts', quantity: 100, unitPrice: 5000, position: 1 } }],
});
check(
  'a bill line over the supplier limit is refused',
  billOver.data?.applied?.[0]?.ok === false && /credit limit/.test(billOver.data?.applied?.[0]?.error || ''),
  JSON.stringify(billOver.data?.applied),
);

// A bill that claims to be paid but has no payment rows must not hold lines for
// free: the supplier limit counts it as open.
const paidVendorId = uuid();
const paidBillId = uuid();
const paidHeader = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'client', type: 'create', entityId: paidVendorId, payload: { name: 'Paid Parts Ltd', kind: 'vendor', creditLimit: 10000 } },
    { opId: uuid(), entity: 'bill', type: 'create', entityId: paidBillId, payload: { number: `BILL-PAID-${Date.now()}`, clientId: paidVendorId, issueDate: '2026-12-01', currency: 'USD', taxBp: 0, status: 'paid' } },
  ],
});
check('a bill that claims to be paid is still created', paidHeader.data?.applied?.every((entry) => entry.ok), JSON.stringify(paidHeader.data?.applied));
const paidFill = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId: paidBillId, description: 'Stock', quantity: 100, unitPrice: 9000, position: 0 } }],
});
check('a paid-looking bill still counts against the limit', paidFill.data?.applied?.[0]?.ok === true, JSON.stringify(paidFill.data?.applied));
const paidOver = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId: paidBillId, description: 'More stock', quantity: 100, unitPrice: 1500, position: 1 } }],
});
check(
  'a paid-looking bill cannot hide lines from the limit',
  paidOver.data?.applied?.[0]?.ok === false && /credit limit/.test(paidOver.data?.applied?.[0]?.error || ''),
  JSON.stringify(paidOver.data?.applied),
);

// A contact that is both customer and vendor has one limit, so what is owed to
// them on the payable side counts as well. Before this, only their invoices
// counted and a bill could pass any size.
const bothId = uuid();
const bothBillId = uuid();
const bothHeader = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'client', type: 'create', entityId: bothId, payload: { name: 'Both Co', kind: 'both', creditLimit: 10000 } },
    { opId: uuid(), entity: 'bill', type: 'create', entityId: bothBillId, payload: { number: `BILL-BOTH-${Date.now()}`, clientId: bothId, issueDate: '2026-12-01', currency: 'USD', taxBp: 0, status: 'open' } },
  ],
});
check('a both-kind contact takes an open bill', bothHeader.data?.applied?.every((entry) => entry.ok), JSON.stringify(bothHeader.data?.applied));
const bothWithin = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId: bothBillId, description: 'Fittings', quantity: 100, unitPrice: 6000, position: 0 } }],
});
check('a both-kind bill line inside the limit is accepted', bothWithin.data?.applied?.[0]?.ok === true, JSON.stringify(bothWithin.data?.applied));
const bothOver = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId: bothBillId, description: 'More fittings', quantity: 100, unitPrice: 5000, position: 1 } }],
});
check(
  'a both-kind bill line over the limit is refused',
  bothOver.data?.applied?.[0]?.ok === false && /credit limit/.test(bothOver.data?.applied?.[0]?.error || ''),
  JSON.stringify(bothOver.data?.applied),
);

// A cheque payment against a credit-limited vendor re-checks the supplier's
// book. Bill lines have no taxable flag, so the shared tax query must not ask
// bill_lines for that column; before this every such payment was refused with
// an "Unknown column 'taxable'" SQL error.
const payVendorId = uuid();
const payBillId = uuid();
const payId = uuid();
const payHeader = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'client', type: 'create', entityId: payVendorId, payload: { name: 'Cheque Vendor Ltd', kind: 'vendor', creditLimit: 50000 } },
    { opId: uuid(), entity: 'bill', type: 'create', entityId: payBillId, payload: { number: `BILL-PAY-${Date.now()}`, clientId: payVendorId, issueDate: '2026-12-01', currency: 'USD', taxBp: 0, status: 'open' } },
  ],
});
check('a credit-limited vendor takes its bill', payHeader.data?.applied?.every((entry) => entry.ok), JSON.stringify(payHeader.data?.applied));
const payLine = await call('POST', '/api/sync', {
  since: 0,
  ops: [{ opId: uuid(), entity: 'billLine', type: 'create', entityId: uuid(), payload: { billId: payBillId, description: 'Stock', quantity: 100, unitPrice: 2000, position: 0 } }],
});
check('the bill line is accepted', payLine.data?.applied?.[0]?.ok === true, JSON.stringify(payLine.data?.applied));
const paySync = await call('POST', '/api/sync', {
  since: 0,
  ops: [
    { opId: uuid(), entity: 'bill', type: 'update', entityId: payBillId, payload: { status: 'paid', paidDate: '2026-12-05' } },
    { opId: uuid(), entity: 'billPayment', type: 'create', entityId: payId, payload: { billId: payBillId, date: '2026-12-05', amount: 2000, method: 'cheque', checkNumber: '7788', transactionId: uuid() } },
  ],
});
check(
  'a cheque payment on a credit-limited bill syncs',
  paySync.data?.applied?.every((entry) => entry.ok),
  JSON.stringify(paySync.data?.applied),
);
const payPull = await call('POST', '/api/sync', { since: 0, ops: [] });
const storedCheque = payPull.data?.changes?.billPayment?.find((row) => row.id === payId);
check(
  'the payment method and cheque number reach the server',
  storedCheque?.method === 'cheque' && storedCheque?.checkNumber === '7788',
  JSON.stringify(storedCheque),
);

// The server audit trail records who wrote a row and what the fields were
// before and after, and the Office viewer filters, searches and pages it.
const auditActor = `Smoke ${Date.now()}`;
const auditClientId = uuid();
const auditCreate = await call(
  'POST',
  '/api/sync',
  {
    since: 0,
    ops: [{ opId: uuid(), entity: 'client', type: 'create', entityId: auditClientId, payload: { name: 'Audit Co', email: 'audit@acme.test' } }],
  },
  { 'x-moneycraft-actor': auditActor },
);
check('a write with a staff name is accepted', auditCreate.data?.applied?.[0]?.ok === true, JSON.stringify(auditCreate.data?.applied));

await call(
  'POST',
  '/api/sync',
  {
    since: 0,
    ops: [{ opId: uuid(), entity: 'client', type: 'update', entityId: auditClientId, payload: { name: 'Audit Co Ltd' } }],
  },
  { 'x-moneycraft-actor': auditActor },
);

const auditLog = await call(
  'GET',
  `/api/audit?actor=${encodeURIComponent(auditActor)}&limit=50&facets=1`,
);
check(
  'the audit log filters by staff',
  auditLog.status === 200 &&
    auditLog.data?.audit?.length === 2 &&
    auditLog.data.audit.every((row) => row.actor === auditActor),
  JSON.stringify(auditLog.data?.audit),
);
check(
  'audit facets list the staff name',
  (auditLog.data?.facets?.actors || []).some((row) => row.value === auditActor),
  JSON.stringify(auditLog.data?.facets),
);
const auditCreated = auditLog.data?.audit?.find((row) => row.action === 'create');
check(
  'an audit entry keeps the created fields',
  auditCreated?.detail?.name?.after === 'Audit Co',
  JSON.stringify(auditCreated?.detail),
);
const auditUpdated = auditLog.data?.audit?.find((row) => row.action === 'update');
check(
  'an audit entry diffs before and after',
  auditUpdated?.detail?.name?.before === 'Audit Co' &&
    auditUpdated?.detail?.name?.after === 'Audit Co Ltd' &&
    !('email' in auditUpdated.detail),
  JSON.stringify(auditUpdated?.detail),
);

const auditSearch = await call(
  'GET',
  `/api/audit?actor=${encodeURIComponent(auditActor)}&q=Audit%20Co&limit=1`,
);
check(
  'audit search matches the reference',
  auditSearch.data?.audit?.length === 1 &&
    auditSearch.data?.total === 2 &&
    auditSearch.data?.more === true,
  JSON.stringify(auditSearch.data),
);
const auditOlder = await call(
  'GET',
  `/api/audit?actor=${encodeURIComponent(auditActor)}&limit=1&before=${auditSearch.data?.nextBefore}`,
);
check(
  'audit paging continues before the cursor',
  auditOlder.data?.audit?.length === 1 && auditOlder.data.audit[0].id < auditSearch.data.audit[0].id,
  JSON.stringify(auditOlder.data?.audit),
);

await call(
  'POST',
  '/api/sync',
  { since: 0, ops: [{ opId: uuid(), entity: 'client', type: 'delete', entityId: auditClientId, payload: {} }] },
  { 'x-moneycraft-actor': auditActor },
);
const auditDeleted = await call(
  'GET',
  `/api/audit?actor=${encodeURIComponent(auditActor)}&action=delete`,
);
check(
  'an audit entry keeps what a delete removed',
  auditDeleted.data?.audit?.[0]?.detail?.name?.before === 'Audit Co Ltd',
  JSON.stringify(auditDeleted.data?.audit?.[0]),
);

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

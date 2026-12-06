// Billing checks: credit exposure for a contact that is both customer and
// vendor, the shared pre-check, and the bill payment's cheque fields.

import * as model from '../../../js/model.js';
import { ENTITIES } from '../../server/entities.js';
import { ADDED_COLUMNS } from '../../server/db.js';

export default function (check) {
  // One contact, one open invoice and one open bill, both live.
  const book = {
    invoices: [{ id: 'inv-1', clientId: 'both-1', status: 'sent', issueDate: '2026-01-01', taxBp: 0 }],
    invoiceLines: [{ id: 'il-1', invoiceId: 'inv-1', quantity: 100, unitPrice: 2000 }],
    payments: [],
    bills: [{ id: 'bill-1', clientId: 'both-1', status: 'open', issueDate: '2026-01-02', taxBp: 0 }],
    billLines: [{ id: 'bl-1', billId: 'bill-1', quantity: 100, unitPrice: 3000 }],
    billPayments: [],
  };
  const asBoth = model.creditExposure({ id: 'both-1', kind: 'both', creditLimit: 4500 }, book);
  check(
    'a contact that is both customer and vendor counts both sides',
    asBoth.limit === 4500 && asBoth.exposure === 5000 && asBoth.exceeded === true,
    JSON.stringify(asBoth),
  );
  check(
    'a customer still counts only what is owed to them',
    model.creditExposure({ id: 'both-1', kind: 'customer', creditLimit: 10000 }, book).exposure ===
      2000,
    JSON.stringify(model.creditExposure({ id: 'both-1', kind: 'customer' }, book)),
  );
  check(
    'a vendor still counts only what is owed to them',
    model.creditExposure({ id: 'both-1', kind: 'vendor', creditLimit: 10000 }, book).exposure ===
      3000,
    JSON.stringify(model.creditExposure({ id: 'both-1', kind: 'vendor' }, book)),
  );

  // The shared pre-check: the document being saved is judged at its new size.
  const roomy = model.creditCheck({ id: 'both-1', kind: 'customer', creditLimit: 10000 }, book, {
    total: 7000,
  });
  check(
    'a document inside the limit fits',
    roomy.fits === true && roomy.after === 9000,
    JSON.stringify(roomy),
  );
  const tight = model.creditCheck({ id: 'both-1', kind: 'customer', creditLimit: 5000 }, book, {
    total: 7000,
  });
  check(
    'a document over the limit does not fit and reports the total it reaches',
    tight.fits === false && tight.after === 9000,
    JSON.stringify(tight),
  );
  const edited = model.creditCheck({ id: 'both-1', kind: 'customer', creditLimit: 5000 }, book, {
    total: 5000,
    replaces: 2000,
  });
  check(
    'editing a document replaces its own due instead of counting it twice',
    edited.fits === true && edited.after === 5000,
    JSON.stringify(edited),
  );
  const draftAdded = model.creditCheck({ id: 'both-1', kind: 'customer', creditLimit: 5000 }, book, {
    total: 2000,
    replaces: 0,
  });
  check(
    'a document that was not counted yet is added whole',
    draftAdded.fits === true && draftAdded.after === 4000,
    JSON.stringify(draftAdded),
  );
  check(
    'a contact with no limit is never paused',
    model.creditCheck({ id: 'both-1', kind: 'customer', creditLimit: 0 }, book, { total: 999999 })
      .fits === true,
  );

  // A bill paid by cheque keeps the number on the payment row, where the bill's
  // payments table reads it, as well as on the register row.
  const payment = ENTITIES.billPayment.fields;
  check(
    'a bill payment carries its method and cheque number',
    payment.method?.column === 'method' &&
      payment.method.max === 16 &&
      payment.checkNumber?.column === 'check_number' &&
      payment.checkNumber.max === 24,
    JSON.stringify({ method: payment.method, checkNumber: payment.checkNumber }),
  );
  check(
    'an upgraded database learns the bill payment cheque columns',
    ADDED_COLUMNS.some(
      (column) =>
        column.table === 'bill_payments' &&
        column.column === 'method' &&
        /VARCHAR\(16\)/.test(column.ddl),
    ) &&
      ADDED_COLUMNS.some(
        (column) =>
          column.table === 'bill_payments' &&
          column.column === 'check_number' &&
          /VARCHAR\(24\)/.test(column.ddl),
      ),
    JSON.stringify(ADDED_COLUMNS.filter((column) => column.table === 'bill_payments')),
  );
}

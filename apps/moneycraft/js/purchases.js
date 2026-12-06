// Vendor-side credit: supplier returns and spending the credit they create.
//
// A supplier credit is a negative bill linked to the bill it returns. It is
// either paid back in cash (one positive register row) or kept on account with
// no register row at all. Keeping it on account is what makes it spendable:
// applying it writes a bill payment funded by the credit, never by a bank
// account, and never touches the register. Vendor statements therefore show
// the negative credit, the bill it pays and the application, which nets to
// zero without counting money twice.

import { fmtMoney, fmtQty, todayISO, uid } from './lib.js';
import * as state from './state.js';
import * as model from './model.js';
import { TX_TAG } from './codes.js';
import { assert, assertBillMath, assertCents, assertDateBetween, fail } from './validate.js';

const inFlight = new Set();

async function withLock(key, work) {
  if (inFlight.has(key)) fail('That credit is already being changed.', { code: 'busy' });
  inFlight.add(key);
  try {
    return await work();
  } finally {
    inFlight.delete(key);
  }
}

function currencyOf(bill) {
  return bill?.currency || state.data.accounts[0]?.currency || 'USD';
}

function returnedCents(bill) {
  return state.data.bills
    .filter((row) => row.creditOf === bill.id && !row.deleted && row.status !== 'void')
    .reduce((total, row) => total + (Number(row.creditTotal) || 0), 0);
}

/** Open bills this vendor's credit can be applied to, oldest first. */
export function supplierCreditTargets(contactId) {
  return state.data.bills
    .filter(
      (bill) =>
        bill.clientId === contactId &&
        !bill.deleted &&
        !bill.creditOf &&
        !['draft', 'void', 'paid'].includes(bill.status),
    )
    .map((bill) => ({
      bill,
      totals: model.billTotals(bill, state.data.billLines, state.data.billPayments),
    }))
    .filter((row) => row.totals.due > 0)
    .sort(
      (a, b) =>
        String(a.bill.issueDate).localeCompare(String(b.bill.issueDate)) ||
        String(a.bill.number).localeCompare(String(b.bill.number)),
    );
}

/**
 * The vendor took goods back. Record a negative bill; either receive the money
 * now (a register row) or keep the credit for a later bill (no register row).
 */
export async function recordSupplierReturn(
  bill,
  { lines = {}, date, reason = '', accountCredit = true } = {},
) {
  const live = state.byId(state.data.bills, bill?.id) || bill;
  assert(live, 'That bill no longer exists.', { code: 'missing' });
  assert(!live.creditOf, 'A supplier credit cannot be returned again.', { code: 'credit' });
  assert(!['draft', 'void'].includes(live.status), `${live.number} is not an open bill.`, {
    code: 'status',
  });

  const totals = model.billTotals(live, state.data.billLines, state.data.billPayments);
  assertBillMath(live, totals, state.data.billLines);
  assert(totals.due <= 0, `${live.number} is not fully paid — settle it before returning goods.`, {
    code: 'unpaid',
  });
  assert(
    !state.data.billPayments.some(
      (payment) => payment.billId === live.id && !payment.deleted && payment.creditBillId,
    ),
    'This bill was paid with supplier credit. Undo that application before returning goods against it.',
    { code: 'credit-paid' },
  );
  const quote = model.supplierReturnQuote(
    live,
    state.data.billLines,
    state.data.billPayments,
    lines,
    returnedCents(live),
  );
  const over = quote.lines.find(
    (line) => Math.round(Number(lines[line.id]) || 0) > line.quantity - line.returned,
  );
  assert(
    !over,
    `Only ${fmtQty(
      Math.max(0, over ? over.quantity - over.returned : 0),
    )} of ${over?.description || 'that line'} is still returnable.`,
    { code: 'range' },
  );
  assert(
    quote.returning.length > 0,
    'Enter how many units of at least one line are coming back.',
    { code: 'lines' },
  );
  const cents = quote.amount;
  assert(cents > 0, 'That return has no value.', { code: 'range' });
  const when = assertDateBetween(date, live.issueDate, todayISO(), { field: 'Return date' });
  const why = String(reason || '').trim().slice(0, 200);

  return withLock(live.id, async () => {
    const now = new Date().toISOString();
    const number = state.nextSupplierCreditNumber();
    const creditId = uid();
    const txId = accountCredit ? null : uid();
    const accountId = live.accountId || state.data.accounts[0]?.id || null;
    const written = [];

    try {
      const credit = await state.commit(
        'bill',
        {
          id: creditId,
          number,
          clientId: live.clientId || null,
          categoryId:
            live.categoryId ||
            state.data.categories.find((category) => category.kind === 'expense')?.id ||
            null,
          projectId: live.projectId || null,
          issueDate: when,
          dueDate: null,
          currency: currencyOf(live),
          taxBp: 0,
          status: 'open',
          issuerId: live.issuerId || null,
          poId: live.poId || null,
          creditOf: live.id,
          creditTotal: cents,
          refundReason: why,
          transactionId: txId,
          notes: accountCredit
            ? `Supplier credit held for ${live.number}`
            : `Supplier credit for ${live.number}, refunded to the account`,
          rev: 0,
          createdAt: now,
        },
        'create',
      );
      written.push({ entity: 'bill', row: credit });

      for (const [index, line] of quote.returning.entries()) {
        written.push({
          entity: 'billLine',
          row: await state.commit(
            'billLine',
            {
              id: uid(),
              billId: creditId,
              description: `Return — ${line.description}${why ? ` — ${why}` : ''}`,
              quantity: line.refundQuantity,
              unitPrice: -line.unitPrice,
              position: index,
              productId: line.productId || null,
              sourceLineId: line.id,
              rev: 0,
              createdAt: now,
            },
            'create',
          ),
        });

        // Remember how much of the original line has come back, which is what
        // stops the next return from exceeding the shelf.
        const source = state.byId(state.data.billLines, line.id);
        if (source) {
          const before = { ...source };
          const savedLine = await state.commit(
            'billLine',
            { ...source, refundedQuantity: line.nextReturned },
            'update',
          );
          written.push({ entity: 'billLine', row: savedLine, restore: before });
        }

        const units = Math.floor(line.refundQuantity / 100);
        const product =
          state.byId(state.data.products, line.productId) ||
          state.data.products.find(
            (row) =>
              !row.deleted &&
              String(row.name || '').trim().toLowerCase() ===
                String(line.description || '').trim().toLowerCase(),
          );
        if (units <= 0 || !product || product.trackStock === false) continue;
        written.push({
          entity: 'stockMovement',
          row: await state.commit(
            'stockMovement',
            {
              id: uid(),
              productId: product.id,
              quantity: units,
              reason: 'return',
              unitCost: Number(line.unitPrice) || 0,
              refId: creditId,
              date: when,
              notes: `Supplier return ${number} · ${live.number}`,
              rev: 0,
              createdAt: now,
            },
            'create',
          ),
        });
      }

      if (!accountCredit) {
        written.push({
          entity: 'transaction',
          row: await state.commit(
            'transaction',
            {
              id: txId,
              accountId,
              categoryId:
                state.data.categories.find(
                  (category) => category.kind === 'expense' && /refund|return/i.test(category.name || ''),
                )?.id ?? null,
              projectId: live.projectId || null,
              contactId: live.clientId || null,
              date: when,
              payee: state.contactName(live.clientId) || 'Supplier return',
              notes: `${TX_TAG.SUPPLIER_RETURN} Bill ${live.number} · ${number}${why ? ` — ${why}` : ''}`,
              amount: cents,
              cleared: true,
              rev: 0,
              createdAt: now,
            },
            'create',
          ),
        });
      }

      const note = `${fmtMoney(cents, currencyOf(live))} returned on ${when} · ${number}${
        why ? ` — ${why}` : ''
      }${accountCredit ? ' (credit held)' : ''}`;
      const before = { ...live };
      const saved = await state.commit(
        'bill',
        { ...live, notes: live.notes ? `${live.notes} · ${note}` : note },
        'update',
      );
      written.push({ entity: 'bill', row: saved, restore: before });

      return { credit, amount: cents, accountCredit, number };
    } catch (error) {
      for (const entry of written.reverse()) {
        try {
          if (entry.restore) await state.commit(entry.entity, entry.restore, 'update');
          else await state.discard(entry.entity, entry.row);
        } catch {
          /* leave a failed row for the integrity check to flag */
        }
      }
      throw error;
    }
  });
}

/**
 * Spend supplier credit on one of that vendor's open bills. The payment is
 * funded by the credit note (`creditBillId`), not an account, so no register
 * row is written; the target bill's balance drops instead.
 */
export async function applySupplierCredit(credit, targetBillId, amount = null) {
  const liveCredit = state.byId(state.data.bills, credit?.id) || credit;
  assert(liveCredit, 'That supplier credit no longer exists.', { code: 'missing' });
  assert(liveCredit.creditOf, 'That bill is not a supplier credit.', { code: 'credit' });
  assert(!liveCredit.transactionId, 'This credit was already refunded in cash — it cannot be applied.', {
    code: 'paid-out',
  });
  assert(liveCredit.status !== 'void', 'This supplier credit is void.', { code: 'status' });

  const target = state.byId(state.data.bills, targetBillId);
  assert(target, 'Pick the bill this credit should pay.', { code: 'missing-target' });
  assert(!target.creditOf, 'A supplier credit cannot pay another credit note.', { code: 'target' });
  assert(
    target.clientId === liveCredit.clientId,
    'That bill belongs to a different vendor.',
    { code: 'vendor' },
  );
  assert(!['draft', 'void'].includes(target.status), `${target.number} is not open for payment.`, {
    code: 'status',
  });

  const totals = model.billTotals(target, state.data.billLines, state.data.billPayments);
  assertBillMath(target, totals, state.data.billLines);
  assert(totals.due > 0, `${target.number} is already paid.`, { code: 'paid' });
  const creditTotals = model.billTotals(
    liveCredit,
    state.data.billLines,
    state.data.billPayments,
  );
  assertBillMath(liveCredit, creditTotals, state.data.billLines);
  assert(creditTotals.creditRemaining > 0, 'That supplier credit is fully used.', {
    code: 'used',
  });

  const requested = amount === null || amount === undefined
    ? Math.min(creditTotals.creditRemaining, totals.due)
    : assertCents(amount, { field: 'Amount to apply', min: 1 });
  assert(
    requested <= creditTotals.creditRemaining,
    `Only ${fmtMoney(creditTotals.creditRemaining, currencyOf(liveCredit))} of this credit is left.`,
    { code: 'range' },
  );
  assert(
    requested <= totals.due,
    `That is more than the ${fmtMoney(totals.due, currencyOf(target))} still due.`,
    { code: 'range' },
  );

  // One lock for the whole supplier-credit pool: two different credits must
  // not pay the same bill at once and leave it overpaid.
  return withLock('supplier-credit', async () => {
    const now = new Date().toISOString();
    const when = todayISO();
    const paymentId = uid();
    const targetBefore = { ...(state.byId(state.data.bills, target.id) || target) };
    const creditBefore = { ...(state.byId(state.data.bills, liveCredit.id) || liveCredit) };
    try {
      await state.commit(
        'billPayment',
        {
          id: paymentId,
          billId: target.id,
          accountId: null,
          transactionId: null,
          creditBillId: liveCredit.id,
          date: when,
          amount: requested,
          notes: `${TX_TAG.CREDIT} ${liveCredit.number} → ${target.number}`,
          rev: 0,
          createdAt: now,
        },
        'create',
      );

      const remaining = totals.due - requested;
      await state.commit(
        'bill',
        {
          ...targetBefore,
          status: remaining <= 0 ? 'paid' : 'open',
          paidDate: when,
        },
        'update',
      );

      const creditLive = state.byId(state.data.bills, liveCredit.id) || liveCredit;
      await state.commit(
        'bill',
        {
          ...creditLive,
          notes: `${creditLive.notes || ''}${
            creditLive.notes ? ' · ' : ''
          }Applied ${fmtMoney(requested, currencyOf(liveCredit))} to ${target.number} on ${when}`,
        },
        'update',
      );

      return { amount: requested, target, remaining };
    } catch (error) {
      const payment = state.byId(state.data.billPayments, paymentId);
      if (payment) await state.discard('billPayment', payment).catch(() => {});
      await state.commit('bill', targetBefore, 'update').catch(() => {});
      await state.commit('bill', creditBefore, 'update').catch(() => {});
      throw error;
    }
  });
}

/** Undo an application: the credit returns to the pool and the bill reopens. */
export async function removeSupplierCreditApplication(payment) {
  return withLock('supplier-credit', async () => {
  const live = state.byId(state.data.billPayments, payment?.id) || payment;
  assert(live, 'That application no longer exists.', { code: 'missing' });
  assert(live.creditBillId, 'That payment is not a supplier credit application.', {
    code: 'credit',
  });

  const target = state.byId(state.data.bills, live.billId);
  const credit = state.byId(state.data.bills, live.creditBillId);
  await state.discard('billPayment', live);

  if (target) {
    const left = state.data.billPayments.filter(
      (row) => row.billId === target.id && !row.deleted,
    );
    await state.commit(
      'bill',
      {
        ...target,
        status: 'open',
        paidDate: left.length ? target.paidDate : null,
      },
      'update',
    );
  }
  if (credit) {
    await state.commit(
      'bill',
      {
        ...credit,
        notes: `${credit.notes || ''}${
          credit.notes ? ' · ' : ''
        }Reversed ${fmtMoney(live.amount, currencyOf(credit))} applied to ${
          target?.number || 'a bill'
        } on ${todayISO()}`,
      },
      'update',
    );
  }
  return { credit, target };
  });
}

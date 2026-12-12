// One vocabulary for every status, kind and note tag.
//
// These strings are written into storage and compared in reports, so they
// must never be spelled differently in two places. Views import their labels
// from here too, which keeps a status list and its options together.

export const CONTACT_KIND = Object.freeze({
  CUSTOMER: 'customer',
  VENDOR: 'vendor',
  BOTH: 'both',
});

export const CONTACT_KIND_OPTIONS = Object.freeze([
  { value: CONTACT_KIND.CUSTOMER, label: 'Customer (receivable)' },
  { value: CONTACT_KIND.VENDOR, label: 'Vendor (payable)' },
  { value: CONTACT_KIND.BOTH, label: 'Both' },
]);

export const PO_STATUS = Object.freeze({
  OPEN: 'open',
  RECEIVED: 'received',
  CANCELLED: 'cancelled',
});

export const PO_STATUS_OPTIONS = Object.freeze([
  { value: PO_STATUS.OPEN, label: 'Open' },
  { value: PO_STATUS.RECEIVED, label: 'Received' },
  { value: PO_STATUS.CANCELLED, label: 'Cancelled' },
]);

export const BILL_STATUS = Object.freeze({
  DRAFT: 'draft',
  OPEN: 'open',
  PAID: 'paid',
  VOID: 'void',
});

export const INVOICE_STATUS = Object.freeze({
  DRAFT: 'draft',
  SENT: 'sent',
  VOID: 'void',
});

export const INVOICE_STATUS_OPTIONS = Object.freeze([
  { value: INVOICE_STATUS.DRAFT, label: 'Draft' },
  { value: INVOICE_STATUS.SENT, label: 'Sent' },
  { value: INVOICE_STATUS.VOID, label: 'Void' },
]);

export const BILL_STATUS_OPTIONS = Object.freeze([
  { value: BILL_STATUS.DRAFT, label: 'Draft' },
  { value: BILL_STATUS.OPEN, label: 'Open (owed)' },
  { value: BILL_STATUS.PAID, label: 'Paid' },
  { value: BILL_STATUS.VOID, label: 'Void' },
]);

export const PAYMENT_METHOD = Object.freeze({
  CASH: 'cash',
  CARD: 'card',
  TRANSFER: 'transfer',
  ACCOUNT_CREDIT: 'account credit',
  SUPPLIER_CREDIT: 'supplier credit',
  OTHER: 'other',
});

export const DISCOUNT_TYPE = Object.freeze({
  NONE: '',
  PERCENT: 'percent',
  AMOUNT: 'amount',
});

/** The bracket that starts every register note this app writes. */
export const TX_TAG = Object.freeze({
  POS: '[pos]',
  PAYMENT: '[payment]',
  BILL: '[bill]',
  REFUND: '[refund]',
  SUPPLIER_RETURN: '[supplier return]',
  CREDIT: '[credit]',
});

export const STOCK_REASON = Object.freeze({
  OPENING: 'opening',
  PURCHASE: 'purchase',
  SALE: 'sale',
  ADJUSTMENT: 'adjustment',
  RETURN: 'return',
});

export const SERIES = Object.freeze({
  INVOICE: 'INV',
  SUPPLEMENT: 'SUP',
  CREDIT_NOTE: 'CN',
  BILL: 'BILL',
  SUPPLIER_CREDIT: 'BCN',
  ESTIMATE: 'EST',
  PURCHASE_ORDER: 'PO',
});

/** The tag at the very start of a note, e.g. "[bill]". */
export function tagOf(notes) {
  const match = /^\[[^\]]+\]/.exec(String(notes || '').trim());
  return match ? match[0] : '';
}

export function hasTag(notes, tag) {
  return tagOf(notes) === tag;
}

/** A contact with no kind is a legacy customer. */
export function normalizeContactKind(kind) {
  if (kind === CONTACT_KIND.VENDOR || kind === CONTACT_KIND.BOTH) return kind;
  return CONTACT_KIND.CUSTOMER;
}

export function isVendor(contact) {
  const kind = normalizeContactKind(contact?.kind);
  return kind === CONTACT_KIND.VENDOR || kind === CONTACT_KIND.BOTH;
}

export function isCustomer(contact) {
  const kind = normalizeContactKind(contact?.kind);
  return kind === CONTACT_KIND.CUSTOMER || kind === CONTACT_KIND.BOTH;
}

export function contactKindLabel(contact) {
  const kind = normalizeContactKind(contact?.kind);
  if (kind === CONTACT_KIND.BOTH) return 'Customer & vendor';
  return kind === CONTACT_KIND.VENDOR ? 'Vendor' : 'Customer';
}

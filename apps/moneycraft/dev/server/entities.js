// Entity registry: one place that describes shapes, validation and columns.
// Adding a table means adding a spec here; sync, serialization and validation
// all pick it up automatically.

import { ACCOUNT_TYPE_VALUES } from '../../js/accountTypes.js';

export const ENTITIES = {
  // ------------------------------------------------------------- personal
  account: {
    table: 'accounts',
    fields: {
      name: { column: 'name', type: 'string', max: 120, required: true },
      // Chart-of-accounts style number, e.g. 1010. Free text on purpose: every
      // bookkeeper already has a set of codes.
      code: { column: 'code', type: 'string', max: 16, default: '' },
      type: {
        column: 'type',
        type: 'enum',
        values: ACCOUNT_TYPE_VALUES,
        // Room for up to two user-named types per balance-sheet class. The
        // value carries the class and a slug of the name, e.g.
        // x-a-office-equipment (at most 24 characters, the column width).
        pattern: /^x-[ale]-[a-z0-9-]{1,20}$/,
        default: 'checking',
      },
      currency: { column: 'currency', type: 'string', max: 3, default: 'USD' },
      openingBalance: { column: 'opening_balance', type: 'cents', default: 0 },
      // How far below zero this account may go. 0 means no overdraft; credit
      // cards and loans are exempt because a negative balance is normal.
      overdraftLimit: { column: 'overdraft_limit', type: 'cents', default: 0 },
      // Transactions on or before this date are reconciled and locked in the
      // UI. The server still accepts corrections, because a locked bank period
      // is a workflow control rather than a ledger that cannot be repaired.
      reconciledThrough: { column: 'reconciled_through', type: 'date', nullable: true },
      // Annual rate in basis points (1999 = 19.99%), only used by the debt
      // payoff calculator. Cards and loans carry one; other accounts leave 0.
      interestRateBp: { column: 'interest_rate_bp', type: 'int', min: 0, max: 100000, default: 0 },
      archived: { column: 'archived', type: 'bool', default: false },
    },
  },

  category: {
    table: 'categories',
    fields: {
      name: { column: 'name', type: 'string', max: 80, required: true },
      code: { column: 'code', type: 'string', max: 16, default: '' },
      kind: { column: 'kind', type: 'enum', values: ['expense', 'income'], default: 'expense' },
      color: { column: 'color', type: 'string', max: 16, default: '#6aa9ff' },
      // Plain-English grouping for the personal category pack: Housing, Food,
      // Transport, Health, Taxes and so on. Not an accounting class.
      group: { column: 'category_group', type: 'string', max: 40, default: '' },
    },
  },

  transaction: {
    table: 'transactions',
    fields: {
      accountId: { column: 'account_id', type: 'uuid', required: true },
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      // Payable side of a contact: the vendor this row was paid to, or the
      // customer it was received from.
      contactId: { column: 'contact_id', type: 'uuid', nullable: true },
      transferId: { column: 'transfer_id', type: 'string', max: 64, default: '' },
      // Stable fingerprint of an imported bank row, so importing overlapping
      // statements cannot create the same transaction twice.
      importHash: { column: 'import_hash', type: 'string', max: 200, default: '' },
      // Cheque (check) number, so the register can be listed by number when the
      // bank statement arrives.
      checkNumber: { column: 'check_number', type: 'string', max: 24, default: '' },
      // Rows written by one split share this id: one bank figure, several
      // categories. Empty on every ordinary row.
      splitGroupId: { column: 'split_group_id', type: 'string', max: 64, default: '' },
      date: { column: 'tx_date', type: 'date', required: true },
      payee: { column: 'payee', type: 'string', max: 160, default: '' },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
      amount: { column: 'amount', type: 'cents', required: true },
      // Sales tax included in this row, in cents. Optional: zero for rows that
      // are not taxed. The year-end tax report sums it as tax paid.
      taxCents: { column: 'tax_cents', type: 'cents', default: 0 },
      cleared: { column: 'cleared', type: 'bool', default: true },
    },
  },

  budget: {
    table: 'budgets',
    fields: {
      categoryId: { column: 'category_id', type: 'uuid', required: true },
      month: { column: 'month', type: 'month', required: true },
      amount: { column: 'amount', type: 'cents', required: true },
      rollover: { column: 'rollover', type: 'bool', default: false },
    },
  },

  recurring: {
    table: 'recurring',
    fields: {
      accountId: { column: 'account_id', type: 'uuid', required: true },
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      payee: { column: 'payee', type: 'string', max: 160, default: '' },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
      amount: { column: 'amount', type: 'cents', required: true },
      kind: {
        column: 'kind',
        type: 'enum',
        values: ['expense', 'invoice'],
        default: 'expense',
      },
      // Recurring invoices reuse the customer and tax fields; their lines live
      // in recurringLines so the template can be edited without an invoice.
      clientId: { column: 'client_id', type: 'uuid', nullable: true },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, default: 0 },
      frequency: {
        column: 'frequency',
        type: 'enum',
        values: ['weekly', 'monthly', 'quarterly', 'yearly'],
        default: 'monthly',
      },
      nextDate: { column: 'next_date', type: 'date', required: true },
      active: { column: 'active', type: 'bool', default: true },
    },
  },

  // A planned bill or installment: the car payment, insurance, rent or a
  // one-off purchase. It is a plan, not a ledger row until it is paid, and
  // paying it writes one ordinary transaction.
  plan: {
    table: 'plans',
    fields: {
      name: { column: 'name', type: 'string', max: 120, required: true },
      payee: { column: 'payee', type: 'string', max: 160, default: '' },
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      accountId: { column: 'account_id', type: 'uuid', required: true },
      amount: { column: 'amount', type: 'cents', required: true },
      taxCents: { column: 'tax_cents', type: 'cents', default: 0 },
      dueDate: { column: 'due_date', type: 'date', required: true },
      frequency: {
        column: 'frequency',
        type: 'enum',
        values: ['once', 'weekly', 'monthly', 'quarterly', 'yearly'],
        default: 'monthly',
      },
      status: {
        column: 'status',
        type: 'enum',
        values: ['planned', 'paid', 'skipped'],
        default: 'planned',
      },
      lastPaidOn: { column: 'last_paid_on', type: 'date', nullable: true },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
    },
  },

  recurringLine: {
    table: 'recurring_lines',
    fields: {
      recurringId: { column: 'recurring_id', type: 'uuid', required: true },
      description: { column: 'description', type: 'string', max: 200, required: true },
      quantity: { column: 'quantity', type: 'int', min: 0, max: 1000000, default: 100 },
      unitPrice: { column: 'unit_price', type: 'cents', required: true },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, nullable: true },
      position: { column: 'position', type: 'int', min: 0, max: 100000, default: 0 },
    },
  },

  // ------------------------------------------------------------- business
  // One contact list for customers and vendors. A contact stands on its own;
  // invoices link to it as a receivable and transactions link to it as a
  // payable, so the same record can be either or both.
  client: {
    table: 'clients',
    fields: {
      name: { column: 'name', type: 'string', max: 120, required: true },
      kind: {
        column: 'kind',
        type: 'enum',
        values: ['customer', 'vendor', 'both'],
        default: 'customer',
      },
      accountNumber: { column: 'account_number', type: 'string', max: 60, default: '' },
      email: { column: 'email', type: 'string', max: 160, default: '' },
      phone: { column: 'phone', type: 'string', max: 40, default: '' },
      address: { column: 'address', type: 'string', max: 500, default: '' },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
      // 0 = no limit. Over it, new invoices/sales for this contact are paused.
      creditLimit: { column: 'credit_limit', type: 'cents', default: 0 },
    },
  },

  project: {
    table: 'projects',
    fields: {
      name: { column: 'name', type: 'string', max: 120, required: true },
      clientId: { column: 'client_id', type: 'uuid', nullable: true },
      status: {
        column: 'status',
        type: 'enum',
        values: ['active', 'onhold', 'done'],
        default: 'active',
      },
      budget: { column: 'budget', type: 'cents', default: 0 },
      startDate: { column: 'start_date', type: 'date', nullable: true },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
    },
  },

  // A quote. It becomes an invoice by copying its lines: the estimate keeps
  // its own history and points at the invoice it produced.
  estimate: {
    table: 'estimates',
    fields: {
      number: { column: 'number', type: 'string', max: 40, required: true },
      clientId: { column: 'client_id', type: 'uuid', required: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      issueDate: { column: 'issue_date', type: 'date', required: true },
      expiryDate: { column: 'expiry_date', type: 'date', nullable: true },
      currency: { column: 'currency', type: 'string', max: 3, default: 'USD' },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, default: 0 },
      status: {
        column: 'status',
        type: 'enum',
        values: ['draft', 'sent', 'accepted', 'declined', 'converted', 'void'],
        default: 'draft',
      },
      invoiceId: { column: 'invoice_id', type: 'uuid', nullable: true },
      issuerId: { column: 'issuer_id', type: 'string', max: 64, default: '' },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
    },
  },

  estimateLine: {
    table: 'estimate_lines',
    fields: {
      estimateId: { column: 'estimate_id', type: 'uuid', required: true },
      description: { column: 'description', type: 'string', max: 200, required: true },
      quantity: { column: 'quantity', type: 'int', min: 0, max: 1000000, default: 100 },
      unitPrice: { column: 'unit_price', type: 'cents', required: true },
      position: { column: 'position', type: 'int', min: 0, max: 100000, default: 0 },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, nullable: true },
      taxJurisdiction: { column: 'tax_jurisdiction', type: 'string', max: 60, default: '' },
    },
  },

  // A vendor bill: the payable mirror of an invoice. Paying it writes one
  // expense transaction and stores that row's id on the bill.
  bill: {
    table: 'bills',
    fields: {
      number: { column: 'number', type: 'string', max: 40, required: true },
      // Chart mapping: the expense category a payment posts to. Optional, so
      // old bills keep working; the payment falls back to the first expense.
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      clientId: { column: 'client_id', type: 'uuid', nullable: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      issueDate: { column: 'issue_date', type: 'date', required: true },
      dueDate: { column: 'due_date', type: 'date', nullable: true },
      currency: { column: 'currency', type: 'string', max: 3, default: 'USD' },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, default: 0 },
      status: {
        column: 'status',
        type: 'enum',
        values: ['draft', 'open', 'paid', 'void'],
        default: 'draft',
      },
      paidDate: { column: 'paid_date', type: 'date', nullable: true },
      accountId: { column: 'account_id', type: 'uuid', nullable: true },
      transactionId: { column: 'transaction_id', type: 'uuid', nullable: true },
      issuerId: { column: 'issuer_id', type: 'string', max: 64, default: '' },
      // A purchase order this bill is raised against.
      poId: { column: 'po_id', type: 'uuid', nullable: true },
      // Supplier returns use the bill table too: a negative bill linked to the
      // original, with the refund register row that received the money.
      creditOf: { column: 'credit_of', type: 'uuid', nullable: true },
      creditTotal: { column: 'credit_total', type: 'cents', nullable: true },
      refundReason: { column: 'refund_reason', type: 'string', max: 200, default: '' },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
    },
  },

  purchaseOrder: {
    table: 'purchase_orders',
    fields: {
      number: { column: 'number', type: 'string', max: 40, required: true },
      clientId: { column: 'client_id', type: 'uuid', nullable: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      issueDate: { column: 'issue_date', type: 'date', required: true },
      expectedDate: { column: 'expiry_date', type: 'date', nullable: true },
      currency: { column: 'currency', type: 'string', max: 3, default: 'USD' },
      amount: { column: 'amount', type: 'cents', default: 0 },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, default: 0 },
      description: { column: 'description', type: 'string', max: 300, default: '' },
      status: {
        column: 'status',
        type: 'enum',
        values: ['open', 'partial', 'received', 'cancelled'],
        default: 'open',
      },
      receivedDate: { column: 'received_date', type: 'date', nullable: true },
      billId: { column: 'bill_id', type: 'uuid', nullable: true },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
    },
  },

  purchaseOrderLine: {
    table: 'purchase_order_lines',
    fields: {
      poId: { column: 'po_id', type: 'uuid', required: true },
      productId: { column: 'product_id', type: 'uuid', nullable: true },
      description: { column: 'description', type: 'string', max: 200, required: true },
      quantity: { column: 'quantity', type: 'int', min: 0, max: 1000000, default: 100 },
      quantityReceived: { column: 'quantity_received', type: 'int', min: 0, max: 1000000, default: 0 },
      unitCost: { column: 'unit_cost', type: 'cents', default: 0 },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, nullable: true },
      position: { column: 'position', type: 'int', min: 0, max: 100000, default: 0 },
    },
  },

  billLine: {
    table: 'bill_lines',
    fields: {
      billId: { column: 'bill_id', type: 'uuid', required: true },
      description: { column: 'description', type: 'string', max: 200, required: true },
      quantity: { column: 'quantity', type: 'int', min: 0, max: 1000000, default: 100 },
      unitPrice: { column: 'unit_price', type: 'cents', required: true },
      position: { column: 'position', type: 'int', min: 0, max: 100000, default: 0 },
      // Chart account this line posts to. Blank means the bill's account.
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, nullable: true },
      taxJurisdiction: { column: 'tax_jurisdiction', type: 'string', max: 60, default: '' },
      // Optional stock item, and how much of this line has come back. A
      // supplier return uses both to restock the right shelf.
      productId: { column: 'product_id', type: 'uuid', nullable: true },
      refundedQuantity: { column: 'refunded_qty', type: 'int', min: 0, max: 1000000, default: 0 },
      // The line on the original bill this credit line returns.
      sourceLineId: { column: 'source_line_id', type: 'uuid', nullable: true },
    },
  },

  // One instalment of a vendor bill. Paying writes a matching expense row.
  billPayment: {
    table: 'bill_payments',
    fields: {
      billId: { column: 'bill_id', type: 'uuid', required: true },
      accountId: { column: 'account_id', type: 'uuid', nullable: true },
      transactionId: { column: 'transaction_id', type: 'uuid', nullable: true },
      // A split payment writes one register row per mapped line account. The
      // first id stays in transactionId; the rest are a JSON list here.
      transactionIds: { column: 'transaction_ids', type: 'string', max: 4000, default: '[]' },
      // Set when a supplier credit, not an account, paid this instalment.
      creditBillId: { column: 'credit_bill_id', type: 'uuid', nullable: true },
      // How the money left: '' (before methods existed), 'transfer' or 'cheque'.
      method: { column: 'method', type: 'string', max: 16, default: '' },
      // The cheque number, so the register's cheque list can match the bank.
      checkNumber: { column: 'check_number', type: 'string', max: 24, default: '' },
      date: { column: 'pay_date', type: 'date', required: true },
      amount: { column: 'amount', type: 'cents', required: true },
      notes: { column: 'notes', type: 'string', max: 1000, default: '' },
    },
  },

  invoice: {
    table: 'invoices',
    fields: {
      number: { column: 'number', type: 'string', max: 40, required: true },
      // Chart mapping: the income category a payment posts to. Optional.
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      // A till sale can be a walk-in, so the contact is optional here.
      clientId: { column: 'client_id', type: 'uuid', nullable: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      issueDate: { column: 'issue_date', type: 'date', required: true },
      dueDate: { column: 'due_date', type: 'date', nullable: true },
      currency: { column: 'currency', type: 'string', max: 3, default: 'USD' },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, default: 0 },
      // '' = none, 'percent' (value in basis points) or 'amount' (cents).
      discountType: {
        column: 'discount_type',
        type: 'enum',
        values: ['', 'percent', 'amount'],
        default: '',
      },
      discountValue: { column: 'discount_value', type: 'int', min: 0, max: 100000000, default: 0 },
      status: {
        column: 'status',
        type: 'enum',
        values: ['draft', 'sent', 'void'],
        default: 'draft',
      },
      issuerId: { column: 'issuer_id', type: 'string', max: 64, default: '' },
      channel: { column: 'channel', type: 'string', max: 20, default: '' },
      // Delivery and collection: when it was sent, when the last reminder went
      // out, and the link printed on the sheet for card or bank payment.
      sentOn: { column: 'sent_on', type: 'date', nullable: true },
      lastReminderOn: { column: 'last_reminder_on', type: 'date', nullable: true },
      paymentUrl: { column: 'payment_url', type: 'string', max: 500, default: '' },
      pricesIncludeTax: { column: 'prices_include_tax', type: 'bool', default: false },
      lateFeeBp: { column: 'late_fee_bp', type: 'int', min: 0, max: 10000, default: 0 },
      // Set when the customer was refunded. The sale keeps its day in the
      // Z-report; this only closes the document and marks the state.
      refundedAt: { column: 'refunded_at', type: 'date', nullable: true },
      // A credit note is an invoice row too: creditOf is the sale it credits,
      // transactionId the refund register row, and creditTotal the exact money
      // refunded so the document and the register agree to the cent.
      creditOf: { column: 'credit_of', type: 'uuid', nullable: true },
      transactionId: { column: 'transaction_id', type: 'uuid', nullable: true },
      creditTotal: { column: 'credit_total', type: 'cents', nullable: true },
      // Why the money went back. Shown in the refund ledger, never inferred.
      refundReason: { column: 'refund_reason', type: 'string', max: 200, default: '' },
      // Set on a supplementary invoice: the invoice it bills additional work for.
      supplementOf: { column: 'supplement_of', type: 'uuid', nullable: true },
      notes: { column: 'notes', type: 'string', max: 2000, default: '' },
    },
  },

  invoiceLine: {
    table: 'invoice_lines',
    fields: {
      invoiceId: { column: 'invoice_id', type: 'uuid', required: true },
      description: { column: 'description', type: 'string', max: 200, required: true },
      quantity: { column: 'quantity', type: 'int', min: 0, max: 1000000, default: 100 },
      unitPrice: { column: 'unit_price', type: 'cents', required: true },
      position: { column: 'position', type: 'int', min: 0, max: 100000, default: 0 },
      // Chart account this line posts to. Blank means the invoice's account.
      categoryId: { column: 'category_id', type: 'uuid', nullable: true },
      // Whether this line is taxed. Till lines copy the item's setting; office
      // lines default to taxed.
      taxable: { column: 'taxable', type: 'bool', default: true },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, nullable: true },
      taxJurisdiction: { column: 'tax_jurisdiction', type: 'string', max: 60, default: '' },
      // The stock item a till line came from, so a partial refund can restock
      // the right shelf. Null for a typed invoice line.
      productId: { column: 'product_id', type: 'uuid', nullable: true },
      // How many hundredths of the line have already been returned.
      refundedQuantity: { column: 'refunded_qty', type: 'int', min: 0, max: 1000000, default: 0 },
    },
  },

  product: {
    table: 'products',
    fields: {
      sku: { column: 'sku', type: 'string', max: 40, required: true },
      name: { column: 'name', type: 'string', max: 120, required: true },
      barcode: { column: 'barcode', type: 'string', max: 80, default: '' },
      group: { column: 'product_group', type: 'string', max: 60, default: '' },
      // Variants point at the parent item and carry their own SKU/price.
      variantOf: { column: 'variant_of', type: 'uuid', nullable: true },
      variantLabel: { column: 'variant_label', type: 'string', max: 80, default: '' },
      location: { column: 'location', type: 'string', max: 80, default: 'Main' },
      taxBp: { column: 'tax_bp', type: 'int', min: 0, max: 10000, nullable: true },
      price: { column: 'price', type: 'cents', default: 0 },
      cost: { column: 'cost', type: 'cents', default: 0 },
      incomeCategoryId: { column: 'income_category_id', type: 'uuid', nullable: true },
      expenseCategoryId: { column: 'expense_category_id', type: 'uuid', nullable: true },
      reorderLevel: { column: 'reorder_level', type: 'int', min: 0, default: 0 },
      taxable: { column: 'taxable', type: 'bool', default: true },
      trackStock: { column: 'track_stock', type: 'bool', default: true },
      active: { column: 'active', type: 'bool', default: true },
      notes: { column: 'notes', type: 'string', max: 1000, default: '' },
    },
  },

  stockMovement: {
    table: 'stock_movements',
    fields: {
      productId: { column: 'product_id', type: 'uuid', required: true },
      quantity: { column: 'quantity', type: 'int', required: true },
      reason: {
        column: 'reason',
        type: 'enum',
        values: ['opening', 'purchase', 'sale', 'adjustment', 'return'],
        default: 'adjustment',
      },
      unitCost: { column: 'unit_cost', type: 'cents', default: 0 },
      refId: { column: 'ref_id', type: 'string', max: 64, default: '' },
      location: { column: 'location', type: 'string', max: 80, default: 'Main' },
      date: { column: 'move_date', type: 'date', required: true },
      notes: { column: 'notes', type: 'string', max: 1000, default: '' },
    },
  },

  attachment: {
    table: 'attachments',
    fields: {
      entityType: { column: 'entity_type', type: 'string', max: 40, required: true },
      entityId: { column: 'entity_id', type: 'uuid', required: true },
      name: { column: 'name', type: 'string', max: 160, required: true },
      mime: { column: 'mime', type: 'string', max: 120, default: 'application/octet-stream' },
      size: { column: 'size', type: 'int', min: 0, default: 0 },
      // Content marks so the same file is not filed twice; SHA-256 is the
      // identity, CRC-32 plus size the fallback when Web Crypto is absent.
      sha256: { column: 'sha256', type: 'string', max: 64, default: '' },
      crc32: { column: 'crc32', type: 'string', max: 8, default: '' },
      // A data URL. A 1 MB file becomes ~1.33 MB of base64, so the limit is
      // 1.4 MB: enough for the files the browser accepts (1 MB) plus the URL
      // prefix, and still inside the API's 4 MB JSON body.
      content: { column: 'content', type: 'string', max: 1400000, default: '' },
      notes: { column: 'notes', type: 'string', max: 1000, default: '' },
    },
  },

  staff: {
    table: 'staff',
    fields: {
      name: { column: 'name', type: 'string', max: 120, required: true },
      role: {
        column: 'role',
        type: 'enum',
        values: ['owner', 'manager', 'cashier'],
        default: 'cashier',
      },
      email: { column: 'email', type: 'string', max: 160, default: '' },
      // A local PIN hash, not a password. The shared API token remains the
      // actual server credential; roles control what the UI offers.
      pinHash: { column: 'pin_hash', type: 'string', max: 128, default: '' },
      active: { column: 'active', type: 'bool', default: true },
    },
  },

  reconciliation: {
    table: 'reconciliations',
    fields: {
      accountId: { column: 'account_id', type: 'uuid', required: true },
      statementDate: { column: 'statement_date', type: 'date', required: true },
      statementBalance: { column: 'statement_balance', type: 'cents', required: true },
      clearedBalance: { column: 'cleared_balance', type: 'cents', required: true },
      difference: { column: 'difference', type: 'cents', required: true },
      // JSON list of transaction ids seen on the statement, kept as text so the
      // reconciliation can be reopened without another join table.
      transactionIds: { column: 'transaction_ids', type: 'string', max: 200000, default: '[]' },
      notes: { column: 'notes', type: 'string', max: 1000, default: '' },
    },
  },

  payment: {
    table: 'payments',
    fields: {
      invoiceId: { column: 'invoice_id', type: 'uuid', nullable: true },
      projectId: { column: 'project_id', type: 'uuid', nullable: true },
      accountId: { column: 'account_id', type: 'uuid', nullable: true },
      transactionId: { column: 'transaction_id', type: 'uuid', nullable: true },
      // A split payment writes one register row per mapped line account. The
      // first id stays in transactionId; the rest are a JSON list here.
      transactionIds: { column: 'transaction_ids', type: 'string', max: 4000, default: '[]' },
      date: { column: 'pay_date', type: 'date', required: true },
      amount: { column: 'amount', type: 'cents', required: true },
      // Cash tendered and change given, so a reprinted receipt does not have to
      // parse them back out of the note.
      tendered: { column: 'tendered', type: 'cents', nullable: true },
      changeCents: { column: 'change_cents', type: 'cents', nullable: true },
      method: {
        column: 'method',
        type: 'enum',
        values: ['transfer', 'cash', 'card', 'other', 'account credit'],
        default: 'transfer',
      },
      // Set when this payment spends credit held on the contact's account.
      creditNoteId: { column: 'credit_note_id', type: 'uuid', nullable: true },
      notes: { column: 'notes', type: 'string', max: 1000, default: '' },
    },
  },
};

export const ENTITY_NAMES = Object.keys(ENTITIES);

export const ACCOUNT_TYPES = ENTITIES.account.fields.type.values;
export const PROJECT_STATUSES = ENTITIES.project.fields.status.values;
export const INVOICE_STATUSES = ENTITIES.invoice.fields.status.values;
export const PAYMENT_METHODS = ENTITIES.payment.fields.method.values;
export const CONTACT_KINDS = ENTITIES.client.fields.kind.values;
export const ESTIMATE_STATUSES = ENTITIES.estimate.fields.status.values;
export const BILL_STATUSES = ENTITIES.bill.fields.status.values;

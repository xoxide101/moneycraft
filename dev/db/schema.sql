-- Moneycraft schema (MariaDB 10.4+ / MySQL 5.7+).
-- Applied on every server start, and by `npm run db:init`.
--
-- Sync contract, identical for every table:
--   * id is a client-generated UUID, so two offline devices never collide
--   * every write takes the next revision from sync_counter and stores it in rev
--   * deletes are tombstones (deleted_at), never DELETE FROM
-- Domain columns are nullable on purpose: a tombstone can be inserted for a row
-- this device has never seen, and validation belongs in the app layer.
-- Money is stored as signed integer cents; quantities as hundredths.

CREATE TABLE IF NOT EXISTS sync_counter (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  value BIGINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;

INSERT IGNORE INTO sync_counter (id, value) VALUES (1, 0);

-- ---------------------------------------------------------------- personal

-- Accounts: checking, savings, credit card, cash, loan, investment.
CREATE TABLE IF NOT EXISTS accounts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NULL,
  code VARCHAR(16) NULL,               -- chart-of-accounts number, e.g. 1010
  type VARCHAR(24) NULL,
  currency CHAR(3) NULL,
  opening_balance BIGINT NULL,
  overdraft_limit BIGINT NULL DEFAULT 0, -- 0 = no overdraft allowed
  reconciled_through DATE NULL,          -- transactions up to here are reconciled
  interest_rate_bp INT NULL DEFAULT 0,   -- APR in basis points, for debt payoff
  archived TINYINT(1) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_accounts_rev (rev),
  KEY idx_accounts_type (type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NULL,
  code VARCHAR(16) NULL,               -- e.g. 5100
  kind VARCHAR(16) NULL,                -- 'expense' | 'income'
  color VARCHAR(16) NULL,
  category_group VARCHAR(40) NULL,      -- Housing, Food, Transport, Taxes...
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_categories_rev (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per transaction line. amount is signed cents: expenses negative.
CREATE TABLE IF NOT EXISTS transactions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NULL,
  category_id CHAR(36) NULL,
  project_id CHAR(36) NULL,
  contact_id CHAR(36) NULL,              -- payable/receivable contact for this row
  transfer_id VARCHAR(64) NULL,          -- both sides of an account transfer share this
  import_hash VARCHAR(200) NULL,          -- fingerprint of an imported bank row
  check_number VARCHAR(24) NULL,          -- cheque number, for the cheque register
  split_group_id VARCHAR(64) NULL,        -- rows of one split transaction share this
  tx_date DATE NULL,
  payee VARCHAR(160) NULL,
  notes TEXT NULL,
  amount BIGINT NULL,
  tax_cents BIGINT NULL DEFAULT 0,      -- tax included in amount, for the tax report
  cleared TINYINT(1) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_transactions_rev (rev),
  KEY idx_transactions_account (account_id, tx_date),
  KEY idx_transactions_date (tx_date),
  KEY idx_transactions_project (project_id),
  KEY idx_transactions_contact (contact_id),
  KEY idx_transactions_category_date (category_id, tx_date),
  KEY idx_transactions_import (import_hash),
  KEY idx_transactions_split (split_group_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Monthly budget per category: month is 'YYYY-MM'.
CREATE TABLE IF NOT EXISTS budgets (
  id CHAR(36) NOT NULL PRIMARY KEY,
  category_id CHAR(36) NULL,
  month CHAR(7) NULL,
  amount BIGINT NULL,
  rollover TINYINT(1) NULL DEFAULT 0,   -- carry what is left into later months
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_budgets_rev (rev),
  KEY idx_budgets_month (month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Planned bills and installments. Nothing is posted until the plan is paid;
-- paying it writes one transaction and advances due_date.
CREATE TABLE IF NOT EXISTS plans (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NULL,
  payee VARCHAR(160) NULL,
  category_id CHAR(36) NULL,
  account_id CHAR(36) NULL,
  amount BIGINT NULL,                   -- cents, positive amount owed
  tax_cents BIGINT NULL DEFAULT 0,      -- tax included in amount
  due_date DATE NULL,
  frequency VARCHAR(16) NULL,           -- 'once' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  status VARCHAR(16) NULL,              -- 'planned' | 'paid' | 'skipped'
  last_paid_on DATE NULL,
  notes TEXT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_plans_rev (rev),
  KEY idx_plans_due (due_date),
  KEY idx_plans_account (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Repeating bill or income. next_date is the next date it posts on.
CREATE TABLE IF NOT EXISTS recurring (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NULL,
  category_id CHAR(36) NULL,
  project_id CHAR(36) NULL,
  payee VARCHAR(160) NULL,
  notes TEXT NULL,
  amount BIGINT NULL,                   -- cents, signed
  kind VARCHAR(16) NULL,                 -- 'expense' | 'invoice'
  client_id CHAR(36) NULL,
  tax_bp INT NULL,
  frequency VARCHAR(16) NULL,           -- 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  next_date DATE NULL,
  active TINYINT(1) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_recurring_rev (rev),
  KEY idx_recurring_next (next_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- business

-- Contacts: customers and vendors in one list. An invoice links to a contact
-- as a receivable; a transaction links to one as a payable. One record can be
-- both, so nothing is duplicated between the two roles.
CREATE TABLE IF NOT EXISTS clients (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NULL,
  kind VARCHAR(16) NULL,                -- 'customer' | 'vendor' | 'both'
  account_number VARCHAR(60) NULL,      -- your reference for them
  email VARCHAR(160) NULL,
  phone VARCHAR(40) NULL,
  address VARCHAR(500) NULL,
  notes TEXT NULL,
  credit_limit BIGINT NULL DEFAULT 0,   -- 0 = no approved limit
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_clients_rev (rev),
  KEY idx_clients_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A small job/engagement. Expenses and income attach to it by project_id so
-- you can see whether the project actually made money.
CREATE TABLE IF NOT EXISTS projects (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NULL,
  client_id CHAR(36) NULL,
  status VARCHAR(16) NULL,              -- 'active' | 'onhold' | 'done'
  budget BIGINT NULL,                   -- planned revenue or cost cap, cents
  start_date DATE NULL,
  notes TEXT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_projects_rev (rev),
  KEY idx_projects_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quotes. Converting one copies its lines into a draft invoice and stores
-- that invoice in invoice_id; the estimate itself is never overwritten.
CREATE TABLE IF NOT EXISTS estimates (
  id CHAR(36) NOT NULL PRIMARY KEY,
  number VARCHAR(40) NULL,
  client_id CHAR(36) NULL,
  project_id CHAR(36) NULL,
  issue_date DATE NULL,
  expiry_date DATE NULL,
  currency CHAR(3) NULL,
  tax_bp INT NULL,
  status VARCHAR(16) NULL,              -- 'draft' | 'sent' | 'accepted' | 'declined' | 'converted' | 'void'
  invoice_id CHAR(36) NULL,             -- the invoice it became
  issuer_id VARCHAR(64) NULL,              -- which identity (FROM block) it uses
  notes TEXT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_estimates_rev (rev),
  KEY idx_estimates_client (client_id),
  KEY idx_estimates_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS estimate_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  estimate_id CHAR(36) NULL,
  description VARCHAR(200) NULL,
  quantity INT NULL,
  unit_price BIGINT NULL,
  position INT NULL,
  tax_bp INT NULL,
  tax_jurisdiction VARCHAR(60) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_estimate_lines_rev (rev),
  KEY idx_estimate_lines_estimate (estimate_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Vendor bills: the payable side. Paying one writes an expense transaction
-- and stores that row in transaction_id.
CREATE TABLE IF NOT EXISTS bills (
  id CHAR(36) NOT NULL PRIMARY KEY,
  number VARCHAR(40) NULL,
  category_id CHAR(36) NULL,            -- chart mapping: expense category
  client_id CHAR(36) NULL,              -- the vendor contact
  project_id CHAR(36) NULL,
  issue_date DATE NULL,
  due_date DATE NULL,
  currency CHAR(3) NULL,
  tax_bp INT NULL,
  status VARCHAR(16) NULL,              -- 'draft' | 'open' | 'paid' | 'void'
  paid_date DATE NULL,
  account_id CHAR(36) NULL,
  transaction_id CHAR(36) NULL,
  issuer_id VARCHAR(64) NULL,
  po_id CHAR(36) NULL,                  -- purchase order this bill is against
  credit_of CHAR(36) NULL,              -- supplier return: the original bill
  credit_total BIGINT NULL,
  refund_reason VARCHAR(200) NULL,
  notes TEXT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_bills_rev (rev),
  KEY idx_bills_client (client_id),
  KEY idx_bills_project (project_id),
  KEY idx_bills_client_status (client_id, status),
  KEY idx_bills_credit (credit_of),
  KEY idx_bills_po (po_id),
  KEY idx_bills_issue (issue_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  number VARCHAR(40) NULL,
  client_id CHAR(36) NULL,
  project_id CHAR(36) NULL,
  issue_date DATE NULL,
  expiry_date DATE NULL,                -- expected delivery
  currency CHAR(3) NULL,
  amount BIGINT NULL,                   -- cents
  tax_bp INT NULL,
  received_date DATE NULL,
  description VARCHAR(300) NULL,
  status VARCHAR(16) NULL,              -- 'open' | 'received' | 'cancelled'
  bill_id CHAR(36) NULL,                -- bill raised against it
  notes TEXT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_purchase_orders_rev (rev),
  KEY idx_purchase_orders_client (client_id),
  KEY idx_purchase_orders_bill (bill_id),
  KEY idx_purchase_orders_expected (expiry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bill_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  bill_id CHAR(36) NULL,
  description VARCHAR(200) NULL,
  quantity INT NULL,
  unit_price BIGINT NULL,
  position INT NULL,
  category_id CHAR(36) NULL,           -- chart account this line posts to
  product_id CHAR(36) NULL,             -- optional stock item
  refunded_qty INT NULL DEFAULT 0,      -- hundredths already returned
  source_line_id CHAR(36) NULL,         -- original line a credit line returns
  tax_bp INT NULL,
  tax_jurisdiction VARCHAR(60) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_bill_lines_rev (rev),
  KEY idx_bill_lines_bill (bill_id),
  KEY idx_bill_lines_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Instalments against a vendor bill. Each payment is one expense row.
CREATE TABLE IF NOT EXISTS bill_payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  bill_id CHAR(36) NULL,
  account_id CHAR(36) NULL,
  pay_date DATE NULL,
  amount BIGINT NULL,
  transaction_id CHAR(36) NULL,
  transaction_ids VARCHAR(4000) NULL DEFAULT '[]', -- split payment: every register row as JSON
  credit_bill_id CHAR(36) NULL,         -- supplier credit that funded this payment
  method VARCHAR(16) NULL,              -- 'transfer' or 'cheque'
  check_number VARCHAR(24) NULL,        -- cheque number, for the cheque register
  notes VARCHAR(1000) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_bill_payments_rev (rev),
  KEY idx_bill_payments_bill (bill_id),
  KEY idx_bill_payments_credit (credit_bill_id),
  KEY idx_bill_payments_bill_date (bill_id, pay_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) NOT NULL PRIMARY KEY,
  number VARCHAR(40) NULL,
  category_id CHAR(36) NULL,            -- chart mapping: income category
  client_id CHAR(36) NULL,
  project_id CHAR(36) NULL,
  issue_date DATE NULL,
  due_date DATE NULL,
  currency CHAR(3) NULL,
  tax_bp INT NULL,                      -- tax in basis points: 1300 = 13.00%
  discount_type VARCHAR(10) NULL,       -- '' | 'percent' | 'amount'
  discount_value INT NULL DEFAULT 0,     -- basis points for percent, cents for amount
  status VARCHAR(16) NULL,              -- 'draft' | 'sent' | 'void'
  issuer_id VARCHAR(64) NULL,
  channel VARCHAR(20) NULL,             -- '' = office document, 'pos' = till sale
  sent_on DATE NULL,
  last_reminder_on DATE NULL,
  payment_url VARCHAR(500) NULL,
  prices_include_tax TINYINT(1) NULL DEFAULT 0,
  late_fee_bp INT NULL DEFAULT 0,
  refunded_at DATE NULL,                -- set once the customer was refunded
  credit_of CHAR(36) NULL,              -- the invoice a credit note credits
  transaction_id CHAR(36) NULL,         -- the refund register row
  credit_total BIGINT NULL,             -- exact money refunded; note = register row
  refund_reason VARCHAR(200) NULL,      -- why the refund happened
  supplement_of CHAR(36) NULL,          -- supplementary invoice: original invoice id
  notes TEXT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_invoices_rev (rev),
  KEY idx_invoices_client (client_id),
  KEY idx_invoices_project (project_id),
  KEY idx_invoices_client_status (client_id, status),
  KEY idx_invoices_credit (credit_of),
  KEY idx_invoices_issue (issue_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  invoice_id CHAR(36) NULL,
  description VARCHAR(200) NULL,
  quantity INT NULL,                    -- hundredths: 150 = 1.50
  unit_price BIGINT NULL,               -- cents
  position INT NULL,
  category_id CHAR(36) NULL,            -- chart account this line posts to
  taxable TINYINT(1) NULL DEFAULT 1,    -- 0 = tax exempt line
  tax_bp INT NULL,
  tax_jurisdiction VARCHAR(60) NULL,
  product_id CHAR(36) NULL,             -- stock item a till line came from
  refunded_qty INT NULL DEFAULT 0,      -- hundredths already returned
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_invoice_lines_rev (rev),
  KEY idx_invoice_lines_invoice (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Money received. invoice_id is optional so a project deposit can be recorded
-- before any invoice exists.
CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  invoice_id CHAR(36) NULL,
  project_id CHAR(36) NULL,
  account_id CHAR(36) NULL,
  transaction_id CHAR(36) NULL,
  transaction_ids VARCHAR(4000) NULL DEFAULT '[]', -- split payment: every register row as JSON
  pay_date DATE NULL,
  amount BIGINT NULL,                   -- cents, positive = money in
  tendered BIGINT NULL,                 -- cents handed over (cash)
  change_cents BIGINT NULL,             -- cents given back
  method VARCHAR(16) NULL,
  credit_note_id CHAR(36) NULL,         -- payment spends account credit
  notes VARCHAR(1000) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_payments_rev (rev),
  KEY idx_payments_invoice (invoice_id),
  KEY idx_payments_project (project_id),
  KEY idx_payments_invoice_date (invoice_id, pay_date),
  KEY idx_payments_credit_note (credit_note_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Things you sell. Stock is never stored on the row: it is the sum of the
-- movements below, so an edit can never invent or lose units.
CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) NOT NULL PRIMARY KEY,
  sku VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  product_group VARCHAR(60) NULL,
  barcode VARCHAR(80) NULL,
  variant_of CHAR(36) NULL,
  variant_label VARCHAR(80) NULL,
  location VARCHAR(80) NULL DEFAULT 'Main',
  tax_bp INT NULL,
  price BIGINT NULL,                    -- charge price, cents
  cost BIGINT NULL,                     -- unit cost, cents
  income_category_id CHAR(36) NULL,     -- default income ledger for a sale
  expense_category_id CHAR(36) NULL,    -- default expense ledger for a purchase
  reorder_level INT NULL,
  taxable TINYINT(1) NULL,
  track_stock TINYINT(1) NULL,
  active TINYINT(1) NULL,
  notes VARCHAR(1000) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_products_rev (rev),
  KEY idx_products_barcode (barcode),
  KEY idx_products_sku (sku)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every change to stock, including the opening count and each till sale.
CREATE TABLE IF NOT EXISTS stock_movements (
  id CHAR(36) NOT NULL PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  quantity INT NOT NULL,                -- units: + received, - sold
  reason VARCHAR(16) NULL,              -- opening | purchase | sale | adjustment | return
  unit_cost BIGINT NULL,                -- cents, the cost at the time
  ref_id VARCHAR(64) NULL,              -- invoice id for a sale
  location VARCHAR(80) NULL DEFAULT 'Main',
  move_date DATE NULL,
  notes VARCHAR(1000) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_stock_movements_rev (rev),
  KEY idx_stock_movements_product (product_id),
  KEY idx_stock_movements_ref (ref_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------ later additions

-- The lines behind a recurring invoice template. Recurring expenses keep using
-- the header-only fields above.
CREATE TABLE IF NOT EXISTS recurring_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  recurring_id CHAR(36) NULL,
  description VARCHAR(200) NULL,
  quantity INT NULL,
  unit_price BIGINT NULL,
  tax_bp INT NULL,
  position INT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_recurring_lines_rev (rev),
  KEY idx_recurring_lines_recurring (recurring_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What a purchase order asked for, and how much has arrived. A PO with any
-- received quantity but not all of it is 'partial'.
CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id CHAR(36) NOT NULL PRIMARY KEY,
  po_id CHAR(36) NULL,
  product_id CHAR(36) NULL,
  description VARCHAR(200) NULL,
  quantity INT NULL,
  quantity_received INT NULL DEFAULT 0,
  unit_cost BIGINT NULL,
  tax_bp INT NULL,
  position INT NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_purchase_order_lines_rev (rev),
  KEY idx_purchase_order_lines_po (po_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Files attached to an invoice, bill, PO or contact. content is a data URL, so
-- the row travels with the normal sync payload; the client keeps it small.
CREATE TABLE IF NOT EXISTS attachments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  entity_type VARCHAR(40) NULL,
  entity_id CHAR(36) NULL,
  name VARCHAR(160) NULL,
  mime VARCHAR(120) NULL,
  size INT NULL,
  sha256 CHAR(64) NULL,
  crc32 CHAR(8) NULL,
  content MEDIUMTEXT NULL,
  notes VARCHAR(1000) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_attachments_rev (rev),
  KEY idx_attachments_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NULL,
  role VARCHAR(16) NULL,
  email VARCHAR(160) NULL,
  pin_hash VARCHAR(128) NULL,
  active TINYINT(1) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_staff_rev (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A saved bank reconciliation. transaction_ids is a JSON array of the rows
-- marked cleared at that statement date.
CREATE TABLE IF NOT EXISTS reconciliations (
  id CHAR(36) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NULL,
  statement_date DATE NULL,
  statement_balance BIGINT NULL,
  cleared_balance BIGINT NULL,
  difference BIGINT NULL,
  transaction_ids MEDIUMTEXT NULL,
  notes VARCHAR(1000) NULL,
  rev BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  KEY idx_reconciliations_rev (rev),
  KEY idx_reconciliations_account (account_id, statement_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every accepted outbox operation, so a retry after a lost response cannot
-- apply the same client operation twice.
CREATE TABLE IF NOT EXISTS sync_ops (
  op_id VARCHAR(64) NOT NULL PRIMARY KEY,
  rev BIGINT UNSIGNED NOT NULL,
  applied_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only server audit trail. The actor comes from a client header and is
-- a display name, not an authenticated identity; the shared API token remains
-- the actual credential.
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  rev BIGINT UNSIGNED NOT NULL,
  actor VARCHAR(120) NULL,
  entity VARCHAR(40) NULL,
  entity_id CHAR(36) NULL,
  action VARCHAR(16) NULL,
  summary VARCHAR(300) NULL,
  -- { field: { before, after } } for the fields this operation changed.
  detail_json MEDIUMTEXT NULL,
  created_at DATETIME(3) NOT NULL,
  KEY idx_audit_log_rev (rev),
  KEY idx_audit_log_entity (entity, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

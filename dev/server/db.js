import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));

const database = process.env.DB_NAME || 'moneycraft';
if (!/^[A-Za-z0-9_]+$/.test(database)) {
  throw new Error(`DB_NAME "${database}" must contain only letters, digits and underscores`);
}

export const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database,
};

export const pool = mysql.createPool({
  ...dbConfig,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || 5),
  charset: 'utf8mb4',
  // Hand DATETIME back as 'YYYY-MM-DD HH:MM:SS.mmm' strings so we control
  // timezone conversion in one place (see mysqlNow / toApi in repo.js).
  dateStrings: true,
});

/**
 * Create the database if it is missing, then apply db/schema.sql.
 * Safe to run on every boot; all statements are idempotent.
 */
export async function ensureSchema() {
  const admin = await mysql.createConnection({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
  });
  try {
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await admin.end();
  }

  const sql = await fs.readFile(path.join(here, '..', 'db', 'schema.sql'), 'utf8');
  const statements = splitSqlStatements(sql);

  const conn = await pool.getConnection();
  try {
    for (const statement of statements) await conn.query(statement);
    // CREATE TABLE IF NOT EXISTS never changes an existing table, so columns
    // added after a database was first created are applied here.
    for (const { table, column, ddl } of ADDED_COLUMNS) {
      const [rows] = await conn.query(
        `SELECT 1 FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [database, table, column],
      );
      if (!rows.length) await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${ddl}`);
    }
    // A fresh install gets these from schema.sql; an upgraded database needs
    // them added, or it quietly differs from a new one.
    for (const { table, index, ddl } of ADDED_INDEXES) {
      const [rows] = await conn.query(
        `SELECT 1 FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
        [database, table, index],
      );
      if (!rows.length) await conn.query(`ALTER TABLE \`${table}\` ADD ${ddl}`);
    }
  } finally {
    conn.release();
  }

  return database;
}

/** Columns added to schema.sql after the first release. */
/**
 * Split schema.sql into statements. Strip line comments first, because a
 * comment may itself contain a semicolon ("Money is integer cents;
 * quantities…"); splitting first would turn the rest of it into SQL.
 */
export function splitSqlStatements(sql) {
  return sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

export const ADDED_COLUMNS = [
  { table: 'audit_log', column: 'detail_json', ddl: 'MEDIUMTEXT NULL' },
  { table: 'budgets', column: 'rollover', ddl: 'TINYINT(1) NULL DEFAULT 0' },
  { table: 'clients', column: 'kind', ddl: "VARCHAR(16) NULL DEFAULT 'customer'" },
  { table: 'clients', column: 'account_number', ddl: 'VARCHAR(60) NULL' },
  { table: 'transactions', column: 'contact_id', ddl: 'CHAR(36) NULL' },
  { table: 'transactions', column: 'transfer_id', ddl: 'VARCHAR(64) NULL' },
  { table: 'payments', column: 'transaction_id', ddl: 'CHAR(36) NULL' },
  { table: 'payments', column: 'transaction_ids', ddl: "VARCHAR(4000) NULL DEFAULT '[]'" },
  { table: 'bill_payments', column: 'transaction_ids', ddl: "VARCHAR(4000) NULL DEFAULT '[]'" },
  { table: 'payments', column: 'tendered', ddl: 'BIGINT NULL' },
  { table: 'payments', column: 'change_cents', ddl: 'BIGINT NULL' },
  { table: 'invoice_lines', column: 'taxable', ddl: 'TINYINT(1) NULL DEFAULT 1' },
  { table: 'invoice_lines', column: 'product_id', ddl: 'CHAR(36) NULL' },
  { table: 'invoice_lines', column: 'category_id', ddl: 'CHAR(36) NULL' },
  { table: 'invoice_lines', column: 'refunded_qty', ddl: 'INT NULL DEFAULT 0' },
  { table: 'invoices', column: 'refunded_at', ddl: 'DATE NULL' },
  { table: 'invoices', column: 'channel', ddl: 'VARCHAR(20) NULL' },
  { table: 'invoices', column: 'discount_type', ddl: 'VARCHAR(10) NULL' },
  { table: 'invoices', column: 'discount_value', ddl: 'INT NULL DEFAULT 0' },
  { table: 'invoices', column: 'credit_of', ddl: 'CHAR(36) NULL' },
  { table: 'invoices', column: 'transaction_id', ddl: 'CHAR(36) NULL' },
  { table: 'invoices', column: 'credit_total', ddl: 'BIGINT NULL' },
  { table: 'invoices', column: 'refund_reason', ddl: 'VARCHAR(200) NULL' },
  { table: 'invoices', column: 'supplement_of', ddl: 'CHAR(36) NULL' },
  { table: 'accounts', column: 'code', ddl: 'VARCHAR(16) NULL' },
  { table: 'categories', column: 'code', ddl: 'VARCHAR(16) NULL' },
  { table: 'invoices', column: 'issuer_id', ddl: 'VARCHAR(64) NULL' },
  { table: 'estimates', column: 'issuer_id', ddl: 'VARCHAR(64) NULL' },
  { table: 'bills', column: 'issuer_id', ddl: 'VARCHAR(64) NULL' },
  { table: 'clients', column: 'credit_limit', ddl: 'BIGINT NULL DEFAULT 0' },
  { table: 'bills', column: 'po_id', ddl: 'CHAR(36) NULL' },
  { table: 'bills', column: 'credit_of', ddl: 'CHAR(36) NULL' },
  { table: 'bills', column: 'credit_total', ddl: 'BIGINT NULL' },
  { table: 'bills', column: 'refund_reason', ddl: 'VARCHAR(200) NULL' },
  { table: 'payments', column: 'credit_note_id', ddl: 'CHAR(36) NULL' },
  { table: 'bill_payments', column: 'credit_bill_id', ddl: 'CHAR(36) NULL' },
  { table: 'bill_payments', column: 'method', ddl: 'VARCHAR(16) NULL' },
  { table: 'bill_payments', column: 'check_number', ddl: 'VARCHAR(24) NULL' },
  { table: 'accounts', column: 'overdraft_limit', ddl: 'BIGINT NULL DEFAULT 0' },
  { table: 'bill_lines', column: 'product_id', ddl: 'CHAR(36) NULL' },
  { table: 'products', column: 'income_category_id', ddl: 'CHAR(36) NULL' },
  { table: 'products', column: 'expense_category_id', ddl: 'CHAR(36) NULL' },
  { table: 'bill_lines', column: 'category_id', ddl: 'CHAR(36) NULL' },
  { table: 'bill_lines', column: 'refunded_qty', ddl: 'INT NULL DEFAULT 0' },
  { table: 'bill_lines', column: 'source_line_id', ddl: 'CHAR(36) NULL' },
  { table: 'accounts', column: 'reconciled_through', ddl: 'DATE NULL' },
  { table: 'transactions', column: 'import_hash', ddl: 'VARCHAR(200) NULL' },
  { table: 'transactions', column: 'check_number', ddl: 'VARCHAR(24) NULL' },
  { table: 'recurring', column: 'kind', ddl: "VARCHAR(16) NULL DEFAULT 'expense'" },
  { table: 'recurring', column: 'client_id', ddl: 'CHAR(36) NULL' },
  { table: 'recurring', column: 'tax_bp', ddl: 'INT NULL DEFAULT 0' },
  { table: 'purchase_orders', column: 'tax_bp', ddl: 'INT NULL DEFAULT 0' },
  { table: 'purchase_orders', column: 'received_date', ddl: 'DATE NULL' },
  { table: 'bill_lines', column: 'tax_bp', ddl: 'INT NULL' },
  { table: 'bill_lines', column: 'tax_jurisdiction', ddl: 'VARCHAR(60) NULL' },
  { table: 'invoices', column: 'sent_on', ddl: 'DATE NULL' },
  { table: 'invoices', column: 'last_reminder_on', ddl: 'DATE NULL' },
  { table: 'invoices', column: 'payment_url', ddl: 'VARCHAR(500) NULL' },
  { table: 'invoices', column: 'prices_include_tax', ddl: 'TINYINT(1) NULL DEFAULT 0' },
  { table: 'invoices', column: 'late_fee_bp', ddl: 'INT NULL DEFAULT 0' },
  { table: 'invoice_lines', column: 'tax_bp', ddl: 'INT NULL' },
  { table: 'invoice_lines', column: 'tax_jurisdiction', ddl: 'VARCHAR(60) NULL' },
  { table: 'estimate_lines', column: 'tax_bp', ddl: 'INT NULL' },
  { table: 'estimate_lines', column: 'tax_jurisdiction', ddl: 'VARCHAR(60) NULL' },
  { table: 'products', column: 'barcode', ddl: 'VARCHAR(80) NULL' },
  { table: 'products', column: 'variant_of', ddl: 'CHAR(36) NULL' },
  { table: 'products', column: 'variant_label', ddl: 'VARCHAR(80) NULL' },
  { table: 'products', column: 'location', ddl: "VARCHAR(80) NULL DEFAULT 'Main'" },
  { table: 'products', column: 'tax_bp', ddl: 'INT NULL' },
  { table: 'stock_movements', column: 'location', ddl: "VARCHAR(80) NULL DEFAULT 'Main'" },
  { table: 'attachments', column: 'sha256', ddl: 'CHAR(64) NULL' },
  { table: 'attachments', column: 'crc32', ddl: 'CHAR(8) NULL' },
  { table: 'categories', column: 'category_group', ddl: 'VARCHAR(40) NULL' },
  { table: 'transactions', column: 'tax_cents', ddl: 'BIGINT NULL DEFAULT 0' },
  { table: 'transactions', column: 'split_group_id', ddl: 'VARCHAR(64) NULL' },
  { table: 'accounts', column: 'interest_rate_bp', ddl: 'INT NULL DEFAULT 0' },
  { table: 'plans', column: 'tax_cents', ddl: 'BIGINT NULL DEFAULT 0' },
  { table: 'invoices', column: 'category_id', ddl: 'CHAR(36) NULL' },
  { table: 'bills', column: 'category_id', ddl: 'CHAR(36) NULL' },
];

/** Indexes added to schema.sql after the first release. */
export const ADDED_INDEXES = [
  { table: 'transactions', index: 'idx_transactions_contact', ddl: 'INDEX idx_transactions_contact (contact_id)' },
  { table: 'transactions', index: 'idx_transactions_category_date', ddl: 'INDEX idx_transactions_category_date (category_id, tx_date)' },
  { table: 'clients', index: 'idx_clients_name', ddl: 'INDEX idx_clients_name (name)' },
  { table: 'bills', index: 'idx_bills_client_status', ddl: 'INDEX idx_bills_client_status (client_id, status)' },
  { table: 'bills', index: 'idx_bills_credit', ddl: 'INDEX idx_bills_credit (credit_of)' },
  { table: 'bills', index: 'idx_bills_po', ddl: 'INDEX idx_bills_po (po_id)' },
  { table: 'bills', index: 'idx_bills_issue', ddl: 'INDEX idx_bills_issue (issue_date)' },
  { table: 'bill_payments', index: 'idx_bill_payments_credit', ddl: 'INDEX idx_bill_payments_credit (credit_bill_id)' },
  { table: 'bill_payments', index: 'idx_bill_payments_bill_date', ddl: 'INDEX idx_bill_payments_bill_date (bill_id, pay_date)' },
  { table: 'purchase_orders', index: 'idx_purchase_orders_bill', ddl: 'INDEX idx_purchase_orders_bill (bill_id)' },
  { table: 'purchase_orders', index: 'idx_purchase_orders_expected', ddl: 'INDEX idx_purchase_orders_expected (expiry_date)' },
  { table: 'invoices', index: 'idx_invoices_client_status', ddl: 'INDEX idx_invoices_client_status (client_id, status)' },
  { table: 'invoices', index: 'idx_invoices_credit', ddl: 'INDEX idx_invoices_credit (credit_of)' },
  { table: 'invoices', index: 'idx_invoices_issue', ddl: 'INDEX idx_invoices_issue (issue_date)' },
  { table: 'payments', index: 'idx_payments_invoice_date', ddl: 'INDEX idx_payments_invoice_date (invoice_id, pay_date)' },
  { table: 'payments', index: 'idx_payments_credit_note', ddl: 'INDEX idx_payments_credit_note (credit_note_id)' },
  { table: 'accounts', index: 'idx_accounts_type', ddl: 'INDEX idx_accounts_type (type)' },
  { table: 'bill_lines', index: 'idx_bill_lines_product', ddl: 'INDEX idx_bill_lines_product (product_id)' },
  { table: 'transactions', index: 'idx_transactions_import', ddl: 'INDEX idx_transactions_import (import_hash)' },
  { table: 'transactions', index: 'idx_transactions_split', ddl: 'INDEX idx_transactions_split (split_group_id)' },
  { table: 'products', index: 'idx_products_barcode', ddl: 'INDEX idx_products_barcode (barcode)' },
];

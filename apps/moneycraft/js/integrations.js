// A home for the connections this app deliberately does not ship yet.
//
// Nothing here talks to a network. Each entry says what the integration would
// unlock, what it would need before it can exist, and where it would plug in,
// so a future pass has a place to start instead of an empty gap. Anything with
// a secret belongs on the optional Node server (dev/.env), never in js/.

export const INTEGRATIONS = [
  {
    id: 'email',
    name: 'Email receipts and statements',
    status: 'planned',
    slot: 'POS → receipt, Contacts → statement',
    needs: ['An SMTP account or API key on the server', 'A verified sending domain'],
    unlocks:
      'Email a receipt straight from the till and send statements without printing. Today the till hands the receipt to your mail app.',
  },
  {
    id: 'card-payments',
    name: 'Card payments at the till',
    status: 'planned',
    slot: 'POS → payment method',
    needs: ['A payment provider account (e.g. Stripe Terminal)', 'HTTPS and a public callback', 'Card-reader hardware'],
    unlocks:
      'Take the card in the till and have the sale, fee and payout written into the register automatically.',
  },
  {
    id: 'bank-feed',
    name: 'Bank and card feeds',
    status: 'planned',
    slot: 'Import → live feed',
    needs: ['Plaid or an Open Banking provider', 'Public HTTPS callback', 'Per-institution consent'],
    unlocks:
      'Pull transactions and balances automatically instead of importing CSV, QIF or OFX. The importers already skip duplicates, so a feed can share the same matcher.',
  },
  {
    id: 'shop',
    name: 'Online shop orders',
    status: 'planned',
    slot: 'Invoices ← orders, stock movements',
    needs: ['A Shopify / WooCommerce store', 'Store API credentials on the server'],
    unlocks:
      'Turn web orders into paid invoices and take the stock out, so the till and the shop share one count.',
  },
  {
    id: 'accounting',
    name: 'Accounting export',
    status: 'planned',
    slot: 'Reports → export',
    needs: ['A QuickBooks / Xero developer app', 'OAuth credentials'],
    unlocks:
      'Push invoices, bills and payments to an accountant’s ledger. Until then, the CSV exports and the MariaDB tables are the export.',
  },
  {
    id: 'investments',
    name: 'Investments and prices',
    status: 'planned',
    slot: 'New account type + securities',
    needs: ['A price source (or manual price entry)', 'Security, lot and price tables'],
    unlocks:
      'Holdings, market value and capital gains. The register and reports would need prices dated per security.',
  },
  {
    id: 'users',
    name: 'Users, roles and two-factor login',
    status: 'planned',
    slot: 'PHP gate + /api',
    needs: ['Server-side sessions for the API', 'A user table on the server'],
    unlocks:
      'More than one person, with permissions and an audit trail. Today the PHP gate is one shared password and the API is open on the network.',
  },
  {
    id: 'ai',
    name: 'AI assistant',
    status: 'not-planned',
    slot: '—',
    needs: ['A model provider key', 'An opt-in for sending data off the machine'],
    unlocks:
      'Answer questions and propose changes. Deliberately left out: the app works without a network or a key, and financial data should not leave the folder by default.',
  },
  {
    id: 'themes',
    name: 'Themes and translations',
    status: 'not-planned',
    slot: 'app.css / strings',
    needs: ['A string catalogue and a theme switcher'],
    unlocks:
      'Light/dark palettes and another language. No build step today, so this is a larger change than it looks.',
  },
];

export function integrationById(id) {
  return INTEGRATIONS.find((entry) => entry.id === id) ?? null;
}

/**
 * The shape a real adapter would take. Kept here as the contract, not as a
 * stub that pretends to be connected.
 */
export const ADAPTER_CONTRACT = {
  id: 'string',
  label: 'string',
  capabilities: ['read', 'write'],
  connect: 'async (config) => void',
  pull: 'async (cursor) => { rows, cursor }',
  push: 'async (rows) => { applied }',
};

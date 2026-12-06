// Search that understands more than one word: AND/OR/NOT, parentheses,
// quoted phrases and field filters (payee:, category:, amount>, date>=).
// Also the spending "trending" maths and the record list used by the Search
// page. Pure data and functions, so it can be checked without a browser.

import { fmtDate, monthKey, shiftMonth, todayISO } from './lib.js';
import * as model from './model.js';
import { accountTypeClassLabel, accountTypeLabel } from './accountTypes.js';

export const SEARCH_FIELDS = [
  'payee',
  'note',
  'number',
  'account',
  'category',
  'contact',
  'project',
  'type',
  'status',
  'cleared',
  'name',
  'amount',
  'date',
];

const FIELD_HELP =
  'payee:, note:, number:, account:, category:, contact:, project:, type:, status:, cleared:, name:, amount>, date>=';

class QueryError extends Error {}

/* ------------------------------------------------------------- tokenising */

function tokenize(text) {
  const tokens = [];
  let at = 0;

  while (at < text.length) {
    const char = text[at];
    if (/\s/.test(char)) {
      at += 1;
      continue;
    }
    if (char === '(') {
      tokens.push({ type: 'LPAREN' });
      at += 1;
      continue;
    }
    if (char === ')') {
      tokens.push({ type: 'RPAREN' });
      at += 1;
      continue;
    }
    if (char === '!') {
      tokens.push({ type: 'NOT' });
      at += 1;
      continue;
    }
    if (char === '"') {
      const end = text.indexOf('"', at + 1);
      if (end < 0) return { error: 'A quoted phrase is missing its closing quote.' };
      tokens.push({ type: 'TERM', text: text.slice(at + 1, end), phrase: true });
      at = end + 1;
      continue;
    }

    // A word may contain a quoted part, as in payee:"Acme Ltd".
    let value = '';
    let quoted = false;
    while (at < text.length && !/\s/.test(text[at]) && text[at] !== '(' && text[at] !== ')') {
      if (text[at] === '"') {
        const end = text.indexOf('"', at + 1);
        if (end < 0) return { error: 'A quoted phrase is missing its closing quote.' };
        value += text.slice(at + 1, end);
        quoted = true;
        at = end + 1;
        continue;
      }
      value += text[at];
      at += 1;
    }

    // -refund is a convenience for NOT refund; -12 stays a plain word.
    if (!quoted && value.startsWith('-') && value.length > 1 && !/^-\d/.test(value)) {
      tokens.push({ type: 'NOT' });
      value = value.slice(1);
    }

    const upper = value.toUpperCase();
    if (!quoted && (upper === 'AND' || value === '&&')) tokens.push({ type: 'AND' });
    else if (!quoted && (upper === 'OR' || value === '||')) tokens.push({ type: 'OR' });
    else if (!quoted && upper === 'NOT') tokens.push({ type: 'NOT' });
    // A quoted part inside a word (payee:"Acme Ltd") keeps field parsing; only
    // a token that is entirely a quote is a phrase.
    else tokens.push({ type: 'TERM', text: value, phrase: false });
  }

  return { tokens };
}

/* --------------------------------------------------------------- parsing */

function parseTerm(token) {
  if (!token.phrase) {
    const compare = /^(amount|date)\s*(>=|<=|>|<|=)\s*(.+)$/i.exec(token.text);
    if (compare) {
      return { field: compare[1].toLowerCase(), op: compare[2], value: compare[3] };
    }
    const field = /^([a-z][a-z0-9_-]*):(.*)$/i.exec(token.text);
    if (field) {
      const name = field[1].toLowerCase();
      if (!SEARCH_FIELDS.includes(name)) {
        throw new QueryError(
          `Unknown field "${name}". Try ${FIELD_HELP}. Or quote the whole phrase.`,
        );
      }
      return { field: name, op: ':', value: field[2] };
    }
  }
  return { text: token.text };
}

function parse(tokens) {
  let at = 0;
  const peek = () => tokens[at];
  const fail = (message) => {
    throw new QueryError(message);
  };

  function parseOr() {
    let node = parseAnd();
    while (peek()?.type === 'OR') {
      at += 1;
      node = { kind: 'or', left: node, right: parseAnd() };
    }
    return node;
  }

  function parseAnd() {
    let node = parseUnary();
    for (;;) {
      const token = peek();
      if (!token || token.type === 'OR' || token.type === 'RPAREN') break;
      if (token.type === 'AND') at += 1;
      node = { kind: 'and', left: node, right: parseUnary() };
    }
    return node;
  }

  function parseUnary() {
    const token = peek();
    if (!token) fail('That search ends with an operator.');
    if (token.type === 'NOT') {
      at += 1;
      return { kind: 'not', child: parseUnary() };
    }
    if (token.type === 'LPAREN') {
      at += 1;
      if (peek()?.type === 'RPAREN') fail('There is an empty pair of parentheses.');
      const node = parseOr();
      if (peek()?.type !== 'RPAREN') fail('A "(" has no matching ")".');
      at += 1;
      return node;
    }
    if (token.type === 'TERM') {
      at += 1;
      return { kind: 'term', ...parseTerm(token) };
    }
    fail(`Unexpected "${token.text || token.type}".`);
    return null;
  }

  const ast = parseOr();
  if (at < tokens.length) fail('A ")" has no matching "(".');
  return ast;
}

/* ------------------------------------------------------------- comparing */

function numberFrom(value) {
  const cleaned = String(value ?? '')
    .replace(/[^0-9.-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

/** 2026 -> whole year, 2026-07 -> whole month, otherwise the date itself. */
function dateBound(value, side) {
  const text = String(value ?? '').trim();
  if (/^\d{4}$/.test(text)) return side === 'from' ? `${text}-01-01` : `${text}-12-31`;
  if (/^\d{4}-\d{2}$/.test(text)) return side === 'from' ? `${text}-01` : `${text}-31`;
  return text;
}

function textHas(value, needle) {
  if (value === undefined || value === null) return false;
  return String(value).toLowerCase().includes(String(needle).toLowerCase());
}

function termMatches(term, record) {
  const fields = record?.fields || {};
  const haystack = (Array.isArray(record?.text) ? record.text : [record?.text])
    .filter((part) => part !== undefined && part !== null && part !== '')
    .join(' \n ')
    .toLowerCase();

  if (term.text !== undefined) return haystack.includes(term.text.toLowerCase());

  const field = fields[term.field];
  if (field === undefined || field === null || field === '') return false;

  if (term.field === 'amount') {
    const left = Number(field);
    const right = numberFrom(term.value);
    if (!Number.isFinite(left) || right === null) return false;
    if (term.op === '>') return left > right;
    if (term.op === '>=') return left >= right;
    if (term.op === '<') return left < right;
    if (term.op === '<=') return left <= right;
    return Math.abs(left - right) < 0.005;
  }

  if (term.field === 'date') {
    const left = String(field).slice(0, 10);
    if (term.op === ':') return left.startsWith(String(term.value).trim());
    if (term.op === '=') return left === dateBound(term.value, 'from');
    if (term.op === '>=') return left >= dateBound(term.value, 'from');
    if (term.op === '>') return left > dateBound(term.value, 'from');
    if (term.op === '<=') return left <= dateBound(term.value, 'to');
    if (term.op === '<') return left < dateBound(term.value, 'to');
    return left.startsWith(String(term.value).trim());
  }

  return textHas(field, term.value);
}

function evaluate(node, record) {
  if (node.kind === 'and') return evaluate(node.left, record) && evaluate(node.right, record);
  if (node.kind === 'or') return evaluate(node.left, record) || evaluate(node.right, record);
  if (node.kind === 'not') return !evaluate(node.child, record);
  return termMatches(node, record);
}

/**
 * Compile a query once, then test records. A record is
 * `{ text: [searchable strings], fields: { payee, amount, date, ... } }`.
 * Invalid syntax comes back as `error` (and matches nothing) rather than
 * throwing, so a half-typed search never breaks the page.
 */
export function compileQuery(raw) {
  const text = String(raw ?? '').trim();
  if (!text) {
    return { empty: true, ok: true, error: '', test: () => true };
  }
  try {
    const { tokens, error } = tokenize(text);
    if (error) return { empty: false, ok: false, error, test: () => false };
    const ast = parse(tokens);
    return { empty: false, ok: true, error: '', test: (record) => evaluate(ast, record) };
  } catch (err) {
    return {
      empty: false,
      ok: false,
      error: err instanceof QueryError ? err.message : 'That search could not be read.',
      test: () => false,
    };
  }
}

/* --------------------------------------------------------------- records */

/** A transaction as the search engine sees it. `lookups` resolves ids to names. */
export function transactionRecord(tx, lookups = {}) {
  const category = lookups.categoryName?.(tx.categoryId) || '';
  const account = lookups.accountName?.(tx.accountId) || '';
  const contact = lookups.contactName?.(tx.contactId) || '';
  const project = lookups.projectName?.(tx.projectId) || '';
  return {
    text: [
      tx.payee,
      tx.notes,
      tx.checkNumber,
      category,
      account,
      contact,
      project,
      tx.transferId ? 'transfer' : '',
      tx.cleared ? 'cleared' : 'pending',
    ],
    fields: {
      payee: tx.payee,
      note: tx.notes,
      number: tx.checkNumber,
      account,
      category,
      contact,
      project,
      type: tx.transferId ? 'transfer' : tx.amount > 0 ? 'income' : 'expense',
      cleared: tx.cleared ? 'cleared' : 'pending',
      amount: Math.abs(Number(tx.amount) || 0) / 100,
      date: String(tx.date || '').slice(0, 10),
    },
  };
}

/* ---------------------------------------------------------------- trends */

function movementRows(current, previous, nameFor, limit) {
  const keys = new Set([...current.keys(), ...previous.keys()]);
  return [...keys]
    .map((key) => {
      const now = current.get(key) || 0;
      const before = previous.get(key) || 0;
      const change = now - before;
      return {
        id: key,
        name: nameFor(key),
        current: now,
        previous: before,
        change,
        percent: before > 0 ? Math.round((change / before) * 100) : null,
        direction:
          before === 0 && now > 0
            ? 'new'
            : now === 0 && before > 0
              ? 'gone'
              : change > 0
                ? 'up'
                : change < 0
                  ? 'down'
                  : 'flat',
      };
    })
    .filter((row) => row.current || row.previous)
    .sort(
      (a, b) =>
        Math.abs(b.change) - Math.abs(a.change) ||
        b.current - a.current ||
        a.name.localeCompare(b.name),
    )
    .slice(0, Math.max(1, limit));
}

/**
 * Spending this month against last month, by category and by payee. Only money
 * out counts, transfers are ignored, and rows are ordered by the size of the
 * move so the biggest change is first.
 */
export function spendingTrends(data = {}, { month = monthKey(todayISO()), limit = 6 } = {}) {
  const previousMonth = shiftMonth(month, -1);
  const categories = new Map((data.categories || []).map((row) => [row.id, row.name]));
  const categoryNow = new Map();
  const categoryBefore = new Map();
  const payeeNow = new Map();
  const payeeBefore = new Map();
  const payeeNames = new Map();

  const add = (map, key, amount) => map.set(key, (map.get(key) || 0) + amount);

  for (const tx of data.transactions || []) {
    if (tx.deleted || tx.transferId || !(Number(tx.amount) < 0)) continue;
    const key = monthKey(String(tx.date || '').slice(0, 10));
    if (key !== month && key !== previousMonth) continue;
    const spent = Math.abs(Number(tx.amount) || 0);
    add(key === month ? categoryNow : categoryBefore, tx.categoryId || '', spent);

    const payee = String(tx.payee || '').trim();
    if (!payee) continue;
    const payeeKey = payee.toLowerCase();
    payeeNames.set(payeeKey, payeeNames.get(payeeKey) || payee);
    add(key === month ? payeeNow : payeeBefore, payeeKey, spent);
  }

  const sum = (map) => [...map.values()].reduce((total, value) => total + value, 0);

  return {
    month,
    previousMonth,
    currentTotal: sum(categoryNow),
    previousTotal: sum(categoryBefore),
    categories: movementRows(
      categoryNow,
      categoryBefore,
      (id) => categories.get(id) || 'Uncategorised',
      limit,
    ),
    payees: movementRows(payeeNow, payeeBefore, (key) => payeeNames.get(key) || key, limit),
  };
}

/* ----------------------------------------------------------- recent list */

const RECENT_KEY = 'moneycraft.search.recent';
const RECENT_LIMIT = 6;

export function loadRecentSearches(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list)
      ? list.filter((item) => typeof item === 'string' && item.trim()).slice(0, RECENT_LIMIT)
      : [];
  } catch {
    return [];
  }
}

export function rememberSearch(query, storage = globalThis.localStorage) {
  const text = String(query || '').trim();
  if (!text) return loadRecentSearches(storage);
  const next = [text, ...loadRecentSearches(storage).filter((item) => item !== text)].slice(
    0,
    RECENT_LIMIT,
  );
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* private mode: recent searches are a nicety */
  }
  return next;
}

export function clearRecentSearches(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(RECENT_KEY);
  } catch {
    /* nothing to clear */
  }
}

/* ------------------------------------------------------------ everything */

/**
 * One query across the records someone is most likely to be looking for.
 * Groups keep their own counts and link back to the page that owns them; the
 * first six rows of each are enough to see whether it found the right thing.
 */
export function searchAll(data = {}, query = '') {
  const compiled = compileQuery(query);
  if (compiled.empty || compiled.error) return { error: compiled.error, groups: [], total: 0 };

  const categoryName = (id) => data.categories?.find((row) => row.id === id)?.name || '';
  const accountName = (id) => data.accounts?.find((row) => row.id === id)?.name || '';
  const contactName = (id) => data.clients?.find((row) => row.id === id)?.name || '';
  const projectName = (id) => data.projects?.find((row) => row.id === id)?.name || '';
  const currency = data.accounts?.[0]?.currency || 'USD';
  const groups = [];

  const push = (key, title, route, rows) => {
    const matched = rows.filter((row) => compiled.test(row.record));
    if (!matched.length) return;
    groups.push({
      key,
      title,
      route,
      total: matched.length,
      more: Math.max(0, matched.length - 6),
      items: matched.slice(0, 6).map((row) => row.item),
    });
  };

  push(
    'transactions',
    'Transactions',
    'transactions',
    (data.transactions || [])
      .filter((tx) => !tx.deleted)
      .map((tx) => {
        const payee = String(tx.payee || '').replace(/"/g, '').trim();
        return {
          record: transactionRecord(tx, { categoryName, accountName, contactName, projectName }),
          item: {
            id: tx.id,
            title: tx.transferId ? 'Transfer' : tx.payee || '—',
            subtitle: `${fmtDate(tx.date)} · ${
              tx.transferId ? 'Transfer' : categoryName(tx.categoryId) || 'Uncategorised'
            } · ${accountName(tx.accountId) || '—'}`,
            amount: tx.amount,
            href: payee
              ? `#/transactions?q=${encodeURIComponent(`payee:"${payee}"`)}`
              : `#/transactions?account=${tx.accountId}`,
          },
        };
      }),
  );

  push(
    'invoices',
    'Invoices',
    'invoices',
    (data.invoices || [])
      .filter((invoice) => !invoice.deleted)
      .map((invoice) => {
        const totals = model.invoiceTotals(invoice, data.invoiceLines, data.payments);
        const client = contactName(invoice.clientId);
        return {
          record: {
            text: [invoice.number, client, invoice.status, invoice.notes],
            fields: {
              name: invoice.number,
              number: invoice.number,
              contact: client,
              status: invoice.status,
              date: String(invoice.issueDate || '').slice(0, 10),
              amount: Math.abs(Number(totals.due) || 0) / 100,
            },
          },
          item: {
            id: invoice.id,
            title: invoice.number || 'Invoice',
            subtitle: `${client || '—'} · ${invoice.status || 'open'} · due ${fmtDate(invoice.dueDate)}`,
            amount: totals.due,
            href: '#/invoices',
          },
        };
      }),
  );

  push(
    'bills',
    'Bills',
    'bills',
    (data.bills || [])
      .filter((bill) => !bill.deleted)
      .map((bill) => {
        const totals = model.billTotals(bill, data.billLines, data.billPayments);
        const vendor = contactName(bill.clientId);
        return {
          record: {
            text: [bill.number, vendor, bill.status, bill.notes],
            fields: {
              name: bill.number,
              number: bill.number,
              contact: vendor,
              status: bill.status,
              date: String(bill.issueDate || '').slice(0, 10),
              amount: Math.abs(Number(totals.due) || 0) / 100,
            },
          },
          item: {
            id: bill.id,
            title: bill.number || 'Bill',
            subtitle: `${vendor || '—'} · ${bill.status || 'open'} · due ${fmtDate(bill.dueDate)}`,
            amount: totals.due,
            href: '#/bills',
          },
        };
      }),
  );

  push(
    'contacts',
    'Contacts',
    'business',
    (data.clients || [])
      .filter((contact) => !contact.deleted)
      .map((contact) => ({
        record: {
          text: [
            contact.name,
            contact.email,
            contact.phone,
            contact.accountNumber,
            contact.kind,
            contact.notes,
          ],
          fields: {
            name: contact.name,
            contact: contact.name,
            status: contact.kind,
            cleared: contact.accountNumber,
          },
        },
        item: {
          id: contact.id,
          title: contact.name || '—',
          subtitle: [contact.kind, contact.email, contact.phone].filter(Boolean).join(' · '),
          href: '#/business',
        },
      })),
  );

  push(
    'items',
    'Items',
    'items',
    (data.products || [])
      .filter((product) => !product.deleted)
      .map((product) => ({
        record: {
          text: [product.sku, product.barcode, product.name, product.variantLabel, product.group],
          fields: {
            name: product.name,
            number: product.sku,
            status: product.group,
            type: product.variantLabel,
            amount: Math.abs(Number(product.price) || 0) / 100,
          },
        },
        item: {
          id: product.id,
          title: [product.sku, product.name].filter(Boolean).join(' · ') || '—',
          subtitle: [product.group, product.variantLabel, product.barcode].filter(Boolean).join(' · '),
          amount: Number(product.price) || 0,
          href: '#/items',
        },
      })),
  );

  push(
    'accounts',
    'Accounts',
    'transactions',
    (data.accounts || [])
      .filter((account) => !account.deleted)
      .map((account) => ({
        record: {
          text: [
            account.name,
            account.type,
            accountTypeLabel(account.type),
            accountTypeClassLabel(account.type),
            account.code,
            account.currency,
          ],
          fields: {
            name: account.name,
            account: account.name,
            type: `${account.type} ${accountTypeLabel(account.type)} ${accountTypeClassLabel(account.type)}`,
            status: account.archived ? 'archived' : 'active',
            cleared: account.currency,
            amount: Math.abs(model.accountBalance(account, data.transactions)) / 100,
          },
        },
        item: {
          id: account.id,
          title: account.name || '—',
          subtitle: [
            accountTypeLabel(account.type),
            accountTypeClassLabel(account.type),
            account.currency,
            account.code ? `code ${account.code}` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          amount: model.accountBalance(account, data.transactions),
          href: `#/transactions?account=${account.id}`,
        },
      })),
  );

  push(
    'projects',
    'Projects',
    'business',
    (data.projects || [])
      .filter((project) => !project.deleted)
      .map((project) => ({
        record: {
          text: [project.name, projectName(project.clientId), project.notes],
          fields: {
            name: project.name,
            project: project.name,
            contact: contactName(project.clientId),
            status: project.status,
          },
        },
        item: {
          id: project.id,
          title: project.name || '—',
          subtitle: contactName(project.clientId) || '—',
          href: '#/business',
        },
      })),
  );

  return {
    error: '',
    currency,
    groups,
    total: groups.reduce((total, group) => total + group.total, 0),
  };
}

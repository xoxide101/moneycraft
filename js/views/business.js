import {
  dateProblem,
  debounce,
  download,
  el,
  emailProblem,
  fmtDate,
  fmtMoney,
  parseMoney,
  todayISO,
  toCsv,
  uid,
} from '../lib.js';
import * as state from '../state.js';
import * as model from '../model.js';
import { scheduleSync } from '../sync.js';
import { paymentTransactionIds } from '../payments.js';
import { historyLink } from '../audit.js';
import { getBusiness, getIdentity, identityOptions } from '../config.js';
import { banner, button, card, chip, field, input, select, table } from '../ui.js';
import {
  CONTACT_KIND_OPTIONS,
  TX_TAG,
  contactKindLabel,
  normalizeContactKind,
} from '../codes.js';
import { alphaIndex, letterOf, sortRows, sortSelect } from '../sort.js';

const ui = {
  clientEdit: null,
  kindFilter: 'all',
  contactSearch: '',
  contactSort: 'name',
  contactLetter: 'all',
  ledgerContactId: null,
  projectEdit: null,
  openProjectId: null,
  statementClientId: null,
  statementFrom: '',
  statementTo: '',
  statementSide: '',
  error: '',
};

export function render(root, ctx) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  if (ui.error) root.append(banner(ui.error, 'danger'));
  root.append(contactCard(ctx));

  if (ui.ledgerContactId) {
    const contact = state.byId(state.data.clients, ui.ledgerContactId);
    if (contact) root.append(ledgerCard(ctx, contact));
    else ui.ledgerContactId = null;
  }

  if (ui.statementClientId) {
    const client = state.byId(state.data.clients, ui.statementClientId);
    if (client) root.append(statementCard(ctx, client));
    else ui.statementClientId = null;
  }

  root.append(projectCard(ctx, currency));
  if (ui.openProjectId) {
    const project = state.byId(state.data.projects, ui.openProjectId);
    if (project) root.append(projectDetail(ctx, project, currency));
  }
}

/* ------------------------------------------------------------- contacts */

/** Legacy rows have no kind: they were all customers. */
function kindOf(contact) {
  return normalizeContactKind(contact.kind);
}

function kindLabel(contact) {
  return contactKindLabel(contact);
}

function matchesFilter(contact) {
  if (ui.kindFilter === 'all') return true;
  const kind = kindOf(contact);
  return kind === ui.kindFilter || kind === 'both';
}

/** Name, email, phone and account number are all worth searching. */
function matchesSearch(contact) {
  const term = ui.contactSearch.trim().toLowerCase();
  if (!term) return true;
  return [contact.name, contact.email, contact.phone, contact.accountNumber].some((value) =>
    String(value || '').toLowerCase().includes(term),
  );
}

function matchesLetter(contact) {
  if (ui.contactLetter === 'all') return true;
  return letterOf(contact.name) === ui.contactLetter;
}

function contactTable(buildRows) {
  const rows = buildRows();
  return rows.length
    ? table(
        ['Name', 'Type', 'Account #', 'Receivable', 'Quoted', 'Payable', 'Projects', ''],
        rows,
      )
    : el('p', { class: 'muted' }, 'No contacts match this search or filter.');
}

function contactCard(ctx) {
  const editing = ui.clientEdit;
  const draft = editing || {
    name: '',
    kind: 'customer',
    accountNumber: '',
    email: '',
    phone: '',
    address: '',
    notes: '',
    creditLimit: 0,
  };
  const currency = state.data.accounts[0]?.currency || 'USD';

  const save = async () => {
    if (!draft.name.trim()) {
      ui.error = 'A contact needs a name.';
      ctx.refresh();
      return;
    }
    const emailIssue = emailProblem(draft.email);
    if (emailIssue) {
      ui.error = emailIssue;
      ctx.refresh();
      return;
    }
    await state.commit(
      'client',
      {
        id: editing?.id || uid(),
        name: draft.name.trim(),
        kind: draft.kind || 'customer',
        accountNumber: (draft.accountNumber || '').trim(),
        email: draft.email || '',
        phone: draft.phone || '',
        address: draft.address || '',
        notes: draft.notes || '',
        creditLimit: Math.max(0, Number(draft.creditLimit) || 0),
        rev: editing?.rev ?? 0,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
      },
      editing ? 'update' : 'create',
    );
    ui.clientEdit = null;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  // One ledger per contact per repaint, reused by the sort and the row. A
  // contact list sorts on balances often, and a ledger walks every document.
  const ledgers = new Map();
  const ledgerFor = (contact) => {
    if (!ledgers.has(contact.id)) ledgers.set(contact.id, model.contactLedger(contact.id, state.data));
    return ledgers.get(contact.id);
  };

  const buildRows = () => sortRows(
    state.data.clients.filter(matchesFilter).filter(matchesSearch).filter(matchesLetter),
    ui.contactSort,
    ui.contactSort === 'newest' || ui.contactSort === 'receivable' || ui.contactSort === 'payable'
      ? 'desc'
      : 'asc',
    {
      name: (contact) => contact.name || '',
      newest: (contact) => contact.createdAt || '',
      receivable: (contact) => ledgerFor(contact).receivable,
      payable: (contact) => ledgerFor(contact).payable,
    },
  ).map((contact) => {
      const ledger = ledgerFor(contact);
      const projects = state.data.projects.filter((project) => project.clientId === contact.id).length;

      return [
        el(
          'a',
          {
            href: '#',
            onclick: (event) => {
              event.preventDefault();
              ui.ledgerContactId = ui.ledgerContactId === contact.id ? null : contact.id;
              ui.statementClientId = null;
              ctx.refresh();
            },
          },
          contact.name,
        ),
        el(
          'span',
          {},
          chip(kindLabel(contact), kindOf(contact) === 'vendor' ? 'warn' : 'info'),
          model.contactLimit(contact, state.data).exceeded
            ? el('span', { class: 'chip danger' }, ' Paused')
            : null,
        ),
        contact.accountNumber || '—',
        el('span', { class: `num ${ledger.receivable > 0 ? 'amount-pos' : ''}` }, fmtMoney(ledger.receivable, currency)),
        el('span', { class: 'num' }, fmtMoney(ledger.quoted, currency)),
        el('span', { class: `num ${ledger.payable > 0 ? 'amount-neg' : ''}` }, fmtMoney(ledger.payable, currency)),
        el('span', { class: 'num' }, String(projects)),
        el(
          'div',
          { class: 'row-actions' },
          button('Statement', () => {
            ui.statementClientId = contact.id;
            ui.statementFrom = '';
            ui.statementTo = '';
            ui.statementSide = '';
            ui.error = '';
            ctx.refresh();
          }, 'ghost'),
          button('Edit', () => {
            // A copy, so typing in the form cannot change the saved row before
            // Save is pressed (and Cancel really discards).
            ui.clientEdit = { ...contact };
            ui.error = '';
            ctx.refresh();
          }, 'ghost'),
          historyLink('client', contact, contact.name),
          el('button', { class: 'icon-btn', title: 'Delete contact', onclick: () => removeContact(ctx, contact) }, '✕'),
        ),
      ];
    });

  const counts = {
    customer: state.data.clients.filter((contact) => kindOf(contact) !== 'vendor').length,
    vendor: state.data.clients.filter((contact) => kindOf(contact) !== 'customer').length,
  };

  const indexNames = () =>
    state.data.clients.filter(matchesFilter).filter(matchesSearch).map((contact) => contact.name);
  const buildIndex = () =>
    alphaIndex(indexNames(), ui.contactLetter, (letter) => {
      ui.contactLetter = letter;
      ctx.refresh();
    });

  // One rebuild per pause, not per keystroke: every row recomputes a ledger.
  // The letter strip repaints too, so its counts and active letter keep up.
  const runSearch = debounce(() => {
    const container = document.getElementById('contact-list');
    if (container) container.replaceChildren(contactTable(buildRows));
    const indexHost = document.getElementById('contact-index');
    if (indexHost) indexHost.replaceChildren(buildIndex());
  }, 120);

  return card(
    'Contacts',
    el(
      'p',
      { class: 'muted' },
      'One list for customers and vendors. An invoice links a contact as money owed to you; a transaction links one as money you paid out. Use the account number as the reference for either side.',
    ),
    el(
      'div',
      { class: 'form-grid' },
      field('Name', input({ value: draft.name, placeholder: 'Acme Ltd', oninput: (e) => (draft.name = e.target.value) })),
      field('Type', select(
        CONTACT_KIND_OPTIONS,
        draft.kind,
        (value) => (draft.kind = value),
      )),
      field('Account number', input({
        value: draft.accountNumber,
        placeholder: 'Your reference, e.g. ACME-001',
        oninput: (e) => (draft.accountNumber = e.target.value),
      })),
      field('Email', input({ value: draft.email, placeholder: 'billing@acme.com', oninput: (e) => (draft.email = e.target.value) })),
      field('Phone', input({ value: draft.phone, oninput: (e) => (draft.phone = e.target.value) })),
      field('Address', input({ value: draft.address, placeholder: 'Street, city, postcode', oninput: (e) => (draft.address = e.target.value) })),
      field('Credit limit', input({
        value: draft.creditLimit ? (draft.creditLimit / 100).toFixed(2) : '',
        placeholder: '0.00 — no limit',
        inputmode: 'decimal',
        oninput: (e) => (draft.creditLimit = parseMoney(e.target.value) || 0),
      }), 'Approved exposure; 0 means no limit. Over it, the account pauses.'),
    ),
    el(
      'div',
      { class: 'row-actions' },
      editing ? button('Cancel', () => { ui.clientEdit = null; ctx.refresh(); }, 'ghost') : null,
      button(editing ? 'Save contact' : 'Add contact', save, 'primary'),
    ),
    el(
      'div',
      { class: 'toolbar' },
      field(
        'Search',
        input({
          value: ui.contactSearch,
          placeholder: 'Name, email, account #',
          oninput: (event) => {
            ui.contactSearch = event.target.value;
            // A new search can remove the letter that was active, so fall back
            // to All before repainting the list.
            ui.contactLetter = 'all';
            // Only the list repaints, so the caret stays in the field.
            runSearch();
          },
        }),
      ),
      field(
        'Show',
        select(
          [
            { value: 'all', label: `All contacts (${state.data.clients.length})` },
            { value: 'customer', label: `Customers (${counts.customer})` },
            { value: 'vendor', label: `Vendors (${counts.vendor})` },
          ],
          ui.kindFilter,
          (value) => {
            ui.kindFilter = value;
            ui.contactLetter = 'all';
            ctx.refresh();
          },
        ),
      ),
      sortSelect(
        [
          { value: 'name', label: 'Name A–Z' },
          { value: 'newest', label: 'Newest first' },
          { value: 'receivable', label: 'Most receivable' },
          { value: 'payable', label: 'Most payable' },
        ],
        ui.contactSort,
        (value) => {
          ui.contactSort = value;
          ctx.refresh();
        },
      ),
    ),
    el('div', { id: 'contact-index' }, buildIndex()),
    el('div', { id: 'contact-list' }, contactTable(buildRows)),
  );
}

async function removeContact(ctx, contact) {
  const used = state.data.invoices.some((invoice) => invoice.clientId === contact.id);
  if (used) {
    ui.error = 'That contact has invoices. Delete or reassign those invoices first.';
    ctx.refresh();
    return;
  }
  const quoted = state.data.estimates.some((estimate) => estimate.clientId === contact.id);
  if (quoted) {
    ui.error = 'That contact has estimates. Delete or reassign those estimates first.';
    ctx.refresh();
    return;
  }
  if (!confirm(`Delete ${contact.name}? Transactions keep their payee and are only unlinked.`)) return;
  await state.discard('client', contact);
  scheduleSync();
  ctx.refresh();
}

/* --------------------------------------------------------- contact ledger */

/** Everything one contact touches, gathered once for the page and the CSV. */
function ledgerData(contact) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  const ledger = model.contactLedger(contact.id, state.data);
  const allInvoices = state.data.invoices.filter(
    (invoice) => invoice.clientId === contact.id && !invoice.deleted,
  );
  // Credit notes are refund documents; they belong in the refund block, not as
  // invoices with a negative "Still due".
  const invoices = allInvoices
    .filter((invoice) => !invoice.creditOf)
    .sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)));
  const estimates = state.data.estimates
    .filter((estimate) => estimate.clientId === contact.id && !estimate.deleted)
    .sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)));
  const bills = state.data.bills
    .filter((bill) => bill.clientId === contact.id && !bill.deleted)
    .sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)));
  const invoiceIds = new Set(allInvoices.map((row) => row.id));
  const payments = state.data.payments
    .filter((payment) => payment.invoiceId && invoiceIds.has(payment.invoiceId) && !payment.deleted)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const transactions = state.data.transactions
    .filter((tx) => tx.contactId === contact.id && !tx.deleted)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // Refunds read oldest first, matched back to the invoice they credit.
  const creditNotes = invoices
    .flatMap((invoice) => model.creditNotesFor(invoice.id, allInvoices))
    .sort(
      (a, b) =>
        String(a.issueDate).localeCompare(String(b.issueDate)) ||
        String(a.createdAt).localeCompare(String(b.createdAt)),
    );
  const supplierCredits = model
    .supplierCredits(state.data)
    .filter((row) => row.credit.clientId === contact.id);
  return {
    currency,
    ledger,
    invoices,
    estimates,
    bills,
    payments,
    transactions,
    creditNotes,
    supplierCredits,
  };
}

function ledgerBlock(title, rows, headers, empty) {
  return el(
    'div',
    {},
    el('h2', {}, title),
    rows.length ? table(headers, rows) : el('p', { class: 'muted' }, empty),
  );
}

function ledgerCard(ctx, contact) {
  const {
    currency,
    ledger,
    invoices,
    estimates,
    bills,
    payments,
    transactions,
    creditNotes,
    supplierCredits,
  } = ledgerData(contact);
  const details = [
    contact.accountNumber ? `Account ${contact.accountNumber}` : '',
    kindLabel(contact),
    contact.email,
    contact.phone,
  ].filter(Boolean).join(' · ');

  return card(
    `Ledger · ${contact.name}`,
    el(
      'div',
      { class: 'toolbar no-print' },
      el('span', { class: 'kpi-note' }, details),
      el('span', { class: 'spacer' }),
      button('Statement', () => {
        ui.statementClientId = contact.id;
        ui.statementFrom = '';
        ui.statementTo = '';
        ui.statementSide = '';
        ui.ledgerContactId = null;
        ctx.refresh();
      }, 'ghost'),
      button('Export CSV', () => exportLedger(contact), 'ghost'),
      button('Close', () => {
        ui.ledgerContactId = null;
        ctx.refresh();
      }, 'ghost'),
    ),
    el(
      'div',
      { class: 'grid cols-4' },
      modelKpi('Receivable', fmtMoney(ledger.receivable, currency), 'unpaid invoices', ledger.receivable ? 'warn' : ''),
      modelKpi('Quoted', fmtMoney(ledger.quoted, currency), `${ledger.openEstimates} open estimates`),
      modelKpi('Billed to you', fmtMoney(ledger.billed, currency), `${ledger.openBills} open bills`),
      modelKpi('Payable', fmtMoney(ledger.payable, currency), 'still owed to them', ledger.payable ? 'danger' : ''),
    ),
    ledgerBlock(
      'Invoices',
      invoices.map((invoice) => {
        const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
        const view = model.invoiceState(
          invoice,
          totals,
          model.refundState(invoice, state.data.invoiceLines),
        );
        return [
          invoice.number || '—',
          fmtDate(invoice.issueDate),
          fmtDate(invoice.dueDate),
          el('span', { class: 'num' }, fmtMoney(totals.total, currency)),
          el('span', { class: 'num' }, fmtMoney(totals.due, currency)),
          chip(view.label, view.tone),
        ];
      }),
      ['Number', 'Issued', 'Due', 'Total', 'Still due', 'Status'],
      'No invoices for this contact.',
    ),
    ledgerBlock(
      'Refunds and credit notes · oldest first',
      creditNotes.map((note) => {
        const original = state.byId(state.data.invoices, note.creditOf);
        const register =
          note.transactionId && state.byId(state.data.transactions, note.transactionId);
        return [
          fmtDate(note.issueDate),
          note.refundReason || '—',
          note.number || '—',
          original?.number || '—',
          el('span', { class: 'num' }, fmtMoney(-(Number(note.creditTotal) || 0), currency)),
          register
            ? `${fmtDate(register.date)} · ${state.accountLabel(register.accountId)}`
            : '—',
        ];
      }),
      ['When', 'Why', 'Credit note', 'Against', 'Amount', 'Register'],
      'No refunds or credit notes for this contact.',
    ),
    ledgerBlock(
      'Estimates',
      estimates.map((estimate) => {
        const totals = model.estimateTotals(estimate, state.data.estimateLines);
        const view = model.estimateState(estimate, totals);
        return [
          estimate.number || '—',
          fmtDate(estimate.issueDate),
          fmtDate(estimate.expiryDate, 'No expiry'),
          el('span', { class: 'num' }, fmtMoney(totals.total, currency)),
          chip(view.label, view.tone),
        ];
      }),
      ['Number', 'Issued', 'Valid until', 'Total', 'Status'],
      'No estimates for this contact.',
    ),
    ledgerBlock(
      'Vendor bills',
      bills.map((bill) => {
        const totals = model.billTotals(bill, state.data.billLines, state.data.billPayments);
        const view = model.billState(bill, totals);
        return [
          bill.number || '—',
          fmtDate(bill.issueDate),
          fmtDate(bill.dueDate),
          el('span', { class: 'num' }, fmtMoney(totals.total, currency)),
          chip(view.label, view.tone),
        ];
      }),
      ['Number', 'Issued', 'Due', 'Total', 'Status'],
      'No bills from this contact.',
    ),
    ledgerBlock(
      'Supplier credits',
      supplierCredits.map((row) => [
        row.credit.number || '—',
        fmtDate(row.credit.issueDate),
        row.original?.number || '—',
        el('span', { class: 'num' }, fmtMoney(row.total, currency)),
        el('span', { class: 'num' }, fmtMoney(row.applied, currency)),
        el('span', { class: 'num' }, fmtMoney(row.remaining, currency)),
        chip(row.view.label, row.view.tone),
      ]),
      ['Credit', 'Date', 'Original bill', 'Credit', 'Applied', 'Available', 'Status'],
      'No supplier credits for this contact.',
    ),
    ledgerBlock(
      'Payments received',
      payments.map((payment) => [
        fmtDate(payment.date),
        payment.method,
        payment.notes || '—',
        el('span', { class: 'num' }, fmtMoney(payment.amount, currency)),
        el('button', { class: 'icon-btn', title: 'Delete payment', onclick: () => void removePayment(ctx, payment) }, '✕'),
      ]),
      ['Date', 'Method', 'Note', 'Amount', ''],
      'No payments recorded against their invoices.',
    ),
    ledgerBlock(
      'Register rows linked here',
      transactions.map((tx) => [
        fmtDate(tx.date),
        tx.payee || '—',
        state.categoryName(tx.categoryId),
        el('span', { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` }, fmtMoney(tx.amount, currency)),
      ]),
      ['Date', 'Payee', 'Category', 'Amount'],
      'Nothing in the register is linked to this contact yet.',
    ),
  );
}

function exportLedger(contact) {
  const { ledger, invoices, estimates, bills, payments, transactions, creditNotes } =
    ledgerData(contact);
  const rows = [['section', 'date', 'reference', 'detail', 'amount', 'status']];

  for (const invoice of invoices) {
    const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
    rows.push([
      'invoice',
      invoice.issueDate,
      invoice.number || '',
      `total ${(totals.total / 100).toFixed(2)}`,
      (totals.due / 100).toFixed(2),
      model.invoiceState(invoice, totals, model.refundState(invoice, state.data.invoiceLines)).key,
    ]);
  }
  for (const estimate of estimates) {
    rows.push([
      'estimate',
      estimate.issueDate,
      estimate.number || '',
      '',
      (model.estimateTotals(estimate, state.data.estimateLines).total / 100).toFixed(2),
      model.estimateState(estimate).key,
    ]);
  }
  for (const bill of bills) {
    rows.push([
      'bill',
      bill.issueDate,
      bill.number || '',
      '',
      (model.billTotals(bill, state.data.billLines, state.data.billPayments).total / 100).toFixed(2),
      model.billState(bill, model.billTotals(bill, state.data.billLines, state.data.billPayments)).key,
    ]);
  }
  for (const payment of payments) {
    rows.push(['payment', payment.date, '', payment.method || '', (payment.amount / 100).toFixed(2), '']);
  }
  for (const note of creditNotes) {
    const original = state.byId(state.data.invoices, note.creditOf);
    rows.push([
      'credit',
      note.issueDate,
      note.number || '',
      `${note.refundReason || ''} against ${original?.number || ''}`.trim(),
      (-(Number(note.creditTotal) || 0) / 100).toFixed(2),
      '',
    ]);
  }
  for (const tx of transactions) {
    rows.push([
      'register',
      tx.date,
      tx.payee || '',
      state.categoryName(tx.categoryId),
      (tx.amount / 100).toFixed(2),
      '',
    ]);
  }
  rows.push(['summary', '', '', 'receivable', (ledger.receivable / 100).toFixed(2), '']);
  rows.push(['summary', '', '', 'quoted', (ledger.quoted / 100).toFixed(2), '']);
  rows.push(['summary', '', '', 'payable', (ledger.payable / 100).toFixed(2), '']);

  const name = contact.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'contact';
  download(`moneycraft-ledger-${name}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
}

/* ------------------------------------------------------------- projects */

function projectCard(ctx, currency) {
  const editing = ui.projectEdit;
  const draft = editing || {
    name: '',
    clientId: '',
    status: 'active',
    budget: 0,
    startDate: todayISO(),
    notes: '',
  };

  const save = async () => {
    if (!draft.name.trim()) {
      ui.error = 'A project needs a name.';
      ctx.refresh();
      return;
    }
    const dateIssue = dateProblem(draft.startDate, { field: 'Start date', required: false });
    if (dateIssue) {
      ui.error = dateIssue;
      ctx.refresh();
      return;
    }
    await state.commit(
      'project',
      {
        id: editing?.id || uid(),
        name: draft.name.trim(),
        clientId: draft.clientId || null,
        status: draft.status,
        budget: draft.budget || 0,
        startDate: draft.startDate || null,
        notes: draft.notes || '',
        rev: editing?.rev ?? 0,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
      },
      editing ? 'update' : 'create',
    );
    ui.projectEdit = null;
    ui.error = '';
    scheduleSync();
    ctx.refresh();
  };

  const rows = state.data.projects
    .filter((project) => !project.deleted)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map((project) => {
      const summary = model.projectSummary(project, state.data);
      return [
        el('a', {
          href: '#',
          onclick: (event) => {
            event.preventDefault();
            ui.openProjectId = ui.openProjectId === project.id ? null : project.id;
            ctx.refresh();
          },
        }, project.name),
        state.clientName(project.clientId) || '—',
        chip(statusLabel(project.status), project.status === 'done' ? 'ok' : project.status === 'onhold' ? 'warn' : 'info'),
        el('span', { class: 'num' }, fmtMoney(summary.invoiced, currency)),
        el('span', { class: 'num' }, fmtMoney(summary.received, currency)),
        el('span', { class: 'num' }, fmtMoney(summary.costs, currency)),
        el(
          'span',
          { class: `num ${summary.net < 0 ? 'amount-neg' : 'amount-pos'}` },
          fmtMoney(summary.net, currency),
        ),
        el(
          'div',
          { class: 'row-actions' },
          button('Edit', () => {
            ui.projectEdit = project;
            ui.error = '';
            ctx.refresh();
          }, 'ghost'),
          el('button', { class: 'icon-btn', title: 'Delete project', onclick: () => removeProject(ctx, project) }, '✕'),
        ),
      ];
    });

  return card(
    'Projects',
    el(
      'div',
      { class: 'form-grid' },
      field('Name', input({ value: draft.name, placeholder: 'Website rebuild', oninput: (e) => (draft.name = e.target.value) })),
      field('Contact', select(
        [{ value: '', label: 'No contact' }, ...state.data.clients.map((client) => ({ value: client.id, label: client.name }))],
        draft.clientId,
        (value) => (draft.clientId = value),
      )),
      field('Status', select(
        [
          { value: 'active', label: 'Active' },
          { value: 'onhold', label: 'On hold' },
          { value: 'done', label: 'Done' },
        ],
        draft.status,
        (value) => (draft.status = value),
      )),
      field('Planned value', input({
        value: draft.budget ? (draft.budget / 100).toFixed(2) : '',
        placeholder: '0.00',
        inputmode: 'decimal',
        oninput: (e) => (draft.budget = parseMoney(e.target.value) || 0),
      }), currency),
      field('Start date', el('input', { type: 'date', value: draft.startDate || '', onchange: (e) => (draft.startDate = e.target.value) })),
    ),
    el(
      'div',
      { class: 'row-actions' },
      editing ? button('Cancel', () => { ui.projectEdit = null; ctx.refresh(); }, 'ghost') : null,
      button(editing ? 'Save project' : 'Add project', save, 'primary'),
    ),
    rows.length
      ? table(['Project', 'Client', 'Status', 'Invoiced', 'Received', 'Costs', 'Net', ''], rows)
      : el('p', { class: 'muted' }, 'No projects yet. Tag transactions and invoices with a project to see its profit.'),
  );
}

function statusLabel(status) {
  return status === 'done' ? 'Done' : status === 'onhold' ? 'On hold' : 'Active';
}

async function removeProject(ctx, project) {
  if (!confirm(`Delete project ${project.name}? Invoices and transactions stay, unlinked.`)) return;
  await state.discard('project', project);
  scheduleSync();
  ctx.refresh();
}

/* -------------------------------------------------------- project detail */

function projectDetail(ctx, project, currency) {
  const summary = model.projectSummary(project, state.data);
  const transactions = state.data.transactions
    .filter((tx) => tx.projectId === project.id && !tx.deleted)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const payments = state.data.payments
    .filter((payment) => payment.projectId === project.id || summary.invoices.some((invoice) => invoice.id === payment.invoiceId))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const marginRatio = summary.income > 0 ? summary.costs / summary.income : 0;

  return card(
    `Project · ${project.name}`,
    el(
      'div',
      { class: 'grid cols-4' },
      modelKpi('Contracted', fmtMoney(summary.invoiced, currency), `${summary.invoices.length} invoices`),
      modelKpi('Money in', fmtMoney(summary.income, currency), 'payments + tagged income', 'ok'),
      modelKpi('Money out', fmtMoney(summary.costs, currency), `${transactions.filter((tx) => tx.amount < 0).length} expense rows`),
      modelKpi('Net', fmtMoney(summary.net, currency), marginRatio ? `${Math.round(marginRatio * 100)}% cost ratio` : '', summary.net >= 0 ? 'ok' : 'danger'),
    ),
    summary.budget
      ? el('p', { class: 'muted' }, `Planned value ${fmtMoney(summary.budget, currency)} · invoiced ${Math.round((summary.invoiced / summary.budget) * 100)}% · outstanding ${fmtMoney(summary.outstanding, currency)}`)
      : null,
    summary.invoices.length
      ? el(
          'div',
          {},
          el('h2', {}, 'Invoices'),
          table(
            ['Number', 'Issued', 'Total', 'Paid', 'Status'],
            summary.invoices.map((invoice) => {
              const totals = model.invoiceTotals(invoice, state.data.invoiceLines, state.data.payments);
              const view = model.invoiceState(
                invoice,
                totals,
                model.refundState(invoice, state.data.invoiceLines),
              );
              return [
                el('a', { href: '#/invoices' }, invoice.number),
                fmtDate(invoice.issueDate),
                el('span', { class: 'num' }, fmtMoney(totals.total, currency)),
                el('span', { class: 'num' }, fmtMoney(totals.paid, currency)),
                chip(view.label, view.tone),
              ];
            }),
          ),
        )
      : el('p', { class: 'muted' }, 'No invoices on this project yet. Create one from the Invoices page and pick this project.'),
    el(
      'div',
      {},
      el('h2', {}, 'Money out'),
      transactions.length
        ? table(
            ['Date', 'Payee', 'Category', 'Amount'],
            transactions.map((tx) => [
              fmtDate(tx.date),
              tx.payee || '—',
              state.categoryName(tx.categoryId),
              el('span', { class: `num ${tx.amount > 0 ? 'amount-pos' : ''}` }, fmtMoney(tx.amount, currency)),
            ]),
          )
        : el('p', { class: 'muted' }, 'No transactions tagged with this project. Tag them in the register.'),
    ),
    depositForm(ctx, project, currency, payments),
  );
}

function modelKpi(label, value, note, tone = '') {
  return el(
    'div',
    { class: `kpi ${tone}` },
    el('span', { class: 'kpi-label' }, label),
    el('strong', { class: 'kpi-value' }, value),
    el('span', { class: 'kpi-note' }, note),
  );
}

async function removePayment(ctx, payment) {
  const invoice = payment.invoiceId && state.byId(state.data.invoices, payment.invoiceId);
  if (
    invoice &&
    (invoice.refundedAt || model.creditNotesFor(invoice.id, state.data.invoices).length)
  ) {
    alert('This payment funded a refund. Reconcile the credit note before deleting it.');
    return;
  }
  if (!confirm(`Delete the ${fmtMoney(payment.amount)} payment? Its register rows go too.`)) return;
  const transactionIds = paymentTransactionIds(payment);
  if (transactionIds.length) {
    for (const id of transactionIds) {
      const tx = state.byId(state.data.transactions, id);
      if (tx) await state.discard('transaction', tx);
    }
  } else {
    // A deposit recorded before the link existed still has its mirror row.
    const mirror = state.data.transactions.find(
      (tx) =>
        !tx.deleted &&
        String(tx.notes || '').startsWith(TX_TAG.PAYMENT) &&
        tx.date === payment.date &&
        tx.amount === payment.amount,
    );
    if (mirror) await state.discard('transaction', mirror);
  }
  await state.discard('payment', payment);
  scheduleSync();
  ctx.refresh();
}

function depositForm(ctx, project, currency, payments) {
  const draft = { date: todayISO(), amount: 0, method: 'transfer', accountId: state.data.accounts[0]?.id || '', notes: '' };

  return el(
    'div',
    {},
    el('h2', {}, 'Deposits and payments'),
    payments.length
      ? table(
          ['Date', 'Method', 'Note', 'Amount', ''],
          payments.map((payment) => [
            fmtDate(payment.date),
            payment.method,
            payment.notes || '—',
            el('span', { class: 'num' }, fmtMoney(payment.amount, currency)),
            el('button', { class: 'icon-btn', title: 'Delete payment', onclick: () => void removePayment(ctx, payment) }, '✕'),
          ]),
        )
      : el('p', { class: 'muted' }, 'No money received on this project yet.'),
    el(
      'div',
      { class: 'form-grid' },
      field('Date', el('input', { type: 'date', value: draft.date, onchange: (e) => (draft.date = e.target.value) })),
      field('Amount received', input({
        placeholder: '0.00',
        inputmode: 'decimal',
        oninput: (e) => (draft.amount = parseMoney(e.target.value) || 0),
      }), currency),
      field('Method', select(
        [
          { value: 'transfer', label: 'Bank transfer' },
          { value: 'cash', label: 'Cash' },
          { value: 'card', label: 'Card' },
          { value: 'other', label: 'Other' },
        ],
        draft.method,
        (value) => (draft.method = value),
      )),
      field('Into account', select(
        [{ value: '', label: 'None' }, ...state.data.accounts.map((a) => ({ value: a.id, label: a.name }))],
        draft.accountId,
        (value) => (draft.accountId = value),
      )),
      field('Note', input({ placeholder: 'Deposit reference', oninput: (e) => (draft.notes = e.target.value) }), null),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Record deposit', async () => {
        const dateIssue = dateProblem(draft.date, { field: 'Date' });
        if (dateIssue) {
          ui.error = dateIssue;
          ctx.refresh();
          return;
        }
        if (!draft.amount) {
          ui.error = 'Enter an amount for the deposit.';
          ctx.refresh();
          return;
        }
        const now = new Date().toISOString();
        let transactionId = null;
        if (draft.accountId) {
          transactionId = uid();
          await state.commit('transaction', {
            id: transactionId,
            accountId: draft.accountId,
            categoryId: state.data.categories.find((category) => category.kind === 'income')?.id ?? null,
            projectId: project.id,
            date: draft.date,
            payee: `${project.name} deposit`,
            notes: `${TX_TAG.PAYMENT} ${draft.notes}`.trim(),
            amount: draft.amount,
            cleared: true,
            rev: 0,
            createdAt: now,
          }, 'create');
        }

        await state.commit('payment', {
          id: uid(),
          invoiceId: null,
          projectId: project.id,
          accountId: draft.accountId || null,
          transactionId,
          date: draft.date,
          amount: draft.amount,
          method: draft.method,
          notes: draft.notes,
          rev: 0,
          createdAt: now,
        }, 'create');

        scheduleSync();
        ctx.refresh();
      }, 'primary'),
    ),
  );
}

/* ----------------------------------------------------------- statement */

function statementCard(ctx, client) {
  const currency = state.data.accounts[0]?.currency || 'USD';
  if (!ui.statementIssuerId) ui.statementIssuerId = getBusiness().id;
  if (!ui.statementFrom) ui.statementFrom = `${todayISO().slice(0, 4)}-01-01`;
  if (!ui.statementTo) ui.statementTo = todayISO();

  const kind = kindOf(client);
  const side =
    kind === 'vendor' ? 'purchases' : kind === 'customer' ? 'sales' : ui.statementSide || 'sales';
  const statement =
    side === 'purchases'
      ? model.vendorStatement(client.id, state.data, { from: ui.statementFrom, to: ui.statementTo })
      : model.clientStatement(client.id, state.data, { from: ui.statementFrom, to: ui.statementTo });

  return el(
    'div',
    { class: 'statement-print' },
    card(
      `Statement · ${client.name}`,
      el(
        'div',
        { class: 'toolbar no-print' },
        field(
          'Issuer',
          select(
            identityOptions(),
            ui.statementIssuerId,
            (value) => {
              ui.statementIssuerId = value;
              ctx.refresh();
            },
          ),
        ),
        field(
          'Contact',
          select(
            state.data.clients.map((row) => ({ value: row.id, label: row.name })),
            client.id,
            (value) => {
              ui.statementClientId = value;
              ui.statementSide = '';
              ctx.refresh();
            },
          ),
        ),
        kind === 'both'
          ? field(
              'Side',
              select(
                [
                  { value: 'sales', label: 'Sales (invoices)' },
                  { value: 'purchases', label: 'Purchases (bills)' },
                ],
                side,
                (value) => {
                  ui.statementSide = value;
                  ctx.refresh();
                },
              ),
            )
          : null,
        field(
          'From',
          el('input', {
            type: 'date',
            value: ui.statementFrom,
            onchange: (event) => {
              ui.statementFrom = event.target.value || ui.statementFrom;
              if (ui.statementFrom > ui.statementTo) ui.statementTo = ui.statementFrom;
              ctx.refresh();
            },
          }),
        ),
        field(
          'To',
          el('input', {
            type: 'date',
            value: ui.statementTo,
            onchange: (event) => {
              ui.statementTo = event.target.value || ui.statementTo;
              if (ui.statementTo < ui.statementFrom) ui.statementFrom = ui.statementTo;
              ctx.refresh();
            },
          }),
        ),
        el('span', { class: 'spacer' }),
        button('Print', () => printStatement(), 'primary'),
        button('Export CSV', () => exportStatement(client, statement, side), 'ghost'),
        button(
          'Close',
          () => {
            ui.statementClientId = null;
            ctx.refresh();
          },
          'ghost',
        ),
      ),
      statementSheet(client, statement, currency, getIdentity(ui.statementIssuerId), side),
      el(
        'p',
        { class: 'muted no-print' },
        side === 'purchases'
          ? 'A statement lists every non-draft vendor bill and every payment to this vendor in the period. Void bills are excluded, and the opening balance carries in what was already owed before the start date.'
          : 'A statement lists every non-draft invoice and every payment for this client in the period. Void invoices are excluded, and the opening balance carries in what was already owed before the start date.',
      ),
    ),
  );
}

function statementSheet(client, statement, currency, issuer = null, side = 'sales') {
  const business = issuer || getBusiness();
  const money = (cents) => fmtMoney(cents, currency);
  const typeLabel = (row) =>
    row.kind === 'credit'
      ? 'Credit note'
      : row.kind === 'refund'
        ? 'Refund paid'
        : row.kind === 'credit-applied'
          ? 'Supplier credit applied'
          : row.kind === 'invoice'
            ? 'Invoice'
            : row.kind === 'bill'
              ? 'Bill'
              : 'Payment';

  return el(
    'div',
    { class: 'invoice-sheet statement-sheet' },
    el(
      'div',
      { class: 'invoice-head' },
      el(
        'div',
        {},
        el('h3', {}, business.name || 'Your business'),
        business.address ? el('div', {}, business.address) : null,
        business.email ? el('div', {}, business.email) : null,
        business.phone ? el('div', {}, business.phone) : null,
      ),
      el(
        'div',
        { class: 'invoice-title' },
        el('h4', {}, 'Statement'),
        el('strong', {}, client.name),
        client.accountNumber ? el('div', {}, `Account ${client.accountNumber}`) : null,
        el('div', {}, `${fmtDate(statement.from)} → ${fmtDate(statement.to)}`),
        el('div', {}, `Balance ${money(statement.closing)}`),
      ),
    ),
    el(
      'div',
      { class: 'invoice-meta' },
      el(
        'div',
        {},
        el('h5', {}, 'For'),
        el('strong', {}, client.name),
        client.accountNumber ? el('div', {}, `Account ${client.accountNumber}`) : null,
        client.address ? el('div', {}, client.address) : null,
        client.email ? el('div', {}, client.email) : null,
      ),
      el(
        'div',
        {},
        el('h5', {}, 'Summary'),
        el('div', {}, `Opening ${money(statement.opening)}`),
        el('div', {}, `Charges ${money(statement.charges)}`),
        el('div', {}, `Payments ${money(statement.paid)}`),
        statement.refunded ? el('div', {}, `Refunds ${money(statement.refunded)}`) : null,
      ),
    ),
    statement.rows.length
      ? el(
          'table',
          {},
          el(
            'thead',
            {},
            el(
              'tr',
              {},
              el('th', {}, 'Date'),
              el('th', {}, 'Type'),
              el('th', {}, 'Reference'),
              el('th', { style: { textAlign: 'right' } }, 'Charge'),
              el('th', { style: { textAlign: 'right' } }, 'Payment'),
              el('th', { style: { textAlign: 'right' } }, 'Balance'),
            ),
          ),
          el(
            'tbody',
            {},
            ...statement.rows.map((row) =>
              el(
                'tr',
                {},
                el('td', {}, fmtDate(row.date)),
                el('td', {}, typeLabel(row)),
                el('td', {}, row.reference),
                el('td', { style: { textAlign: 'right' } }, row.charge ? money(row.charge) : ''),
                el('td', { style: { textAlign: 'right' } }, row.payment ? money(row.payment) : ''),
                el('td', { style: { textAlign: 'right' } }, money(row.balance)),
              ),
            ),
          ),
        )
      : el(
          'p',
          { class: 'muted' },
          side === 'purchases'
            ? 'Nothing was billed or paid in this period.'
            : 'Nothing was invoiced or paid in this period.',
        ),
    el(
      'div',
      { class: 'invoice-totals' },
      el('div', {}, el('span', {}, 'Opening balance'), el('span', {}, money(statement.opening))),
              el('div', {}, el('span', {}, 'Charges'), el('span', {}, money(statement.charges))),
        el('div', {}, el('span', {}, 'Payments'), el('span', {}, money(-statement.paid))),
        statement.refunded
          ? el('div', {}, el('span', {}, 'Refunds'), el('span', {}, money(statement.refunded)))
          : null,
      el(
        'div',
        { class: 'grand' },
        el('span', {}, side === 'purchases' ? 'Balance owed' : 'Balance due'),
        el('span', {}, money(statement.closing)),
      ),
    ),
    business.bank
      ? el(
          'div',
          { class: 'invoice-note' },
          el('strong', {}, 'Payment details'),
          el('div', {}, business.bank),
        )
      : null,
  );
}

function exportStatement(client, statement, side = 'sales') {
  const rows = [
    ['date', 'type', 'reference', 'charge', 'payment', 'balance'],
    ['', 'Opening balance', '', '', '', (statement.opening / 100).toFixed(2)],
    ...statement.rows.map((row) => [
      row.date,
      row.kind === 'credit'
        ? 'Credit note'
        : row.kind === 'refund'
          ? 'Refund paid'
          : row.kind === 'invoice'
            ? 'Invoice'
            : row.kind === 'bill'
              ? 'Bill'
              : 'Payment',
      row.reference,
      row.charge ? (row.charge / 100).toFixed(2) : '',
      row.payment ? (row.payment / 100).toFixed(2) : '',
      (row.balance / 100).toFixed(2),
    ]),
    ['', 'Closing balance', '', '', '', (statement.closing / 100).toFixed(2)],
  ];
  const name = client.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'client';
  download(
    `moneycraft-statement-${name}-${statement.to}.csv`,
    toCsv(rows),
    'text/csv;charset=utf-8',
  );
}

function printStatement() {
  document.body.dataset.print = 'statement';
  const cleanup = () => {
    delete document.body.dataset.print;
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1000);
}

/* ------------------------------------------------------------- ribbon */

export function commands(ctx) {
  return [
    {
      label: 'Create',
      items: [
        {
          label: 'New contact',
          run: () => {
            ui.clientEdit = { name: '', kind: 'customer', accountNumber: '', email: '', phone: '', address: '', notes: '' };
            ui.error = '';
            ctx.refresh();
          },
        },
        {
          label: 'Contact ledger',
          run: () => {
            const contact = state.data.clients[0];
            if (!contact) {
              ui.error = 'Add a contact before opening a ledger.';
              ctx.refresh();
              return;
            }
            ui.ledgerContactId = contact.id;
            ui.statementClientId = null;
            ui.error = '';
            ctx.refresh();
          },
        },
        {
          label: 'Statement',
          run: () => {
            const client =
              state.byId(state.data.clients, ui.statementClientId) || state.data.clients[0];
            if (!client) {
              ui.error = 'Add a contact before printing a statement.';
              ctx.refresh();
              return;
            }
            ui.statementClientId = client.id;
            ui.statementFrom = '';
            ui.statementTo = '';
            ui.statementSide = '';
            ui.error = '';
            ctx.refresh();
          },
        },
      ],
    },
    {
      label: 'Records',
      items: [{ label: 'Invoices', run: () => ctx.navigate('invoices') }],
    },
    {
      label: 'Server',
      items: [{ label: 'Sync now', run: () => ctx.sync() }],
    },
  ];
}

import { el, fmtDate, fmtMoney } from '../lib.js';
import * as state from '../state.js';
import { scheduleSync } from '../sync.js';
import { button, card, pageHead, table } from '../ui.js';

const LABELS = {
  account: 'Account',
  category: 'Category',
  transaction: 'Transaction',
  budget: 'Budget',
  recurring: 'Schedule',
  client: 'Contact',
  project: 'Project',
  estimate: 'Estimate',
  estimateLine: 'Estimate line',
  bill: 'Bill',
  billLine: 'Bill line',
  billPayment: 'Bill payment',
  invoice: 'Invoice',
  invoiceLine: 'Invoice line',
  payment: 'Payment',
  product: 'Item',
  stockMovement: 'Stock movement',
};

function describe(entry) {
  const { entity, row } = entry;
  if (entity === 'transaction') {
    return `${row.payee || 'Transaction'} · ${fmtMoney(row.amount)} · ${fmtDate(row.date)}`;
  }
  if (entity === 'invoice') return `${row.number || 'Invoice'} · ${state.contactName(row.clientId)}`;
  if (entity === 'estimate') return `${row.number || 'Estimate'} · ${state.contactName(row.clientId)}`;
  if (entity === 'estimateLine') return row.description || 'Line';
  if (entity === 'bill') return `${row.number || 'Bill'} · ${state.contactName(row.clientId)}`;
  if (entity === 'billLine') return row.description || 'Line';
  if (entity === 'billPayment') return `${fmtMoney(row.amount)} · ${fmtDate(row.date)}`;
  if (entity === 'invoiceLine') return row.description || 'Line';
  if (entity === 'payment') return `${fmtMoney(row.amount)} · ${fmtDate(row.date)}`;
  if (entity === 'product') return `${row.sku || 'Item'} · ${row.name || ''}`;
  if (entity === 'stockMovement')
    return `${row.quantity > 0 ? '+' : ''}${row.quantity || 0} · ${row.reason || 'stock'} · ${fmtDate(row.date)}`;
  if (entity === 'budget') return fmtDate(`${row.month}-01`);
  if (entity === 'recurring') return `${row.payee || 'Schedule'} · ${fmtMoney(row.amount)} · next ${fmtDate(row.nextDate)}`;
  if (entity === 'plan') return `${row.name || 'Planned bill'} · ${fmtMoney(row.amount)} · due ${fmtDate(row.dueDate)}`;
  if (entity === 'category') return row.name || 'Category';
  return row.name || row.number || row.id;
}

export function render(root, ctx) {
  const entries = state.data.trash;

  root.append(
    pageHead('Recently deleted'),
    el(
      'p',
      { class: 'muted' },
      'Deleting keeps a tombstone so other devices learn about it. Restoring brings the row back, and it syncs like any other change.',
    ),
  );

  if (!entries.length) {
    root.append(
      card(
        'Nothing deleted',
        el('p', { class: 'muted' }, 'Deleted transactions, invoices, estimates, contacts and the rest appear here.'),
      ),
    );
    return;
  }

  const rows = entries.map((entry) => [
    LABELS[entry.entity] || entry.entity,
    describe(entry),
    fmtDate(entry.row.updatedAt?.slice(0, 10)),
    el('div', { class: 'row-actions' }, button('Restore', () => void restore(entry, ctx))),
  ]);

  root.append(card(`Deleted items · ${entries.length}`, table(['Type', 'Item', 'Deleted', ''], rows)));
}

export function commands(ctx) {
  return [
    {
      label: 'Records',
      items: [
        { label: 'Register', run: () => ctx.navigate('transactions') },
        { label: 'Invoices', run: () => ctx.navigate('invoices') },
      ],
    },
  ];
}

async function restore(entry, ctx) {
  await state.commit(entry.entity, { ...entry.row, deleted: false }, 'update');
  scheduleSync();
  ctx.refresh();
}

// Invoice delivery, reminders and the optional server-side email transport.
//
// The app always has a mailto fallback. When SMTP is configured on the Node
// server, the same message can be sent from Moneycraft and the invoice records
// when it went out. Settings are local to this browser; no credentials ever
// reach the page.

import { daysBetween, fmtMoney, todayISO } from './lib.js';
import * as state from './state.js';
import * as model from './model.js';
import { authHeaders, apiUrl } from './connection.js';
import { getBusiness } from './config.js';

const KEY = 'moneycraft.delivery';

export const DEFAULT_SETTINGS = Object.freeze({
  reminderBeforeDays: 3,
  reminderAfterDays: 1,
  repeatDays: 7,
  lateFeeEnabled: false,
  lateFeeBp: 200,
  subject: 'Invoice {{number}} from {{business}}',
  body:
    'Hello {{contact}},\n\n' +
    'Invoice {{number}} for {{total}} is due on {{dueDate}}. The balance still owing is {{due}}.',
});

export function getSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the current session still uses the returned object */
  }
  return next;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Replace the small, documented placeholder set in a template. */
export function renderTemplate(template, values = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  );
}

export async function emailStatus() {
  try {
    const response = await fetch(apiUrl('/api/email/status'), {
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (!response.ok) return { configured: false, error: `HTTP ${response.status}` };
    const data = await response.json();
    return { configured: Boolean(data.configured), from: data.from || '' };
  } catch (err) {
    return { configured: false, error: err.message };
  }
}

export async function sendEmail(payload) {
  let response;
  try {
    response = await fetch(apiUrl('/api/email'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    throw new Error(`The email server could not be reached (${err.message}).`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Email failed (HTTP ${response.status}).`);
  return body;
}

/** Build the email and its mail-client fallback for one invoice. */
export function invoiceEmail(invoice, contact, totals, identity = getBusiness()) {
  const settings = getSettings();
  const currency = invoice.currency || 'USD';
  const values = {
    number: invoice.number || '',
    contact: contact?.name || 'there',
    business: identity?.name || 'Moneycraft',
    total: fmtMoney(Math.abs(totals.total), currency),
    due: fmtMoney(Math.max(totals.due, 0), currency),
    dueDate: invoice.dueDate || 'receipt',
    link: invoice.paymentUrl || '',
  };
  const subject = renderTemplate(settings.subject, values);
  const text = renderTemplate(settings.body, values);
  const lines = [
    `${identity?.name || 'Invoice'}`,
    '',
    text,
    '',
    `Invoice: ${values.number}`,
    `Total: ${values.total}`,
    `Balance due: ${values.due}`,
    invoice.dueDate ? `Due: ${values.dueDate}` : '',
    invoice.paymentUrl ? `Pay online: ${invoice.paymentUrl}` : '',
    identity?.bank ? `Payment details: ${identity.bank}` : '',
    identity?.terms || '',
  ].filter(Boolean);
  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#17202a;max-width:640px">
      <h2 style="margin:0 0 12px">${escapeHtml(identity?.name || 'Invoice')}</h2>
      <p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>
      <table style="border-collapse:collapse;margin:16px 0">
        <tr><td style="padding:4px 16px 4px 0;color:#5b6b7b">Invoice</td><td>${escapeHtml(values.number)}</td></tr>
        <tr><td style="padding:4px 16px 4px 0;color:#5b6b7b">Total</td><td>${escapeHtml(values.total)}</td></tr>
        <tr><td style="padding:4px 16px 4px 0;color:#5b6b7b">Balance due</td><td><strong>${escapeHtml(values.due)}</strong></td></tr>
        ${invoice.dueDate ? `<tr><td style="padding:4px 16px 4px 0;color:#5b6b7b">Due</td><td>${escapeHtml(values.dueDate)}</td></tr>` : ''}
      </table>
      ${invoice.paymentUrl ? `<p><a href="${escapeHtml(invoice.paymentUrl)}">Pay online</a></p>` : ''}
      ${identity?.bank ? `<p style="color:#5b6b7b">${escapeHtml(identity.bank)}</p>` : ''}
      ${identity?.terms ? `<p style="color:#5b6b7b">${escapeHtml(identity.terms)}</p>` : ''}
    </div>`;
  const mailto = `mailto:${encodeURIComponent(contact?.email || '')}?subject=${encodeURIComponent(
    subject,
  )}&body=${encodeURIComponent(lines.join('\n'))}`;
  return { to: contact?.email || '', subject, text: lines.join('\n'), html, mailto };
}

/** Invoices that need a reminder, oldest/highest first. */
export function reminderQueue(data = state.data, asOf = todayISO()) {
  return buildReminderQueue(
    data,
    (invoice) => model.invoiceTotals(invoice, data.invoiceLines, data.payments),
    asOf,
  );
}

/**
 * The same queue with a caller-supplied totals function, for tests and views
 * that already have a totals map.
 */
export function buildReminderQueue(data, totalsFor, asOf = todayISO()) {
  const settings = getSettings();
  return (data.invoices || [])
    .filter(
      (invoice) =>
        !invoice.deleted &&
        !invoice.creditOf &&
        !['draft', 'void'].includes(invoice.status) &&
        !invoice.refundedAt &&
        invoice.dueDate,
    )
    .map((invoice) => {
      const totals = totalsFor(invoice);
      const days = daysBetween(invoice.dueDate, asOf);
      const last = invoice.lastReminderOn ? daysBetween(invoice.lastReminderOn, asOf) : null;
      const approaching = days <= 0 && Math.abs(days) <= settings.reminderBeforeDays;
      const overdue = days >= settings.reminderAfterDays && totals.due > 0;
      const dueAgain = overdue && (last === null || last >= settings.repeatDays);
      return {
        invoice,
        totals,
        days,
        approaching,
        overdue,
        dueAgain,
        lastReminderOn: invoice.lastReminderOn || null,
      };
    })
    .filter((row) => (row.overdue && row.totals.due > 0) || row.approaching)
    .sort((a, b) => b.days - a.days || b.totals.due - a.totals.due);
}

/** Record a successful send. */
export async function markSent(invoice) {
  const today = todayISO();
  return state.commit(
    'invoice',
    {
      ...invoice,
      status: invoice.status === 'draft' ? 'sent' : invoice.status,
      sentOn: invoice.sentOn || today,
    },
    'update',
  );
}

/** Record a reminder without touching the invoice totals or status. */
export async function markReminder(invoice) {
  const today = todayISO();
  const note = `Reminder sent ${today}`;
  return state.commit(
    'invoice',
    {
      ...invoice,
      lastReminderOn: today,
      notes: [String(invoice.notes || '').trim(), note].filter(Boolean).join(' · '),
    },
    'update',
  );
}

/** Suggested late fee, in cents. Never posted automatically. */
export function lateFeeCents(invoice, totals, asOf = todayISO()) {
  const settings = getSettings();
  if (!settings.lateFeeEnabled && !Number(invoice?.lateFeeBp)) return 0;
  if (!invoice?.dueDate || String(invoice.dueDate).slice(0, 10) >= asOf) return 0;
  const due = Math.max(0, Number(totals?.due) || 0);
  if (!due) return 0;
  const bp = Math.max(0, Number(invoice.lateFeeBp) || Number(settings.lateFeeBp) || 0);
  return Math.round((due * bp) / 10000);
}

/** Copy text through the clipboard when available, with a visible fallback. */
export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const copied = document.execCommand?.('copy');
  area.remove();
  return Boolean(copied);
}

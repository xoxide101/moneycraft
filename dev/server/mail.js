// Optional outbound email. Without SMTP settings the app keeps its mailto
// fallback; with them, invoices and reminders can be sent from the server.
// Configuration lives in dev/.env, never in the browser or the repository.

import { Router } from 'express';
import nodemailer from 'nodemailer';

const router = Router();

export function emailConfigured() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
  return Boolean(host && from);
}

let transport = null;

function mailer() {
  if (transport) return transport;
  const port = Number(process.env.SMTP_PORT || 587);
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === 'true' || port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || '' }
      : undefined,
  });
  return transport;
}

router.get('/email/status', (req, res) => {
  res.json({
    configured: emailConfigured(),
    from: emailConfigured() ? process.env.SMTP_FROM || process.env.SMTP_USER || '' : '',
  });
});

router.post('/email', async (req, res, next) => {
  if (!emailConfigured()) {
    res.status(503).json({
      error: 'Email is not configured. Set SMTP_HOST, SMTP_FROM and the login in dev/.env.',
    });
    return;
  }

  const to = String(req.body?.to || '').trim();
  const subject = String(req.body?.subject || '').trim().slice(0, 200);
  const text = String(req.body?.text || '').slice(0, 30000);
  const html = String(req.body?.html || '').slice(0, 120000);

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    res.status(400).json({ error: 'A valid recipient email is required.' });
    return;
  }
  if (!subject || (!text && !html)) {
    res.status(400).json({ error: 'A subject and message are required.' });
    return;
  }

  try {
    const info = await mailer().sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      text: text || undefined,
      html: html || undefined,
    });
    res.json({ ok: true, messageId: info.messageId || '' });
  } catch (err) {
    const error = new Error(`Email could not be sent: ${err.message}`);
    error.status = 502;
    next(error);
  }
});

export default router;

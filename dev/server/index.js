import 'dotenv/config';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ensureSchema, dbConfig } from './db.js';
import { seedIfEmpty } from './seed.js';
import syncRouter from './routes/sync.js';
import commandRouter from './routes/command.js';
import mailRouter, { emailConfigured } from './mail.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// dev/server -> dev -> project root, which is also the web root
const projectRoot = path.join(here, '..', '..');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';

const app = express();
app.use(express.json({ limit: '4mb' }));

// The app can be hosted anywhere (a static folder, another port) and pointed
// at this server. There is no login and no cookies, so the default is a plain
// wildcard; set CORS_ORIGINS to a comma-separated list to narrow it.
const allowedOrigins = (process.env.CORS_ORIGINS || '*')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowAllOrigins = allowedOrigins.includes('*');

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (allowAllOrigins || allowedOrigins.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', allowAllOrigins ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'content-type, authorization, x-moneycraft-actor, idempotency-key',
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// Optional shared token. When API_TOKEN is set in dev/.env, every API call
// except the health probe needs "Authorization: Bearer <token>".
const apiToken = (process.env.API_TOKEN || '').trim();

function tokenMatches(given) {
  const a = Buffer.from(given);
  const b = Buffer.from(apiToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

app.use('/api', (req, res, next) => {
  if (!apiToken) return next();
  if (req.method === 'OPTIONS') return next();
  if (req.method === 'GET' && req.path === '/health') return next();

  const header = String(req.headers.authorization || '');
  const given = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (given && tokenMatches(given)) return next();

  res.status(401).json({ error: 'Unauthorized: set the access token in Settings → Connection.' });
});

app.get('/api/health', async (req, res) => {
  try {
    const { pool } = await import('./db.js');
    await pool.query('SELECT 1');
    res.json({ ok: true, database: dbConfig.database, host: dbConfig.host, email: emailConfigured() });
  } catch (err) {
    res.status(503).json({ ok: false, database: dbConfig.database, error: err.message });
  }
});

app.use('/api', commandRouter);
app.use('/api', syncRouter);
app.use('/api', mailRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'unknown endpoint' }));

// dev/ holds the server source and .env. It is never web content, and PHP
// files (the login gate, the credential file) are for Apache, not Express.
app.use('/dev', (req, res) => res.status(404).json({ error: 'not found' }));
app.use((req, res, next) => {
  if (/\.php$/i.test(req.path)) return res.status(404).json({ error: 'not found' });
  next();
});

app.use(express.static(projectRoot, { extensions: ['html'] }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const databaseDown = [
    'ECONNREFUSED',
    'ENOTFOUND',
    'ETIMEDOUT',
    'ER_ACCESS_DENIED_ERROR',
    'ER_BAD_DB_ERROR',
  ].includes(err.code);
  const status = err.status || (databaseDown ? 503 : 500);
  if (status >= 500 && !err.code) console.error(err);
  res.status(status).json({
    error: databaseDown ? `Database unavailable: ${err.code}` : err.message || 'server error',
  });
});

// The HTTP server starts even when MariaDB is down: the app then shows what is
// wrong instead of vanishing, and /selftest.html can be opened to diagnose it.
let databaseError = null;

try {
  const db = await ensureSchema();
  const seeded = await seedIfEmpty();
  if (seeded) console.log(`Seeded ${seeded} starter categories.`);
  console.log(`Database ${db} on ${dbConfig.host}:${dbConfig.port}`);
} catch (err) {
  databaseError = err;
  console.error('\nCould not reach MariaDB/MySQL.');
  console.error(`  ${err.code || err.name}: ${err.message}\n`);
  console.error('Checklist:');
  console.error('  1. Is the database server running? (XAMPP/Laragon "Start MySQL", or the mariadb service)');
  console.error('  2. Does dev/.env exist, with the right DB_HOST / DB_PORT / DB_USER / DB_PASSWORD?');
  console.error('  3. Can you log in with that user? (phpMyAdmin, or `mysql -u root -p`)');
  console.error('\nThe server keeps running so you can open the diagnostics page.\n');
}

app.listen(port, host, () => {
  console.log(`Moneycraft running on http://localhost:${port}`);
  console.log(`Web root: ${projectRoot}`);
  if (databaseError) {
    console.log('Database unavailable — dashboard will be empty until it is fixed.');
    console.log(`Diagnostics: http://localhost:${port}/selftest.html`);
  } else {
    console.log(`Self test:   http://localhost:${port}/selftest.html`);
  }
});

# Moneycraft

Local-first personal finance **and** small-business bookkeeping and invoicing.

The folder **is** the app: `index.html` sits at its root and there is no build step, no bundler and
no external UI or chart library. It runs as a plain static site with all data in the browser's
IndexedDB, or — optionally — against a local Node + MariaDB server that becomes the source of
truth while browsers keep working offline and sync through an outbox.

- **No dependencies in the website.** `js/` is plain ES modules; charts, PDF text extraction, CSV,
  QIF and OFX parsing are all written in the repo.
- **Money is integer cents.** Amounts are never floats; totals are recomputed independently with
  BigInt before a document saves.
- **Offline first.** A service worker caches the shell, deletes are tombstones, and edits queue
  until the server answers.
- **Your data is a file.** Settings → Local data downloads a JSON backup of every row (attachments
  included) and restores it on another machine.

Version 0.1.0. The automated suite currently reports **1,737 checks passed, 0 failed**.

## Quick start

### As a plain website (no server, no database)

```bash
python3 -m http.server 8080     # from this folder
# or: npx serve .    or drop the folder into htdocs / www
```

Open <http://localhost:8080>. The sync pill reads **Browser only** and everything lives in
IndexedDB. Opening `index.html` by double-clicking does not work — `file://` pages cannot load ES
modules, and the page says so.

### On a PHP host (optional sign-in gate)

`index.php` adds a user ID and password gate on Apache + PHP hosts. Edit
`moneycraft.account.php` (it ships with `CHANGE-ME`, which refuses sign-in until replaced) or set a
`password_hash`. `moneycraft.account.example.php` is the template. `.htaccess` routes `/` to
`index.php`, blocks the account files and `dev/`, and returns 404 for `/dev`.

This gate covers the website only. The optional Node API is not part of it.

### With the MariaDB server

```bash
cd dev
cp .env.example .env     # Windows: copy .env.example .env
npm install
npm start                # http://localhost:3000
```

Requires Node 18+ and MariaDB 10.4+ / MySQL 5.7+. On start the server creates the `moneycraft`
database, applies `dev/db/schema.sql`, seeds starter categories and serves the site. A static copy
can be pointed at it later from **Settings → Connection**; queued edits upload on the first
successful sync, so starting browser-only loses nothing. `dev/start.sh` and `dev/start.bat` do all
of that in one step.

Set `API_TOKEN` in `dev/.env` and paste it into Settings → Connection to require
`Authorization: Bearer <token>` on `/api`; add `SMTP_*` to send invoices and statements by email.

## What is in it

| Area | Highlights |
| --- | --- |
| Money | Accounts, register with splits and transfers, reconciliation, budgets with carry-over, recurring items, planning, personal finance pack, opening balances, overdraft limits |
| Invoices & bills | Invoices, estimates, vendor bills with partial payments, purchase orders and three-way match, supplier returns and credits, statements, attachments, scan & match from PDFs and photos |
| Business | Items with stock movements, stocktakes, reorder, a touch-mode till with split payments and receipts, refunds vs voids, end-of-day Z-report |
| Reports | Profit & loss, management reports, balance sheet, chart of accounts and mapping, aging, cash-flow forecast, tax summary, month-end close, net worth trend, debt payoff (avalanche/snowball) |
| Tools | Search language, `Ctrl+K` command line with undo and checkpoints, HTTP command API, audit trail, staff roles, snapshots, CSV/JSON import and export, test company |

Recent additions: **split transactions** (one logical spend, N ordinary register rows sharing a
group id, so reports, reconciliation and imports never need to know), **account APR**, and
**net worth trend + debt payoff** on Reports.

## Layout

```
moneycraft/
├─ index.html               app shell (served through index.php on PHP hosts)
├─ index.php                optional sign-in gate
├─ moneycraft.account.php   your credentials (never commit the live file)
├─ .htaccess                Apache routing and blocks
├─ app.css                  the whole stylesheet
├─ sw.js                    offline shell cache — bump the version when js/ or css change
├─ selftest.html            PASS/FAIL diagnostics in the browser
├─ test-data.json           importable Northline Computer Co. sample company
├─ assets/                  icons
├─ js/                      app modules (state, store, model, sync, services…)
│  └─ views/                one module per page, plus views/settings/ and views/reports/
├─ dev/                     tooling and server — never published
│  ├─ server/               Express API, sync endpoint, entity registry, rules
│  ├─ db/schema.sql         MariaDB tables
│  ├─ scripts/              check.mjs, db-check.mjs, smoke.mjs, export-test-data.mjs
│  └─ .env.example          copy to .env
├─ VERIFY.md                the human verification checklist
└─ README.md                this file
```

`dev/README.md` is the full manual — every feature, every rule and where it lives in the code.

## Data and sync model

Each entity is declared once in `dev/server/entities.js` (columns, validation, defaults); the
server, the migrations and the browser all read the same registry, and `npm run check` compares it
with `dev/db/schema.sql` column by column. Writes go through `state.commitMany` in one IndexedDB
transaction, which also refuses malformed dates, months and tax rates before the transaction opens.

With a server configured, rows are pushed to `/api/sync` with a revision counter; accepted
operations land in an append-only `audit_log`. In **This browser only** mode nothing is queued at
all. Deletes are tombstones restorable from the *Deleted* tab, never purges.

## Test data

Settings → *Test data* imports **Northline Computer Co.** from `test-data.json`: four accounts,
fifteen categories, customers and vendors, projects, inventory, purchases, invoices, bills,
estimates, three months of register rows, budgets, recurring bills and two till sales from today.
Importing rewrites dates relative to the import day, so the data always looks current; **Clear test
data** removes exactly what that file added. Regenerate it with `npm run test-data` in `dev/`.

## Verify it

| What | How | Needs MariaDB |
| --- | --- | --- |
| Schema, assets, money/CSV/date/invoice/project math (1,737 checks) | `cd dev && npm run check` | no |
| Fresh schema plus every `ADDED_COLUMNS` / `ADDED_INDEXES` migration | `cd dev && npm run db:check` | yes |
| The same checks in a browser, plus IndexedDB and an API round trip | `http://localhost:3000/selftest.html` | for the API part |
| Sync protocol against a running server | `cd dev && npm run smoke` | yes |
| Portable JSON backup of every sync store | `cd dev && npm run db:backup` | yes |

[VERIFY.md](VERIFY.md) lists the hands-on checks the automated ones cannot cover: the PHP login,
`.htaccess`, a real MariaDB round trip, printing, and the browser-only flows.

## Limits, on purpose

- **No login on the Node API.** Keep it on a trusted network, or put an authenticating proxy in
  front; narrow origins with `CORS_ORIGINS`.
- **No live bank feed.** The importers handle CSV, QIF and OFX/QFX exports. A feed needs a public
  callback, per-institution credentials and a contract, which contradicts an app that runs from a
  folder.
- **The server is optional and not a hosted service.** MariaDB is the source of truth only when you
  connect one.
- **Not tax filing software.** The tax views gather what was recorded; they do not file returns.

## Credits

The model — accounts, register, categories, budgets, project reporting — follows
[kenlasko/monize](https://github.com/kenlasko/monize) (AGPL-3.0), and the statement-import approach
follows [kevinschaich/mintable](https://github.com/kevinschaich/mintable) (MIT). No code was copied
from either; see `dev/README.md` for why.

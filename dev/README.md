# Moneycraft

Local-first personal finance **and** small-business invoicing.

The folder you drop into `htdocs` / `www` **is the website**: `index.html` sits at its root.
The Node server, SQL schema and tooling live in `dev/`, which is never published.

- No build step, no bundler, no external UI or chart libraries.
- Works as a static site with no server at all (data in the browser's IndexedDB).
- With the optional server, MariaDB is the source of truth and browsers sync to it.
- Invoices, estimates, contacts, projects and payments sit next to accounts/register/budgets.
- Inventory, purchasing, reconciliation, reporting, recurring invoices and a staff/office dashboard
  work offline and sync through the same outbox. A service worker caches the app shell for offline use.

## Layout

```
moneycraft/                  ← drop this folder into htdocs / www / any static host
├─ index.php                 ← sign-in gate on PHP hosts, serves index.html
├─ moneycraft.account.php    ← your user ID + password (edit this)
├─ moneycraft.account.example.php  ← template / backup, rename to restore
├─ .htaccess                 ← routes / to index.php, blocks the files above
├─ index.html                ← the app shell (served through index.php)
├─ selftest.html             ← PASS/FAIL diagnostics page
├─ app.css
├─ test-data.json            ← the importable Northline test company
├─ js/                       ← app modules (views/, store, sync, model…)
└─ dev/                      ← never published
   ├─ server/                ← Express API + sync endpoint
   ├─ db/schema.sql          ← MariaDB/MySQL tables
   ├─ scripts/               ← check.mjs, db-check.mjs, smoke.mjs, export-test-data.mjs
   ├─ package.json           ← dependencies, npm scripts
   ├─ .env.example           ← copy to .env
   ├─ start.sh / start.bat   ← launchers
   └─ README.md              ← this file
```

`js/views/settings.js` is the composition entry; the cards live in `js/views/settings/`
(accounts, categories, connection, finance, data) with their repaint-safe state in `shared.js`.
`js/accountForm.js` is the one account form used by both first-run setup and Settings, and
`js/linePositions.js` numbers document lines saved before positions existed.

`dev/` contains `.env` once you create it, so it must not be web-readable. The bundled
`dev/.htaccess` denies it under Apache; the Node server returns 404 for `/dev`; other hosts
should simply not upload `dev/` (use the website-only zip).

## Where the ideas came from

| Project | License | Contribution |
| --- | --- | --- |
| [kenlasko/monize](https://github.com/kenlasko/monize) | AGPL-3.0 | The model: accounts, register, categories, budgets, project reporting. |
| [kevinschaich/mintable](https://github.com/kevinschaich/mintable) | MIT | The import path: statements in via CSV, no data collection. |

No code was copied from either. Monize is a NestJS + PostgreSQL + Next.js monolith, so its code
does not fit a MariaDB app, and its AGPL licence would relicense everything it touched.

## Requirements

- **Node.js 18+** — only for the optional server (`node -v`)
- **MariaDB 10.4+ / MySQL 5.7+** — the one in XAMPP, Laragon or MAMP is fine
- Any modern browser

## Use it as a plain website (no server, no database)

```bash
python3 -m http.server 8080      # from the folder that holds index.html
# or: npx serve .      or drop the folder into htdocs and open /moneycraft/
```

Open <http://localhost:8080>. The app starts in **browser-only** mode: everything is stored in
IndexedDB and the status pill says so.

> Double-clicking `index.html` does not work in any modern browser: `file://` pages cannot load
> ES modules. Use a static server as above; the page detects this and explains it.

## Login on a PHP host

On Apache + PHP (XAMPP, Laragon, MAMP, most shared hosts) the site has a user ID and
password gate:

- **`moneycraft.account.php`** holds your credentials. Edit `user` and `password`, or set
  `password_hash` from `php -r "echo password_hash('secret', PASSWORD_DEFAULT);"`.
- The shipped file has the password `CHANGE-ME`. Until you replace it, the sign-in page shows
  setup instructions and refuses to sign anyone in.
- **`moneycraft.account.example.php`** is the template/backup: rename it to
  `moneycraft.account.php` to reset the account file.
- **`index.php`** checks the session, shows the form, handles `?logout=1`, and serves
  `index.html` once you are signed in.
- **`.htaccess`** routes `/` to `index.php`, blocks direct requests for `index.html`, blocks
  downloading `moneycraft.account*.php`, and returns 404 for `/dev`.
- Sign out from the footer link, or `index.php?logout=1`.

Sessions are PHP's own (`$_SESSION`), with an httponly, SameSite=Lax cookie.

What this does **not** cover: the Node API (`/api/*`) is still open on the network. If you use
MariaDB sync as well as the gate, keep the port on a trusted network or put an authenticating
proxy in front of it. The website-only zip is deliberately ungated — it is for static hosts
without PHP.

## Test data

Settings → *Test data* imports **Northline Computer Co.** from `test-data.json` at the site root: a Halifax shop that stocks PC parts, builds machines and sells at the counter. It is ordinary data, so every tab has something in it: four accounts and fifteen categories, ten customers and vendors, three projects, seventeen items with opening counts (one of them tax-exempt recycling), purchases, two builds, a return and a write-off, eleven invoices (paid, part-paid, overdue, draft and void), five vendor bills (part-paid, open and paid), three estimates, three months of register rows including two transfers, budgets, four recurring bills and two till sales from today.

Use it to try aging, statements, P&L, the Z-report and a walk-in sale. **Download test data** saves the exact JSON the app imports, and the file picker imports an edited file. Importing replaces this browser's copy only — MariaDB is untouched — and rewrites every row's dates relative to the import day, so the two till sales stay today's and the overdue invoice stays overdue however long the file sits.

**Clear test data** removes exactly the rows and identities listed in the JSON; anything you added after importing stays. When you are done, restore your own backup from Settings → Local data. Both actions need the page served over http:// (the Node server or any static server), because the dataset is fetched from the site root rather than bundled into the JavaScript.

The canonical dataset is generated by `js/demo.js`; run `npm run test-data` in `dev/` to rewrite `test-data.json` after changing it. The repository checks validate the JSON, its references, the date rebasing, the import and the clear.

## Ribbon, backups, deleted items and bank files

- **Ribbon interface.** A title bar with the sync pill, then six category tabs — Home, Money,
  Invoices & bills, Business, Reports and Tools. Every bar starts with **New** (transaction,
  transfer, invoice, estimate, bill, item, schedule, contact, account) and **Go to** (every page,
  grouped by category), then shows the open page's commands, the rest of that category's tools, and
  **Sync now** / **Backup**. The category tabs use `js/nav.js`, which the offline checks read to
  prove every page is reachable; `Alt+1`…`Alt+6` switch categories and `Alt+N` / `Alt+G` open the
  two menus. New links carry a nonce, so opening the same form twice in a row still works.
- **Backups.** Settings → *Local data* → **Download backup** writes a JSON file with every row.
  **Restore backup** reads it back and queues each row for sync, so a backup also moves data
  from one browser to another. **Export transactions CSV** is the accountant-friendly flat file.
- **Recently deleted.** Deletes are tombstones, so every removed row is listed on the *Deleted*
  tab with a **Restore** button. Nothing is purged, on purpose.
- **Statement import.** CSV, **QIF** and **OFX/QFX** are detected from the file itself. CSV keeps
  a per-bank column mapping once you import with it, and payee rules (`payee contains` →
  category) categorise recurring shops automatically.
- **Command line.** Press `Ctrl+K`, or ribbon → **Command**, and type against the real books: `balance Chequing`, `spend 12.50 at "Blue Bottle" from Chequing`, `transfer 250 from Chequing to Savings`, `pay invoice INV-2026-0001 from Chequing`, `pay bill BILL-2026-0001 from Chequing`. Add `--dry-run` to validate without saving. Accounts, categories, contacts, invoices and bills are resolved by name, code or number; an ambiguous name is refused with the choices instead of guessing. Writes use the same commit path as the views, so reconciliation locks, overdraft limits, invoice/bill status and payment amounts are checked first. Type `help` for the language.
- **Undo and checkpoints.** Every successful command records the rows it wrote and the rows that were there before it. `undo` reverses the last command, `undo 3` reverses three, and `history` lists what can still go. `checkpoint before-stocktake` marks the current position; after more commands, `undo to before-stocktake` reverses everything since (it does not restore an unrelated snapshot). Checkpoints are named positions in that undo stack, kept in this browser with the last 30 commands, and survive a reload. A bill payment undoes as one unit: its expense and instalment are removed and the bill's old status returns. The reversal is one IndexedDB batch and is refused if a row changed after the command, so a newer edit or another device's sync is never silently overwritten. Undo is local to the command line; HTTP commands are stateless and cannot undo.
- **API / AI entry point.** The command engine is `js/commands.js` (no DOM). In the page, `await window.moneycraft.run('balance Chequing')` returns JSON `{ ok, command, summary, lines, data, records }`; it also accepts a structured object, e.g. `{ command: 'spend', amount: 12.5, payee: 'Blue Bottle', account: 'Chequing' }`, and `{ dryRun: true }`. `window.moneycraft.help()` lists the language. Any API or AI working through the browser can drive the same commands; the module can also be imported in Node with an adapter `{ data, commit, commitMany, schedule }`.
- **HTTP command API.** With the server running, `POST /api/command` runs the same engine against MariaDB in one transaction:
  ```bash
  curl -s localhost:3000/api/command \
    -H 'content-type: application/json' \
    -H 'authorization: Bearer <token>' \
    -d '{"command":"balance Chequing","dryRun":true}'
  ```
  Send a text command or a structured object, plus `dryRun` to validate without writing. The reply is the engine's JSON (`ok`, `summary`, `lines`, `data`, `records`) with `rev`, `writes` and `requestId`. Send an `Idempotency-Key` header (or `idempotencyKey` in the body) when a retry after a lost response must not repeat the write; a replay returns 409 with the original `rev`. `GET /api/command` returns the command list. Writes use the server's rules, audit log and `sync_counter`, so connected browsers pull them on their next sync. The endpoint has the same authority as `/api/sync`: set `API_TOKEN`, and keep the port on a trusted network because there is no per-user login. `/api/command` cannot undo; use the in-app command line for undo and checkpoints.
- **Shared payment rules.** `js/payments.js` owns invoice and bill payment construction — amount, document status, reconciliation lock, overdraft, cheque number, the register row and the document update. The invoice view, bill view, command line and HTTP endpoint all call it, so a rule cannot be fixed in one path and left broken in another.
- **API token.** Set `API_TOKEN` in `dev/.env`, then paste the same value into Settings →
  Connection → *Access token*. Every `/api` call then needs
  `Authorization: Bearer <token>`; `/api/health` stays open so the connection test still works.

- **Search** (Tools → Search, or the *Go to* menu) looks through transactions, invoices, bills, contacts, items,
  accounts and projects at once. The query understands `AND`, `OR`, `NOT` (or a leading `-`),
  parentheses and quoted phrases, plus field filters: `payee:acme`, `category:"Office"`,
  `account:checking`, `amount>100`, `date>=2026-01-01`. A half-typed or wrong query is explained
  above the results instead of breaking the page. With nothing typed it shows **Trending**: what
  each category and payee spent this month against last month, biggest move first, with a
  **Search** button per row. The same language works in the Register search box, and a transaction
  result opens the register on the query that found it. Recent searches are kept in this browser.

### Live bank connections


The flat-file importers cover what banks and Quicken export. A **live feed** (Plaid, Open
Banking, Teller…) is deliberately not included: it needs a public HTTPS callback, a provider
account, per-institution credentials and an ongoing contract — all of which contradict a local
app that runs from a folder. If you ever add one, put the provider secret in `dev/.env`, never
in `js/`.

## Reconciliation and scheduled items

- A statement deposit that is really several register rows — a split payment, or two invoices
  banked together — is linked as a group when the rows add up, sit within a day of the statement
  and share a day or a payee. The same import path then marks every row cleared and stores the
  deposit's fingerprint, so re-importing the statement sees it as already imported. A group that
  adds up but has no payee match is shown as **Check split** in the preview and is not linked on its
  own, so a coincidental sum cannot swallow a real deposit.

- **Reconcile** (Register → Reconcile, or Money → Reconcile). Type the closing balance from your bank
  statement and the date. Moneycraft shows the cleared balance, the all-posted balance and the
  difference, then lists the uncleared rows so you can tick them off. A zero difference means the
  account agrees with the bank.
- **Recurring** (Money → Recurring). A schedule is a payee, amount, account, category, frequency
  (weekly / monthly / quarterly / yearly) and a next date. It can post an expense/income row or
  raise a **draft customer invoice** with its own lines, tax, contact and due days. **Post due
  items** creates one row or draft per missed date and moves the schedule forward — so a rule left
  alone for three months posts three rows, not one. Month-end dates keep their anchor day
  (31 Jan → 28 Feb → 31 Mar).
- Scheduled items are an entity like any other: they sync through the same outbox, and they are
  restorable from the *Deleted* tab.
- Existing databases pick up the new `recurring` table automatically on the next server start
  (`CREATE TABLE IF NOT EXISTS`); the browser cache upgrades its object stores by itself.

- **Transfers** (Register → *Add transaction* → Type **Transfer**) move money between two of your
  own accounts. It writes one row in each account, both sharing a transfer id, and neither counts
  as income or spending, so the P&L, budgets and project totals stay clean. Editing rewrites both
  sides; deleting removes both.
- **Home** (the landing tab) is a configurable financial overview: an **Account snapshot** lists
  every account with its balance, type, currency and last reconciliation, totalled per currency;
  **Needs attention** ranks the five accounts to look at first (overdrawn, past an overdraft
  limit, not reconciled for 30+ days, or holding uncleared rows older than 30 days) with a link
  straight to that account's register or reconciliation. **This month** shows income, spending,
  profit, **Owed to you** and **You owe** (open vendor bills less supplier credit held). The rest
  of the page — month-end close, spending and trend, budgets, scheduled items, recent activity and
  invoices waiting for payment — appears as widgets. **Customise** hides, shows and reorders them;
  the layout is saved in this browser, and links from an account open the register filtered to it.

## Till, items and end of day

- **Items** (Business → Items) are what you sell: a SKU, a name, an optional group, a charge price,
  a unit cost, a reorder level, and whether tax and stock apply. On-hand is never a field you edit:
  it is the sum of **stock movements** — the opening count, purchases, returns, adjustments and every
  till sale — so an edit can never invent or lose units. The tab totals stock at cost and at retail,
  flags what is at or under its reorder level, lists the latest movements and exports CSV.
- **The till** (Business → *Till*) shows one virtual key per active item, with search, barcode entry,
  group and location filters. Variants pick their own price and SKU. Tapping a key adds it, the cart
  takes quantities, tax and an optional customer, and payment can be split across card, cash, bank
  transfer or account credit. For cash it takes the amount received, offers quick keys (Exact, +$5,
  +$10, +$20, +$50, Clear), shows the change, and can round to the nearest 5¢ for a cash drawer.
- **Item ledgers.** Each item can carry a default income account and a default expense account.
  A till sale copies the income account onto its lines and splits the money over the items' own
  accounts, so two differently coded items write two register rows instead of putting everything on
  the first income category. A scanned vendor receipt whose lines matched items does the same with
  their expense accounts when the payment is posted. Office invoices and bills have an **Item**
  column on each line that fills the description, price, tax and line account from the item; a new
  document starts with no document account so those line accounts are what the payment follows.
  Blank falls back to the document account, as before.
- **Charge & receipt** writes a real paid invoice (channel `pos`), its lines, the payment, the income
  row (or rows) in the register, and a stock-out movement per tracked item carrying that item's cost.
  So the sale lands once, in the same tables as every other sale — no separate till ledger. The write
  lives in `js/sales.js` (`chargeSale`): the view only collects the cart, while validation, numbering
  and rollback of already-written rows happen in that one service. The button locks while it works.
- **Tax is per line.** Every invoice line carries a *Taxable* flag; the invoice tax rate applies only
  to the taxable subtotal, rounded once. At the till each cart line copies the item's flag when it
  is added, and the charge writes that same flag onto the invoice line; on an office invoice, untick
  **Tax** on the line. Mark an item exempt under **Items**.
- **Refund vs void.** **Refund items** on a till receipt or in the invoice means the customer
  brought goods back — all of them or only some. The form starts at every remaining unit and can be
  lowered: the original sale, payment and day report stay untouched, the returned value plus its
  share of tax is posted today under *Refunds & returns*, only those units go back on the shelf, and
  the returned quantity is remembered on the invoice line (`refunded_qty`). The invoice reads **Part
  refunded** until the last unit is back, then **Refunded**, and a run of part refunds closes at the
  exact invoice total without a drifting cent. The refund amount comes from the returned
  quantities, not from the expense rows, so deleting a row cannot make the next refund pay twice. **Void sale** means the sale was a mistake: its
  payment and register row are removed, the stock returns, and the invoice is **Void**, so it
  disappears from the day's sales. A sale with any refund cannot be voided — refund the rest
  instead. Both are locked per invoice, so a double tap cannot post twice, and both stop once the
  sale is closed.
- **Stocktake and reorder.** Items → *Start stocktake* freezes the current count, takes a physical
  count per location, posts one adjustment movement per difference and keeps the counted sheet with
  the count date. **Reorder** lists what is at or below its reorder level, suggests a quantity from
  the shortfall and can create a draft purchase order for the chosen vendor. Stock is kept per
  location, so a transfer between shelves is an explicit movement, not a silent overwrite.
- **Touch mode** (the *Touch mode* button, or any screen under 900 px) hides the ribbon and app bar,
  enlarges the keys and steppers, and pins the running total and **Charge** to the bottom of the
  screen, so a tablet or phone can stand on the counter. The choice is remembered; **Exit touch
  mode** brings the rest of the app back.
- **The receipt** prints on its own (72 mm), can be handed to the mail app, or downloaded as text.
  It stores the cash tendered and the change in cents, not just in its note, and a refunded or
  part-refunded receipt prints its marker and how much has come back so far.
- **End of day** is the Z-report: sales, tax, cost of goods and gross profit for a chosen day,
  takings by payment method, and a cash drawer count (opening float + cash takings vs counted) with
  the over/short. It exports CSV and prints.
- Stock is costed at the item's unit cost when it is sold, so the day's gross profit is
  sales − tax − cost of goods. Editing an item's cost later does not rewrite history.

## Integrations & future

Settings → *Integrations & future* is the home for the connections this app deliberately does not
ship yet: email receipts, card terminals, bank feeds, online shop orders, accounting export,
investments, multi-user login, AI, themes. Each entry says what it would add, what it needs and
where it would plug in; the adapter contract lives in `js/integrations.js`. Nothing there connects,
and any provider key would belong in `dev/.env` on the optional server, never in the website files.

## Budgets and reports

- **Budgets** are in Settings → *Monthly budgets*, one row per expense category and month.
  **Carry over** adds what was left of a month's budget to later months: a 200 budget with 150
  spent rolls 50 forward, and the dashboard then shows the larger available amount. Overspending
  is not carried as a debt, and the flag is copied to the next month you create.
- **Profit & loss** (Reports) totals income and expenses by category for this month,
  last month, a quarter, a year or any two dates. It prints a clean sheet
  (Reports → Print) and exports CSV, and it counts register transactions only — draft
  and void invoices are excluded.
- **Management reports** on the same tab add **Gross margin** by item/category, **Inventory
  value** at cost and retail, a **Cash flow forecast · 13 weeks** from open invoices and bills,
  a **Balance sheet estimate** (cash, receivables, inventory and payables), **Tax by rate and
  jurisdiction**, and **Month-end close** for unreconciled accounts, overdue receivables, bills
  due, negative stock and draft documents. These are management views over the same ledger, not a
  second set of books.
- **Sales tax and project profitability** sit under the profit and loss on the same tab: tax
  charged on invoices grouped by rate, and every project with invoiced, received, costs, net and
  margin. Each section exports its own CSV.
- **Contacts** (Contacts & projects) are one list for customers and vendors. A contact is a
  record on its own: its **type** (customer / vendor / both), an **account number** you choose,
  and the usual address fields. It is linked, never copied — an invoice points at the contact as
  a receivable, a register row points at it as a payable, so the same record shows both sides.
  The list adds up each contact's unpaid invoices (Receivable), open estimates (Quoted) and
  linked expenses (Payable), and **Search** filters it by name, email, phone or account
  number as you type.
- **Estimates** (Invoices & bills → Estimates) are quotes: contact, project, issue and valid-until dates,
  tax, lines and notes. They print like an invoice, read **Expired** once the valid-until date
  passes, and **Convert to invoice** copies the lines into a draft invoice and marks the estimate
  **Invoiced**. The estimate and the invoice stay separate records pointing at each other.
- **Vendor bills** (Bills tab) are the payable mirror of an invoice: a vendor, dates, tax and
  lines. A draft is not owed yet; **Mark open** makes it a payable, and **Mark paid** writes one
  expense into the register (tagged to the vendor with a `[bill]` note). Payments can be partial:
  each one is listed on the bill and drops the balance, and the bill closes when the balance
  reaches zero. Deleting a payment (or its register row) reopens the bill.
- **Purchase orders** (Bills tab) record what a vendor is authorised to supply, line by line, with
  quantity, unit cost, tax and an expected date. **Receive** records a full or partial receipt
  against each line and can add the received units to stock; the PO reads **Partial** or
  **Received**. **Add bill** raises a draft bill from the outstanding quantities, and **three-way
  match** compares ordered, received and billed quantities and prices, flagging a short receipt or
  a billed cost above the order. A bill stores `po_id`, so the link survives editing.
- **Scan & match** (Invoices & bills → Scan & match) brings a photographed invoice, a receipt or a
  delivery note into the books. A photo is proof only: the vendor, number, lines, quantities, costs
  and tax are confirmed from the paperwork on screen. A **digital PDF carries its own text**, which
  `js/pdftext.js` reads in the browser (inflating Flate streams, no library, no upload); the same
  box accepts text copied from a web page. `js/scandocs.js` turns that text into suggested lines —
  a price at the end of a line or on the line after it, `2 x`, `1 of:`, a following `Qty: 2` — and
  reads the vendor, number, dates, subtotal, tax rate and total. Every suggestion is shown for
  confirmation; nothing is posted from a guess, and a PDF that is only a picture says so.
  Lines can be linked to inventory items, by hand or by the matcher (SKU or barcode first, then
  name overlap), and a linked line is stored with `product_id`. Choosing a PO fills the invoice
  lines and shows a live ordered/received/billed check, using the same three-way match as Bills;
  differences warn but do not block the draft. **Create draft bill** writes a draft with `po_id` and
  the scan attached. A **receipt** is recorded as a paid bill: it posts the expense out of the chosen
  account and expense category, writes the register row, and (unless unticked) adds matched items to
  stock with one purchase movement per item and the item cost from the receipt. **Match a bank
  transaction** lists register rows on that account (typed or imported) for the same amount within
  ten days; choosing one updates that row (category, vendor, bill tag, cleared) and links the
  payment to it through `billPayment.transaction_id` instead of writing a second expense — and skips
  the funds check, because the money already left. A **delivery note** requires a PO and posts a
  goods receipt through the same receiving service as Bills: it updates received quantities and PO
  status, adds stock and item costs, and attaches the scanned note to the PO. When a PO line points
  at a deleted or missing item, the batch still updates the counters but reports the lines whose
  stock could not be added instead of claiming everything landed. Each purchase order has a **Scan**
  action that opens this page with the PO and the right mode already chosen, and an invoice or
  receipt number already recorded for that vendor is refused as a duplicate. A file already attached
  to a live record is refused as a duplicate scan: `js/fingerprint.js` stores the SHA-256 (or CRC-32
  plus byte length when Web Crypto is unavailable) on each attachment row and the scan page compares
  it before creating anything. When parsed text disagrees with the form's lines and tax, a banner
  shows both totals and the difference. Large photos are resized to JPEG before storage; PDFs may be
  up to 8 MB, while images, CSV and text stay under 1 MB.
- **Supplier returns**: **Record return** on a fully paid bill takes a quantity per line, caps it
  at what is left on the line and stores the returned quantity on the source line. The credit is
  valued at line price plus the line's share of tax, and whole units of a linked stock item are
  put back on the shelf. It writes a negative bill (`BCN-YYYY-NNNN`, `credit_of` the original,
  `credit_total` and reason) and appends the date, credit number and reason to the original bill.
  **Keep as supplier credit** (the default) writes no register row and holds the credit;
  unticked, it also writes the positive register row for money received.
- **Spending supplier credit**: a kept credit sits in the **Supplier credits** ledger on Bills and
  in the contact's ledger. **Apply to bill** spends it against that vendor's open bills and stores
  one `billPayment` with `credit_bill_id` and no account or register row. The target bill's
  balance drops and the credit's **Applied / Available** move together; **Undo** reverses the
  allocation. A cash-refunded credit cannot be spent, and a bill paid by credit cannot also be
  returned or deleted until the application is undone. Vendor statements exclude these
  applications (the negative credit bill already reduces the balance), so nothing is counted
  twice.
- **Account types follow the accounting standard** (`js/accountTypes.js`). Every type belongs to
  one of the five classes — **Asset**, **Liability**, **Equity**, **Income**, **Expense** — with
  its normal balance (debit or credit), balance-sheet or profit-and-loss placement, a suggested
  chart-of-accounts code and a plain-English description. The pickers group the balance-sheet
  classes: **Assets — what you own** (chequing, savings, money market, CD, cash/till, accounts
  receivable, inventory, prepaid expenses, brokerage and retirement accounts, fixed assets,
  accumulated depreciation, other assets), **Liabilities — what you owe** (Visa, Mastercard,
  American Express, Discover, UnionPay, JCB, Diners Club, generic card, accounts payable, sales
  tax, payroll liabilities, deferred revenue, mortgage, auto/student/personal loans, HELOC, line
  of credit) and **Equity — the owner's stake** (owner's equity, retained earnings, owner draws).
  Income and expenses remain Categories, as the reference table explains. A card brand is the
  account type itself, so Settings, Home and Search read “Visa” rather than a generic credit; the
  account list also shows its class. Asset and liability accounts that are not already derived
  from invoices, bills or stock (fixed assets, prepaid, tax payable, deferred revenue) feed the
  balance-sheet report, while receivable/inventory/payable types stay reference-only so nothing is
  counted twice. The server's enum for `account.type` is built from the same list, so the two
  cannot drift. There is also room for **two custom types per balance-sheet class**: Settings →
  Accounts → *Add a custom type* names one (for example “Office equipment”), the value carries the
  class and a slug of the name (`x-a-office-equipment`), so it syncs with the account and fits the
  24-character type column. The built-in list is never replaced; a custom type simply appears in
  its class group with the same normal balance and a custom hint. Editing an account keeps the
  fields its form does not show, including the reconciliation lock, and follows the same opening
  balance rule as Starting balances: a card or loan is typed as what you owe and stored as a
  credit. The first-run setup uses the same rule.
- **Account ledger**: an account name on Home (or Settings → Accounts → **Ledger**) opens
  `#/account?account=…`: the running balance after every row on that one account, the
  cleared/pending split, in/out totals, and that account's saved reconciliation history. Reconcile
  and Register buttons carry the account with them. Long accounts show the latest 300 rows and say
  so; the Register still has the full list.
- **Starting balances**: Settings → Accounts → **Starting balances** (or `#/opening`) puts the
  opening figures for asset, liability and equity accounts in one table, with a books-start date
  and the check that matters: assets must equal liabilities plus equity. A card or loan is entered
  as what you owe and stored as a credit balance. Receivables, inventory and payables are left out
  because open invoices, bills and stock already calculate them. Saving writes each account's
  opening balance atomically.
- **Overdraft limits**: accounts carry `overdraft_limit` (0 blocks an overdraft; every credit card
  brand, loan and investment type is exempt). A register expense, transfer, bill payment, cash refund or
  scheduled expense that would cross it is refused before anything is written. The account list
  shows the limit and Settings edits it.
- **Server-side credit rules**: `dev/server/rules.js` checks cross-row invariants that field
  validation cannot see. Applying customer or supplier credit is refused when it would use more
  than the credit note is worth, and a cash-refunded supplier credit cannot be applied. The same
  guards exist in the browser; the server copy protects against stale tabs and concurrent syncs.
- **One code vocabulary**: `js/codes.js` holds statuses, contact kinds, payment methods, stock
  reasons, document number series and register tags (`[pos]`, `[bill]`, `[refund]`, `[credit]`,
  `[supplier return]`). Views, services and numbering import them instead of repeating strings.
- **One format for dates and codes**: `js/lib.js` owns `isIsoDate`, `dateProblem`,
  `dateFieldsProblem`, `monthProblem`, `percentProblem`, `taxBpProblem`, `lineTaxProblem`,
  `currencyProblem`, `emailProblem` and the combined `rowFormatProblem`. Dates are stored as a real
  `YYYY-MM-DD` (typed `4/12/2026` or `2026-2-4` normalises; `2026-02-30` is refused), budget months
  are `YYYY-MM`, tax rates (header, line and item override) stay in whole basis points 0–10000,
  currency codes are three letters and email addresses must look like one. `state.commitMany`
  checks every row's date, month and tax fields before the IndexedDB transaction opens, so a form
  that misses a check still cannot write a malformed value. The shared document editor, the bill
  and purchase-order editors, payments, receipts, stock movements, recurring items,
  reconciliation, projects, deposits, account currency and the late-fee setting share the same
  messages. `js/validate.js` re-exports the same `isIsoDate` for the server-style assertions.
- **Second-opinion totals**: `js/validate.js` recomputes invoice and bill totals with integer
  BigInt arithmetic, independently of `js/model.js`, and refuses a save when the two disagree.
  Settings → **Check data** audits duplicate ids, orphan child rows, whole-cent fields and both
  customer and supplier credit balances; restoring a backup runs it automatically.
- **Sort and index**: invoices, bills, the register and contacts have a **Sort by** picker.
  Contacts add an A–Z index (with counts) that filters names by first letter. MariaDB carries
  matching indexes for the new credit, status and date lookups (`dev/db/schema.sql`, with
  `ADDED_INDEXES` applying them to existing databases).
- **Contact ledger** (click a contact's name) gathers everything for one record: invoices,
  estimates, vendor bills, payments, linked register rows and the four running balances, with a
  CSV export. Vendors and customers use the same screen.
- **Codes and aging.** Accounts and categories carry a chart-of-accounts style code (1010
  chequing, 5000 materials), used in lists and on the P&L. Reports → **Receivables aging** and
  **Payables aging** bucket what is outstanding into not due / current / 1–30 / 31–60 / 61–90 /
  90+, shaded blue (not due), green through yellow to red, with the stronger shade going to the
  larger amounts. Supplier credit held on account is a negative payable in its vendor's oldest
  bucket, and Dashboard **You owe** subtracts it, so both read what is really left to pay.
- **Your details (FROM block).** Settings → *Your details* keeps any number of sender identities
  — personal, each company, each location — with name, address, email, phone, website/domain,
  payment details and terms. One is the default; every invoice, estimate and bill records which
  identity it used and prints that one. They live in this browser, like the header always did.
- **One document editor.** Invoices, estimates and bills share `js/documents.js` for the editor
  and the printed sheet, so a change to fields, totals or layout lands on all three at once.
- **Client statements** (Contacts & projects → a customer → *Statement*, or the ribbon action) show
  an opening balance, each invoice and payment in date order, and a running balance for any
  period, with print and CSV. A **vendor** gets the same sheet from the purchase side: their
  bills are the charges, the payments you made are the credits, and a contact that is both
  gets a Sales / Purchases switch. A credit note appears as a **Credit note** row and the money
  handed back as **Refund paid**, so a refunded sale nets to zero instead of closing the
  statement short by the refund. Same-day rows keep a fixed order: document, credit note,
  refund, payment.

- **Personal finance pack**: `js/personalcatalog.js` holds 111 coded categories in eleven
  plain-English groups (Housing 7000s through Taxes 8000s, income 4300s) plus Personal chequing
  (1010) and Personal savings (1020). Settings → *Personal finance pack* adds only what is
  missing: a category is skipped when its name or code already exists, and an account is skipped
  by name, so clicking it twice cannot duplicate the chart. Categories carry a `group` field,
  shown in Settings and used by the annual budget view.
- **Planning** (`js/views/planning.js`, route `planning`): planned bills and installments for a
  car, insurance, rent, a loan or a one-off purchase. Each plan stores an amount, due date,
  repeat, category, account and optional tax. **Pay** asks first, writes one ordinary register
  row tagged `[plan]`, and advances the plan with the same anchor-day arithmetic as recurring
  rules; **Skip** advances without writing money. The page also shows overdue/this month/next 30
  days, a 12-month forecast and the year's budget against actual spending. Plans are a normal
  entity (`plans`), so they back up, restore and sync like everything else.
- **Tax gathering**: transactions can carry `taxCents` (“Tax paid (included)”). Reports → *Tax
  summary* combines sales tax on invoices (credit notes negative), tax on vendor bills and tax
  recorded on register rows, breaks it down by quarter and register category, and exports CSV.
  This is a year-end gathering view, not a filed return.

- **Chart of accounts mapping** (`js/chart.js`, Reports → *Chart of accounts*): one table of
  Assets, Liabilities, Equity, Income, Expenses and a tax memo, each line carrying its chart code.
  Account balances come from the ledger, open invoices become 1100 Accounts receivable, open bills
  2100 Accounts payable, inventory 1200, customer credit 2400, supplier credit 2100 and equity
  3000.   Income and expense lines keep their category codes, and each section's range is derived from
  the codes it actually holds so the personal (7xxx/8xxx) and business (5xxx/6xxx) packs both
  read correctly. Invoices store an optional **income account** and bills an optional **expense
  account** (`category_id`), and every invoice/bill line has its own optional `category_id`.
  A payment posts to the document account; with none, it writes one register row per mapped line
  account, splitting the amount by each line's value (largest remainder, so no cent is lost) and
  listing every row id on the payment so removal cleans up all of them. Unmapped lines send their
  share to the first category of the matching kind, and the invoice/bill payment list shows each
  split row and amount in a **Register** column. With nothing mapped the whole amount falls back
  to that first category. The till and documents share one apportioner, `apportionByWeight`
  (`js/payments.js`), which is the only caller of `splitByWeight`; both paths therefore round the
  same cents and cannot disagree. The same `paymentPreview` renders the split in the payment form
  and, via the editor's `paymentSplit` option, under the document editor's totals for a payment in
  full. Mapping coverage counts a document when the document account or every line is mapped,
  ignores drafts, void documents and credit notes, and reports line counts and the unmapped
  documents' value (tax included) beside each KPI. That is the same account a payment posts to, so
  a document with a blank account (the default for a new one) is mapped by its lines, and a
  half-mapped one stays on the unmapped list until every line or the document account is chosen;
  a document with no lines and no account is unmapped. Both document views render one
  `mergeSplitControl` (`js/documents.js`) for **Merge rows**: it offers only the document account
  and the split's own accounts, and the chosen target goes to one `mergeSplitPayment`, so the
  reconciliation check, the target account and the message cannot drift between invoices and
  bills. A status change clears the previous error and message, so a “still a draft” refusal
  cannot outlive **Mark open**. The chart CSV adds the previous period and its change
  per line, plus a document-line block; the unmapped lists show each document's amount (largest
  first), why it is unmapped ("no document account", "line 2 uncoded"), and open the document
  editor, while an uncoded category shows its register total. **Export unmapped CSV** writes the
  same rows with their reasons for whoever assigns the accounts. Settings → Categories has an
  **Edit** action for name, code, group, kind and colour; an empty code is kept as uncoded rather
  than replaced by a suggestion, and a code already in use is refused by name. Settings → *Recode
  category codes* (`js/recoding.js`) previews a code-prefix renumber and can move
  personal income still coded 3xxx into the pack's 43xx range. The service worker precaches every
  module under `js/`; the offline check fails if a new file is not in its shell list.

## Office, staff, email and offline

- **Office** (Business → Office) is the operational dashboard: snapshots with their age and size,
  staff profiles, the server audit trail, email/reminder defaults, an attachment inbox and the
  install/offline status. It also gets a **Snapshot now** ribbon command.
- **Staff and roles** are local profiles: Owner (everything), Manager (day-to-day books, refunds,
  purchasing, reports, backups) and Cashier (till sales only). A profile may carry a hashed PIN.
  Roles hide or refuse actions in the interface; they are not server authentication.
- **Record history** (`js/audit.js`, `js/views/audit.js`). A **History** link on a category,
  account, contact, invoice, bill, cheque-register row, saved reconciliation or staff profile
  opens that record's own audit page (`#/audit?entity=…&id=…`). It merges the local activity log
  with the server audit trail filtered to the record id, shows when/who/action/reference, and
  expands each change to its before → after fields. Columns added after the first release carry
  the entity default as a SQL DEFAULT (`dev/scripts/checks/schema-defaults.mjs`), so older rows
  read the same value as new ones.
- **Audit trail.** Every accepted sync operation is written to the server's append-only
  `audit_log` with the active staff name from `x-moneycraft-actor` (or *Owner* when no profile is
  selected) and the fields it changed. Office → *Server audit trail* filters by staff, record,
  action and date, searches a reference, pages back through older entries, and opens any entry
  to read the before → after change. PIN hashes, tokens and attachment bytes are marked as not
  recorded rather than copied into the log. The log is not synced back into the browser. In
  browser-only mode the same card shows the bounded local activity log (newest 2,000 changes)
  instead, so there is still a record of what changed.
- **Browser storage and backups.** Office reports how much space the books use, whether the
  browser promised to keep them (`navigator.storage.persist`), when a backup file was last
  downloaded, and the result of the startup data check. A storage-full error names the cause and
  points here. Snapshots stay inside the browser profile; the downloaded JSON also carries
  attachment bytes, so it survives clearing site data. Restoring a snapshot or backup writes all
  rows in one browser transaction, and shows what it will add or replace before it starts.
- **Atomic saves.** A till sale, invoice, estimate, bill, purchase order, goods receipt, transfer
  and restore are each written in one IndexedDB transaction across every store they touch, so an
  interrupted save cannot leave half a document behind.
- **Two tabs.** Writes are announced on a `BroadcastChannel`, so the other tab repaints instead
  of showing a stale page, and document numbers share a counter so two tabs do not allocate the
  same one.
- **Attachments.** A receipt or document can be added to an invoice, bill, purchase order or the
  inbox (PDFs up to 8 MB, images/CSV/text under 1 MB). Each row stores its SHA-256 and CRC-32, so
  the scan page can refuse a file that is already attached to a live record. The bytes are kept in
  their own browser store instead of inside the synced row, so a receipt no longer bloats every
  load, snapshot and sync push; a downloaded backup carries the bytes and restoring it on another
  device brings them along. Older rows that still hold a data URL keep working. Moneycraft never
  guesses a total from the image.
- **Offline shell.** `sw.js` caches the app shell (not `/api`) after the first HTTP(S) visit, so
  the interface opens without a network. The outbox still sends when the server returns. An
  update does not take over a running page: the app shows *Reload now* and swaps when you accept,
  and Office warns when a shell file could not be cached. Use the browser's *Install app* action
  (or the Office install button when offered) to add it to the home screen.
- **Browser-only mode.** With mode *This browser only*, nothing is queued for a server at all, so
  an install that is never connected does not accumulate a dead outbox. **Test storage** on the
  connection card counts the rows held in this browser, and choosing a server mode shows how many
  of them will be queued before the switch is saved. Choosing a server later
  seeds the outbox from the rows already in this browser.
- **Email.** With `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` in
  `dev/.env`, invoices, statements and reminders can be sent by the server; without them the
  buttons open the mail app. Office shows whether SMTP is configured. The SMTP password never
  reaches the browser.

## Use the MariaDB server

```bash
cd dev
cp .env.example .env        # Windows: copy .env.example .env
npm install
npm start
```

Edit `dev/.env` first if your MySQL needs a user/password (`DB_USER`, `DB_PASSWORD`; the XAMPP
default is usually `root` with an empty password). On start the server creates the `moneycraft`
database, applies `db/schema.sql`, seeds starter categories and serves the site at
<http://localhost:3000>.

### One-click start

- **Windows:** double-click `dev/start.bat`
- **macOS / Linux:** `dev/start.sh`

Both check Node, create `.env` if missing, install dependencies, run the checks, then start.

### Connect a static copy to a server

Host the site anywhere (or open it from `htdocs`) and point it at the server: **Settings →
Connection** → *Connect to a server* → e.g. `192.168.1.20:3000` → **Test** → **Save**. Queued
edits upload on the first successful sync, so starting browser-only and attaching MariaDB later
loses nothing.

The server listens on `0.0.0.0` and sends CORS headers for `/api`, so another machine or port
can use it. Allow the port through your firewall.

**There is no login.** Keep it to a network you trust, or put an authenticating reverse proxy in
front. Narrow origins with `CORS_ORIGINS=http://localhost:8080` in `dev/.env`.

## Verify it works

| What | How | Needs MariaDB |
| --- | --- | --- |
| Schema, assets, money/CSV/date/invoice/project math | `cd dev && npm run check` | no |
| Fresh schema plus every `ADDED_COLUMNS` / `ADDED_INDEXES` migration, in a disposable database | `cd dev && npm run db:check` | yes |
| The same checks in a browser, plus IndexedDB and a full API round trip | <http://localhost:3000/selftest.html> | yes, for the API part |
| Sync protocol against the running server | `cd dev && npm run smoke` | yes |
| Portable JSON backup of every sync store | `cd dev && npm run db:backup` | yes |

The hands-on checks the automated ones cannot cover — PHP login, `.htaccess`, a real MariaDB
round trip, printing, budget rollover in the browser — are in [../VERIFY.md](../VERIFY.md).

With no database the server still runs: the dashboard stays empty, `/api/health` returns 503 and
the self-test page names the failing part.

## First run, in order

1. **Settings → Accounts** — chequing, savings, cash, credit card…
2. **Settings → Your details** — add each sender identity (personal, company, location), then set the default.
3. **Contacts & projects** — add the customer you bill and the vendors you pay (one list), then a project for the job.
4. **Register** — add or import transactions; tag one with a project and, for a vendor, with the contact.
5. **Estimates** — quote the job, then **Convert to invoice** when it is accepted.
6. **Invoices** — new invoice, pick contact + project, add lines, record payments.
7. **Bills** — enter what a vendor billed you, then **Mark paid** when it is settled.
8. **Items** — add what you sell, with an opening count, then open **Till** and ring up a sale.
9. **Import** — paste or load a bank CSV, map columns, import.

## How the sync works

- Every row has a globally increasing `rev` from the `sync_counter` table.
- Deletes are tombstones (`deleted_at`), never `DELETE`, so other devices learn about them.
- `POST /api/sync` takes `{ since, ops }`: applies the queued operations and returns every row
  with `rev > since` for all entities in one round trip; big first imports page with `hasMore`.
- The browser writes to IndexedDB first and queues the operation in an `outbox` store. The UI
  never waits on the network.
- Conflicts resolve server-wins (last writer to reach the server).

## Adding a field or table

1. `dev/db/schema.sql` — add the column (nullable) or table.
2. `dev/server/entities.js` — add the field with a type (`string`, `enum`, `uuid`, `cents`,
   `int`, `date`, `month`, `bool`) or an entity spec with `table` and `fields`.
3. For a new table also add the store to `js/store.js` (`ENTITY_STORE`) and the entity list used
   by `js/state.js`.
4. Use it in a view. Sync, validation and serialization pick it up automatically.
5. A database that already exists keeps its tables — `CREATE TABLE IF NOT EXISTS` will not add a
   new column to one. Add the column to `ADDED_COLUMNS` in `dev/server/db.js` as well, and every
   server start applies it once (a new *table* needs no entry: it is created on start).

`npm run check` fails if the schema and the entity specs drift apart.

## Invoicing

- Numbers follow `INV-YYYY-NNNN`, computed from the invoices on the device.
- Quantities are hundredths (150 = 1.5); money is integer cents.
- **Tax per line.** Each line can carry its own rate (basis points) and jurisdiction; a blank
  rate falls back to the document rate. *Prices include tax* splits the entered gross into net
  and tax without changing the customer total. A document with no line overrides keeps the old
  single-rate arithmetic exactly, so existing invoices do not move.
- **Delivery.** *Email invoice* uses SMTP when configured and falls back to `mailto:`. Sending
  marks the invoice sent and records the date; **Remind** uses the Office reminder template and
  placeholder substitution. A **payment link** is printed when one is set on the invoice.
- **Late fees** are suggested from the invoice's terms and shown on the document; they are posted
  only when you choose to add the charge, never silently.
- **Recurring invoices** live under Recurring: a template with contact, lines, tax and due days
  creates a draft invoice for each missed date when you press **Post due items**. The draft is
  ordinary data and can be edited before sending.
- **Attachments** on an invoice or bill hold the source PDF or photo; the printed sheet can list
  them but never embeds a remote URL.
- A **discount** is a percentage (basis points) or a fixed amount (cents). It comes off the
  subtotal before tax, and off taxable and exempt value in proportion, so an exempt line stays
  exempt and a full refund of a discounted sale still adds up to its total.
- **On receipt / Net 7 / Net 14 / Net 30 / Net 60** set the due date from the issue date; any
  date can still be typed.
- **Duplicate** copies the contact, lines and discount into a new draft with today's dates and
  the next number. Payments, refunds and the channel are not copied.
- The invoice list filters by status and searches number, contact and note in place, so typing
  in the search box never re-renders the table.
- Every refund also writes a **credit note** (`CN-YYYY-NNNN`): an invoice row with negative
  money, `credit_of` pointing at the sale, `transaction_id` at the refund register row, and
  `credit_total` holding the exact money refunded (recomputing it from lines can differ by a
  cent). Credit notes print as *Credit note*, are excluded from till takings, and net against
  receivables and tax. The refund form asks **when** and **why**: the date and reason go on the
  credit note (`refund_reason`), its register row and the stock return, the original invoice's
  note records the credit-note number, date and reason, and both the invoice and the contact
  ledger show the entry under **Refund ledger · oldest first**, matched to the invoice it credits.
- **Account credit**: tick *Keep as account credit* on a refund and no money leaves; the note sits
  on the contact's account (`credit_note_id` on the payment when spent). **Apply credit** on an
  unpaid invoice consumes the oldest credit first, and statements count the credit note once.
- **Credit limits**: a contact can carry a **Credit limit**. Exposure over it pauses the account:
  new sales, sent invoices and open bills are refused until the balance comes back under.
- **Refund dates** must fall between the invoice's issue date and today.
- Refunds work on any **fully paid** invoice, not only till sales. Money only goes back as far as
  it came in; an invoice with a balance owing is paid or voided instead, because a credit note
  does not adjust that invoice's own balance.
- **Add charges** on a sent invoice creates a **supplementary invoice** (`SUP-YYYY-NNNN`) linked
  by `supplement_of`, for work that came up after the original was sent. The original stays as
  the customer received it, and lists its supplements.
- **Print / PDF** opens the browser print dialog on a clean sheet — "Save as PDF" is the export.
- Recording a payment also writes a `[payment]`-tagged income transaction so balances stay right
  without counting the same money twice on a project.
- Money can arrive before an invoice exists: **Record deposit** on a project.
- `Void` keeps the invoice; `Delete` removes it everywhere.

## Importing statements

Signed amount columns work directly; separate debit/credit columns are supported. Dates accept
`2026-12-04`, `12/4/2026` and `4/12/2026` (pick the order). Duplicates (same account, date,
amount, payee) are skipped by default, so re-importing a file is safe.

## Backup

Three layers, from smallest to largest:

- **Browser snapshots.** Office → *Create snapshot* (also taken automatically once a day and before
  a test-data import) writes the same JSON as Download backup into a separate browser database, so
  clearing the live cache does not remove it. The newest eight are kept and can be downloaded or
  restored. A restore writes rows back and keeps anything added since.
- **Portable JSON.** Settings → *Download backup* exports every row; *Restore backup* reads it on
  another browser and queues it for sync.
- **Server export.** `cd dev && npm run db:backup` writes a JSON snapshot of all 23 sync stores to
  `dev/backups/` (or `BACKUP_DIR`). It uses the same restore format as the browser, so it can be
  opened with *Restore backup*. Run it from cron for scheduled copies. It is a row export, not a
  binary database dump; `mysqldump` still works for a full MariaDB backup:

```bash
mysqldump -u root -p moneycraft > moneycraft-$(date +%F).sql
mysql -u root -p moneycraft < moneycraft-2026-12-04.sql
```

The browser cache is disposable: **Settings → Clear browser cache and re-download** rebuilds it.

## Limitations

- **Staff roles are interface controls, not authentication.** The shared `API_TOKEN` is the real
  server credential; anyone with it can call the API directly. Do not treat the cashier role as a
  security boundary on a network you do not trust.
- Accounts can each carry a currency, but every total adds them 1:1 — keep one currency for now.
- A transaction has one category; split register rows are not supported.
- No live bank API sync (Plaid/Open Banking) — CSV/QIF/OFX import only. Reconciliation matches an
  imported statement; it does not fetch one.
- No barcode *label printer*: a USB/keyboard barcode scanner works as keyboard input.
- Email needs SMTP in `dev/.env`; without it the invoice buttons fall back to `mailto:`. There is
  no inbound email, open/click tracking or hosted payment page.
- Late fees are suggested from the invoice's terms and must be posted deliberately; they are not
  charged automatically.
- Invoice numbers are generated per device; two offline devices could pick the same number.
- Conflict resolution is server-wins, not a merge.
- No server-side PDF rendering; printing goes through the browser.
- The service worker caches the app shell, not the API. The app opens offline, but new data still
  arrives through the outbox when a server is reachable.
- Server backups and recurring jobs are commands/cron, not a built-in scheduler.

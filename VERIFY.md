# Verification checklist

The automated checks cover the arithmetic, the schema/entity agreement and every asset link,
without a database. The rest — PHP, Apache, MariaDB, printing, a real browser — needs a human.
Work down the list and tick what passes; anything unticked is the next thing to look at.

## 0 · Automated checks (no database)

- [ ] `cd dev && npm run check` prints `1737 checks passed, 0 failed`.
- [ ] `npm run check` after any schema change still passes (it compares `dev/db/schema.sql` with
  `dev/server/entities.js` column by column, and checks that every column added after the first
  release carries the same DEFAULT as its entity field, so older rows backfill instead of staying NULL).
- [ ] `python3 -m http.server 8080` in the project root, then <http://localhost:8080> — the app
  paints and the sync pill says **Browser only**.
- [ ] <http://localhost:8080/selftest.html> shows every logic check green (the API section is
  expected to fail until a server is running).
- [ ] Every date field (documents, payments, receipts, stock movements, recurring, purchase
  orders, reconciliation, project start, deposits) refuses a cleared required date, `2026-02-30`
  and text such as `12/04/2026`, naming the field; a typed `2026-2-4` is stored as `2026-02-04`.
- [ ] The shared document editor refuses a tax rate outside 0–100, a line tax rate outside that
  range (named *Line 2 tax %*), a currency that is not three letters (`US`, `USDD`) and a discount
  percent over 100 before it saves anything.
- [ ] A bill's own editor refuses a cleared issue date, a tax rate outside 0–100 and a line tax
  outside that range, and leaves the stored bill unchanged.
- [ ] An item's **Tax override %** refuses a value over 100; **Delivery settings → Late fee %**
  refuses a value over 100 and shows the message on that card. Budget months are always `YYYY-MM`.
- [ ] Contact, identity and staff email fields refuse `not-an-email` or `a@b` with a clear message
  and still accept a blank optional email.
- [ ] A malformed value cannot reach storage even when a form misses it: `state.commitMany` names
  the date, month or tax field and writes nothing (try a prepared row whose `date` is
  `12/04/2026`, whose `month` is `2026-13`, or whose `taxBp` is `15000`).

## 1 · Browser-only first run

- [ ] A first visit shows one setup panel: connection mode and the first account, nothing else.
- [ ] The first-run account form is the same one Settings uses: **Name, Code, Type, Currency,
  Opening balance** and **Overdraft limit**. Choosing a card or loan turns the opening hint into
  “what you owe”; entering 500 stores −50000 and the account takes the type's suggested code.
- [ ] Reload keeps the account (IndexedDB) with no server involved.
- [ ] Settings → *Connection* keeps the mode you pick: choosing **This browser only** and pressing
  **Save connection** leaves that value selected (it does not snap back to the saved mode on the
  repaint), the server address and token enable only in server mode, and the pill reads
  **Browser only**.
- [ ] Settings → *Connection* → **Test storage** reports how many rows are held in this browser,
  and selecting a server mode shows “N rows … will be queued for the server when you save” before
  the switch is saved.
- [ ] Settings → *Clear browser cache and re-download* empties the app. Without a server there is
  nothing to re-download, so an empty app is correct here.
- [ ] In **This browser only** mode, importing test data or editing never shows the “Not everything
  reached the server” banner or a rejected-changes pill: the pill stays **Browser only** with the
  queued count. A refused change from an earlier server mode waits quietly instead of being
  reported as a sync failure, and the banner returns only when a server is configured.
- [ ] Register → **Add transaction**: type a payee, save with amount `0` → the error appears and
  the payee you typed is **still in the field**. A validation repaint must not clear the form.
- [ ] Register ribbon → Review → **Reconcile**: before typing a closing balance, Difference shows
  `—` with *enter the closing balance* — not a large negative number, and no "statement is lower"
  warning. Type the correct closing balance → Difference is 0 / *balanced*.
- [ ] Change the statement date or account while a balance is typed → the balance field clears
  rather than comparing one statement's figure with another account.

## 2 · PHP host gate

- [ ] Copy the site into `htdocs`, copy `moneycraft.account.example.php` to
  `moneycraft.account.php`, open `/moneycraft/`.
- [ ] With the shipped `CHANGE-ME` password, login is refused and says so.
- [ ] Set a real password hash (instructions are in the file), log in, and the app appears.
- [ ] `?logout=1` signs out and returns to the login form.
- [ ] `/moneycraft/dev/` and `/moneycraft/moneycraft.account.php` are not downloadable (`.htaccess`).
- [ ] The static copy (no PHP) still opens `index.html` normally.

## 3 · MariaDB and the Node server

- [ ] `cd dev && npm install && npm start` with MySQL running → the server listens on 3000 and
  `/api/health` returns JSON naming the `moneycraft` database.
- [ ] The database holds 26 tables: `sync_counter`, `sync_ops`, `audit_log`, and the 23 sync stores
  (accounts, categories, transactions, budgets, recurring, recurring_lines, clients, projects,
  estimates, estimate_lines, bills, purchase_orders, purchase_order_lines, bill_lines,
  bill_payments, invoices, invoice_lines, products, stock_movements, attachments, staff,
  reconciliations, payments).
- [ ] `clients` has `kind` and `account_number`, `transactions` has `contact_id`, `accounts` and
  `categories` have `code`, `invoices`, `estimates` and `bills` have `issuer_id`, `invoices` has
  `channel`, and `payments` has `transaction_id` — on a fresh install **and** on a database created
  before this change (restarting the server adds them; the old client rows read as customers).
- [ ] `npm run db:check` passes: it creates a disposable database, verifies every added column and index, drops them, reruns the migrations and verifies they return, then drops the database. It never touches the configured `moneycraft` database.
- [ ] `npm run db:backup` writes a JSON file under `dev/backups/` naming all 23 stores; restore it
  through Settings → *Restore backup* on a disposable browser and the rows return.
- [ ] `npm run smoke` passes.
- [ ] `budgets` has the `rollover` column — on a fresh install **and** on a database created before
  this change (restarting the server adds it; see *Upgrading* below).
- [ ] Add a transaction in the browser → the row is in `SELECT * FROM transactions` once the pill
  says **Synced to MariaDB**.
- [ ] Stop the server, add a transaction → the pill reports offline/queued; start the server → the
  row uploads on its own.

## 4 · Sync protocol and the API token

- [ ] Set `API_TOKEN` in `dev/.env` and restart. `/api/health` stays open (200).
- [ ] Clear the token in Settings → Connection and sync → the pill says the **token was rejected**
  (it must not fall back to "Browser only" and pretend everything is fine).
- [ ] Paste the correct token → **Synced to MariaDB**.
- [ ] On a static host with no API, the pill stays **Browser only**. A host that answers `/api`
  with an HTML page (SPA fallback) must also stay browser-only, with no JSON error in the pill.
  These paths are covered by the sync-fallback test; see them once on real hosting.
- [ ] With `API_TOKEN` unset, the same request succeeds without a header.
- [ ] `curl -i -X OPTIONS http://localhost:3000/api/sync -H "Origin: http://localhost:8080"` →
  204 with CORS headers; a foreign origin is refused unless it is in `CORS_ORIGINS`.

## 5 · Budgets and rollover

- [ ] Settings → *Monthly budgets*: set 200 for Groceries in January and tick **Carry over**.
- [ ] Spend 150 in January, then set February to 200 → the dashboard shows **Available 250** and
  **Carried in 50** for February.
- [ ] Overspend January (spend 260) → February's carried amount is 0, not −60. Overspending is not
  a debt carried forward.
- [ ] Untick **Carry over** → the carried amount disappears from Settings and the dashboard.
- [ ] Set a February budget through the amount field → **Carry over** is already ticked, because
  the choice is copied from the latest month's row.
- [ ] A category with no budget in the shown month contributes nothing to the dashboard.
- [ ] Reload with a server connected → the rollover tick survives the round trip.

## 6 · Profit and loss

- [ ] The **Reports** ribbon tab appears between Clients & projects and Import, and its commands
  are Print and Export CSV.
- [ ] This month / Last month / This quarter / This year return sensible dates; typing custom
  dates switches the range to *Custom dates* and updates the report immediately.
- [ ] A start date after the end date is corrected instead of showing an empty report.
- [ ] Income and expense totals match the register for the same period, and each category total
  adds into its total row.
- [ ] Net profit = income − expenses; a loss is shown in red.
- [ ] Draft and void invoices do not change the report (only register transactions count).
- [ ] **Export CSV** opens in a spreadsheet with income rows, expense rows, both totals and net.
- [ ] The **Sales tax** section groups invoices in the period by rate (including "No tax"), with net, tax and gross; a draft is not counted.
- [ ] **Project profitability** lists every project with invoiced, received, costs, net and margin; a project with no income shows — for margin.
- [ ] The tax and project sections each export their own CSV.
- [ ] The report's period control and the export buttons are hidden from the printout.
- [ ] On paper or in the print preview, the report has a real page margin (nothing flush against the paper edge) and no column is clipped.

## 7 · Invoices, contacts, projects and statements

- [ ] Editing an invoice or bill keeps fields the editor does not show. Seed an invoice with
  `channel: web`, a `sentOn` date, a payment link and a late-fee rate, edit its notes and save:
  every one of them survives, and the notes change.

### Contacts (customers and vendors together)

- [ ] Contacts & projects shows one list. A row can be a **Customer**, a **Vendor** or **Customer & vendor**, and has an account number of your own.
- [ ] **Sort by** offers Name A–Z, Newest, Most receivable and Most payable. The **A–Z index** filters to names starting with a letter and counts only the contacts in the current show/search filter. Clicking **All** clears it.
- [ ] The **Show** filter switches between all contacts, customers and vendors; a *both* contact appears in both lists.
- [ ] **Search** narrows the list as you type — name, email, phone or account number — with the caret staying in the box, and clearing it brings everyone back.
- [ ] Adding a contact with only a name works; the type defaults to Customer (existing clients do too).
- [ ] A customer's **Receivable** is the unpaid balance of their invoices, **Quoted** is the value of their open estimates, and a vendor's **Payable** is what the register rows linked to them add up to.
- [ ] Register → **Add transaction** → *Contact (optional)*: pick a vendor and the empty payee fills with their name; save, and the contact's Payable and the payee hint in the list both show it.
- [ ] Deleting a contact that still has invoices is refused; deleting one with only transactions warns and unlinks them.
- [ ] A vendor row has no **Statement** button; a customer or *both* row does.

### Estimates

- [ ] Estimates is its own ribbon tab between Invoices and Contacts & projects.
- [ ] New estimate takes a contact, project, issue date, valid-until date, tax rate, currency and lines, and totals tax the same way an invoice does.
- [ ] An estimate past its *valid until* date reads **Expired** without being edited; a draft with a future date stays **Draft**.
- [ ] **Print / PDF** shows only the estimate sheet, with the contact's account number under *Prepared for*.
- [ ] **Convert to invoice** creates a **draft** invoice with the next invoice number and the same lines, and the estimate becomes **Invoiced** with a link to it. Converting twice is refused.
- [ ] Double-clicking **Convert to invoice** still creates exactly one invoice (no duplicate number, no duplicated lines).
- [ ] Deleting the converted invoice puts the estimate back to **Accepted** with no invoice link, so it can be converted again.
- [ ] An estimate whose contact later became a vendor still shows that contact in the Contact field instead of going blank.
- [ ] Deleting an estimate removes its lines; both appear on the *Deleted* tab and restore.

### Vendor bills

- [ ] Bills is its own ribbon tab between Estimates and Contacts & projects.
- [ ] New bill takes a vendor (vendors and *both* contacts), project, dates, tax, lines and notes; the total taxes like an invoice.
- [ ] A draft bill is not counted as payable; **Mark open** makes it owed, and an open bill past its due date reads **Overdue**.
- [ ] **Record payment** asks for a date, an amount (defaulting to the balance) and an account; it records one expense in the register tagged to the vendor with a `[bill]` note.
- [ ] Paying part of the bill leaves it **Open** (overdue wins if past the due date), shows the remaining balance, and lists the payment under **Payments**.
- [ ] Paying the rest closes the bill as **Paid**; the register holds one expense per payment and they add up to the bill total (no double counting).
- [ ] Deleting a payment removes its register row and reopens the bill; deleting the register row directly also removes the payment and reopens the bill.
- [ ] A bill marked paid in an older version (no payment rows) still shows a zero balance, not the full amount.
- [ ] **Print / PDF** shows only the bill sheet, with the vendor's account number under *Bill from*.
- [ ] **Purchase orders** sits under All bills: **New purchase order** takes a vendor, approved amount, ordered/expected dates and a status; **Add bill** opens a draft bill against it, and the PO then shows that bill number and **Received**.
- [ ] **Scan & match** is under Invoices & bills and in **New**, with three document types: vendor invoice, receipt (already paid) and delivery note / packing slip. Choosing a photo previews it and stores the file.
- [ ] Choosing a digital PDF reads its text layer into **Text from the document** without uploading it; pasting text from an order email works the same way. **Fill the form from this text** fills the lines, vendor, number, dates and tax rate, and says how many lines were matched to inventory items. A PDF that is only a picture says it has no text layer instead of guessing.
- [ ] Each line has an **Inventory item** picker with a *Probably …* hint from the matcher (an SKU or barcode in the text wins, then the item name); a linked line reaches the bill as `product_id`.
- [ ] Each purchase order row has **Scan**: it opens Scan & match with that PO and vendor filled, in delivery mode when something is still due and invoice mode otherwise.
- [ ] An invoice scan with a vendor, number and confirmed lines creates a **draft bill** with the PO link and the scan attached; **Open bills & POs** shows it in Bills.
- [ ] Entering an invoice number already recorded for that vendor is refused and names the existing bill; a void bill's number can be used again.
- [ ] Choosing a PO fills its lines and shows **Check against the purchase order**; a quantity or cost that differs from ordered/received is flagged, while a matching line reads **Matches**. The draft can still be created.
- [ ] A receipt scan asks for the account it was paid from and is saved as a **paid bill**: the register shows one expense for the total under the chosen **Expense category**, and matched stocked items appear as purchase movements at the receipt's cost (untick **Add matched items to stock** to skip them). An account without the funds refuses the receipt before anything is written, and a receipt number already recorded for that vendor is refused.
- [ ] **Match a bank transaction** offers register rows on that account for the same amount within ten days of the purchase date. Choosing one links the receipt to that row (no second expense), files the chosen category, clears the row and adds the bill tag to its note; the receipt notice says it was matched. A row already used by another payment is not offered, and a saved match that no longer fits the amount or account is refused with a clear message.
- [ ] A delivery-note scan requires a PO. Its PDF or pasted text fills the PO lines it mentions (**Fill quantities from the text**), capped at what is still due, with the rest left for hand entry. Posting quantities less than the remaining amount leaves the PO **Part received**; posting the rest closes it as **Received**, adds the stock and updates the item cost, and the scan appears on the PO's attachments.
- [ ] A delivery (in Scan & match or Bills) whose PO line points at a deleted or missing inventory item still posts the received quantities, but says **No stock was added for … the inventory item is deleted or missing** instead of claiming stock updated. A line with no item link is not reported.
- [ ] A delivery quantity above what is left is refused with the amount remaining, and a fully received PO says there is nothing left to check in.
- [ ] An image over 1 MB is resized before attaching. A PDF up to 8 MB is accepted and read for its text; a larger PDF is refused with a clear size message, and images, CSV and text files stay capped at 1 MB.
- [ ] Choosing a file that is already attached to a live bill or purchase order shows **This exact file is already attached to …** and saving is refused until a different file is chosen. Restoring the original record's data (or deleting the attachment) allows it again; the match uses SHA-256, falling back to CRC-32 plus byte length.
- [ ] After **Fill the form from this text**, a printed total that differs from the lines and tax on screen shows a **warn** banner naming both totals and the difference. Editing the lines or tax until they agree removes it; shipping, discounts and fees are called out as the likely missing lines.
- [ ] Saving an invoice, receipt or delivery with no date, an impossible date, a tax rate outside 0–100, a due date before the invoice date, or (for a receipt with stock) no location is refused before anything is written.
- [ ] **Record return** on a fully paid bill asks for a quantity per line, never more than that line's remaining quantity, and values the return at line price plus its share of tax. A line with a stock item puts the whole units back on the shelf. Ticked **Keep as supplier credit** (on by default), it writes **BCN-YYYY-NNNN** with a negative total, no register row, and appends the date, amount, `BCN` and reason to the original bill's note. Unticked, it also writes a positive register row under *Refunds & returns*.
- [ ] Returning part of a line leaves the rest returnable and shows the returned quantity against the source line; returning the rest values the credit at exactly what is left, with no rounding drift.
- [ ] A kept supplier credit appears under **Supplier credits** with Credit, Applied and Available. **Apply to bill** offers that vendor's open bills, defaults to the smaller of the credit and the amount due, and pays the bill without a register row. The credit detail shows a **Credit ledger** of applications, each with **Undo**; undoing reopens the bill and returns the amount to the credit.
- [ ] A supplier credit already refunded in cash cannot be applied. A bill paid with supplier credit hides **Record return** and **Delete** until the application is undone.
- [ ] A contact with a **Credit limit** above zero pauses once exposure passes it: a new sale, invoice or bill for that contact is refused with *Account paused*, and the contact row shows a **Paused** chip. A limit of `0.00` never pauses.
- [ ] Linked refund rows are read-only: a register row that pays a credit note shows **Linked** instead of Edit/Delete, and the payment that funded a refund has no delete button.

### Contact ledger

- [ ] Contacts & projects → click a contact name → a ledger opens with Receivable, Quoted, Billed to you and Payable.
- [ ] The ledger lists that contact's invoices, estimates, vendor bills, payments received and every register row linked to them, with the same statuses as their own pages.
- [ ] **Statement** opens the customer statement from the ledger; **Export CSV** writes every section plus the three summary balances.
- [ ] A vendor's ledger has the same **Statement** button: the sheet says **Bill** in the Type column, ends with **Balance owed**, and lists the payments you made.
- [ ] A vendor's ledger shows bills and expenses; a customer's shows invoices, quotes and payments.

### Codes and aging

- [ ] Settings → Accounts has a **Code** column; leaving it empty fills in the usual number for the type (1010 chequing, 2010 credit…), and the list sorts by code.
- [ ] Accounts have an **Overdraft limit** (0 blocks an overdraft). A register expense, transfer, bill payment, cash refund or scheduled expense that would go past it is refused with the amount by which it would exceed the limit. Credit cards, loans and investments show — and are exempt.
- [ ] Settings → Categories has a **Code** (5000 expense, 4000 income by default); the P&L shows `code · name` for each category.
- [ ] Reports → **Receivables aging (A/R)** and **Payables aging (A/P)** show not due / current / 1–30 / 31–60 / 61–90 / 90+ per contact with totals, and each has its own CSV.
- [ ] A supplier credit held on account appears in payables aging as a negative amount in its vendor's oldest bucket, so that vendor's total and the report total net to what is really owed. Dashboard **You owe** nets the same credit.
- [ ] An invoice or bill due in the future lands in **Not due** (blue), not in Current.
- [ ] Aging cells shade blue for not due, green for current, through yellow to red at 90+, with the larger amounts in a row shaded more strongly.
- [ ] The aging legend and colours still print (colours are forced on) and the seven columns fit the page with nothing clipped.

### Your details (FROM block)

- [ ] Settings → **Your details** lists identities with a **Default** marker; the shipped header becomes the first identity.
- [ ] Adding a second identity (label, name, address, website/domain, payment details, terms) and clicking **Use as default** changes what statements print.
- [ ] A new invoice, estimate or bill records the default identity; **From (your details)** on the editor switches it for that document only.
- [ ] The printed sheet shows that identity's name, address, email, phone, domain, bank details and terms — not another identity's.
- [ ] Deleting the default identity falls back to another and the app keeps working; documents that used it fall back to the default.

### Shared document editor

- [ ] Invoice, estimate and bill editors all show the same Number / party / From / Project / Status / dates / Tax / Currency fields and the same line editor.
- [ ] The invoice payment panel, estimate conversion and bill payments still work after the shared editor (see the sections above).
- [ ] Each printed sheet says Invoice, Estimate or Vendor bill, with the right party label (Bill to / Prepared for / Bill from) and totals rows.

### Integrations

- [ ] Settings → **Integrations & future** lists the planned connections (email receipts, card payments, bank feeds, shop orders, accounting export, investments, users, AI, themes) with status, where each plugs in and what it needs.
- [ ] Nothing there claims to be connected and no key is stored in the website files.

### Statements and invoices

- [ ] Contacts & projects → a customer row → **Statement** shows an invoice/payment ledger with an opening balance, charges, payments and a closing balance, with the account number under *For*.
- [ ] For Cedar & Co. the statement lists **INV-2026-0009**, **CN-2026-0001**, **Refund paid** and the payment; the closing balance is **$1,623.40**, the same as the ledger's Receivable, and the summary shows **Refunds $79.35**.
- [ ] Pick a period that starts after an old invoice: its amount appears as the opening balance, not as a charge in the period. A refund paid before the period starts carries into the opening balance with its credit note, so the two still cancel.
- [ ] Draft and void invoices do not appear; payments recorded against a project show as a **Deposit**.
- [ ] **Print** shows only the statement sheet: no app bar, ribbon, toolbar, buttons or footer, and the card heading does not repeat above it.
- [ ] **Export CSV** opens with opening balance, every row and the closing balance.
- [ ] The ribbon action **Statement** opens the same sheet from any tab, for a customer or a vendor.

- [ ] New invoice → the Contact list offers customers and *both* contacts, not pure vendors, and the sheet shows their account number.
- [ ] New invoice → the due date defaults to 30 days after the issue date, the same calendar day
  in every timezone (no off-by-one).
- [ ] **Print** shows only the invoice sheet: no app bar, ribbon, footer or controls.
- [ ] Recording a payment moves the invoice to part paid, and the project net and account balance
  each move once (no double counting of the mirror transaction).
- [ ] A void invoice stays visible but drops out of "Owed to you".
- [ ] New invoice → set **Discount** to *Percent* and `10.00`: the discount comes off the
  subtotal before tax, the totals show it, and the saved invoice keeps it.
- [ ] Set the discount to *Fixed amount* `25.00`: the total drops by $25 plus the tax on that
  $25, and an exempt line stays untaxed.
- [ ] **On receipt / Net 7 / Net 14 / Net 30 / Net 60** set the due date that many days after the
  issue date.
- [ ] **Duplicate** opens a new draft with the same contact, lines and discount, a fresh number
  and today's dates; no payments or refunds are copied.
- [ ] The list **Status** filter and **Search** box narrow the table without a reload; clearing
  both brings every invoice back.
- [ ] Refunding items at the till (section 9) writes a **Credit note CN-YYYY-0001** into Invoices:
  negative money, the returned units, status **Credit note**.
- [ ] The credit note's **Reconciliation** card names the refund register row and links back to
  the original invoice; the invoice's **Refund ledger** card lists it oldest first with its
  refund date, reason, amount and register row.
- [ ] **Print / PDF** prints a sheet titled *Credit note* with negative amounts, and **Email
  credit note** opens a mail draft when the contact has an email address.
- [ ] Tick **Keep as account credit** in the refund form: no refund expense appears, the credit note has no register row, and the invoice detail offers **Apply credit** on the next unpaid invoice. Applying it writes a `[credit]` payment for the oldest credit first; the statement counts the credit note once, not the application too.
- [ ] A refund dated in the future, before the invoice's issue date, or with an impossible date is refused before anything is written; the date field is bounded to the invoice date and today.
- [ ] Refunding the rest adds a second credit note; the two add up to the sale, the day's Z-report
  still shows only the original sale, and the tax report nets the credit notes.
- [ ] **Add charges** on a sent invoice opens a draft numbered **SUP-YYYY-0001** with the same
  contact, project, currency and tax, and the note *Additional charges for …*.
- [ ] Saving it prints as **Supplementary invoice** with *Additional to* and *Additional charges*,
  and the original invoice lists it under **Supplementary invoices**; the original is unchanged.

### Transfers and the dashboard

- [ ] Register → **Add transaction** → Type **Transfer**: pick From and To accounts and an amount, then **Add transfer**.
- [ ] Each account gets its own row labelled **Transfer**; neither is counted in the register's in/out note.
- [ ] Profit & loss, budgets and project totals do not change; both account balances and **Total balance** do.
- [ ] **Edit** a transfer → both sides change; **Delete** → both sides go and the balances return.
- [ ] Dashboard shows **You owe** next to **Owed to you**, with the open-bill count.

## 8 · Till and inventory

### Items

- [ ] Ribbon → **Items** → **New item**: SKU, name, charge price, unit cost, opening stock, reorder level.
- [ ] The list shows the opening count as **On hand**, and **Stock at cost** / **Stock at retail** add up.
- [ ] **Stock** on a row → purchase 5 with a new unit cost: on-hand rises and the item's cost follows.
- [ ] An adjustment of −2 lowers on-hand without touching the cost.
- [ ] An item at or under its reorder level appears in **Low stock** and its count is red.
- [ ] A service with **Track stock: no** sells without a count and shows *Not tracked*.

### The till

- [ ] Ribbon → **Till** shows one key per active item, with price and on-hand; **Find** and **Group** narrow the keys.
- [ ] Tapping a key twice makes the quantity 2; the stepper and ✕ change or remove it.
- [ ] A tax percent adds tax to the total; **Cash** asks for cash received and shows the change.
- [ ] **Touch mode** hides the ribbon and app bar, enlarges the keys, and pins the total and **Charge** to the bottom of the screen; **Exit touch mode** brings the chrome back, and the choice survives a reload.
- [ ] Cash offers **Exact**, **+$5 / +$10 / +$20 / +$50** and **Clear**; **Exact** fills the amount and the change reads $0.00 after charging.
- [ ] **Charge & receipt** writes one invoice (channel `pos`, status paid), its lines, a payment, an income row in the register, and a stock-out movement per tracked item.
- [ ] Selling more than is on hand is refused, naming the item.
- [ ] The receipt shows the business identity, items, tax, total, method and change; **Print** shows only the receipt, **Email** opens the mail app, **Download** saves a .txt.
- [ ] **End of day** totals sales, tax, cost of goods and gross profit for the day, breaks takings down by method, and compares counted cash with the float plus cash takings.
- [ ] **Export sales CSV** and **Print Z-report** work from the end-of-day card.
- [ ] After closing the day, the inventory count and the register both match the sale.

## 9 · Import

- [ ] A CSV with separate debit/credit columns imports, and amounts are not doubled.
- [ ] Re-importing the same file skips duplicates (same account, date, amount, payee).
- [ ] QIF and OFX/QFX files are detected without choosing a format.
- [ ] A payee rule (payee contains → category) applies on the next import.
- [ ] The column mapping is remembered per bank.

## 10 · Scheduled items

- [ ] A monthly schedule anchored on 31 January, posted on 1 April, creates three transactions
  (31 Jan, 28 Feb, 31 Mar) and leaves the next date at 30 April.
- [ ] Posted rows are pending (uncleared), so they show up in Reconcile.
- [ ] A deleted schedule is listed on the Deleted tab and restores.

## 11 · Backup, restore, deleted

- [ ] Download backup → clear the browser cache → restore → every row returns, including budgets
  with their rollover flag and scheduled items.
- [ ] Restored rows upload to MariaDB on the next sync.
- [ ] The Deleted tab names each tombstone's type, and Restore puts the row back.

## 12 · Printing

- [ ] Invoice and profit-and-loss print previews are clean at 100% zoom, on A4 and Letter.
- [ ] Long category lists are not clipped.

## 13 · Upgrading an existing database

- [ ] Start the server against a database created before this change → no SQL error, and
  `budgets.rollover` now exists (added by `ADDED_COLUMNS` in `dev/server/db.js`).
- [ ] Existing budgets keep working with rollover off until it is ticked.

## 14 · Home

- [ ] **Home** lists every account with its balance, type, currency and last reconciliation, with a
  per-currency total; archived accounts are marked and left out of the total.
- [ ] An account link or **Register** opens the register filtered to that account; **Reconcile**
  opens the reconciliation for it.
- [ ] **Needs attention** shows at most five accounts, worst first, each with a reason chip. An
  overdrawn cheque account ranks above a merely unreconciled one, and a negative credit-card
  balance is not called overdrawn.
- [ ] **Customise** → untick Budgets, move Recent activity to the top, **Done**: the page changes
  and keeps the layout after a reload. **Reset to defaults** restores the shipped order.

## 15 · Search and trends

- [ ] **Search** tab → type `acme`: transactions, invoices, bills and contacts that mention it are
  grouped, each with a count. **Open** goes to the owning page.
- [ ] `coffee OR tea`, `coffee AND NOT refund`, `(coffee OR tea) AND milk`, `"acme ltd"` and
  `amount>100` all narrow as expected; `category:"Office supplies"` and `date>=2026-01-01` work.
- [ ] A broken query (`payee:"acme`, `coffee AND`, `colour:red`) explains the problem above the
  results instead of showing everything.
- [ ] Register search accepts the same language; a bad query shows the reason and no rows; a
  transaction result from Search opens the register already filtered to it.
- [ ] With the Search box empty, **Trending** lists categories and payees by the size of the change
  against last month (new / gone included), and **Search** on a row runs the matching query.
- [ ] A finished search appears under **Recent searches** and survives a reload; **Clear history**
  removes it.

## 16 · Test data (JSON)

Settings → **Test data** → **Import test data** (confirm). Expected after importing:

- [ ] Settings switches the default FROM block to **Northline Computer Co.** and keeps a **Personal** identity too.
- [ ] Dashboard shows cash, chequing, savings and card balances, money in/out and the low-stock items; **You owe** is the gross open bills less any supplier credit held.
- [ ] Invoices: 12. **INV-2026-0002** is overdue and part paid, **$1,623.40** still due; **INV-2026-0001** is 31–60 days; **INV-2026-0011** is a draft and **INV-2026-0005** is void — neither counts in receivables. **CN-2026-0001** is a **$79.35** credit note for the part-refunded **INV-2026-0009**.
- [ ] Bills: 5. **BILL-2026-0001** is part paid, **$1,930.00** due; **BILL-2026-0002** $1,595.00; total payables **$3,604.00**.
- [ ] Items: 17. On hand **CPU 12, RAM 23, Office PC 4, Gaming PC 1**; low stock shows **3** (Gaming PC, fan, demo unit); stock value is at cost.
- [ ] Till → **End of day** for today: **2 sales, $292.10, tax $38.10, cost of goods $148.00, gross profit $106.00**; cash $31.05, card $261.05.
- [ ] Register → **All months**: 22 rows, including the Pacific Components bill payment and two transfers; income/out totals ignore the transfers.
- [ ] Contacts → Cedar & Co. statement shows the part payment; Pacific Components shows the part-paid bill.
- [ ] Reports: receivables **$7,076.70**, payables **$3,604.00**, aging spread across not due, 1–30 and 31–60.
- [ ] Settings → **Check data** → **Run check**: shows **No errors** on the shipped test data. A restored backup runs the same check automatically.
- [ ] Settings → **Download test data**: `test-data.json` downloads with 197 rows and `asOf` set to today.
- [ ] Settings → **Local data** → **Download backup**, then **Clear browser cache**, then **Restore backup**: the same numbers come back.
- [ ] Add your own account, then Settings → **Clear test data** (confirm): 197 rows and the Northline identities go, and the account you added stays. The app returns to an empty state without errors.
- [ ] Edit a product price in `test-data.json`, import it, and the till shows the new price. Revert the edit afterwards.
- [ ] `cd dev && npm run test-data` rewrites `test-data.json` with 197 rows and today's `asOf`.
- [ ] Open the app from `file://` and try to import: the card explains that the JSON must be served over http:// rather than failing silently.
- [ ] A walk-in sale charged at the till is accepted by the server (the invoice has no contact).

## 16 · Line tax, refunds and voids

- [ ] Items → mark an item **Tax exempt**, then add it and a taxable item to the same till cart with
  tax 15%: only the taxable line is taxed, rounded once on that subtotal.
- [ ] Invoices → edit an invoice and untick **Tax** on one line: the editor total stops taxing it,
  and the saved invoice keeps that line exempt.
- [ ] Charge the cart: the invoice lines keep their own *Taxable* flag, and the receipt shows the
  same tax and total as the cart.
- [ ] **Refund items** on the receipt: set a **Refund date** and a **Why**, lower one line to a
  single unit and submit. The invoice reads **Part refunded**, one refund expense appears in the
  register under *Refunds & returns* for that unit plus its tax share, only that unit is back in
  stock, and **End of day** for the sale's day still shows the original sale (a refund must not
  rewrite history).
- [ ] The credit note, its register row and the stock return all carry the chosen date, the
  credit-note number and the reason; the original invoice's note gets `Part refunded … · CN-… —
  reason`, and the contact's ledger lists the refund under **Refunds and credit notes · oldest
  first**, matched to the invoice it credits.
- [ ] Refund the rest: the invoice reads **Refunded**, the stock is fully back, and the refund rows
  add up to the invoice total — no missing or extra cent.
- [ ] **Void sale** is no longer offered after a part refund, and calling it is refused.
- [ ] **Refund items** on a fully paid office invoice (not just a till sale) writes a credit note and
  no stock movement; **Refund items** is not offered when the invoice still has money owing, and
  calling it is refused.
- [ ] A credit note itself has no **Refund items**: it is a credit, not a sale.
- [ ] **Void sale** on a fresh sale: the invoice reads **Void**, its payment and income row are gone,
  the stock is back, and **End of day** no longer counts it.
- [ ] Double-tap **Refund selected** (or call it twice): only one refund row and one restock happen.
- [ ] Open a refunded or void till invoice: **Record payment**, **Refund items** and **Void sale** are
  no longer offered, and a payment cannot be saved against it.
- [ ] Refunded and void invoices do not appear in receivables.
- [ ] With the server running, refresh `selftest.html`: the API round trip also passes the line's
  *taxable* flag, its `productId` and returned quantity, the payment's tendered/change cents and the
  invoice's channel/refunded date. Restart the server once after this update so `ensureSchema` adds
  `invoice_lines.product_id` and `invoice_lines.refunded_qty`.

## 17 · New operational features

### Per-line tax, delivery and recurring invoices

- [ ] New invoice: set the document tax to 15%, then give one line 0% and another 5%. The editor
  total uses the line rates, not 15% on everything; a blank line rate still uses 15%.
- [ ] Tick **Prices include tax** on an invoice with line rates: the gross total stays what was
  typed and the tax row shows the extracted amount.
- [ ] A bill and an estimate use the same line tax fields and save their own rates.
- [ ] With SMTP unset, **Email invoice** opens the mail app and the Office email card says
  *not configured*. With `SMTP_*` set, the same action sends through the server and marks the
  invoice sent. `GET /api/email/status` reports `configured`, and `POST /api/email` returns 503
  when SMTP is missing.
- [ ] **Remind** inserts the contact, number, amount, due date and business name from the Office
  template; the preview text matches what is sent.
- [ ] **Late fee** appears as a suggested amount from the invoice/Office terms and is not posted
  until you add the charge.
- [ ] Recurring → **New recurring invoice**: add contact, lines, tax and due days. **Create draft**
  makes a real draft invoice with those lines; posting the same due date twice does not duplicate.
- [ ] A recurring expense schedule still posts a pending register row, not an invoice.

### Inventory, till and purchasing

- [ ] Items: add a barcode and a variant with its own SKU/price; scanning or typing the barcode at
  the till adds that variant. A second location shows its own on-hand count.
- [ ] **Stocktake**: start one, count a location, and submit. One adjustment movement per
  difference is posted and the counted sheet keeps the date.
- [ ] **Reorder** lists the low item, suggests the shortfall, and **Create PO** opens a draft
  purchase order for the vendor.
- [ ] Till → **Split payment**: pay part cash and part card. The payment rows sum to the sale, the
  receipt lists both, and the day report counts each method correctly.
- [ ] Cash rounding to 5¢ changes the cash tendered/change but not the invoice total.
- [ ] Purchase order: add lines, **Receive** a partial quantity, then the rest. The PO reads
  **Partial** then **Received**, stock rises only for received tracked units, and **Add bill**
  bills the outstanding quantities.
- [ ] **Three-way match** flags a bill whose quantity is above the receipt or whose unit cost is
  above the order, and shows the price difference.
- [ ] A bill created from a PO keeps `po_id` after editing.

### Reconciliation, reports and close

- [ ] Import → **Reconcile**: import a statement, match a row by date/amount/payee, accept a
  near-date candidate, and confirm the same fingerprint is not matched twice.
- [ ] Save the reconciliation: it appears in the saved list with its statement date and balance.
- [ ] Set an account's **Reconciled through** date; earlier register rows are visibly locked in the
  UI and a correction is still allowed only through the normal edit path.
- [ ] Reports: **Gross margin**, **Inventory value**, **Cash flow forecast**, **Balance sheet**
  and **Tax by rate and jurisdiction** show non-zero figures on the test data and export/print without errors.
- [ ] **Month-end close** lists an unreconciled account and an overdue receivable; ticking an item
  hides it for the session and the dashboard close card links to the same list.

### Office, snapshots, staff, audit and PWA

- [ ] **Browser storage and backups** shows a usage bar, whether the browser keeps the data, and
  when a backup file was last downloaded; with no export in the last week it warns, and
  **Download backup now** writes a file and updates the date.
- [ ] In browser-only mode the audit card becomes **Local activity** and lists the newest changes
  with **Changes** opening before/after values; nothing in it is sent anywhere.
- [ ] A till sale, invoice, estimate, bill, purchase order or goods receipt is saved whole: no
  half-written document appears after a reload (check the invoice and its lines both exist).
- [ ] Two tabs open on the same data: saving in one makes the other repaint, and the number
  series continues instead of repeating.
- [ ] The app shows *Reload now* when a new service worker is waiting, and does not swap code
  until it is pressed. Office warns if the offline copy is incomplete.

- [ ] Office shows the newest snapshot with its age; **Create snapshot** adds one, **Download**
  saves JSON, **Restore** brings rows back, **Delete** removes only that snapshot.
- [ ] Import test data creates a **Before test data import** snapshot automatically.
- [ ] Add an Owner, Manager and Cashier. Switching to Cashier hides refunds, purchasing and
  settings; switching back restores them. A PIN can be set and is stored hashed, not plain.
- [ ] With the server running, **Server audit trail** lists accepted operations with the active
  staff name; replaying the same `opId` returns `replayed: true` and does not add a second audit
  row.
- [ ] **Changes** on an entry shows the fields it changed with their before and after values; an
  unchanged field is not listed. A PIN or attachment change shows *[not recorded]* instead of the
  value.
- [ ] The Staff, Record, Action and From/To filters, the search box and **Load older entries** all
  narrow or extend the same list, and **Reset** returns to the newest 100 entries.
- [ ] Add an attachment to an invoice and to the inbox; it survives a reload and appears on the
  other device after sync. A file over the size cap is refused with a message.
- [ ] Serve over HTTP(S), open once, then stop the server and reload: the shell opens and says it
  is offline; `/api` is not served from cache. Start the server and sync catches up.
- [ ] The manifest and `sw.js` are reachable from the production server (the VM preview proxy may
  return 403 for non-script assets; check the real host, not the preview).

## 18 · Account types (accounting standard)

- [ ] Settings → Accounts → **Type** groups by class and names each plainly: **Assets — what you
  own**, **Liabilities — what you owe**, **Equity — the owner's stake**. It includes the standard
  balance-sheet types: accounts receivable, inventory, prepaid expenses, fixed assets,
  accumulated depreciation, other assets, accounts payable, sales tax payable, payroll
  liabilities, deferred revenue, owner's equity, retained earnings and owner draws, alongside the
  bank, card-brand, loan and retirement types.
- [ ] The hint under Type explains the selected type: class, normal debit/credit balance and what
  it is for. **What the account types mean (accounting standard)** lists all five classes with
  their normal balance and describes every built-in type.
- [ ] Choosing **Visa** fills the empty Code field with **2020** and the accounts table shows a
  **Visa** chip with **Liability** beneath it; **Roth IRA** suggests **1520**; **Accounts payable**
  suggests **2100**. A code typed by hand is not overwritten.
- [ ] An account saved before this list (type `credit` or `checking`) still shows and can be
  edited, labelled **Credit card (other)** / **Chequing**.
- [ ] Settings → Accounts → **Edit** loads the saved account; changing the name, code, type,
  currency, opening balance or overdraft and saving keeps every field the form does not show —
  including the reconciliation lock (`reconciledThrough`) — and **Cancel** leaves the row
  unchanged. Deleting the account being edited closes the form instead of saving it back.
  The first-run setup uses the same form and opening-balance rule, and gives the first account
  its type's code.
- [ ] The accounts table has a **Reconciled** column: a locked account shows its date with
  “locked”, and **Unlock** asks once, clears the edit cut-off, keeps the reconciliation history,
  and turns the cell back to “—”.
- [ ] A new account's currency starts at the book's currency instead of a hard-coded USD, and
  choosing a custom type follows that type's code, clearing a stale built-in number when the
  custom type has none.
- [ ] A card or loan's **Opening balance** is typed as what you owe (500), reads back as 500 when
  reopened, and is stored as a credit: the chart and Net worth count it as a liability instead of
  dropping the debt, and Starting balances shows the same figure.
- [ ] A negative Visa, mortgage, IRA or owner-draw balance is not treated as overdrawn: the
  Overdraft limit column shows —, Home's Needs attention does not flag it, and a register expense
  is not refused. A chequing account still refuses spending past its limit.
- [ ] Reports → Balance sheet includes a **Fixed assets** or **Sales tax payable** account's
  balance, but not an **Accounts payable** account (open bills already report payables).
- [ ] Search `type:visa`, `type:ira` and `type:asset` find those accounts by label and class.
- [ ] **Add a custom type** in Settings: class Asset, name `Office equipment`. The Type picker
  selects **Office Equipment** under **Assets — what you own**, the hint says it is a custom asset
  type with a normal debit balance, and Code stays blank for you to fill. Adding the same name
  again is refused as a duplicate.
- [ ] Two custom types per class are allowed. With two custom Asset accounts saved, adding a third
  custom Asset name is refused with a message; changing one account to a built-in type frees the
  slot. A custom type on a saved account survives reload and sync and still shows its class.

## 19 · Account ledger

- [ ] A name on Home (and Settings → Accounts → **Ledger**) opens the account ledger, not the whole
  register. The header shows the account's type, class, currency and code.
- [ ] Balance equals opening balance plus every row; the Balance column is cumulative and the
  newest row shows the account balance. **Oldest first** reverses it without changing the numbers.
- [ ] Cleared and Uncleared match the tick state of the rows; the In/Out totals ignore transfers.
- [ ] Saved reconciliations for that account appear in Reconciliation history with date, closing,
  cleared, difference and row count; another account's history does not appear.
- [ ] **Reconcile** opens the statement with this account selected; **Register** shows only its
  rows. An account with more than 300 rows shows the latest 300 and a note.

## 20 · Starting balances

- [ ] Settings → Accounts → **Starting balances** lists asset, liability and equity accounts with
  their opening balance; accounts receivable, inventory and accounts payable are named as
  calculated, not editable.
- [ ] A card or loan is shown as what you owe; saving stores a negative balance, and reopening the
  page shows the same positive number. Amounts accept blanks (zero) and reject text.
- [ ] Assets, Liabilities, Equity and Difference update after saving; a balanced set shows
  **assets = liabilities + equity** with no warning, and an unbalanced one explains the difference.
- [ ] Save writes only changed accounts (in one atomic batch), reports how many, and the books-start
  date survives a reload. Register still shows the same account balances afterwards.

## 21 · Ribbon categories

- [ ] The ribbon shows six tabs — **Home**, **Money**, **Invoices & bills**, **Business**,
  **Reports**, **Tools** — not one tab per screen. The active tab follows the page; account ledger,
  starting balances, search, import, deleted and office all highlight the right category.
- [ ] **New** lists transaction, transfer, invoice, estimate, bill, item, recurring schedule,
  contact and account. Choosing Invoice from any page opens the invoice editor directly; choosing
  Transfer opens the register form with Transfer selected and a second account filled in. Opening
  the same choice twice in a row works both times.
- [ ] **Go to** lists every page under its category heading; choosing one reaches it in a single
  click. Search, Import, Deleted and Office are all present.
- [ ] Each category shows its own tools beyond the open page's commands (Money: reconcile,
  ledger, starting balances, import; Invoices & bills: new invoice/estimate/bill, contacts;
  Business: till, new item, office; Tools: search, import, deleted).
- [ ] `Alt+1`…`Alt+6` switch categories, `Alt+N` opens New and `Alt+G` opens Go to; Escape closes
  a menu, returns focus to its trigger, and clicking elsewhere closes it too. The function bar is
  one row on every screen and scrolls sideways when it is wider than the window; menus open
  against the viewport, flip above the trigger near the bottom edge, and are never clipped.
- [ ] **Sync now** sends queued changes and **Backup** downloads a JSON file. No console errors
  appear when opening and closing the menus.

## 22 · Command line and API

- [ ] `Ctrl+K` (or ribbon → **Command**) opens the command bar from any page; Escape or ✕ closes it, and arrow keys walk command history. `help` lists the language.
- [ ] `balance Chequing` and `accounts` read real figures; `register Chequing limit 5` lists recent rows; `invoices` and `bills` list only what is still owed.
- [ ] `spend 12.50 at "Blue Bottle" from Chequing date 2026-12-05` writes one register row, reports the new balance, and the register shows it after the panel refreshes.
- [ ] `transfer 100 from Chequing to Savings` writes both sides; `pay invoice INV-2026-0001 from Chequing` writes the payment plus its register row, and refuses a second payment or an overpayment.
- [ ] An ambiguous account name, a reconciled date, an overdraft, a draft/void document or a method outside the list is refused with a readable message and nothing is written.
- [ ] `--dry-run` validates and reports, but no row appears in the register or payments.
- [ ] In the browser console, `await window.moneycraft.run('balance Chequing')` returns JSON, and the structured form `{ command: 'spend', amount: 5, payee: 'Cafe', account: 'Chequing' }` writes through the same rules. `window.moneycraft.help()` lists commands.
- [ ] `undo` removes the last command's rows, `undo 2` removes two, and `history` lists what is left. A bill payment undoes as one unit: expense, instalment and the bill's previous status.
- [ ] `checkpoint test`, then two spends, then `undo to test` removes only those two spends. `checkpoints` shows the point and how many commands are after it; a reload still lists the history.
- [ ] A refused command (overdraft, draft invoice, ambiguity) leaves the undo stack unchanged. If a row is edited after its command (or synced from another device), `undo` refuses with a “changed after” message instead of overwriting it; a failed storage write leaves both the books and the stack intact.
- [ ] With the server running, `GET /api/command` lists the language and `POST /api/command` with `{"command":"balance","dryRun":true}` returns JSON without writing. A real structured spend returns `rev` and `writes`, and the same row appears in a connected browser after sync. Without the token (when `API_TOKEN` is set) the call is 401. Repeat a write with the same `Idempotency-Key`: the second call is 409 and writes nothing.
- [ ] An invoice payment from the invoice page, the bill payment from the bill page, and the same commands write the same rows and enforce the same amount/status/lock rules (they all use `js/payments.js`).

## 23 · Planning, personal categories and tax

- [ ] Money → **Planning** shows *What is coming* (overdue, this month, next 30 days, next 12
  months), the planned bills table, a 12-month forecast and the annual budget card.
- [ ] **New planned bill** takes a car payment or insurance premium, an amount, due date,
  repeat (one time/weekly/monthly/quarterly/yearly), category and paid-from account; it appears
  in the table with **Overdue** or **Planned**.
- [ ] **Pay** asks for confirmation, writes exactly one register row with a `[plan]` note and the
  planned tax, and advances a recurring plan to its next due date (`31 Jan` → `28/29 Feb`). A
  one-time plan becomes **Paid**; **Skip** advances without writing money. A reconciled or
  overdrawn account refuses the payment with a readable message.
- [ ] Settings → **Personal finance pack** adds Personal chequing (1010), Personal savings (1020)
  and the coded personal categories, with groups such as Housing, Food, Transport, Health,
  Insurance, Debt, Family, Travel, Taxes and Work. A second visit says the pack is already added
  and adds nothing. The category table shows each code and group.
- [ ] A transaction has **Tax paid (included)**; saving `112.50` with tax `12.50` stores 1250
  cents, and the register CSV carries the tax column.
- [ ] Reports → **Tax summary** shows sales tax collected, tax on vendor bills, tax recorded on
  register rows, the net, a quarterly breakdown and register tax by category, and exports CSV.
  Credit notes reduce the collected figure.
- [ ] The Planning annual budget shows the year's budget, spent and left per category, with totals.
- [ ] A restored backup or test_data import carries `plans`, and with a server connected the
  `plans` table and `transactions.tax_cents` / `categories.category_group` columns exist (the
  schema check compares them).

## 24 · Chart of accounts and document mapping

- [ ] Reports → **Chart of accounts** shows six sections — Assets, Liabilities, Equity, Income,
  Expenses and a Tax memo — with a code, source and amount on every line. Assets and liabilities
  are as of the period end; income and expenses are the period's register.
- [ ] Open invoices appear as **1100 Accounts receivable** and open bills as **2100 Accounts
  payable**, so the same document is not also counted as income or an expense. Inventory is 1200,
  customer credit 2400, supplier credit 2100 and equity 3000.
- [ ] The tax memo shows 2200 sales tax collected and 8010 tax paid on bills/register rows; its
  total is **not** added to equity.
- [ ] **Categories coded** counts categories with a non-empty code; the mapping details list any
  uncoded category. **Invoices mapped** and **Bills mapped** count documents that carry the right
  kind of category on the document or on every line. Drafts, void documents and credit notes are
  left out, since they are not yet receivables or sales. Each KPI also shows the line count.
- [ ] An invoice editor has **Income account**; a bill editor has **Expense account**. Both list
  categories with their code when set (for example `4000 · Computer sales`). Saving the invoice or bill stores the
  choice, and a later payment posts to that category instead of whichever category happens to be
  first. A new document leaves the field blank, and the same blank option is how a line says it
  inherits the document account.
- [ ] Every invoice and bill line has a **Line account** picker. Its blank option names the
  document account it inherits (for example *Document account · 4000 · Computer sales*), and
  **Apply document account to all lines** fills every row in one click. A document whose lines
  each name an account counts as mapped even without a document-level account.
  `invoice_lines.category_id` and `bill_lines.category_id` exist and sync.
- [ ] With no document account and two or more mapped line accounts, a payment writes one
  register row per line account, splitting the amount by each line's value to the cent. A line
  with no account sends its share to the fallback (first category of the right kind) rather than
  putting all the money on a mapped line. The payment stores every row id, so deleting the
  payment removes all of them (also from the contact statement/project deposit list), and deleting
  one register row on its own is refused with a pointer to the invoice or bill. A partial payment
  splits by the same weights. The invoice and bill payment lists show a **Register** column with
  a `2 rows` chip and each account's amount.
- [ ] Settings → **Recode category codes** previews a prefix move (`51` → `61` keeps 5100 → 6100),
  skips a target code another category already uses, and filters by income or expense. Personal
  income still coded 3xxx gets a one-click **Move personal income to 43xx**, because equity is
  derived at 3000; a category whose 43xx code is already taken is listed and left alone.
- [ ] Loading the bundled test data maps all 12 invoices, 5 bills and every invoice/bill line, so
  the chart coverage reads 12/12, 5/5 and full line counts.
- [ ] Changing an existing category's **Kind** shows a warning before saving: it names how many
  register rows, document lines and budgets move, and says that document lines mapped to it stop
  counting as mapped. A category with no saved rows says only future entries change. **Cancel**
  leaves the saved kind alone.
- [ ] A legacy invoice or bill line saved without a position is numbered on the next load (0, 1, …),
  after the lines that already have one, so “line 2 uncoded” follows the editor's order.
- [ ] A new invoice or bill with no document account but every line mapped counts as mapped; leave
  one line uncoded and it joins the unmapped list (with the line count still showing the mapped
  share) until the document account is chosen. A document with neither account nor lines is
  unmapped, and an account of the wrong kind does not map it.
- [ ] Each coverage KPI names the unmapped dollars beside its line count — the unmapped documents'
  totals, tax included — so one large uncoded invoice cannot hide behind a healthy count.
- [ ] Every drill-down list in the mapping details carries dollars, not only names: an uncoded
  category shows its register total, and an unmapped invoice or bill shows its amount (tax
  included). Each list is sorted largest first, so the biggest hole is the top row.
- [ ] The unmapped invoice and bill lists in the details have an **Open** button that lands on
  that document, **Edit** opens the editor from that drilled-in link and it stays open, and the
  link works again after leaving.
- [ ] Each unmapped row has a **Why unmapped** column: “no document account”, “line 2 uncoded”,
  or “document account is not an income/expense category”, naming the actual problem rather than
  one shared sentence. **Export unmapped CSV** writes the uncoded categories and unmapped
  invoices/bills with their amount, date, status and reason.
- [ ] Settings → Categories → **Edit** opens an existing category in the form (also reached by a
  register-preview row link): the name, code, group, kind and colour save, Cancel leaves the row
  unchanged, and a code another category already uses is refused with that category's name. A
  blank code is kept as uncoded — it is not replaced by a suggested number — so an uncoded
  category can be made and fixed here. Deleting the category being edited closes the form rather
  than leaving a stale copy that Save would write back.
- [ ] **Export chart CSV** carries class, code, account, source, amount, the previous period's
  amount, the change and the memo flag, then a *document line* block listing every invoice and
  bill line with its code, date and amount.
- [ ] With a server connected, `invoices.category_id` and `bills.category_id` exist and sync; the
  chart report is built from the browser's own rows, so it needs no server round trip.

## 25 · History for any record

- [ ] A **History** link sits on each Settings category and account, each contact, every invoice
  and bill, each cheque-register row, the selected saved reconciliation and each staff profile.
  It opens `#/audit?entity=…&id=…&label=…` and names the record in the page title.
- [ ] The history table lists when, who, action, reference and a **Changes** button that opens the
  before → after field list. It reads the browser's activity log offline and merges the server
  audit trail (filtered to that record id) when a server is connected; the two copies of one
  change are not listed twice.
- [ ] A record with no changes shows the empty message, and **Back** returns to the page it came
  from; **Office audit log** opens the full log.
- [ ] Category code recoding from Settings appears in a category's history, and deleting a split
  payment appears in the invoice or bill's history.

## 26 · Item ledgers, split previews and split deposits

- [ ] An item's form has **Default income account** and **Default expense account**. A till sale of
  two items with different income accounts writes two register rows — one per account — and the
  receipt's payment list shows them as `2 rows` (or more, one per tender).
- [ ] An office invoice or bill has an **Item** column. Choosing an item fills its description, its
  price (charge price on an invoice, unit cost on a bill), its tax rate and its own line account.
  A new document leaves **Income account** / **Expense account** blank, so those line accounts win.
- [ ] A scanned vendor receipt whose lines matched items with different expense accounts posts its
  payment as one register row per item account, not everything on the first expense category.
- [ ] On a bill, choosing an item fills its unit cost and expense account but not the item's
  sales-tax override; the line keeps the bill's own tax rate, unlike an invoice line.
- [ ] **Record a payment** on an invoice or bill shows a **Register row(s)** preview under the form
  that changes with the amount and names the account each row posts to; it matches the rows saved.
- [ ] A payment split over several rows has a **Merge rows** action in the invoice or bill payment
  list. It opens a **Merge into** picker holding only the document account and the split's own
  accounts; the chosen one wins, the total is unchanged, and an account reconciled through the
  payment date is refused with a message.
- [ ] The invoice or bill editor shows the register split for a payment in full under its totals,
  updating with quantity, price, item and line-account changes before the document is saved.
- [ ] After **Mark open** (or **Mark sent**) the previous “still a draft” refusal disappears at
  once; a status change clears the old error and message.
- [ ] Importing a bank statement whose deposit equals two register rows that share a day and a payee
  shows `Matches 2 rows` in the preview and clears both rows instead of adding a deposit. Re-importing
  the same file counts it as already imported.
- [ ] A deposit whose rows add up but do not share the payee shows **Check split** and is imported as
  one row, never auto-linked; the *Possible matches* KPI counts it as an unsure split.
- [ ] Office → audit has **Export CSV** in both browser-only and server modes; the local card filters
  by record, action and search before exporting. A record's History page also has **Export CSV**,
  with one row per changed field.

## 27 · Interface and ribbon polish

- [ ] The ribbon stays in one row at every width, sticks under the top of the window while the
  page scrolls, and scrolls sideways instead of wrapping into stacked groups. On a narrow screen the
  active category tab is scrolled into view, and the function bar scrolls rather than pushing the
  page wide. A `‹` or `›` edge control appears only when there are commands in that direction,
  brings them into view, and is skipped by the keyboard while hidden.
- [ ] Signing in or opening a menu near the right or bottom edge keeps the whole panel on screen;
  a long menu scrolls inside itself. Scrolling the page, resizing the window or choosing an item
  closes it. `↓` from a menu trigger opens it and focuses the first item; `↑`/`↓`/`Home`/`End` walk
  the items, and Escape puts focus back on the trigger.
- [ ] Every button, link and ribbon trigger shows a visible blue focus ring when reached with the
  keyboard. Disabled buttons are dimmed and do not respond; input hints and icon buttons are
  readable against the panel, and page titles are larger than card headings.
- [ ] Settings opens with an **On this page** bar naming all eleven sections. Choosing one scrolls
  its card to just below the sticky ribbon and moves keyboard focus to it; on a phone the bar
  scrolls sideways instead of wrapping.
- [ ] At 390px wide, no page scrolls sideways: long tables scroll inside their own frame, the
  ribbon scrolls, and the Settings jump bar scrolls. Ribbon buttons remain large enough to tap, and
  the brand, section name and sync status share one compact top row instead of the status taking a
  full-width block.

## 28 · Split transactions, net worth trend and debt payoff

- [ ] In the register, **Split across categories** on a new transaction splits the amount into two
  lines with their own categories. Adding or removing lines is allowed; the line under the table
  says *Lines total …* or how much is over / still to allocate, and saving is refused unless the
  lines add exactly to the amount.
- [ ] The saved group appears as one register row with a `Split N` chip, the categories and their
  amounts in the Category column, and the group total in Amount. Editing opens every line; deleting
  asks once and removes the whole group; a reconciled date still refuses the edit.
- [ ] A single saved transaction can become a split and keeps its identity for the first line, or a
  split can be turned back into one row with **Stop splitting**; the other lines are removed.
- [ ] Importing and reconciling see the group's ordinary rows: each line has its own category, and
  a bank figure that matches several rows still links them as before.
- [ ] Settings → Accounts has **Interest rate (APR)**, and the account list shows it under the type
  for a card or loan. It is only read by the debt payoff calculator.
- [ ] Reports ends with **Net worth & debt payoff**. The net-worth table shows twelve month ends,
  each with assets, liabilities, net worth and the change from the month before; the KPIs show the
  current figure, the 12-month change and the high/low. A month end matches the balance-sheet
  estimate for that date.
- [ ] The calculator lists every card or loan with a balance, its APR and this month's interest.
  Changing the monthly payment or choosing Avalanche/Snowball recomputes months to clear, total
  interest, the debt-free month and the payoff order. A payment below the monthly interest shows a
  warning instead of a plan.

## When something fails

Note which box, what you expected, what happened, and the browser console line or server log.
`selftest.html` runs the same checks as `npm run check` and adds IndexedDB and a live API round
trip, which is usually the fastest way to separate a browser problem from a server one.

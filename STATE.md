# State of the work

Last update: 2026-12-14, build 107.

This file is for a new chat, or for me after the conversation is short. Read it
before you change anything. It holds the facts, and the steps that ship a build.

## The apps

| App | Folder | Live |
| --- | --- | --- |
| Syncraft (mind-map notes) | `apps/syncraft` | https://xoxide101.github.io/syncraft/ |
| MoneyCraft | `apps/moneycraft` | see its README |
| NetCraft | `apps/netcraft` | — |
| CraftWorks (separate repo) | `~/craftworks` | https://xoxide101.github.io/craftworks/ |

Syncraft is the app under work. It keeps every board in this browser, in a
small SQL database (SQLite in the page, the file in IndexedDB). There is no
server and no account.

## Where Syncraft is now

- Build **107**. `apps/syncraft/build.json` says `"revision": 107`.
- Live shows the newest revision; check `build.json` before you trust this line.
- `File › Open a Trillium export…` reads a Trillium book and makes one page.
  `File › Send this page to Trillium…` writes it back with the same note ids.
- Note links and relations become strings, both ways.
- `Attach a document` reads 73 file types through
  `apps/syncraft/js/vendor/craftworks-import.js` (a copy of CraftWorks v1.9,
  MIT). `CraftWorksImport.read()` returns `kind: 'word'` (changed in CraftWorks
  `647eb12`); `'sheet'`, `'slides'`, `'text'` and `'comic'` are unchanged.
- **Update page in place** (build 97, fixed in build 98). A newer export of a
  book that is here opens one box of cards. A ticked card takes the export's
  words; every card keeps its place. An update matches a card by note id **and
  part number**, so each part of a split note has its own mark. A card you
  change here reads `You changed it here` at once, with no reload: the mark
  leaves out the plain kind that the app fills in on load.
- **Pictures in an attached file** (build 98, in line order since build 99). A
  Word, PowerPoint or OpenDocument file gives its `word/media`, `ppt/media` or
  `Pictures`; a comic book zip (`.cbz`) gives its pages. Each picture is a file
  line at its place in the words: `docxInOrder`, `odtInOrder` and
  `pptxInOrder` put the `[[picture:path]]` mark where the file has it, and
  `picSections` turns it into a file line. A comic book page goes at the foot.
  Up to 8 pictures, each under 400 KB.
- **A meter for the browser store** (build 99, changed in build 100).
  `#store-meter` sits at the end of the tool dock. It reads
  `navigator.storage.estimate()` every 5 seconds, with the SQL file size as a
  floor, so it shows the room the browser gives (about 10 GB here), not 5
  million letters. A click opens `#store-dialog`, which asks SQL for the biggest
  pages (`biggestPages()`).

## How to ship a build

`bash scripts/ship.sh "Build N: one line on what changed."`

The script does what I do by hand:
1. Check `build.json`, `node --check`, `npm test`, `check-vendor.mjs`.
2. Bump `?v=` of each changed file in `index.html` (do this by hand first; the
   script only reports a file that changed and kept its `?v=`).
3. `bash scripts/package.sh`, copy `downloads/syncraft-latest.zip` to the root.
4. Commit, push to `origin` and `origin HEAD:main`.
5. `git subtree split --prefix=apps/syncraft`, push to `syncraft main`.
6. Wait for the live `build.json` to show the new revision.

## The rules of the board

- No card, string or place moves without the user's action.
- Every AI suggestion waits for a click. No automatic sort or link.
- One accept has one undo step: call `mark()` before the change.
- A build keeps `VERSION`, `build.json` and the `?v=` marks in step.

## Where the code lives

- `apps/syncraft/js/app.js` — the app. Big. Search for a function name.
- `apps/syncraft/js/model.js` — data shape, limits, clean-up of old boards.
- `apps/syncraft/js/cards.js` — how a card draws.
- `apps/syncraft/js/vendor/` — shared Craft scripts. `check-vendor.mjs` guards
  the local change: `data-store-prefix="syncraft."` on two of them.
- `apps/syncraft/VERSION` — one note for each build, newest first.
- `apps/syncraft/docs/SPEC.md` — the shape of the product.
- `apps/syncraft/README.md` — how to use the app, and how to package.
- `docs/craftworks.md` — the change list CraftWorks worked from, kept as a record.
- `scripts/package.sh` — zips each app and writes `downloads/`.
- `scripts/ship.sh` — the steps above.

## CraftWorks, the other repo

CraftWorks is a separate office app (`github.com/xoxide101/craftworks`, MIT).
It has `VERSION`, `build.json`, `test/` and `npm test`. A copy of its reader
lives in Syncraft. When CraftWorks changes that reader, copy the file again and
bump the copy's `?v=`.

The 13 items Syncraft asked for are done (see `docs/craftworks.md`). The one
open point: a new host origin needs a line in `EXTRA_ALLOWED_HOSTS` in
`craftworks-core.js`.

## The test book

`downloads/Jeff Smith  ISFX Home.zip` is the user's Trillium book: 37 notes,
45 pictures, 9 files. Use it to check any change to the import or the export.
The page it makes takes about 4.1 MB. Since build 100 that fits two or three
times over, so a second copy makes a second page ("Make a new page" in the
update box), and that is how the larger store is checked.

## Open items, in the order I would take them

1. A very long note as one card with pages, not 19 cards. A part card now
   carries its own mark, so this can change the shape of a note without a false
   `You changed it here`.
2. A page that frees its room: a click on a row of `Room in this browser` goes
   to that page, so a big page is easy to delete.
3. Write one page to disk, not the whole file: SQLite with OPFS. The app opens
   in a second now; a 100 MB library would not.
4. A small SQL window for advanced use (`⋯` › a query on this library). The
   tables are there; no UI reads them yet.
5. Order a group by title or date.
6. A CraftWorks editor on a card, with one undo step for each save.
7. `testdata/seed-docs.js` and `seed-code.js` still write `syncraft.v1` in
   localStorage. Point them at the SQL store, or they seed nothing.

## Where the work is kept (build 100)

- SQLite runs in the page: `js/vendor/sql-wasm.js` and `sql-wasm.wasm` (sql.js
  1.13.0, MIT). A copy of these two files needs no local change.
- `js/core/sql-store.js` opens the database, reads the work, writes one part as
  a row, and puts the file in IndexedDB (`syncraft-sql`, row `work.db`).
- Tables: `binders`, `notebooks`, `sections`, `pages`, `inbox`, `meta`. A row
  holds the JSON of its part, so the app's shape is unchanged.
- `localStorage` keeps only the UI marks (`syncraft.ui.v1`).
- An older copy (`syncraft.v1` in localStorage, `syncraft-db` in IndexedDB) is
  moved in once at the first start, checked, and then cleared.
- `persist()` stays synchronous: it hands the document to `saveStore()`, which
  waits 500 ms and writes, then puts the file down 2 seconds after that.
- The boot awaits the database (`const boot = await bootWork()`), so a reload
  reads the work from SQL first. A large library takes a few seconds to open.
- The whole file is written on each flush. A much larger library needs SQLite
  with OPFS, which writes one page to disk.

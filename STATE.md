# State of the work

Last update: 2026-12-14, build 97.

This file is for a new chat, or for me after the conversation is short. Read it
before you change anything. It holds the facts, and the steps that ship a build.

## The apps

| App | Folder | Live |
| --- | --- | --- |
| Syncraft (mind-map notes) | `apps/syncraft` | https://xoxide101.github.io/syncraft/ |
| MoneyCraft | `apps/moneycraft` | see its README |
| NetCraft | `apps/netcraft` | — |
| CraftWorks (separate repo) | `~/craftworks` | https://xoxide101.github.io/craftworks/ |

Syncraft is the app under work. It keeps every board in the browser
(`localStorage` key `syncraft.v1`). There is no backend.

## Where Syncraft is now

- Build **97**. `apps/syncraft/build.json` says `"revision": 97`.
- Live shows the newest revision; check `build.json` before you trust this line.
- `File › Open a Trillium export…` reads a Trillium book and makes one page.
  `File › Send this page to Trillium…` writes it back with the same note ids.
- Note links and relations become strings, both ways.
- `Attach a document` reads 73 file types through
  `apps/syncraft/js/vendor/craftworks-import.js` (a copy of CraftWorks v1.9,
  MIT). `CraftWorksImport.read()` returns `kind: 'word'` (changed in CraftWorks
  `647eb12`); `'sheet'`, `'slides'`, `'text'` and `'comic'` are unchanged.
- **Update page in place** (build 97). A newer export of a book that is here
  opens one box of cards. A ticked card takes the export's words; every card
  keeps its place. Cards from a split note always show as changed. The check for
  your own edits reads the words as they load, so an edit in the same session as
  the import shows up only after one reload.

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
The page it makes fills about 76% of the browser storage, so delete the old page
before a second import.

## Open items, in the order I would take them

1. The mark of a split part: give each part its own mark, so an update does not
   list 21 cards that did not change.
2. Pictures inside the new file types (the reader finds them; the card shows text).
3. A very long note as one card with pages, not 19 cards.
4. A storage meter on the board.
5. Order a group by title or date.
6. A CraftWorks editor on a card, with one undo step for each save.

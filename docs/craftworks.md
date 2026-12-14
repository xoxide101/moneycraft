# CraftWorks — changes Syncraft would like

Source of the notes below: CraftWorks `4fde16d` (v1.6) at
https://github.com/xoxide101/craftworks, read on 2026-12-14. Line numbers are from
that commit.

Syncraft wants to use the CraftWorks file readers, and later maybe its editors in
a pop-up window. Items 1 to 4 are needed first: they are safety items. Items 5 to 10
make CraftWorks easy to share. Items 11 to 13 are nice to have.

Each item has a problem, a change and a check. Do them in this order.

---

## Why safety comes first

All Craft apps live on one web address: `https://xoxide101.github.io/`. Syncraft is
at `/syncraft/`, and CraftWorks will be at `/craftworks/`. The browser treats them
as one site. They share one `localStorage`. So code that runs in CraftWorks can
read every Syncraft board (`syncraft.v1`), every MoneyCraft record and so on. One
hole in one app opens all the apps.

---

## 1. Clean all HTML before it goes into the page

**Problem.** HTML from a file goes into the page with `innerHTML`, as it is. A
file can carry code in an attribute, for example `<img src=x onerror="…">`. That
code runs when the page shows the file. Places:

- `js/craftworks-import.js:617` — an `.html` file: the `<body>` goes in as it is.
- `js/craftworks-import.js` `parseMhtml` (returns at line 464) — an `.mht` file.
- `js/mod-viewer.js:252` — an EPUB chapter.
- `js/mod-word.js:13` and `:137` — `doc.html`, which can come from any of the
  above, from `localStorage`, or from a host page through `cw:load`.

**Change.**
- Add one function, for example `CW.cleanHtml(html)`. Read the HTML with
  `DOMParser`. Keep a short list of safe tags: text, headings, lists, tables,
  `a`, `img`, `br`, `hr`, `span`, `div`, `b`, `i`, `u`, `s`, `sub`, `sup`, `code`,
  `pre`, `blockquote`, `mark`, `figure`, `figcaption`.
- Drop `script`, `style`, `iframe`, `object`, `embed`, `form`, `input`, `button`,
  `meta`, `link`, `base`, `svg` and `math` with all their content.
- Drop every attribute whose name starts with `on`.
- Keep `href` and `src` only when they start with `http:`, `https:`, `mailto:`,
  `#`, `blob:` or `data:image/` (not `data:image/svg+xml`). Drop `javascript:`.
- Keep `style` only if you need it. If you keep it, drop any value with `url(`,
  `expression(` or `@import`.
- Call `cleanHtml` at every place in the list above. Call it on load as well as
  on import, so old saved documents are cleaned too.

**Check.**
- Import an `.html` file with this body:
  `<p>hi</p><img src=x onerror="alert(1)"><a href="javascript:alert(2)">x</a><script>alert(3)</script>`.
  No alert shows. "hi" and the link text show.
- Do the same with an `.mht` file and with an EPUB chapter.
- Send the same HTML with `cw:load` from `plugin-demo.html`. No alert shows.

---

## 2. Add a Content Security Policy

**Problem.** Item 1 can miss a case. A second wall stops code from a file even
then.

**Change.** Put this in the `<head>` of `index.html`, before any script:

```html
<meta http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none';
               img-src 'self' data: blob:; style-src 'self' 'unsafe-inline';
               font-src 'self' data:; connect-src 'self' blob: data:; frame-src 'self' blob:">
```

`index.html` has no inline scripts and no `on…=""` attributes today, so this
works as it is. Keep it that way: no inline `<script>` blocks, no `onclick=""`.
`plugin-demo.html` has an inline script, but it is a demo page, so it may stay
without the policy.

**Check.**
- The app opens with no "Refused to execute" lines in the console.
- All 7 modules, PDF and EPUB open as before.
- The test file from item 1 shows no alert, even with `cleanHtml` turned off.

---

## 3. Talk only to the page that opened you

**Problem.** In a frame, CraftWorks answers a message from any page and sends its
answers to any page (`'*'`):

- `js/craftworks-app.js:521` — the `message` listener does not check
  `e.source` or `e.origin`.
- `js/craftworks-app.js:558–560` — `cw:get` sends the open document back to
  `'*'`.
- The same `'*'` is used at `craftworks-app.js:218` and `:489`,
  `craftworks-core.js:178` and `:190`, and `craftworks-highlighter.js:46`.

Any web site can put CraftWorks in a frame, send `cw:get`, and get the open
document. With item 4 not done, that document can be one of the user's own saved
documents.

**Change.**
- In a frame, accept a message only when `e.source === window.parent`.
- Accept it only from an origin in a short list. The default list holds
  CraftWorks' own origin only (`location.origin`). A host can add its origin
  with `?host=https://example.com`, but only if that origin is also in a list
  written in the code (for example `https://xoxide101.github.io`).
- Save the origin of the first good `cw:load` (or the `host` value) as
  `parentOrigin`. Send every `postMessage` to `parentOrigin`, never to `'*'`.
- Make one function for this, for example `CW.tellHost(msg)`, and use it at all
  6 places.
- In `js/craftworks-plugin.js`, send to `new URL(iframe.src).origin`, not
  `'*'` (lines 57, 89, 92, 95, 98). Check `e.origin` there too.

**Check.**
- Put CraftWorks in a frame on a page from another origin, for example a local
  file or `http://localhost:9000`. Send `{type:'cw:get'}`. Nothing comes back.
- `plugin-demo.html` on the same origin still opens, loads, saves and pins.

---

## 4. A frame does not read or write the saved documents

**Problem.** `craftworks-core.js:155` reads up to 30 saved documents from
`localStorage` (`craftworks-docs-v1`), and `:173` writes them back. This also
happens in a frame. So a host sees the user's own documents, and a host's
document goes into the user's list.

**Change.**
- When `embed=1`, do not call `loadAll()` and do not write `STORE_KEY`. Keep the
  document in memory only. The host saves it (`cw:save`, `cw:done`).
- The theme may still be read, but not written, in a frame.

**Check.**
- Open CraftWorks on its own and save a document called "Private".
- Open `plugin-demo.html`. The document list and `cw:save` show only the demo
  document. "Private" is not there.
- Close the demo. Open CraftWorks on its own. "Private" is there, and no demo
  document was added.

---

## 5. Give the readers a small, fixed API

**Problem.** Syncraft wants the file readers without the rest of the app.
`window.CraftWorksImport` (`craftworks-import.js:642`) is close, but it calls
`CW.defaultDoc`, so it needs `craftworks-core.js` and the app state.

**Change.**
- Make `craftworks-import.js` work alone: no `CW`, no DOM change, no `state`.
  It may use `DOMParser`, `TextDecoder` and `DecompressionStream`.
- Export `window.CraftWorksImport = { v: 1, read(file, opts), formats }`.
- `read(file)` gives a promise of one plain object, or `null` for an unknown file:

  ```js
  {
    kind: 'word' | 'sheet' | 'slides' | 'text',
    name: 'file name',
    html: '<p>…</p>',              // word: already cleaned (item 1)
    text: '…',                     // text, and a plain copy of word
    cells: { A1: '…' },            // sheet
    slides: [{ title, html, notes }],// slides
    pictures: [{ name, type, data }],// data: URL, each under opts.maxPicture
    textOnly: false,               // true when only the plain text came out
    warnings: ['…'],               // what was dropped, in plain words
  }
  ```

- `formats` is a list: `[{ ext: 'docx', kind: 'word', textOnly: false }, …]`.
- `read` never throws. A bad file gives `null` or a result with `warnings`.
- Keep `CW.defaultDoc` in the app: the app turns the result into its own
  document.

**Check.**
- A page with only `<script src="js/craftworks-import.js">` can call
  `CraftWorksImport.read(file)` for a `.docx`, `.xlsx`, `.pptx`, `.odt` and
  `.epub`, and gets the object above.
- `node --check js/craftworks-import.js` passes, and the file has no `CW.`.

---

## 6. Say honestly what each old format gives

**Problem.** The README says "65+ format document preservation". The old binary
formats (`.doc`, `.dot`, `.wps`, `.wpd`, and `.xls`, `.ppt`, `.wks`) only give
the plain text that the reader finds in the bytes (`extractLegacyBinaryText`).
Tables, pictures and styles are lost. A user who reads "preservation" expects
the file to stay whole.

**Change.**
- Set `textOnly: true` for those formats (item 5).
- In the app, show a line on the document: "Only the text came out of this
  file. The original file is kept." Keep the original file (`rawSource`) as it
  is now.
- In the README, split the list in two: "Read with layout" and "Text only".

**Check.** Import a `.doc` with a table. The note line shows. The README lists
`.doc` under "Text only".

---

## 7. Limits for zip files and big files

**Problem.** There are two zip readers: `unzip` in `craftworks-import.js:15` and
`unzipEntries` in `mod-viewer.js:10`. Neither has a limit. A small zip can unpack
to gigabytes (a "zip bomb") and stop the tab.

**Change.**
- Keep one zip reader and use it in both places.
- Stop at 2,000 entries and at 200 MB unpacked in total. Stop one entry at
  50 MB. Give a warning, not a crash.
- Read only the entries a reader needs (a name test), as Syncraft's
  `zipReadText(file, pick)` does.

**Check.** A zip with one 1 GB file of zeros (about 1 MB packed) gives a warning
in under 2 seconds, and the tab stays alive.

---

## 8. Add a licence

**Problem.** The repo has no `LICENSE` file. Syncraft keeps copies of shared
Craft files (`js/vendor/`) with a licence next to them (`PLUGINSCRAFT-LICENSE`).
Without a licence, a copy has no clear terms.

**Change.** Add a `LICENSE` file (the same one as PluginsCraft is fine) and a
line in the README.

**Check.** `LICENSE` is in the repo root.

---

## 9. Tests for the readers

**Problem.** There are no tests. A change to one reader can break another, and
nobody sees it.

**Change.**
- Add `test/` with one small sample file per format in `testdata/`.
- Run the readers in Node (`node --test`). Node has `DecompressionStream` and
  `TextDecoder`. For `DOMParser`, use a small package such as `linkedom` as a dev
  dependency only, or keep the parsers on strings where you can.
- Each test checks the kind, a known word, the number of cells or slides, and
  the number of pictures. Add one test for the bad HTML in item 1.
- Add `package.json` with `"test": "node --test"`.

**Check.** `npm test` passes, and it fails when you break the `.docx` reader on
purpose.

---

## 10. A version file

**Problem.** Syncraft and the other apps show their build in `VERSION` and
`build.json`, and the packaging script reads them. CraftWorks has only the
`?v=` marks in `index.html`.

**Change.** Add `VERSION` (a short note per build, newest first) and
`build.json` (`{ "app": "craftworks", "version": 1, "revision": N }`). Keep the
`?v=` marks.

**Check.** `scripts/package.sh` in the moneycraft repo can name a CraftWorks zip
by its revision, as it does for Syncraft.

---

## 11. Pins that point at the words (nice to have)

**Problem.** A text pin keeps the quote (`craftworks-highlighter.js:254`, 220
characters) but not where it is. If the same words show twice, or the text
changes, Syncraft cannot find the pin again to tie a string to it.

**Change.** Add `anchor: { block: n, start: a, end: b }` to a text pin: the
number of the paragraph (or cell, or slide) and the character range in it. Keep
`quote` too, so a pin can be found again by its words when the numbers no longer
fit.

**Check.** Pin the second of two identical words. Reload. The pin marks the
second word, not the first.

---

## 12. Present mode as its own function (nice to have)

**Problem.** Slides has a good full-screen present mode (`F5`). Syncraft would
like to step through the cards of a group the same way, but the code sits inside
`mod-slides.js`.

**Change.** Move it out as `CraftWorksPresent.open(slides, { start, onClose })`,
where each slide is `{ title, html }` (cleaned). `mod-slides.js` calls it.

**Check.** `mod-slides.js` presents as before. A page with only that script can
present three slides.

---

## 13. The sheet formulas as their own function (nice to have)

**Problem.** The formula engine (`=SUM`, `=IF`, ranges) lives inside
`mod-sheet.js`. Syncraft's sheet viewer could use it.

**Change.** Export `CraftWorksFormula.evaluate(cells)` → `{ A1: value, … }`,
with no DOM. Add a guard against loops (`A1 = B1`, `B1 = A1`): give `#CYCLE`, do
not hang.

**Check.** A test with `A1=1, A2=2, A3==SUM(A1:A2)` gives `3`. The loop above gives
`#CYCLE` at once.

---

## What Syncraft does after this

1. After items 1 to 5: copy `craftworks-import.js` into `apps/syncraft/js/vendor/`
   and let **Attach a document** and the file viewers on cards read
   `.pptx`, `.ods`, `.epub`, `.wri`, `.xls`, SYLK, DIF, MHTML and FB2.
2. After items 3 and 4: open a CraftWorks editor in a pop-up from a card, with
   undo in Syncraft for each save.
3. After items 11 and 12: strings to CraftWorks pins, and present mode for a
   group.

Tell Claude the CraftWorks commit when items are done. Claude reads the commit
and checks each item before Syncraft uses it.

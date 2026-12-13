# Plugins — work for Claude

Source of the notes below: Syncraft `v1 · 33` (live at https://xoxide101.github.io/syncraft/).
Syncraft keeps local copies of `clipart-picker.js` and `craft-editor.js`. Three of
its fixes belong in the PluginsCraft master copies, so every app gets them.

Each item has a goal and a check. Do them in this order.

---

## 1. Add an `into` option to `clipart-picker.js`  (done in Syncraft's copy — move it up)

**Problem.** `CraftClipartPicker.open()` puts its window on `document.body`:

```js
(document.body || document.documentElement).append(back);
```

If the app that calls it is a modal `<dialog>` (as in Syncraft's note window), the
rest of the page is inert. The picker then does nothing: no clicks, no typing, no
Esc. This is a real bug for any app with a modal editor.

**Change.**
- `open({ app, svg, onPick, onSource, tab, into })` — add `into`.
- Put the window in `into` when it is a node, else `document.body`:
  `(into || document.body || document.documentElement).append(back);`
- Do the same for `keepAsk()` (its cover is appended to `document.body`).
- Put the `@media` CSS block in `document.head` only once, as now.

**Check.**
- Open the picker inside a modal `<dialog>` in a test page. Click a tile, type in
  the search box, press Esc. All three must work.
- With no `into`, the picker still works on a normal page.

**Done in Syncraft's copy** (`apps/syncraft/js/vendor/clipart-picker.js`):
- `open({ …, into })` and `keepAsk({ …, into })`,
- `(into || document.body || document.documentElement).append(back)` in both,
- Esc now stops at the window: `if (e.key === 'Escape') { shut(); e.stopPropagation(); }`.
Syncraft passes `into: editorDialog` (its note window) through a small wrapper in
`js/app.js`, so the toolbar button and the Insert row both get it.

---

## 2. Give `craft-editor.js` the same `into` option  (done in Syncraft's copy — move it up)

**Problem.** The editor puts its small windows on `document.body`:
- `askBox()` — the cover `back` and the `.cre-pop` card, for Link and
  "Insert table… (any size)".
- the symbols/quick-emoji `.cre-pop`,
- the table size `.cre-pop`,
- the background `.cre-pop`.

Inside a modal dialog these are inert too.

**Change.**
- Add `opts.into` to `mount()`. Use `(opts.into || document.body)` where these
  windows are appended.
- Keep the current behaviour when `into` is not given.

**Check.**
- In a modal dialog: Link, Table, Symbols, Background, Picture all open and work.
- Esc closes the editor's ask, not the dialog behind it.

**Done in Syncraft's copy.** `attach()` now takes `opts.into` and keeps it as
`host = opts.into || document.body`. Every window the user must touch goes in
`host`:
- the ask cover (`askBox(title, text, o, host)`),
- the toast (`toastBox(t, host)`),
- the quick symbols and emoji list,
- the table size grid, and the cell marks drawn over it,
- the background panel.
`tools.into` carries `host` to `tableKit`, so it uses the same place.
The colour tool got the same option: `CraftColorTool.open({ …, into })` puts its
window in `into`, and Syncraft's editor passes `into: host` to it. Its Esc now
calls `preventDefault()` too, so Esc closes the colour window and not the note
as well.
`mount()` needs no change: it gives its options to `attach()`.

---

## 3. Fallback CSS in the picker itself

**Problem.** The picker takes its look from the app: `.btn`, `.btn.primary`,
`.btn.outline`, and the names `--panel`, `--panel-2`, `--fg`, `--line`, `--accent`.
An app with none of these gets plain, unstyled buttons.

**Change.** In the picker's own injected `<style id="craft-clip-css">`, add small
fallbacks, for example:

```css
.craft-clip .btn { padding: 7px 12px; border-radius: 7px; border: 1px solid var(--line, #555);
  background: var(--panel-2, #2a2a2a); color: inherit; font: 13px system-ui, sans-serif; cursor: pointer; }
.craft-clip .btn.primary { background: var(--accent, #7c6cf0); border-color: transparent; font-weight: 600; }
.craft-clip .btn:disabled { opacity: .45; cursor: default; }
```

**Check.** Open the picker in a page with no app CSS. Every button must be
readable and clickable at 360 px wide.

**Done in Syncraft's copy.** The fallback rules sit in the same
`<style id="craft-clip-css">`:

```css
:where(.craft-clip) :where(.btn){padding:7px 12px;border-radius:7px;border:1px solid var(--line,#555);background:var(--panel-2,#2a2a2a);color:inherit;font:13px system-ui,sans-serif;cursor:pointer}
:where(.craft-clip) :where(.btn.primary){background:var(--accent,#7c6cf0);border-color:transparent;color:#fff;font-weight:600}
:where(.craft-clip) :where(.btn.outline){background:transparent}
:where(.craft-clip) :where(.btn:disabled){opacity:.45;cursor:default}
```

`:where()` keeps the strength of these rules at zero, so an app with its own
`.btn` rules keeps its look (Syncraft's buttons do not change: 9 px radius,
`0 11px` padding, its own accent). A page with no such rules gets these.

---

## 4. Move Syncraft's local changes into the master copies  (done — Syncraft now takes the masters)

Syncraft patches the shared files. Move each change up, then Syncraft can use the
master copy with no local edit.

**4a. `craft-editor.js` — insert labels (already local in Syncraft).**
- The insert group reads `Picture` and `Clip art` (word labels, not icon marks).
- The `▥ Barcode` button is removed, because the barcode engine files are not
  shipped with the apps.
- Syncraft also sets `data-store-prefix="syncraft."`. Keep that: it is the app's
  storage name and must stay.

**4b. `clipart-picker.js` — nothing else yet.** Syncraft no longer has its own
picker. It uses `js/vendor/clipart-picker.js` as it is.

**Check.**
- Copy the new master `craft-editor.js` into a test app. Run its vendor check
  (Syncraft: `node check-vendor.mjs`) and its tests (`npm test`).
- The bar must read `Picture`, `Clip art`, `Document`, and have no Barcode button.

**Done (build 37).** Syncraft now carries the PluginsCraft masters of
`craft-editor.js` (v2), `clipart-picker.js`, `craft-color-tool.js` and the new
`craft-docs.js`. Local edits left: the store prefix in the colour tool, and
`barcode: false` at `CraftEditor.mount()` (this app ships no barcode engine).

**Done again (build 38, master `77b9e14`).** Syncraft takes the new `craft-editor.js`
(menu row, Auto or 2–6 even rows, one object strip for pictures, clip art, tables and
files, `api.insert()`). The note's Insert row now calls `editorApi.insert()` for
Picture, Clip art, Table and Link; Document still opens SynCraft's own list. The
local edits are unchanged: the store prefix in the colour tool, `barcode: false` in
`app.js`. `craft-editor.js` itself has no local change.

**Build 39.** The note window is wider and taller (up to 1220 × 1000 px). The app's
Insert row above the text is removed, because the editor's bar, menu row and
right-click menu carry the inserts. The app's list of board documents is now the
`Board doc` button in the editor bar, so it does not clash with the editor's own
`Document` button.

**Build 40.** The board has a scroll bar down its right edge and one along its bottom
edge, at all times. `#board-scroll-y` and `#board-scroll-x` are drawn in the page (not
the browser's own bars), so they show on every system. A drag moves the board, a click
on the track pages it, and the thumbs follow the zoom and the pan. They hide in the
section views.

**Build 41 (editor master `bd261df`).** The editor's File menu is no longer blank:
Syncraft mounts the `file` group too and gives the editor `onSave`, so File › Save and
Ctrl+S save the note and leave the window open. The Edit menu now has Find and Find and
replace. The draft is kept once for this app (no `draftKey`), so one long note cannot
fill this browser's storage with 35 copies.

**Build 42.** The board bars work when the mouse does not. A wheel over a bar moves the
board that way (no zoom); Tab reaches each bar, and the arrow keys, Page Up, Page Down,
Home and End move the board. Each bar has `tabindex="0"` and a gold focus edge.

**Build 43.** Crowded screens: up to 900 px the library is an overlay behind `☰`, the
top-bar colours hide and the bar tightens; a press on the board or a wider window
folds the library. Up to 620 px every window is full width. `.dialog` now has
`max-height: 96vh` and `overflow: auto`, so a window on a short screen scrolls and its
buttons stay in reach. The colour-row rule is now `.topbar .colors`, so the capture
window keeps its own colours on a phone.

**Builds 44-45.** A frame round a card, drawn as SVG. Right-click › Frame: puzzle edge.
A table, `FRAMES`, holds each frame: a name and `shape(box)`, in board coordinates. To
add a frame, add an entry there; nothing else changes. Two layers draw it: `#frame-layer`
behind the cards and `#frame-top` over them. The path comes from the card's live box, so
it follows a drag. The card hides its border while it wears a frame.

Two framed cards that touch snap together: the left or top card hosts the other
(`note.frameGroup`), and a drag or a resize of one carries the other. The model drops a
snap whose host is gone.

**Builds 47-48.** At 420 px and under the top bar and the stage tabs scroll in their own
rows (`.topbar`, `.tabs-bar`). Before this the page scrolled sideways at 320 and 360 px
wide. Build 47 hid the bar's zoom and the dock has none on a phone; build 48 puts the
zoom back, out of view until the bar is swiped.

**Build 46.** The frame is a page-style border: an empty band round the card, 12 to 30
wide (`frameThickness`, 11% of the card's short side). Its two lines are the card's edge
and the outer line, with cut corners and one knob a side, so the band is see-through and
nothing covers the card. Two bands that meet leave a gap of both widths.

**Build 49.** One shape on all four sides. Before this, the top and the left had a dent
and the right and the bottom a knob, which read as two different borders. `frameSide`
now draws one knob with two smooth curves (no arc, so it stays round at any size), half
width `0.55t` and height `0.7t`, so a dent stays inside the band. A mitre line runs from
each cut corner to the card's corner. `frameShape(box, sides)` takes one kind a side, all
knobs by default. `frameSeams` gives a card a dent on the side that faces a joined card
on its left or above it, so the knob of that card fills the dent and the pieces lock.

**Build 50.** The knob is the shape of a jigsaw piece: a wide round head on a narrow
neck. It is a circle of radius `0.48t` whose centre sits `0.38t` outside the band, so it
meets the side line at `±0.29t`: the head is `0.96t` wide and the neck `0.58t`. It stands
out `0.86t`, and a dent goes in the same depth, so a dent stays in the band and never
cuts the card. The head is one arc (`A … 0 1 1`), so it stays round at every size.
Reference pictures: a jigsaw piece and a page of pieces, each with this head and neck.

**Build 51.** A puzzle is a set of pieces, not one piece. `FRAMES` holds two: `puzzle`
(`Inside piece`) puts a piece on every side, so it always works in the middle of a
picture; `border` (`Border piece`) puts a piece on every side that touches another card
and a straight edge on every side that touches nothing. Both call `framePath(box,
sides)`, where a side is `tab`, `socket` or `flat`. A corner is cut only where two
pieces meet it, so a straight outer edge keeps a square corner and its mitre goes away.
`frameSeams` now returns `{ sides, joined }`: `sides` says what each seam shows (a dent
on the left or the top, a knob on the right or below), and `joined` names the sides that
touch another card. Fill a group of border pieces and the outside is straight, so the
group reads as one complete picture. A border piece on its own is a plain band, because
it touches nothing yet; the toast says so. The right-click menu lists both pieces.
A socket is a real dent now: `frameSide` draws a tab with arc sweep 1 and a socket with
sweep 0, so the knob of one card and the dent of the next sit on the same circle. In
build 50 a socket drew a second knob, and a joined pair showed two knobs side by side.

**Build 53.** A picture card is not stuck with its first picture any more. The card's own
`Edit details` window has `Choose a picture…` / `Change the picture…` and `Take the
picture off` (`#capture-picture-pick`, `#capture-picture-off`), and `saveCaptureEdit`
writes `image`, `fileName` and `mime` now; before this it kept only the details, so a new
picture was dropped. The dialog also opens for a card that holds nothing.

Every card's right-click menu has `Add a picture…` or `Change the picture…`, and `Take
the picture off` when it holds one. A card with no capture gets one (`type: Image`,
`form: Sketch`), so any card type can take a picture. A chart card's menu has `Change
the chart data…`, which calls the same `editChartData` as the `Data` button on the card
(a name and a value a pair, `;` between pairs). A picture stays under 1.3 MB
(`PICTURE_MAX`), the limit the model keeps.

**Build 52.** A frame round a set of cards. Pick two or more cards and right-click one
of them: `Frame the selection` puts one band round the whole selection, and `Take off
the selection frame` takes it away. The band is saved with the board (`page.frames` and
`inbox.frames`: id, x, y, w, h), not on a card, so a card can move inside it and the
band stays where the user put it. `pickedBoxes` adds the band of a framed card, so the
selection band sits outside the pieces and the two sets of lines do not cross.
`renderFrames` draws it with `framePath(box, {})` and skips a band with no card centre
inside; `cleanFrames` drops a band with no card inside and holds at most 40.

A group of pieces grows in any direction now. `snapPieces` used to join only a card that
hosted no group, so a 2 by 2 block was out of reach; `joinPieces` moves a card and its
own cards into the group of the card it touches. Four border pieces make a 2 by 2 block:
the outside is straight, each seam has one knob, and the four corners meet in the middle.

Every window was checked at 360 px: all thirteen are `100vw` at 620 px and under, none
overflows, and the page does not widen (`pageWidth` 360).

---

## 5. Try a real clip-art server

**Not done yet.** All checks so far used the data shape only, with a stub:
- `GET /api/info` → `{ "server": ... }`
- `GET /api/items?limit=120&offset=0&q=…&category=…` →
  `{ items: [{ name, category, style, tags, width, height, original,
  links: { thumb, png, svg } }], total }`
- `GET /api/categories` → `[{ category, n }]`

**Do.**
- Run ClipArtCraft's `server/clipart-server.php` on a real host.
- In Syncraft: `⋯` → **Clip-art server…** → paste the address. It checks
  `/api/info`, then keeps the address in IndexedDB `craft-clipart`, store `meta`,
  key `server` — the same place the picker reads.
- Look at: item count, categories with counts, search, More, thumbnails, and
  whether the inserted picture is the right one and the right size.

**Watch for.** A server on another origin needs CORS on `/api/*` and on the
thumbnail and picture files. A server on `http` will not answer a page on `https`.

**Done so far (2026-12-13).** A real HTTP server was put in front of Syncraft, with
the same three endpoints and real 96×96 PNG files: the picker found it, listed
`4 of 4`, loaded every thumbnail, showed category counts (`Animals (3)`,
`Other (1)`), read the item size and tags, and inserted the chosen picture at
96×96. The menu saved the address on Enter and by the Save button.
Still to do: the real PHP server, and a picture larger than the grid tile.

---

## 6. Check a phone and a tablet

**Not done.** Syncraft was checked at 390 px in a desktop browser, not on a device.

**Do.** On a phone and a tablet, in the note window:
- the picker fills the screen and scrolls in the grid only,
- tiles are finger-sized, the search box does not zoom on focus (16 px font),
- Insert and Close are reachable with the keyboard closed,
- the inserted picture is not bigger than the text column.

---

## 7. Code review

Review the three changes above before release:
- every `document.body.append` for a window the user must touch,
- `into` handled the same way in both files,
- no change to `data-store-prefix`, storage names, or the picker's data shape,
- no new global, no new dependency,
- Esc and the backdrop close only the top window,
- keyboard: Tab reaches every control, Esc works, Enter inserts the chosen picture.

---

## 8. Follow-ups to think about

Ideas only. Pick them or drop them.

1. **One vendor folder.** Apps copy `clipart-picker.js` and `craft-editor.js` by
   hand. A version number in each file, and a check script, would show an old copy.
2. **Picker without the editor.** The same picker could fill a picture field on a
   card, not only the text.
3. **Server health in the app.** A small dot in the picker's server tab: green when
   `/api/info` answers, grey when it does not.
4. **Remember the last tab.** People who keep their own pictures open want My
   pictures first.
5. **Insert size.** A choice of Small, Medium, Full width for the inserted picture.
6. **Search words.** The server could answer `q` with tags and style too; say so in
   the picker's placeholder only if it is true.
7. **Offline.** When the server is down, say so in one line and show My pictures,
   instead of an empty grid.
8. **One address box for every app.** The picker keeps its server address in the
   shared `craft-clipart` database. Say on screen which address is in use, and
   offer a Clear button.
9. **Paste a picture.** Accept Ctrl+V of an image straight into the note, not just
   a file chooser.
10. **Picture size in the note.** Remember the width the user picked for the last
    picture, and use it for the next one.
11. **SVG on by default.** The picker can hand over an SVG. The note can keep it,
    so a printed note stays sharp. Today Syncraft asks for `svg: false`.
12. **Server search field.** Some servers match tags and style, some only names.
    Read a `search` field from `/api/info` and change the placeholder to match.

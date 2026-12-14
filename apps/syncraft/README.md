# Syncraft — notes and boards

Syncraft takes the OneNote idea (shelves, binders, folders, pages) and gives
every page a freeform board in the WBCraft style. Write an idea anywhere, move
it with the mouse, and file it later.

No build step and no backend. Open `index.html` through a small static server:

    python3 -m http.server 8000

Then open `http://localhost:8000/`.

## What works

- Shelves hold binders. A binder holds folders. A folder holds pages.
- The Inbox holds quick ideas that have no page yet.
- Every page is a board: sticky ideas, 16 basic colours plus a custom colour selector, drag, resize and zoom.
- **Fit** in the bottom right corner opens a menu: fit the whole board on the
  screen, or center the board at 100%, 75%, 50% or 25%. **Center at this size**
  keeps the current zoom and moves the board to the middle.
- Every box has eight resize handles. Select one box to type an exact width and
  height in the Size panel. Width stays between 130 and 900. Height stays
  between 70 and 700.
- A box fits its content. If you try to make it too small, it stops at the size
  that keeps the title, text and actions inside. A narrow box grows taller when
  the text wraps. Existing boxes also grow to fit when the board opens.
- Double-click an idea to open the full rich editor. It has headings, fonts,
  bold, lists, links, pictures, tables, colours and its own undo. Save keeps the
  note on the card with its formatting.
- Every note and card has a title. If the title is empty, the first line of the
  content becomes the title. Long titles stop at 128 characters.
- Every note and capture has a sub category and information. They travel with the
  item in export and import. The default sub category is **General**.
- A note takes up to 8 tags, separated by commas. The card shows the first three.
  Search finds a tag.
- **List card**: right-click a card and pick **Add list to this card**. The card
  becomes a list with two items. Right-click it again for **Add item to the
  list**. Double-click an item to rename it, then press Enter.
- A long list (more than 9 rows) shows its first 6 rows. Press **Show first 6
  of 12** at the foot to fold it. A folded list shows **Show all 12**. The card
  keeps every item, folded or not, and the fold is saved.
- A list item is its own string end. Turn on **⛓** and a small dot shows at the
  left and the right end of each item line, inside the card. Drag a dot to a
  card to tie that item. Drag a card pin onto an item line to tie the card to
  that item. The string runs into the card and stops at the dot beside the item.
  Its number sits on the card border, next to the dot.
- The list title has one dot at the top of the card. Drag it to tie the whole
  list. The panel names each end: `#5 L2` is item 2 of card 5, and `#5 list` is
  the list title.
- Every card shows a steady **card number** in its label: `Idea #7`, `Note #10`.
  The panel names cards by that number, and a message names the two cards when a
  string is tied or refused. Click a card first to bring it, and its pin, to the
  front.
- A card takes a to-do list. Add up to 20 tasks in the editor, one per line. A
  line that starts with `[x]` is done. Click a task on the card to mark it done
  or not done. **☑** on the board bar lists every open task on the board. Click
  a task there to finish it, or its card name to go to the card.
- One tool bar holds the whole board: the objects to add, the pen, the ink
  colour, **↶** and **🗑**, the flow switch **⛓**, **✂**, **Strings**, the pin
  button, **☑**, Fit and zoom, and **⇅**. **⇅** moves the bar to the top of the
  board, and back to the bottom. At the top, the board moves down, so no card
  hides under the bar. The bar hides in the List, Explorer, Sheet, Tree, Pie
  and Calendar views. On a narrow screen the bar stays in one row and scrolls
  sideways. The zoom level is saved with the board.
- The Size, string and to-do panels share one column above the bar. They stack,
  so one panel never covers another.
- The pen draws on the open board. The ink stays with the page and does not
  move with the ideas. **↶** removes the last stroke. **🗑** clears the board,
  and Undo brings it back. Press Esc to stop drawing.
- **Flow map**: turn on **⛓** and a pin shows on each card. Drag a pin to a
  card above it to tie a string. A card can hold more than one string, to more
  than one card. Click a string to pick its colour, its thickness (thread,
  string, yarn, rope) and its pin: **Little pin**, **Push pin** or **Large push
  pin**. A new string starts with a little white pin. **Pin colour** changes the
  pin alone: White, Black, the string colour, or another colour. A pin has a
  soft shade and a shadow, and it sits above every card, so it is never hidden.
  The pin head sits exactly on the point where the string meets the card edge,
  and no metal sticks out into the air. The white spot on a head sits a little
  off centre, and each pin has its own spot.
  A pin is part of a string, and every string joins two cards. So a string has
  two ends, and each end shows a pin. When two ends meet on the same point, the
  app draws one pin there, not two on top of each other. A pin with no second
  end is not saved. A tool for a pin alone does not exist. The app needs a new
  tool before a pin can sit on its own. The panel also has **Direction**: `One way →` or `Two way ↔`. A
  two-way string is thicker than a one-way string. A string meets a card at one of eight spots: the four corners and
  the four middle edges. A small number at each spot shows which string it is,
  and the panel shows the same number. While you drag a string, every card shows
  its eight spots and the string snaps to the nearest spot. Drag a number badge
  to move that end to another spot or to another card. Tie the same pair the
  other way and the two strings become one two-way string: it is drawn thicker,
  the panel shows **↔**, and the two flow numbers take a **<>** mark. **✂** cuts
  the picked string, or every string on the picked card.
- The strings sit **behind** the cards by default, so the paper stays on top.
  Above the ink bar, **Strings** has three places: **Behind**, **See-through**
  (over the cards at low opacity, so the card text still reads under the line)
  and **In front**. **📌** shows or hides the pin at every string end. A hidden
  pin keeps its string where it is. Both choices are saved with the board.
- Select a card or a string to see its **Thread**: the number of cards and
  strings in the whole chain, and the chain as an indented list of flow numbers.
  The thread grows or shrinks as strings are added or cut. Click a row to go to
  that card.
- Right-click a card for **Add string from this card**, **Show this thread**,
  **Edit this card** and **Cut its strings**. After **Add string**, click another
  card to tie it. Right-click a string, its line or its number for
  **Properties…**, **Make it one-way** or **Make it two-way**, **Show this
  thread** and **Cut this string**. A number shows its direction: `3>` points up,
  `<3` points down, and `6<>` is two-way.
  Select a card to list the cards it ties up and down; click a row to go there.
  A card takes a number under its one string up: 1, then 1a and 1b, then 1a1. A
  loose card, or a card with two strings up, has no number.
- The tree always stays. A card keeps its place and can hold many strings, to
  many cards. A string that goes back towards another branch stays. Only a
  string that would close a loop to its own branch is refused, and nothing else
  on the board moves.
- **File › Open a OneNote export…** reads the HTML export and makes one page
  for each file. The headings become notes.
- **File › Open a Trillium export…** reads the HTML zip of a Trillium book and
  makes one page for the book. A note with children is a group, a note with
  words is a card, and a long note is a document card. Each card keeps the
  Trillium note id and path, so **File › Send this page to Trillium…** can send
  the same tree back out as a zip. Pictures come along both ways, and a
  document card stays a document card.
- The top bar, capture dialog and editor use the same 16-colour selector. The
  last button opens the Craft colour tool for any other colour. The colour sets
  the card, the sub category dot and the information edge.
- Every card shows its form: **Idea** or **Group**. Captured items show their
  type and form.
- The left panel shows the whole page: Groups, the Ideas inside them, and loose
  Ideas. Opening a Group lights its row; the rest stays. Use the small arrow to
  collapse a Group.
- **On this board**, **Loose ideas** and **Resting** are tree sections with a tag
  on the right. Click the title to hide or show its items. A count shows how
  many items are inside.
- When the Inbox is open, **Back** in the **On this board** row returns to the
  last page. The page tree stays under Shelves while the Inbox is open.
- Hover an idea or group in **On this board** or **Loose ideas** to show the
  small **✎ Edit** and **⧉ Copy** flags. Copy puts the idea or group on the box
  clipboard; **Ctrl/Cmd+V** pastes it. A copied group includes its ideas.
- Right-click an idea or group in the left list for **Edit**, **Copy** and, for a
  group, **Open group**.
- Groups indent one step for each attachment. A Group can sit in another Group,
  or under a note. A note can sit under either one. The tree keeps the order.
- Use the small **‹** at the search to close the library. The **›** at the left
  edge opens it again. **Sections** has its own **Collapse all** and **Expand
  all**. **Groups** has a second pair. The buttons hide while you search.
- The rail on the left edge shows the layer ladder from Idea to Product. The
  current layer is lit. It is a guide, not a control.
- The 11 forms run across the top: Idea, Sketch, Outline, Group, Folder, Binder,
  Shelf, Library, Collection, Volume and Product. Each opens a list for that
  form. **Back to board** returns.
- The menu bar has Home, File, Edit, View, Insert, Format and Help. File and View
  hold the usual commands: open, export, undo, copy, Workbench, zoom and fit.
- Search all work with **Ctrl/Cmd+K**, the magnifier, or **Home → Search all
  work**. Results group by section and group.
- The bottom bar groups the work: Workbench, Shelves, Binders, Folders, Boards
  (with the Inbox), Groups, Loose and Resting. Each group has its colour.
- **Workbench** at the far left shows all 11 forms in one view. Open a form from
  there.
- Every section from the bottom bar has three views: **Board** (cards), **List**
  (one row for each item) and **Explorer** (items grouped by kind). The switch
  sits at the top right of the section, next to **Back to board**. The app keeps
  the view you pick for the next section and the next visit.
- If a bar is too long, use the **<** and **>** buttons at its ends. The bars do
  not show a scrollbar.
- Click a box to select it. Hold Shift or Ctrl and click to add or remove a box.
  Drag on empty board space to select a group of boxes with a rectangle.
- Drag any selected box to move the whole group. Drag selected boxes onto a
  page in the library to move them there. Groups stay on their page.
- **Ctrl/Cmd+C** copies the selected boxes. **Ctrl/Cmd+V** pastes them on the
  open board. A copied group includes its ideas.
- Select two or more ideas with Shift or Ctrl, then **Wrap** them into one group.
  Double-click the group to open it, and use **Back** to return. The ideas keep
  their text, colour and position. The group looks like a stack with a tab, and
  the ideas fly into it.
- A group card shows a small stack of the cards inside it, up to five, then a
  count. Hover the stack, or focus it with Tab, to read the titles of the cards
  inside.
- Right-click a group, or use **Edit group**, to change its title, sub category,
  information and colour. **Go to group** opens it.
- Press **F2**, or use **⋯ → Name**, to name an idea or a group. The name shows on
  the card and in the left panel.
- Press **R**, or use **⋯ → Pause and rest**, to pause one idea or group. It dims
  on the board and in the outline, and also waits under **Resting**. It does not
  leave its place. Click it under Resting to resume.
- Drag an idea onto a page in the library, or use **⋯ → File the selected idea**,
  to classify it. Drop it on the Inbox to send it back.
- Paste text, drop a file, or use **⋯ → Add from clipboard** or **Add a
  file**. The dialog asks what it is, its form from Idea to Product, and what it
  links to. The new item appears selected, with its type, form and link on the
  card.
- Paste a web link. The app reads the address and fills the title, sub category,
  colour and information. X, LinkedIn, Indeed, GitHub, YouTube and Reddit get
  their own handling. Change the title before you add it.
- **Insert → Link analyser rules…**, or the link in the capture dialog, opens the
  rules section. A rule can match the whole URL, the host or a regular
  expression. It can set a title template, type, form, sub category, colour and
  information. Rules run in order; the first match wins. The built-in handling
  stays as the fallback. The first run adds rules for X, Twitter, LinkedIn,
  GitHub, YouTube, Reddit and Indeed. You can edit or delete them.
- **Insert → Input plugins…**, or the link in the capture dialog, opens the
  input plugins. Default plugins handle Markdown, JSON, HTML, CSV, plain text,
  images, PDFs and clipboard text or HTML. A plugin matches a file extension, a
  MIME type or a clipboard kind. It can set the title, type, form, sub category,
  colour and information. Plugins run in order; the first match wins.
- An input plugin script has `name`, `mime`, `size`, `kind`, `text`, `html`,
  `image`, `plain`, `result` and `json`. Return fields to change the note. Use
  **Test** with a file name and sample text before you save. A syntax error stops
  the save.
- The optional link script runs after the rule. It has `url`, `host`, `path`,
  `query`, `result` and `rule`. Return an object of fields to change. Use the
  **Analyse** button to try a URL before you save. A syntax error stops the save.
- Captured items appear under their form too. Open **Sketch**, **Outline**,
  **Library**, **Collection** or **Product** to find them.
- A card with a link has **Open linked item**. It opens the board, group, idea,
  folder, binder or shelf that the capture points to.
- **Edit details** on a captured card changes its type, form and link. The text
  stays. Use the rich editor for the text.
- **⋯ → Load example work** shows a full sample. It has two boards. **Welcome**
  shows a reference, a document, a sketch, a link, an outline and a product
  note. **Brainstorm room** shows one meeting from end to end: 37 tiles, made
  of a brief, a run sheet, two excerpts, three lists, two charts, two pictures,
  two groups, 20 idea cards, 3 loose notes and a guide, joined by 17 strings and
  two ink strokes. It replaces the copy in
  this browser, so export first if you want to keep your work.
- Search the library by shelf, binder, folder or page name.
- Undo and redo with the **↶** and **↷** buttons in the top bar, or with Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. The buttons dim when there is nothing to undo or redo.
- A new box goes to the nearest free place, so it never lands on another box.
  A drop point is kept: dropping a scrap on a card still joins the list.
- A card grows when its title or text needs more room. It stops above the next
  card, and then the text scrolls. No line is cut off where there is room.
- A first visit opens in **Simple view**: the 11 forms, the ladder and the layer
  column are hidden. **View → Simple view** shows them, and **⋯ → Show all
tools** does the same. Existing copies keep their old view.
- A click on the bottom ladder also finds the same part of the library. The tree
  scrolls to the shelves, binders, boards, folders, groups or loose ideas, and a
  mark stays on the row for a moment.
- Autosave in this browser. Export and open a JSON copy from the **⋯** menu.
- **File → Sync with a server…** keeps a copy on your own server. It is off by
  default, and the app stays guest-only until you save an address. The server
  contract is in `js/core/sync.js`. **Pull now** and **Push now** run one sync
  by hand; **Turn off** returns to this browser only.
- The top bar shows the build number from `build.json` in the app folder.

## Read the state from another tool

Syncraft reads and writes its state in memory, so another tool should not scrape
the page. Use the small bridge instead:

- `window.__SYNCRAFT__.getState()` returns the board: cards, strings, the
  inferred tree with its reasons, and the saved overrides.
- `window.__SYNCRAFT__.getInferredTree()` returns the tree rows only.
- `window.__SYNCRAFT__.exportSnapshot()` returns the same JSON as a string.
- `window.__SYNCRAFT__.dispatch(action)` makes one change and answers
  `{ok: true}` or `{ok: false, error}`.

Actions: `addCard` (`title`, `text`, `x`, `y`, `color`, `tags`), `moveCard`
(`id`, `x`, `y`), `setCard` (`id`, `title`, `text`, `color`, `tags`),
`deleteCard` (`id`),
`openBoard` (`id`), `openSection` (`section`), `undo` and `redo`.

Send a list to make a patch in one call. The batch stops at the first failure:

```js
window.__SYNCRAFT__.dispatch([
  { type: 'addCard', title: 'Step one', x: 300, y: 300 },
  { type: 'setCard', id: 'card-id', tags: ['plan'] },
]);
// { ok: true, count: 2, results: [...] }
// or { ok: false, error, at: 1, results: [...] }
```

`at` is the place of the failed action. The actions before `at` stay.

Open `index.html?export=state` (or `?debug=json`) to get the JSON as a plain
page that any fetcher can read. **⋯ → Copy agent snapshot** puts the same JSON
on the clipboard, and downloads it when the clipboard is blocked.

```js
const s = window.__SYNCRAFT__.getState();
console.log(s.counts, s.inferredTree[0]);
window.__SYNCRAFT__.dispatch({ type: 'addCard', title: 'From a tool', text: 'Hello' });
```

## Keys

| Key | Action |
| --- | --- |
| `N` | New idea |
| `Delete` | Delete the selected idea |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` | Redo |
| `Ctrl/Cmd+D` | Duplicate the selected boxes |
| `Ctrl/Cmd+A` | Select all boxes on the board |
| `Ctrl/Cmd+K` | Search all work |
| `Ctrl/Cmd+C` | Copy the selected boxes |
| `Ctrl/Cmd+V` | Paste the copied boxes |
| `W` | Wrap the selected ideas into a group |
| `Enter` | Open the selected idea |
| `F2` | Name the selected idea or group |
| `R` | Pause and rest the selected work |
| `Space` + drag | Move the board |
| Wheel | Zoom |
| `Esc` | Close the editor, or clear the selection |

## Files

    index.html              app shell and dialogs
    app.css                 one stylesheet, no build
    js/app.js               library, board, notes, filing, save and undo
    js/cards.js             the text and the parts of every card
    js/ink.js               the ink of a board
    js/strings.js           where a string meets a card, and its flow number
    js/model.js             the saved document, checked on load
    js/library.js           the ladder and the higher-level moves
    js/boards.js            the board tree and its helpers
    test/library.test.js    small checks for the ladder and the moves
    js/core/storage.js      the `syncraft-db` IndexedDB copy
    check-vendor.mjs        fails when the vendor prefix change is missing

Run `npm test` in this folder for the small checks on the ladder and the three
move helpers.
    js/vendor/craft-editor.js  the shared Craft rich-text editor (MIT)

Notes and pages are stored in a small SQL database in this browser. SQLite runs
in the page (`js/vendor/sql-wasm.js`, sql.js, MIT) and the database file sits in
IndexedDB, so the work is not held to the 5 million letters of `localStorage`.
Each part is a row: binders, notebooks, sections, pages and the inbox. The small
UI marks (zoom, folds, the open board) stay in `localStorage` under
`syncraft.ui.v1`. Link rules and their script use `syncraft.link-rules.v1`.
Input plugins use `syncraft.input-plugins.v1`. A browser that cannot run the
WebAssembly file still keeps the old `syncraft.v1` copy in `localStorage`. On
the first start with the database, the app moves that copy in, checks the move
and drops the old copy. The database name belongs to Syncraft alone, so another
app on the same web address cannot read or change it. There is no account and no
upload. Export a copy before you clear the browser data.

The colour tool and the editor paste mode use the same `syncraft.` prefix. A
palette you save here stays here. These two shared scripts carry a local change:
they read `data-store-prefix="syncraft."` from their script tag. A new copy of a
vendor file drops the change, so run `node check-vendor.mjs` after you update
one. The check fails when the change is missing.

The full model, the class ladder and the rules for wrap and open are in
[docs/SPEC.md](docs/SPEC.md).

## Limit of this version

A document line has a kind. Hover a line and pick the kind in the small box on
the left: Title, Heading, Text, Bullet, Number, Check, Highlight, Quote, Code,
Table, Date or File. **+ line** at the foot of the card adds a line. A table
writes its rows as `Head | Head 2; Value | Value 2`, one row per `;`. A date
line holds `YYYY-MM-DD`. A file line holds one file up to 400 KB; click it to
save the file again.

A line can also hold a link and coloured text. `[label](https://example.com)`
becomes a link. `{blue}text{/}` takes a colour: red, green, blue, orange,
purple or grey. The excerpt card shows the same way.

Every date line of a board shows in the **Calendar** view. Days with a date
carry a dot, and the list under the grid opens the card.

A pin point is one line of a document, tied to one card. The card stores the
pin, not the text:

```
{ pinId, docId, sectionId, quoteText, index, headingPath, charStart, charEnd, prefix, suffix }
```

`index` and `sectionId` are the structure. `quoteText` with `prefix` and
`suffix` is the context. The card finds its line in this order: the line id,
then the quote with the text on each side, then the quote alone. So an edited
document still finds the right line, and a false match is rare. The badge on the
card reads `docId#pinId`. A click opens the document, selects it and flashes the
line. The card also feeds the tree: every pin sits under its document with the
reason `Source`.

A line of a document can go on the board by itself. Hover the line and click
**Pin**. A small card appears to the right of the document. It shows the text
of that line, the heading above it, and the name of the document. It is a
readable focus point, not the whole document. Edit the line in the document and
the card shows the new text at once. Drag it, or resize it. **Open** moves the
board to the document. **Unpin** takes the card off the board. The card keeps
no copy of the text: it reads the document each time it draws, so the two can
never disagree. If the document or the line is deleted, the card says the
source is gone and still offers Unpin.

This is the first version. Page text is an idea on a board, not a long document.
A document card is a short page of fixed lines, not a full word processor: no
tables, no columns and no page breaks. A line holds up to 400 characters.
A group holds ideas only. A tag filters the board: click a tag on a card to
see only the cards with it, and the groups that hold one. Click the tag at the
top edge to go back to all cards.

## Tags, keywords and topics

The panel under the library tree lists every tag on the board, with a count for
each one. Its head row folds the panel away when you need the room. It also lists keywords: words that come back most often in the card
text. A keyword needs no typing. A click on a tag or a keyword shows only the
matching cards. A group stays when a card inside it matches, at any depth.

A tag that starts with `!` is special. It shows a gold star, sits first in the
list, and is easy to find.

When a tag filter is on, **Often with** lists the tags that sit on the same
cards. Those are the topics that travel together.

The filter saves with the work and comes back after a reload. Opening another
board clears it. `window.__SYNCRAFT__.getState()` also returns `tags` and
`keywords` with their counts.

## Drawings

A pen drawing is an object too. Turn the pen off, then click a line or a circle:
it gets a dashed blue halo. Drag it to move it. **Delete** removes it, and
**Ctrl+Z** brings it back. A right-click gives **Properties…** (colour, width,
points, place and size) and **Delete this drawing**. **Esc** drops the pick.

The pen still draws. The dock keeps **undo stroke** and **clear ink**.

## Properties

Right-click a card, a group or a string, and pick **Properties…**. The dialog
shows what the object holds and nothing can change there:

- a card: kind, number, stage, colour, place and size, the card it sits in,
  the cards it holds, its tags, its keywords, to-dos, document lines, the
  pinned line, and every string in and out;
- a string: number, both ends, direction, colour, weight and pin;
- the board: its place, the counts, every tag and keyword, and a list of every
  object with its kind, tags and keywords. A click on a row opens that object.

**⋯ → Properties…** opens the same board view. The dialog is read-only.

A right-click on empty board gives a small menu: **New idea here** (at the
point you clicked), **Board properties…**, **Show the whole board**, **Fit the
board**, and the Simple view switch.

Every tile shows where it lives: **shelf › binder › folder › board** as the
last line. A tile on another board shows its place as a link, and one click
takes you there.

Every list has **Whiteboard** as its first view. One click shows the cards of
that list on the whiteboard and picks them. The board is framed around those
cards, so the list becomes a board view of the same work.

A list can hold cards from other boards. Such a card shows a small
**↗ Board** chip with the name of its board. One click opens that board and the
card. If a list holds cards from more than one board, **Whiteboard** opens the
board that holds the most of them.

The top bar always has a **Whiteboard / Tiles** switch. **Whiteboard** clears
any list, group, tag or keyword and shows the full board. **Tiles** opens the
last list you looked at, such as Loose ideas. The switch is in the same place
in every view, so you never have to find the board in the tree again. The last
list is saved with the work.

The tag panel also has a head row. A click on **Tags and keywords** closes the
panel to one line. A click again opens it. The choice is saved. A OneNote
`.one` notebook file cannot be read; use the HTML export. OneNote pictures stay
out of the import.

A card with one string up joins the numbered outline. The number follows the
place on the board: the top card is 1, and the cards under it are 1a, 1b. A card
with two strings up keeps both strings but takes no number. You cannot set the
order by hand yet. A string stays on its own board.
The top form views list working data and captured items. A form is still a view,
not a full editor. Volume can be empty until a capture uses it. The layer rail
shows the work at a layer: click Idea, Sketch, Outline, Group, Folder, Binder,
Shelf or Library. Collection, Volume and Product have no list yet.

Captured text keeps the first 2,000 characters. Images under 1.3 MB stay in this
browser. Other files keep only their name; PDF text is not read. The type and
form are labels on the card, and the form views list the captured item. The
form itself is still a view, not a full editor.

Rich notes are saved as HTML in this browser. A picture in the text is limited
to 400 KB so one note does not fill the storage. Tables, links and colours are
kept as HTML. Imported HTML is cleaned before it is shown.
Every card has a stage on the same ladder as the layer rail: Idea, Sketch,
Outline, Group, Folder, Binder, Shelf, Library, Collection, Volume, Product. A
new card starts at Idea, and its badge shows the stage (`Outline #5`). The
Stage field in the card editor moves it up or down. The stage is one value on
the card, so the badge, the Sheet view and the Pie view always agree.

A card can become a document too. Right-click a plain card and pick **Make it a
document**. A document holds named lines: a title, a heading, text, bullet rows,
numbered rows, check rows and highlighted text. Each line has a string end at its
left and right, inside the paper panel. A string that holds a line runs into the
card and stops at the line. So a string can start at one section of a document
and end at a card edge, a list item or a section of another document.
Double-click a line to change its text. Right-click the card to add a line.

**Attach a document** with **Insert → Attach a document…** or **File → Attach a
document…**. The app reads Markdown, text, CSV, JSON, HTML and Word (`.docx`)
files. It also reads PowerPoint (`.pptx`, `.odp`), sheets (`.ods`, `.xlsx`,
`.xls`, SYLK, DIF), EPUB, MHTML, FB2, RTF, mail (`.eml`), a contact card
(`.vcf`) and a calendar (`.ics`), through its copy of the CraftWorks reader
(`js/vendor/craftworks-import.js`, MIT). Each line becomes a line on one document card, and a Markdown heading
becomes a heading line. The card sits in the middle of the board.

Markdown marks show as marks: **bold** is bold, *italic* is italic, `code` is
code, ~~strike~~ is struck through, and [a link](https://example.com) opens. A
mark can sit inside another mark, so **bold *and italic*** works. A heading and
a nested bullet keep their depth, so the card shows the branches with a short guide line. Hover a heading or a bullet and use the ‹ and › arrows to move it
one branch left or right. While you edit a line, Tab moves it one branch right and
Shift+Tab moves it left.

A heading with lines under it has a small ▾ on its left. Click it to close the
branch, and click again to open it. A closed branch stays closed after a reload. A quote, a check, a table and a code fence become
their own kind of line. A Word file keeps its headings, its lists, its bold and
italic runs and its tables. An indented Word paragraph becomes a branch level,
the same as an indented Markdown line. A long document scrolls inside its paper,
so the card keeps its size.

The star at the right of a line highlights it. Highlight the sections you want,
then press **Wheel**. Each highlighted line becomes a card of its own, placed in
a ring around the document and tied to it with a string. The string starts at
the highlighted line, not at the edge of the card, so you can see which line it
holds. The document stays in the middle. When you drag the document, its ring
cards move with it. Press **Wheel** again after new highlights, and the ring is
rebuilt in place. A wheel holds up to 12 cards. **Pin** on one line makes its
card at once, also tied to that line.

A check line is a true/false value. Click its box to flip it, and the card keeps
the value after a reload. Under the check lines the card shows the count and the
AND of them: `Checks: 3 of 4 true · AND false`. AND is true only when every
check line is true. The `testdata/seed-code.js` page, **Code board**, holds a
coding example: a ship checklist, a truth table, bugs, tests, a release and a
sprint list, tied with strings.

A picture card holds an image. Paste one, or point the card at a file in `img/`.
The test page in `testdata/seed-docs.js` adds three picture cards, three
documents (one with a list of random things and highlighted lines), a question
card and an answer card to the Launch board.

A board can show a tree of its cards. The tree has three parts. First, the cards
as they are: position, stage, title, strings. Second, a proposal: a string is the
strongest sign of a parent, then a higher stage, a shared title prefix, and a
card that sits just under another. Every proposed branch keeps a reason and a
score. Third, your own choices: **Pin** writes the normal parent on the card,
**Ignore** drops one proposal, and **Unpin** removes a pin. The app never saves
a proposed parent. Move a card or change a title and the proposal changes; your
pins stay. The **Tree** view shows the result with the reason on each row, and
the proposal is dropped when it would make a loop.

The bar at the foot of the window is the **ladder**. It reads from small to
big, and each step shows its number: **1 Loose**, **2 Groups**, **3 Boards**,
**4 Folders**, **5 Binders**, **6 Shelves**. **Workbench** sits before the
ladder and holds the whole library. **Resting** sits after it and is a filter,
not a size. The header of each step names its rung, such as “Rung 4 of 6 · 3
folders”, so the size of the work is clear.

The higher steps organize the same way as a board. **⋯** on a folder, a binder
or a shelf opens its menu. A folder moves to another binder. A binder moves to
another shelf, or off every shelf. A shelf moves up or down the list. Rename
works at every step. Each change can be undone.

A drag also organizes the higher steps. Drag a folder card onto a binder card
to move the folder in one step. Drag a binder card onto a shelf card to put the
binder on that shelf. In the Bookshelf view, drag a binder onto another shelf
row. A shelf is a target, not a source.

A shelf takes a colour and a short note. **⋯ → Colour** picks one of the 16
colours, and **⋯ → Note…** writes one line. The shelf card and its bookshelf
row show both, so a shelf reads at a glance.

**Bookshelf** in the Shelves step draws the wall: one row for each shelf, in
shelf order, with its binders on the row. A binder with no shelf sits on the
last row. Click a binder to open it. **⋯** on a row opens the shelf menu.

**Boards** at the foot of the window is the holder for every board. It shows
the Inbox first, then each board with its book and folder. A board with
sub-boards has a small ▸ box; click it to close or open that branch, so a
large work stays a few lines long. The app saves that fold, so it comes back
after a reload. **+ sub** on a board makes a sub-board. A sub-board sits at its
own address and starts empty: its cards, strings and ink stay apart from the
board above it. A board shows its sub-boards as a count, so nothing is lost
when the branch is closed. The Board view nests each sub-board inside the card
of its parent board, with the same ▸ box. When you delete a board, its
sub-boards move up one level and stay.

The **⋯** menu holds every board action: **New sub-board**, **Rename…**,
**Move under…**, **Make top board** and **Delete board…**. The menu is on the
board card, on the List row and on the Sheet row. Drag one board card onto
another card to nest it in one step. A board cannot go under itself or under
its own sub-boards, so the tree never makes a loop. A closed branch hides every
board under it, and the board count does not change.

**Select** in the Boards header turns on a pick box on every board. Pick two or
more boards, then **Move under…** or **Delete** acts on them together. One
picked board that sits under another picked board goes with its parent, so the
app asks once.

The fold box, **+ sub** and **⋯** are buttons, so a keyboard can reach them
with Tab and press Enter or Space. A card opens the same way. The sub-board
count shows in List, Board, Explorer, Sheet, Pie and the Workbench tree. The
Sheet **Parent** column shows the parent board of a board. When you delete a
board that has sub-boards, the app asks: move them up one level, or delete the
whole branch. **Undo** brings the board back with its sub-boards. The Workbench
tree nests a sub-board under its parent board, the same as the holder, and the
app saves each fold there too.

The board tree lives in `js/boards.js`. The List, Board, Sheet and Workbench
views read that one tree, so their rows always agree.

The **Workbench** section shows the whole work as a tree: every binder, book,
section, board and card, in the order it sits. The header counts them. Click a
box to close or open a branch; boards start closed, so you can read the whole
shape at once. **Rename** changes a title at any level. The menu on a board
moves it into another book. The menu on a card moves it, and its group
children, onto another board; the card keeps its place, so the new board shows
it where it was, and the strings that held it stay on the old board. No move
ever changes a card's place on the board it lands on, and no move deletes data.

**Insert → Add a chart** puts a chart card on the board. Pick the type in the
box at the foot of the card: **Bar**, **Bar 3D**, **Bar flat**, **Pie**,
**Pie 3D**, **Donut**, **Line**, **Area** or **Scatter**. **Data** changes the
values: write one pair for each item, like `Plan 4; Build 9; Test 6`. A bar
with no number counts as 1. Up to 12 items. The drawing is made in the page, so
it stays sharp at any zoom, and a chart has no card number. Anything the shapes
do not cover can still come in as a picture card.

The object bar sits above the pen bar and the zoom. Each bubble shows a small
picture of one thing you can add: scrap paper, loose note, box, circle, small
card, card, large card and group. Copy and Paste sit at the end. Hover a bubble
to see its name and the size it starts at, such as `Loose box · 190 × 110`.
Click a bubble to add it to the middle of the board, or drag it to the
place you want. A card opens its editor. Copy and Paste work on the selected
boxes.

The board takes loose items too. **Insert → Add scrap paper** puts the smallest
item there: one short thought, three or four words, on one line. A scrap has a
torn edge and a dark rim, and it takes the box colour, so you can pick any
colour for it. Use a few scraps to hold a sentence before it becomes a loose
note. Select two or more scraps and press **Wrap**: they become one card with a
list, and each scrap is one item. Drop another scrap on that card and it joins
the list.

**Combine** works on any boxes. Select two or more, then click the Combine
bubble in the object bar, or use **Edit → Combine selected boxes**. One large
note holds the text of every box: each box gives a heading and its text, and a
list gives its title and its items. The note grows so all the text shows.

A list holds up to 60 rows, a document up to 600 lines and a note up to 20,000
characters. When a box is full, the app says so and keeps your work. It never
cuts a row away on save.

A note combined with a list stays a list. Each list keeps its title as a heading
above its items, and the note text follows below. The card keeps the same rules
as any list: it has a pin, and you can drop more scraps on it to add items. **Add a loose note**
puts a small text item on the board. **Add a loose box** and **Add a loose
circle** put a bare shape there. A loose item is not a card: it has no body, no
stage and no card number. Drag it where you want it, and give it a string like any other box.
Every box has a flow pin, loose items too, so a string can start on a scrap.
Hover it and click **Text** to change the words. Click **Card** when the item
has enough context; it becomes a card with that text as its title, and the
editor opens so you can add the body. A loose item with no string takes no part
in the card tree, because it is not a card yet.

A section shows its work in six views. **Board** draws cards. **List** draws a
row for each card. **Explorer** groups the rows by kind. **Sheet** draws a table
with sortable columns for name, kind, stage and string count; click a column
head to sort, and click it again to turn the sort around. **Pie** draws one
slice for each stage and one dot for each card, with the strings as spokes;
click a dot to open that card on the board. **Tree** shows the branches, their
reason and their score on a board, and the whole work on the Workbench. List
stays flat, in board order. Sheet has a Depth and a Parent column. The view and the sheet sort come back after a reload.

The app is guest-only by default: no account, no server call. A server copy is
optional. Save one setting in this browser to turn it on:
`localStorage.setItem('syncraft.sync', JSON.stringify({ url, token, boardId }))`.
With no setting there is no network call at all. With a setting, the app reads
`GET {url}/boards/{boardId}` on open (the answer holds the saved document and a
revision), and sends the whole document back 1.2 seconds after the last change
with `PUT` and `If-Match: <revision>`. A 409 or 412 answer means another copy
got there first: the app keeps the local copy and says so. The contract is in
`js/core/sync.js`. No server ships with this app.

The open view comes back after a reload: the app remembers the group you were
in.

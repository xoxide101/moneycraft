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
- The pen in the bottom left draws on the open board. The ink stays with the page
  and does not move with the ideas. **↶** removes the last stroke. **🗑** clears
  the board, and Undo brings it back. Press Esc to stop drawing.
- **Flow map**: turn on **⛓** and a pin shows on each card. Drag a pin to a
  card above it to tie a string. A card can hold more than one string, to more
  than one card. Click a string to pick its colour, its thickness (thread,
  string, yarn, rope) and its pin (round, red for important, blue for
  reference). The panel also has **Direction**: `One way →` or `Two way ↔`. A
  two-way string is thicker than a one-way string. A string meets a card at one of eight spots: the four corners and
  the four middle edges. A small number at each spot shows which string it is,
  and the panel shows the same number. While you drag a string, every card shows
  its eight spots and the string snaps to the nearest spot. Drag a number badge
  to move that end to another spot or to another card. Tie the same pair the
  other way and the two strings become one two-way string: it is drawn thicker,
  the panel shows **↔**, and the two flow numbers take a **<>** mark. **✂** cuts
  the picked string, or every string on the picked card.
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
- **File › Open a OneNote export…** reads the HTML export and makes one page
  for each file. The headings become notes.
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
- **⋯ → Load example work** shows a full sample: a reference, a document, a
  sketch, a link, an outline and a product note. It replaces the copy in this
  browser, so export first if you want to keep your work.
- Search the library by shelf, binder, folder or page name.
- Undo and redo with the **↶** and **↷** buttons in the top bar, or with Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. The buttons dim when there is nothing to undo or redo.
- Autosave in this browser. Export and open a JSON copy from the **⋯** menu.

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
    js/core/storage.js      the `syncraft-db` IndexedDB copy
    check-vendor.mjs        fails when the vendor prefix change is missing
    js/vendor/craft-editor.js  the shared Craft rich-text editor (MIT)

Notes and pages are stored in `localStorage` under `syncraft.v1`. Link rules and
their script use `syncraft.link-rules.v1`. Input plugins use
`syncraft.input-plugins.v1`. The same work goes to this app's own database,
`syncraft-db` in IndexedDB. The database name belongs to Syncraft alone, so
another app on the same web address cannot read or change it. On start the app
keeps the newer copy, so the work comes back when the localStorage copy is
cleared or full. There is no account and no upload. Export a copy before you
clear the browser data.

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
A group holds ideas only. Tags are labels for search, not a filter yet. A OneNote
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

The **⋯** menu on a board card moves it: pick a board under **Move under…**, or
pick **Make top board** to lift it out. Drag one board card onto another card
to nest it in one step. A board cannot go under itself or under its own
sub-boards, so the tree never makes a loop. A closed branch hides every board
under it, and the board count does not change.

The fold box, **+ sub** and **⋯** are buttons, so a keyboard can reach them
with Tab and press Enter or Space. A card opens the same way. The sub-board
count shows in List, Board, Explorer, Sheet, Pie and the Workbench tree. When
you delete a board that has sub-boards, the app asks: move them up one level,
or delete the whole branch. The Workbench tree nests a sub-board under its
parent board, the same as the holder.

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

The board takes loose items too. **Insert → Add a loose note** puts a small text
item on the board. **Add a loose box** and **Add a loose circle** put a bare
shape there. A loose item is not a card: it has no body, no stage and no card
number. Drag it where you want it, and give it a string like any other box.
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

# Syncraft — product spec

Status: concept v0.2, working prototype.
The words are provisional. The shape is the part to keep.

## 1. The problem

People keep thoughts in three shapes, and no tool holds all three well:

- **Plain text** (Notepad) is fast. It is flat. Nothing has a place.
- **Structured notes** (OneNote) give things a home. The page is still a line.
- **Mind maps** show connections. They do not hold the material.

Syncraft works on the move between these shapes. The board is not a display at
the end. The board is where the work happens.

The problem is strange because people do not organize thoughts in one way.
Some start with a list. Some start with a picture. Some start with a sentence.
The model must let all three grow without forcing one order.

## 2. The axes

| Axis | Question | Examples |
| --- | --- | --- |
| **Unit** | What is written? | thought, sentence, phrase, bullet, paragraph |
| **Form** | What is the work now? | Idea, Sketch, Outline, Group, Folder, Binder, Shelf, Library, Collection, Volume, Product |
| **Place** | Where do you work? | board, page, section |

A unit has no ID. A place has a location. A form has an ID and links.

A form is not a folder icon. It is the work at one grain. The same word names
the form and the state: "this is an Outline", "the work is at Outline".

## 3. One work, many forms

A work keeps one identity from Idea to Product. The form changes. The identity
does not.

- **Addition, not replacement.** Each form is more of the form below. Nothing is
  thrown away.
- **Compendium.** A form contains the form below. Open the Group and you see the
  outlines. Open the Outline and you see the sketch.
- **Compilation.** A Collection is the exception. It is a new work assembled from
  pieces of other works. Each piece keeps its source.
- **Exit ramps.** A work may stop at any form. A quick thought can stay an Idea.
  Only a finished work needs to reach Product.
- **One step at a time.** A work grows to the next form. It does not skip.
- **The move and the breath.** Each form has a move to reach it and a breath that
  tells the app how to behave. See [The moves and the breath](#14-the-moves-and-the-breath).

The early forms are fast and light. The middle forms are visual and spatial.
The late forms are structural and final. That is why one ladder can feel like
three kinds of work.

## 4. The form ladder

| # | Form | Made of | Adds | In this app |
| --- | --- | --- | --- | --- |
| 1 | **Idea** | one thought | the raw thought | note (built) |
| 2 | **Sketch** | the idea | a rough shape | not built |
| 3 | **Outline** | the sketch | headings and order | not built |
| 4 | **Group** | outlines | siblings under one name | Group from Wrap (built) |
| 5 | **Folder** | groups and pages | a place to keep them | page (partly) |
| 6 | **Binder** | folders | section tabs | not built |
| 7 | **Shelf** | binders | a row of binders | not built |
| 8 | **Library** | shelves | the whole body of work | not built |
| 9 | **Collection** | pieces chosen from the library | one purpose | not built |
| 10 | **Volume** | the collection | the bound work | not built |
| 11 | **Product** | the volume | release | not built |

The binder holds folders with tabs. That is the chosen order. A folder is a
group of pages. A shelf holds binders. A library holds shelves.

### What each form is not

- A Folder is not a later stage of an Outline. It is the same work in a larger
  form. The Outline is still inside it.
- A Library is not "more finished" than a Binder. It is larger.
- A Product is not a bigger Volume. It is the Volume released.
- A form is not a place. The board is a place. A Folder is a form.

## 5. Rules

1. **One identity.** A work has one ID from Idea to Product. The form is a level,
   not a new work.
2. **Grow by addition.** To move up, add the next form around the current one.
   Do not copy and replace.
3. **Open shows the form below.** Open a Group and its outlines appear. Open an
   Outline and its sketch appears.
4. **Parts keep their own identity.** A note inside a Group is still a note. It
   keeps its ID, text and links.
5. **A work can stop anywhere.** No form is mandatory.
6. **Collection starts a new work.** It selects pieces from the library. Pieces
   keep a link to their source. This is a compilation, not growth.
7. **Nothing is hidden.** The lower form is reachable from the higher form.

## 6. Links

- `part_of` — a part belongs to the form above it. One home.
- `relates_to` — any work to any work. Many links.
- `sourced_from` — a Collection piece points to the work it came from.
- **Form history** — the same ID at each earlier form. This replaces a
  "derived from" link for growth.

One home, many links. An outline does not absorb its sketch. It holds it.

## 7. The board is the process

- **Bench** — the work in play on the current board.
- **Add** — the only growth verb: add a note, a heading, a page, a tab.
- **Grow** — make the next form from what is on the bench.
- **Open** — go into the form below and work there.

Every board is a workbench. A page is a board. A Group opens as a board.
The same acts work at every form.

## 8. Grow and open in the prototype

The buttons say **Wrap** and **Back** today. The model word is **Grow**.

1. Select two or more notes on the current board.
2. Press **Wrap**.
3. Name the idea.
4. A Group card appears. The selected notes are its contents.
5. Double-click the Group, or press Enter, to open it.
6. **Esc** or **Back** returns to the board.

In the prototype, Wrap makes a new Group ID. The ideas keep their IDs. This is
a known gap with the one-identity rule. The fix is to move the work ID up to the
new form, not to make a new one.

## 9. The prototype today

- Two forms exist: **Idea** and **Group**.
- The card badge shows the form: Idea or Group. The words are still provisional.
- The library tree uses Shelf, Binder, Folder and Page as places. These are
  provisional. A page is a place, not a form.
- The left panel shows the whole page, not only the open view. Groups, their
  Ideas and loose Ideas stay in place when a Group opens. The open Group is lit;
  a caret collapses its children.
- **On this board**, **Loose ideas** and **Resting** are collapsible tree sections
  with tags and counts. Click the title to hide or show the items. The states are
  saved with the work.
- When the Inbox is active, the **On this board** row has **Back**. It returns to
  the last page. The Inbox is a board, so its outline replaces the page outline.
- Group and idea rows in the left outline show **Edit** and **Copy** flags on
  hover. Right-click gives the same actions, plus **Open group** for a group.
  Copy uses the box clipboard; a group brings its ideas. Paste with **Ctrl/Cmd+V**.
- A Group can attach to a note or to another Group. A note can attach to either
  one. Every attachment adds one indent step in the left panel. Cycles are
  dropped when the data loads.
- The layer rail shows all 11 layers. The page root is lit as Folder, an open
  Group as Group. It is display only.
- The 11 forms run across the top. Each opens a list for that form. Forms with
  no entries yet show a short message.
- The bottom bar groups the work: Shelves, Binders, Folders, Boards, Groups,
  Loose and Resting.
- An Idea can have a name. F2 names it. The card and the left panel show it.
- Every note has a title. If the title is empty, the first line of the text or
  HTML becomes the title. Titles stop at 128 characters in the data and on
  cards, lists and the outline.
- Every note has a sub category and information. The default sub category is
  **General**. Both fields travel with the item in export and import.
- The top bar, capture dialog and editor use the same 16-colour selector. The
  last button opens the Craft colour tool for any other colour. A custom colour
  is saved as a hex value. The colour sets the card, the sub category dot and
  the information edge.
- A capture starts with what it is: paste, a file, or the menu. The dialog asks
  its type, its form from Idea to Product, and an optional link to work that
  already exists. It is added to the board and selected.
- A pasted web link becomes a **Link** note. The app reads the URL and fills a
  title, sub category, colour and information. X, LinkedIn, Indeed, GitHub,
  YouTube and Reddit have built-in handling. The title stays editable before the
  note is added. A link card has **Open link** for the web address.
- **Insert → Link analyser rules…** opens a rules section. A rule matches by
  `contains`, `host` or `regex`. It can replace the title with a template
  (`{url}`, `{host}`, `{path}`, `{query}`, `{last}`, `{user}`) and set the type,
  form, sub category, colour and information. Rules run in order; the first match
  wins. With no rule, the built-in handling stays.
- A rule can be enabled, reordered or deleted. A URL can be tested before save.
- The optional script runs after the matched rule. Its arguments are `url`,
  `host`, `path`, `query`, `result` and `rule`. It returns an object of fields to
  change. A syntax error stops the save. A runtime error leaves the notes on the
  handled result and shows the error in the test preview.
- Link rules and the script are stored under `syncraft.link-rules.v1`. They apply
  to every link paste in this browser. They are not part of the work export.
- The first run adds link rules for X, Twitter, LinkedIn, GitHub, YouTube,
  Reddit and Indeed. They set the sub category, colour, type and form. The
  built-in title handling stays. A user can edit or delete every default rule.
- **Insert → Input plugins…** opens the input plugins. A plugin matches a file
  extension, a MIME type, a clipboard kind (`text`, `html`, `image`) or any
  input. It can set the title, type, form, sub category, colour and information.
  Plugins run in order; the first match wins.
- Default plugins cover Markdown, JSON, HTML, CSV, plain text, images, PDFs and
  clipboard text or HTML. The Markdown plugin takes the first `#` heading. The
  JSON plugin reads `title`, `name` and `description`. The HTML plugin reads the
  page title and description.
- A plugin script has `name`, `mime`, `size`, `kind`, `text`, `html`, `image`,
  `plain`, `result` and `json`. It returns fields to change. A syntax error stops
  the save. A runtime error leaves the base result and shows the error in Test.
- Input plugins are stored under `syncraft.input-plugins.v1`. They are not part
  of the work export.
- A captured item is filed by form. Its form view lists it, and the card opens
  it on the board. **Open linked item** reaches the board, group, idea, folder,
  binder or shelf in the link. **Edit details** changes the type, form and link.
- A note opens in the rich editor. It keeps headings, fonts, lists, links,
  pictures, tables and colours as HTML, and a plain-text copy for search and
  cards. The editor is the shared Craft editor (`js/vendor/craft-editor.js`).
- Rest marks a work with a time. It dims on the board and in the outline and
  also lists under Resting. It does not leave its place. Click it to resume.
- A note takes up to 8 tags. A tag is 24 characters at most. The card shows the
  first three, then the number left. Search reads the tags.
- Ink is a freehand stroke on the open board. A page keeps its own ink. A stroke
  has a colour, a width and its points. The pen, the last-stroke undo and the
  clear button sit in the bottom left. Esc leaves the pen.
- A flow link ties one card to the card above it: the child has one parent, and a
  parent has many children. The map numbers the tied work like an outline: 1, 1a,
  1b, then 1a1 under 1a. The order follows the place on the board: higher first,
  then to the left. A loose card takes no number.   A link stays on its own board
  and cannot make a loop. The string follows its card while the card moves. The
  string is saved with the page.
- Insert › Attach a document reads Markdown, text, CSV, JSON, HTML, Word,
  PowerPoint, OpenDocument and Excel sheets, SYLK, DIF, EPUB, MHTML, FB2, RTF,
  mail, a contact card, a calendar and a comic book zip. Its words become the
  lines of one document card. A slide show gives a line for each slide, and a
  sheet gives a line for each row. A picture inside a Word, PowerPoint or
  OpenDocument file comes along as a file line at its place in the words: after
  the line it sits with, or after the slide that holds it. A page of a comic
  book goes at the end of the card. Up to 8 pictures, each under 400 KB. A
  picture from an EPUB or an old binary file does not come along.
- The tool bar ends with a meter for the browser store. It shows the share that
  the save fills, green under 80%, amber from 80% and red from 93%. A click
  opens `Room in this browser`: the biggest pages with their size. There is no
  server and no database, so this store is the only room the work has.
- File › Open a OneNote export reads an HTML export. Each file becomes a page
  in the OneNote notebook, and each heading becomes a note. A `.one` notebook
  file is not read.
- File › Open a Trillium export reads the HTML zip of one Trillium book. It
  reads `!!!meta.json` for the tree, and one HTML file for the words of each
  note. The book becomes one page in the Trillium notebook. A note with
  children is a group, and its children keep the Trillium order. A note with
  words is a card or, when long, a document card. A card keeps the Trillium
  note id, its path and its place, and Properties shows them. File › Send this
  page to Trillium writes the tree back as a zip with the same ids and order.
  A picture travels both ways. In a document card it is a file line at its
  place in the words; on a short card with one picture it is the card picture.
  A picture over 500 KB stays behind. A document card leaves with the label
  `syncraftKind=doc` and comes back as a document card. When the page of the
  book is already here, the import asks: update that page, or make a new one.
  An update matches cards by note id and part number, keeps every card where
  it is, and changes only the cards with a tick. Each part of a split note has
  its own mark, so a part that did not change reads `Same words`. A card
  changed on the board starts unticked, also in the same session as the
  import. A code note, a note
  over 600 lines and a group over 20,000 letters keep their whole file on a
  file line (or a group file), and the export writes that file back as it
  was. A note longer than one document card becomes a group of parts
  (`split`, `part`), and the export joins them into one note. The files of a
  note come along as file lines or card files. Each HTML block is read once; a
  `<br>` is a new line; `<pre>` is code; a paragraph that starts like
  Markdown keeps a zero-width space in front, so it stays a paragraph. The
  import message gives how full the browser storage is. A link from one note
  to another, and a relation, become a string between the two cards; the
  export writes each string back. A web or mail link keeps its address and
  opens from the card. A Trillium theme and a site icon do not travel.
- A document holds up to 600 lines. The board draws the first 80; the
  `Show N more lines` button draws the rest. Only the screen changes.
  One undo step takes a whole import out.
- A Group looks like a stack with a tab. Wrapped Ideas fly into it.
- Every box has eight resize handles. A selected box also has a Size panel
  for an exact width and height. The limits are 130–900 wide and 70–700 high.
- A box cannot shrink below the size that holds its content. The height grows
  when a narrower width makes the text wrap. Every box fits its content when the
  board opens, and the fitted size is saved.
- The open view is saved with the work. A reload opens the same group.
- Data lives in a small SQL database in this browser. SQLite runs in the page,
  and the database file sits in IndexedDB. The rows are `binders`, `notebooks`,
  `sections`, `pages`, `inbox` and `meta`, and each row holds the JSON of its
  part. One page is written on its own. So the work is not held to the 5 million
  letters of `localStorage`, and the browser gives the app the room it gives a
  web site (about 10 GB here).
- The UI marks (zoom, folds, the open board) stay in `localStorage` under
  `syncraft.ui.v1`. Link rules use `syncraft.link-rules.v1`.
- A browser that cannot run the WebAssembly file keeps the old `syncraft.v1`
  copy in `localStorage`. The first start with the database moves that copy in,
  checks the move, and drops it. The old `syncraft-db` copy is read once and
  then cleared.
- The tool bar meter shows the room the browser gives and the room the work
  takes. A click lists the biggest pages, from one SQL query.

## 10. Data

The target record has one work and a form. The prototype uses one array of items
and a `parentId` link.

```json
{
  "id": "w-1",
  "form": "group",
  "title": "Cork supply",
  "parts": ["n-1", "n-2"],
  "source": null
}
```

```json
{
  "id": "n-1",
  "form": "idea",
  "text": "Ask the shop about cork samples",
  "part_of": "w-1"
}
```

A Collection piece adds `sourced_from`:

```json
{ "id": "n-9", "form": "idea", "part_of": "c-1", "sourced_from": "w-4" }
```

## 11. Interaction in the prototype

| Input | Result |
| --- | --- |
| Home, File, Edit, View, Insert, Format, Help | open a menu of commands |
| `Ctrl/Cmd+K`, magnifier | search all work by section and group |
| `N`, double-click the board | new idea |
| Click | select one box |
| Shift or Ctrl + click | add or remove a box in the selection |
| Drag on empty board space | select every box the rectangle touches |
| Drag a selected box | move every selected box together |
| Drag selected boxes to a page row | move the boxes to that page |
| `Ctrl/Cmd+C`, `Ctrl/Cmd+V` | copy and paste the selected boxes |
| `W` | wrap the selected ideas into a Group |
| Double-click a Group, Enter | open it |
| Right-click a Group | Edit group or Go to group |
| `Esc`, Back | leave the Group |
| `F2` | rename the selected Group |
| `Delete` | delete the selected items |
| `Ctrl/Cmd+Z` | undo the last edit |
| `Ctrl/Cmd+A` | select all boxes on the board |
| `Ctrl/Cmd+K` | search all work |
| Drag a note or a selected group to a page row | file the boxes there |
| Wheel, Space + drag | zoom and pan |

## 12. Not in this version

- Forms 2, 3, 5 to 11: Sketch, Outline, Folder, Binder, Shelf, Library,
  Collection, Volume, Product.
- One work ID across forms.
- Ink, pictures, files and long document pages.
- Full-text search inside notes.
- A file format on disk.
- Sharing, sync, accounts and a server.
- Tags and a link view for `relates_to`.

## 13. Follow-ups

- Move the work ID up at Wrap, so identity survives the growth.
- Show the form on the card badge: "Group", "Outline".
- Add a form picker for the selected work, with an exit at every form.
- Make Open show the form below, not only a Group's notes.
- Add Sketch and Outline as real forms with headings and shape.
- Add Folder and Binder to the library.
- Build a Collection from library pieces, with source links.
- Bind a Volume and mark it shipped as a Product.
- A map view for `relates_to` links.
- Import from Notepad or Markdown; export one work.
- A file-per-page format for OneDrive, Dropbox or git.
- A marquee selection and group drag.
- Named history steps: "grew a Group of 4 notes".
- Print or PDF of one work.
- Performance with 1,000 notes on a page.
- Idea titles: give the parts of a work their first names.
- A Sort view that suggests groups for the selected notes.
- A Rest state with a review date and a gentle return.
- A compare view: hold two works side by side.
- A link view for `relates_to`.
- A cut step for a Collection: keep or drop each piece.
- A feedback inlet: Listen turns a reply into a new Idea.
- A silhouette for each form, starting with the Group stack.
- A growth motion: notes slide in, the stack thickens.
- A size band for each form, so the grain is clear at a glance.

## 14. The moves and the breath

The form says what the work is. The move says what to do next. The breath says
how the app should behave while you do it.

| # | Move | Breath | Form | What the app should do | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Notice | open | Idea | Capture in one keystroke. No questions. | built |
| 2 | Play | open | Sketch | Stay out of the way. No structure, no judging. | partly |
| 3 | Name | close | Outline | Help name the parts. That is the first structure. | partly |
| 4 | Sort | close | Group | Suggest what belongs together. | gap |
| 5 | Gather | open | Folder | Pull in related pages, clips and sources. | gap |
| 6 | Rest | pause | any | Let it sit. Bring it back: "you have not looked at this in 2 weeks." | partly |
| 7 | See | close | Binder | Show the whole thing at once, so the shape clicks. | partly |
| 8 | Test | close | Shelf | Hold it next to the others: gaps, contradictions, weak spots. | gap |
| 9 | Link | open | Library | Show connections to everything else you know. | gap |
| 10 | Choose | close | Collection | Help cut: what serves this purpose, what does not. | gap |
| 11 | Shape | close | Volume | Make it clear for someone who is not you. | gap |
| 12 | Share | open | Product | Release it. | partly |
| ↺ | Listen | open | new Idea | Feedback comes back in as new Ideas. | gap |

The column is **Move**, not Thought. Thought is already the smallest unit of
text in this model. Do not use one word for two things.

### The breath

- **Open** means widen. Add and explore. The app steps back.
- **Close** means narrow. Name, sort, choose, shape. The app helps decide.
- **Pause** means wait. The work rests and comes back later.

Rest is not a form. It is a state on any form. A work at Rest keeps its form.

### The loop

Listen closes the loop. Feedback becomes a new Idea. That Idea can link back to
the Library. The ladder is a loop, not a line.

A new Idea from Listen starts a new work. It is not the same work as the Product.

### Status in the prototype

- **Built:** Notice, and the board that Play needs.
- **Partly:** Name (an Idea or a Group can have a name; an Outline cannot), Rest
  (pause the work and resume it; no reminder yet), See (open a Group and fit it),
  Share (JSON export only).
- **Gap:** Sort, Gather, Test, Link, Choose, Shape, Listen.

The prototype has no Sort view yet. It does not compare works, link works, cut a
Collection or publish a Product.

## 15. Shape and size

Form must be visible before it is read. The eye should know the grain before the
badge is read.

- **Shape** says what it is.
- **Size** says how much it holds.
- **Position** says where it lives.
- **Motion** says how it grew.

| Form | Shape | Size | What the size says |
| --- | --- | --- | --- |
| Idea | square card | 1u | one thought |
| Sketch | rough-edged card | 1.2u | one thought, first pass |
| Outline | lined card with heading bars | 1.4u | parts under headings |
| Group | stack with a band | 1.7u | a bundle of ideas |
| Folder | tabbed frame | 2.1u | a place for groups |
| Binder | spine with tabs | 2.5u | a place for folders |
| Shelf | rail with binders | 3u, a row | a place for binders |
| Library | wall or grid | the stage | all places |
| Collection | tray of chosen pieces | variable | pieces from many works |
| Volume | closed book with a spine | 1u of its base | one finished work |
| Product | package | 1.1u of its base | one release |

`u` is the width of one idea card. At 100% zoom, 1u is about 180 px.

Shape is not decoration. It is the state made visible.

### The concept of size

Size is relative. It does not say how important a thing is. It says the grain:
how much a form holds, and how far it sits from one thought.

- **Grain grows in steps of about 1.2 to 1.3.** Two neighbouring forms are
  always different enough to tell apart at one zoom.
- **The count changes the fill, not the width.** More ideas make the stack
  thicker. They do not make the card wider.
- **Finish does not add size.** Collection, Volume and Product are read by shape.
  They are not larger than the form they finish. A book is not bigger than a
  group. It is closed.
- **The numbers are targets.** The layout below is a proposal, not a law.

#### Size bands at 100%

| Form | Width | Height | Shows |
| --- | --- | --- | --- |
| Idea | 180 | 180 | the text |
| Sketch | 200 | 210 | rough edges |
| Outline | 240 | 280 | headings and lines |
| Group | 300 | 210 | title, count, stack edges |
| Folder | 380 | 300 | tab, group packets |
| Binder | 320 | 450 | spine and folder tabs |
| Shelf | the stage | 160 | a row of binders |
| Library | the stage | the stage | a grid of shelves |

The board zooms from 10% to 200%. Zoom changes the camera, not the size band.

#### How the sizes lay out

1. **One grain on the stage.** The stage shows one form and its parts. It does
   not show the whole ladder at once. **The shelf is the exception:** it shows
   many forms at different sizes.
2. **The parent is a frame or a crumb.** When a Group is open, its frame becomes
   the stage. It is not drawn as a card around the board.
3. **Two grains are enough.** The parent can show through the breadcrumb or a
   frame. A third grain will not fit and is not needed.
4. **Padding grows with the form.** 16 px inside a Group, 24 inside a Folder,
   32 inside a Binder. The parts keep the same size at every level.
5. **Labels shrink less than frames.** Text stays at 11 px or more. Below 40%
   zoom, hide the label and keep the shape.
6. **A closed Group shows a hint.** Up to three stack edges and the count. More
   ideas add thickness, up to eight edges.

#### Three layouts

A closed Group is a packet. It stays one card wide.

    ┌──────────────────┐
    │ Group        3   │
    │ ▤ ▤ ▤            │
    └──────────────────┘

An open Group is the board. The packet becomes the stage. The ideas keep their
places.

    Group / How it works              ← breadcrumb
    ┌──────┐   ┌──────┐   ┌──────┐
    │ idea │   │ idea │   │ idea │
    └──────┘   └──────┘   └──────┘

A Folder is a frame with a tab. It holds group packets. Whether it aligns them
in a grid or keeps free places is still open.

### The shelf

The shelf is the home. It is where thought is seen as objects of different
sizes, side by side.

- A piece of paper, a folder, a binder and a set of encyclopedias can sit on the
  same shelf.
- Size shows how far a work has grown. The shelf shows the whole range at once.
- The shelf is ordered: papers, groups, folders, binders, sets. New work enters
  at the paper end.
- The desk holds one work. The shelf holds the library.
- A Collection may be a set of Volumes in a slipcase. A Product may be the
  published set. Both are read by shape, not by a larger size.

    shelf:  ▭ paper   ▭▭ group   ▤ folder   ▥ binder   ▦▦▦ set of volumes

This is the view that shows thought becoming form. The board shows one work.
The shelf shows the growth.

**Two readings.** The ladder names Shelf as form 7, a row of binders. The shelf
in this image holds mixed forms. Either Shelf is a place and the ladder has 10
forms, or the ladder stays and “the shelf” names the overview view. The second
keeps the layers. This is open.

### Rules

1. **No two forms share a silhouette.** A different colour, badge or label is not
   enough. An idea must not look like a group.
2. **Zoom moves the camera, not the form.** An item does not become a Group
   because you zoom out. Only Grow changes the form.
3. **Size follows the form, not the count.** A Group with 20 ideas and a Group
   with 2 ideas stay in the same size band. The count changes the fill: the stack
   gets thicker, not wider.
4. **A form shows a hint of what it holds.** Stack edges, a tab count, a spine
   label. The outside tells you something about the inside.
5. **The silhouette holds at every zoom.** A Group at 40% still reads as a stack.
6. **Growth is motion.** Ideas slide into a Group. The stack grows. Open reverses
   the motion. The change of form should be seen, not just redrawn.
7. **Nothing collapses on its own.** Opening a Group lights its row; it does not
   replace the outline. Rest keeps a work in place. A caret is the only collapse.

### In the prototype

Ideas and Groups use the same sticky card. Only the border, colour and badge
differ. The flow of thought into form is not visible yet.

The first shape step is built: a Group has a stack and a tab, and the ideas fly
into it on Wrap. After that, Folder and Binder get their own silhouettes.

## 16. Navigating the layers

The layers are not only sizes. They are the spine of the app. Each layer answers
four questions:

1. What holds it?
2. What does it hold?
3. What can you do here?
4. How did you get here?

A **layer** is one form in the ladder. A **level** is where you are: a layer, a
work and a place. The words are close. Keep them apart.

### What a layer carries

A layer is not only a size. It carries:

- **Containment:** what holds it, and what it holds.
- **Identity:** the same work at a larger form.
- **Context:** the breadcrumb and the frame.
- **History:** how the work got here.
- **Density:** how many parts fit.
- **Permission:** what you can do at this layer.

That is why one layer cannot be replaced by one size.

### Four movements

| Movement | Axis | Gesture | Today |
| --- | --- | --- | --- |
| **Depth** | up and down the ladder | open, Back | built |
| **Breadth** | across the shelf | the library, the next work | partly |
| **Time** | the breath | pause, rest, resume | missing |
| **Camera** | zoom and pan | wheel, drag | built |

- **Depth** changes the layer. It is the only movement that changes the form you
  see.
- **Breadth** keeps the layer. You move between works.
- **Time** keeps the layer and the place. The work waits, then comes back.
- **Camera** changes only the view.

No movement should take another's gesture. Zoom must not open a work. Opening
must not throw the work to a new place.

### The layer rail

A vertical strip can show the ladder from Idea at the top to Product at the
bottom. The current layer is lit. Click a layer to see the work at that layer.

    Idea
    Sketch
    Outline
    Group       ● you are here
    Folder
    Binder
    Shelf
    Library
    Collection
    Volume
    Product

The rail is not a progress bar. A work can stop at any layer. The rail shows
where the work sits, not how far it must go.

A click shows the work at that layer. Idea, Sketch and Outline open the form
view. Group, Folder, Binder and Shelf open their list, and Library opens the
workbench. Collection, Volume and Product have no list yet, and say so.

A click does not grow the work. It moves the view down into a layer that already
holds the work. Layers above the current form are not available; the work has
not grown there yet.

In this version the rail is display only. It lights the current layer. It does
not navigate.

### The shelf is a cross-section

The shelf view shows works of many layers side by side. It is the horizontal
cut. The ladder is the vertical cut. They are two views of one construct.

This keeps the layers for containment, identity, context, history, density and
permission. The shelf does not replace them.

On the left, the page outline is stable. Opening a layer lights it. It does not
collapse the outline.

The library closes with the small **‹** in the search row. It opens with the
**›** at the left edge. **Sections** has **Collapse all** and **Expand all** for
every shelf, binder and folder. **Groups** has a second pair for every group.
The buttons hide while you search.

### The top forms

The 11 forms run across the top, from Idea to Product. A form opens a large view
with the entries that belong to it for now. A form with no entries says so. The
layer rail lights the form.

### The bottom categories

The bottom bar groups the work: Workbench, Shelves, Binders, Folders, Boards,
Groups, Loose, then Resting. Boards includes the Inbox. These are the places and
views from the library.

**Workbench** sits at the far left. It shows all 11 forms in one view, with the
entry count and status of each form. Open a form from its card.

The board is the base view; **Back to board** returns to it. While you work on a
board, Boards is lit, because a board belongs to Boards.

The forms and the categories scroll when they do not fit. Use the **<** and **>**
buttons at the ends. The bars do not show a scrollbar. They never collapse.

## 17. Open questions

1. Is **Group** the right word, or is **Idea** the group and Group the contents?
2. Does a Binder hold folders or pages? The ladder says folders. Confirm.
3. Can a work stand at two forms at once, for example a Group that is also an Outline?
4. Is **Collection** a form of one work, or always a new work from many?
5. Does the growth keep the old form visible beside the new one, or only inside
   it?
6. Does Rest change the breath, the form, or only a review date?
7. Can one move serve two forms, such as Name at both Sketch and Outline?
8. Is 1u fixed at 180 px, or a share of the stage?
9. Does a Folder align its parts in a grid, or keep free places?
10. At what zoom should labels hide? 40% is a first guess.
11. Does size stop at Library? The finish forms say yes.
12. Should the camera zoom show the forms around a work, or keep one form on
    screen?
13. Is Shelf a place, not a form? The shelf holds paper, folders, binders and
    sets, so it cannot be one size on the ladder.
14. If Shelf is a place, is Library a place too?
15. Is a Collection a set of Volumes (an encyclopedia), or the material for one
    Volume? The ladder says the second. The shelf image says the first.
16. Does the layer rail help you hold your place, or does it add noise?
17. Can a click on a higher layer grow the work, or only view a lower layer?
18. How do you move across the shelf without losing the board you are on?
19. Should a resting work dim on the board, or leave it until it is resumed?
20. Does Rest need a reminder date, or only a state?
21. Should Inbox have a tab of its own, or stay in the left panel?
22. Do the top forms and the bottom categories stay separate, or should a form
    light its category?

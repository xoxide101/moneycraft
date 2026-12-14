# Work map: the review fixes and the string rule

This page is the record of the work on the review of builds 69 to 71. It shows
what changed, where it lives, and how it was checked.

## 1. The six fixes (build 70)

```mermaid
flowchart LR
  R["Review of build 69<br/>14 points"] --> P1["1. Card window on a short screen"]
  R --> P2["2. Two-way string: level numbers"]
  R --> P3["3. Combine keeps a string on a list row"]
  R --> P4["4. A move asks before it cuts strings"]
  R --> P5["5. A loop string is kept, with ↺"]
  R --> P6["6. A link never replaces another card's link"]
  P1 --> C["Build 70 live"]
  P2 --> C
  P3 --> C
  P4 --> C
  P5 --> C
  P6 --> C
```

| No | Fix | Where | How I checked it |
| --- | --- | --- | --- |
| 1 | The tool bar keeps its height on a window 880 px high or less; the window scrolls | `app.css`, `@media (max-height: 880px)` | Chromium at 1024 × 768: bar 142 px (was 10), one scroll to Save |
| 2 | A two-way pair sits at one level, and joins a parent that one end has | `js/strings.js`, `flowMap()` | Numbers 1 and 2, and 1 / 1a / 1b for a pair with a parent |
| 3 | Combine moves a string to the new list and keeps its row | `js/app.js`, `mergeNotes()` | A string stayed on row `i1`, and one line was drawn |
| 4 | A move asks first, and says how many strings go | `js/app.js`, `fileNotes()` | Drag to a page row: "This move cuts 2 strings…", then "2 strings cut" |
| 5 | A string that closes a loop is kept, marked `↺`, and left out of the numbers | `js/model.js` `markLinkLoops()`, `js/app.js` `drawFlowLines()` | Three cards in a loop: 3 strings, 1 `↺`, chain 1 / 1a / 1a1 |
| 6 | A card that already links elsewhere keeps its link; the saved message says so | `js/app.js`, `applyEditorDetails()` | Toast: "Note saved. Trestle table 2.4 m keeps its own link." |

## 2. The string rule (build 71)

```mermaid
flowchart TD
  A["Old rule<br/>the card you click went above"] --> B["New rule<br/>the card you start from goes above"]
  B --> C["Right-click a card: Add string from this card"]
  C --> D["click the card that hangs under it"]
  D --> E["start card takes 1<br/>other card takes 1a"]
  B --> F["A drag from one card to another does the same"]
  B --> G["A string that would go back up is refused,<br/>and the message names the card"]
```

| Point | Before | After |
| --- | --- | --- |
| Start card | went under | sits on top, number 1 |
| Clicked card | took number 1 | takes 1a |
| Saved row | `from` = start card | `from` = the card that hangs |
| Strings already saved | — | keep their old direction |

## 3. The same rule in the code

```mermaid
flowchart LR
  T["tieString(source, other)"] --> S["swap at the top:<br/>from = other, to = source"]
  S --> L["page.links row"]
  L --> M["cleanLinks() + markLinkLoops()"]
  M --> F["flowMap()"]
  F --> N["numbers on the board, in the tree,<br/>in the list and in the map document"]
```

One place makes a string (`tieString`), one place cleans it (`js/model.js`), and
one place numbers it (`flowMap`). A change to the rule therefore shows in every
view, and no view keeps its own copy.

## 4. Checks and release

- `npm test`: 34 of 34 pass, including 3 new tests for the two-way numbers and
  the kept loop.
- `node check-vendor.mjs`: pass.
- Build 70: revision 70, `app.js?v=193`, `app.css?v=178`.
- Build 71: revision 71, `app.js?v=194`.
- Both builds are live at <https://xoxide101.github.io/syncraft/>.

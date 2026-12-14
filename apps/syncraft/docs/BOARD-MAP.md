# Board map: ideas and the strings that join them

This page shows how Syncraft draws the ideas of a board and the strings between
them, on the screen and in the saved work. The example is the sample board
**Brainstorm room**.

## 1. What the screen shows

- A **card** is one idea. It has a title, a text and a colour.
- A **string** joins two cards. Each end holds a pin, and the pin shows the spot
  where the string meets the card.
- The **numbers** (`1`, `1a`, `1b`, `1a1`) say where a card sits in a chain. The
  top card of a chain takes `1`. A string that closes a loop takes no number and
  draws a small `↺`.
- A pair joined both ways becomes one **two-way** string. It is thicker and shows
  `<>` in the numbers. The two cards sit at the same level.

```mermaid
flowchart TD
  Start["Card A<br/>the card you start from"] -->|"Add string from this card"| Other["Card B"]
  Other -.->|"saved as from = B, to = A"| Start
  Start --> Num1["takes 1"]
  Other --> Num2["takes 1a"]
```

The card you start from sits on top. A drag from A to B follows the same rule.

## 2. What the saved work holds

The board keeps two lists, and nothing else:

| List | Each row | Fields that matter |
| --- | --- | --- |
| `page.notes` | one card | `id`, `title`, `text`, `kind` (`note`, `list`, `doc`), `x`, `y`, `w`, `h`, `parentId` |
| `page.links` | one string | `id`, `no`, `from`, `to`, `two`, `loop`, `color`, `weight`, `pin`, `fromAnchor`, `toAnchor` |

A string is stored downward: `from` is the card that hangs, `to` is the card
above it. An anchor ties the end of a string to one line, not to the whole card:
`item:<id>:left` for a list row, `sec:<id>:right` for a document line,
`hl:<id>:left` for a highlighted phrase.

```mermaid
flowchart LR
  L["page.links row<br/>from, to, two, loop, anchors"] --> N1["card above (to)"]
  L --> N2["card that hangs (from)"]
  N2 --> A1["item:… / sec:… / hl:… in a list or a document"]
  L --> F["flowMap() in js/strings.js"]
  F --> NUM["number 1, 1a, 1b"]
  F --> SKIP["two-way: level<br/>loop: no number, ↺"]
```

## 3. The sample board, as the app numbers it

These numbers come from `flowMap()` on the sample data, not from a drawing by
hand:

```mermaid
flowchart TD
  A["1 · The look and the feel"] --> A1["1a · Hot drink bar"]
  A --> A2["1b · Warm-up playlist"]
  B["2 · Where the money goes"] --> B1["2a · Price points £8 / £14 / £22"]
  C["3 · Stall layout sketch"] --> C1["3a · Hand-cut sign"]
  D["4 · Cork lantern shade"] --> D1["4a · Materials to test"]
  E["5 · Cork keyrings"]
  F["6 · Warm light, cold night"] --> F1["6a · Compostable cups"]
  G["7 · Rain cover"] --> G1["7a · Wind on the quay"]
  D -. "two-way, level" .- E
```

7 chains hold 12 cards. 27 cards carry no string, so they take no number: the
two documents, the lists, the charts, the excerpts and most idea cards.

## 4. Every string on the sample board

| No | From (hangs) | To (above) | Holds | Kind |
| --- | --- | --- | --- | --- |
| 1 | Winter market brief | Idea shortlist | line `sec:ws-b4` | string |
| 2 | Winter market brief | Where the money goes | line `sec:ws-b10` | thread |
| 3 | Winter market brief | The look and the feel | line `sec:ws-b2` | yarn |
| 4 | Stall run sheet | Volunteer rota | line `sec:ws-r5` | string |
| 5 | Stall run sheet | Footfall by hour | line `sec:ws-r4` | thread |
| 6 | Idea shortlist | Cork lantern shade | row `item:ws-li1` | string |
| 7 | Idea shortlist | Hot drink bar | row `item:ws-li2` | yarn |
| 8 | Materials to test | Cork lantern shade | row `item:ws-lm2` | thread |
| 9 | Cork lantern shade | Cork keyrings | — | rope, two-way |
| 10 | Winter market brief | Wind on the quay | line `sec:ws-b9` | thread |
| 11 | Stall run sheet | Card reader signal | line `sec:ws-r9` | string |
| 12 | Price points | Where the money goes | — | yarn |
| 13 | Rain cover | Wind on the quay | — | string |
| 14 | Hand-cut sign | Stall layout sketch | — | string |
| 15 | Hot drink bar | The look and the feel | — | thread |
| 16 | Compostable cups | Warm light, cold night | — | string |
| 17 | Warm-up playlist | The look and the feel | — | thread |

## 5. Where the same ideas show up

| View | What it shows | Where it lives |
| --- | --- | --- |
| Board | cards, strings, pins, numbers, `↺` | `renderBoard()`, `drawFlowLines()` in `js/app.js` |
| List | the cards of the board in a list | `renderList()` in `js/app.js` |
| Tree | cards as a tree from the strings, the stages and the titles | `inferTree()` in `js/app.js` |
| Sheet | one row per card, with Depth and Parent | `js/app.js` |
| Pie | one slice per stage, spokes for strings | `js/app.js` |
| Map document | the chains as a document card | `makeBoardMapDoc()` in `js/app.js` |

The numbers are made in one place, `flowMap()` in `js/strings.js`. The saved
strings are cleaned in `cleanLinks()` and `markLinkLoops()` in `js/model.js`. So
every view reads the same numbers, and a change to the rule shows in all of them.

## 6. Make the map inside the app

**File → Map this board as a document** (or **Insert**) makes a new document card
on the board. The card holds:

- a heading with the board name, and the date,
- one heading for each chain, with its number,
- one indented line for each card under it,
- the two-way pairs, the loops, and the cards with no string.

The card is a picture of the board at that moment. It does not change the cards
or the strings. Make it again after a change, and delete the old one.

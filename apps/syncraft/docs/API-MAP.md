# API and AI links: what a tool can read and change

Syncraft has no account and no AI inside it. Another tool, a script or an AI
agent works with the board through four small doors: two to read, one to change,
and one optional server.

## 1. The doors

```mermaid
flowchart LR
  AI["An AI agent or a script"] --> R1["window.__SYNCRAFT__.getState()<br/>the whole board as JSON"]
  AI --> R2["index.html?export=state<br/>the same JSON as a plain page"]
  AI --> R3["menu: Copy agent snapshot<br/>the same JSON on the clipboard"]
  AI --> W1["window.__SYNCRAFT__.dispatch(action)<br/>one change, or a batch"]
  W1 --> B["the board<br/>cards, strings, ink"]
  R1 --> B
  AI -.->|"off until a url is set"| S["the sync server<br/>GET / PUT"]
  S -.-> B
  P["the clip-art picker"] --> C["the clip-art server<br/>/api/info, /api/items, /api/categories"]
```

A read never changes the board. A change goes through one function, and that
function saves the work and redraws the board itself.

## 2. The snapshot

`getState()`, `?export=state` and the menu item all return the same object:

| Part | What it holds |
| --- | --- |
| `format`, `version`, `build`, `savedAt` | which app, which build, when it was saved |
| `view` | the board, the page id, the zoom, the simple view, the string depth, the filters |
| `counts` | cards, ideas, groups, loose items, strings, pins, ink |
| `board` | the id and the name of the board |
| `cards` | one row for each card: id, kind, title, text, stage, colour, place, size, number, tags, to-dos |
| `links` | one row for each string: id, no, from, to, two, colour, weight, pin |
| `tags`, `keywords` | the tags and the words of the board, with counts |
| `inferredTree` | the tree the app proposes, with a reason and a confidence for each branch |
| `overrides` | the hand-made choices: the tree rules and the view |

`getInferredTree()` returns only the tree rows.

## 3. The changes

`dispatch(action)` makes one change and answers `{ ok: true, … }` or
`{ ok: false, error }`. A list of actions makes a batch: one save, one redraw,
and one result for each action.

| Type | Needs | Makes |
| --- | --- | --- |
| `addCard` | text; title, size, colour are optional | a new card, placed on a free spot |
| `moveCard` | `id`, `x`, `y` | a new place for one card |
| `setCard` | `id`; title, text, tags or colour | a change to one card |
| `deleteCard` | `id` | one card gone |
| `openBoard` | `id` (a page id) | that board open |
| `openSection` | a section name | that part of the library open |
| `undo` | — | one step back |
| `redo` | — | one step forward |

```js
window.__SYNCRAFT__.dispatch([
  { type: 'addCard', text: 'Test the sign at home', title: 'Sign test', color: 'yellow' },
  { type: 'moveCard', id: 'ws-i10', x: 1200, y: 1420 },
]);
```

## 4. The optional server

There is no server in this app. The copy on a server stays off until this browser
holds a setting:

```js
localStorage.setItem('syncraft.sync', JSON.stringify({
  url: 'https://example.com/api/syncraft',
  token: '<session token>',
  boardId: 'main',
}));
```

```mermaid
sequenceDiagram
  participant App
  participant Server
  App->>Server: GET /boards/{id}
  Server-->>App: 200 { board, revision } or 404 for a new board
  App->>Server: PUT /boards/{id} with If-Match: revision
  Server-->>App: 200 { revision } or 409 / 412 when another copy came first
```

The server needs no knowledge of cards, strings or views: it stores one document
for each board, and the app sends the whole document.

## 5. The copies in the browser

```mermaid
flowchart TD
  S["save"] --> Q["SQLite in the page · sql-wasm.js"]
  Q --> R["IndexedDB · syncraft-sql · work.db"]
  S --> L["localStorage · syncraft.ui.v1 · the small UI marks"]
  R --> W["the work on start"]
  L --> W
  O["old copy · localStorage syncraft.v1"] -.->|"moved in once"| W
```

Every key starts with `syncraft.`, so the work of this app never mixes with
another app on the same web address.

## 6. Where it lives

| Part | File |
| --- | --- |
| the snapshot, the changes, `?export=state` | `js/app.js` · `agentSnapshot()`, `agentDispatch()`, `AGENT_VERSION` |
| the two copies | `js/core/storage.js` |
| the optional server | `js/core/sync.js` |
| the clip-art calls | `js/vendor/clipart-picker.js` |
| the board itself | `js/model.js` · `normalize()`, `cleanLinks()`, `markLinkLoops()` |
| the numbers and the tree | `js/strings.js` · `flowMap()`, and `inferTree()` in `js/app.js` |

## 7. Look at it in the app

**⋯ → Map the API and the AI links** makes a document card on the board with the
doors, the changes, the storage keys, the server calls and the files. The card is
a picture of the system: it changes no setting and no card.

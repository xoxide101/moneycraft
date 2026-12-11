// Adds document cards, picture cards, a question card and answer card to the
// "Launch board" page. Run it once in the browser console on /syncraft/.
// Safe to run again: it skips ids that already exist.
(function seedDocs() {
  const KEY = 'syncraft.v1';
  const store = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (!store) return 'No saved store.';
  const page = store.data.notebooks
    .flatMap((nb) => nb.sections || [])
    .flatMap((sec) => sec.pages || [])
    .find((p) => p.id === 'pg-launch');
  if (!page) return 'No Launch board.';

  const have = new Set();
  const collect = (nodes) => nodes.forEach((n) => { have.add(n.id); if (n.children) collect(n.children); });
  collect(page.notes);

  const card = (id, title, sub, tags, color, x, y, w, h, extra) => Object.assign({
    id,
    class: 'note',
    text: '',
    title,
    subcategory: sub,
    info: '',
    tags,
    todos: [],
    num: 0,
    kind: 'note',
    list: null,
    doc: null,
    restedAt: null,
    flowParentId: null,
    html: '',
    parentId: null,
    x, y, w, h,
    color,
    capture: null,
  }, extra);

  const doc = (sections) => ({
    sections: sections.map(([id, kind, text, checked]) => ({ id, kind, text, checked: !!checked })),
  });

  const picture = (id, title, file, color, x, y) => card(id, title, 'PHOTO', ['photo'], color, x, y, 250, 200, {
    capture: {
      type: 'Image',
      form: 'Sketch',
      linkId: null,
      linkLabel: '',
      linkKind: '',
      fileName: file.replace('img/', ''),
      mime: 'image/png',
      image: file,
    },
  });

  const newCards = [
    picture('im-white', 'Whiteboard, first sketch', 'img/whiteboard.png', 'pink', 80, 1250),
    picture('im-wall', 'Sticky wall', 'img/stickies.png', 'yellow', 360, 1250),
    picture('im-spec', 'Spec on paper', 'img/spec.png', 'blue', 640, 1250),

    card('doc-random', 'Random ideas', 'NOTES', ['random'], 'yellow', 940, 1250, 330, 390, {
      kind: 'doc',
      num: 17,
      text: 'A page of loose notes. Each line can hold a string.',
      doc: doc([
        ['ri-s1', 'h1', 'Random ideas'],
        ['ri-s2', 'p', 'Collected from the sticky wall and the hallway talk.'],
        ['ri-s3', 'h2', 'Maybe'],
        ['ri-s4', 'bullet', 'A pin for every item'],
        ['ri-s5', 'bullet', 'A colour for each person'],
        ['ri-s6', 'check', 'Try a list with 20 items', false],
        ['ri-s7', 'check', 'Test on a phone', true],
        ['ri-s8', 'mark', 'The plan is too big for one week.'],
        ['ri-s9', 'h2', 'Steps'],
        ['ri-s10', 'num', 'Write the ask'],
        ['ri-s11', 'num', 'Cut the scope'],
        ['ri-s12', 'num', 'Pick one date'],
      ]),
    }),

    card('doc-minutes', 'Meeting minutes', 'NOTES', ['minutes'], 'yellow', 1300, 1250, 330, 300, {
      kind: 'doc',
      num: 18,
      text: '',
      doc: doc([
        ['mn-s1', 'h1', 'Minutes, 4 March'],
        ['mn-s2', 'p', 'Present: Ana, Sam, Dana.'],
        ['mn-s3', 'h2', 'Decisions'],
        ['mn-s4', 'bullet', 'No backend. Export is the backup.'],
        ['mn-s5', 'check', 'Send notes to Dana', true],
        ['mn-s6', 'mark', 'Ship the beta on 14 March.'],
      ]),
    }),

    card('doc-spec', 'Spec: strings', 'NOTES', ['spec'], 'blue', 940, 1620, 330, 290, {
      kind: 'doc',
      num: 19,
      text: '',
      doc: doc([
        ['ds-s1', 'h1', 'Spec: strings'],
        ['ds-s2', 'p', 'A string joins two cards. It starts at a card edge or at one line inside a card.'],
        ['ds-s3', 'h2', 'Rules'],
        ['ds-s4', 'bullet', 'One string for each pair of cards.'],
        ['ds-s5', 'bullet', 'No loops.'],
        ['ds-s6', 'mark', 'Support load is the top risk.'],
      ]),
    }),

    card('q-why', 'Q: Why strings?', 'QUESTION', ['q'], 'coral', 80, 1560, 230, 150, {
      num: 20,
      text: 'Why not simple links? What does a string add?',
    }),

    card('a-because', 'A: Strings show why', 'ANSWER', ['a'], 'green', 360, 1560, 250, 190, {
      num: 21,
      text: 'A link says two ideas are near. A string says why one led to the other, and how strong the tie is.',
    }),
  ];

  let added = 0;
  newCards.forEach((c) => {
    if (have.has(c.id)) {
      // Keep an existing card in step with this file.
      const old = page.notes.find((n) => n.id === c.id);
      if (old && c.doc) { old.doc = c.doc; old.h = c.h; }
      return;
    }
    page.notes.push(c);
    added += 1;
  });

  const links = [
    { from: 'im-white', to: 'l-brief', color: '#1971c2', weight: 'thread', pin: 'round', fromAnchor: '', toAnchor: '' },
    { from: 'im-wall', to: 'doc-random', color: '#f08c00', weight: 'thread', pin: 'round', fromAnchor: '', toAnchor: 'sec:ri-s4:left' },
    { from: 'im-spec', to: 'doc-spec', color: '#1971c2', weight: 'thread', pin: 'round', fromAnchor: '', toAnchor: 'sec:ds-s2:left' },
    { from: 'doc-random', to: 'l-sprint', color: '#c2410c', weight: 'thread', pin: 'red', fromAnchor: 'sec:ri-s8:right', toAnchor: '' },
    { from: 'doc-minutes', to: 'l-decision', color: '#2f9e44', weight: 'thread', pin: 'round', fromAnchor: 'sec:mn-s4:right', toAnchor: '' },
    { from: 'doc-minutes', to: 'l-kick', color: '#f08c00', weight: 'string', pin: 'round', fromAnchor: 'sec:mn-s6:right', toAnchor: '' },
    { from: 'q-why', to: 'a-because', color: '#f08c00', weight: 'string', pin: 'red', fromAnchor: '', toAnchor: '' },
    { from: 'doc-spec', to: 'l-risk', color: '#e03131', weight: 'yarn', pin: 'round', fromAnchor: 'sec:ds-s6:right', toAnchor: '' },
    { from: 'doc-random', to: 'doc-spec', color: '#1971c2', weight: 'thread', pin: 'blue', fromAnchor: 'sec:ri-s10:right', toAnchor: 'sec:ds-s4:left' },
  ];

  let linked = 0;
  links.forEach((spec, index) => {
    const id = 'll-doc-' + (index + 1);
    if (page.links.some((l) => l.id === id)) return;
    const pair = page.links.some((l) => (l.from === spec.from && l.to === spec.to) || (l.from === spec.to && l.to === spec.from));
    if (pair) return;
    const maxNo = page.links.reduce((m, l) => Math.max(m, l.no || 0), 0);
    page.links.push(Object.assign({ id, no: maxNo + 1, two: false, fromSpot: 0, toSpot: 0, fromAnchor: '', toAnchor: '' }, spec));
    linked += 1;
  });

  store.savedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(store));
  return 'Added ' + added + ' cards, ' + linked + ' strings.';
})();

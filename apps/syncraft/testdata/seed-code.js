// Adds the "Code board" page to the Boards section, with coding cards, two
// documents, a list and strings. Safe to run again: it replaces the same page.
(function seedCode() {
  const KEY = 'syncraft.v1';
  const store = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (!store) return 'No saved store.';
  const notebook = store.data.notebooks.find((nb) => nb.id === 'nb-field');
  const section = notebook && notebook.sections.find((s) => s.id === 'sec-boards');
  if (!section) return 'No Boards section.';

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
    stage: 'idea',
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

  const notes = [
    card('d-ship', 'Ship checklist', 'RELEASE', ['ship'], 'yellow', 80, 120, 330, 400, {
      kind: 'doc',
      stage: 'outline',
      text: '',
      doc: doc([
        ['sh-s1', 'h1', 'Ship checklist'],
        ['sh-s2', 'check', 'Guard on every route', true],
        ['sh-s3', 'check', 'Retry GET only', false],
        ['sh-s4', 'check', 'Null owner test', false],
        ['sh-s5', 'check', 'Run the 84% suite', true],
        ['sh-s6', 'mark', 'Do not ship on Friday.'],
      ]),
    }),

    card('d-logic', 'Logic notes', 'NOTES', ['logic'], 'blue', 440, 120, 330, 420, {
      kind: 'doc',
      stage: 'outline',
      text: '',
      doc: doc([
        ['lg-s1', 'h1', 'Logic notes'],
        ['lg-s2', 'h2', 'Truth table'],
        ['lg-s3', 'p', 'true AND true = true'],
        ['lg-s4', 'p', 'true AND false = false'],
        ['lg-s5', 'p', 'false OR true = true'],
        ['lg-s6', 'p', 'NOT false = true'],
        ['lg-s7', 'mark', 'A check line holds one true or false.'],
      ]),
    }),

    card('c-api', 'API: retries', 'SKETCH', ['api'], 'pink', 820, 120, 240, 200, {
      stage: 'sketch',
      text: 'Retry a GET three times with backoff. Never retry a POST. A 429 waits.',
    }),

    card('c-auth', 'Refactor: auth guard', 'SKETCH', ['auth'], 'green', 820, 360, 240, 200, {
      stage: 'outline',
      text: 'One guard in front of every route. No token means no entry. No copy in each handler.',
    }),

    card('c-null', 'Bug: null owner', 'BUG', ['bug'], 'coral', 80, 540, 240, 200, {
      stage: 'sketch',
      text: 'An owner can be null. The guard reads owner.id and throws. Test the null case.',
    }),

    card('c-tests', 'Tests: 84% lines', 'TESTS', ['tests'], 'yellow', 360, 540, 240, 200, {
      stage: 'idea',
      text: 'Lines 84%, branches 71%. The guard test and the null owner test are missing.',
    }),

    card('c-release', 'Release v2.1', 'RELEASE', ['ship'], 'green', 640, 560, 240, 190, {
      stage: 'product',
      text: 'Ships after the guard test and the null owner fix. Export a copy first.',
    }),

    card('l-sprint', 'Sprint tasks', 'BUILD', ['build'], 'orange', 1120, 120, 270, 320, {
      kind: 'list',
      stage: 'outline',
      num: 9,
      list: {
        title: 'Sprint tasks',
        items: [
          { id: 'ls-i1', text: 'Write the guard test' },
          { id: 'ls-i2', text: 'Retry with backoff' },
          { id: 'ls-i3', text: 'Fix null owner' },
          { id: 'ls-i4', text: 'Raise coverage to 90' },
          { id: 'ls-i5', text: 'Cut the release' },
        ],
      },
    }),
  ];

  const links = [
    { id: 'cl-1', from: 'd-ship', to: 'c-release', color: '#e03131', weight: 'thread', pin: 'red', two: false, fromAnchor: 'sec:sh-s6:right', toAnchor: '' },
    { id: 'cl-2', from: 'd-logic', to: 'c-auth', color: '#1971c2', weight: 'thread', pin: 'round', two: false, fromAnchor: 'sec:lg-s7:right', toAnchor: '' },
    { id: 'cl-3', from: 'c-null', to: 'c-auth', color: '#c2410c', weight: 'yarn', pin: 'red', two: true, fromAnchor: '', toAnchor: '' },
    { id: 'cl-4', from: 'l-sprint', to: 'c-tests', color: '#f08c00', weight: 'thread', pin: 'round', two: false, fromAnchor: 'item:ls-i1:left', toAnchor: '' },
    { id: 'cl-5', from: 'l-sprint', to: 'c-null', color: '#c2410c', weight: 'thread', pin: 'round', two: false, fromAnchor: 'item:ls-i3:left', toAnchor: '' },
    { id: 'cl-6', from: 'c-api', to: 'd-ship', color: '#2f9e44', weight: 'thread', pin: 'round', two: false, fromAnchor: '', toAnchor: 'sec:sh-s3:left' },
    { id: 'cl-7', from: 'c-tests', to: 'c-release', color: '#2f9e44', weight: 'string', pin: 'round', two: false, fromAnchor: '', toAnchor: '' },
  ].map((link, index) => Object.assign({ no: index + 1, fromSpot: 0, toSpot: 0 }, link));

  const page = { id: 'pg-code', name: 'Code board', notes, ink: [], links };
  const at = section.pages.findIndex((p) => p.id === 'pg-code');
  if (at >= 0) section.pages[at] = page;
  else section.pages.push(page);

  store.savedAt = Date.now() + 30000;
  localStorage.setItem(KEY, JSON.stringify(store));
  return (at >= 0 ? 'Updated' : 'Added') + ' Code board: ' + notes.length + ' cards, ' + links.length + ' strings.';
})();

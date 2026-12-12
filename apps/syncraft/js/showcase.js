// The showcase board: two documents and 34 more tiles from one brainstorming
// session. It shows every kind of card and string the app can make, so a new
// person can read the board and learn the features.
//
// The content is a made-up winter market for a small cork studio. Every id is
// fixed, so the strings and the document lines keep their places.

const C = {
  orange: '#c2410c',
  red: '#e03131',
  blue: '#1971c2',
  green: '#2f9e44',
  amber: '#f08c00',
  ink: '#1f2228',
};

const img = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

// A stall plan, drawn as a simple line sketch.
const LAYOUT = img(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 260">' +
    '<rect width="340" height="260" fill="#f6efe2"/>' +
    '<g fill="none" stroke="#7a4a22" stroke-width="2">' +
    '<rect x="28" y="34" width="284" height="192" rx="6"/>' +
    '<rect x="44" y="52" width="150" height="56"/>' +
    '<rect x="44" y="126" width="96" height="80"/>' +
    '<rect x="156" y="126" width="140" height="80"/>' +
    '<path d="M210 52h86v56h-86z"/>' +
    '</g>' +
    '<g fill="#e8b46a" stroke="#7a4a22" stroke-width="2">' +
    '<circle cx="80" cy="80" r="11"/><circle cx="120" cy="80" r="11"/><circle cx="160" cy="80" r="11"/>' +
    '</g>' +
    '<g fill="#8a5526"><circle cx="70" cy="150" r="7"/><circle cx="100" cy="176" r="7"/><circle cx="196" cy="150" r="7"/><circle cx="240" cy="176" r="7"/></g>' +
    '<g stroke="#c2410c" stroke-width="2" stroke-dasharray="6 4"><path d="M28 226h284"/></g>' +
    '</svg>'
);

// A warm light palette, drawn as a mood board.
const PALETTE = img(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 280">' +
    '<rect width="340" height="280" fill="#20242b"/>' +
    '<circle cx="86" cy="86" r="46" fill="#f5c26b"/>' +
    '<circle cx="86" cy="86" r="30" fill="#fbe3b0"/>' +
    '<circle cx="196" cy="76" r="34" fill="#e07a3f"/>' +
    '<circle cx="276" cy="106" r="26" fill="#b04a2a"/>' +
    '<rect x="44" y="164" width="112" height="70" rx="6" fill="#8a5a2b"/>' +
    '<rect x="176" y="164" width="120" height="30" rx="6" fill="#d8c3a5"/>' +
    '<rect x="176" y="204" width="120" height="30" rx="6" fill="#7d8f69"/>' +
    '<g fill="#f7f2e8"><circle cx="230" cy="68" r="5"/><circle cx="248" cy="58" r="3"/><circle cx="300" cy="150" r="4"/></g>' +
    '</svg>'
);

const note = (id, title, text, x, y, w, h, color, extra = {}) => ({
  id,
  class: 'note',
  title,
  text,
  x,
  y,
  w,
  h,
  color,
  subcategory: 'Brainstorm',
  info: '',
  stage: 'idea',
  tags: [],
  todos: [],
  ...extra,
});

const excerpt = (id, title, docId, sectionId, x, y, w, h) =>
  note(id, title, '', x, y, w, h, 'amber', {
    excerpt: {
      pinId: 'p-' + id,
      docId,
      sectionId,
      quoteText: '',
      index: -1,
      headingPath: [],
      charStart: 0,
      charEnd: 0,
      prefix: '',
      suffix: '',
    },
  });

const link = (n, from, to, fromSpot, toSpot, color, weight, pin, extra = {}) => ({
  id: 'ws-string-' + n,
  no: n,
  from,
  to,
  fromSpot,
  toSpot,
  color,
  weight,
  pin,
  pinColor: '',
  two: false,
  ...extra,
});

export function showcasePage() {
  const brief = {
    id: 'ws-doc-brief',
    class: 'note',
    kind: 'doc',
    title: 'Winter market brief',
    text: 'A two-night stall on the quay. Warm light, cork craft, hot drinks.',
    subcategory: 'Brief',
    info: 'The plan the stall team agreed on in the first meeting.',
    stage: 'collection',
    tags: ['market', 'plan'],
    todos: [],
    color: 'blue',
    x: 120,
    y: 40,
    w: 440,
    h: 600,
    doc: {
      sections: [
        { id: 'ws-b1', kind: 'h1', text: 'Winter Lights Market', checked: false },
        { id: 'ws-b2', kind: 'p', text: 'A two-night stall on the quay. **Warm light, cork craft, hot drinks.**', checked: false },
        { id: 'ws-b3', kind: 'h2', text: 'The ask', checked: false },
        { id: 'ws-b4', kind: 'p', text: 'Sell 40 lanterns and test three price points.', checked: false },
        { id: 'ws-b5', kind: 'bullet', text: 'One 2.4 m trestle', checked: false },
        { id: 'ws-b6', kind: 'bullet', text: 'Two warm lights, LED only', checked: false },
        { id: 'ws-b7', kind: 'bullet', text: 'Card reader with signal', checked: false },
        { id: 'ws-b8', kind: 'check', text: 'Book the quay pitch', checked: true },
        { id: 'ws-b9', kind: 'check', text: 'Pay the deposit', checked: false },
        { id: 'ws-b10', kind: 'h2', text: 'Money', checked: false },
        { id: 'ws-b11', kind: 'table', text: 'Item|Cost;Lantern|8;Lights|12;Sign|3;Total|23', checked: false },
        { id: 'ws-b12', kind: 'quote', text: 'Keep it small enough that one person can pack it in the van.', checked: false, hl: true },
        { id: 'ws-b13', kind: 'mark', text: 'No flame on the quay. LED only.', checked: false, hl: true },
        { id: 'ws-b14', kind: 'h2', text: 'Notes from the room', checked: false, collapsed: false },
        { id: 'ws-b15', kind: 'bullet', text: 'Cork offcuts become free coasters', checked: false },
        { id: 'ws-b16', kind: 'bullet', text: 'Ask the bakery for a light loan', checked: false },
        { id: 'ws-b17', kind: 'p', text: 'Test the sign at home: `hand-cut letters` read better in low light.', checked: false },
        { id: 'ws-b18', kind: 'check', text: 'Price test at the studio', checked: true },
      ],
    },
  };

  const run = {
    id: 'ws-doc-run',
    class: 'note',
    kind: 'doc',
    title: 'Stall run sheet',
    text: 'Times, jobs and the two-hour setup for both nights.',
    subcategory: 'Run sheet',
    info: 'Who does what, and when the van leaves.',
    stage: 'outline',
    tags: ['rota', 'setup'],
    todos: [],
    color: 'sky',
    x: 620,
    y: 40,
    w: 400,
    h: 560,
    doc: {
      sections: [
        { id: 'ws-r1', kind: 'h1', text: 'Stall run sheet', checked: false },
        { id: 'ws-r2', kind: 'p', text: 'Both nights: van at 14:00, lights on at 16:30.', checked: false },
        { id: 'ws-r3', kind: 'h2', text: 'Times', checked: false },
        { id: 'ws-r4', kind: 'table', text: 'Time|Job;14:00|Load the van;15:00|Build the stall;16:30|Lights on;21:00|Pack down', checked: false },
        { id: 'ws-r5', kind: 'h2', text: 'Jobs', checked: false },
        { id: 'ws-r6', kind: 'num', text: 'One person on drinks', checked: false },
        { id: 'ws-r7', kind: 'num', text: 'One person on the cards', checked: false },
        { id: 'ws-r8', kind: 'num', text: 'One person on the lantern demos', checked: false },
        { id: 'ws-r9', kind: 'check', text: 'Print the price cards', checked: false },
        { id: 'ws-r10', kind: 'check', text: 'Charge the card reader', checked: true },
        { id: 'ws-r11', kind: 'quote', text: 'If the wind gets up, the cover goes on before the lights.', checked: false, hl: true },
        { id: 'ws-r12', kind: 'h2', text: 'After the close', checked: false },
        { id: 'ws-r13', kind: 'bullet', text: 'Count the stock', checked: false },
        { id: 'ws-r14', kind: 'bullet', text: 'Write down what sold', checked: false },
      ],
    },
  };

  const groupTheme = {
    id: 'ws-grp-theme',
    class: 'index',
    title: 'The look and the feel',
    text: '',
    subcategory: 'Group',
    info: 'Warm light, raw cork, no glitter.',
    stage: 'group',
    tags: ['theme'],
    x: 1080,
    y: 40,
    w: 300,
    h: 190,
    color: 'pink',
  };

  const groupHelp = {
    id: 'ws-grp-help',
    class: 'index',
    title: 'People to ask',
    text: '',
    subcategory: 'Group',
    info: 'The neighbours and the people who lend things.',
    stage: 'group',
    tags: ['people'],
    x: 1430,
    y: 40,
    w: 290,
    h: 170,
    color: 'green',
  };

  const listIdeas = {
    id: 'ws-list-ideas',
    class: 'note',
    kind: 'list',
    title: 'Idea shortlist',
    text: 'The five ideas that got a second look.',
    subcategory: 'Shortlist',
    info: 'One list, five rows, each with its own string.',
    stage: 'outline',
    tags: ['ideas'],
    todos: [],
    color: 'yellow',
    x: 120,
    y: 720,
    w: 300,
    h: 380,
    list: {
      title: 'Idea shortlist',
      items: [
        { id: 'ws-li1', text: 'Cork lantern shade' },
        { id: 'ws-li2', text: 'Hot drink bar' },
        { id: 'ws-li3', text: 'Make-your-own coaster' },
        { id: 'ws-li4', text: 'Photo board of the workshop' },
        { id: 'ws-li5', text: 'Free cork offcuts bowl' },
      ],
    },
  };

  const listMaterials = {
    id: 'ws-list-materials',
    class: 'note',
    kind: 'list',
    title: 'Materials to test',
    text: 'Twelve rows fold to six until you want them all.',
    subcategory: 'Materials',
    info: 'A long list folds. Press Show all to open it.',
    stage: 'sketch',
    tags: ['materials', 'test'],
    todos: [{ text: 'Order 2 mm cork sheet', done: false }],
    color: 'coral',
    x: 460,
    y: 720,
    w: 310,
    h: 440,
    list: {
      title: 'Materials to test',
      folded: true,
      items: [
        { id: 'ws-lm1', text: '2 mm cork sheet' },
        { id: 'ws-lm2', text: '4 mm cork sheet' },
        { id: 'ws-lm3', text: 'Cork granules' },
        { id: 'ws-lm4', text: 'Beeswax polish' },
        { id: 'ws-lm5', text: 'Linen thread' },
        { id: 'ws-lm6', text: 'Brass eyelets' },
        { id: 'ws-lm7', text: 'Kraft sleeve' },
        { id: 'ws-lm8', text: 'Warm LED bulb' },
        { id: 'ws-lm9', text: 'Black cable' },
        { id: 'ws-lm10', text: 'Chalk pen' },
        { id: 'ws-lm11', text: 'Masking tape' },
        { id: 'ws-lm12', text: 'Compostable cup' },
      ],
    },
  };

  const listRota = {
    id: 'ws-list-rota',
    class: 'note',
    kind: 'list',
    title: 'Volunteer rota',
    text: 'Two shifts, six people, two headings.',
    subcategory: 'Rota',
    info: 'A list can hold heading rows too.',
    stage: 'outline',
    tags: ['people', 'rota'],
    todos: [],
    color: 'teal',
    x: 810,
    y: 720,
    w: 300,
    h: 420,
    list: {
      title: 'Volunteer rota',
      items: [
        { id: 'ws-lr1', text: 'Friday night', heading: true },
        { id: 'ws-lr2', text: 'Mira — drinks' },
        { id: 'ws-lr3', text: 'Jon — cards' },
        { id: 'ws-lr4', text: 'Ada — demos' },
        { id: 'ws-lr5', text: 'Saturday night', heading: true },
        { id: 'ws-lr6', text: 'Jon — drinks' },
        { id: 'ws-lr7', text: 'Mira — cards' },
        { id: 'ws-lr8', text: 'Sam — demos' },
      ],
    },
  };

  const chartBudget = {
    id: 'ws-chart-budget',
    class: 'note',
    title: 'Where the money goes',
    text: 'A bar chart card.',
    subcategory: 'Money',
    info: 'Chart cards draw from a small set of values.',
    stage: 'collection',
    tags: ['money'],
    todos: [],
    color: 'orange',
    x: 1150,
    y: 720,
    w: 300,
    h: 270,
    chart: {
      type: 'bar3d',
      data: [
        { label: 'Cork', value: 8 },
        { label: 'Lights', value: 12 },
        { label: 'Sign', value: 3 },
        { label: 'Cups', value: 5 },
      ],
    },
  };

  const chartFoot = {
    id: 'ws-chart-foot',
    class: 'note',
    title: 'Footfall by hour',
    text: 'An area chart card.',
    subcategory: 'Money',
    info: 'A guess from last year, to plan the shifts.',
    stage: 'collection',
    tags: ['money', 'people'],
    todos: [],
    color: 'purple',
    x: 1490,
    y: 720,
    w: 300,
    h: 270,
    chart: {
      type: 'area',
      data: [
        { label: '16', value: 12 },
        { label: '17', value: 28 },
        { label: '18', value: 44 },
        { label: '19', value: 38 },
        { label: '20', value: 20 },
      ],
    },
  };

  const sketchLayout = note('ws-sketch-layout', 'Stall layout sketch', 'A drawn plan of the trestle and the two lights.', 1830, 720, 340, 280, 'pink', {
    stage: 'sketch',
    tags: ['layout'],
    capture: {
      type: 'Sketch',
      form: 'Sketch',
      linkId: null,
      linkLabel: '',
      linkKind: '',
      fileName: 'stall-layout.svg',
      mime: 'image/svg+xml',
      image: LAYOUT,
    },
  });

  const imagePalette = note('ws-img-palette', 'Light and colour board', 'A picture card: warm light on dark wood.', 2210, 720, 340, 300, 'amber', {
    stage: 'sketch',
    tags: ['theme', 'colour'],
    capture: {
      type: 'Image',
      form: 'Sketch',
      linkId: null,
      linkLabel: '',
      linkKind: '',
      fileName: 'light-palette.svg',
      mime: 'image/svg+xml',
      image: PALETTE,
    },
  });

  const exOne = excerpt('ws-ex-1', 'Excerpt: keep it small', 'ws-doc-brief', 'ws-b12', 1080, 300, 270, 170);
  const exTwo = excerpt('ws-ex-2', 'Excerpt: wind first', 'ws-doc-run', 'ws-r11', 1430, 290, 260, 160);

  const ideas = [
    ['ws-i1', 'Cork lantern shade', 'A simple shade that clips round a warm bulb. One size only.', 120, 1200, 'amber', ['product'], ['Cut two test shades', 'Check the heat gap']],
    ['ws-i2', 'Hot drink bar', 'Spiced apple and hot chocolate. Two pots, no machine.', 390, 1200, 'coral', ['drinks'], ['Ask the café for pots']],
    ['ws-i3', 'Make-your-own coaster', 'People press a cork shape while they wait. Take it home free.', 660, 1200, 'green', ['demo'], []],
    ['ws-i4', '40 lanterns, one size', 'Small batch first. Do not add a second size this year.', 930, 1200, 'yellow', ['product'], ['Book the press for Tuesday']],
    ['ws-i5', 'Price points £8 / £14 / £22', 'Test a small, a middle and a gift set.', 1200, 1200, 'blue', ['money'], ['Print three price cards']],
    ['ws-i6', 'Wind on the quay', 'The gap between the stalls funnels the wind. Plan for it.', 120, 1420, 'sky', ['risk'], ['Buy two weights']],
    ['ws-i7', 'Rain cover', 'A clear sheet with two poles. Fits over the whole table.', 390, 1420, 'teal', ['risk'], []],
    ['ws-i8', 'Trestle table 2.4 m', 'The hall has one. Book it now.', 660, 1420, 'slate', ['setup'], ['Book the trestle']],
    ['ws-i9', 'Card reader signal', 'Check the signal at the pitch before the first night.', 930, 1420, 'red', ['setup'], ['Test the reader on site']],
    ['ws-i10', 'Hand-cut sign', 'Cork letters on a dark board. Readable from three metres.', 1200, 1420, 'pink', ['design'], []],
    ['ws-i11', 'Music: no amps after 8', 'Keep it quiet. A small speaker is enough.', 120, 1640, 'violet', ['risk'], []],
    ['ws-i12', 'Compostable cups', 'Plain cups with a cork sleeve. No plastic lid.', 390, 1640, 'lime', ['green'], ['Find a cup supplier']],
    ['ws-i13', 'Parking permit', 'The van needs a permit for the load bay after 16:00.', 660, 1640, 'slate', ['setup'], ['Apply for the permit']],
    ['ws-i14', 'Insurance note', 'The studio policy covers a market stall. Print the certificate.', 930, 1640, 'blue', ['admin'], ['Print the certificate']],
    ['ws-i15', 'Instagram teaser', 'Three posts before the market. One photo of the press.', 1200, 1640, 'magenta', ['promo'], ['Take the press photos']],
    ['ws-i16', 'Indoor hall backup', 'If the quay floods, the hall is free on the same nights.', 120, 1860, 'teal', ['risk'], []],
    ['ws-i17', 'Bulb heat test', 'Leave one shade on for four hours and check the heat.', 390, 1860, 'orange', ['test'], ['Run the four-hour test']],
    ['ws-i18', 'Crate shelves', 'Two apple crates on their side make a shelf for stock.', 660, 1860, 'green', ['setup'], []],
    ['ws-i19', 'Guess the cork weight', 'A small game: guess the weight of a cork block.', 930, 1860, 'yellow', ['demo'], []],
    ['ws-i20', 'Thank-you card', 'A printed card in every bag, with the next market date.', 1200, 1860, 'rose', ['promo'], []],
    ['ws-i21', 'Cork keyrings', 'Small offcuts on a brass ring. A low-cost gift.', 1470, 1200, 'amber', ['product'], []],
    ['ws-i22', 'Warm-up playlist', 'A quiet list for the first hour. No amps.', 1470, 1420, 'violet', ['music'], []],
    ['ws-i23', 'Light the price sign', 'One small clip light over the prices.', 1470, 1640, 'orange', ['design'], []],
    ['ws-i24', 'Clean the van', 'Empty it the night before. Fuel it too.', 1470, 1860, 'slate', ['setup'], []],
  ];

  const ideaNotes = ideas.map(([id, title, text, x, y, color, tags, todos]) =>
    note(id, title, text, x, y, 240, 180, color, {
      stage: 'idea',
      tags,
      todos: (todos || []).map((t) => ({ text: t, done: false })),
      ...(id === 'ws-i3' || id === 'ws-i4' ? { parentId: 'ws-grp-theme' } : {}),
      ...(id === 'ws-i18' || id === 'ws-i20' ? { parentId: 'ws-grp-help' } : {}),
    })
  );

  const tip = note('ws-tip', 'How to read this board', 'One session, two documents: a brief and a run sheet. The documents tie to cards by a line of text. Long lists fold. Charts and pictures sit on the same board. Every string has a pin at each end. Ink stays on the board.', 1690, 40, 320, 200, 'sky', {
    stage: 'library',
    tags: ['guide'],
    info: 'Zoom in to read the documents. Click a string to change it.',
  });

  const looseOne = note('ws-l1', 'Warm light, cold night', 'Warm light, cold night', 1800, 1200, 210, 70, 'yellow', { loose: 'text' });
  const looseTwo = note('ws-l2', 'Ask the bakery next door', 'Ask the bakery next door for a light loan', 1800, 1310, 250, 70, 'pink', { loose: 'text' });
  const looseThree = note('ws-l3', 'One van, one trip', 'One van, one trip', 1800, 1420, 200, 70, 'sky', { loose: 'text' });

  const links = [
    link(1, 'ws-doc-brief', 'ws-list-ideas', 5, 1, C.orange, 'string', 'push', { fromAnchor: 'sec:ws-b4:right' }),
    link(2, 'ws-doc-brief', 'ws-chart-budget', 3, 0, C.blue, 'thread', 'little', { fromAnchor: 'sec:ws-b10:right' }),
    link(3, 'ws-doc-brief', 'ws-grp-theme', 2, 4, C.green, 'yarn', 'large', { fromAnchor: 'sec:ws-b2:right' }),
    link(4, 'ws-doc-run', 'ws-list-rota', 5, 1, C.orange, 'string', 'push', { fromAnchor: 'sec:ws-r5:right' }),
    link(5, 'ws-doc-run', 'ws-chart-foot', 3, 7, C.blue, 'thread', 'little', { fromAnchor: 'sec:ws-r4:right' }),
    link(6, 'ws-list-ideas', 'ws-i1', 6, 2, C.orange, 'string', 'push', { fromAnchor: 'item:ws-li1:right' }),
    link(7, 'ws-list-ideas', 'ws-i2', 6, 6, C.green, 'yarn', 'little', { fromAnchor: 'item:ws-li2:right' }),
    link(8, 'ws-list-materials', 'ws-i1', 6, 4, C.ink, 'thread', 'little', { fromAnchor: 'item:ws-lm2:right' }),
    link(9, 'ws-i1', 'ws-i21', 2, 6, C.orange, 'rope', 'large', { two: true }),
    link(10, 'ws-doc-brief', 'ws-i6', 3, 0, C.red, 'thread', 'little', { fromAnchor: 'sec:ws-b9:right' }),
    link(11, 'ws-doc-run', 'ws-i9', 2, 4, C.amber, 'string', 'push', { fromAnchor: 'sec:ws-r9:left' }),
    link(12, 'ws-i5', 'ws-chart-budget', 0, 5, C.green, 'yarn', 'push'),
    link(13, 'ws-i6', 'ws-i7', 2, 6, C.blue, 'string', 'little'),
    link(14, 'ws-i10', 'ws-sketch-layout', 1, 5, C.orange, 'string', 'large'),
    link(15, 'ws-i2', 'ws-grp-theme', 0, 6, C.green, 'thread', 'little'),
    link(16, 'ws-i12', 'ws-l1', 3, 7, C.ink, 'string', 'push'),
    link(17, 'ws-i22', 'ws-grp-theme', 1, 4, C.blue, 'thread', 'little'),
  ];

  // Two pen strokes: a ring round the theme cards and a line under the loose
  // notes. Ink stays on the board and does not move with a card.
  const ring = [];
  for (let i = 0; i <= 40; i += 1) {
    const a = (Math.PI * 2 * i) / 40;
    ring.push([Math.round(1420 + Math.cos(a) * 300), Math.round(1250 + Math.sin(a) * 130)]);
  }
  const underline = [[1490, 1490], [1600, 1498], [1720, 1494], [1780, 1488]];

  return {
    id: 'ws-showcase',
    name: 'Brainstorm room',
    notes: [
      brief,
      run,
      groupTheme,
      groupHelp,
      listIdeas,
      listMaterials,
      listRota,
      chartBudget,
      chartFoot,
      sketchLayout,
      imagePalette,
      exOne,
      exTwo,
      tip,
      ...ideaNotes,
      looseOne,
      looseTwo,
      looseThree,
    ],
    links,
    ink: [
      { color: '#c2410c', width: 2.5, points: ring },
      { color: '#1971c2', width: 3, points: underline },
    ],
  };
}

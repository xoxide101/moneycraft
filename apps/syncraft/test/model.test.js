// Tests for the saved document: a list keeps its heading rows, and a combined
// list reads the same after a save and a load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanList, cleanDoc, cleanNotes, cleanLinks, cleanAnchor, cleanMarks, sectionsFromText, inlineParts, plainMarks, truncateTitle, wordText, normalize, cleanHistory, cleanOrgActivity, LIST_ITEMS_MAX, DOC_SECTIONS_MAX, NOTE_TEXT_MAX, HISTORY_MAX, ACTIVITY_MAX } from '../js/model.js';
import { flowMap } from '../js/strings.js';

test('a list keeps the heading flag of every row', () => {
  const list = cleanList({
    title: 'Combined list',
    items: [
      { id: 'a', text: 'Card 3', heading: true },
      { id: 'b', text: 'one' },
    ],
  });
  assert.deepEqual(list.items, [
    { id: 'a', text: 'Card 3', heading: true },
    { id: 'b', text: 'one' },
  ]);
});

test('a combined list reads the same after a round trip', () => {
  const raw = {
    binders: [],
    notebooks: [
      {
        id: 'n1',
        name: 'Book',
        sections: [
          {
            id: 's1',
            name: 'Part',
            pages: [
              {
                id: 'p1',
                name: 'Board',
                notes: [
                  {
                    id: 'c1',
                    class: 'note',
                    title: 'Combined list',
                    kind: 'list',
                    text: '',
                    list: {
                      title: 'Combined list',
                      items: [
                        { id: 'a', text: 'Card 3', heading: true },
                        { id: 'b', text: 'one' },
                        { id: 'c', text: 'two' },
                      ],
                    },
                    x: 0,
                    y: 0,
                    w: 300,
                    h: 260,
                  },
                ],
                links: [],
              },
            ],
          },
        ],
      },
    ],
    inbox: { notes: [] },
  };
  const once = normalize(raw);
  const note = once.notebooks[0].sections[0].pages[0].notes[0];
  assert.equal(note.kind, 'list');
  assert.deepEqual(note.list.items.map((item) => [item.text, item.heading ? 'head' : 'row']), [
    ['Card 3', 'head'],
    ['one', 'row'],
    ['two', 'row'],
  ]);
  const twice = normalize(JSON.parse(JSON.stringify(once)));
  assert.deepEqual(twice.notebooks[0].sections[0].pages[0].notes[0].list, note.list);
});

test('the caps hold in one place for the app and the load', () => {
  assert.equal(LIST_ITEMS_MAX, 60);
  assert.equal(DOC_SECTIONS_MAX, 600);
  assert.equal(NOTE_TEXT_MAX, 20000);
  const items = Array.from({ length: 70 }, (_, i) => ({ id: 'i' + i, text: 'row ' + i }));
  assert.equal(cleanList({ items }).items.length, LIST_ITEMS_MAX);
  const sections = Array.from({ length: DOC_SECTIONS_MAX + 5 }, (_, i) => ({ id: 's' + i, kind: 'p', text: 'line ' + i }));
  assert.equal(cleanDoc({ sections }).sections.length, DOC_SECTIONS_MAX);
  const notes = cleanNotes([{ id: 'n', text: 'a'.repeat(NOTE_TEXT_MAX + 500) }]);
  assert.equal(notes[0].text.length, NOTE_TEXT_MAX);
});

test('an attached document becomes lines, and a highlight shows on the card', () => {
  const lines = sectionsFromText('# Jobs\nA short line.\n- one task\n1) first step\n\n');
  assert.deepEqual(lines.map((sec) => sec.kind), ['h1', 'p', 'bullet', 'num']);
  assert.equal(lines[1].text, 'A short line.');
  assert.equal(lines[2].text, 'one task');
  const doc = cleanDoc({ sections: lines.map((sec) => ({ ...sec, hl: sec.kind === 'p' })) });
  assert.equal(doc.sections.filter((sec) => sec.hl).length, 1);
  assert.equal(doc.sections[0].hl, undefined);
});

test('an md file keeps its branches, marks, quote, table and code', () => {
  const text = [
    '# Plan',
    '## One',
    '- **Bold** and *soft* text',
    '  - [x] Done',
    '> A quote',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '```',
    'code();',
    '```',
  ].join('\n');
  const lines = sectionsFromText(text);
  assert.deepEqual(lines.map((sec) => sec.kind), ['h1', 'h2', 'bullet', 'check', 'quote', 'table', 'code']);
  assert.equal(lines[0].depth, undefined);
  assert.equal(lines[1].depth, 1);
  assert.equal(lines[2].depth, 2);
  assert.equal(lines[3].depth, 3);
  assert.equal(lines[3].checked, true);
  assert.equal(lines[4].text, 'A quote');
  assert.equal(lines[5].text, 'A|B;1|2');
  assert.equal(lines[6].text, 'code();');
  const doc = cleanDoc({ sections: lines });
  assert.equal(doc.sections[1].depth, 1);
  assert.equal(doc.sections[0].depth, undefined);
});

test('inline marks split into their parts', () => {
  const parts = inlineParts('A **bold** and *soft* with `code`, ~~gone~~, {red}hot{/} and [link](https://a.b).');
  assert.deepEqual(
    parts.filter((part) => part.type !== 'text').map((part) => part.type),
    ['bold', 'italic', 'code', 'strike', 'color', 'link'],
  );
  assert.equal(parts.find((part) => part.type === 'bold').text, 'bold');
  assert.equal(parts.find((part) => part.type === 'italic').text, 'soft');
  assert.equal(parts.find((part) => part.type === 'code').text, 'code');
  assert.equal(parts.find((part) => part.type === 'strike').text, 'gone');
  assert.equal(parts.find((part) => part.type === 'color').color, 'red');
  assert.equal(parts.find((part) => part.type === 'link').href, 'https://a.b');
  assert.equal(parts.map((part) => part.text).join(''), 'A bold and soft with code, gone, hot and link.');
  assert.equal(parts[0].type, 'text');
});

test('a mark can hold another mark', () => {
  const parts = inlineParts('**bold *and italic***');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].type, 'bold');
  assert.equal(parts[0].text, 'bold and italic');
  assert.deepEqual(parts[0].parts.map((part) => part.type), ['text', 'italic']);
  assert.equal(parts[0].parts[1].text, 'and italic');
});

test('a colour can hold bold, and bold can hold a link', () => {
  const color = inlineParts('{red}hot **now**{/}')[0];
  assert.equal(color.type, 'color');
  assert.equal(color.color, 'red');
  assert.equal(color.parts[1].type, 'bold');
  assert.equal(color.parts[1].text, 'now');
  const link = inlineParts('**[notes](https://a.b)**')[0];
  assert.equal(link.type, 'bold');
  assert.equal(link.parts[0].type, 'link');
  assert.equal(link.parts[0].href, 'https://a.b');
});

test('a nested title drops every mark', () => {
  assert.equal(plainMarks('**a *b***'), 'a b');
  assert.equal(plainMarks('{red}hot **now**{/}'), 'hot now');
});

test('a word with underscores or a sum stays plain text', () => {
  const parts = inlineParts('snake_case_name and 2 * 3');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].text, 'snake_case_name and 2 * 3');
});

test('a title drops its marks', () => {
  assert.equal(plainMarks('**Bold** and [link](https://a.b).'), 'Bold and link.');
  assert.equal(truncateTitle('*soft* thing'), 'soft thing');
  assert.equal(truncateTitle('`code` and ~~old~~'), 'code and old');
});

test('a branch keeps its depth after an edit', () => {
  const lines = sectionsFromText('# Plan\n## One\n  - child\n  - [ ] check');
  assert.equal(lines[1].depth, 1);
  assert.equal(lines[2].depth, 3);
  assert.equal(lines[3].depth, 3);
  const edited = lines.map((sec) => ({ ...sec, text: sec.text + ' now' }));
  const doc = cleanDoc({ sections: edited });
  assert.equal(doc.sections[0].depth, undefined);
  assert.equal(doc.sections[1].depth, 1);
  assert.equal(doc.sections[2].depth, 3);
  assert.equal(doc.sections[3].depth, 3);
  assert.equal(doc.sections[2].text, 'child now');
});

test('a code line keeps its indent, and a closed heading drops its hashes', () => {
  const lines = sectionsFromText('## Plan ##\n```\n  two spaces\n\tone tab\n```');
  assert.equal(lines[0].kind, 'h2');
  assert.equal(lines[0].text, 'Plan');
  assert.equal(lines[1].text, '  two spaces');
  assert.equal(lines[2].text, '  one tab');
});

test('a Word file gives its headings, bold, indent and table', () => {
  const xml = '<w:document><w:body>' +
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Plan</w:t></w:r></w:p>' +
    '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold</w:t></w:r><w:r><w:t> and plain</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:ind w:left="1440"/></w:pPr><w:r><w:t>Deep</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr><w:r><w:t>Item</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '</w:body></w:document>';
  const text = wordText(xml);
  const lines = sectionsFromText(text);
  assert.deepEqual(lines.map((sec) => sec.kind), ['h1', 'p', 'p', 'bullet', 'table']);
  assert.equal(lines[1].text, '**Bold** and plain');
  assert.equal(lines[2].text, 'Deep');
  assert.equal(lines[2].depth, 3);
  assert.equal(lines[3].depth, 2);
  assert.equal(lines[4].text, 'A|B;1|2');
});

test('a closed branch is saved, and the lines under it keep their depth', () => {
  const lines = sectionsFromText('# Plan\n## One\n- child');
  lines[0].collapsed = true;
  const doc = cleanDoc({ sections: lines });
  assert.equal(doc.sections[0].collapsed, true);
  assert.equal(doc.sections[1].depth, 1);
  assert.equal(doc.sections[2].depth, 2);
  const open = cleanDoc({ sections: [{ id: 's', kind: 'h1', text: 'Plan' }] });
  assert.equal(open.sections[0].collapsed, undefined);
});

test('a long document stops at the line cap', () => {
  const text = Array.from({ length: DOC_SECTIONS_MAX + 20 }, (_, i) => 'line ' + i).join('\n');
  assert.equal(sectionsFromText(text).length, DOC_SECTIONS_MAX);
});

test('a string and its reverse become one two-way string', () => {
  const notes = [
    { id: 'a', x: 0, y: 0, w: 100, h: 100 },
    { id: 'b', x: 200, y: 0, w: 100, h: 100 },
  ];
  const links = cleanLinks(
    [
      { id: 'l1', from: 'a', to: 'b', pin: 'round', pinColor: '#f7f4ea' },
      { id: 'l2', from: 'b', to: 'a' },
    ],
    notes,
  );
  assert.equal(links.length, 1);
  assert.equal(links[0].two, true);
  assert.equal(links[0].no, 1);
  assert.equal(links[0].pin, 'push');
});

test('a loop of one-way strings is kept, and its closing string is marked', () => {
  const notes = ['a', 'b', 'c'].map((id, i) => ({ id, x: i * 200, y: 0, w: 100, h: 100 }));
  const links = cleanLinks(
    [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
    ],
    notes,
  );
  assert.equal(links.length, 3);
  assert.deepEqual(links.map((link) => link.no), [1, 2, 3]);
  assert.equal(links.filter((link) => link.loop).length, 1);
});

test('a tree keeps every string, and only the closing one gets the mark', () => {
  const notes = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, x: i * 200, y: 0, w: 100, h: 100 }));
  const links = cleanLinks(
    [
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'd' },
      { from: 'd', to: 'b' },
    ],
    notes,
  );
  assert.equal(links.length, 5);
  assert.equal(links.filter((link) => link.from === 'a').length, 2);
  const closed = links.filter((link) => link.loop);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].from, 'd');
  assert.equal(closed[0].to, 'b');
});

test('a folded long list stays folded after a reload', () => {
  const list = cleanList({
    title: 'Long list',
    folded: true,
    items: [{ id: 'a', text: 'one' }],
  });
  assert.equal(list.folded, true);
  const open = cleanList({ title: 'Short', items: [{ id: 'b', text: 'two' }] });
  assert.equal(open.folded, undefined);
});

test('a pin never stands alone: a string needs two sides', () => {
  const notes = ['a', 'b'].map((id, i) => ({ id, x: i * 200, y: 0, w: 100, h: 100 }));
  const links = cleanLinks(
    [
      { pin: 'push', from: '', to: '' },
      { pin: 'push', from: 'a', to: '' },
      { pin: 'large', from: '', to: 'b' },
      { from: 'a', to: 'b', pin: 'little' },
    ],
    notes,
  );
  assert.equal(links.length, 1);
  assert.equal(links[0].from, 'a');
  assert.equal(links[0].to, 'b');
  assert.equal(links[0].pin, 'little');
});

test('a string with an end off the board is dropped', () => {
  const notes = [{ id: 'a', x: 0, y: 0, w: 100, h: 100 }];
  const links = cleanLinks([{ from: 'a', to: 'gone' }, { from: 'a', to: 'a' }], notes);
  assert.deepEqual(links, []);
});

test('a loop keeps its strings, and only the closing string gets the mark', () => {
  const notes = ['a', 'b', 'c'].map((id, i) => ({ id, x: i * 200, y: 0, w: 100, h: 100 }));
  const links = cleanLinks([
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'a' },
  ], notes);
  assert.equal(links.length, 3);
  const closed = links.filter((link) => link.loop);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].from, 'c');
  assert.equal(closed[0].to, 'a');
});

test('a two-way string leaves both cards level', () => {
  const notes = [
    { id: 'x', x: 0, y: 0, w: 100, h: 100 },
    { id: 't', x: 0, y: 300, w: 100, h: 100 },
  ];
  const map = flowMap(notes, [{ from: 'x', to: 't', two: true }]);
  assert.equal(map.numbers.get('x'), '1');
  assert.equal(map.numbers.get('t'), '2');
});

test('a two-way pair joins the parent of one of its ends', () => {
  // A string from x to p puts x under p. The two-way pair x <> t then puts t
  // under p too, so t is not placed under x.
  const notes = [
    { id: 'p', x: 0, y: 0, w: 100, h: 100 },
    { id: 'x', x: 0, y: 300, w: 100, h: 100 },
    { id: 't', x: 0, y: 600, w: 100, h: 100 },
  ];
  const map = flowMap(notes, [
    { from: 'x', to: 'p' },
    { from: 'x', to: 't', two: true },
  ]);
  assert.equal(map.numbers.get('p'), '1');
  assert.equal(map.numbers.get('x'), '1a');
  assert.equal(map.numbers.get('t'), '1b');
});

test('a mark keeps its words, and a string may start at it', () => {
  const marks = cleanMarks([
    { id: 'm1', quote: 'the winter market', prefix: 'at ' },
    { id: 'm1', quote: 'a second copy of the same id' },
    { id: 'm2', quote: '   ' },
  ]);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].quote, 'the winter market');
  const note = { id: 'c1', marks };
  assert.equal(cleanAnchor('hl:m1:right', note), 'hl:m1:right');
  assert.equal(cleanAnchor('hl:m9:left', note), '');
  assert.equal(cleanAnchor('hl:m1:middle', note), '');
});

test('a card with a mark reads the same after a round trip', () => {
  const raw = {
    binders: [],
    notebooks: [{
      id: 'n1',
      name: 'Book',
      sections: [{ id: 's1', name: 'Part', pages: [{
        id: 'p1',
        name: 'Board',
        notes: [{ id: 'c1', class: 'note', title: 'Card', text: 'One winter market run', marks: [{ id: 'm1', quote: 'winter market' }] }],
      }] }],
    }],
    inbox: { id: 'inbox', name: 'Inbox', notes: [] },
  };
  const saved = normalize(raw, { sample: () => null, cleanLinks: (links) => links || [] });
  const note = saved.notebooks[0].sections[0].pages[0].notes[0];
  assert.deepEqual(note.marks, [{ id: 'm1', quote: 'winter market', prefix: '', suffix: '' }]);
});

test('a picture keeps its fit mode and place after a round trip', () => {
  const notes = cleanNotes([{
    id: 'c1',
    class: 'note',
    title: 'Picture card',
    text: '',
    w: 230,
    h: 150,
    capture: {
      type: 'Image',
      form: 'Sketch',
      image: 'data:image/png;base64,AAAA',
      picX: 50,
      picY: 50,
      picZoom: 1,
      picFit: true,
    },
  }]);
  assert.equal(notes[0].capture.picFit, true);
  assert.equal(notes[0].capture.picZoom, 1);
  const plain = cleanNotes([{ id: 'c2', class: 'note', text: 'No picture' }])[0];
  assert.equal(plain.capture, null);
});

test('an object keeps its created, changed and history stamps', () => {
  const created = '2026-12-15T06:00:00.000Z';
  const changed = '2026-12-15T07:00:00.000Z';
  const notes = cleanNotes([{
    id: 'c1', class: 'note', title: 'Stamp', text: 'One', createdAt: created, updatedAt: changed,
    history: [
      { id: 'e1', at: created, action: 'created', label: 'Card' },
      { id: 'e2', at: changed, action: 'updated', label: 'words', fields: ['text'], snapshot: { title: 'Old', text: 'Old words' } },
    ],
  }]);
  assert.equal(notes[0].createdAt, created);
  assert.equal(notes[0].updatedAt, changed);
  assert.equal(notes[0].history.length, 2);
  assert.equal(notes[0].history[1].snapshot.text, 'Old words');
  const plain = cleanNotes([{ id: 'c2', class: 'note', text: 'No stamp' }])[0];
  assert.ok(plain.createdAt);
  assert.equal(plain.createdAt, plain.updatedAt);
});

test('deleted cards and strings stay on the board with their history', () => {
  const at = '2026-12-15T07:00:00.000Z';
  const raw = {
    binders: [],
    notebooks: [{
      id: 'n1', name: 'Book',
      sections: [{ id: 's1', name: 'Part', pages: [{
        id: 'p1', name: 'Board', createdAt: at, updatedAt: at, history: [{ id: 'b1', at, action: 'updated', label: 'Set the board name' }],
        notes: [],
        deleted: [
          { id: 'd1', at, kind: 'card', label: 'Deleted card · Gone', item: { id: 'c1', class: 'note', title: 'Gone', text: 'Old words', createdAt: at, history: [{ id: 'h1', at, action: 'created', label: 'Card' }] }, links: [{ from: 'a', to: 'c1', createdAt: at }] },
          { id: 'd2', at, kind: 'string', label: 'Deleted string #1', item: { from: 'a', to: 'b', no: 1, createdAt: at }, fromLabel: 'A', toLabel: 'B' },
        ],
      }] }],
    }],
    inbox: { notes: [] },
  };
  const saved = normalize(raw, { sample: () => null, cleanLinks: (links) => links || [] });
  const page = saved.notebooks[0].sections[0].pages[0];
  assert.equal(page.createdAt, at);
  assert.equal(page.history.length, 1);
  assert.equal(page.deleted.length, 2);
  assert.equal(page.deleted[0].item.title, 'Gone');
  assert.equal(page.deleted[0].item.history[0].action, 'created');
  assert.equal(page.deleted[0].links.length, 1);
  assert.equal(page.deleted[1].fromLabel, 'A');
});

test('deleted shelves, binders, folders and boards wait in the library list', () => {
  const at = '2026-12-15T08:00:00.000Z';
  const raw = {
    binders: [],
    notebooks: [],
    inbox: { notes: [] },
    deleted: [
      { id: 'd1', at, kind: 'shelf', label: 'Deleted shelf · Old shelf', index: 2, binderIds: ['nb1'], item: { id: 'b1', name: 'Old shelf', color: '#ffd166', note: 'Top', createdAt: at, updatedAt: at, history: [{ id: 'h1', at, action: 'created', label: 'Shelf' }] } },
      { id: 'd2', at, kind: 'binder', label: 'Deleted binder · Book', index: 1, binderId: 'b-x', item: { id: 'nb1', name: 'Book', binderId: 'b-x', sections: [{ id: 's1', name: 'Part', pages: [{ id: 'p1', name: 'Board', notes: [{ id: 'c1', class: 'note', title: 'Gone', text: 'Words' }], links: [] }] }] } },
      { id: 'd3', at, kind: 'folder', label: 'Deleted folder · Part', notebookId: 'nb1', index: 0, item: { id: 's1', name: 'Part', pages: [] } },
      { id: 'd4', at, kind: 'board', label: 'Deleted board · Board', notebookId: 'nb1', sectionId: 's1', index: 0, item: { id: 'p1', name: 'Board', parentId: 'p0', notes: [{ id: 'c1', class: 'note', title: 'Card', text: 'One' }], links: [] } },
      { id: 'd5', at, kind: 'unknown', item: { id: 'x' } },
    ],
  };
  const saved = normalize(raw, { sample: () => null, cleanLinks: (links) => links || [] });
  assert.equal(saved.deleted.length, 4);
  assert.equal(saved.deleted[0].kind, 'shelf');
  assert.equal(saved.deleted[0].index, 2);
  assert.equal(saved.deleted[0].item.history[0].label, 'Shelf');
  assert.deepEqual(saved.deleted[0].binderIds, ['nb1']);
  assert.equal(saved.deleted[1].item.sections[0].pages[0].notes[0].title, 'Gone');
  assert.equal(saved.deleted[1].binderId, 'b-x');
  assert.equal(saved.deleted[2].notebookId, 'nb1');
  assert.equal(saved.deleted[3].sectionId, 's1');
  assert.equal(saved.deleted[3].item.parentId, 'p0');
  assert.equal(saved.deleted[3].item.notes.length, 1);
  assert.ok(saved.deleted[3].item.createdAt);
  const many = { binders: [], notebooks: [], inbox: { notes: [] }, deleted: Array.from({ length: 85 }, (_, i) => ({ id: 'x' + i, at, kind: 'shelf', item: { id: 'b' + i, name: 'Shelf ' + i } })) };
  const capped = normalize(many, { sample: () => null, cleanLinks: (links) => links || [] });
  assert.equal(capped.deleted.length, 80);
  assert.equal(capped.deleted[0].id, 'x5');
});

test('history keeps the newest rows and drops a copy that is too big', () => {
  const many = Array.from({ length: HISTORY_MAX + 5 }, (_, i) => ({
    at: '2026-12-15T06:00:00.000Z', action: 'updated', label: 'Change ' + i,
  }));
  const hist = cleanHistory(many);
  assert.equal(hist.length, HISTORY_MAX);
  assert.equal(hist[0].label, 'Change 5');
  const big = cleanHistory([{ at: '2026-12-15T06:00:00.000Z', action: 'updated', snapshot: { text: 'a'.repeat(130000) } }]);
  assert.equal(big.length, 1);
  assert.equal(big[0].snapshot, undefined);
});

// The size of a box: a card may be tall enough for a long text (1218), and a box
// the person sized keeps its mark and its size.
test('a box keeps its size and its mark, up to the roof', () => {
  const make = (note) => cleanNotes([note])[0];
  const tall = make({ id: 'c1', class: 'note', title: 'Tall', text: 'One line', w: 230, h: 1218 });
  assert.equal(tall.h, 1218);
  assert.equal(tall.sized, undefined);
  const byHand = make({ id: 'c2', class: 'note', title: 'Small', text: 'One line', w: 230, h: 400, sized: true });
  assert.equal(byHand.h, 400);
  assert.equal(byHand.sized, true);
  const tooTall = make({ id: 'c3', class: 'note', title: 'Huge', text: 'One line', h: 5000 });
  assert.equal(tooTall.h, 1400);
});

test('library deletes and restores keep a short activity log', () => {
  const at = '2026-12-15T09:00:00.000Z';
  const raw = [
    { id: 'a1', at, action: 'deleted', kind: 'shelf', name: 'Old shelf', itemId: 's1', entryId: 'd1' },
    { id: 'a2', at, action: 'restored', kind: 'board', name: 'Big board', itemId: 'p1', entryId: 'd2' },
    { id: 'a3', at, action: 'updated', kind: 'board', name: 'Bad action', itemId: 'p2' },
    { id: 'a4', at, action: 'deleted', kind: 'card', name: 'Bad kind', itemId: 'c1' },
    { id: 'a5', at: 'not a date', action: 'deleted', kind: 'folder', name: 'No date', itemId: 'f1' },
  ];
  const log = cleanOrgActivity(raw);
  assert.equal(log.length, 2);
  assert.equal(log[0].action, 'deleted');
  assert.equal(log[0].kind, 'shelf');
  assert.equal(log[0].name, 'Old shelf');
  assert.equal(log[0].itemId, 's1');
  assert.equal(log[1].action, 'restored');
  const many = Array.from({ length: ACTIVITY_MAX + 4 }, (_, i) => ({
    at, action: 'deleted', kind: 'board', name: 'Board ' + i, itemId: 'p' + i,
  }));
  const kept = cleanOrgActivity(many);
  assert.equal(kept.length, ACTIVITY_MAX);
  assert.equal(kept[0].name, 'Board 4');
  const saved = normalize({ binders: [], notebooks: [], inbox: { notes: [] }, activity: raw }, { sample: () => null, cleanLinks: (links) => links || [] });
  assert.equal(saved.activity.length, 2);
  const old = normalize({ binders: [], notebooks: [], inbox: { notes: [] } }, { sample: () => null, cleanLinks: (links) => links || [] });
  assert.deepEqual(old.activity, []);
});

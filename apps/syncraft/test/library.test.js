// Small tests for the ladder and the three move helpers. Both modules are pure,
// so each test builds a plain document and reads it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LADDER, RUNGS, rungText, levelSize, moveFolder, moveBinder, shiftShelf, setBinderColor, boardRestoreBranch, deletedBytes, formatBytes } from '../js/library.js';

function doc() {
  return {
    binders: [
      { id: 's1', name: 'One' },
      { id: 's2', name: 'Two' },
    ],
    notebooks: [
      {
        id: 'b1',
        name: 'B1',
        binderId: 's1',
        sections: [
          { id: 'f1', name: 'F1', pages: [{ id: 'p1' }] },
          { id: 'f2', name: 'F2', pages: [] },
        ],
      },
      { id: 'b2', name: 'B2', binderId: 's2', sections: [] },
      { id: 'b3', name: 'B3', binderId: null, sections: [{ id: 'f3', name: 'F3', pages: [] }] },
    ],
  };
}

function folderCount(doc) {
  return doc.notebooks.reduce((sum, nb) => sum + nb.sections.length, 0);
}

function pageCount(doc) {
  return doc.notebooks.reduce((sum, nb) => sum + nb.sections.reduce((n, sec) => n + sec.pages.length, 0), 0);
}

test('the ladder reads from small to big', () => {
  assert.deepEqual(LADDER.map((item) => item.key), [
    'workbench', 'loose', 'groups', 'boards', 'folders', 'binders', 'shelves', 'resting',
  ]);
  assert.deepEqual(LADDER.filter((item) => item.rung).map((item) => item.rung), [1, 2, 3, 4, 5, 6]);
  assert.equal(RUNGS, 6);
});

test('a rung names its place, and only a sized step has a rung', () => {
  assert.equal(rungText('shelves'), 'Rung 6 of 6');
  assert.equal(rungText('loose'), 'Rung 1 of 6');
  assert.equal(rungText('workbench'), '');
  assert.equal(rungText('resting'), '');
  assert.equal(rungText('nothing'), '');
  assert.equal(levelSize('shelves'), 'a row of binders');
});

test('a folder moves to another binder and keeps its boards', () => {
  const data = doc();
  assert.equal(moveFolder(data, 'f1', 'b3'), true);
  assert.deepEqual(data.notebooks.find((nb) => nb.id === 'b3').sections.map((s) => s.id), ['f3', 'f1']);
  assert.deepEqual(data.notebooks.find((nb) => nb.id === 'b1').sections.map((s) => s.id), ['f2']);
  assert.deepEqual(data.notebooks.find((nb) => nb.id === 'b3').sections[1].pages, [{ id: 'p1' }]);
  assert.equal(folderCount(data), 3);
  assert.equal(pageCount(data), 1);
});

test('a folder move that changes nothing returns false', () => {
  const data = doc();
  assert.equal(moveFolder(data, 'f1', 'b1'), false);
  assert.equal(moveFolder(data, 'f1', 'gone'), false);
  assert.equal(moveFolder(data, 'gone', 'b2'), false);
  assert.equal(folderCount(data), 3);
});

test('a binder moves to another shelf, or off every shelf', () => {
  const data = doc();
  assert.equal(moveBinder(data, 'b1', 's2'), true);
  assert.equal(data.notebooks.find((nb) => nb.id === 'b1').binderId, 's2');
  assert.equal(moveBinder(data, 'b1', null), true);
  assert.equal(data.notebooks.find((nb) => nb.id === 'b1').binderId, null);
  assert.equal(folderCount(data), 3);
});

test('a binder move that changes nothing returns false', () => {
  const data = doc();
  assert.equal(moveBinder(data, 'b1', 's1'), false);
  assert.equal(moveBinder(data, 'b1', 'gone'), false);
  assert.equal(moveBinder(data, 'gone', 's1'), false);
  assert.equal(data.notebooks.find((nb) => nb.id === 'b1').binderId, 's1');
});

test('a shelf moves up and down, and stops at the ends', () => {
  const data = doc();
  assert.equal(shiftShelf(data, 's2', -1), true);
  assert.deepEqual(data.binders.map((b) => b.id), ['s2', 's1']);
  assert.equal(shiftShelf(data, 's2', -1), false);
  assert.equal(shiftShelf(data, 's1', -1), true);
  assert.deepEqual(data.binders.map((b) => b.id), ['s1', 's2']);
  assert.equal(shiftShelf(data, 's1', -1), false);
  assert.equal(shiftShelf(data, 's2', 1), false);
  assert.equal(shiftShelf(data, 'gone', 1), false);
  assert.equal(data.binders.length, 2);
});

test('a binder colour takes only a plain hex value', () => {
  const data = doc();
  assert.equal(setBinderColor(data, 'b1', '#ff922b'), true);
  assert.equal(data.notebooks.find((nb) => nb.id === 'b1').color, '#ff922b');
  assert.equal(setBinderColor(data, 'b1', '#ff922b'), false);
  assert.equal(setBinderColor(data, 'b1', 'orange'), false);
  assert.equal(setBinderColor(data, 'gone', '#ff922b'), false);
  assert.equal(data.notebooks.find((nb) => nb.id === 'b1').color, '#ff922b');
});

test('one Put back on a board brings its deleted sub-boards in order', () => {
  const entries = [
    { id: 'e-grand', kind: 'board', item: { id: 'grand', parentId: 'child' } },
    { id: 'e-child', kind: 'board', item: { id: 'child', parentId: 'root' } },
    { id: 'e-other', kind: 'board', item: { id: 'other', parentId: null } },
    { id: 'e-shelf', kind: 'shelf', item: { id: 'shelf' } },
    { id: 'e-root', kind: 'board', item: { id: 'root', parentId: null } },
  ];
  assert.deepEqual(boardRestoreBranch(entries, 'e-root').map((entry) => entry.id), ['e-root', 'e-child', 'e-grand']);
  assert.deepEqual(boardRestoreBranch(entries, 'e-child').map((entry) => entry.id), ['e-child', 'e-grand']);
  assert.deepEqual(boardRestoreBranch(entries, 'e-other').map((entry) => entry.id), ['e-other']);
  assert.deepEqual(boardRestoreBranch(entries, 'e-shelf'), []);
  assert.deepEqual(boardRestoreBranch(entries, 'missing'), []);
  const loop = [
    { id: 'a', kind: 'board', item: { id: 'a', parentId: 'b' } },
    { id: 'b', kind: 'board', item: { id: 'b', parentId: 'a' } },
  ];
  assert.deepEqual(boardRestoreBranch(loop, 'a').map((entry) => entry.id), ['a', 'b']);
});

test('the Deleted list size reads in bytes and short units', () => {
  assert.equal(deletedBytes({ deleted: [] }), 0);
  const data = {
    deleted: [
      { id: 'd1', kind: 'board', item: { id: 'p1', name: 'Big board', notes: [{ id: 'c1', text: 'x'.repeat(3000) }] } },
    ],
  };
  const bytes = deletedBytes(data);
  assert.equal(bytes, new TextEncoder().encode(JSON.stringify(data.deleted)).length);
  assert.ok(bytes > 3000);
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(10240), '10 KB');
  assert.equal(formatBytes(Math.round(2.5 * 1024 * 1024)), '2.5 MB');
});

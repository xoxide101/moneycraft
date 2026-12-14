// Tests for the book map. The module takes HTML or text and gives a board, so
// every test builds a small file and reads the result back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { blocksOfHtml, chaptersOfBlocks, chaptersOfText, pageFromChapters, mapBook } from '../js/core/book-map.js';

test('the headings and the paragraphs come out in order', () => {
  const blocks = blocksOfHtml('<h1>One</h1><p>First.</p><h2>1.1 A</h2><p>Line <b>bold</b>.</p>');
  assert.deepEqual(blocks.map((b) => b.tag), ['h1', 'p', 'h2', 'p']);
  // The tag is inside the line: `bold</b>.` gives `bold.`, not `bold .`.
  assert.equal(blocks[3].text, 'Line bold.');
});

test('an h1 opens a chapter and an h2 a section with its first line', () => {
  const chapters = chaptersOfBlocks(blocksOfHtml(
    '<h1>Chapter 1</h1><h2>1.1 A</h2><p>First words here. And a second line.</p><h2>1.2 B</h2><p>Other words.</p>'
    + '<h1>Chapter 2</h1><h2>2.1 C</h2><p>Third words.</p>',
  ));
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].title, 'Chapter 1');
  assert.deepEqual(chapters[0].sections.map((s) => s.title), ['1.1 A', '1.2 B']);
  assert.equal(chapters[0].sections[0].line, 'First words here.');
  assert.equal(chapters[1].sections[0].line, 'Third words.');
});

test('a file with only h2 headings takes the h2 as the chapter level', () => {
  const chapters = chaptersOfBlocks(blocksOfHtml('<h2>One</h2><h3>A</h3><p>Text.</p><h2>Two</h2><h3>B</h3><p>More.</p>'));
  assert.deepEqual(chapters.map((c) => c.title), ['One', 'Two']);
  assert.equal(chapters[1].sections[0].title, 'B');
});

test('one h1 for the title and many h2 makes the h2 the chapter level', () => {
  const chapters = chaptersOfBlocks(blocksOfHtml(
    '<h1>Alice’s Adventures in Wonderland</h1><h2>by Lewis Carroll</h2>'
    + '<h2>CHAPTER I. Down the Rabbit-Hole</h2><p>Alice was beginning to get tired.</p>'
    + '<h2>CHAPTER II. The Pool of Tears</h2><p>Curiouser and curiouser.</p>',
  ));
  assert.deepEqual(chapters.map((c) => c.title), ['by Lewis Carroll', 'CHAPTER I. Down the Rabbit-Hole', 'CHAPTER II. The Pool of Tears']);
  assert.equal(chapters[1].sections[0].line, 'Alice was beginning to get tired.');
});

test('a chapter card takes the first paragraph as its line', () => {
  const chapters = chaptersOfBlocks(blocksOfHtml('<h1>One</h1><p>First words.</p><h1>Two</h1><p>Next words.</p>'));
  assert.equal(chapters[0].sections.length, 1);
  assert.equal(chapters[0].sections[0].title, 'One');
  assert.equal(chapters[0].sections[0].line, 'First words.');
});

test('a stray list item does not hide the headings after it', () => {
  const blocks = blocksOfHtml(
    '<ul><li>one line</li></ul><h2>One</h2><p>Words here.</p><h2>Two</h2><p>More words.</p>',
  );
  assert.deepEqual(blocks.filter((b) => b.tag === 'h2').map((b) => b.text), ['One', 'Two']);
});

test('a style sheet is not a paragraph', () => {
  const blocks = blocksOfHtml('<style>p { color: red }</style><h1>T</h1><h2>A</h2><p>Line.</p>');
  assert.equal(blocks.filter((b) => /color/.test(b.text)).length, 0);
  // One h1 is the title, so the title is the chapter and the h2 a section.
  assert.deepEqual(chaptersOfBlocks(blocks).map((c) => c.title), ['T']);
  assert.deepEqual(chaptersOfBlocks(blocks)[0].sections.map((s) => s.title), ['A']);
});

test('the licence heading of a Gutenberg book is left out', () => {
  const chapters = chaptersOfBlocks(blocksOfHtml(
    '<h1>T</h1><h2>CHAPTER I.</h2><p>Words.</p><h2>CHAPTER II.</h2><p>More.</p>'
    + '<h2>THE FULL PROJECT GUTENBERG™ LICENSE</h2><p>Licence words.</p>',
  ));
  assert.deepEqual(chapters.map((c) => c.title), ['CHAPTER I.', 'CHAPTER II.']);
});

test('a chapter with no section still gets a card', () => {
  const chapters = chaptersOfBlocks(blocksOfHtml('<h1>Alone</h1><p>Only words here.</p>'));
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].sections.length, 1);
  assert.equal(chapters[0].sections[0].title, 'Alone');
});

test('a board keeps at most thirty-two chapters, and a chapter thirty cards', () => {
  const wide = Array.from({ length: 40 }, (_, i) => `<h2>Chapter ${i}</h2><p>Line ${i}.</p>`).join('');
  assert.equal(chaptersOfBlocks(blocksOfHtml(wide)).length, 32);
  const deep = Array.from({ length: 40 }, (_, i) => `<h3>S${i}</h3><p>Line ${i}.</p>`).join('');
  const one = chaptersOfBlocks(blocksOfHtml('<h2>One</h2>' + deep));
  assert.equal(one.length, 1);
  assert.equal(one[0].sections.length, 30);
});

// A help page sets part of a word in its own tag. The tag is inside the line, so
// the word stays one word.
// A help page saved from the web keeps its site heading, its menu and its
// footer. The map reads the article, so the page's own topic is the chapter.
test('a saved web page reads its article, not its menu', () => {
  const page = '<header><h1>Big Product Guide</h1></header>'
    + '<nav><ul><li>About this guide</li><li>Contents</li></ul></nav>'
    + '<article><h2>Variables</h2><p>A variable changes with the page.</p>'
    + '<h3>Edit them</h3><p>Choose Window &gt; Variables.</p></article>'
    + '<footer><p>Big Product, 2022.</p></footer>';
  assert.deepEqual(blocksOfHtml(page).map((b) => b.text), ['Variables', 'A variable changes with the page.', 'Edit them', 'Choose Window > Variables.']);
});

test('a page with no article drops its menu and its header', () => {
  const page = '<header><h1>Site</h1></header><nav><ul><li>A link</li></ul></nav>'
    + '<h2>One</h2><p>A line.</p>';
  assert.deepEqual(blocksOfHtml(page).map((b) => b.text), ['One', 'A line.']);
});

test('a tag inside a word leaves no space', () => {
  const blocks = blocksOfHtml('<h2>Boxes</h2><p>You nee<i>d</i> a <span class="uicontrol">Text</span> box.</p>');
  assert.equal(blocks[1].text, 'You need a Text box.');
});

test('plain text reads short lines as headings', () => {
  const text = 'The Kettle\n\nA kettle is simple, and most are bought for the wrong reason.\n\nBoil time\nA full kettle takes four minutes.';
  const chapters = chaptersOfText(text, 'testbook');
  assert.equal(chapters.length, 1);
  assert.deepEqual(chapters[0].sections.map((s) => s.title), ['The Kettle', 'Boil time']);
  assert.equal(chapters[0].sections[1].line, 'A full kettle takes four minutes.');
});

test('plain text with no heading still gives cards', () => {
  const chapters = chaptersOfText('A full line of words that says something useful here. Another line follows it.', 'Notes');
  assert.equal(chapters.length, 1);
  assert.ok(chapters[0].sections.length >= 1);
});

test('the board holds one group for each chapter and a card for each section', () => {
  let n = 0;
  const page = pageFromChapters('A book', [
    { title: 'One', sections: [{ title: '1.1', line: '' }, { title: '1.2', line: '' }] },
    { title: 'Two', sections: [{ title: '2.1', line: '' }] },
  ], (kind) => kind + (n += 1));
  const groups = page.notes.filter((note) => note.class === 'index');
  assert.equal(groups.length, 2);
  const cards = page.notes.filter((note) => note.class === 'note' && note.parentId);
  assert.equal(cards.length, 3);
  assert.deepEqual(groups[0].order.length, 2);
  assert.equal(page.name, 'A book');
  assert.equal(groups[1].parentId, null);
  for (const card of cards) {
    assert.ok(groups.some((g) => g.id === card.parentId));
  }
  // A contents card lists the chapters, and each line opens a group.
  const toc = page.notes.find((note) => note.title === 'Contents');
  assert.ok(toc);
  assert.deepEqual(toc.text.split('\n'), ['One', 'Two']);
  assert.equal(toc.subcategory, 'A book');
  assert.equal(toc.parentId, null);
});

// Two notes overlap when their boxes share a part.
function overlaps(notes) {
  const boxes = notes.map((note) => ({ title: note.title, x1: note.x, y1: note.y, x2: note.x + note.w, y2: note.y + note.h }));
  let hits = 0;
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2) hits += 1;
    }
  }
  return hits;
}

// The board draws the group cards only. They must not sit under one another, and
// not under a tall contents card.
test('no group card sits under another group card, even with a long contents card', () => {
  let n = 0;
  const chapters = Array.from({ length: 26 }, (_, i) => ({ title: 'Chapter ' + (i + 1), sections: [{ title: 'Part ' + (i + 1), line: 'One line.' }] }));
  const page = pageFromChapters('Big', chapters, (kind) => kind + (n += 1));
  assert.equal(overlaps(page.notes.filter((note) => !note.parentId)), 0);
});

test('the cards inside a group do not sit under one another', () => {
  let n = 0;
  const chapters = [{ title: 'One', sections: Array.from({ length: 14 }, (_, i) => ({ title: 'S' + i, line: 'A line.' })) }];
  const page = pageFromChapters('One', chapters, (kind) => kind + (n += 1));
  assert.equal(overlaps(page.notes.filter((note) => note.parentId)), 0);
});

// A guide of 26 chapters is one screen of group cards, not a wall of empty room
// for cards the board never draws.
test('a guide of 26 chapters fits one screen', () => {
  let n = 0;
  const chapters = Array.from({ length: 26 }, (_, i) => ({ title: 'Chapter ' + (i + 1), sections: Array.from({ length: 3 }, (_, j) => ({ title: 'S' + j, line: 'A line.' })) }));
  const page = pageFromChapters('Guide', chapters, (kind) => kind + (n += 1));
  const drawn = page.notes.filter((note) => !note.parentId);
  const wide = Math.max(...drawn.map((note) => note.x + note.w));
  const tall = Math.max(...drawn.map((note) => note.y + note.h));
  assert.equal(drawn.length, 26 + 1);
  assert.ok(wide < 2000, 'the board is ' + wide + ' wide');
  assert.ok(tall < 1700, 'the board is ' + tall + ' tall');
});

test('mapBook gives the counts, and an empty file gives no page', () => {
  const made = mapBook({ html: '<h1>One</h1><h2>A</h2><p>Text here.</p>', title: 'X', newId: (k) => k + '1' });
  assert.equal(made.chapters, 1);
  assert.equal(made.cards, 1);
  assert.equal(made.page.name, 'X');
  assert.equal(mapBook({ html: '', text: '', title: 'X' }).page, null);
});

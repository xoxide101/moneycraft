// Build a test library: one binder, three notebooks (one board each), eight group
// cards per board, fifteen topic cards in each group, and strings between topics.
//
//   node tmp/testlib/build.mjs
//
// It writes tmp/testlib/library.json with { binder, notebooks } only. The page
// adds that to the work that is already there, so the test data sits beside the
// books that are there.

import { writeFile } from 'node:fs/promises';
import { computers } from './computers.mjs';
import { security } from './security.mjs';
import { web } from './web.mjs';
import { books } from './books.mjs';
import { projects } from './projects.mjs';

const PALETTE = ['yellow', 'sky', 'green', 'coral', 'amber', 'purple'];
const LINK = { color: '#1f2228', weight: 'string', pin: 'push', pinColor: 'white' };
const COL = 720; // three groups across
const ROW = 1240; // three rows down
const TOPIC_W = 330;
const TOPIC_H = 190;

let seq = 0;
const id = (kind) => `${kind}-${(seq += 1).toString(36)}`;

// A cross reference between two subjects. A string cannot cross a board, so the
// text carries the pointer.
const SEE = [
  ['computers', 'Operating Systems', 'Patch day', 'Computer Security > Updates and Patching'],
  ['computers', 'Backup and Recovery', '3-2-1', 'Computer Security > Backups against Ransomware'],
  ['computers', 'Home Networking', 'DNS', 'Computer Security > Home Network Security'],
  ['computers', 'Memory and Storage', 'SMART', 'Computer Security > Backups against Ransomware'],
  ['security', 'Encryption and Certificates', 'TLS', 'Web Development > HTTP and the Browser'],
  ['security', 'Accounts and Passwords', 'Passkeys', 'Web Development > Forms and Validation'],
  ['security', 'Browser and Privacy', 'Check the domain', 'Web Development > Deployment and Domains'],
  ['security', 'Home Network Security', 'Router firmware', 'Computers > Motherboard and Power'],
  ['security', 'Malware and Ransomware', 'Ransomware', 'Computers > Backup and Recovery'],
  ['web', 'HTTP and the Browser', 'Cookies', 'Computer Security > Browser and Privacy'],
  ['web', 'Deployment and Domains', 'HTTPS', 'Computer Security > Encryption and Certificates'],
  ['web', 'Forms and Validation', 'CSRF token', 'Computer Security > Accounts and Passwords'],
  ['web', 'Performance', 'Budget', 'Computers > Memory and Storage'],
  ['web', 'Accessibility', 'Contrast', 'Computer Security > Browser and Privacy'],
  ['books', 'Chapter 8: The UNIX System Interface', '8.1 File descriptors', 'Computers > Operating Systems'],
  ['books', 'Chapter 7: Input and Output', '7.5 File access', 'Computer Security > Backups against Ransomware'],
];

// Strings inside one board: two topics that belong together.
const LINKS = {
  computers: [
    ['CPU and Cooling', 'Thermal paste', 'Undervolting'],
    ['CPU and Cooling', 'Cooler mount', 'Idle and load'],
    ['Memory and Storage', 'SMART', 'A clicking drive'],
    ['Memory and Storage', 'XMP and EXPO', 'Memory test'],
    ['Motherboard and Power', 'Standoffs', 'Dead board test'],
    ['Operating Systems', 'Disk check', 'Recovery'],
    ['Home Networking', 'DNS', 'Test the path'],
    ['Laptops and Repairs', 'Battery health', 'Charge limit'],
    ['Backup and Recovery', '3-2-1', 'Test a restore'],
    ['Backup and Recovery', 'Ransomware', 'Versions'],
  ],
  security: [
    ['Accounts and Passwords', 'Long passwords', 'Password manager'],
    ['Accounts and Passwords', 'Multi-factor', 'Passkeys'],
    ['Updates and Patching', 'End of life', 'Old hardware'],
    ['Phishing and Social Engineering', 'Sender address', 'Hover the link'],
    ['Phishing and Social Engineering', 'MFA prompts', 'Multi-factor'],
    ['Malware and Ransomware', 'Isolate', 'Restore'],
    ['Home Network Security', 'WPA3', 'WPS'],
    ['Encryption and Certificates', 'Full disk', 'Recovery key'],
    ['Backups against Ransomware', '3-2-1', 'Offline copy'],
    ['Backups against Ransomware', 'Test restore', 'Drill'],
  ],
  web: [
    ['HTML and Semantics', 'Headings', 'Landmarks'],
    ['CSS Layout', 'Box model', 'Grid'],
    ['JavaScript and the DOM', 'innerHTML', 'querySelector'],
    ['HTTP and the Browser', 'Caching', 'Cache headers'],
    ['HTTP and the Browser', 'CORS', 'Preflight'],
    ['Forms and Validation', 'Labels', 'Error text'],
    ['Forms and Validation', 'CSRF token', 'Honeypot'],
    ['Performance', 'Core Web Vitals', 'CLS'],
    ['Accessibility', 'Keyboard', 'Focus ring'],
    ['Deployment and Domains', 'HTTPS', 'HSTS'],
  ],
};

// The chains of the project: a question, a test, the answer, the next question.
const CHAINS = {
  projects: [
    ['The brief', 'Why move', 'The limit'],
    ['The brief', 'The budget', 'The must-keep'],
    ['The brief', 'The measure', 'The date'],
    ['The chains', 'Chain 1, the question', 'Chain 1, the test'],
    ['The chains', 'Chain 1, the test', 'Chain 1, the answer'],
    ['The chains', 'Chain 2, the question', 'Chain 2, the test'],
    ['The chains', 'Chain 2, the test', 'Chain 2, the answer'],
    ['What can go wrong', 'The floor is not level', 'The door is too small'],
  ],
};

// Strings between two groups. These are the ones a person sees on the board.
const GROUP_LINKS = {
  computers: [
    ['CPU and Cooling', 'Motherboard and Power'],
    ['Memory and Storage', 'Operating Systems'],
    ['Home Networking', 'Backup and Recovery'],
  ],
  security: [
    ['Accounts and Passwords', 'Phishing and Social Engineering'],
    ['Updates and Patching', 'Malware and Ransomware'],
    ['Home Network Security', 'Backups against Ransomware'],
  ],
  web: [
    ['HTML and Semantics', 'CSS Layout'],
    ['HTTP and the Browser', 'Deployment and Domains'],
    ['Forms and Validation', 'Accessibility'],
  ],
  books: [
    ['Chapter 1: A Tutorial Introduction', 'Chapter 4: Functions and Program Structure'],
    ['Chapter 2: Types, Operators, and Expressions', 'Chapter 5: Pointers and Arrays'],
    ['Chapter 5: Pointers and Arrays', 'Chapter 6: Structures'],
  ],
  projects: [
    ['The brief', 'The chains'],
    ['The chains', 'What can go wrong'],
    ['The brief', 'What can go wrong'],
  ],
};

const seeOf = new Map(SEE.map(([subject, group, topic, to]) => [`${subject}|${group}|${topic}`, to]));

function board(subject, key, groups) {
  const notes = [];
  const links = [];
  const seen = new Map(); // "group|topic" -> card id
  const groupIds = new Map();
  groups.forEach((entry, row) => {
    const gx = 60 + (row % 3) * COL;
    const gy = 60 + Math.floor(row / 3) * ROW;
    const group = {
      id: id('g'),
      class: 'index',
      title: entry.group,
      text: `${entry.topics.length} topics`,
      subcategory: subject,
      parentId: null,
      x: gx,
      y: gy,
      w: 260,
      h: 170,
      color: PALETTE[row % PALETTE.length],
      info: '',
      order: [],
    };
    notes.push(group);
    groupIds.set(entry.group, group.id);
    entry.topics.forEach(([title, detail], at) => {
      // Three columns of five. The board hides these cards until the group
      // opens, and the group view draws them at these points.
      const col = Math.floor(at / 5);
      const line = at % 5;

      const card = {
        id: id('c'),
        class: 'note',
        title,
        text: seeOf.has(`${key}|${entry.group}|${title}`)
          ? `${detail}\n\nSee also: ${seeOf.get(`${key}|${entry.group}|${title}`)}`
          : detail,
        subcategory: entry.group,
        tags: [key],
        parentId: group.id,
        x: gx + 300 + col * (TOPIC_W + 24),
        y: gy + 20 + line * (TOPIC_H + 22),
        w: TOPIC_W,
        h: TOPIC_H,
        color: group.color,
        info: '',
      };
      notes.push(card);
      group.order.push(card.id);
      seen.set(`${entry.group}|${title}`, card.id);
    });
  });
  const link = (from, to) => {
    if (!from || !to) return;
    links.push({
      id: id('l'),
      no: links.length + 1,
      from,
      to,
      two: false,
      fromAnchor: '',
      toAnchor: '',
      ...LINK,
      color: ['#1971c2', '#c2410c', '#2f9e44'][links.length % 3],
    });
  };
  for (const [groupName, fromTitle, toTitle] of [...(LINKS[key] || []), ...(CHAINS[key] || [])]) {
    link(seen.get(`${groupName}|${fromTitle}`), seen.get(`${groupName}|${toTitle}`));
  }
  for (const [fromGroup, toGroup] of GROUP_LINKS[key] || []) {
    link(groupIds.get(fromGroup), groupIds.get(toGroup));
  }
  return {
    page: {
      id: id('p'),
      name: key === 'books' ? 'The C Programming Language' : subject,
      parentId: null,
      notes,
      ink: [],
      links,
      frames: [],
    },
    cards: notes.length,
    strings: links.length,
  };
}

const BOOKS = [
  { key: 'computers', name: 'Computers', color: '#6fb3ff', groups: computers },
  { key: 'security', name: 'Computer Security', color: '#ef6f6c', groups: security },
  { key: 'web', name: 'Web Development', color: '#8ad07a', groups: web },
  { key: 'books', name: 'Books', color: '#9b8cff', groups: books },
  { key: 'projects', name: 'Moving the workshop', color: '#f4a7b9', groups: projects },
];

const binder = {
  id: 'bd-test-library',
  name: 'Computers · Security · Web · Projects',
  color: '#ffd166',
  note: 'A test library: three subjects, eight groups each, fifteen topics in each group, a book, and a project with its thought chains.',
};

const notebooks = [];
const report = [];
for (const book of BOOKS) {
  const built = board(book.name, book.key, book.groups);
  notebooks.push({
    id: `nb-test-${book.key}`,
    name: book.name,
    color: book.color,
    binderId: binder.id,
    sections: [{ id: `sec-test-${book.key}`, name: 'Topics', pages: [built.page] }],
  });
  report.push(`${book.name}: ${built.cards} cards, ${built.strings} strings`);
}

const out = new URL('./library.json', import.meta.url);
await writeFile(out, JSON.stringify({ binder, notebooks }, null, 0));
console.log(report.join('\n'));
console.log('wrote library.json next to this script');

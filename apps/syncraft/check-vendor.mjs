// Checks that Syncraft keeps its browser keys to itself.
//
// The two shared Craft scripts are third-party files. Syncraft adds one local
// change to each: the script tag carries data-store-prefix="syncraft.", and the
// script puts that prefix on every key it saves. A new copy of a vendor file
// drops the change, and then the colour palettes and the paste mode would mix
// with another app on the same web address.
//
// Run: node check-vendor.mjs

import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const problems = [];
const html = await read('./index.html');

for (const name of ['craft-color-tool.js', 'craft-editor.js']) {
  const tag = html.match(new RegExp(`<script[^>]*${name.replaceAll('.', '\\.')}[^>]*>`));
  if (!tag) {
    problems.push(`${name}: not loaded in index.html`);
    continue;
  }
  if (!/data-store-prefix="syncraft\."/.test(tag[0])) {
    problems.push(`${name}: the script tag lost data-store-prefix="syncraft."`);
  }
  const src = await read(`./js/vendor/${name}`);
  if (!src.includes('LS_PREFIX')) {
    problems.push(`${name}: the local LS_PREFIX change is gone (the file was replaced?)`);
  }
}

if (problems.length) {
  console.error('The vendor prefix is not in place:');
  for (const problem of problems) console.error('  ' + problem);
  console.error('Put back the local change before you ship this copy.');
  process.exit(1);
}

console.log('Vendor prefix OK: both scripts read data-store-prefix="syncraft."');

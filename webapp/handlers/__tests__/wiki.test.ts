/**
 * The pages in wiki/ are written by hand. These tests fail when the code has a
 * row type, a live message or a notification kind that its page leaves out, or
 * the other way round, and when a link leads nowhere.
 */
import fs from 'fs';
import path from 'path';
import { NOTIFICATION_KINDS } from 'notification-service';
import { WEBAPP, packages } from './sources.js';

const ROOT = path.join(WEBAPP, '..');
const WIKI = path.join(ROOT, 'wiki');
const REPO = /https:\/\/github\.com\/Mabritoj\/Filacrypt\/(?:blob|tree)\/main\/([^)#\s]+)/g;

const files = fs.readdirSync(WIKI);
const read = (file: string) => fs.readFileSync(path.join(WIKI, file), 'utf8');
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((match) => match[1]);
const unique = (values: readonly string[]) => [...new Set(values)].sort();

const codeOf = (tier: string) => packages.filter((pkg) => pkg.tier === tier).flatMap((pkg) => pkg.sources.map(({ text }) => text)).join('\n');

it('the Database page lists exactly the types of rows there are', () => {
  const types = unique(all(codeOf('domain'), /(?:\btype|':type'): '([A-Z_]+)'/g));
  expect(types).toContain('SPOOL');
  expect(all(read('Database.md'), /^\| `([A-Z_]+)` \| `/gm).sort()).toEqual(types);
});

it('the Live updates page lists exactly the messages there are', () => {
  const messages = unique(all(codeOf('domain'), /type: '(\w+\.changed)'/g));
  expect(messages).toContain('spool.changed');
  expect(all(read('Live-updates.md'), /^\| `(\w+\.changed)` \|/gm).sort()).toEqual(messages);
});

it('the Notifications page lists exactly the kinds there are', () => {
  expect(all(read('Notifications.md'), /^\| \*\*[^|]+\| `(\w+)` \|/gm).sort()).toEqual(unique(NOTIFICATION_KINDS));
});

it.each(files)('every link in %s leads somewhere', (file) => {
  const text = read(file);
  const pages = all(text, /\]\((?!https:)([^)#]+)[^)]*\)/g);
  expect(pages.filter((page) => !files.includes(page))).toEqual([]);
  expect(all(text, REPO).filter((target) => !fs.existsSync(path.join(ROOT, target)))).toEqual([]);
});

it.each(['_Sidebar.md', 'Home.md'])('%s links to every page', (index) => {
  const pages = files.filter((file) => !file.startsWith('_') && file !== index);
  const linked = unique(all(read(index), /\]\((?!https:)([^)#]+)\)/g)).filter((page) => page !== index);
  expect(linked).toEqual(pages.sort());
});

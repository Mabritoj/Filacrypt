/**
 * The pages in wiki/ are written by hand. These tests fail when the code has a
 * row type, a field, a route, a function, a live message or a notification kind
 * that its page leaves out, or the other way round, and when a link or a
 * picture leads nowhere.
 */
import fs from 'fs';
import path from 'path';
import { NOTIFICATION_KINDS } from 'notification-service';
import { functions, packages, WEBAPP } from './sources.js';

const ROOT = path.join(WEBAPP, '..');
const WIKI = path.join(ROOT, 'wiki');
const REPO = /https:\/\/github\.com\/Mabritoj\/Filacrypt\/(?:blob|tree)\/main\/([^)#\s]+)/g;

const files = fs.readdirSync(WIKI).filter((file) => file.endsWith('.md'));
const pictures = fs.readdirSync(path.join(WIKI, 'images')).map((file) => `images/${file}`);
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

it('the Notification rules page lists exactly the kinds there are', () => {
  expect(all(read('Notification-rules.md'), /^\| \*\*[^|]+\| `(\w+)` \|/gm).sort()).toEqual(unique(NOTIFICATION_KINDS));
});

it('the Backend page lists exactly the functions there are', () => {
  expect(all(read('Backend.md'), /^\| `filacrypt-([\w-]+)` \|/gm).sort()).toEqual(functions.map(({ handler }) => handler).sort());
});

it('the API page lists exactly the routes there are', () => {
  const WORKSPACE = '/workspaces/{workspaceId}';
  const short = (routeKey: string) => (routeKey.endsWith(WORKSPACE) ? routeKey : routeKey.replace(WORKSPACE, ''));
  const routes = functions.flatMap((fn) => fn.routes).filter((routeKey) => routeKey !== 'GET /health');
  expect(all(read('API.md'), /^\| `([A-Z]+ \/\S+)` \|/gm).sort()).toEqual(routes.map(short).sort());
});

describe('the Database fields page', () => {
  /** An interface's own fields, with a star for the ones that are always there. */
  const fieldsOf = (service: string, name: string) => {
    const source = packages.find((pkg) => pkg.name === service)!.sources.map(({ text }) => text).join('\n');
    const body = new RegExp(`interface ${name}\\b[^{]*\\{(.*?)^\\}`, 'ms').exec(source)![1];
    return [...body.matchAll(/^ {2}(\w+)(\??):/gm)].map(([, field, optional]) => (optional ? field : `${field} *`));
  };
  const section = (type: string) => new RegExp(`^## \`${type}\`$(.*?)(?=^## )`, 'ms').exec(read('Database-fields.md'))![1];
  /** Only the tables with a type for each field: the others are about what's inside one. */
  const listed = (type: string) =>
    all(section(type), /^(\|[^|\n]+)\|[^|\n]*\|[^\n]*\|$/gm).flatMap((cell) => [...cell.matchAll(/`(\w+)`( \*)?/g)].map(([, field, star = '']) => field + star));

  it.each([
    ['SPOOL', fieldsOf('spool-service', 'Spool')],
    ['USAGE_EVENT', fieldsOf('usage-service', 'UsageEvent')],
    ['PRINTER', fieldsOf('printer-service', 'Printer')],
    ['SLOT', [...fieldsOf('printer-service', 'LoadedSlot'), ...fieldsOf('printer-service', 'SlotItem')]],
    ['PRINT', [...fieldsOf('print-service', 'Print'), ...fieldsOf('print-service', 'PrintItem')]],
    ['NEEDSPOOL', fieldsOf('print-service', 'WaitingPart')],
    ['PROJECT', [...fieldsOf('project-service', 'Project'), ...fieldsOf('project-service', 'ProjectItem')]],
    ['PROJECTFILE', fieldsOf('project-service', 'ProjectFile')],
    ['WORKSPACE', fieldsOf('workspace-service', 'Workspace')],
    ['MEMBERSHIP', fieldsOf('member-service', 'WorkspaceMember').filter((field) => !/^(userId|name|email) /.test(field))],
    ['CONNECTION', [...fieldsOf('connection-service', 'Connection').filter((field) => field !== 'printers *'), ...fieldsOf('connection-service', 'ConnectionItem')]],
    ['USER', fieldsOf('user-service', 'UserProfile')],
  ])('lists exactly the fields of %s', (type, fields) => {
    expect(listed(type).sort()).toEqual(fields.sort());
  });
});

it.each(files)('every link in %s leads somewhere', (file) => {
  const text = read(file);
  const pages = all(text, /\]\((?!https:)([^)#]+)[^)]*\)/g);
  expect(pages.filter((page) => !files.includes(page) && !pictures.includes(page))).toEqual([]);
  expect(all(text, REPO).filter((target) => !fs.existsSync(path.join(ROOT, target)))).toEqual([]);
});

it('every link to a part of a page finds its heading', () => {
  // As GitHub does it: lower case, no punctuation, dashes for spaces.
  const headings = (file: string) => all(read(file), /^#+ (.+)$/gm).map((text) => text.toLowerCase().replace(/[^\w\s-]/g, '').replace(/ /g, '-'));
  const broken = files.flatMap((file) =>
    [...read(file).matchAll(/\]\(([\w-]+\.md)?#([^)]+)\)/g)]
      .filter(([, page = file, heading]) => !headings(page).includes(heading))
      .map(([link]) => `${file}: ${link}`),
  );
  expect(broken).toEqual([]);
});

it('every picture is on a page', () => {
  const shown = unique(files.flatMap((file) => all(read(file), /!\[[^\]]+\]\(([^)]+)\)/g)));
  expect(shown).toEqual(pictures.sort());
});

it.each(['_Sidebar.md', 'Home.md'])('%s links to every page', (index) => {
  const pages = files.filter((file) => !file.startsWith('_') && file !== index);
  const linked = unique(all(read(index), /\]\(([\w-]+\.md)\)/g)).filter((page) => page !== index);
  expect(linked).toEqual(pages.sort());
});

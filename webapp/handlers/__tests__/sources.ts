/**
 * The backend's own source files, for the tests that check how it's put
 * together: every handler, every shared layer package and template.yaml. All of
 * it is read from disk, so a new handler or package is covered without a change
 * to any test.
 */
import fs from 'fs';
import path from 'path';

export const WEBAPP = path.join(__dirname, '..', '..');
const HANDLERS = path.join(WEBAPP, 'handlers');
const LAYER_SRC = path.join(WEBAPP, 'layers', 'common', 'src');

/**
 * - domain: domain services (one per domain; business rules)
 * - data: the only packages that create AWS clients
 * - shared: utilities any tier may use
 */
export type Tier = 'domain' | 'data' | 'shared';
const TIERS: Tier[] = ['domain', 'data', 'shared'];

export interface Source {
  /** Relative to webapp/, for failure messages. */
  file: string;
  text: string;
}

const isSource = (name: string) => name.endsWith('.ts') && !/\.(test|d)\.ts$/.test(name);

function sourcesIn(dir: string): Source[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ['node_modules', '__tests__'].includes(entry.name) ? [] : sourcesIn(full);
    return isSource(entry.name) ? [{ file: path.relative(WEBAPP, full), text: fs.readFileSync(full, 'utf8') }] : [];
  });
}

export interface HandlerSources {
  name: string;
  index: Source;
  orchestrators: Source[];
  util: Source[];
  /** Everything directly in the handler's folder besides index.ts. */
  rootFiles: string[];
  all: Source[];
}

export const handlers: HandlerSources[] = fs
  .readdirSync(HANDLERS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(HANDLERS, entry.name, 'index.ts')))
  .map(({ name }) => {
    const all = sourcesIn(path.join(HANDLERS, name));
    const under = (folder: string) => all.filter(({ file }) => file.startsWith(path.join('handlers', name, folder) + path.sep));
    return {
      name,
      index: all.find(({ file }) => file === path.join('handlers', name, 'index.ts'))!,
      orchestrators: under('orchestrators'),
      util: under('util'),
      rootFiles: fs.readdirSync(path.join(HANDLERS, name)).filter((file) => isSource(file) && file !== 'index.ts'),
      all,
    };
  });

export interface PackageSources {
  name: string;
  tier: Tier;
  dir: string;
  sources: Source[];
}

/** Every shared layer package: layers/common/src/<tier>/<package>/. Its tier is the folder it sits in. */
export const packages: PackageSources[] = TIERS.flatMap((tier) =>
  fs
    .readdirSync(path.join(LAYER_SRC, tier), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({ name, tier, dir: path.join(LAYER_SRC, tier, name), sources: sourcesIn(path.join(LAYER_SRC, tier, name)) })),
);

export const packageNames = (...tiers: Tier[]): string[] =>
  packages.filter(({ tier }) => tiers.length === 0 || tiers.includes(tier)).map(({ name }) => name);

/** The modules a source loads at run time. Type-only imports leave nothing behind, so they don't count. */
export function importsOf({ text }: Source): string[] {
  const statements = text.matchAll(/^(?:import|export)\s+(?!type\s)(?:[^;'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm);
  const dynamic = text.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]/g);
  return [...statements, ...dynamic].map((match) => match[1]);
}

/** The files among `sources` that break a rule. Expect it to equal []. */
export const filesWhere = (sources: Source[], breaksRule: (source: Source) => boolean): string[] =>
  sources.filter(breaksRule).map(({ file }) => file);

export const template = fs.readFileSync(path.join(WEBAPP, 'template.yaml'), 'utf8');

export interface FunctionTemplate {
  /** Its folder under handlers/. */
  handler: string;
  external: string[];
  env: string[];
  /** "METHOD /path", as in API Gateway's routeKey. */
  routes: string[];
  /** The ones behind the permission authorizer. */
  authorizedRoutes: string[];
}

/** What template.yaml says about each function. */
export const functions: FunctionTemplate[] = template.split(/\n(?=  \w+:\n    Type: )/).flatMap((block) => {
  const handler = /CodeUri: handlers\/([\w-]+)\//.exec(block)?.[1];
  if (!handler) return [];
  const external = /        External:\n((?:          - [\w-]+\n?)+)/.exec(block)?.[1] ?? '';
  const variables = /      Environment:\n        Variables:\n((?:          .*\n)+)/.exec(block)?.[1] ?? '';
  const events = [...block.matchAll(/ {12}Path: (\S+)\n {12}Method: (\w+)(?:\n {12}Auth:\n {14}Authorizer: (\w+))?/g)].map(
    ([, route, method, authorizer]) => ({ routeKey: `${method.toUpperCase()} ${route}`, authorizer }),
  );
  return [
    {
      handler,
      external: [...external.matchAll(/- ([\w-]+)/g)].map((match) => match[1]).sort(),
      env: [...variables.matchAll(/^ {10}(\w+):/gm)].map((match) => match[1]),
      routes: events.map(({ routeKey }) => routeKey),
      authorizedRoutes: events.filter(({ authorizer }) => authorizer === 'PermissionAuthorizer').map(({ routeKey }) => routeKey),
    },
  ];
});

/** The routes template.yaml sends to a handler, sorted. */
export const routesTo = (handler: string): string[] => functions.find((fn) => fn.handler === handler)!.routes.slice().sort();

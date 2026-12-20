/**
 * Structural rules for correlation IDs, across every handler and the shared
 * layer (behaviour is covered by correlation.test.ts):
 *
 * - each web layer gets its ID from correlationIdFor (API Gateway's request
 *   ID; never a caller's header) and runs the request inside
 *   runWithCorrelationId, so every log line is tagged;
 * - nothing below the web layer passes the ID around for logging: services
 *   take no correlationId parameter, and no logger call sets it by hand.
 */
import fs from 'fs';
import path from 'path';
import { packageDir, packagesIn } from './layer-packages.js';

const HANDLERS = path.join(__dirname, '..');
const handlerNames = fs
  .readdirSync(HANDLERS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(HANDLERS, entry.name, 'index.ts')))
  .map((entry) => entry.name)
  .sort();

/** Cognito trigger events carry no request ID, so that handler generates its own. */
const NO_REQUEST_ID = ['cognito-triggers'];

const read = (p: string) => fs.readFileSync(p, 'utf8');
const sourcesUnder = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ['node_modules', '__tests__'].includes(entry.name) ? [] : sourcesUnder(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.d.ts') ? [full] : [];
  });

it('finds every handler', () => {
  expect(handlerNames).toEqual(['chat', 'cognito-triggers', 'health', 'identity', 'permission-authorizer', 'workspace']);
});

describe.each(handlerNames)('%s web layer', (name) => {
  const src = read(path.join(HANDLERS, name, 'index.ts'));

  it('runs each request inside runWithCorrelationId', () => {
    expect(src).toMatch(/import \{[^}]*\brunWithCorrelationId\b[^}]*\} from 'logger'/);
    expect(src).toMatch(/\brunWithCorrelationId\(correlationId,/);
  });

  it("never reads a caller's x-correlation-id request header", () => {
    // Request headers arrive lowercased; the response header X-Correlation-Id is expected.
    expect(src).not.toMatch(/['"]x-correlation-id['"]/);
  });

  if (NO_REQUEST_ID.includes(name)) {
    it('generates its ID (its events carry no request ID)', () => {
      expect(src).toMatch(/const correlationId = randomUUID\(\);/);
    });
  } else {
    it("takes its ID from correlationIdFor (API Gateway's request ID), not its own UUID", () => {
      expect(src).toMatch(/const correlationId = correlationIdFor\(\w+\);/);
      expect(src).not.toMatch(/randomUUID/);
    });
  }
});

describe('below the web layer, the ID is never passed around for logging', () => {
  const domainSources = packagesIn('domain').flatMap((name) => sourcesUnder(packageDir(name)));
  const allSources = [
    ...handlerNames.flatMap((name) => sourcesUnder(path.join(HANDLERS, name))),
    ...packagesIn('domain').flatMap((name) => sourcesUnder(packageDir(name))),
    ...packagesIn('data').flatMap((name) => sourcesUnder(packageDir(name))),
  ];

  it.each(domainSources.map((file) => [path.relative(HANDLERS, file), file]))('%s takes no correlationId', (_rel, file) => {
    expect(read(file)).not.toMatch(/\bcorrelationId\b/);
  });

  it.each(allSources.map((file) => [path.relative(HANDLERS, file), file]))('%s sets no correlationId in a log call', (_rel, file) => {
    // The logger adds the request's ID itself; setting it by hand could tag a line with the wrong one.
    expect(read(file)).not.toMatch(/logger\.(info|warning|error)\([^;]*\bcorrelationId\b/s);
  });
});

describe('every layer writes an entry and a finish line', () => {
  it.each(handlerNames)('%s web layer brackets each request with traceRequest', (name) => {
    expect(read(path.join(HANDLERS, name, 'index.ts'))).toMatch(/\btraceRequest\(logger,/);
  });

  const orchestrators = handlerNames.flatMap((name) => {
    const dir = path.join(HANDLERS, name, 'orchestrators');
    return fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => [`${name}/${f}`, path.join(dir, f)])
      : [];
  });

  it('finds the orchestrators', () => {
    expect(orchestrators.length).toBeGreaterThanOrEqual(22);
  });

  it.each(orchestrators)('orchestrator %s is wrapped in traceAsync under its own name', (_rel, file) => {
    const name = path.basename(file, '.ts');
    expect(read(file)).toContain(`export const ${name} = traceAsync(logger, 'orchestrator', '${name}',`);
  });

  it.each(packagesIn('domain'))('service %s traces every method of its class', (name) => {
    const src = read(path.join(packageDir(name), 'index.ts'));
    const classes = [...src.matchAll(/^export class (\w+)/gm)].map((m) => m[1]);
    expect(classes.length).toBeGreaterThan(0);
    for (const cls of classes) expect(src).toContain(`traceMethods(${cls}, logger, '${cls}');`);
  });

  it.each(packagesIn('data'))('data-tier package %s traces its AWS calls', (name) => {
    expect(read(path.join(packageDir(name), 'index.ts'))).toMatch(/\btraceAsync\(logger, 'data',/);
  });
});

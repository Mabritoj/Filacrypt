/**
 * Executable form of the backend's layering rules, for every handler and every
 * shared package at once:
 *
 *   web layer (index.ts) -> orchestrators/ -> domain services -> data tier
 *
 * Structural, not behavioural: these fail when a change breaks a rule, so drift
 * is caught in review rather than in production. Each test lists the files that
 * break its rule.
 */
import fs from 'fs';
import path from 'path';
import { filesWhere, handlers, importsOf, packageNames, packages, type Source } from './sources.js';

const SERVICES = packageNames('domain');
const DATA = packageNames('data');

/** Services a service may depend on. These two are Domain Facades; the rest stand alone. */
const FACADES: Record<string, string[]> = {
  'account-service': ['member-service', 'notification-service', 'usage-service', 'user-service', 'workspace-service'],
  'tool-service': ['member-service', 'print-service', 'printer-service', 'project-service', 'spool-service', 'usage-service', 'workspace-service'],
};

const importsAny = (names: string[]) => (source: Source) => importsOf(source).some((name) => names.includes(name));
const importsSdk = (source: Source) => importsOf(source).some((name) => /^@(aws-sdk|anthropic-ai)\//.test(name));
const reachesData = (source: Source) =>
  importsAny(DATA)(source) || importsSdk(source) || /new\s+\w*(Client|Command)\(/.test(source.text);
const baseName = ({ file }: Source) => path.basename(file, '.ts');

const indexes = handlers.map(({ index }) => index);
const orchestrators = handlers.flatMap((handler) => handler.orchestrators);
const handlerSources = handlers.flatMap(({ all }) => all);
const inTier = (tier: string) => packages.filter((pkg) => pkg.tier === tier);
const domainSources = inTier('domain').flatMap(({ sources }) => sources);

it('finds the handlers, orchestrators and packages it checks', () => {
  expect(handlers.map(({ name }) => name)).toEqual([
    'chat', 'cognito-triggers', 'health', 'identity', 'model-cleanup', 'permission-authorizer', 'projects', 'workspace',
  ]);
  expect(handlers.filter((handler) => handler.orchestrators.length === 0)).toEqual([]);
  expect(packages.filter(({ sources }) => sources.length === 0)).toEqual([]);
  expect(SERVICES).toHaveLength(15);
});

describe('web layer', () => {
  it.each(handlers.map(({ name }) => name))('%s exports a handler', (name) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded lazily so a broken index fails this test, not the file
    expect(typeof require(`../${name}/index`).handler).toBe('function');
  });

  it('only routes: it uses no domain service and defines no workflow of its own', () => {
    expect(filesWhere(indexes, importsAny(SERVICES))).toEqual([]);
    expect(filesWhere(indexes, ({ text }) => /(function\s+handle[A-Z])|(const\s+handle[A-Z]\w*\s*=)/.test(text))).toEqual([]);
  });

  it.each(handlers)('$name calls each of its orchestrators', ({ index, orchestrators: own }) => {
    const wired = importsOf(index).flatMap((name) => /^\.\/orchestrators\/(\w+)\.js$/.exec(name)?.[1] ?? []);
    expect(wired.sort()).toEqual(own.map(baseName));
    expect(wired.filter((name) => !new RegExp(String.raw`\bawait\s+${name}\(`).test(index.text))).toEqual([]);
  });
});

describe('orchestrators', () => {
  it.each(orchestrators.map((source) => [baseName(source), source.file]))('%s exports one async function, named after its file', (name, file) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- dynamic per-file load
    const module = require(path.join('../..', file));
    expect(Object.keys(module)).toEqual([name]);
    expect(module[name].constructor.name).toBe('AsyncFunction');
  });

  it('never call one another', () => {
    expect(filesWhere(orchestrators, (source) => importsOf(source).some((name) => /^\.\/handle/.test(name)))).toEqual([]);
  });
});

describe('handlers as a whole', () => {
  it('reach data only through domain services', () => {
    expect(filesWhere(handlerSources, reachesData)).toEqual([]);
  });

  it('keep no service or other code of their own outside orchestrators/ and util/', () => {
    expect(handlers.filter(({ rootFiles }) => rootFiles.some((file) => file !== 'types.ts')).map(({ name }) => name)).toEqual([]);
    expect(filesWhere(handlerSources, ({ file }) => /-(service|lookup)\.ts$/.test(file))).toEqual([]);
  });

  it('import shared code by package name, never by path', () => {
    expect(filesWhere(handlerSources, (source) => importsOf(source).some((name) => /layers\/|\/opt\/nodejs/.test(name)))).toEqual([]);
  });

  it('log through the structured logger', () => {
    expect(filesWhere([...handlerSources, ...domainSources], ({ text }) => /console\.(log|error|warn|info)\(/.test(text))).toEqual([]);
  });

  it('verify tokens in the web layer only', () => {
    expect(filesWhere(handlerSources, importsAny(['workspace-auth']))).toEqual([
      path.join('handlers', 'chat', 'index.ts'),
      path.join('handlers', 'permission-authorizer', 'index.ts'),
    ]);
  });
});

describe('shared packages', () => {
  it('are published under their folder name, whatever tier they are in', () => {
    const misnamed = packages.filter(({ dir, name }) => {
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      return manifest.name !== name || manifest.main !== 'index.js' || !fs.existsSync(path.join(dir, 'index.ts'));
    });
    expect(misnamed.map(({ name }) => name)).toEqual([]);
    expect(new Set(packageNames()).size).toBe(packages.length);
  });

  it('never depend on a handler, or on another package by path', () => {
    const sources = packages.flatMap((pkg) => pkg.sources);
    expect(filesWhere(sources, (source) => importsOf(source).some((name) => /handlers\/|^\.\.\//.test(name)))).toEqual([]);
  });

  it('every service is in the domain tier', () => {
    expect(packageNames('data', 'shared').filter((name) => name.endsWith('-service'))).toEqual([]);
  });

  it('only the data tier uses an AWS or Bedrock SDK, and it uses no service', () => {
    const elsewhere = [...inTier('domain'), ...inTier('shared')].flatMap(({ sources }) => sources);
    expect(filesWhere(elsewhere, importsSdk)).toEqual([]);
    expect(filesWhere(inTier('data').flatMap(({ sources }) => sources), importsAny(SERVICES))).toEqual([]);
  });

  it('shared utilities depend on neither data nor services', () => {
    expect(filesWhere(inTier('shared').flatMap(({ sources }) => sources), importsAny([...DATA, ...SERVICES]))).toEqual([]);
  });

  it('AWS clients are created on first use, never while a function starts', () => {
    const eager = /^(?:export\s+)?(?:const|let)\s+\w+[^=\n]*=[^\n]*new\s+(?:\w*Client|AnthropicBedrock)\(/m;
    expect(filesWhere(inTier('data').flatMap(({ sources }) => sources), ({ text }) => eager.test(text))).toEqual([]);
  });
});

describe('domain services', () => {
  it('raise domain errors and leave HTTP responses to the handlers', () => {
    expect(
      filesWhere(domainSources, (source) => importsAny(['http-response'])(source) || /statusCode:\s*\d{3}/.test(source.text)),
    ).toEqual([]);
  });

  it.each(inTier('domain'))('$name uses no other service, unless it is their facade', ({ name, sources }) => {
    const used = new Set(sources.flatMap(importsOf).filter((imported) => SERVICES.includes(imported)));
    expect([...used].sort()).toEqual(FACADES[name] ?? []);
  });

  it('take what they depend on through the constructor, so tests can replace it', () => {
    const takesNothing = domainSources.filter(
      ({ text }) => /^export class /m.test(text) && !/^ {2}constructor\(\{[^}]+\}: /m.test(text),
    );
    expect(takesNothing.map(({ file }) => file)).toEqual([]);
  });

  it('only assistant-service talks to the model', () => {
    expect(packages.filter(({ sources }) => sources.some(importsAny(['assistant-model']))).map(({ name }) => name)).toEqual([
      'assistant-service',
    ]);
  });
});

describe('tracing', () => {
  /** Not API calls, so they carry no request ID and get one of their own. */
  const generateTheirOwn = ['cognito-triggers', 'model-cleanup'];

  it.each(handlers)("$name tags every log line of a request with the backend's own ID", ({ name, index }) => {
    expect(index.text).toMatch(generateTheirOwn.includes(name) ? /const correlationId = randomUUID\(\);/ : /const correlationId = correlationIdFor\(\w+\);/);
    expect(index.text).toMatch(/\brunWithCorrelationId\(correlationId,/);
    expect(index.text).toMatch(/\btraceRequest\(logger,/);
    // Request headers arrive lowercased; the response header X-Correlation-Id is expected.
    expect(index.text).not.toMatch(/['"]x-correlation-id['"]/);
  });

  it('nothing below the web layer passes the ID around: the logger adds it', () => {
    const below = [...handlerSources, ...[...inTier('domain'), ...inTier('data')].flatMap(({ sources }) => sources)];
    expect(filesWhere(domainSources, ({ text }) => /\bcorrelationId\b/.test(text))).toEqual([]);
    expect(filesWhere(below, ({ text }) => /logger\.(info|warning|error)\([^;]*\bcorrelationId\b/s.test(text))).toEqual([]);
  });

  it('every orchestrator, service and data call writes an entry and a finish line', () => {
    const untraced = (sources: Source[], line: (source: Source) => string[]) =>
      filesWhere(sources, (source) => line(source).some((expected) => !source.text.includes(expected)));
    const classesIn = ({ text }: Source) => [...text.matchAll(/^export class (\w+)/gm)].map((match) => match[1]);

    expect(untraced(orchestrators, (source) => [`export const ${baseName(source)} = traceAsync(logger, 'orchestrator', '${baseName(source)}',`])).toEqual([]);
    expect(untraced(domainSources, (source) => classesIn(source).map((name) => `traceMethods(${name}, logger, '${name}');`))).toEqual([]);
    expect(inTier('data').filter(({ sources }) => !sources.some(({ text }) => /\btraceAsync\(logger, 'data',/.test(text)))).toEqual([]);
  });
});

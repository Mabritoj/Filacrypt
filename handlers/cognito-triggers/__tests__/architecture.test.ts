/**
 * Executable form of the layering rules for the Cognito trigger: web layer
 * (index.ts) -> orchestrators/ -> pure util/. It has no domain data, so it uses
 * no domain service and must never reach a data layer or an SDK.
 */
import fs from 'fs';
import path from 'path';
import { packagesIn } from '../../__tests__/layer-packages.js';

const ROOT = path.join(__dirname, '..');
const ORCHESTRATORS = path.join(ROOT, 'orchestrators');

/** Matches `import ... from 'x'`, `import 'x'`, `require('x')` and `import('x')` for a module pattern. */
const importOf = (module: string) =>
  new RegExp(String.raw`(?:from\s+|import\s*\(?\s*|require\(\s*)['"]${module}['"]`);

const dataLayerPattern = importOf(`(?:/opt/nodejs/)?(?:${packagesIn('data').join('|')})`);
const servicePattern = importOf(`(?:${packagesIn('domain').join('|')})`);
// `import type` from aws-lambda is types only and allowed.
const sdkPattern = importOf('@(?:aws-sdk|anthropic-ai)/[^\'"]+');

const read = (p: string) => fs.readFileSync(p, 'utf8');
const tsFiles = (dir: string) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts')).sort()
    : [];

const orchestratorFiles = tsFiles(ORCHESTRATORS);
const utilFiles = tsFiles(path.join(ROOT, 'util'));
const indexSrc = read(path.join(ROOT, 'index.ts'));
const handlerBody = indexSrc.slice(indexSrc.indexOf('export const handler'));
const allSources: [string, string][] = [
  ['index.ts', indexSrc],
  ...orchestratorFiles.map((f): [string, string] => [`orchestrators/${f}`, read(path.join(ORCHESTRATORS, f))]),
  ...utilFiles.map((f): [string, string] => [`util/${f}`, read(path.join(ROOT, 'util', f))]),
];

it('finds every file set it checks', () => {
  expect(orchestratorFiles.length).toBeGreaterThan(0);
  expect(utilFiles.length).toBeGreaterThan(1);
});

describe('web layer (index.ts)', () => {
  it('exports a handler', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded lazily so a broken index fails this test, not the file
    expect(typeof require('../index').handler).toBe('function');
  });

  it('defines no handle* function bodies and logs through the structured logger', () => {
    expect(indexSrc).not.toMatch(/(async\s+)?function\s+handle[A-Z]/);
    expect(indexSrc).not.toMatch(/const\s+handle[A-Z]\w*\s*=\s*(async\s*)?\(/);
    expect(indexSrc).not.toMatch(/console\.(log|error|warn|info)\(/);
  });

  it('has no dynamic imports: everything is bundled up front', () => {
    expect(indexSrc).not.toMatch(/import\(\s*['"]/);
  });
});

describe('orchestration layer', () => {
  it.each(orchestratorFiles)('%s exports exactly one async fn named after the file', (file) => {
    const expected = file.replace(/\.ts$/, '');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- dynamic per-file load
    const mod = require(path.join(ORCHESTRATORS, file));
    expect(Object.keys(mod)).toEqual([expected]);
    expect(mod[expected].constructor.name).toBe('AsyncFunction');
  });

  it.each(orchestratorFiles)('%s does not import another orchestrator', (file) => {
    expect(read(path.join(ORCHESTRATORS, file))).not.toMatch(importOf(String.raw`\./handle[A-Z][^'"]*`));
  });

  it('is wired 1:1 with index.ts: every file imported and invoked', () => {
    const imported = [...indexSrc.matchAll(/from\s+['"]\.\/orchestrators\/([A-Za-z0-9_]+)(?:\.js)?['"]/g)]
      .map((m) => m[1])
      .sort();
    expect(imported).toEqual(orchestratorFiles.map((f) => f.replace(/\.ts$/, '')));
    const uninvoked = imported.filter((name) => !new RegExp(String.raw`\bawait\s+${name}\s*\(`).test(handlerBody));
    expect(uninvoked).toEqual([]);
  });
});

describe('no data, no services', () => {
  it.each(allSources)('%s imports no data layer, domain service or SDK', (_file, src) => {
    expect(src).not.toMatch(dataLayerPattern);
    expect(src).not.toMatch(servicePattern);
    expect(src).not.toMatch(sdkPattern);
    expect(src).not.toMatch(/new\s+\w*Client\(/);
  });

  it('keeps nothing besides index.ts and types at the handler root', () => {
    expect(tsFiles(ROOT)).toEqual(['index.ts']);
  });
});

/**
 * Executable form of the four-tier layering rules for the identity handler:
 * web layer (index.ts) -> orchestrators/ -> domain services (layers/common)
 * -> data layer. Structural, not behavioural: these fail when a change breaks
 * a layering rule, so drift is caught in review rather than in production.
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..');
const ORCHESTRATORS = path.join(ROOT, 'orchestrators');

// Shared packages live in the common layer, one folder per package name.
const SHARED_ROOT = path.join(ROOT, '..', '..', 'layers', 'common', 'src');

// Domain services this handler depends on.
const SERVICE_LAYERS = ['assistant-service', 'member-service', 'spool-service', 'workspace-service'];

// Only services may import these: DynamoDB, the Cognito sign-in directory, and
// the Bedrock (Claude) model.
const DATA_LAYER_PACKAGES = ['data-layer', 'user-directory', 'assistant-model'];
const MODEL_PACKAGE = 'assistant-model';

// Services a service may depend on. None of chat's services has one.
const ALLOWED_SERVICE_DEPS: Record<string, string[]> = {};

/** Matches `import ... from 'x'`, `import 'x'`, `require('x')` and `import('x')` for a module pattern. */
const importOf = (module: string) =>
  new RegExp(String.raw`(?:from\s+|import\s*\(?\s*|require\(\s*)['"]${module}['"]`);

const dataLayerPattern = importOf(`(?:/opt/nodejs/)?(?:${DATA_LAYER_PACKAGES.join('|')})`);
// AWS and the Anthropic (Bedrock) SDK: only the data tier may import either.
const sdkPattern = importOf('@(?:aws-sdk|anthropic-ai)/[^\'"]+');
const bedrockSdkPattern = importOf('@anthropic-ai/[^\'"]+');

// True while a large handler is converted slice by slice. Chat was converted
// in one pass.
const LEGACY_IN_PROGRESS = false;

const read = (p: string) => fs.readFileSync(p, 'utf8');
const tsFiles = (dir: string) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts')).sort()
    : [];

const layerSources = (name: string): [string, string][] =>
  tsFiles(path.join(SHARED_ROOT, name)).map((file) => [`${name}/${file}`, read(path.join(SHARED_ROOT, name, file))]);

const orchestratorFiles = tsFiles(ORCHESTRATORS);
const utilFiles = tsFiles(path.join(ROOT, 'util'));
const indexSrc = read(path.join(ROOT, 'index.ts'));
const handlerBody = indexSrc.slice(indexSrc.indexOf('export const handler'));

const itFinal = LEGACY_IN_PROGRESS ? it.skip : it;

describe('web layer (index.ts)', () => {
  it('exports a handler', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded lazily so a broken index fails this test, not the file
    expect(typeof require('../index').handler).toBe('function');
  });

  itFinal('never touches the data layer or an SDK directly', () => {
    expect(indexSrc).not.toMatch(dataLayerPattern);
    expect(indexSrc).not.toMatch(sdkPattern);
    expect(indexSrc).not.toMatch(/\.send\(\s*new\s+\w+Command\(/);
  });

  itFinal('defines no handle* function bodies', () => {
    expect(indexSrc).not.toMatch(/(async\s+)?function\s+handle[A-Z]/);
    expect(indexSrc).not.toMatch(/const\s+handle[A-Z]\w*\s*=\s*(async\s*)?\(/);
  });

  it('imports no domain service (only orchestrators use them)', () => {
    for (const name of SERVICE_LAYERS) expect(indexSrc).not.toMatch(importOf(name));
  });

  it('logs through the structured logger', () => {
    expect(indexSrc).not.toMatch(/console\.(log|error|warn|info)\(/);
  });
});

// it.each throws on an empty table, so pin every table this file iterates.
it('finds every file set it checks', () => {
  expect(orchestratorFiles.length).toBeGreaterThan(0);
  expect(utilFiles.length).toBeGreaterThan(1);
  // Every service has source to check; a package may span several files.
  expect(SERVICE_LAYERS.filter((name) => layerSources(name).length === 0)).toEqual([]);
});

describe('orchestration layer', () => {

  it.each(orchestratorFiles)('%s exports exactly one async fn named after the file', (file) => {
    const expected = file.replace(/\.ts$/, '');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- dynamic per-file load
    const mod = require(path.join(ORCHESTRATORS, file));
    expect(Object.keys(mod)).toEqual([expected]);
    expect(mod[expected].constructor.name).toBe('AsyncFunction');
  });

  it.each(orchestratorFiles)('%s does not reach into the data layer or an SDK', (file) => {
    const src = read(path.join(ORCHESTRATORS, file));
    expect(src).not.toMatch(dataLayerPattern);
    expect(src).not.toMatch(sdkPattern);
  });

  it.each(orchestratorFiles)('%s imports domain services by package name', (file) => {
    // A relative path to a service would mean a handler-local copy crept back in.
    const src = read(path.join(ORCHESTRATORS, file));
    expect(src).not.toMatch(importOf(String.raw`\.\.?/[^'"]*-service(?:\.js)?`));
  });

  it.each(orchestratorFiles)('%s does not import another orchestrator', (file) => {
    const src = read(path.join(ORCHESTRATORS, file));
    expect(src).not.toMatch(importOf(String.raw`\./handle[A-Z][^'"]*`));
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

describe('service layer', () => {
  const serviceSources = SERVICE_LAYERS.flatMap(layerSources);

  it('leaves no domain service or data access behind in the handler', () => {
    const handlerSources = [...tsFiles(ROOT), ...utilFiles.map((f) => `util/${f}`)];
    expect(handlerSources.filter((f) => /-(service|lookup)\.ts$/.test(f))).toEqual([]);
    for (const file of handlerSources) {
      expect({ file, sdk: sdkPattern.test(read(path.join(ROOT, file))) }).toEqual({ file, sdk: false });
    }
  });

  it.each(SERVICE_LAYERS)('%s resolves by package name and exports a surface', (name) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- resolves through jest's moduleNameMapper
    expect(Object.keys(require(name)).length).toBeGreaterThan(0);
  });

  it.each(SERVICE_LAYERS)('%s is a layer package named after its folder', (name) => {
    const pkg = JSON.parse(read(path.join(SHARED_ROOT, name, 'package.json')));
    expect(pkg.name).toBe(name);
    expect(pkg.main).toBe('index.js');
    expect(fs.existsSync(path.join(SHARED_ROOT, name, 'index.ts'))).toBe(true);
  });

  it.each(serviceSources)('%s never depends on a handler', (_file, src) => {
    expect(src).not.toMatch(importOf(String.raw`[^'"]*handlers/[^'"]*`));
    expect(src).not.toMatch(importOf(String.raw`\.\./[^'"]*`));
  });

  it.each(serviceSources)('%s reaches AWS only through the data layer', (_file, src) => {
    expect(src).not.toMatch(sdkPattern);
  });

  it.each(serviceSources)('%s does not shape HTTP responses', (_file, src) => {
    // Services raise domain errors; only orchestrators build HTTP responses.
    expect(src).not.toMatch(importOf(String.raw`[^'"]*/response(?:\.js)?`));
    expect(src).not.toMatch(importOf('http-responses'));
    expect(src).not.toMatch(/statusCode:\s*\d{3}/);
  });

  it.each(serviceSources)('%s does not call another domain service', (file, src) => {
    // Cross-service coordination belongs in the orchestration layer.
    const own = file.split('/')[0];
    const deps = [...src.matchAll(/(?:from\s+|require\(\s*)['"](?:\/opt\/nodejs\/)?([a-z0-9-]+-service)['"]/g)]
      .map((m) => m[1])
      .filter((name) => name !== own && !(ALLOWED_SERVICE_DEPS[own] ?? []).includes(name));
    expect(deps).toEqual([]);
  });
});

describe('util layer', () => {
  it.each(utilFiles)('util/%s loads and exports something', (file) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- dynamic per-file load
    const mod = require(path.join(ROOT, 'util', file));
    expect(Object.keys(mod).length).toBeGreaterThan(0);
  });

  it.each(utilFiles.filter((f) => f !== 'logger.ts'))('util/%s stays pure (no data layer, no AWS clients)', (file) => {
    const src = read(path.join(ROOT, 'util', file));
    expect(src).not.toMatch(dataLayerPattern);
    expect(src).not.toMatch(sdkPattern);
    expect(src).not.toMatch(/new\s+\w*Client\(/);
  });
});

describe('Bedrock model (assistant-model)', () => {
  const modelSrc = read(path.join(SHARED_ROOT, MODEL_PACKAGE, 'index.ts'));
  const sharedPackages = fs
    .readdirSync(SHARED_ROOT)
    .filter((name) => fs.statSync(path.join(SHARED_ROOT, name)).isDirectory());

  it('is the only shared package that imports the Bedrock SDK', () => {
    const importers = sharedPackages.filter((name) => layerSources(name).some(([, src]) => bedrockSdkPattern.test(src)));
    expect(importers).toEqual([MODEL_PACKAGE]);
  });

  it('is reached only through assistant-service', () => {
    const importers = sharedPackages.filter((name) =>
      layerSources(name).some(([file, src]) => !file.endsWith('.test.ts') && importOf(MODEL_PACKAGE).test(src)),
    );
    expect(importers).toEqual(['assistant-service']);
  });

  it('builds its client on first use, never at module load', () => {
    expect(modelSrc).not.toMatch(/^(?:export\s+)?const\s+\w+\s*=\s*new\s+AnthropicBedrock\(/m);
    expect(modelSrc).toMatch(/\?\?=\s*new\s+AnthropicBedrock\(/);
  });

  it('assistant-service receives the model through its constructor', () => {
    const src = read(path.join(SHARED_ROOT, 'assistant-service', 'index.ts'));
    expect(src).toMatch(/constructor\(\{\s*model\s*\}:\s*\{\s*model\?:\s*AssistantModel\s*\}/);
  });
});

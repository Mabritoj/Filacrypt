/**
 * template.yaml must list every layer package a function imports as External.
 * esbuild bundles whatever isn't listed, so a missing name doesn't fail the
 * build: it silently ships a second copy of the package inside the function.
 */
import fs from 'fs';
import path from 'path';
import { allPackages } from './layer-packages.js';

const HANDLERS = path.join(__dirname, '..');
const template = fs.readFileSync(path.join(HANDLERS, '..', 'template.yaml'), 'utf8');

/** Each function's block in template.yaml, by its handler folder. */
const functions = template
  .split(/\n(?=  \w+:\n    Type: )/)
  .flatMap((block) => {
    const folder = /CodeUri: handlers\/([\w-]+)\//.exec(block)?.[1];
    if (!folder) return [];
    const list = /        External:\n((?:          - [\w-]+\n?)+)/.exec(block)?.[1] ?? '';
    return [{ folder, external: [...list.matchAll(/- ([\w-]+)/g)].map((match) => match[1]).sort() }];
  });

function sourcesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ['node_modules', '__tests__'].includes(entry.name) ? [] : sourcesUnder(full);
    return entry.name.endsWith('.ts') && !/\.(test|d)\.ts$/.test(entry.name) ? [full] : [];
  });
}

function layerImports(folder: string): string[] {
  const names = new Set(allPackages());
  const imported = sourcesUnder(path.join(HANDLERS, folder)).flatMap((file) =>
    // Type-only imports leave nothing to bundle.
    [...fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export) (?!type )[^;]*?from '([\w-]+)'/gm)].map((match) => match[1]),
  );
  return [...new Set(imported)].filter((name) => names.has(name)).sort();
}

it('finds every function', () => {
  expect(functions.map(({ folder }) => folder).sort()).toEqual(
    ['chat', 'cognito-triggers', 'health', 'identity', 'permission-authorizer', 'workspace'],
  );
});

it.each(functions)('$folder lists exactly the layer packages it imports', ({ folder, external }) => {
  expect(external).toEqual(layerImports(folder));
});

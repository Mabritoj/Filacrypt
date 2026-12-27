/**
 * openapi.yaml and docs/api.md are written by hand. These tests fail when the
 * code has a route, an error code or a spool field that they leave out, or the
 * other way round.
 */
import fs from 'fs';
import path from 'path';
import { SpoolService } from 'spool-service';
import { WEBAPP, functions, handlers, packages } from './sources.js';

const read = (file: string) => fs.readFileSync(path.join(WEBAPP, file), 'utf8');
const openapi = read('openapi.yaml');
const guide = read(path.join('docs', 'api.md'));

const routes = functions.flatMap((fn) => fn.routes).sort();

it('openapi.yaml has exactly the routes template.yaml has', () => {
  const paths = /^paths:\n([^]*?)^\w/m.exec(openapi)![1];
  const documented = paths.split(/^ {2}(?=\/)/m).flatMap((block) => {
    const [url] = block.split(':\n', 1);
    return [...block.matchAll(/^ {4}(get|post|put|patch|delete):$/gm)].map(([, method]) => `${method.toUpperCase()} ${url}`);
  });
  expect(documented.sort()).toEqual(routes);
});

it('docs/api.md has a section for exactly those routes, and for the chat', () => {
  const sections = [...guide.matchAll(/^### `([A-Z]+ \/.*)`$/gm)].map((match) => match[1]);
  expect(sections.sort()).toEqual([...routes, 'POST /chat'].sort());
});

it('both list exactly the error codes a client can get', () => {
  const sources = [...handlers.flatMap(({ all }) => all), ...packages.flatMap((pkg) => pkg.sources)];
  const used = sources.flatMap(({ text }) => [...text.matchAll(/(?:httpError|requestError)\(\s*\d{3},\s*'([A-Z_]+)'/g)].map((match) => match[1]));
  // Only the chat raises it, and answers it with a message in its stream.
  const codes = [...new Set([...used, 'INTERNAL_ERROR'])].filter((code) => code !== 'FORBIDDEN').sort();
  const listed = (text: string) => [...new Set([...text.matchAll(/`([A-Z]+_[A-Z_]+)`/g)].map((match) => match[1]))].sort();

  expect(codes).toContain('RESOLUTION_REQUIRED');
  expect(listed(/Machine-readable:[^.]*\./.exec(openapi)![0])).toEqual(codes);
  expect(listed(/^`code` is one of:.*$/m.exec(guide)![0])).toEqual(codes);
});

it('openapi.yaml lists exactly the fields of a spool that can be changed', () => {
  const block = /^ {4}SpoolFields:\n([^]*?)^ {4}\w/m.exec(openapi)![1];
  const documented = [...block.matchAll(/^ {8}(\w+):\n {10}type: (\w+)/gm)].map(([, field, type]) => ({ field, type }));
  const value = (field: string, type: string) => (field === 'status' ? 'stored' : type === 'array' ? [] : type === 'string' ? 'x' : 1);
  const everything = Object.fromEntries(documented.map(({ field, type }) => [field, value(field, type)]));

  expect(documented.length).toBeGreaterThan(40);
  // An unknown field, or one of another type, is refused.
  expect(new SpoolService({ table: {} as never }).toSpoolUpdate(everything)).toEqual(everything);
});

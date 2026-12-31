/**
 * What the code needs from its infrastructure, checked against the files that
 * provide it. None of these mistakes fails a build: they show up as a function
 * that crashes, a call that is denied or a deploy that stops half-way.
 */
import fs from 'fs';
import path from 'path';
import { BEDROCK_MODEL_ID } from 'assistant-service';
import { ROUTE_REQUIREMENTS } from '../permission-authorizer/util/routeRequirements.js';
import { WEBAPP, functions, handlers, importsOf, packageNames, packages, template, type Source } from './sources.js';

const PIPELINE = path.join(WEBAPP, '..', 'codepipeline');
const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), 'utf8');
const names = packageNames();

const layerImports = (sources: Source[]) => [...new Set(sources.flatMap(importsOf))].filter((name) => names.includes(name)).sort();

/** The packages `sources` load, and everything those load in turn. */
function loadedPackages(sources: Source[], seen = new Set<string>()): Set<string> {
  for (const name of layerImports(sources)) {
    if (seen.has(name)) continue;
    seen.add(name);
    loadedPackages(packages.find((pkg) => pkg.name === name)!.sources, seen);
  }
  return seen;
}

const functionsWithSources = functions.map((fn) => ({ ...fn, sources: handlers.find(({ name }) => name === fn.handler)!.all }));

describe('template.yaml: functions', () => {
  it('deploys every handler', () => {
    expect(functions.map(({ handler }) => handler).sort()).toEqual(handlers.map(({ name }) => name));
  });

  // esbuild bundles whatever isn't listed, so a missing name doesn't fail the
  // build: it silently ships a second copy of the package inside the function.
  it.each(functionsWithSources)('$handler lists exactly the layer packages it imports as External', ({ external, sources }) => {
    expect(external).toEqual(layerImports(sources));
  });

  it.each(functionsWithSources)('$handler gets every environment variable its code asks for', ({ env, sources }) => {
    const loaded = [...loadedPackages(sources)].flatMap((name) => packages.find((pkg) => pkg.name === name)!.sources);
    const needed = [...sources, ...loaded].flatMap(({ text }) => [...text.matchAll(/requireEnv\('(\w+)'\)/g)].map((match) => match[1]));
    // Lambda sets AWS_REGION itself.
    expect([...new Set(needed)].filter((name) => name !== 'AWS_REGION').sort()).toEqual([...env].sort());
  });

  it('caps every function role with the permissions boundary', () => {
    expect(template).toMatch(/^Globals:\n {2}Function:\n(?: {4}.*\n)*? {4}PermissionsBoundary: .*filacrypt-webapp-boundary-policy/m);
  });
});

describe('template.yaml: routes', () => {
  it('puts every workspace route behind the permission authorizer', () => {
    const unprotected = functions.flatMap(({ routes, authorizedRoutes }) =>
      routes.filter((route) => route.includes('/workspaces/') && !authorizedRoutes.includes(route)),
    );
    expect(unprotected).toEqual([]);
  });

  // A route missing from ROUTE_REQUIREMENTS is denied to everyone.
  it('has a rule for exactly the routes behind it', () => {
    expect(Object.keys(ROUTE_REQUIREMENTS).sort()).toEqual(functions.flatMap(({ authorizedRoutes }) => authorizedRoutes).sort());
  });

  it('limits how many requests the API takes, as the API docs say', () => {
    const limits = /^ {6}DefaultRouteSettings:\n {8}ThrottlingRateLimit: (\d+)\n {8}ThrottlingBurstLimit: (\d+)$/m.exec(template);
    expect(limits).not.toBeNull();
    const [, rate, burst] = limits!;
    expect(read(WEBAPP, 'docs', 'api.md')).toContain(`${rate} requests a second, with bursts of ${burst}`);
  });
});

describe('the assistant model', () => {
  const arns = [`inference-profile/${BEDROCK_MODEL_ID}`, `foundation-model/${BEDROCK_MODEL_ID.replace(/^us\./, '')}`];

  it.each([
    ['the function role', template],
    ['its permissions boundary', read(PIPELINE, 'iam', 'webapp-boundary-policy.json')],
  ])('may be called by %s', (_where, policy) => {
    expect(arns.filter((arn) => !policy.includes(arn))).toEqual([]);
  });
});

describe('live updates', () => {
  const stack = read(WEBAPP, 'infrastructure', 'live-updates.yaml');

  // Runs the handler as it's deployed: AppSync's own runtime can't be had here.
  const subscribe = (path: string, sub: string) => {
    const [, code] = /CodeHandlers: \|\n((?: {8}.*\n|\n)+)/.exec(stack)!;
    const body = code.replace(/^\s*import .*$/m, '').replace('export function', 'function');
    const util = { unauthorized: () => { throw new Error('Unauthorized'); } };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- our own file
    new Function('util', 'ctx', `${body}; onSubscribe(ctx);`)(util, { info: { channel: { path } }, identity: { sub } });
  };

  it('lets people listen to their own channel only', () => {
    expect(() => subscribe('/users/user-1', 'user-1')).not.toThrow();
    for (const path of ['/users/user-2', '/users/*', '/users', '/users/user-1/*', '/users/user-1/more']) {
      expect(() => subscribe(path, 'user-1')).toThrow('Unauthorized');
    }
  });

  it('lets only the backend send', () => {
    const publishers = [...stack.matchAll(/PublishAuthModes:\n\s+- AuthType: (\w+)\n(\s+- AuthType)?/g)].map(([, mode, another]) => [mode, another]);
    expect(publishers).toEqual([['AWS_IAM', undefined], ['AWS_IAM', undefined]]);
    // Only these two: `projects` says a project changed, `workspace` everything else.
    expect(template.match(/Action: appsync:EventPublish/g)).toHaveLength(2);
    expect(read(PIPELINE, 'iam', 'webapp-boundary-policy.json')).toContain('"appsync:EventPublish"');
  });

  it('lets the website read which request a response belongs to', () => {
    expect(template).toMatch(/ExposeHeaders:\n\s+- X-Correlation-Id/);
  });
});

describe('stored models', () => {
  const stack = read(WEBAPP, 'infrastructure', 'models.yaml');
  const bucket = /BucketName: !Sub '(.+)'/.exec(stack)![1].replace('${AWS::AccountId}', '<YOUR_ACCOUNT_ID>');

  // Both are allowed by name.
  it.each(['webapp-boundary-policy.json', 'webapp-backend-policy.json'])('%s names the bucket', (file) => {
    expect(read(PIPELINE, 'iam', file)).toContain(`"arn:aws:s3:::${bucket}"`);
  });

  it('are private, and what is never finished goes by itself', () => {
    expect(stack.match(/(BlockPublicAcls|BlockPublicPolicy|IgnorePublicAcls|RestrictPublicBuckets): true/g)).toHaveLength(4);
    expect(stack).toMatch(/Prefix: pending\/\n\s+ExpirationInDays: 1/);
  });

  it('can be listed by the cleanup function only', () => {
    expect(template.match(/s3:ListBucket/g)).toHaveLength(1);
    expect(functions.filter(({ env }) => env.includes('MODELS_BUCKET')).map(({ handler }) => handler).sort()).toEqual(['model-cleanup', 'projects']);
    const [, name] = /FunctionName: (filacrypt-model-cleanup)/.exec(template)!;
    expect(read(PIPELINE, 'iam', 'webapp-boundary-policy.json')).toContain(`:function:${name}"`);
  });
});

describe('the pipeline', () => {
  const pipeline = read(PIPELINE, 'template.yaml');
  const deploy = read(PIPELINE, 'infrastructure', 'buildspec', 'deploy.yml');
  const nestedStacks = [...template.matchAll(/^ {2}(\w+):\n {4}Type: AWS::CloudFormation::Stack/gm)].map((match) => match[1]);
  const parameters = [.../^Parameters:\n((?: .*\n)+)/m.exec(template)![1].matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);

  // Nested stacks are allowed by name, so a new one can't deploy until it's in all three.
  it.each([
    ['the deploy role', pipeline],
    ['webapp-backend-policy.json', read(PIPELINE, 'iam', 'webapp-backend-policy.json')],
    ['codepipeline-boundary-policy.json', read(PIPELINE, 'iam', 'codepipeline-boundary-policy.json')],
  ])('may deploy every nested stack, according to %s', (_where, policy) => {
    expect(nestedStacks.length).toBeGreaterThan(0);
    expect(nestedStacks.filter((stack) => !policy.includes(`-${stack}-*/*`))).toEqual([]);
  });

  it('passes every parameter of template.yaml on to the deploy', () => {
    const example = read(PIPELINE, 'samconfig.toml.example');
    expect(parameters.length).toBeGreaterThan(0);
    expect(parameters.filter((name) => !deploy.includes(`"${name}=$`))).toEqual([]);
    expect(parameters.filter((name) => !pipeline.includes(`!Ref ${name}`))).toEqual([]);
    expect(parameters.filter((name) => example.split(`"${name}=`).length !== 3)).toEqual([]); // dev and prd
  });

  it('builds the website with every setting it has', () => {
    const settings = [...read(WEBAPP, 'website', '.env.example').matchAll(/^(VITE_\w+)=/gm)].map((match) => match[1]);
    expect(settings.length).toBeGreaterThan(0);
    expect(settings.filter((name) => !deploy.includes(`${name}=`))).toEqual([]);
  });

  it('reads only outputs that template.yaml has', () => {
    const outputs = [...template.split(/^Outputs:$/m)[1].matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);
    const used = [...deploy.matchAll(/\$\(output (\w+)\)/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((name) => !outputs.includes(name))).toEqual([]);
  });

  it('gives every role it creates a permissions boundary', () => {
    const roles = pipeline.split(/\n(?=  \w+:\n)/).filter((block) => block.includes('Type: AWS::IAM::Role'));
    expect(roles.length).toBeGreaterThan(0);
    expect(roles.filter((block) => !block.includes('PermissionsBoundary:'))).toEqual([]);
  });
});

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
    expect(template.match(/Action: appsync:EventPublish/g)).toHaveLength(1);
    expect(read(PIPELINE, 'iam', 'webapp-boundary-policy.json')).toContain('"appsync:EventPublish"');
  });

  it('lets the website read which request a response belongs to', () => {
    expect(template).toMatch(/ExposeHeaders:\n\s+- X-Correlation-Id/);
  });
});

describe('the print agents', () => {
  const stack = read(WEBAPP, 'infrastructure', 'agents.yaml');
  const boundary = read(PIPELINE, 'iam', 'agents-boundary-policy.json');
  const model = read(WEBAPP, 'agents', 'src', 'common', 'model.ts');

  it.each([
    ['their roles', stack],
    ['their permissions boundary', boundary],
  ])('may call their model, according to %s', (_where, policy) => {
    const [, id] = /MODEL_ID = '(us\.[^']+)'/.exec(model)!;
    expect(policy).toContain(`inference-profile/${id}`);
    expect(policy).toContain(`foundation-model/${id.replace(/^us\./, '')}`);
  });

  it('may do nothing their boundary forbids', () => {
    const actions = [...stack.matchAll(/(?:Action: |- )((?:ecr|logs|bedrock|bedrock-agentcore):\w+)/g)].map((match) => match[1]);
    expect(actions).toContain('bedrock-agentcore:InvokeAgentRuntime');
    expect(actions.filter((action) => !boundary.includes(`"${action}"`))).toEqual([]);
    expect(stack.match(/Type: AWS::IAM::Role$/gm)).toHaveLength(stack.match(/PermissionsBoundary: .*filacrypt-agents-boundary-policy/g)!.length);
  });

  // Without the version header every call is refused, and only on AgentCore.
  it('get the A2A headers their callers send', () => {
    const runtimes = stack.split(/\n(?=  \w+:\n)/).filter((block) => block.includes('Type: AWS::BedrockAgentCore::Runtime'));
    expect(runtimes).toHaveLength(2);
    for (const runtime of runtimes) {
      expect(runtime).toContain('ProtocolConfiguration: A2A');
      expect(runtime).toMatch(/RequestHeaderAllowlist:\n\s+- A2A-Version\n\s+- A2A-Extensions/);
    }
  });

  it('are built under the names their images are deployed by', () => {
    const build = read(PIPELINE, 'infrastructure', 'buildspec', 'build-agents.yml');
    const images = [...stack.matchAll(/\$\{Repository\}:(\w+)-\$\{ImageTag\}/g)].map((match) => match[1]);
    expect(images.sort()).toEqual(['filament', 'printdesk']);
    expect([...build.matchAll(/for agent in (.+); do/g)].map((match) => match[1].split(' ').sort())).toEqual([images, images]);
    expect(images.filter((name) => !fs.existsSync(path.join(WEBAPP, 'agents', 'src', name, 'main.ts')))).toEqual([]);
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
    // The pipeline works these out itself: the repository it made, and the commit it's deploying.
    const own = ['AgentRepository', 'AgentImageTag'];
    expect(parameters.length).toBeGreaterThan(own.length);
    expect(parameters.filter((name) => !deploy.includes(`"${name}=$`))).toEqual([]);
    const given = parameters.filter((name) => !own.includes(name));
    expect(given.filter((name) => !pipeline.includes(`!Ref ${name}`))).toEqual([]);
    expect(given.filter((name) => example.split(`"${name}=`).length !== 3)).toEqual([]); // dev and prd
  });

  it('sets every variable the deploy build reads', () => {
    const used = [...deploy.matchAll(/=\$\{?([A-Z_]+)(?::-none\})?"/g)].map((match) => match[1]);
    expect(used).toEqual(expect.arrayContaining(['DOMAIN_NAME', 'AGENT_REPOSITORY', 'AGENT_IMAGE_TAG']));
    expect(used.filter((name) => !pipeline.includes(`- Name: ${name}\n`))).toEqual([]);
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

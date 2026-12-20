/**
 * The route table must match template.yaml exactly: a route the template puts
 * behind PermissionAuthorizer but the table lacks is denied for everyone, and
 * a table entry with no template route is dead.
 */
import fs from 'fs';
import path from 'path';
import { ROUTE_REQUIREMENTS } from '../util/routeRequirements.js';

const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'template.yaml'), 'utf8');

/**
 * "{METHOD} {path}" for every HttpApi event using PermissionAuthorizer. A text
 * scan rather than a YAML parse (no YAML dependency, and CloudFormation tags
 * like !Ref would need a custom schema): each `Type: HttpApi` event is
 * followed by its Properties (Path, Method, Auth), indented under it.
 */
function authorizedRouteKeys(): string[] {
  const events = TEMPLATE.split(/\r?\n\s+Type: HttpApi\r?\n/).slice(1);
  return events
    // The event's Properties end at the first line indented 8 spaces or less.
    .map((block) => block.split(/\r?\n {0,8}\S/)[0])
    .filter((block) => /Authorizer:\s*PermissionAuthorizer\b/.test(block))
    .map((block) => {
      const route = block.match(/Path:\s*(\S+)/)?.[1];
      const method = block.match(/Method:\s*(\w+)/)?.[1];
      return `${method?.toUpperCase()} ${route}`;
    })
    .sort();
}

test('finds the authorized routes in template.yaml', () => {
  expect(authorizedRouteKeys().length).toBeGreaterThan(0);
  for (const key of authorizedRouteKeys()) expect(key).toMatch(/^(GET|POST|PATCH|PUT|DELETE) \/workspaces\/\{workspaceId\}/);
});

test('ROUTE_REQUIREMENTS covers exactly the routes template.yaml puts behind the authorizer', () => {
  expect(Object.keys(ROUTE_REQUIREMENTS).sort()).toEqual(authorizedRouteKeys());
});

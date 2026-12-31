const fs = require('fs');
const path = require('path');

/**
 * Every shared layer package, found from its folder: layers/common/src/<tier>/<package>/.
 * Maps the bare import name (e.g. 'member-service') to its source, so adding a
 * package needs no change here.
 */
function layerPackageMappings() {
  const src = path.join(__dirname, 'layers', 'common', 'src');
  const mappings = {};
  for (const tier of ['domain', 'data', 'shared']) {
    for (const entry of fs.readdirSync(path.join(src, tier), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      mappings[`^${entry.name}$`] = `<rootDir>/layers/common/src/${tier}/${entry.name}/index.ts`;
    }
  }
  return mappings;
}

module.exports = {
  testEnvironment: 'node',
  // Every request logs several lines. Tests that are about logs read them from a
  // spy; to see them while debugging, run with --silent=false.
  silent: true,
  transform: {
    '^.+\\.tsx?$': 'babel-jest',
    // The A2A SDK's one dependency that only comes as ES modules.
    '/node_modules/jose/.+\\.js$': 'babel-jest',
  },
  transformIgnorePatterns: ['/node_modules/(?!jose/)'],
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/website/', '/.aws-sam/'],
  moduleNameMapper: {
    ...layerPackageMappings(),
    // Handler folders and layers/common/ each get their own independent `npm install`
    // (see CLAUDE.md), so '@aws-sdk/lib-dynamodb'/'@aws-sdk/client-dynamodb' resolve to
    // physically distinct copies per folder. aws-sdk-client-mock's `.on(Command)` matches
    // via `instanceof`, so a Command built inside a layer module (e.g. dynamo-utils'
    // queryAll) against its own copy never matches a `ddbMock.on(QueryCommand)` registered
    // from a handler test file's copy — the mock silently no-ops instead of erroring. Pin
    // both packages to one physical copy for tests only; this doesn't affect `sam build`,
    // which bundles each function from its own folder's node_modules independently.
    '^@aws-sdk/lib-dynamodb$': '<rootDir>/layers/common/node_modules/@aws-sdk/lib-dynamodb',
    '^@aws-sdk/client-dynamodb$': '<rootDir>/layers/common/node_modules/@aws-sdk/client-dynamodb',
    '^@aws-sdk/client-cognito-identity-provider$': '<rootDir>/layers/common/node_modules/@aws-sdk/client-cognito-identity-provider',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  setupFiles: ['<rootDir>/jest.setup.cjs'],
};

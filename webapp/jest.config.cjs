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
  },
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/website/', '/.aws-sam/'],
  moduleNameMapper: {
    ...layerPackageMappings(),
    // The layer has the only copy of the AWS SDK, so a handler's test can't find it
    // by itself. It has to be that same copy: aws-sdk-client-mock recognizes a
    // command by its class.
    '^@aws-sdk/(lib-dynamodb|client-dynamodb|client-cognito-identity-provider)$':
      '<rootDir>/layers/common/node_modules/@aws-sdk/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  setupFiles: ['<rootDir>/jest.setup.cjs'],
};

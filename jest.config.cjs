module.exports = {
  testEnvironment: 'node',
  transform: {
    '^.+\\.tsx?$': 'babel-jest',
  },
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/website/', '/.aws-sam/'],
  moduleNameMapper: {
    '^logger$': '<rootDir>/layers/common/src/logger/index.ts',
    '^env-config$': '<rootDir>/layers/common/src/config/index.ts',
    '^workspace-auth$': '<rootDir>/layers/common/src/workspace-auth/index.ts',
    '^dynamo-utils$': '<rootDir>/layers/common/src/dynamo-utils/index.ts',
    '^http-responses$': '<rootDir>/layers/common/src/http-responses/index.ts',
    '^event-utils$': '<rootDir>/layers/common/src/event-utils/index.ts',
    '^domain-errors$': '<rootDir>/layers/common/src/domain-errors/index.ts',
    '^data-layer$': '<rootDir>/layers/common/src/data-layer/index.ts',
    '^workspace-service$': '<rootDir>/layers/common/src/workspace-service/index.ts',
    '^spool-service$': '<rootDir>/layers/common/src/spool-service/index.ts',
    '^member-service$': '<rootDir>/layers/common/src/member-service/index.ts',
    '^usage-service$': '<rootDir>/layers/common/src/usage-service/index.ts',
    '^user-directory$': '<rootDir>/layers/common/src/user-directory/index.ts',
    '^user-service$': '<rootDir>/layers/common/src/user-service/index.ts',
    '^account-service$': '<rootDir>/layers/common/src/account-service/index.ts',
    '^assistant-model$': '<rootDir>/layers/common/src/assistant-model/index.ts',
    '^assistant-service$': '<rootDir>/layers/common/src/assistant-service/index.ts',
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

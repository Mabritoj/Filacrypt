import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, DeleteCommand, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { parseInput } from 'input-validation';
import { UserService, preferencesSchema, setupSchema } from './index.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const service = new UserService();

const PREFERENCES = { weightUnit: 'g', temperatureUnit: 'C', lengthUnit: 'm', currency: 'USD', theme: 'dark', defaultEntryMode: 'manual', materialOrder: ['PETG', 'PLA'] };
const PROFILE_ITEM = {
  PK: 'USER#user-123',
  SK: 'PROFILE',
  type: 'USER',
  GSI2PK: 'EMAIL#jonathan@example.com',
  GSI2SK: 'PROFILE',
  id: 'user-123',
  name: 'Jonathan',
  username: 'jmabrito',
  email: 'jonathan@example.com',
  emailVerified: true,
  preferences: PREFERENCES,
  createdAt: '2026-07-11T00:00:00.000Z',
};

const cancelled = (...codes: string[]) =>
  Object.assign(new Error('Transaction cancelled'), {
    name: 'TransactionCanceledException',
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

beforeEach(() => {
  ddbMock.reset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('getProfile', () => {
  test('returns only the API fields of the profile, never index keys', async () => {
    ddbMock.on(GetCommand).resolves({ Item: PROFILE_ITEM });

    await expect(service.getProfile('user-123')).resolves.toEqual({
      id: 'user-123',
      name: 'Jonathan',
      username: 'jmabrito',
      email: 'jonathan@example.com',
      emailVerified: true,
      avatarUrl: undefined,
      preferences: PREFERENCES,
      createdAt: '2026-07-11T00:00:00.000Z',
    });
  });

  test('defaults defaultEntryMode to nfc for a profile stored before that field existed', async () => {
    const { defaultEntryMode: _omitted, ...older } = PREFERENCES;
    ddbMock.on(GetCommand).resolves({ Item: { ...PROFILE_ITEM, preferences: older } });

    const profile = await service.getProfile('user-123');

    expect(profile?.preferences.defaultEntryMode).toBe('nfc');
  });

  test('defaults materialOrder to empty for a profile stored before that field existed', async () => {
    const { materialOrder: _omitted, ...older } = PREFERENCES;
    ddbMock.on(GetCommand).resolves({ Item: { ...PROFILE_ITEM, preferences: older } });

    const profile = await service.getProfile('user-123');

    expect(profile?.preferences.materialOrder).toEqual([]);
  });

  test('returns null for a user who has not signed up', async () => {
    ddbMock.on(GetCommand).resolves({});

    await expect(service.getProfile('nobody')).resolves.toBeNull();
  });
});

describe('preferences', () => {
  test('updatePreferences sets only the given keys and returns the merged profile', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { ...PROFILE_ITEM, preferences: { ...PREFERENCES, weightUnit: 'kg' } } });

    const result = await service.updatePreferences('user-123', { weightUnit: 'kg' });

    expect(result?.preferences.weightUnit).toBe('kg');
    expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toEqual({
      TableName: 'test-table',
      Key: { PK: 'USER#user-123', SK: 'PROFILE' },
      UpdateExpression: 'SET preferences.#k0 = :v0',
      ExpressionAttributeNames: { '#k0': 'weightUnit' },
      ExpressionAttributeValues: { ':v0': 'kg' },
      ConditionExpression: 'attribute_exists(PK)',
      ReturnValues: 'ALL_NEW',
    });
  });

  test('updatePreferences returns null when the user does not exist', async () => {
    ddbMock.on(UpdateCommand).rejects(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));

    await expect(service.updatePreferences('missing-user', { weightUnit: 'kg' })).resolves.toBeNull();
  });

  test('updatePreferences with nothing to change reads instead of writing', async () => {
    ddbMock.on(GetCommand).resolves({ Item: PROFILE_ITEM });

    await expect(service.updatePreferences('user-123', {})).resolves.toMatchObject({ id: 'user-123' });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('preferences input keeps what is sent, and an empty one is fine', () => {
    const preferences = { weightUnit: 'kg', currency: 'EUR', materialOrder: ['PETG', 'PLA', 'PA612'] };
    expect(parseInput(preferencesSchema, { preferences })).toEqual({ preferences });
    expect(parseInput(preferencesSchema, { preferences: { materialOrder: [] } })).toEqual({ preferences: { materialOrder: [] } });
  });

  test.each([
    [{ weightUnit: 'lb' }, 'weightUnit must be one of: g, kg'],
    [{ temperatureUnit: 'K' }, 'temperatureUnit must be one of: C, F'],
    [{ lengthUnit: 'yd' }, 'lengthUnit must be one of: m, ft'],
    [{ theme: 'blue' }, 'theme must be one of: dark, light'],
    [{ defaultEntryMode: 'qr' }, 'defaultEntryMode must be one of: nfc, manual'],
    [{ currency: 'DOLLARS' }, 'currency must be a currency code, such as USD'],
    [{ materialOrder: 'PLA' }, 'materialOrder must be a list'],
    [{ materialOrder: ['PLA', '<script>'] }, "materialOrder.1 isn't in the right format"],
    [{ materialOrder: Array.from({ length: 101 }, (_, i) => `M${i}`) }, 'materialOrder can have at most 100'],
    [{ materialOrder: ['PLA', 'PLA'] }, 'materialOrder names a material type more than once'],
    [{ unknown: 'x' }, "unknown isn't a known field"],
  ])('preferences of %j are a 400', (preferences, message) => {
    expect(() => parseInput(preferencesSchema, { preferences })).toThrow(expect.objectContaining({ statusCode: 400, message: `preferences.${message}` }));
  });

  test('a change without preferences, or with something beside them, is a 400', () => {
    expect(() => parseInput(preferencesSchema, { theme: 'light' })).toThrow("preferences is required; theme isn't a known field");
  });
});

describe('ensureEmailIndex', () => {
  test('is a no-op when the profile already carries the matching GSI2 keys', async () => {
    ddbMock.on(GetCommand).resolves({ Item: PROFILE_ITEM });

    await service.ensureEmailIndex('user-123', 'Jonathan@Example.com');

    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('backfills missing GSI2 keys onto a profile that predates them', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { PK: 'USER#user-123', SK: 'PROFILE', name: 'Jonathan' } });
    ddbMock.on(UpdateCommand).resolves({});

    await service.ensureEmailIndex('user-123', 'jonathan@example.com');

    expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toEqual({
      TableName: 'test-table',
      Key: { PK: 'USER#user-123', SK: 'PROFILE' },
      UpdateExpression: 'SET GSI2PK = :gsi2pk, GSI2SK = :gsi2sk',
      ExpressionAttributeValues: { ':gsi2pk': 'EMAIL#jonathan@example.com', ':gsi2sk': 'PROFILE' },
      ConditionExpression: 'attribute_exists(PK)',
    });
  });

  test('rewrites a stale email index', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { ...PROFILE_ITEM, GSI2PK: 'EMAIL#old@example.com' } });
    ddbMock.on(UpdateCommand).resolves({});

    await service.ensureEmailIndex('user-123', 'jonathan@example.com');

    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(1);
  });
});

describe('sign-up', () => {
  const NEW_USER = { userId: 'user-123', email: 'Jonathan@Example.com', emailVerified: true, name: 'Jonathan', username: 'JMabrito' };

  test('sign-up input trims the name and the username', () => {
    expect(parseInput(setupSchema, { name: ' Jonathan ', username: ' j.m-1_x ' })).toEqual({ name: 'Jonathan', username: 'j.m-1_x' });
  });

  test.each([
    [{}, 'name is required; username is required'],
    [{ name: ' ', username: 'x'.repeat(31) }, "name can't be blank; username can be at most 30 characters"],
    [{ name: 'x'.repeat(81), username: 'jm' }, 'name can be at most 80 characters; username must be at least 3 characters'],
    [{ name: 'J', username: 'j m!' }, 'username can only have letters, numbers, dots, dashes and underscores'],
    [{ name: 'J', username: 'jmabrito', admin: true }, "admin isn't a known field"],
  ])('a sign-up of %j is a 400', (body, message) => {
    expect(() => parseInput(setupSchema, body)).toThrow(expect.objectContaining({ statusCode: 400, message }));
  });

  test('assertUsernameAvailable checks the lower-cased reservation and 409s when taken', async () => {
    ddbMock.on(GetCommand).resolves({});
    ddbMock.on(GetCommand, { Key: { PK: 'USERNAME#jonathan', SK: 'RESERVATION' } }).resolves({ Item: { userId: 'other' } });

    await expect(service.assertUsernameAvailable('Jonathan')).rejects.toMatchObject({
      statusCode: 409,
      code: 'USERNAME_TAKEN',
      message: 'Username is already taken',
    });
    await expect(service.assertUsernameAvailable('someone-else')).resolves.toBeUndefined();
  });

  test('provisionUser writes the profile, workspace, owner membership and reservation in one transaction', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const result = await service.provisionUser(NEW_USER);

    const items = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems!;
    expect(items).toHaveLength(4);
    expect(result).toMatchObject({ status: 'created' });
    const workspaceId = (result as { workspaceId: string }).workspaceId;

    expect(items[0].Put).toEqual({
      TableName: 'test-table',
      ConditionExpression: 'attribute_not_exists(PK)',
      Item: {
        PK: 'USER#user-123',
        SK: 'PROFILE',
        type: 'USER',
        id: 'user-123',
        name: 'Jonathan',
        username: 'JMabrito',
        email: 'Jonathan@Example.com',
        emailVerified: true,
        GSI2PK: 'EMAIL#jonathan@example.com',
        GSI2SK: 'PROFILE',
        preferences: { weightUnit: 'g', temperatureUnit: 'C', lengthUnit: 'm', currency: 'USD', theme: 'dark', defaultEntryMode: 'nfc', materialOrder: [] },
        createdAt: expect.any(String),
      },
    });
    expect(items[1].Put).toEqual({
      TableName: 'test-table',
      Item: {
        PK: `WORKSPACE#${workspaceId}`,
        SK: 'METADATA',
        type: 'WORKSPACE',
        id: workspaceId,
        name: "Jonathan's Workspace",
        ownerId: 'user-123',
        lowStockThresholdG: 200,
        defaultDiameterMm: 1.75,
        defaultEmptySpoolWeightG: 215,
        createdAt: expect.any(String),
      },
    });
    expect(items[2].Put).toEqual({
      TableName: 'test-table',
      Item: {
        PK: `WORKSPACE#${workspaceId}`,
        SK: 'MEMBER#user-123',
        type: 'MEMBERSHIP',
        GSI1PK: 'USER#user-123',
        GSI1SK: `WORKSPACE#${workspaceId}`,
        role: 'owner',
        joinedAt: expect.any(String),
      },
    });
    expect(items[3].Put).toEqual({
      TableName: 'test-table',
      ConditionExpression: 'attribute_not_exists(PK)',
      Item: { PK: 'USERNAME#jmabrito', SK: 'RESERVATION', type: 'USERNAME_RESERVATION', userId: 'user-123' },
    });
  });

  test('provisionUser returns the created profile in API shape', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const result = await service.provisionUser(NEW_USER);

    expect(result).toEqual({
      status: 'created',
      workspaceId: expect.any(String),
      user: {
        id: 'user-123',
        name: 'Jonathan',
        username: 'JMabrito',
        email: 'Jonathan@Example.com',
        emailVerified: true,
        avatarUrl: undefined,
        preferences: { weightUnit: 'g', temperatureUnit: 'C', lengthUnit: 'm', currency: 'USD', theme: 'dark', defaultEntryMode: 'nfc', materialOrder: [] },
        createdAt: expect.any(String),
      },
    });
  });

  test('provisionUser reports a lost race on the profile as already provisioned', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled('ConditionalCheckFailed', 'None', 'None', 'None'));

    await expect(service.provisionUser(NEW_USER)).resolves.toEqual({ status: 'alreadyProvisioned' });
  });

  test('provisionUser turns a lost race on the reservation into 409 USERNAME_TAKEN', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled('None', 'None', 'None', 'ConditionalCheckFailed'));

    await expect(service.provisionUser(NEW_USER)).rejects.toMatchObject({ statusCode: 409, code: 'USERNAME_TAKEN' });
  });

  test('provisionUser rethrows any other failure', async () => {
    ddbMock.on(TransactWriteCommand).rejects(new Error('ProvisionedThroughputExceeded'));

    await expect(service.provisionUser(NEW_USER)).rejects.toThrow('ProvisionedThroughputExceeded');
  });
});

describe('account removal helpers', () => {
  test('getUsername and getDisplayName read the profile, null when missing', async () => {
    ddbMock.on(GetCommand, { Key: { PK: 'USER#user-123', SK: 'PROFILE' } }).resolves({ Item: PROFILE_ITEM });
    ddbMock.on(GetCommand, { Key: { PK: 'USER#nobody', SK: 'PROFILE' } }).resolves({});

    await expect(service.getUsername('user-123')).resolves.toBe('jmabrito');
    await expect(service.getDisplayName('user-123')).resolves.toBe('Jonathan');
    await expect(service.getUsername('nobody')).resolves.toBeNull();
    await expect(service.getDisplayName('nobody')).resolves.toBeNull();
  });

  test('deleteProfile removes the profile and the lower-cased reservation, both or neither', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    await service.deleteProfile('user-123', 'JMabrito');

    expect(ddbMock.commandCalls(TransactWriteCommand).map((call) => call.args[0].input.TransactItems!.map((item) => item.Delete!.Key))).toEqual([
      [
        { PK: 'USER#user-123', SK: 'PROFILE' },
        { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
      ],
    ]);
  });
});

test('deleteSignIn removes the user from the sign-in directory', async () => {
  const directory = { deleteUser: jest.fn().mockResolvedValue(undefined) };
  const withDirectory = new UserService({ directory });

  await withDirectory.deleteSignIn('user-123');

  expect(directory.deleteUser).toHaveBeenCalledWith('user-123');
});

import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { parseInput } from 'input-validation';
import { AccountService, deleteAccountSchema, type DeletionImpactWorkspace } from './index.js';
import type { MemberService } from 'member-service';
import type { NotificationService } from 'notification-service';
import type { WorkspaceService } from 'workspace-service';
import type { UsageService } from 'usage-service';
import type { UserService } from 'user-service';

// The facade runs on its real subordinate services, so these pin the exact
// DynamoDB calls it leads to.
const ddbMock = mockClient(DynamoDBDocumentClient);
const service = new AccountService();

const PROFILE_ITEM = {
  PK: 'USER#user-123',
  SK: 'PROFILE',
  GSI2PK: 'EMAIL#jonathan@example.com',
  id: 'user-123',
  name: 'Jonathan',
  username: 'jmabrito',
  email: 'jonathan@example.com',
  emailVerified: true,
  preferences: { weightUnit: 'g', temperatureUnit: 'C', lengthUnit: 'm', currency: 'USD', theme: 'dark', defaultEntryMode: 'manual' },
  createdAt: '2026-07-11T00:00:00.000Z',
};

beforeEach(() => {
  ddbMock.reset();
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('getUserAndWorkspaces', () => {
  test('returns the mapped profile and workspace ids for a known user', async () => {
    ddbMock.on(GetCommand).resolves({ Item: PROFILE_ITEM });
    ddbMock.on(QueryCommand).resolves({ Items: [{ GSI1PK: 'USER#user-123', GSI1SK: 'WORKSPACE#ws-1' }] });

    const result = await service.getUserAndWorkspaces('user-123');

    expect(result).toEqual({
      user: {
        id: 'user-123',
        name: 'Jonathan',
        username: 'jmabrito',
        email: 'jonathan@example.com',
        emailVerified: true,
        avatarUrl: undefined,
        preferences: { weightUnit: 'g', temperatureUnit: 'C', lengthUnit: 'm', currency: 'USD', theme: 'dark', defaultEntryMode: 'manual', materialOrder: [] },
        createdAt: '2026-07-11T00:00:00.000Z',
      },
      workspaceIds: ['ws-1'],
    });
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(1);
    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input).toEqual({
      TableName: 'test-table',
      Key: { PK: 'USER#user-123', SK: 'PROFILE' },
    });
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(1);
    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input).toMatchObject({
      TableName: 'test-table',
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :userId',
      ExpressionAttributeValues: { ':userId': 'USER#user-123' },
    });
  });

  test('returns memberships from every page', async () => {
    ddbMock.on(GetCommand).resolves({ Item: PROFILE_ITEM });
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }], LastEvaluatedKey: { PK: 'USER#user-1', SK: 'MEMBER#ws-1' } })
      .resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-2' }] });

    const result = await service.getUserAndWorkspaces('user-1');

    expect(result?.workspaceIds).toEqual(['ws-1', 'ws-2']);
  });

  test('returns null for an unknown user, even if memberships come back', async () => {
    // The membership query runs in parallel with the profile read, so it is
    // issued (and its result discarded) for a user who hasn't signed up.
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    ddbMock.on(QueryCommand).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] });

    const result = await service.getUserAndWorkspaces('unknown-user');

    expect(result).toBeNull();
    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input.Key).toEqual({ PK: 'USER#unknown-user', SK: 'PROFILE' });
  });
});

describe('deleteAccountData', () => {
  const USER_ITEM = { ...PROFILE_ITEM, id: 'user-1' };
  const membership = (ws = 'ws-1') => ({ Items: [{ GSI1PK: 'USER#user-1', GSI1SK: `WORKSPACE#${ws}` }] });
  const members = (...roles: [string, string][]) => ({
    Items: roles.map(([userId, role]) => ({ PK: 'WORKSPACE#ws-1', SK: `MEMBER#${userId}`, role })),
  });
  const partition = (...sks: string[]) => ({ Items: sks.map((SK) => ({ PK: 'WORKSPACE#ws-1', SK })) });
  /** Every key deleted, on its own or in a transaction, in order. */
  const deletedKeys = () =>
    ddbMock.calls().flatMap(({ args: [command] }) => {
      if (command instanceof DeleteCommand) return [command.input.Key];
      if (command instanceof TransactWriteCommand) return command.input.TransactItems!.flatMap((item) => (item.Delete ? [item.Delete.Key] : []));
      return [];
    });
  const batchKeys = (i: number) =>
    ddbMock.commandCalls(BatchWriteCommand)[i].args[0].input.RequestItems!['test-table'].map((r) => r.DeleteRequest!.Key);

  test('returns false and touches nothing when the user does not exist', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });

    const result = await service.deleteAccountData('missing-user');

    expect(result).toBe(false);
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
    expect(deletedKeys()).toEqual([]);
  });

  test('cascade-deletes a workspace where the user is the sole member', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock
      .on(QueryCommand)
      .resolvesOnce(membership()) // 1: GSI1 membership list
      .resolvesOnce(members(['user-1', 'owner'])) // 2: member list for ws-1
      .resolvesOnce(partition('METADATA', 'SPOOL#spool-a', 'MEMBER#user-1')) // 3: whole ws-1 partition
      .resolvesOnce({ Items: [{ PK: 'SPOOL#spool-a', SK: 'EVENT#1' }] }) // 4: usage events for spool-a
      .resolves({ Items: [] }); // what they were notified of
    ddbMock.on(BatchWriteCommand).resolves({});
    ddbMock.on(DeleteCommand).resolves({});

    const result = await service.deleteAccountData('user-1');

    expect(result).toBe(true);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(2); // usage events, then the partition
    expect(batchKeys(0)).toEqual([{ PK: 'SPOOL#spool-a', SK: 'EVENT#1' }]);
    expect(batchKeys(1)).toEqual(
      expect.arrayContaining([
        { PK: 'WORKSPACE#ws-1', SK: 'METADATA' },
        { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-a' },
        { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' },
      ]),
    );
    expect(ddbMock.commandCalls(QueryCommand)[3].args[0].input).toMatchObject({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': 'SPOOL#spool-a' },
    });
    expect(deletedKeys()).toEqual([
      { PK: 'USER#user-1', SK: 'PROFILE' },
      { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
    ]);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('has the stored models of a deleted workspace removed, before what says which workspace that was', async () => {
    const cleanup = jest.fn(async () => {});
    const withCleanup = new AccountService({ startModelCleanup: cleanup });
    const prepare = () => {
      ddbMock.reset();
      ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
      ddbMock.on(QueryCommand).resolvesOnce(membership()).resolvesOnce(members(['user-1', 'owner'])).resolvesOnce(partition('METADATA')).resolves({ Items: [] });
      ddbMock.on(BatchWriteCommand).resolves({});
    };
    prepare();
    await withCleanup.deleteAccountData('user-1');
    expect(cleanup.mock.calls).toEqual([['ws-1']]);

    // When it can't be started, everything is still there to try again.
    prepare();
    cleanup.mockRejectedValueOnce(new Error('Lambda answered 503'));
    await expect(withCleanup.deleteAccountData('user-1')).rejects.toThrow('Lambda answered 503');
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
    expect(deletedKeys()).toEqual([]);
  });

  test('retries a cascade batch delete that comes back with UnprocessedItems until it clears', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock
      .on(QueryCommand)
      .resolvesOnce(membership())
      .resolvesOnce(members(['user-1', 'owner']))
      .resolvesOnce(partition('METADATA', 'MEMBER#user-1'))
      .resolves({ Items: [] });
    ddbMock
      .on(BatchWriteCommand)
      .resolvesOnce({ UnprocessedItems: { 'test-table': [{ DeleteRequest: { Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' } } }] } })
      .resolves({});
    ddbMock.on(DeleteCommand).resolves({});

    const result = await service.deleteAccountData('user-1');

    expect(result).toBe(true);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(2);
  });

  test('throws when a cascade batch delete keeps coming back with UnprocessedItems', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock
      .on(QueryCommand)
      .resolvesOnce(membership())
      .resolvesOnce(members(['user-1', 'owner']))
      .resolvesOnce(partition('METADATA', 'MEMBER#user-1'))
      .resolves({ Items: [] });
    ddbMock.on(BatchWriteCommand).resolves({
      UnprocessedItems: { 'test-table': [{ DeleteRequest: { Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' } } }] },
    });

    await expect(service.deleteAccountData('user-1')).rejects.toThrow(/unprocessed/i);
    expect(deletedKeys()).toEqual([]);
  });

  test('only removes the membership when the user is not the sole member and not the owner', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock.on(QueryCommand).resolvesOnce(membership()).resolvesOnce(members(['user-1', 'member'], ['user-2', 'owner'])).resolves({ Items: [] });
    ddbMock.on(DeleteCommand).resolves({});

    const result = await service.deleteAccountData('user-1');

    expect(result).toBe(true);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
    // Nobody else became the owner: the one transaction removes the profile.
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(1);
    expect(deletedKeys()).toEqual([
      { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' },
      { PK: 'USER#user-1', SK: 'PROFILE' },
      { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
    ]);
    // An unconditional delete, as before.
    expect(ddbMock.commandCalls(DeleteCommand)[0].args[0].input.ConditionExpression).toBeUndefined();
  });

  test('reassigns ownership to the resolution-supplied newOwnerId when the user is the owner but other members remain', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock
      .on(QueryCommand)
      .resolvesOnce(membership())
      .resolvesOnce(members(['user-1', 'owner'], ['user-2', 'member'], ['user-3', 'member']))
      .resolves({ Items: [] });
    ddbMock.on(TransactWriteCommand).resolves({});
    ddbMock.on(DeleteCommand).resolves({});

    // Deliberately the *second* other member: picking "the first other member
    // found" instead of honouring the resolution would fail this.
    const result = await service.deleteAccountData('user-1', { 'ws-1': { action: 'reassign', newOwnerId: 'user-3' } });

    expect(result).toBe(true);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
    const items = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems!;
    expect(items).toHaveLength(2);

    // The METADATA.ownerId write.
    expect(items[0].Update).toEqual({
      TableName: 'test-table',
      Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' },
      UpdateExpression: 'SET ownerId = :newOwnerId',
      ExpressionAttributeValues: { ':newOwnerId': 'user-3' },
    });
    // The MEMBER# item the authorizer actually reads: role -> owner,
    // filamentPermissions stripped, and only if the membership exists.
    expect(items[1].Update).toEqual({
      TableName: 'test-table',
      Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-3' },
      UpdateExpression: 'SET #role = :owner REMOVE filamentPermissions',
      ExpressionAttributeNames: { '#role': 'role' },
      ExpressionAttributeValues: { ':owner': 'owner' },
      ConditionExpression: 'attribute_exists(PK)',
    });

    expect(deletedKeys()).toEqual(expect.arrayContaining([{ PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' }]));
  });

  test('fails cleanly (throws, no membership deleted) when reassigning to a nonexistent member', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock.on(QueryCommand).resolvesOnce(membership()).resolvesOnce(members(['user-1', 'owner'], ['user-2', 'member'])).resolves({ Items: [] });
    ddbMock.on(TransactWriteCommand).rejects(
      Object.assign(new Error('Transaction cancelled'), {
        name: 'TransactionCanceledException',
        CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }],
      }),
    );

    await expect(
      service.deleteAccountData('user-1', { 'ws-1': { action: 'reassign', newOwnerId: 'nonexistent-user' } }),
    ).rejects.toThrow('Transaction cancelled');

    expect(deletedKeys()).toEqual([]);
  });

  test('deletes the whole workspace when the resolution says so', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock
      .on(QueryCommand)
      .resolvesOnce(membership())
      .resolvesOnce(members(['user-1', 'owner'], ['user-2', 'member']))
      .resolvesOnce(partition('METADATA', 'MEMBER#user-1', 'MEMBER#user-2'))
      .resolves({ Items: [] });
    ddbMock.on(BatchWriteCommand).resolves({});
    ddbMock.on(DeleteCommand).resolves({});

    const result = await service.deleteAccountData('user-1', { 'ws-1': { action: 'delete' } });

    expect(result).toBe(true);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
    // Nobody else became the owner: the one transaction removes the profile.
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(1);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(1);
    expect(batchKeys(0)).toEqual(
      expect.arrayContaining([
        { PK: 'WORKSPACE#ws-1', SK: 'METADATA' },
        { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' },
        { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2' },
      ]),
    );
    // The membership went with the partition; no separate membership delete.
    expect(deletedKeys()).toEqual([
      { PK: 'USER#user-1', SK: 'PROFILE' },
      { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
    ]);
  });

  test('throws when an owned multi-member workspace has no resolution', async () => {
    ddbMock.on(GetCommand).resolves({ Item: USER_ITEM });
    ddbMock.on(QueryCommand).resolvesOnce(membership()).resolvesOnce(members(['user-1', 'owner'], ['user-2', 'member'])).resolves({ Items: [] });

    await expect(service.deleteAccountData('user-1')).rejects.toThrow('No resolution supplied for owned workspace ws-1');

    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
    expect(deletedKeys()).toEqual([]);
  });

  test('lower-cases the username for the reservation key', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { ...USER_ITEM, username: 'JMabrito' } });
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    ddbMock.on(DeleteCommand).resolves({});

    await service.deleteAccountData('user-1');

    expect(deletedKeys()).toEqual([
      { PK: 'USER#user-1', SK: 'PROFILE' },
      { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
    ]);
  });
});

describe('getDeletionImpact', () => {
  test('omits workspaces the caller owns alone', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [{ GSI1PK: 'USER#user-1', GSI1SK: 'WORKSPACE#ws-1' }] })
      .resolvesOnce({ Items: [{ PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1', role: 'owner' }] });

    const result = await service.getDeletionImpact('user-1');

    expect(result).toEqual([]);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  test('omits workspaces the caller does not own', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [{ GSI1PK: 'USER#user-1', GSI1SK: 'WORKSPACE#ws-1' }] })
      .resolvesOnce({
        Items: [
          { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1', role: 'member' },
          { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2', role: 'owner' },
          { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-3', role: 'member' },
        ],
      });

    const result = await service.getDeletionImpact('user-1');

    expect(result).toEqual([]);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  test('includes an owned multi-member workspace with the other members listed', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [{ GSI1PK: 'USER#user-1', GSI1SK: 'WORKSPACE#ws-1' }] })
      .resolvesOnce({
        Items: [
          { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1', role: 'owner' },
          { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2', role: 'member' },
          { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-3', role: 'admin' },
        ],
      });
    ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' } }).resolves({ Item: { name: 'Shop' } });
    ddbMock.on(GetCommand, { Key: { PK: 'USER#user-2', SK: 'PROFILE' } }).resolves({ Item: { name: 'Grace' } });
    ddbMock.on(GetCommand, { Key: { PK: 'USER#user-3', SK: 'PROFILE' } }).resolves({ Item: { name: 'Ada' } });

    const result = await service.getDeletionImpact('user-1');

    expect(result).toEqual([
      {
        workspaceId: 'ws-1',
        name: 'Shop',
        members: expect.arrayContaining([
          { userId: 'user-2', name: 'Grace', role: 'member' },
          { userId: 'user-3', name: 'Ada', role: 'admin' },
        ]),
      },
    ]);
    expect(result[0].members).toHaveLength(2);
    expect(result[0].members.some((member) => member.userId === 'user-1')).toBe(false);
  });

  test('falls back to "Workspace" and "Unknown user" when names are missing', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] })
      .resolvesOnce({
        Items: [
          { SK: 'MEMBER#user-1', role: 'owner' },
          { SK: 'MEMBER#user-2', role: 'member' },
        ],
      });
    ddbMock.on(GetCommand).resolves({});

    const [workspace] = await service.getDeletionImpact('user-1');

    expect(workspace).toEqual({ workspaceId: 'ws-1', name: 'Workspace', members: [{ userId: 'user-2', name: 'Unknown user', role: 'member' }] });
  });
});

describe('toResolutions', () => {
  const IMPACT: DeletionImpactWorkspace[] = [
    { workspaceId: 'ws-1', name: 'Shop', members: [{ userId: 'user-2', name: 'Grace', role: 'member' }] },
    { workspaceId: 'ws-2', name: 'Lab', members: [{ userId: 'user-3', name: 'Ada', role: 'admin' }] },
  ];

  test('accepts a delete or a reassign to an existing other member for every impacted workspace', () => {
    expect(
      service.toResolutions(IMPACT, {
        'ws-1': { action: 'delete' },
        'ws-2': { action: 'reassign', newOwnerId: 'user-3' },
        'ws-unrelated': { action: 'delete' },
      }),
    ).toEqual({ 'ws-1': { action: 'delete' }, 'ws-2': { action: 'reassign', newOwnerId: 'user-3' } });
  });

  test('needs no decision when nothing is impacted', () => {
    expect(service.toResolutions([])).toEqual({});
  });

  test('lists every workspace that still needs a decision', () => {
    expect(() => service.toResolutions(IMPACT, { 'ws-unrelated': { action: 'delete' } })).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: 'RESOLUTION_REQUIRED',
        message: 'Choose reassign or delete for every workspace you own with other members',
        details: { workspaceIds: ['ws-1', 'ws-2'] },
      }),
    );
  });

  test("rejects a newOwnerId that isn't one of that workspace's other members", () => {
    expect(() =>
      service.toResolutions(IMPACT, { 'ws-1': { action: 'reassign', newOwnerId: 'user-3' }, 'ws-2': { action: 'delete' } }),
    ).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'workspaceResolutions.ws-1.newOwnerId must be another member of that workspace',
      }),
    );
  });

  test.each([
    [{ 'ws-1': { action: 'archive' } }, 'workspaceResolutions.ws-1.action must be one of: reassign, delete'],
    [{ 'ws-1': { action: 'reassign' } }, 'workspaceResolutions.ws-1.newOwnerId is required'],
    [{ 'ws-1': { action: 'delete', newOwnerId: 'user-3' } }, "workspaceResolutions.ws-1.newOwnerId isn't a known field"],
    [{ 'a#b': { action: 'delete' } }, "workspaceResolutions.a#b isn't valid"],
  ])('a decision of %j is a 400', (workspaceResolutions, message) => {
    expect(() => parseInput(deleteAccountSchema, { workspaceResolutions })).toThrow(expect.objectContaining({ statusCode: 400, message }));
  });
});

describe('Domain Facade wiring', () => {
  test('coordinates the injected services, so each can be mocked', async () => {
    const memberService = {
      listWorkspaceIdsForUser: jest.fn().mockResolvedValue(['ws-1']),
      listMemberRecords: jest.fn().mockResolvedValue([
        { userId: 'user-1', role: 'owner' },
        { userId: 'user-2', role: 'member' },
      ]),
      removeMembership: jest.fn(),
    };
    const workspaceService = { transferOwnership: jest.fn() };
    const userService = { getUsername: jest.fn().mockResolvedValue('jm'), deleteProfile: jest.fn() };
    const notificationService = { deleteForUser: jest.fn() };
    const facade = new AccountService({
      memberService: memberService as unknown as MemberService,
      workspaceService: workspaceService as unknown as WorkspaceService,
      usageService: {} as UsageService,
      userService: userService as unknown as UserService,
      notificationService: notificationService as unknown as NotificationService,
    });

    await facade.deleteAccountData('user-1', { 'ws-1': { action: 'reassign', newOwnerId: 'user-2' } });

    expect(workspaceService.transferOwnership).toHaveBeenCalledWith('ws-1', 'user-2');
    expect(memberService.removeMembership).toHaveBeenCalledWith('ws-1', 'user-1');
    expect(notificationService.deleteForUser).toHaveBeenCalledWith('user-1');
    expect(userService.deleteProfile).toHaveBeenCalledWith('user-1', 'jm');
    expect(ddbMock.calls()).toHaveLength(0);
  });

  test('tells nobody about a deleted workspace any more', async () => {
    const cleared: string[] = [];
    const facade = new AccountService({
      memberService: {
        listWorkspaceIdsForUser: async () => ['ws-1'],
        listMemberRecords: async () => [{ userId: 'user-1', role: 'owner' }, { userId: 'user-2', role: 'member' }],
      } as unknown as MemberService,
      workspaceService: { loadPartition: async () => ({ spoolIds: [] }), deletePartition: async () => {} } as unknown as WorkspaceService,
      usageService: {} as UsageService,
      userService: { getUsername: async () => 'jm', deleteProfile: async () => {} } as unknown as UserService,
      notificationService: {
        deleteFromWorkspace: async (userId: string, workspaceId: string) => void cleared.push(`${userId} ${workspaceId}`),
        deleteForUser: async (userId: string) => void cleared.push(userId),
      } as unknown as NotificationService,
    });

    await facade.deleteAccountData('user-1', { 'ws-1': { action: 'delete' } });

    expect(cleared).toEqual(['user-1 ws-1', 'user-2 ws-1', 'user-1']);
  });

  test("deletes every spool's history before the workspace, a few spools at a time", async () => {
    const spoolIds = Array.from({ length: 23 }, (_, i) => `spool-${i}`);
    const partition = { workspaceId: 'ws-1', spoolIds, keys: [] };
    const deleted: string[] = [];
    let running = 0;
    let mostAtOnce = 0;
    const facade = new AccountService({
      memberService: {
        listWorkspaceIdsForUser: async () => ['ws-1'],
        listMemberRecords: async () => [{ userId: 'user-1', role: 'owner' }],
      } as unknown as MemberService,
      workspaceService: {
        loadPartition: async () => partition,
        deletePartition: async () => void deleted.push('workspace'),
      } as unknown as WorkspaceService,
      usageService: {
        deleteForSpool: async (spoolId: string) => {
          mostAtOnce = Math.max(mostAtOnce, ++running);
          await new Promise(setImmediate);
          running -= 1;
          deleted.push(spoolId);
        },
      } as unknown as UsageService,
      userService: { getUsername: async () => 'jm', deleteProfile: async () => {} } as unknown as UserService,
      notificationService: { deleteFromWorkspace: async () => {}, deleteForUser: async () => {} } as unknown as NotificationService,
    });

    await facade.deleteAccountData('user-1');

    expect(deleted).toEqual([...spoolIds, 'workspace']);
    expect(mostAtOnce).toBe(10);
  });
});

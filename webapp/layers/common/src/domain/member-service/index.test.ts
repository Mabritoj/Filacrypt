import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, BatchGetCommand, GetCommand, PutCommand, QueryCommand, DeleteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { config } from 'env-config';
import { MemberService, canRemoveMember, hasFilamentPermission, isOwnerOrAdmin, type Member } from './index.js';

const service = new MemberService();

const ddbMock = mockClient(DynamoDBDocumentClient);

beforeEach(() => ddbMock.reset());

describe('listMembers', () => {
  test('joins each MEMBER# item with its USER# profile', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1', role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
      ],
    });
    ddbMock.on(BatchGetCommand).resolves({ Responses: { [config.tableName]: [{ PK: 'USER#user-1', name: 'Ada', email: 'ada@example.com' }] } });

    await expect(service.listMembers('ws-1')).resolves.toEqual([
      {
        userId: 'user-1',
        name: 'Ada',
        email: 'ada@example.com',
        role: 'owner',
        filamentPermissions: undefined,
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const queryCall = ddbMock.commandCalls(QueryCommand)[0];
    expect(queryCall.args[0].input).toMatchObject({
      TableName: config.tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': 'WORKSPACE#ws-1', ':skPrefix': 'MEMBER#' },
    });
  });

  test('falls back to a placeholder name when the profile lookup misses', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [{ PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1', role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' }],
    });
    ddbMock.on(BatchGetCommand).resolves({ Responses: { [config.tableName]: [] } });

    const [member] = await service.listMembers('ws-1');
    expect(member.name).toBe('Unknown user');
    expect(member.email).toBe('');
  });

  test('reads every member profile in one batch, not one read per member, keeping roster order', async () => {
    const members = ['u1', 'u2', 'u3'];
    ddbMock.on(QueryCommand).resolves({
      Items: members.map((id) => ({ PK: 'WORKSPACE#ws-1', SK: `MEMBER#${id}`, role: 'member', joinedAt: 't' })),
    });
    // Batch results come back in any order.
    ddbMock.on(BatchGetCommand).resolves({
      Responses: { [config.tableName]: [...members].reverse().map((id) => ({ PK: `USER#${id}`, name: id.toUpperCase(), email: `${id}@x` })) },
    });

    const result = await service.listMembers('ws-1');

    expect(result.map((m) => [m.userId, m.name, m.email])).toEqual([
      ['u1', 'U1', 'u1@x'],
      ['u2', 'U2', 'u2@x'],
      ['u3', 'U3', 'u3@x'],
    ]);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(BatchGetCommand)).toHaveLength(1);
    expect(ddbMock.commandCalls(BatchGetCommand)[0].args[0].input.RequestItems![config.tableName]).toEqual({
      Keys: members.map((id) => ({ PK: `USER#${id}`, SK: 'PROFILE' })),
      ProjectionExpression: 'PK, #name, email',
      ExpressionAttributeNames: { '#name': 'name' },
    });
  });

  test('an empty workspace needs no profile reads', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await expect(service.listMembers('ws-1')).resolves.toEqual([]);
    expect(ddbMock.commandCalls(BatchGetCommand)).toHaveLength(0);
  });
});

describe('findUserByEmail', () => {
  test('queries GSI2 by lowercased email', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ id: 'user-1', name: 'Ada', email: 'ada@example.com' }] });

    await expect(service.findUserByEmail('Ada@Example.com')).resolves.toEqual({
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
    });

    const call = ddbMock.commandCalls(QueryCommand)[0];
    expect(call.args[0].input).toMatchObject({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :email',
      ExpressionAttributeValues: { ':email': 'EMAIL#ada@example.com' },
    });
  });

  test('returns null when no user has that email', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await expect(service.findUserByEmail('nobody@example.com')).resolves.toBeNull();
  });
});

describe('addMember', () => {
  test('writes a member-role item with all filamentPermissions false, and returns the written fields', async () => {
    ddbMock.on(PutCommand).resolves({});

    const result = await service.addMember('ws-1', 'user-2');

    const call = ddbMock.commandCalls(PutCommand)[0];
    expect(call.args[0].input.Item).toMatchObject({
      PK: 'WORKSPACE#ws-1',
      SK: 'MEMBER#user-2',
      GSI1PK: 'USER#user-2',
      GSI1SK: 'WORKSPACE#ws-1',
      role: 'member',
      filamentPermissions: { create: false, read: false, update: false, delete: false },
    });
    // The write's own return value must let the caller (members/invite.ts)
    // build the response directly, with no listMembers() re-query.
    expect(result).toEqual({
      role: 'member',
      filamentPermissions: { create: false, read: false, update: false, delete: false },
      joinedAt: expect.any(String),
    });
  });

  test('rejects with a 409 ALREADY_MEMBER domain error when the user is already a member', async () => {
    const err = Object.assign(new Error('conditional check failed'), { name: 'ConditionalCheckFailedException' });
    ddbMock.on(PutCommand).rejects(err);

    await expect(service.addMember('ws-1', 'user-2')).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_MEMBER', message: 'User is already a member of this workspace' });
  });
});

describe('updateMemberRole', () => {
  test('updates the role and returns the updated member, built from ALL_NEW -- no re-query', async () => {
    ddbMock.on(UpdateCommand).resolves({
      Attributes: { role: 'admin', joinedAt: '2026-01-01T00:00:00.000Z' },
    });
    ddbMock.on(GetCommand).resolves({ Item: { name: 'Grace', email: 'grace@example.com' } });

    await expect(service.updateMemberRole('ws-1', 'user-2', 'admin')).resolves.toEqual({
      userId: 'user-2',
      name: 'Grace',
      email: 'grace@example.com',
      role: 'admin',
      filamentPermissions: undefined,
      joinedAt: '2026-01-01T00:00:00.000Z',
    });

    const call = ddbMock.commandCalls(UpdateCommand)[0];
    expect(call.args[0].input).toMatchObject({
      Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2' },
      ExpressionAttributeValues: { ':role': 'admin' },
      ConditionExpression: 'attribute_exists(PK)',
      ReturnValues: 'ALL_NEW',
    });
  });

  test('returns null when the target is not a member', async () => {
    ddbMock.on(GetCommand).resolves({}); // the owner-guard read finds no membership
    ddbMock.on(UpdateCommand).rejects(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));

    await expect(service.updateMemberRole('ws-1', 'user-2', 'admin')).resolves.toBeNull();
  });
});

describe('updateMemberPermissions', () => {
  test('sets only the provided keys and returns the updated member, built from ALL_NEW -- no re-query', async () => {
    ddbMock.on(UpdateCommand).resolves({
      Attributes: { role: 'member', filamentPermissions: { read: true }, joinedAt: '2026-01-01T00:00:00.000Z' },
    });
    ddbMock.on(GetCommand).resolves({ Item: { role: 'member', name: 'Grace', email: 'grace@example.com' } });

    await expect(service.updateMemberPermissions('ws-1', 'user-2', { read: true })).resolves.toEqual({
      userId: 'user-2',
      name: 'Grace',
      email: 'grace@example.com',
      role: 'member',
      filamentPermissions: { read: true },
      joinedAt: '2026-01-01T00:00:00.000Z',
    });

    const call = ddbMock.commandCalls(UpdateCommand)[0];
    expect(call.args[0].input.UpdateExpression).toContain('filamentPermissions.#k0 = :v0');
    expect(call.args[0].input.ExpressionAttributeValues).toEqual({ ':v0': true });
    expect(call.args[0].input.ReturnValues).toBe('ALL_NEW');
  });

  test('returns null when the member is removed while their permissions are being saved', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { role: 'member' } });
    ddbMock.on(UpdateCommand).rejects(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));

    await expect(service.updateMemberPermissions('ws-1', 'user-2', { read: true })).resolves.toBeNull();
  });

  test('with nothing to update, fetches and returns the current member without calling UpdateCommand', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { role: 'member', filamentPermissions: { read: true }, joinedAt: '2026-01-01T00:00:00.000Z', name: 'Grace', email: 'grace@example.com' },
    });

    await expect(service.updateMemberPermissions('ws-1', 'user-2', {})).resolves.toEqual({
      userId: 'user-2',
      name: 'Grace',
      email: 'grace@example.com',
      role: 'member',
      filamentPermissions: { read: true },
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('with nothing to update, returns null when the target is not a member', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });

    await expect(service.updateMemberPermissions('ws-1', 'user-2', {})).resolves.toBeNull();
  });
});

describe('removeMember', () => {
  test('deletes the member item and returns true', async () => {
    ddbMock.on(DeleteCommand).resolves({});

    await expect(service.removeMember('ws-1', 'user-2')).resolves.toBe(true);

    const call = ddbMock.commandCalls(DeleteCommand)[0];
    expect(call.args[0].input).toMatchObject({
      Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2' },
      ConditionExpression: 'attribute_exists(PK) AND #role <> :owner',
      ExpressionAttributeNames: { '#role': 'role' },
      ExpressionAttributeValues: { ':owner': 'owner' },
    });
  });

  test('returns false when the target is not a member', async () => {
    ddbMock.on(DeleteCommand).rejects(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));
    ddbMock.on(GetCommand).resolves({});

    await expect(service.removeMember('ws-1', 'user-2')).resolves.toBe(false);
  });

  test('refuses someone who has become the owner since the authorizer looked', async () => {
    ddbMock.on(DeleteCommand).rejects(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));
    ddbMock.on(GetCommand).resolves({ Item: { role: 'owner' } });

    await expect(service.removeMember('ws-1', 'user-2')).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });
});

describe('getMember', () => {
  test('returns the role and permissions of a membership', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { role: 'member', filamentPermissions: { create: false, read: true, update: false, delete: false } } });

    await expect(service.getMember('user-1', 'ws-1')).resolves.toEqual({
      role: 'member',
      filamentPermissions: { create: false, read: true, update: false, delete: false },
    });
    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input.Key).toEqual({ PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' });
  });

  test('returns null for a non-member', async () => {
    ddbMock.on(GetCommand).resolves({});

    await expect(service.getMember('user-1', 'ws-1')).resolves.toBeNull();
  });
});

describe('updateMemberRole owner guard', () => {
  test("refuses to change the owner's role, without writing", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { role: 'owner' } });

    await expect(service.updateMemberRole('ws-1', 'user-1', 'member')).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: "Cannot change the workspace owner's role -- use account deletion's ownership transfer instead",
    });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe('request parsing', () => {
  test('toInviteEmail trims and requires an email', () => {
    expect(service.toInviteEmail({ email: '  ada@example.com ' })).toBe('ada@example.com');
    expect(() => service.toInviteEmail({})).toThrow(expect.objectContaining({ statusCode: 400, message: 'email is required' }));
    expect(() => service.toInviteEmail({ email: '   ' })).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  test("toAssignableRole accepts only 'admin' or 'member'", () => {
    expect(service.toAssignableRole({ role: 'admin' })).toBe('admin');
    for (const role of ['owner', 'superuser', 5, undefined]) {
      expect(() => service.toAssignableRole({ role })).toThrow(
        expect.objectContaining({ statusCode: 400, message: "role must be 'admin' or 'member'" }),
      );
    }
  });

  test('toPermissionUpdates validates the object, its keys and value types', () => {
    expect(service.toPermissionUpdates({ filamentPermissions: { read: true, delete: false } })).toEqual({ read: true, delete: false });
    expect(() => service.toPermissionUpdates({})).toThrow(
      expect.objectContaining({ message: 'filamentPermissions is required and must be an object' }),
    );
    expect(() => service.toPermissionUpdates({ filamentPermissions: [] })).toThrow(expect.objectContaining({ statusCode: 400 }));
    expect(() => service.toPermissionUpdates({ filamentPermissions: { admin: true } })).toThrow(
      expect.objectContaining({ message: 'Unrecognized permission key: admin' }),
    );
    expect(() => service.toPermissionUpdates({ filamentPermissions: { read: 'yes' } })).toThrow(
      expect.objectContaining({ message: 'read must be a boolean' }),
    );
  });
});

describe('assertFilamentPermission', () => {
  const forbidden = (message: string) => expect.objectContaining({ statusCode: 403, code: 'FORBIDDEN', message });

  test.each(['owner', 'admin'])('%s passes regardless of filamentPermissions', async (role) => {
    ddbMock.on(GetCommand).resolves({ Item: { role } });

    await expect(service.assertFilamentPermission('user-1', 'ws-1', 'delete')).resolves.toEqual({
      role,
      filamentPermissions: undefined,
    });
  });

  test('reads the caller membership in the given workspace', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { role: 'owner' } });

    await service.assertFilamentPermission('user-1', 'ws-1', 'read');

    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input).toEqual({
      TableName: config.tableName,
      Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' },
      // Someone just removed must not get in on an older copy.
      ConsistentRead: true,
    });
  });

  test('member passes when the specific permission is granted', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { role: 'member', filamentPermissions: { create: false, read: true, update: false, delete: false } },
    });

    await expect(service.assertFilamentPermission('user-1', 'ws-1', 'read')).resolves.toMatchObject({ role: 'member' });
  });

  test('member is denied when the specific permission is not granted', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { role: 'member', filamentPermissions: { create: true, read: false, update: true, delete: true } },
    });

    await expect(service.assertFilamentPermission('user-1', 'ws-1', 'read')).rejects.toEqual(
      forbidden('Missing filament:read permission in this workspace'),
    );
  });

  test('member with no filamentPermissions field at all is denied', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { role: 'member' } });

    await expect(service.assertFilamentPermission('user-1', 'ws-1', 'read')).rejects.toEqual(
      forbidden('Missing filament:read permission in this workspace'),
    );
  });

  test('non-member is denied before any permission is considered', async () => {
    ddbMock.on(GetCommand).resolves({});

    await expect(service.assertFilamentPermission('user-1', 'ws-1', 'read')).rejects.toEqual(
      forbidden('Not a member of this workspace'),
    );
  });
});

describe('access rules', () => {
  const NONE = { create: false, read: false, update: false, delete: false };
  const owner: Member = { role: 'owner' };
  const admin: Member = { role: 'admin' };
  const member = (granted: Partial<typeof NONE> = {}): Member => ({ role: 'member', filamentPermissions: { ...NONE, ...granted } });

  test('isOwnerOrAdmin', () => {
    expect([owner, admin, member()].map(isOwnerOrAdmin)).toEqual([true, true, false]);
  });

  test.each(['create', 'read', 'update', 'delete'] as const)('hasFilamentPermission(%s): owner/admin implicit, member only when granted', (action) => {
    expect(hasFilamentPermission(owner, action)).toBe(true);
    expect(hasFilamentPermission(admin, action)).toBe(true);
    expect(hasFilamentPermission(member({ [action]: true }), action)).toBe(true);
    expect(hasFilamentPermission(member(), action)).toBe(false);
    expect(hasFilamentPermission({ role: 'member' }, action)).toBe(false);
  });

  test('hasFilamentPermission checks only the requested action', () => {
    expect(hasFilamentPermission(member({ read: true }), 'delete')).toBe(false);
  });

  test.each([
    ['the owner', owner, [false, true, true]],
    ['an admin', admin, [false, false, true]],
    ['a member', member(), [false, false, false]],
  ])('canRemoveMember: whether %s can remove an owner, an admin, a member', (_who, caller, expected) => {
    expect([owner, admin, member()].map((target) => canRemoveMember(caller, target))).toEqual(expected);
  });
});

// "Not found" and "already there" are read off a failed condition. A database
// that is throttled or down must not be mistaken for either.
test.each([
  ['addMember', () => service.addMember('ws-1', 'user-2')],
  ['updateMemberRole', () => service.updateMemberRole('ws-1', 'user-2', 'admin')],
  ['updateMemberPermissions', () => service.updateMemberPermissions('ws-1', 'user-2', { read: true })],
  ['removeMember', () => service.removeMember('ws-1', 'user-2')],
])('%s passes on a database failure as it is', async (_name, call) => {
  ddbMock.on(GetCommand).resolves({ Item: { role: 'member' } });
  ddbMock.on(PutCommand).rejects(new Error('throttled'));
  ddbMock.on(UpdateCommand).rejects(new Error('throttled'));
  ddbMock.on(DeleteCommand).rejects(new Error('throttled'));

  await expect(call()).rejects.toThrow('throttled');
});

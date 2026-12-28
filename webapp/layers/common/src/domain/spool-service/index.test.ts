import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { config } from 'env-config';
import { parseInput } from 'input-validation';
import { createFakeTable, type FakeTable } from '../../../test/fakeTable.js';
import { SpoolService, newSpoolSchema, spoolChangeSchema, type SpoolUpdate } from './index.js';

const service = new SpoolService();

const ddbMock = mockClient(DynamoDBDocumentClient);
const SAMPLE_SPOOL_ITEM = {
  PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1', type: 'SPOOL',
  id: 'spool-1', workspaceId: 'ws-1', brand: 'Prusament', materialType: 'PLA',
  materialName: 'Galaxy Black', tags: ['glitter'], netWeightG: 1000, remainingWeightG: 720,
  filamentDiameterMm: 1.75, status: 'in_use', addedBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => ddbMock.reset());

test('listSpools queries by workspace PK and SPOOL# prefix, strips internal keys', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [SAMPLE_SPOOL_ITEM] });

  const result = await service.listSpools('ws-1');

  expect(result).toHaveLength(1);
  expect(result[0]).not.toHaveProperty('PK');
  expect(result[0].id).toBe('spool-1');
  const call = ddbMock.commandCalls(QueryCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
    ExpressionAttributeValues: { ':pk': 'WORKSPACE#ws-1', ':skPrefix': 'SPOOL#' },
  });
});

test('listSpools returns an empty array when there are none', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: undefined });

  const result = await service.listSpools('ws-1');

  expect(result).toEqual([]);
});

test('getSpool returns null when not found', async () => {
  ddbMock.on(GetCommand).resolves({ Item: undefined });

  const result = await service.getSpool('ws-1', 'spool-missing');

  expect(result).toBeNull();
});

test('getSpool returns the spool, scoped to the given workspace', async () => {
  ddbMock.on(GetCommand).resolves({ Item: SAMPLE_SPOOL_ITEM });

  const result = await service.getSpool('ws-1', 'spool-1');

  expect(result?.id).toBe('spool-1');
  const call = ddbMock.commandCalls(GetCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    Key: { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' },
  });
});

test('createSpool writes a new item and returns it with server-derived id/workspaceId/addedBy/timestamps', async () => {
  ddbMock.on(PutCommand).resolves({});

  const result = await service.createSpool('ws-1', 'user-1', {
    brand: 'Prusament', materialType: 'PLA', materialName: 'Galaxy Black',
    tags: ['glitter'], netWeightG: 1000, remainingWeightG: 1000,
    filamentDiameterMm: 1.75, status: 'in_use',
  });

  expect(result.workspaceId).toBe('ws-1');
  expect(result.addedBy).toBe('user-1');
  expect(typeof result.id).toBe('string');
  expect(result.id.length).toBeGreaterThan(0);
  expect(result.createdAt).toBe(result.updatedAt);

  const call = ddbMock.commandCalls(PutCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    ConditionExpression: 'attribute_not_exists(PK)',
  });
  expect(call.args[0].input.Item).toMatchObject({
    PK: `WORKSPACE#ws-1`,
    SK: `SPOOL#${result.id}`,
    type: 'SPOOL',
    workspaceId: 'ws-1',
    addedBy: 'user-1',
    brand: 'Prusament',
  });
});

test('updateSpool returns null when the spool does not exist', async () => {
  const conditionalError = Object.assign(new Error('conditional check failed'), {
    name: 'ConditionalCheckFailedException',
  });
  ddbMock.on(UpdateCommand).rejects(conditionalError);

  const result = await service.updateSpool('ws-1', 'spool-missing', { updates: { brand: 'New Brand' } });

  expect(result).toBeNull();
});

test('updateSpool applies a partial update and returns the spool before and after', async () => {
  ddbMock.on(UpdateCommand).resolves({ Attributes: SAMPLE_SPOOL_ITEM });

  const result = await service.updateSpool('ws-1', 'spool-1', { updates: { brand: 'New Brand' } });

  expect(result?.spool).toMatchObject({ id: 'spool-1', brand: 'New Brand', remainingWeightG: 720 });
  expect(result?.previous.brand).toBe('Prusament');
  expect(result?.spool).not.toHaveProperty('PK');
  const call = ddbMock.commandCalls(UpdateCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    Key: { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' },
    ConditionExpression: 'attribute_exists(PK)',
    ReturnValues: 'ALL_OLD',
  });
});

test('updateSpool clears the fields set to null', async () => {
  ddbMock.on(UpdateCommand).resolves({ Attributes: { ...SAMPLE_SPOOL_ITEM, vendor: 'Prusa', dryingTempC: 55 } });

  const result = await service.updateSpool('ws-1', 'spool-1', { updates: { vendor: null, dryingTempC: null, brand: 'New Brand' } });

  expect(result?.spool).not.toHaveProperty('vendor');
  expect(result?.spool).not.toHaveProperty('dryingTempC');
  expect(result?.previous).toMatchObject({ vendor: 'Prusa', dryingTempC: 55 });
  const { UpdateExpression, ExpressionAttributeNames, ExpressionAttributeValues } =
    ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
  expect(UpdateExpression).toBe('SET #k0 = :v0, #k1 = :v1 REMOVE #r0, #r1');
  expect(ExpressionAttributeNames).toEqual({ '#k0': 'brand', '#k1': 'updatedAt', '#r0': 'vendor', '#r1': 'dryingTempC' });
  expect(Object.keys(ExpressionAttributeValues!)).toEqual([':v0', ':v1']);
});

test('updateSpool with nothing to change reads the spool instead of writing', async () => {
  ddbMock.on(GetCommand).resolves({ Item: SAMPLE_SPOOL_ITEM });

  const result = await service.updateSpool('ws-1', 'spool-1', { updates: {} });

  expect(result?.spool).toEqual(result?.previous);
  expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
});

test('updateSpool always bumps updatedAt server-side, even though the caller did not ask for it', async () => {
  ddbMock.on(UpdateCommand).resolves({
    Attributes: { ...SAMPLE_SPOOL_ITEM, brand: 'New Brand', updatedAt: '2026-06-01T00:00:00.000Z' },
  });

  await service.updateSpool('ws-1', 'spool-1', { updates: { brand: 'New Brand' } });

  const call = ddbMock.commandCalls(UpdateCommand)[0];
  const names = call.args[0].input.ExpressionAttributeNames as Record<string, string>;
  const values = call.args[0].input.ExpressionAttributeValues as Record<string, unknown>;
  const updatedAtNameKey = Object.entries(names).find(([, v]) => v === 'updatedAt')?.[0];

  expect(updatedAtNameKey).toBeDefined();
  const updatedAtValueKey = updatedAtNameKey!.replace('#k', ':v');
  expect(typeof values[updatedAtValueKey]).toBe('string');
});

test('deleteSpool says when the spool does not exist', async () => {
  const conditionalError = Object.assign(new Error('conditional check failed'), {
    name: 'ConditionalCheckFailedException',
  });
  ddbMock.on(DeleteCommand).rejects(conditionalError);

  const result = await service.deleteSpool('ws-1', 'spool-missing');

  expect(result).toBe('missing');
});

test('deleteSpool refuses a spool that is in a printer', async () => {
  ddbMock.on(DeleteCommand).rejects(
    Object.assign(new Error('conditional check failed'), { name: 'ConditionalCheckFailedException', Item: SAMPLE_SPOOL_ITEM }),
  );

  expect(await service.deleteSpool('ws-1', 'spool-1')).toBe('loaded');
});

test('deleteSpool deletes the item, if it is not in a printer', async () => {
  ddbMock.on(DeleteCommand).resolves({});

  const result = await service.deleteSpool('ws-1', 'spool-1');

  expect(result).toBe('deleted');
  const call = ddbMock.commandCalls(DeleteCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    Key: { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' },
    ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(loadedInPrinterId)',
  });
});

test('listSpools returns items from every page, not just the first', async () => {
  const second = { ...SAMPLE_SPOOL_ITEM, SK: 'SPOOL#spool-2', id: 'spool-2' };
  ddbMock
    .on(QueryCommand)
    .resolvesOnce({ Items: [SAMPLE_SPOOL_ITEM], LastEvaluatedKey: { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' } })
    .resolves({ Items: [second] });

  const result = await service.listSpools('ws-1');

  expect(result.map((s) => s.id)).toEqual(['spool-1', 'spool-2']);
});

test('createSpool sets the table keys last, so input can never override them', async () => {
  ddbMock.on(PutCommand).resolves({});

  // Simulates input that slipped past newSpoolSchema (e.g. a future caller).
  const input = { brand: 'X', PK: 'WORKSPACE#other', SK: 'SPOOL#x', type: 'OTHER' } as unknown as Parameters<SpoolService['createSpool']>[2];
  const result = await service.createSpool('ws-1', 'user-1', input);

  expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({
    PK: 'WORKSPACE#ws-1',
    SK: `SPOOL#${result.id}`,
    type: 'SPOOL',
  });
});

describe('input', () => {
  const body = {
    brand: 'Prusament', materialType: 'PLA', materialName: 'Galaxy Black', status: 'in_use',
    netWeightG: 1000, remainingWeightG: 1000, filamentDiameterMm: 1.75, tags: [],
  };
  const tag = { uid: '', standard: 'ISO15693', writeProtection: 'no', healthy: true };
  const create = (fields: object) => parseInput(newSpoolSchema, { ...body, ...fields });
  const change = (fields: object) => parseInput(spoolChangeSchema, fields).updates;
  const inYears = (years: number) => new Date(Date.now() + years * 365 * 24 * 60 * 60 * 1000).toISOString();

  test('a new spool lists every bad field at once, unknown and missing ones too', () => {
    expect(() => parseInput(newSpoolSchema, { ...body, brand: ' ', status: undefined, vendor: 7, addedBy: 'someone' })).toThrow(
      expect.objectContaining({
        statusCode: 400,
        message: "brand can't be blank; status is required; vendor must be text; addedBy isn't a known field",
      }),
    );
  });

  test.each([
    ['vendor', 7, 'must be text'],
    ['vendor', 'x'.repeat(81), 'can be at most 80 characters'],
    ['brand', '  ', "can't be blank"],
    ['materialName', 'x'.repeat(121), 'can be at most 120 characters'],
    ['serial', 'x'.repeat(65), 'can be at most 64 characters'],
    ['materialType', 'pla', "isn't in the right format"],
    ['colorHex', 'red', 'must be a color, such as #cf9161'],
    ['maxNozzleTempC', '220', 'must be a number'],
    ['maxNozzleTempC', 501, 'can be at most 500'],
    ['preheatTempC', -51, 'must be at least -50'],
    ['maxBedTempC', 251, 'can be at most 250'],
    ['netWeightG', Infinity, 'must be a number'], // what JSON.parse makes of 1e999
    ['netWeightG', 0, 'must be above 0'],
    ['remainingWeightG', -1, 'must be at least 0'],
    ['emptyContainerWeightG', 5001, 'can be at most 5000'],
    ['filamentDiameterMm', 5.1, 'can be at most 5'],
    ['totalLengthMm', 1e300, 'can be at most 15000000'],
    ['partCoolingFanPct', 101, 'can be at most 100'],
    ['purchasePriceCents', 24.99, 'must be a whole number'],
    ['purchaseCurrency', 'ZZZ', 'must be a currency code, such as USD'],
    ['purchasedAt', '2026-13-01', 'must be a date and time, such as 2026-12-28T17:02:11Z'],
    ['manufacturedAt', '1999-12-31T00:00:00Z', 'must be between the year 2000 and a year from now'],
    ['openedAt', inYears(2), 'must be between the year 2000 and a year from now'],
    ['status', 'banana', 'must be one of: in_use, stored, empty, archived'],
    ['tags', Array(33).fill('matte'), 'can have at most 32'],
    ['certifications', Array(17).fill('ul_2818'), 'can have at most 16'],
    ['certifications', 'ul_2818', 'must be a list'],
  ])('a %s of %j is a 400, on create and on update', (field, value, problem) => {
    // On create, a full weight that is wrong can be under what is left on it, too.
    const refused = (send: (fields: object) => unknown) => () => send(field === 'netWeightG' ? { [field]: value, remainingWeightG: 0 } : { [field]: value });

    expect(refused(create)).toThrow(`${field} ${problem}`);
    expect(refused(change)).toThrow(`${field} ${problem}`);
  });

  test('names the tag that is wrong', () => {
    expect(() => create({ tags: ['matte', 'Not A Tag'] })).toThrow("tags.1 isn't in the right format");
  });

  test('an update can clear an optional field with null, but not a required one', () => {
    expect(change({ vendor: null, dryingTempC: null })).toEqual({ vendor: null, dryingTempC: null });
    expect(() => change({ brand: null, remainingWeightG: null, tags: null })).toThrow(
      'brand must be text; tags must be a list; remainingWeightG must be a number',
    );
  });

  test("a tag's record is checked in full, and is only taken when a spool is added", () => {
    expect(create({ tag })).toMatchObject({ tag });
    expect(() => create({ tag: { ...tag, writeProtection: 'none', memoryUsedBytes: 1.5, password: 'x' } })).toThrow(
      "tag.writeProtection must be one of: no, irreversible, protect_page_unlockable; tag.memoryUsedBytes must be a whole number; tag.password isn't a known field",
    );
    expect(() => create({ tag: [] })).toThrow('tag must be an object');
    expect(() => change({ tag })).toThrow("tag isn't a known field");
  });

  test.each([
    [{ netWeightG: 500, remainingWeightG: 600 }, "netWeightG can't be less than what is left on it"],
    [{ minNozzleTempC: 240, maxNozzleTempC: 200 }, "maxNozzleTempC can't be below the minimum"],
  ])('%j is a 400, whatever else is wrong', (pair, message) => {
    expect(() => create(pair)).toThrow(message);
    expect(() => change(pair)).toThrow(message);
    expect(() => change({ ...pair, brand: 5 })).toThrow(`brand must be text; ${message}`);
  });
});

/** The two rules about two fields, when an edit sends only one of them. */
describe('an edit that has to fit what is saved', () => {
  let table: FakeTable;
  let spools: SpoolService;
  const save = (fields: object) => table.seed({ ...SAMPLE_SPOOL_ITEM, ...fields });
  const edit = (updates: SpoolUpdate, expectedRemainingWeightG?: number) => spools.updateSpool('ws-1', 'spool-1', { updates, expectedRemainingWeightG });
  const refusal = (field: string, message: string) => ({ statusCode: 400, code: 'VALIDATION_ERROR', details: { fields: [{ field, message }] } });

  beforeEach(() => {
    table = createFakeTable();
    spools = new SpoolService({ table });
    save({ minNozzleTempC: 200, maxNozzleTempC: 240 });
  });

  test.each<[SpoolUpdate, string, string]>([
    [{ remainingWeightG: 1001 }, 'remainingWeightG', "can't be more than the full weight"],
    [{ netWeightG: 719 }, 'netWeightG', "can't be less than what is left on it"],
    [{ minNozzleTempC: 241 }, 'minNozzleTempC', "can't be above the maximum"],
    [{ maxNozzleTempC: 199 }, 'maxNozzleTempC', "can't be below the minimum"],
  ])('%j is a 400, and nothing is saved', async (updates, field, message) => {
    await expect(edit(updates)).rejects.toMatchObject(refusal(field, message));
    expect(table.item('WORKSPACE#ws-1', 'SPOOL#spool-1')).toMatchObject({ netWeightG: 1000, remainingWeightG: 720, minNozzleTempC: 200, maxNozzleTempC: 240 });
  });

  test('as much as the other one is fine, and so is one whose other is not known, or is cleared', async () => {
    expect((await edit({ remainingWeightG: 1000, minNozzleTempC: 240 }))?.spool).toMatchObject({ remainingWeightG: 1000, minNozzleTempC: 240 });
    expect((await edit({ minNozzleTempC: 300, maxNozzleTempC: null }))?.spool).toMatchObject({ minNozzleTempC: 300 });
    expect((await edit({ minNozzleTempC: 400 }))?.spool).toMatchObject({ minNozzleTempC: 400 });
  });

  test('a weight that changed since the person saw it is said first', async () => {
    await expect(edit({ remainingWeightG: 1001 }, 900)).rejects.toMatchObject({ statusCode: 409, code: 'WEIGHT_CHANGED' });
    await expect(edit({ remainingWeightG: 1001 }, 720)).rejects.toMatchObject(refusal('remainingWeightG', "can't be more than the full weight"));
  });

  test('a spool from before the rules can still get other changes, and be put right', async () => {
    save({ netWeightG: 1000, remainingWeightG: 1200 });

    expect((await edit({ brand: 'New Brand' }))?.spool.brand).toBe('New Brand');
    expect((await edit({ remainingWeightG: 900 }, 1200))?.spool.remainingWeightG).toBe(900);
  });

  test('a spool that is gone is still not found', async () => {
    expect(await spools.updateSpool('ws-1', 'gone', { updates: { remainingWeightG: 5 } })).toBeNull();
  });
});

// "Not found" is read off a failed condition. A database that is throttled or
// down must not be mistaken for it.
test.each([
  ['updateSpool', () => service.updateSpool('ws-1', 'spool-1', { updates: { brand: 'X' } })],
  ['deleteSpool', () => service.deleteSpool('ws-1', 'spool-1')],
])('%s passes on a database failure as it is', async (_name, call) => {
  ddbMock.on(UpdateCommand).rejects(new Error('throttled'));
  ddbMock.on(DeleteCommand).rejects(new Error('throttled'));

  await expect(call()).rejects.toThrow('throttled');
});

describe('a weight set by hand', () => {
  const written = () => ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
  const refusal = (item?: object) => Object.assign(new Error('refused'), { name: 'ConditionalCheckFailedException', ...(item ? { Item: item } : {}) });

  test('is dated, so a print from before it is not taken off again', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SAMPLE_SPOOL_ITEM });

    const updated = await service.updateSpool('ws-1', 'spool-1', { updates: { remainingWeightG: 400 } });

    expect(updated?.spool.weighedAt).toBe(updated?.spool.updatedAt);
    expect(Object.values(written().ExpressionAttributeNames!)).toContain('weighedAt');
  });

  test('other changes leave its date alone', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SAMPLE_SPOOL_ITEM });

    await service.updateSpool('ws-1', 'spool-1', { updates: { brand: 'X' } });

    expect(Object.values(written().ExpressionAttributeNames!)).not.toContain('weighedAt');
  });

  test('can be conditional on the weight the person saw', async () => {
    const change = parseInput(spoolChangeSchema, { remainingWeightG: 400, expectedRemainingWeightG: 720 });
    expect(change).toEqual({ updates: { remainingWeightG: 400 }, expectedRemainingWeightG: 720 });
    ddbMock.on(UpdateCommand).rejects(refusal(SAMPLE_SPOOL_ITEM));
    ddbMock.on(GetCommand).resolves({ Item: { ...SAMPLE_SPOOL_ITEM, remainingWeightG: 700 } });

    await expect(service.updateSpool('ws-1', 'spool-1', change)).rejects.toMatchObject({ statusCode: 409, code: 'WEIGHT_CHANGED' });

    expect(written()).toMatchObject({ ConditionExpression: 'remainingWeightG = :expected AND (attribute_not_exists(#netWeightG) OR #netWeightG >= :v0)' });
    expect(written().ExpressionAttributeValues).toMatchObject({ ':expected': 720 });
  });

  test('on a spool that is gone is still not found', async () => {
    ddbMock.on(UpdateCommand).rejects(refusal());

    expect(await service.updateSpool('ws-1', 'spool-1', { updates: { remainingWeightG: 1 }, expectedRemainingWeightG: 2 })).toBeNull();
  });

  test.each(['720', null])('the weight the person saw has to be a number, not %j', (expectedRemainingWeightG) => {
    expect(() => parseInput(spoolChangeSchema, { remainingWeightG: 1, expectedRemainingWeightG })).toThrow('expectedRemainingWeightG must be a number');
  });

  test('a new spool that is not full was weighed when it was added', async () => {
    ddbMock.on(PutCommand).resolves({});
    const body = { brand: 'B', materialType: 'PLA', materialName: 'N', tags: [], netWeightG: 1000, filamentDiameterMm: 1.75, status: 'stored' };
    const create = (remainingWeightG: number) => service.createSpool('ws-1', 'user-1', parseInput(newSpoolSchema, { ...body, remainingWeightG }));

    expect((await create(600)).weighedAt).toEqual(expect.any(String));
    expect(await create(1000)).not.toHaveProperty('weighedAt');
  });
});

test('findByTags finds the one spool with a tag, whatever the case, and none when two have it', async () => {
  const tagged = (id: string, instanceUuid?: string) => ({ ...SAMPLE_SPOOL_ITEM, id, instanceUuid });
  ddbMock.on(QueryCommand).resolves({ Items: [tagged('a', 'AA-1'), tagged('b', 'bb-2'), tagged('c', 'bb-2'), tagged('d')] });

  const found = await service.findByTags('ws-1', ['aa-1', 'bb-2', 'cc-3']);

  expect([...found].map(([uuid, { id }]) => [uuid, id])).toEqual([['aa-1', 'a']]);
  ddbMock.reset();
  expect(await service.findByTags('ws-1', [])).toEqual(new Map());
  expect(ddbMock.calls()).toHaveLength(0);
});

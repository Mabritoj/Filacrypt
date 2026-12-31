import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DeleteCommandInput,
  type GetCommandInput,
  type PutCommandInput,
  type QueryCommandInput,
  type TransactWriteCommandInput,
  type UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('data-layer');

type Item = Record<string, unknown>;
type WithoutTable<T> = Omit<T, 'TableName'>;

/** A table item's primary key. */
export interface ItemKey {
  PK: string;
  SK: string;
}

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

/**
 * One operation of a transaction, without TableName: exactly one of Put,
 * Update, Delete or ConditionCheck, as in the SDK.
 */
export type TransactOperation = {
  [K in keyof TransactItem]?: WithoutTable<NonNullable<TransactItem[K]>>;
};

/**
 * The only module that talks to DynamoDB. Domain services read and write
 * through a `Table`; they never construct an SDK client or a Command, and
 * never see the table name.
 */
export interface Table {
  /** The item, or undefined when the key doesn't exist. */
  get(params: WithoutTable<GetCommandInput>): Promise<Item | undefined>;
  put(params: WithoutTable<PutCommandInput>): Promise<void>;
  /** The `Attributes` the update returned (per `ReturnValues`), if any. */
  update(params: WithoutTable<UpdateCommandInput>): Promise<Item | undefined>;
  delete(params: WithoutTable<DeleteCommandInput>): Promise<void>;
  /** Runs the query to exhaustion: every page, never a silently truncated first 1MB. */
  query(params: WithoutTable<QueryCommandInput>): Promise<Item[]>;
  /** At most the first `Limit` items of the query, for reading the newest few of many. Don't filter: it counts before. */
  queryFirst(params: WithoutTable<QueryCommandInput> & { Limit: number }): Promise<Item[]>;
  /**
   * All-or-nothing write of up to 100 operations. Cancelled only because
   * another write was under way on one of the items, it is tried again.
   */
  transactWrite(operations: TransactOperation[]): Promise<void>;
  /**
   * Deletes every key, 25 per BatchWriteItem call, retrying the items DynamoDB
   * reports as unprocessed with exponential backoff (unprocessed items mean
   * throttling, so an immediate retry usually fails again). Throws if some are
   * still unprocessed after MAX_UNPROCESSED_RETRIES attempts, rather than
   * silently leaving them.
   */
  batchDelete(keys: ItemKey[]): Promise<void>;
  /**
   * Reads every key, 100 per BatchGetItem call (each key once: DynamoDB
   * rejects duplicates), retrying unprocessed keys with the same backoff as
   * batchDelete. Items come back in no particular order, and a key that
   * doesn't exist is simply absent. Throws rather than return a partial result.
   */
  batchGet(keys: ItemKey[], options?: BatchGetOptions): Promise<Item[]>;
}

/** Applied to every key of a batchGet. */
export interface BatchGetOptions {
  ProjectionExpression?: string;
  ExpressionAttributeNames?: Record<string, string>;
  ConsistentRead?: boolean;
}

const BATCH_WRITE_LIMIT = 25;
const BATCH_GET_LIMIT = 100;
const MAX_UNPROCESSED_RETRIES = 5;
const MAX_CONFLICT_ATTEMPTS = 4;
const RETRY_BASE_DELAY_MS = 50;

/**
 * The wait before retry number `retry` (1-based): 50, 100, 200, 400 ms...,
 * with "equal jitter" -- a random point in the upper half of that window --
 * so concurrent callers that were throttled together don't retry in lockstep.
 */
function retryDelayMs(retry: number): number {
  const window = RETRY_BASE_DELAY_MS * 2 ** (retry - 1);
  return Math.round(window / 2 + (Math.random() * window) / 2);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let client: DynamoDBDocumentClient | undefined;

function getClient(): DynamoDBDocumentClient {
  client ??= DynamoDBDocumentClient.from(new DynamoDBClient({}));
  return client;
}

/**
 * Runs a Query to exhaustion. DynamoDB returns at most 1MB per call and signals
 * more data with LastEvaluatedKey; ignoring it silently truncates the result.
 */
async function queryAll(input: QueryCommandInput): Promise<Item[]> {
  const items: Item[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const result = await getClient().send(new QueryCommand({ ...input, ExclusiveStartKey: cursor }));
    items.push(...(result.Items ?? []));
    cursor = result.LastEvaluatedKey;
  } while (cursor);
  return items;
}

function createTable(tableName: string): Table {
  return {
    async get(params) {
      const result = await getClient().send(new GetCommand({ ...params, TableName: tableName }));
      return result.Item;
    },
    async put(params) {
      await getClient().send(new PutCommand({ ...params, TableName: tableName }));
    },
    async update(params) {
      const result = await getClient().send(new UpdateCommand({ ...params, TableName: tableName }));
      return result.Attributes;
    },
    async delete(params) {
      await getClient().send(new DeleteCommand({ ...params, TableName: tableName }));
    },
    query(params) {
      return queryAll({ ...params, TableName: tableName });
    },
    async queryFirst(params) {
      const result = await getClient().send(new QueryCommand({ ...params, TableName: tableName }));
      return result.Items ?? [];
    },
    async transactWrite(operations) {
      const TransactItems = operations.map((operation) =>
        Object.fromEntries(
          Object.entries(operation).map(([kind, params]) => [kind, { ...params, TableName: tableName }]),
        ),
      ) as TransactItem[];
      for (let attempt = 1; ; attempt++) {
        try {
          await getClient().send(new TransactWriteCommand({ TransactItems }));
          return;
        } catch (err) {
          const reasons = transactionCancellationCodes(err).filter((code) => code && code !== 'None');
          const onlyConflicts = reasons.length > 0 && reasons.every((code) => code === 'TransactionConflict');
          if (!onlyConflicts || attempt >= MAX_CONFLICT_ATTEMPTS) throw err;
          await sleep(retryDelayMs(attempt));
        }
      }
    },
    async batchGet(keys, options = {}) {
      const unique = [...new Map(keys.map((key) => [JSON.stringify([key.PK, key.SK]), { PK: key.PK, SK: key.SK }])).values()];
      const items: Item[] = [];

      for (let i = 0; i < unique.length; i += BATCH_GET_LIMIT) {
        let pending: ItemKey[] = unique.slice(i, i + BATCH_GET_LIMIT);

        for (let attempt = 0; pending.length > 0; attempt++) {
          if (attempt >= MAX_UNPROCESSED_RETRIES) {
            throw new Error(`batchGet: ${pending.length} key(s) still unprocessed after ${MAX_UNPROCESSED_RETRIES} retries`);
          }
          if (attempt > 0) await sleep(retryDelayMs(attempt));
          const result = await getClient().send(
            new BatchGetCommand({ RequestItems: { [tableName]: { Keys: pending, ...options } } }),
          );
          items.push(...(result.Responses?.[tableName] ?? []));
          pending = (result.UnprocessedKeys?.[tableName]?.Keys ?? []) as ItemKey[];
        }
      }
      return items;
    },
    async batchDelete(keys) {
      for (let i = 0; i < keys.length; i += BATCH_WRITE_LIMIT) {
        let requests = keys.slice(i, i + BATCH_WRITE_LIMIT).map((key) => ({ DeleteRequest: { Key: { PK: key.PK, SK: key.SK } } }));

        for (let attempt = 0; requests.length > 0; attempt++) {
          if (attempt >= MAX_UNPROCESSED_RETRIES) {
            throw new Error(
              `batchDelete: ${requests.length} item(s) still unprocessed after ${MAX_UNPROCESSED_RETRIES} retries`,
            );
          }
          if (attempt > 0) await sleep(retryDelayMs(attempt));
          const result = await getClient().send(new BatchWriteCommand({ RequestItems: { [tableName]: requests } }));
          requests = (result.UnprocessedItems?.[tableName] ?? []) as typeof requests;
        }
      }
    },
  };
}

/**
 * Every table operation writes an entry and a finish line (layer "data",
 * step "dynamodb.<operation>"), under the request's correlation ID.
 */
function traceTable(table: Table): Table {
  const trace = <K extends keyof Table>(operation: K) =>
    traceAsync(logger, 'data', `dynamodb.${operation}`, table[operation] as (...args: never[]) => Promise<unknown>) as Table[K];
  return {
    get: trace('get'),
    put: trace('put'),
    update: trace('update'),
    delete: trace('delete'),
    query: trace('query'),
    queryFirst: trace('queryFirst'),
    transactWrite: trace('transactWrite'),
    batchGet: trace('batchGet'),
    batchDelete: trace('batchDelete'),
  };
}

let mainTable: Table | undefined;

/** The app's single DynamoDB table (`TABLE_NAME`). */
export function getMainTable(): Table {
  mainTable ??= traceTable(createTable(requireEnv('TABLE_NAME')));
  return mainTable;
}

/**
 * The per-operation codes of a cancelled transaction, in operation order
 * (e.g. `[undefined, 'ConditionalCheckFailed']`); empty for any other error.
 */
export function transactionCancellationCodes(err: unknown): (string | undefined)[] {
  const reasons = (err as { CancellationReasons?: { Code?: string }[] } | null)?.CancellationReasons;
  return reasons?.map((reason) => reason.Code) ?? [];
}

/**
 * True when a transaction was cancelled because what it was based on has
 * changed: a condition no longer held, or another write got to an item first.
 */
export function isTransactionOutdated(err: unknown): boolean {
  return transactionCancellationCodes(err).some((code) => code === 'ConditionalCheckFailed' || code === 'TransactionConflict');
}

/** True when a write's `ConditionExpression` rejected it. */
export function isConditionalCheckFailed(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'ConditionalCheckFailedException';
}

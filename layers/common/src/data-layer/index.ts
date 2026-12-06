import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  DeleteCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
  type DeleteCommandInput,
  type GetCommandInput,
  type PutCommandInput,
  type QueryCommandInput,
  type UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { config } from 'env-config';
import { queryAll } from 'dynamo-utils';

type Item = Record<string, unknown>;
type WithoutTable<T> = Omit<T, 'TableName'>;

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
}

let client: DynamoDBDocumentClient | undefined;

function getClient(): DynamoDBDocumentClient {
  client ??= DynamoDBDocumentClient.from(new DynamoDBClient({}));
  return client;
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
      return queryAll(getClient(), { ...params, TableName: tableName });
    },
  };
}

let mainTable: Table | undefined;

/** The app's single DynamoDB table (`TABLE_NAME`). */
export function getMainTable(): Table {
  mainTable ??= createTable(config.tableName);
  return mainTable;
}

/** True when a write's `ConditionExpression` rejected it. */
export function isConditionalCheckFailed(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'ConditionalCheckFailedException';
}

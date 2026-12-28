/**
 * Pure helpers for the single-table item shape. No AWS SDK here: every read
 * and write goes through data-layer, which is the only DynamoDB client.
 */

/** Strips the single-table internal keys before an item crosses an API boundary. */
export function omitDynamoKeys<T>(item: Record<string, unknown>): T {
  const { PK, SK, type, ...rest } = item;
  return rest as T;
}

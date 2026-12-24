/**
 * Pure helpers for the single-table item shape. No AWS SDK here: every read
 * and write goes through data-layer, which is the only DynamoDB client.
 */

/** Strips the single-table internal keys before an item crosses an API boundary. */
export function omitDynamoKeys<T>(item: Record<string, unknown>): T {
  const { PK, SK, type, ...rest } = item;
  return rest as T;
}

/**
 * Whether a value from a request is a number DynamoDB can store. JSON allows
 * numbers it can't: 1e999 parses to Infinity, and the SDK throws on anything
 * past the safe integers.
 */
export function isStorableNumber(value: unknown): value is number {
  return typeof value === 'number' && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
}

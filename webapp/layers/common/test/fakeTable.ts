import type { ItemKey, Table, TransactOperation } from 'data-layer';

/**
 * An in-memory `Table` for tests about what ends up stored. Unlike a mocked
 * client it evaluates conditions and applies transactions as a whole, so "two
 * people load the same slot" can be tested for its outcome. It knows only the
 * expressions our services use and throws on anything else.
 */
export interface FakeTable extends Table {
  /** Every stored item, in key order. */
  items(): Item[];
  /** The item under a key, as stored. */
  item(PK: string, SK: string): Item | undefined;
  seed(...items: Item[]): void;
  /** Runs once, right before the next transaction: what someone else does at the same moment. */
  beforeNextTransaction(change: () => Promise<unknown> | void): void;
}

type Item = Record<string, unknown>;
interface Expressions {
  ExpressionAttributeNames?: Record<string, string>;
  ExpressionAttributeValues?: Record<string, unknown>;
}

const idOf = ({ PK, SK }: { PK?: unknown; SK?: unknown }) => `${String(PK)}\u0000${String(SK)}`;
const copy = <T>(value: T): T => structuredClone(value);

function operand(token: string, item: Item | undefined, { ExpressionAttributeNames: names, ExpressionAttributeValues: values }: Expressions): unknown {
  if (token.startsWith(':')) {
    if (!values || !(token in values)) throw new Error(`No value for ${token}`);
    return values[token];
  }
  if (token.startsWith('#')) {
    if (!names || !(token in names)) throw new Error(`No name for ${token}`);
    return item?.[names[token]];
  }
  return item?.[token];
}

const compare: Record<string, (a: never, b: never) => boolean> = {
  '=': (a, b) => a === b,
  '<>': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
};

/** One clause of an AND: a comparison, an attribute_exists-style call, or `(one OR another)`. */
function holdsClause(clause: string, item: Item | undefined, expressions: Expressions): boolean {
  const either = /^\((.+ OR .+)\)$/.exec(clause);
  if (either) return either[1].split(' OR ').some((option) => holdsClause(option, item, expressions));
  const call = /^(attribute_exists|attribute_not_exists|begins_with)\((\S+?)(?:, (\S+))?\)$/.exec(clause);
  if (call) {
    const value = operand(call[2], item, expressions);
    if (call[1] === 'begins_with') return typeof value === 'string' && value.startsWith(operand(call[3], item, expressions) as string);
    return (value !== undefined) === (call[1] === 'attribute_exists');
  }
  const between = /^(\S+) BETWEEN (\S+) TO (\S+)$/.exec(clause);
  if (between) {
    const [value, low, high] = between.slice(1).map((token) => operand(token, item, expressions) as string);
    return value >= low && value <= high;
  }
  const comparison = /^(\S+) (=|<>|<=|>=|<|>) (\S+)$/.exec(clause);
  if (!comparison) throw new Error(`fakeTable can't evaluate: ${clause}`);
  const [left, right] = [comparison[1], comparison[3]].map((token) => operand(token, item, expressions));
  // DynamoDB never matches a comparison with a missing attribute, except "<>".
  if (left === undefined || right === undefined) return comparison[2] === '<>';
  return compare[comparison[2]](left as never, right as never);
}

function holds(expression: string | undefined, item: Item | undefined, expressions: Expressions): boolean {
  if (!expression) return true;
  if (expression.startsWith('(') || expression.includes(' AND ')) return holdsAll(expression, item, expressions);
  return expression.split(' OR ').some((clause) => holdsClause(clause, item, expressions));
}

function holdsAll(expression: string, item: Item | undefined, expressions: Expressions): boolean {
  return expression
    .replace(/BETWEEN (\S+) AND/g, 'BETWEEN $1 TO')
    .split(' AND ')
    .every((clause) => holdsClause(clause, item, expressions));
}

function applyUpdate(key: Item, before: Item | undefined, params: Expressions & { UpdateExpression?: string }): Item {
  const after = { ...(before ?? key) };
  const nameOf = (token: string) => (token.startsWith('#') ? params.ExpressionAttributeNames![token] : token);
  for (const [, action, list] of params.UpdateExpression!.matchAll(/(SET|REMOVE|ADD) (.*?)(?= SET | REMOVE | ADD |$)/g)) {
    for (const part of list.split(', ')) {
      if (action === 'ADD') {
        const [target, amount] = part.split(' ');
        after[nameOf(target)] = ((after[nameOf(target)] as number | undefined) ?? 0) + (operand(amount, before, params) as number);
        continue;
      }
      if (action === 'REMOVE') {
        delete after[nameOf(part)];
        continue;
      }
      const [target, source] = part.split(' = ');
      const value = operand(source, before, params);
      if (value === undefined) throw new Error(`fakeTable can't set ${part}`);
      after[nameOf(target)] = value;
    }
  }
  return after;
}

const conditionFailed = (item: Item | undefined) =>
  Object.assign(new Error('The conditional request failed'), { name: 'ConditionalCheckFailedException', ...(item ? { Item: item } : {}) });

export function createFakeTable(...initial: Item[]): FakeTable {
  const stored = new Map<string, Item>();
  let interruption: (() => Promise<unknown> | void) | undefined;
  const find = (key: Item) => stored.get(idOf(key));
  const sorted = () => [...stored.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, item]) => item);

  const select = (params: Expressions & { KeyConditionExpression?: string; ScanIndexForward?: boolean }) => {
    const found = sorted().filter((item) => holds(params.KeyConditionExpression, item, params));
    return copy(params.ScanIndexForward === false ? found.reverse() : found);
  };

  /** Checks one write and returns how to make it, so a transaction can check them all first. */
  function prepare(operation: TransactOperation): { id: string; passes: boolean; write: () => void } {
    const [[kind, params]] = Object.entries(operation) as [string, Expressions & { Key?: Item; Item?: Item; ConditionExpression?: string; UpdateExpression?: string }][];
    const key = (params.Key ?? params.Item)!;
    const before = find(key);
    return {
      id: idOf(key),
      passes: holds(params.ConditionExpression, before, params),
      write: () => {
        if (kind === 'Put') stored.set(idOf(key), copy(params.Item!));
        if (kind === 'Delete') stored.delete(idOf(key));
        if (kind === 'Update') stored.set(idOf(key), copy(applyUpdate(key, before, params)));
      },
    };
  }

  function single(operation: TransactOperation, key: Item) {
    const { passes, write } = prepare(operation);
    if (!passes) throw conditionFailed(copy(find(key)));
    write();
  }

  const table: FakeTable = {
    items: () => copy(sorted()),
    item: (PK, SK) => copy(find({ PK, SK })),
    seed: (...items) => items.forEach((item) => stored.set(idOf(item), copy(item))),
    beforeNextTransaction: (change) => {
      interruption = change;
    },
    get: async ({ Key }) => copy(find(Key!)),
    put: async (params) => single({ Put: params }, params.Item!),
    update: async (params) => {
      const before = copy(find(params.Key!));
      single({ Update: params as never }, params.Key!);
      return params.ReturnValues === 'ALL_NEW' ? copy(find(params.Key!)) : params.ReturnValues === 'ALL_OLD' ? before : undefined;
    },
    delete: async (params) => single({ Delete: params }, params.Key!),
    query: async (params) => select(params),
    queryFirst: async (params) => select(params).slice(0, params.Limit),
    batchGet: async (keys: ItemKey[]) => [...new Set(keys.map(idOf))].flatMap((id) => (stored.has(id) ? [copy(stored.get(id)!)] : [])),
    batchDelete: async (keys: ItemKey[]) => keys.forEach((key) => stored.delete(idOf(key))),
    transactWrite: async (operations) => {
      const change = interruption;
      interruption = undefined;
      await change?.();

      const prepared = operations.map(prepare);
      if (operations.length > 100) throw new Error('A transaction holds at most 100 operations');
      if (new Set(prepared.map(({ id }) => id)).size !== prepared.length) {
        throw new Error('Transaction request cannot include multiple operations on one item');
      }
      if (prepared.some(({ passes }) => !passes)) {
        throw Object.assign(new Error('Transaction cancelled'), {
          name: 'TransactionCanceledException',
          CancellationReasons: prepared.map(({ passes }) => ({ Code: passes ? 'None' : 'ConditionalCheckFailed' })),
        });
      }
      prepared.forEach(({ write }) => write());
    },
  };
  table.seed(...initial);
  return table;
}

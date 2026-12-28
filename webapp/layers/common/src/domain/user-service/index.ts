import { randomUUID } from 'crypto';
import { getMainTable, isConditionalCheckFailed, transactionCancellationCodes, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { currency, isDistinct, LIMITS, materialType, text, z } from 'input-validation';
import { deleteUser as deleteDirectoryUser } from 'user-directory';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('user-service');

export interface UserPreferences {
  weightUnit: string;
  temperatureUnit: string;
  lengthUnit: string;
  currency: string;
  theme: string;
  defaultEntryMode: string;
  /** Material types the user has put in order on the inventory page, first to last. Empty means automatic. */
  materialOrder: string[];
}

export interface UserProfile {
  id: string;
  name: string;
  username: string;
  email: string;
  emailVerified: boolean;
  avatarUrl?: string;
  preferences: UserPreferences;
  createdAt: string;
}

/** What signing up takes. Usernames from before these rules keep working. */
export const setupSchema = z.strictObject({
  name: text(LIMITS.name),
  username: z
    .string()
    .trim()
    .min(LIMITS.usernameMin)
    .max(LIMITS.username)
    .regex(/^[\w.-]*$/, { error: 'can only have letters, numbers, dots, dashes and underscores' }),
});
export type SetupInput = z.output<typeof setupSchema>;

const MAX_MATERIAL_ORDER = 100;

/** What changing preferences takes: any of them, under `preferences`. */
export const preferencesSchema = z.strictObject({
  preferences: z
    .strictObject({
      weightUnit: z.enum(['g', 'kg']),
      temperatureUnit: z.enum(['C', 'F']),
      lengthUnit: z.enum(['m', 'ft']),
      currency: currency(),
      theme: z.enum(['dark', 'light']),
      defaultEntryMode: z.enum(['nfc', 'manual']),
      materialOrder: z.array(materialType()).max(MAX_MATERIAL_ORDER).refine(isDistinct, { error: 'names a material type more than once' }),
    } satisfies Record<keyof UserPreferences, z.ZodType>)
    .partial(),
});

export interface NewUser extends SetupInput {
  userId: string;
  email: string;
  emailVerified: boolean;
}

/** What `provisionUser` did: created the account, or found it already there. */
export type ProvisionResult =
  | { status: 'created'; user: UserProfile; workspaceId: string }
  | { status: 'alreadyProvisioned' };

const DEFAULT_PREFERENCES: UserPreferences = {
  weightUnit: 'g',
  temperatureUnit: 'C',
  lengthUnit: 'm',
  currency: 'USD',
  theme: 'dark',
  defaultEntryMode: 'nfc',
  materialOrder: [],
};

const profileKey = (userId: string) => ({ PK: `USER#${userId}`, SK: 'PROFILE' });
const reservationKey = (username: string) => ({ PK: `USERNAME#${username.toLowerCase()}`, SK: 'RESERVATION' });

const usernameTaken = () => httpError(409, 'USERNAME_TAKEN', 'Username is already taken');

/** The API shape of a profile item: only these fields, never index keys. */
function toUserProfile(item: Record<string, unknown>): UserProfile {
  const preferences = item.preferences as Partial<UserPreferences>;
  return {
    id: item.id as string,
    name: item.name as string,
    username: item.username as string,
    email: item.email as string,
    emailVerified: item.emailVerified as boolean,
    avatarUrl: item.avatarUrl as string | undefined,
    preferences: {
      weightUnit: preferences.weightUnit!,
      temperatureUnit: preferences.temperatureUnit!,
      lengthUnit: preferences.lengthUnit!,
      currency: preferences.currency!,
      theme: preferences.theme!,
      // Profiles stored before these settings existed read as the original default.
      defaultEntryMode: preferences.defaultEntryMode ?? 'nfc',
      materialOrder: preferences.materialOrder ?? [],
    },
    createdAt: item.createdAt as string,
  };
}

/** The sign-in directory (Cognito); injectable for tests. */
export interface UserDirectory {
  deleteUser(userId: string): Promise<void>;
}

export class UserService {
  private readonly table: Table;
  private readonly directory: UserDirectory;

  constructor({ table, directory }: { table?: Table; directory?: UserDirectory } = {}) {
    this.table = table ?? getMainTable();
    this.directory = directory ?? { deleteUser: deleteDirectoryUser };
  }

  /**
   * Null until the user has completed sign-up. `consistent` forces a strongly
   * consistent read, for when the profile may have been written moments ago.
   */
  async getProfile(userId: string, { consistent = false }: { consistent?: boolean } = {}): Promise<UserProfile | null> {
    const item = await this.table.get({ Key: profileKey(userId), ...(consistent ? { ConsistentRead: true } : {}) });
    return item ? toUserProfile(item) : null;
  }

  /** The user's username, or null when they have no profile. */
  async getUsername(userId: string): Promise<string | null> {
    const item = await this.table.get({ Key: profileKey(userId) });
    return (item?.username as string | undefined) ?? null;
  }

  /** The user's display name, or null when they have no profile. */
  async getDisplayName(userId: string): Promise<string | null> {
    const item = await this.table.get({ Key: profileKey(userId) });
    return (item?.name as string | undefined) ?? null;
  }

  /** Null when the user doesn't exist. With nothing to change, it's a plain read. */
  async updatePreferences(
    userId: string,
    updates: Partial<UserPreferences>,
  ): Promise<UserProfile | null> {
    const keys = Object.keys(updates) as (keyof UserPreferences)[];
    if (keys.length === 0) return this.getProfile(userId);

    try {
      const attributes = await this.table.update({
        Key: profileKey(userId),
        UpdateExpression: `SET ${keys.map((_key, i) => `preferences.#k${i} = :v${i}`).join(', ')}`,
        ExpressionAttributeNames: Object.fromEntries(keys.map((key, i) => [`#k${i}`, key])),
        ExpressionAttributeValues: Object.fromEntries(keys.map((key, i) => [`:v${i}`, updates[key]])),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      });
      logger.info('Preferences updated', { userId, keys });
      return toUserProfile(attributes!);
    } catch (err) {
      if (isConditionalCheckFailed(err)) return null;
      throw err;
    }
  }

  /**
   * GSI2 (the email index invite-by-email relies on) is only written at
   * sign-up, so users provisioned before that feature have none. Sign-up is
   * hit on every app load, so it self-heals here instead of in a migration.
   * Does nothing for a user with no profile yet, so it is safe to run before
   * knowing whether the user exists.
   */
  async ensureEmailIndex(userId: string, email: string): Promise<void> {
    const expectedGsi2Pk = `EMAIL#${email.toLowerCase()}`;

    const item = await this.table.get({ Key: profileKey(userId) });
    if (!item) return;
    if (item.GSI2PK === expectedGsi2Pk && item.GSI2SK === 'PROFILE') return;

    logger.info('Backfilling missing/stale GSI2 email index for existing user', { userId });
    await this.table.update({
      Key: profileKey(userId),
      UpdateExpression: 'SET GSI2PK = :gsi2pk, GSI2SK = :gsi2sk',
      ExpressionAttributeValues: { ':gsi2pk': expectedGsi2Pk, ':gsi2sk': 'PROFILE' },
      ConditionExpression: 'attribute_exists(PK)',
    });
  }

  /** 409 USERNAME_TAKEN when the username is reserved (case-insensitively). */
  async assertUsernameAvailable(username: string): Promise<void> {
    const item = await this.table.get({ Key: reservationKey(username) });
    if (item) {
      logger.info('Username already taken', { username });
      throw usernameTaken();
    }
  }

  /**
   * Creates the account as ONE transaction -- a deliberate cross-item write,
   * owned here because a half-created account is unusable:
   *
   *   [0] the USER# profile        (fails if the user already exists)
   *   [1] their first workspace
   *   [2] their owner membership of it
   *   [3] the USERNAME# reservation (fails if the username is taken)
   *
   * A concurrent sign-up of the same user loses on [0] and reports
   * `alreadyProvisioned`; a username taken concurrently loses on [3] and is
   * a 409 USERNAME_TAKEN.
   */
  async provisionUser(newUser: NewUser): Promise<ProvisionResult> {
    const { userId, email, emailVerified, name, username } = newUser;
    const workspaceId = randomUUID();
    const now = new Date().toISOString();

    const profile = {
      ...profileKey(userId),
      type: 'USER',
      id: userId,
      name,
      username,
      email,
      emailVerified,
      GSI2PK: `EMAIL#${email.toLowerCase()}`,
      GSI2SK: 'PROFILE',
      preferences: { ...DEFAULT_PREFERENCES },
      createdAt: now,
    };

    try {
      await this.table.transactWrite([
        { Put: { Item: profile, ConditionExpression: 'attribute_not_exists(PK)' } },
        {
          Put: {
            Item: {
              PK: `WORKSPACE#${workspaceId}`,
              SK: 'METADATA',
              type: 'WORKSPACE',
              id: workspaceId,
              name: `${name}'s Workspace`,
              ownerId: userId,
              lowStockThresholdG: 200,
              defaultDiameterMm: 1.75,
              defaultEmptySpoolWeightG: 215,
              createdAt: now,
            },
          },
        },
        {
          Put: {
            Item: {
              PK: `WORKSPACE#${workspaceId}`,
              SK: `MEMBER#${userId}`,
              type: 'MEMBERSHIP',
              GSI1PK: `USER#${userId}`,
              GSI1SK: `WORKSPACE#${workspaceId}`,
              role: 'owner',
              joinedAt: now,
            },
          },
        },
        {
          Put: {
            Item: { ...reservationKey(username), type: 'USERNAME_RESERVATION', userId },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      ]);
    } catch (err) {
      const codes = transactionCancellationCodes(err);
      if (codes[0] === 'ConditionalCheckFailed') {
        logger.info('User already provisioned (concurrent request)', { userId });
        return { status: 'alreadyProvisioned' };
      }
      if (codes[3] === 'ConditionalCheckFailed') {
        logger.info('Username taken (concurrent request)', { userId, username });
        throw usernameTaken();
      }
      throw err;
    }

    logger.info('Provisioned new user', { userId, workspaceId });
    return { status: 'created', user: toUserProfile(profile), workspaceId };
  }

  /** Removes the user's sign-in (their Cognito user), so they can no longer authenticate. */
  async deleteSignIn(userId: string): Promise<void> {
    await this.directory.deleteUser(userId);
    logger.info('Sign-in deleted', { userId });
  }

  /**
   * Deletes the profile and the username reservation, both or neither: a
   * reservation left behind would keep the username taken for good, since only
   * the profile says whose it was.
   */
  async deleteProfile(userId: string, username: string): Promise<void> {
    await this.table.transactWrite([
      { Delete: { Key: profileKey(userId) } },
      { Delete: { Key: reservationKey(username) } },
    ]);
    logger.info('User profile deleted', { userId });
  }
}

// Every method writes an entry and a finish line (layer "service", step "UserService.<method>").
traceMethods(UserService, logger, 'UserService');

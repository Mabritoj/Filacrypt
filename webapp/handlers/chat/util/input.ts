import { identifier, parseInput, text, z } from 'input-validation';
import { COLOR_FAMILIES, SPOOL_STATUSES } from 'spool-service';
import type { ChatRequestBody } from '../types.js';
import { DIAMETERS_MM } from './tools.js';
import { MATERIAL_TAGS, MATERIAL_TYPES } from './vocabularies.js';

/**
 * How much of a conversation one request may send, in messages and characters.
 * The model is paid for by the word, so these cap what a question can cost.
 * The website keeps to the same limits (features/chat/useChatStream.ts).
 */
export const CHAT_LIMITS = { messages: 20, question: 2000, answer: 20000 };

const messageSchema = z
  .strictObject({ role: z.enum(['user', 'assistant']), content: z.string().max(CHAT_LIMITS.answer) })
  .refine(({ role, content }) => role === 'assistant' || content.length <= CHAT_LIMITS.question, {
    path: ['content'],
    error: `can be at most ${CHAT_LIMITS.question} characters`,
  });

/** A time zone by name, such as Europe/Prague. */
const timeZone = z
  .string()
  .max(60)
  .refine(
    (name) => {
      try {
        return Boolean(new Intl.DateTimeFormat('en', { timeZone: name }));
      } catch {
        return false;
      }
    },
    { error: 'must be a time zone, such as Europe/Prague' },
  );

const requestSchema = z.strictObject({
  workspaceId: identifier(),
  messages: z
    .array(messageSchema)
    .min(1)
    .max(CHAT_LIMITS.messages)
    .refine((messages) => messages.at(-1)?.role === 'user' && messages.at(-1)?.content.trim() !== '', { error: 'must end with a question' }),
  timeZone: timeZone.default('UTC'),
  viewing: z.strictObject({ kind: z.enum(['spool', 'project']), id: identifier() }).optional(),
});

/** The request body, or a 400 that says what is wrong with it. */
export function parseChatRequest(body: unknown): ChatRequestBody {
  return parseInput(requestSchema, body);
}

/**
 * What the model asked a tool for. Bedrock doesn't hold it to the tool's
 * schema, so it is checked here. A workspaceId is dropped: the workspace
 * always comes from the membership-checked request.
 */
const reader =
  <Schema extends z.ZodType>(schema: Schema) =>
  ({ workspaceId: _ignored, ...input }: Record<string, unknown>): z.output<Schema> =>
    parseInput(schema, input);

const day = () => z.iso.date({ error: 'must be a day, such as 2026-12-28' });

export const parseSpoolFilters = reader(
  z
    .strictObject({
      colorFamily: z.enum(COLOR_FAMILIES),
      materialType: z.enum(MATERIAL_TYPES),
      tag: z.enum(MATERIAL_TAGS),
      brand: text(80),
      nameContains: text(120),
      diameterMm: z.literal(DIAMETERS_MM),
      storageLocation: text(80),
      status: z.enum(SPOOL_STATUSES),
      lowStockOnly: z.boolean(),
    })
    .partial(),
);
export const parseSpoolId = reader(z.strictObject({ spoolId: identifier() }));
export const parseProjectId = reader(z.strictObject({ projectId: identifier() }));
/** For a list that can be narrowed to what has this in its name. */
export const parseNameFilter = reader(z.strictObject({ nameContains: text(120).optional() }));
export const parsePrintFilters = reader(
  z
    .strictObject({ from: day(), to: day(), nameContains: text(120), printerNameContains: text(120), needsSpoolOnly: z.boolean() })
    .partial(),
);
export type PrintFilters = ReturnType<typeof parsePrintFilters>;

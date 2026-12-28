import { identifier, parseInput, text, z } from 'input-validation';
import { COLOR_FAMILIES, SPOOL_STATUSES, type SpoolFilters } from 'spool-service';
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

const requestSchema = z.strictObject({
  workspaceId: identifier(),
  messages: z
    .array(messageSchema)
    .min(1)
    .max(CHAT_LIMITS.messages)
    .refine((messages) => messages.at(-1)?.role === 'user' && messages.at(-1)?.content.trim() !== '', { error: 'must end with a question' }),
});

/** The request body, or a 400 that says what is wrong with it. */
export function parseChatRequest(body: unknown): ChatRequestBody {
  return parseInput(requestSchema, body);
}

const filtersSchema = z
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
  .partial();

/**
 * What the model asked `search_spools` for. Bedrock doesn't hold it to the
 * tool's schema, so it is checked here. A workspaceId is dropped: the
 * workspace always comes from the membership-checked request.
 */
export function parseSpoolFilters({ workspaceId: _ignored, ...input }: Record<string, unknown>): SpoolFilters {
  return parseInput(filtersSchema, input);
}

const spoolIdSchema = z.strictObject({ spoolId: identifier() });

/** Which spool the model asked `get_spool_details` for. */
export function parseSpoolId({ workspaceId: _ignored, ...input }: Record<string, unknown>): string {
  return parseInput(spoolIdSchema, input).spoolId;
}

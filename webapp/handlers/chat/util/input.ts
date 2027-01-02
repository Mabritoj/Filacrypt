import { identifier, parseInput, z } from 'input-validation';
import type { ChatRequestBody } from '../types.js';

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

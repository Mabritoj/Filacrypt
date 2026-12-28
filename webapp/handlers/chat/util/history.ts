import type { ModelMessage } from 'assistant-service';
import type { ChatMessage } from '../types.js';

/**
 * The conversation so far, in a form the model accepts: starting with a
 * message from the user, and without empty ones.
 *
 * The website used to send an empty assistant message for an answer that
 * failed, and a page opened back then still does. The model rejects a request
 * containing one, so leaving it in would fail every later question too.
 */
export function toModelHistory(history: ChatMessage[]): ModelMessage[] {
  const messages = history.filter(({ content }) => content.trim() !== '').map(({ role, content }) => ({ role, content }));
  return messages.slice(messages.findIndex(({ role }) => role === 'user'));
}

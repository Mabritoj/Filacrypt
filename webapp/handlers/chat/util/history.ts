import type { ModelMessage } from 'assistant-service';
import type { ChatMessage } from '../types.js';

export const MAX_HISTORY_MESSAGES = 20;

/**
 * The conversation so far, in a form the model accepts: the last
 * MAX_HISTORY_MESSAGES messages, starting with one from the user.
 *
 * Empty messages are dropped. The website keeps an empty assistant message for
 * an answer that failed, and the model rejects a request containing one, so
 * leaving it in would fail every later question in that conversation too.
 */
export function toModelHistory(history: ChatMessage[]): ModelMessage[] {
  const recent = history
    .filter(({ role, content }) => (role === 'user' || role === 'assistant') && typeof content === 'string' && content.trim() !== '')
    .map(({ role, content }) => ({ role, content }))
    .slice(-MAX_HISTORY_MESSAGES);
  const firstQuestion = recent.findIndex(({ role }) => role === 'user');
  return firstQuestion === -1 ? [] : recent.slice(firstQuestion);
}

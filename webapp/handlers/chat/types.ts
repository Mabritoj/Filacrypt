/** The Function URL request fields the chat handler reads. */
export interface ChatEvent {
  headers?: Record<string, string | undefined>;
  body?: string;
  /** The Function URL's request context; `requestId` is the correlation ID. */
  requestContext?: { requestId?: string };
}

/** The request body the website sends, once checked (util/input.ts). */
export interface ChatRequestBody {
  workspaceId: string;
  messages: ChatMessage[];
}

/** One prior turn of the conversation, as the website sends it. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

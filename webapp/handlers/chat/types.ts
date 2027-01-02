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
  /** Where the person is, for what "today" and "this week" mean. */
  timeZone: string;
  /** The page they have open, for what "this spool" means. */
  viewing?: { kind: 'spool' | 'project'; id: string };
}

/** One prior turn of the conversation, as the website sends it. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

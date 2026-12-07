/** The Function URL request fields the chat handler reads. */
export interface ChatEvent {
  headers?: Record<string, string | undefined>;
  body?: string;
}

/** The request body the website sends. */
export interface ChatRequestBody {
  workspaceId?: string;
  messages?: ChatMessage[];
}

/** One prior turn of the conversation, as the website sends it. */
export interface ChatMessage {
  role: string;
  content: unknown;
}

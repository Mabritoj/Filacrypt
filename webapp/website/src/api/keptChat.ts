const KEY = 'filacrypt-chat';

/** A question, or the answer to it. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  /** What the answer shows as cards. */
  spoolIds: string[];
  projectIds: string[];
}

interface KeptChat {
  /** Whose it is, and about which workspace. Anyone else never gets to see it. */
  owner: string;
  messages: ChatMessage[];
}

/**
 * The conversation in this tab, so that it's still there after a refresh. The
 * browser drops it when the tab is closed; it's never sent anywhere to be kept.
 */
export function readKeptChat(owner: string): ChatMessage[] {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as KeptChat | null;
    // One from before answers could show projects has no list of them.
    if (kept?.owner === owner)
      return kept.messages.map((one) => ({ ...one, projectIds: one.projectIds ?? [] }));
  } catch {
    // Not ours to read, or the browser doesn't keep anything.
  }
  dropKeptChat();
  return [];
}

export function keepChat(owner: string, messages: ChatMessage[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ owner, messages } satisfies KeptChat));
  } catch {
    // No room, or not allowed: it then lasts until a refresh.
  }
}

/** For a new chat, and for when someone signs out: whoever is next may not see it. */
export function dropKeptChat(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept either.
  }
}

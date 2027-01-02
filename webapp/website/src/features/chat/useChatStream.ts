import { useEffect, useState } from 'react';
import { dropKeptChat, keepChat, readKeptChat, type ChatMessage } from '../../api/keptChat';
import { getIdToken } from '../../api/session';
import type { Viewing } from './chatPages';

/**
 * Mirrors the backend union in handlers/chat/util/stream.ts. The website and the
 * backend are independent TypeScript projects with no shared package, so this
 * is hand-matched rather than imported -- same arrangement docs/api.md
 * describes for the domain types. Keep both copies in sync.
 */
export type ChatEvent =
  | {
      type: 'step';
      lookingAt: 'workspaces' | 'spools' | 'history' | 'printers' | 'prints' | 'projects';
    }
  | { type: 'text'; delta: string }
  | { type: 'spools'; ids: string[] }
  | { type: 'projects'; ids: string[] }
  | { type: 'error'; message: string }
  | { type: 'done' };

type Step = Extract<ChatEvent, { type: 'step' }>['lookingAt'];

const STEP_TEXT: Record<Step, string> = {
  workspaces: 'Looking at your workspaces…',
  spools: 'Looking at the spools…',
  history: "Looking at the spool's history…",
  printers: 'Looking at the printers…',
  prints: 'Looking at the prints…',
  projects: 'Looking at the projects…',
};
const THINKING = 'Thinking…';

interface WireMessage {
  role: string;
  content: string;
}

/**
 * How much of a conversation one question may send, in messages and characters.
 * The server refuses more (handlers/chat/util/input.ts).
 */
export const CHAT_LIMITS = { messages: 20, question: 2000, answer: 20000 };

/** For an answer that stops short: the connection dropped, or the server ran out of time. */
const CUT_OFF_MESSAGE = 'The answer was cut off. Try asking again.';

export interface ChatStreamOptions {
  workspaceId: string;
  /** Who is asking. Until it's known, nothing is kept. */
  userId?: string;
  /** The page they have open. */
  viewing?: Viewing;
}

export function useChatStream({ workspaceId, userId, viewing }: ChatStreamOptions) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** What it's doing while there are no new words, such as "Looking at the prints…". */
  const [activity, setActivity] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The conversation from before a refresh, once it's known whose it has to be.
  const owner = userId && workspaceId ? `${userId} ${workspaceId}` : undefined;
  const [readFor, setReadFor] = useState<string>();
  if (owner && owner !== readFor) {
    setReadFor(owner);
    if (messages.length === 0) setMessages(readKeptChat(owner));
  }
  useEffect(() => {
    if (owner && !isStreaming && messages.length > 0) keepChat(owner, messages);
  }, [owner, isStreaming, messages]);

  function startOver() {
    dropKeptChat();
    setMessages([]);
    setError(null);
  }

  async function send(text: string) {
    if (!text.trim() || isStreaming) return;

    // Vite inlines env vars at build time, so a missing VITE_CHAT_URL is baked
    // into the bundle as undefined. Without this guard fetch(undefined) coerces
    // to the string "undefined" and POSTs to <origin>/undefined -- a 404 that
    // looks like a routing bug rather than a misconfigured build.
    const chatUrl = import.meta.env.VITE_CHAT_URL;
    if (!chatUrl) {
      setError('Chat is not configured for this build (VITE_CHAT_URL is unset).');
      return;
    }

    setError(null);
    setIsStreaming(true);
    setActivity(THINKING);

    // An answer that failed is empty: there's nothing to send for it.
    const history: WireMessage[] = [
      ...messages
        .filter((m) => m.text.trim())
        .map((m) => ({ role: m.role, content: m.text.slice(0, CHAT_LIMITS.answer) })),
      { role: 'user', content: text },
    ].slice(-CHAT_LIMITS.messages);

    setMessages((prev) => [
      ...prev,
      { role: 'user', text, spoolIds: [], projectIds: [] },
      { role: 'assistant', text: '', spoolIds: [], projectIds: [] },
    ]);

    try {
      const idToken = await getIdToken();

      const response = await fetch(chatUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          workspaceId,
          messages: history,
          // So that "this week" and "this spool" mean what they mean here.
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          viewing,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Chat request failed: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      // A chunk can end mid-JSON, so hold the trailing partial line back
      // until the next chunk completes it.
      let buffer = '';
      let isComplete = false;

      for (;;) {
        const { done, value } = await reader.read().catch(() => {
          throw new Error(CUT_OFF_MESSAGE);
        });
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as ChatEvent;
          applyEvent(event);
          if (event.type === 'done') isComplete = true;
        }
      }
      // The server ends every answer with `done`, even one that failed.
      if (!isComplete) throw new Error(CUT_OFF_MESSAGE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setIsStreaming(false);
      setActivity(null);
    }
  }

  function applyEvent(event: ChatEvent) {
    switch (event.type) {
      case 'step':
        setActivity(STEP_TEXT[event.lookingAt] ?? THINKING);
        break;
      case 'text':
        setActivity(null);
        changeAnswer((answer) => ({ ...answer, text: answer.text + event.delta }));
        break;
      case 'spools':
        changeAnswer((answer) => ({
          ...answer,
          spoolIds: [...new Set([...answer.spoolIds, ...event.ids])],
        }));
        break;
      case 'projects':
        changeAnswer((answer) => ({
          ...answer,
          projectIds: [...new Set([...answer.projectIds, ...event.ids])],
        }));
        break;
      case 'error':
        setError(event.message);
        break;
    }
  }

  /** The answer that is coming in is always the last message. */
  function changeAnswer(change: (answer: ChatMessage) => ChatMessage) {
    setMessages((all) => [...all.slice(0, -1), change(all[all.length - 1])]);
  }

  return { messages, activity, isStreaming, error, send, startOver };
}

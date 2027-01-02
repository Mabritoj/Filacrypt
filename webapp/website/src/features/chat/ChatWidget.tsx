import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useSpools } from '../../api/spools';
import { useUser } from '../../api/user';
import { useWorkspace } from '../../api/workspace';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { CloseIcon, SpoolIcon } from '../../components/icons';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Text } from '../../components/Text';
import { TextInput } from '../../components/TextInput';
import { chatPage } from './chatPages';
import { ProjectCards } from './ProjectCards';
import { SpoolCards } from './SpoolCards';
import { CHAT_LIMITS, useChatStream } from './useChatStream';
import styles from './ChatWidget.module.css';
import spinStyles from '../../components/spoolSpin.module.css';

export function ChatWidget() {
  const workspaceId = useWorkspaceId() ?? '';
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');

  const { questions, viewing } = chatPage(useLocation().pathname);
  const { data: user } = useUser();
  const { messages, activity, isStreaming, error, send, startOver } = useChatStream({
    workspaceId,
    userId: user?.id,
    viewing,
  });
  const spoolsQuery = useSpools(workspaceId, { enabled: isOpen });
  const workspaceQuery = useWorkspace(workspaceId);

  // The stream carries only spool ids -- the cards come out of the TanStack
  // Query cache the inventory page already populated. This widget is on every
  // page, so a closed one doesn't ask for them.
  const spoolsById = useMemo(
    () => new Map((spoolsQuery.data ?? []).map((spool) => [spool.id, spool])),
    [spoolsQuery.data],
  );

  const lowStockThresholdG = workspaceQuery.data?.lowStockThresholdG ?? 0;

  // Follows the answer as it comes in, until its question is at the top: an
  // answer is read from its start. Someone who scrolls is left where they are.
  const logRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const followedTo = useRef<number | null>(0);
  useEffect(() => {
    const log = logRef.current;
    if (!log || followedTo.current === null) return;
    const question = questionRef.current;
    log.scrollTop = question
      ? log.scrollTop + question.getBoundingClientRect().top - log.getBoundingClientRect().top - 14
      : log.scrollHeight;
    followedTo.current = log.scrollTop;
  }, [messages, activity, error, isOpen]);

  const lastQuestion = messages.map(({ role }) => role).lastIndexOf('user');

  function ask(question: string) {
    followedTo.current = 0;
    void send(question);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setDraft('');
    ask(draft);
  }

  /** For a button that goes away when it's used: the keyboard stays in the chat. */
  function keepFocus() {
    logRef.current?.focus();
  }

  return (
    <>
      <button
        type="button"
        className={styles.badge}
        data-open={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        aria-label={isOpen ? 'Close assistant chat' : 'Open assistant chat'}
      >
        <SpoolIcon size={28} className={isStreaming ? spinStyles.spin : undefined} />
      </button>

      {isOpen && (
        <section className={styles.panel} aria-label="Assistant chat">
          <div className={styles.header}>
            <Text variant="title" as="h2" className={styles.title}>
              Assistant
            </Text>
            {messages.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={isStreaming}
                onClick={() => {
                  startOver();
                  keepFocus();
                }}
              >
                New chat
              </Button>
            )}
            <IconButton
              label="Close chat"
              size="sm"
              icon={<CloseIcon />}
              onClick={() => setIsOpen(false)}
            />
          </div>

          <div
            ref={logRef}
            className={styles.log}
            tabIndex={-1}
            onScroll={({ currentTarget: log }) => {
              const { current } = followedTo;
              if (current !== null && Math.abs(log.scrollTop - current) > 2) {
                followedTo.current = null;
              }
            }}
          >
            {messages.length === 0 && (
              <>
                <p className={styles.empty}>
                  Ask about your spools, printers, prints and projects. For example:
                </p>
                <ul className={styles.questions}>
                  {questions.map((question) => (
                    <li key={question}>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          ask(question);
                          keepFocus();
                        }}
                      >
                        {question}
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {/* Read aloud once the answer is complete, not word by word. */}
            <div className={styles.messages} role="log" aria-busy={isStreaming}>
              {messages.map((message, index) => {
                const { text, spoolIds, projectIds } = message;
                // Once the answer is there, or they would push it out of sight.
                const isThere = !(isStreaming && index > lastQuestion);
                const showsSpools = isThere && spoolIds.length > 0;
                const showsProjects = isThere && projectIds.length > 0;
                // One that failed is empty.
                if (!text && !showsSpools && !showsProjects) return null;
                return (
                  <div
                    key={index}
                    ref={index === lastQuestion ? questionRef : undefined}
                    className={message.role === 'user' ? styles.user : styles.assistant}
                  >
                    {text}
                    {showsProjects && (
                      <ProjectCards
                        workspaceId={workspaceId}
                        projectIds={projectIds}
                        onShowAll={keepFocus}
                      />
                    )}
                    {showsSpools && (
                      <SpoolCards
                        spools={spoolIds.flatMap((id) => spoolsById.get(id) ?? [])}
                        lowStockThresholdG={lowStockThresholdG}
                        onShowAll={keepFocus}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {activity && <LoadingSpool size="sm" message={activity} />}
            {error && <Alert tone="error">{error}</Alert>}
          </div>

          <form className={styles.form} onSubmit={handleSubmit}>
            <TextInput
              className={styles.input}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={CHAT_LIMITS.question}
              placeholder="Ask a question…"
              aria-label="Ask a question"
            />
            <Button type="submit" loading={isStreaming} disabled={!draft.trim()}>
              Send
            </Button>
          </form>
        </section>
      )}
    </>
  );
}

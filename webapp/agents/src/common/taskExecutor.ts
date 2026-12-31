/**
 * Turns an agent into A2A tasks: every message in becomes events on a task
 * (working, then a question, an artifact, or a failure).
 *
 * Conversations live in this process. That's enough on AgentCore, where a
 * session is one machine of its own, but they're gone when the session ends,
 * after 15 idle minutes.
 */
import { randomUUID } from 'node:crypto';
import { TaskState, type Message, type Part, type Task } from '@a2a-js/sdk';
import { AgentEvent, type AgentExecutor, type ExecutionEventBus, type RequestContext } from '@a2a-js/sdk/server';
import { createLogger, runWithCorrelationId } from 'logger';
import { agentMessage, dataPart, readText, textPart } from './messages.js';
import type { TurnResult } from './toolLoop.js';

const logger = createLogger('agent-tasks');

/** One task's side of the talk. */
export interface Conversation<Answer> {
  turn(said: string): Promise<TurnResult<Answer>>;
}

export interface Agent<Answer> {
  /** Reads the first message. A string is why this agent can't take the request. */
  begin(message: Message): Conversation<Answer> | string;
  /** How the finished answer goes back. */
  artifact: { name: string; description: string };
}

/** What a caller hears when something broke. The reason itself only goes to the log. */
export const FAILED_TEXT = 'Something went wrong while working on this. Start again with a new task.';

export class TaskExecutor<Answer> implements AgentExecutor {
  private readonly conversations = new Map<string, { contextId: string; conversation: Conversation<Answer> }>();
  private readonly working = new Set<string>();

  constructor(private readonly agent: Agent<Answer>) {}

  isWorkingOn(taskId: string): boolean {
    return this.working.has(taskId);
  }

  execute = ({ taskId, contextId, userMessage, task }: RequestContext, bus: ExecutionEventBus): Promise<void> =>
    runWithCorrelationId(contextId, async () => {
      const status = (state: TaskState, parts?: Part[]) => ({
        state,
        message: parts && agentMessage(parts, { contextId, taskId }),
        timestamp: new Date().toISOString(),
      });
      const publishStatus = (state: TaskState, text?: string) =>
        bus.publish(AgentEvent.statusUpdate({ taskId, contextId, status: status(state, text ? [textPart(text)] : undefined), metadata: undefined }));

      // The protocol wants the task itself first, on every turn.
      const started: Task = {
        id: taskId,
        contextId,
        artifacts: task?.artifacts ?? [],
        history: task?.history ?? [userMessage],
        metadata: task?.metadata,
        status: status(TaskState.TASK_STATE_WORKING),
      };
      bus.publish(AgentEvent.task(started));
      this.working.add(taskId);

      try {
        const conversation = this.conversations.get(taskId)?.conversation ?? this.agent.begin(userMessage);
        if (typeof conversation === 'string') return publishStatus(TaskState.TASK_STATE_REJECTED, conversation);
        this.conversations.set(taskId, { contextId, conversation });

        const result = await conversation.turn(readText(userMessage.parts) || '(This message had no text.)');
        if (!this.conversations.has(taskId)) return; // cancelled meanwhile
        if (result.kind === 'ask') return publishStatus(TaskState.TASK_STATE_INPUT_REQUIRED, result.question);

        this.conversations.delete(taskId);
        bus.publish(
          AgentEvent.artifactUpdate({
            taskId,
            contextId,
            artifact: { artifactId: randomUUID(), ...this.agent.artifact, parts: [dataPart(result.answer)], metadata: undefined, extensions: [] },
            append: false,
            lastChunk: true,
            metadata: undefined,
          }),
        );
        publishStatus(TaskState.TASK_STATE_COMPLETED);
      } catch (error) {
        logger.error('Task failed', { taskId, error: error instanceof Error ? error.message : String(error) });
        this.conversations.delete(taskId);
        publishStatus(TaskState.TASK_STATE_FAILED, FAILED_TEXT);
      } finally {
        this.working.delete(taskId);
      }
    });

  cancelTask = async (taskId: string, bus: ExecutionEventBus): Promise<void> => {
    const contextId = this.conversations.get(taskId)?.contextId ?? '';
    this.conversations.delete(taskId);
    const status = { state: TaskState.TASK_STATE_CANCELED, message: undefined, timestamp: new Date().toISOString() };
    bus.publish(AgentEvent.statusUpdate({ taskId, contextId, status, metadata: undefined }));
  };
}

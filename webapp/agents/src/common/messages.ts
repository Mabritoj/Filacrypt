/** Building and reading A2A messages. The SDK's types want every field spelled out, so that happens once, here. */
import { randomUUID } from 'node:crypto';
import { Role, type Artifact, type Message, type Part } from '@a2a-js/sdk';
import type { z } from 'zod';

export const textPart = (value: string): Part => ({
  content: { $case: 'text', value },
  mediaType: 'text/plain',
  filename: '',
  metadata: undefined,
});

export const dataPart = (value: unknown): Part => ({
  content: { $case: 'data', value },
  mediaType: 'application/json',
  filename: '',
  metadata: undefined,
});

interface MessageIds {
  /** The conversation. The caller picks it for the first message. */
  contextId: string;
  /** The task this continues, or empty to start one. */
  taskId?: string;
}

const message = (role: Role, parts: Part[], { contextId, taskId = '' }: MessageIds): Message => ({
  messageId: randomUUID(),
  role,
  parts,
  contextId,
  taskId,
  metadata: undefined,
  extensions: [],
  referenceTaskIds: [],
});

export const userMessage = (parts: Part[], ids: MessageIds) => message(Role.ROLE_USER, parts, ids);
export const agentMessage = (parts: Part[], ids: MessageIds) => message(Role.ROLE_AGENT, parts, ids);

export const readText = (parts: Part[] = []): string =>
  parts
    .flatMap(({ content }) => (content?.$case === 'text' ? [content.value] : []))
    .join('\n')
    .trim();

/** The first data part that fits `schema`, or undefined when none does. */
export function readData<T>(parts: Part[] = [], schema: z.ZodType<T>): T | undefined {
  for (const { content } of parts) {
    if (content?.$case !== 'data') continue;
    const parsed = schema.safeParse(content.value);
    if (parsed.success) return parsed.data;
  }
  return undefined;
}

/** What the artifact called `name` holds, or undefined when it's missing or isn't what `schema` says. */
export const readArtifact = <T>(artifacts: Artifact[] = [], name: string, schema: z.ZodType<T>): T | undefined =>
  readData(artifacts.find((artifact) => artifact.name === name)?.parts, schema);

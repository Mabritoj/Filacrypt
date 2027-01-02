import { today } from 'tool-service';
import type { ChatRequestBody } from '../types.js';

/** What the model has to know for this question only. The ID is no proof of anything: a tool still looks it up in the workspace. */
export function describeContext({ timeZone, viewing }: Pick<ChatRequestBody, 'timeZone' | 'viewing'>, now = new Date()): string {
  const lines = [`Today is ${today(now, timeZone)}, in the time zone of the person (${timeZone}). A week starts on Monday.`];
  if (viewing) {
    lines.push(`They have the page of a ${viewing.kind} open: its ${viewing.kind}Id is ${viewing.id}. "This ${viewing.kind}" means that one.`);
  }
  return lines.join('\n');
}

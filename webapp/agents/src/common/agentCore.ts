/** Reaching an agent that runs on AgentCore: its address, and requests signed with this program's AWS role. */
import { setTimeout as wait } from 'node:timers/promises';
import { Sha256 } from '@aws-crypto/sha256-js';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { HttpRequest } from '@smithy/protocol-http';
import { SignatureV4 } from '@smithy/signature-v4';
import type { AgentAddress } from './client.js';

const SESSION_HEADER = 'X-Amzn-Bedrock-AgentCore-Runtime-Session-Id';

/** AgentCore answers 409 while a session's machine is starting or stopping. */
const BUSY = 409;
const RETRY_DELAYS_MS = [500, 1_000, 2_000, 4_000];

export function runtimeUrl(arn: string): string {
  const region = arn.split(':')[3];
  if (!region || !arn.includes(':runtime/')) throw new Error('That is not the ARN of an AgentCore runtime');
  // The last slash matters: the card's address is worked out relative to this one.
  return `https://bedrock-agentcore.${region}.amazonaws.com/runtimes/${encodeURIComponent(arn)}/invocations/`;
}

interface SigningOptions {
  region: string;
  sessionId: string;
  credentials?: ConstructorParameters<typeof SignatureV4>[0]['credentials'];
  send?: typeof fetch;
  retryDelaysMs?: number[];
}

/** A `fetch` that signs every request and keeps them all in one session, so follow-ups reach the same machine. */
export function signingFetch({
  region,
  sessionId,
  credentials = fromNodeProviderChain(),
  send = fetch,
  retryDelaysMs = RETRY_DELAYS_MS,
}: SigningOptions): typeof fetch {
  const signer = new SignatureV4({ service: 'bedrock-agentcore', region, credentials, sha256: Sha256 });

  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = Object.fromEntries(new Headers(init?.headers));
    for (let attempt = 0; ; attempt += 1) {
      const signed = await signer.sign(
        new HttpRequest({
          method: init?.method ?? 'GET',
          protocol: url.protocol,
          hostname: url.hostname,
          path: url.pathname,
          headers: { ...headers, host: url.host, [SESSION_HEADER]: sessionId },
          body: init?.body,
        }),
      );
      const response = await send(url, { ...init, headers: signed.headers });
      const delay = retryDelaysMs[attempt];
      if (response.status !== BUSY || delay === undefined) return response;
      await response.body?.cancel();
      await wait(delay, undefined, { signal: init?.signal ?? undefined });
    }
  };
}

/** `sessionId` needs at least 33 characters, so a UUID fits. */
export const runtimeAddress = (arn: string, sessionId: string): AgentAddress => ({
  url: runtimeUrl(arn),
  fetch: signingFetch({ region: arn.split(':')[3] ?? '', sessionId }),
});

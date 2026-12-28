import { fetchAuthSession } from 'aws-amplify/auth';

/** How long to wait for a sign of life when the server hasn't said. It sends one every minute. */
const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 60_000;

export interface LiveChannelHandlers {
  onMessage: (message: unknown) => void;
  /** Listening again after a time of not listening, so messages may have been missed. */
  onCatchUp: () => void;
}

/** A WebSocket subprotocol may only have these characters. */
const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Listens to the signed-in person's own channel until the returned function is
 * called. A connection that drops, or was never made, is tried again for as
 * long as that takes, a little later each time.
 *
 * It speaks the AppSync Events protocol itself: Amplify's client for it is
 * marked experimental, and doesn't try again when the first connection fails.
 *
 * @param eventsUrl - Where the backend publishes: `https://…/event`.
 */
export function listenToOwnChannel(
  eventsUrl: string,
  { onMessage, onCatchUp }: LiveChannelHandlers,
): () => void {
  const { host } = new URL(eventsUrl);
  const socketUrl = `${eventsUrl.replace(/^http/, 'ws').replace('.appsync-api.', '.appsync-realtime-api.')}/realtime`;

  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let closed = false;

  const retry = () => {
    const wait = Math.min(FIRST_RETRY_MS * 2 ** failures, LONGEST_RETRY_MS);
    failures += 1;
    clearTimeout(timer);
    // Not all at once when the server comes back.
    timer = setTimeout(() => void connect(), wait * (0.5 + Math.random() / 2));
  };

  /** Gives up on this connection and makes another. Its own events no longer count. */
  const drop = (dropped: WebSocket) => {
    if (closed || socket !== dropped) return;
    socket = undefined;
    dropped.close();
    retry();
  };

  async function connect() {
    // A new sign-in token each time: the last one may have run out.
    const session = await fetchAuthSession().catch(() => undefined);
    if (closed) return;
    const token = session?.tokens?.accessToken?.toString();
    const userId = session?.userSub;
    if (!token || !userId) return retry();

    const authorization = { host, Authorization: token };
    const current = new WebSocket(socketUrl, [
      'aws-appsync-event-ws',
      `header-${base64Url(authorization)}`,
    ]);
    socket = current;

    let timeoutMs = DEFAULT_TIMEOUT_MS;
    const expectMore = () => {
      clearTimeout(timer);
      timer = setTimeout(() => drop(current), timeoutMs);
    };
    expectMore();

    current.onopen = () => current.send(JSON.stringify({ type: 'connection_init' }));
    current.onclose = () => drop(current);
    current.onmessage = ({ data }) => {
      if (socket !== current) return;
      const message = JSON.parse(data as string);
      if (message.connectionTimeoutMs) timeoutMs = message.connectionTimeoutMs;
      expectMore();

      switch (message.type) {
        case 'connection_ack':
          current.send(
            JSON.stringify({
              type: 'subscribe',
              id: crypto.randomUUID(),
              channel: `/users/${userId}`,
              authorization,
            }),
          );
          break;
        case 'subscribe_success':
          if (failures > 0) onCatchUp();
          failures = 0;
          break;
        case 'data':
          onMessage(JSON.parse(message.event));
          break;
        case 'connection_error':
        case 'subscribe_error':
          console.error('Live updates refused', message.errors);
          drop(current);
          break;
      }
    };
  }

  void connect();

  return () => {
    closed = true;
    clearTimeout(timer);
    socket?.close();
  };
}

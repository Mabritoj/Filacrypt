import { ws, type WebSocketHandlerConnection } from 'msw';
import { vi } from 'vitest';
import { server } from './msw/server';

interface ClientMessage {
  type: string;
  id?: string;
  channel?: string;
  authorization?: { host: string; Authorization: string };
}

const live = ws.link('wss://live.appsync-realtime-api.test/event/realtime');

/** Turns live updates on for one test, with a stand-in for AppSync Events at the other end. */
export function startLiveServer({ refuse = false }: { refuse?: boolean } = {}) {
  vi.stubEnv('VITE_EVENTS_URL', 'https://live.appsync-api.test/event');
  const listening = new Map<WebSocketHandlerConnection['client'], ClientMessage>();
  const connections: { protocols?: string | string[] }[] = [];
  let refusing = refuse;

  server.use(
    live.addEventListener('connection', ({ client, info }) => {
      connections.push({ protocols: info.protocols });
      const send = (message: object) => client.send(JSON.stringify(message));
      if (refusing) return client.close();

      client.addEventListener('close', () => listening.delete(client));
      client.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data as string) as ClientMessage;
        if (message.type === 'connection_init') {
          send({ type: 'connection_ack', connectionTimeoutMs: 300_000 });
        } else if (message.type === 'subscribe') {
          listening.set(client, message);
          send({ type: 'subscribe_success', id: message.id });
        }
      });
    }),
  );

  return {
    /** Every connection that was made, also the ones that are gone. */
    connections,
    /** What the pages that listen now asked for. */
    listening: () => [...listening.values()],
    tell: (update: object) => {
      for (const [client, { id }] of listening) {
        client.send(JSON.stringify({ type: 'data', id, event: JSON.stringify(update) }));
      }
    },
    drop: () => {
      for (const client of [...listening.keys()]) client.close();
      listening.clear();
    },
    refuse: (value: boolean) => {
      refusing = value;
    },
  };
}

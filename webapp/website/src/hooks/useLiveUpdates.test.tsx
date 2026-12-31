import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { usePrinters } from '../api/printers';
import { useWaitingPrints } from '../api/prints';
import { useProject, useProjects } from '../api/projects';
import { useSpool, useSpools, useUpdateSpool } from '../api/spools';
import { useUsageEvents } from '../api/usageEvents';
import { LiveUpdates } from '../components/LiveUpdates';
import { startLiveServer } from '../test/liveServer';
import { server } from '../test/msw/server';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;

/** Stand-ins for the pages, by what they read. */
const PAGES = {
  Inventory: () => void useSpools('ws-1'),
  Printers: () => {
    useSpools('ws-1');
    usePrinters('ws-1');
    useWaitingPrints('ws-1');
  },
  SpoolBlack: () => {
    useSpool('ws-1', 'black');
    useUsageEvents('ws-1', 'black');
    usePrinters('ws-1');
  },
  Projects: () => {
    useProjects('ws-1');
    useSpools('ws-1');
  },
  ProjectLamp: () => void useProject('ws-1', 'lamp'),
  'Account settings': () => {},
};
type PageName = keyof typeof PAGES;

function Page({ name }: { name: PageName }) {
  PAGES[name]();
  const { mutate } = useUpdateSpool('ws-1');
  return (
    <button onClick={() => mutate({ id: 'black', updates: { materialName: 'Red' } })}>
      Change a spool
    </button>
  );
}

/** Opens a page, listening, and returns what it has read since the last look. */
async function open(name: PageName, live = startLiveServer()) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let reads: string[] = [];
  const read = (path: string, body: object) =>
    http.get(`${API}${path}`, ({ request }) => {
      reads.push(new URL(request.url).pathname.replace('/workspaces/ws-1', ''));
      return HttpResponse.json(body);
    });
  server.use(
    read('/spools', { spools: [] }),
    read('/spools/:id', { spool: { id: 'black' } }),
    read('/spools/:id/usage', { usageEvents: [] }),
    read('/printers', { printers: [] }),
    read('/prints/needs-spool', { waiting: [] }),
    read('/projects', { projects: [] }),
    read('/projects/:id', { project: { id: 'lamp' } }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (shown: PageName) => (
    <QueryClientProvider client={queryClient}>
      <LiveUpdates />
      <Page key={shown} name={shown} />
    </QueryClientProvider>
  );
  const { rerender, unmount } = render(page(name));
  const settle = () => act(() => vi.advanceTimersByTimeAsync(300));
  await waitFor(() => expect(live.connections.length).toBeGreaterThan(0));
  await settle();
  reads = [];

  return {
    live,
    unmount,
    settle,
    goTo: (next: PageName) => rerender(page(next)),
    pass: (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms)),
    reads: () => {
      const seen = reads.sort();
      reads = [];
      return seen;
    },
  };
}

const print = (spoolIds: string[], waitingChanged = false) => ({
  type: 'print.changed',
  workspaceId: 'ws-1',
  spoolIds,
  waitingChanged,
  requestId: 'someone-else',
});

const setVisibility = (state: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
};

it('listens to the person’s own channel with their sign-in, until they leave', async () => {
  const { live, unmount, settle } = await open('Inventory');

  const authorization = { host: 'live.appsync-api.test', Authorization: 'test-access-token' };
  expect(live.listening()).toEqual([
    expect.objectContaining({ type: 'subscribe', channel: '/users/user-1', authorization }),
  ]);
  const [protocol, header] = live.connections[0].protocols as string[];
  expect(protocol).toBe('aws-appsync-event-ws');
  expect(
    JSON.parse(atob(header.replace('header-', '').replace(/-/g, '+').replace(/_/g, '/'))),
  ).toEqual(authorization);

  unmount();
  await settle();
  expect(live.listening()).toEqual([]);
  expect(live.connections).toHaveLength(1);
});

it.each<[PageName, string[]]>([
  ['Inventory', ['/spools']],
  ['Printers', ['/spools']],
  ['SpoolBlack', ['/spools/black', '/spools/black/usage']],
  ['Account settings', []],
])('on %s, a print reads only what that page shows', async (name, expected) => {
  const page = await open(name);
  page.live.tell(print(['black', 'orange']));
  await page.pass(2_200);
  expect(page.reads()).toEqual(expected);
});

it('reads nothing on a page about another spool', async () => {
  const page = await open('SpoolBlack');
  page.live.tell(print(['orange'], true));
  page.live.tell({ ...print(['black']), workspaceId: 'ws-2' });
  page.live.tell({ type: 'something.new', workspaceId: 'ws-1', spoolIds: ['black'] });
  await page.pass(2_200);
  expect(page.reads()).toEqual([]);
});

it('reads printers and prints that need a spool only when those changed', async () => {
  const page = await open('Printers');
  page.live.tell({ type: 'printer.changed', workspaceId: 'ws-1', spoolIds: [] });
  await page.pass(2_200);
  expect(page.reads()).toEqual(['/printers']);
  page.live.tell(print([], true));
  await page.pass(2_200);
  expect(page.reads()).toEqual(['/prints/needs-spool']);
});

it.each<[PageName, string, string[]]>([
  ['Projects', 'lamp', ['/projects']],
  ['ProjectLamp', 'lamp', ['/projects/lamp']],
  ['ProjectLamp', 'vase', []],
  ['Inventory', 'lamp', []],
])('on %s, a change to project %s reads only that', async (name, projectId, expected) => {
  const page = await open(name);
  page.live.tell({ type: 'project.changed', workspaceId: 'ws-1', projectId });
  await page.pass(2_200);
  expect(page.reads()).toEqual(expected);
});

it('reads what a page did not show when it is opened', async () => {
  const page = await open('Inventory');
  page.goTo('Account settings');
  page.live.tell(print(['black']));
  await page.pass(2_200);
  expect(page.reads()).toEqual([]);

  page.goTo('Inventory');
  await page.settle();
  expect(page.reads()).toEqual(['/spools']);
});

it('reads once for messages close together', async () => {
  const page = await open('Inventory');
  page.live.tell(print(['black']));
  await page.pass(900);
  page.live.tell(print(['orange']));
  page.live.tell({ type: 'spool.changed', workspaceId: 'ws-1', spoolIds: ['clear'] });
  await page.pass(3_000);
  expect(page.reads()).toEqual(['/spools']);
});

it('waits in a hidden tab, and catches up once', async () => {
  const page = await open('Inventory');
  setVisibility('hidden');
  page.live.tell(print(['black']));
  await page.pass(5_000);
  page.live.tell(print(['black']));
  await page.pass(5_000);
  expect(page.reads()).toEqual([]);

  setVisibility('visible');
  await page.pass(5_000);
  expect(page.reads()).toEqual(['/spools']);
});

it('skips what this page changed itself, also when it hears before the answer', async () => {
  const page = await open('Inventory');
  server.use(
    http.patch(`${API}/spools/black`, () => {
      page.live.tell({ ...print(['black']), type: 'spool.changed', requestId: 'my-request' });
      return HttpResponse.json(
        { spool: { id: 'black' } },
        { headers: { 'X-Correlation-Id': 'my-request' } },
      );
    }),
  );
  act(() => screen.getByRole('button', { name: 'Change a spool' }).click());
  await page.pass(3_000);
  expect(page.reads()).toEqual([]);
});

it('connects again after the connection drops, and refreshes what is on screen once', async () => {
  const page = await open('Printers');
  page.live.drop();
  await page.pass(1_500);
  expect(page.live.listening()).toHaveLength(1);
  expect(page.reads()).toEqual(['/printers', '/prints/needs-spool', '/spools']);

  page.live.tell(print(['black']));
  await page.pass(2_200);
  expect(page.reads()).toEqual(['/spools']);
});

it('connects again when the server goes quiet', async () => {
  const page = await open('Inventory');
  await page.pass(299_000);
  expect(page.live.connections).toHaveLength(1);
  await page.pass(3_000);
  expect(page.live.connections).toHaveLength(2);
});

it('does without a connection it cannot make, and tries less and less often', async () => {
  const page = await open('Inventory', startLiveServer({ refuse: true }));
  await page.pass(60_000);
  expect(page.live.connections.length).toBeGreaterThan(4);
  expect(page.live.connections.length).toBeLessThan(10);
  expect(page.reads()).toEqual([]);

  page.live.refuse(false);
  await page.pass(61_000);
  expect(page.live.listening()).toHaveLength(1);
  expect(page.reads()).toEqual(['/spools']);
});

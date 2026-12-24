import { describe, it, expect } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../test/msw/server';
import {
  useSpools,
  useSpool,
  useAddSpool,
  useUpdateSpool,
  useDeleteSpool,
  type NewSpool,
} from './spools';
import type { Spool } from './types';

const INPUT: NewSpool = {
  workspaceId: 'ws-1',
  brand: 'Prusament',
  materialType: 'PLA',
  materialName: 'Galaxy Black',
  tags: ['glitter'],
  netWeightG: 1000,
  remainingWeightG: 1000,
  filamentDiameterMm: 1.75,
  status: 'in_use',
  addedBy: 'user-1',
};

const MOCK_SPOOL: Spool = {
  ...INPUT,
  id: 'spool-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('useSpools', () => {
  it('fetches the spool list for the given workspaceId', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools`, () =>
        HttpResponse.json({ spools: [MOCK_SPOOL] }),
      ),
    );

    const { result } = renderHook(() => useSpools('ws-1'), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.data).toEqual([MOCK_SPOOL]));
  });
});

describe('useSpool', () => {
  it('fetches one spool by id', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools/spool-1`, () =>
        HttpResponse.json({ spool: MOCK_SPOOL }),
      ),
    );

    const { result } = renderHook(() => useSpool('ws-1', 'spool-1'), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.data).toEqual(MOCK_SPOOL));
  });

  it("shows the inventory's copy while the spool itself loads", async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools/spool-1`, () =>
        HttpResponse.json({ spool: { ...MOCK_SPOOL, remainingWeightG: 640 } }),
      ),
    );
    const queryClient = new QueryClient();
    queryClient.setQueryData(['spools', 'ws-1'], [MOCK_SPOOL]);

    const { result } = renderHook(() => useSpool('ws-1', 'spool-1'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });

    expect(result.current.isPending).toBe(false);
    expect(result.current.data?.remainingWeightG).toBe(1000);
    await waitFor(() => expect(result.current.data?.remainingWeightG).toBe(640));
  });

  it('returns null for a 404', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools/missing`, () =>
        HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Spool not found' } },
          { status: 404 },
        ),
      ),
    );

    const { result } = renderHook(() => useSpool('ws-1', 'missing'), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });
});

/** A cache that already has the list, this spool and its history. */
function loadedCache() {
  const queryClient = new QueryClient();
  const other = { ...MOCK_SPOOL, id: 'spool-2' };
  queryClient.setQueryData(['spools', 'ws-1'], [MOCK_SPOOL, other]);
  queryClient.setQueryData(['spools', 'ws-1', 'spool-1'], MOCK_SPOOL);
  queryClient.setQueryData(['usageEvents', 'ws-1', 'spool-1'], []);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, other, wrapper };
}

describe('useUpdateSpool', () => {
  function serveUpdate() {
    const sent: unknown[] = [];
    server.use(
      http.patch(
        `${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools/spool-1`,
        async ({ request }) => {
          const updates = (await request.json()) as object;
          sent.push(updates);
          return HttpResponse.json({ spool: { ...MOCK_SPOOL, ...updates } });
        },
      ),
    );
    return sent;
  }

  it('sends only the changes, and shows them on the spool and in the list', async () => {
    const sent = serveUpdate();
    const { queryClient, other, wrapper } = loadedCache();
    const { result } = renderHook(() => useUpdateSpool('ws-1'), { wrapper });

    await result.current.mutateAsync({ id: 'spool-1', updates: { brand: 'eSun', vendor: null } });

    const updated = { ...MOCK_SPOOL, brand: 'eSun', vendor: null };
    expect(sent).toEqual([{ brand: 'eSun', vendor: null }]);
    expect(queryClient.getQueryData(['spools', 'ws-1', 'spool-1'])).toEqual(updated);
    expect(queryClient.getQueryData(['spools', 'ws-1'])).toEqual([updated, other]);
  });

  it('reads the weight history again after a new weight, and only then', async () => {
    serveUpdate();
    const { queryClient, wrapper } = loadedCache();
    const { result } = renderHook(() => useUpdateSpool('ws-1'), { wrapper });
    const isOutdated = () =>
      queryClient.getQueryState(['usageEvents', 'ws-1', 'spool-1'])?.isInvalidated;

    await result.current.mutateAsync({ id: 'spool-1', updates: { brand: 'eSun' } });
    expect(isOutdated()).toBe(false);

    await result.current.mutateAsync({ id: 'spool-1', updates: { remainingWeightG: 0 } });
    expect(isOutdated()).toBe(true);
  });
});

describe('useDeleteSpool', () => {
  it('takes the spool out of the list and forgets it', async () => {
    server.use(
      http.delete(
        `${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools/spool-1`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { queryClient, other, wrapper } = loadedCache();
    const { result } = renderHook(() => useDeleteSpool('ws-1'), { wrapper });

    await result.current.mutateAsync('spool-1');

    expect(queryClient.getQueryData(['spools', 'ws-1'])).toEqual([other]);
    expect(queryClient.getQueryData(['spools', 'ws-1', 'spool-1'])).toBeUndefined();
  });

  it('keeps the spool when the delete fails', async () => {
    server.use(
      http.delete(
        `${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools/spool-1`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const { queryClient, other, wrapper } = loadedCache();
    const { result } = renderHook(() => useDeleteSpool('ws-1'), { wrapper });

    await expect(result.current.mutateAsync('spool-1')).rejects.toThrow('Failed to delete spool');

    expect(queryClient.getQueryData(['spools', 'ws-1'])).toEqual([MOCK_SPOOL, other]);
  });
});

describe('useAddSpool', () => {
  function renderAddSpool(queryClient: QueryClient) {
    server.use(
      http.post(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools`, () =>
        HttpResponse.json({ spool: MOCK_SPOOL }, { status: 201 }),
      ),
    );
    return renderHook(() => useAddSpool('ws-1'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
  }

  it('POSTs the new spool and adds it to both caches', async () => {
    const queryClient = new QueryClient();
    const older = { ...MOCK_SPOOL, id: 'spool-0' };
    queryClient.setQueryData(['spools', 'ws-1'], [older]);
    const { result } = renderAddSpool(queryClient);

    await result.current.mutateAsync(INPUT);

    expect(queryClient.getQueryData(['spools', 'ws-1'])).toEqual([older, MOCK_SPOOL]);
    expect(queryClient.getQueryData(['spools', 'ws-1', 'spool-1'])).toEqual(MOCK_SPOOL);
  });

  it("leaves a list that hasn't loaded alone, rather than list the new spool twice", async () => {
    const queryClient = new QueryClient();
    const { result } = renderAddSpool(queryClient);

    await result.current.mutateAsync(INPUT);

    expect(queryClient.getQueryData(['spools', 'ws-1'])).toBeUndefined();
  });
});

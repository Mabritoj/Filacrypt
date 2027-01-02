import { describe, expect, test, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatStream } from './useChatStream';

/** Streams the given chunks as a fetch Response body. */
function mockFetchStreaming(chunks: string[]) {
  const encoder = new TextEncoder();
  return vi.fn().mockResolvedValue({
    ok: true,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  });
}

describe('useChatStream', () => {
  test('accumulates text deltas into one assistant message', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchStreaming([
        '{"type":"text","delta":"You have "}\n',
        '{"type":"text","delta":"3 spools."}\n',
        '{"type":"done"}\n',
      ]),
    );

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    await act(async () => {
      await result.current.send('how many?');
    });

    await waitFor(() => expect(result.current.isStreaming).toBe(false));
    expect(result.current.messages.at(-1)).toMatchObject({
      role: 'assistant',
      text: 'You have 3 spools.',
    });
  });

  test('reassembles a JSON object split across two chunks', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchStreaming(['{"type":"text","del', 'ta":"split"}\n{"type":"done"}\n']),
    );

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    await act(async () => {
      await result.current.send('hi');
    });

    await waitFor(() => expect(result.current.isStreaming).toBe(false));
    expect(result.current.messages.at(-1)?.text).toBe('split');
  });

  test('collects spool ids and de-duplicates them', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchStreaming([
        '{"type":"spools","ids":["a","b"]}\n',
        '{"type":"spools","ids":["b","c"]}\n',
        '{"type":"done"}\n',
      ]),
    );

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    await act(async () => {
      await result.current.send('black?');
    });

    await waitFor(() => expect(result.current.isStreaming).toBe(false));
    expect(result.current.messages.at(-1)?.spoolIds).toEqual(['a', 'b', 'c']);
  });

  test('opens a conversation from before answers could show projects', () => {
    sessionStorage.setItem(
      'filacrypt-chat',
      JSON.stringify({
        owner: 'user-1 ws-1',
        messages: [{ role: 'assistant', text: 'Two.', spoolIds: ['a'] }],
      }),
    );

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    expect(result.current.messages).toEqual([
      { role: 'assistant', text: 'Two.', spoolIds: ['a'], projectIds: [] },
    ]);
  });

  test('surfaces an error event', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchStreaming(['{"type":"error","message":"boom"}\n{"type":"done"}\n']),
    );

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    await act(async () => {
      await result.current.send('hi');
    });

    await waitFor(() => expect(result.current.error).toBe('boom'));
  });

  test('refuses to send when VITE_CHAT_URL is missing from the build', async () => {
    vi.stubEnv('VITE_CHAT_URL', '');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    await act(async () => {
      await result.current.send('hi');
    });

    // Without the guard this POSTs to <origin>/undefined instead of erroring.
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/not configured/i);
  });

  test('records the user message immediately', async () => {
    vi.stubGlobal('fetch', mockFetchStreaming(['{"type":"done"}\n']));

    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));
    await act(async () => {
      await result.current.send('what black filament?');
    });

    expect(result.current.messages[0]).toMatchObject({
      role: 'user',
      text: 'what black filament?',
    });
  });

  test('sends the conversation so far, for this workspace, as the signed-in user', async () => {
    const fetchSpy = mockFetchStreaming(['{"type":"text","delta":"Three."}\n{"type":"done"}\n']);
    vi.stubGlobal('fetch', fetchSpy);
    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));

    await act(() => result.current.send('How many?'));
    vi.stubGlobal(
      'fetch',
      fetchSpy.mockResolvedValue({
        ok: true,
        body: new ReadableStream({ start: (c) => c.close() }),
      }),
    );
    await act(() => result.current.send('Which are low?'));

    const [url, request] = fetchSpy.mock.calls[1];
    expect(url).toBe('https://chat.test/chat');
    expect(request.headers.Authorization).toBe('Bearer test-id-token');
    expect(JSON.parse(request.body)).toEqual({
      workspaceId: 'ws-1',
      messages: [
        { role: 'user', content: 'How many?' },
        { role: 'assistant', content: 'Three.' },
        { role: 'user', content: 'Which are low?' },
      ],
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  });

  test('sends no more than the last 20 messages, and leaves out an answer that failed', async () => {
    const sent = () => JSON.parse(vi.mocked(fetch).mock.lastCall![1]!.body as string).messages;
    const answerWith = (event: object) =>
      vi.stubGlobal('fetch', mockFetchStreaming([`${JSON.stringify(event)}\n{"type":"done"}\n`]));
    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));

    answerWith({ type: 'error', message: 'Something went wrong answering that.' });
    await act(() => result.current.send('q0'));
    answerWith({ type: 'text', delta: 'x'.repeat(20_001) });
    await act(() => result.current.send('q1'));
    expect(sent()).toEqual([
      { role: 'user', content: 'q0' },
      { role: 'user', content: 'q1' },
    ]);

    for (let i = 2; i <= 12; i += 1) {
      answerWith({ type: 'text', delta: `a${i}` });
      await act(() => result.current.send(`q${i}`));
      // The long answer is cut to what the server takes.
      if (i === 2) expect(sent()[2].content).toHaveLength(20_000);
    }
    expect(sent()).toHaveLength(20);
    expect(sent().at(-1)).toEqual({ role: 'user', content: 'q12' });
  });

  test.each([
    ['the server refuses', () => Promise.resolve({ ok: false, status: 502 }), /502/],
    ['the connection is lost', () => Promise.reject(new TypeError('Failed to fetch')), /fetch/],
  ])('says so when %s, and can be used again', async (_when, answer, message) => {
    vi.stubGlobal('fetch', vi.fn(answer));
    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));

    await act(() => result.current.send('hi'));
    expect(result.current.error).toMatch(message);
    expect(result.current.isStreaming).toBe(false);

    vi.stubGlobal(
      'fetch',
      mockFetchStreaming(['{"type":"text","delta":"Hello"}\n{"type":"done"}\n']),
    );
    await act(() => result.current.send('hi again'));
    expect(result.current.error).toBeNull();
    expect(result.current.messages.at(-1)?.text).toBe('Hello');
  });

  test('sends nothing for a blank question, or while an answer is still coming', async () => {
    const fetchSpy = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('fetch', fetchSpy);
    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));

    await act(() => result.current.send('   '));
    expect(fetchSpy).not.toHaveBeenCalled();

    act(() => void result.current.send('first'));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    act(() => void result.current.send('second'));
    expect(result.current.messages.map(({ text }) => text)).toEqual(['first', '']);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  test('says which page is open', async () => {
    vi.stubGlobal('fetch', mockFetchStreaming(['{"type":"done"}\n']));
    const viewing = { kind: 'spool', id: 'spool-1' } as const;
    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', viewing }));

    await act(() => result.current.send('What did I print with this spool?'));

    expect(JSON.parse(vi.mocked(fetch).mock.lastCall![1]!.body as string)).toMatchObject({
      viewing,
    });
  });

  test('says what it is doing until there are words to read', async () => {
    let line!: (event: object) => Promise<void>;
    const body = new ReadableStream({
      start(controller) {
        line = (event) =>
          act(async () =>
            controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`)),
          );
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body }));
    const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1' }));

    act(() => void result.current.send('What did I print?'));
    expect(result.current.activity).toBe('Thinking…');
    await line({ type: 'step', lookingAt: 'prints' });
    expect(result.current.activity).toBe('Looking at the prints…');
    await line({ type: 'text', delta: 'Two.' });
    expect(result.current.activity).toBeNull();
    await line({ type: 'something-newer' });
    await line({ type: 'done' });
    expect(result.current.messages.at(-1)).toEqual({
      role: 'assistant',
      text: 'Two.',
      spoolIds: [],
      projectIds: [],
    });
  });

  describe('the conversation in this tab', () => {
    const answered = [
      { role: 'user', text: 'How many?', spoolIds: [], projectIds: [] },
      { role: 'assistant', text: 'Three.', spoolIds: [], projectIds: [] },
    ];
    const open = (userId: string | undefined, workspaceId = 'ws-1') =>
      renderHook((props) => useChatStream(props), { initialProps: { userId, workspaceId } });
    async function askAndRefresh() {
      vi.stubGlobal(
        'fetch',
        mockFetchStreaming(['{"type":"text","delta":"Three."}\n{"type":"done"}\n']),
      );
      const { result, unmount } = open('user-1');
      await act(() => result.current.send('How many?'));
      unmount();
    }

    test('is there again after a refresh, once it is known who is signed in', async () => {
      await askAndRefresh();

      const { result, rerender } = open(undefined, '');
      expect(result.current.messages).toEqual([]);
      rerender({ userId: 'user-1', workspaceId: 'ws-1' });
      expect(result.current.messages).toEqual(answered);
    });

    test.each([
      ['another person', 'user-2', 'ws-1'],
      ['another workspace', 'user-1', 'ws-2'],
    ])('is gone for %s', async (_who, userId, workspaceId) => {
      await askAndRefresh();

      expect(open(userId, workspaceId).result.current.messages).toEqual([]);
      expect(open('user-1').result.current.messages).toEqual([]);
    });

    test('starts over when asked to, and stays gone', async () => {
      await askAndRefresh();
      const { result, unmount } = open('user-1');

      act(() => result.current.startOver());
      expect(result.current.messages).toEqual([]);
      unmount();
      expect(open('user-1').result.current.messages).toEqual([]);
    });

    test('starts empty when what was kept cannot be read', () => {
      sessionStorage.setItem('filacrypt-chat', '{"owner":');
      expect(open('user-1').result.current.messages).toEqual([]);
    });
  });

  describe('an answer that is cut off', () => {
    const PARTIAL = '{"type":"text","delta":"You have thr"}\n';

    test.each([
      ['ends early', (controller: ReadableStreamDefaultController) => controller.close()],
      [
        'loses its connection',
        (controller: ReadableStreamDefaultController) => controller.error(new Error('network')),
      ],
    ])('says so when it %s, and keeps what arrived', async (_how, stop) => {
      let read = 0;
      const body = new ReadableStream({
        pull(controller) {
          read += 1;
          if (read === 1) controller.enqueue(new TextEncoder().encode(PARTIAL));
          else stop(controller);
        },
      });
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body }));
      const { result } = renderHook(() => useChatStream({ workspaceId: 'ws-1', userId: 'user-1' }));

      await act(() => result.current.send('How many?'));

      expect(result.current.error).toBe('The answer was cut off. Try asking again.');
      expect(result.current.messages.at(-1)?.text).toBe('You have thr');
      expect(result.current.isStreaming).toBe(false);
    });
  });
});

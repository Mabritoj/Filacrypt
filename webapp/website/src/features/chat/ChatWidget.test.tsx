import { beforeEach, describe, expect, test } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { mockProject } from '../../api/mock/projects';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import spinStyles from '../../components/spoolSpin.module.css';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { ChatWidget } from './ChatWidget';

const API = import.meta.env.VITE_API_URL;
const CHAT = import.meta.env.VITE_CHAT_URL;

beforeEach(() => {
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] })),
    http.get(`${API}/workspaces/ws-1`, () => HttpResponse.json({ workspace: mockWorkspace })),
    http.get(`${API}/workspaces/ws-1/spools`, () => HttpResponse.json({ spools: mockSpools })),
  );
});

/** Answers every question with these events. */
function answerWith(...events: object[]) {
  const lines = [...events, { type: 'done' }].map((event) => `${JSON.stringify(event)}\n`);
  server.use(http.post(CHAT, () => HttpResponse.text(lines.join(''))));
}

const badge = () => screen.getByRole('button', { name: /assistant chat/i });

function openChat() {
  renderWithProviders(<ChatWidget />);
  fireEvent.click(badge());
  return screen.getByRole('textbox', { name: 'Ask a question' });
}

function ask(question: string) {
  const box = openChat();
  fireEvent.change(box, { target: { value: question } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  return box;
}

describe('ChatWidget', () => {
  test('reads the spools only once it is open', async () => {
    let reads = 0;
    server.use(
      http.get(`${API}/workspaces/ws-1/spools`, () => {
        reads += 1;
        return HttpResponse.json({ spools: mockSpools });
      }),
    );
    renderWithProviders(<ChatWidget />);
    await delay(50);
    expect(reads).toBe(0);

    fireEvent.click(badge());
    await waitFor(() => expect(reads).toBe(1));
  });

  test('opens and closes from its button, and closes from inside', () => {
    openChat();
    expect(badge()).toHaveAccessibleName('Close assistant chat');

    fireEvent.click(badge());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(badge()).toHaveAccessibleName('Open assistant chat');

    fireEvent.click(badge());
    fireEvent.click(screen.getByRole('button', { name: 'Close chat' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  test('shows the question, the answer and the spools it is about', async () => {
    answerWith(
      { type: 'text', delta: 'One match.' },
      { type: 'spools', ids: ['spool-galaxy-black'] },
    );
    const box = ask('what black filament?');

    expect(screen.getByText('what black filament?')).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(await screen.findByText('One match.')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /galaxy black/i })).toHaveAttribute(
      'href',
      '/inventory/spool-galaxy-black',
    );
  });

  test('leaves out a spool that has since been deleted', async () => {
    answerWith({ type: 'spools', ids: ['spool-galaxy-black', 'spool-gone'] });
    ask('which ones?');

    expect(await screen.findByRole('link', { name: /galaxy black/i })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  test('shows the first five of many spools, and the rest when asked', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...mockSpools[0], id: `many-${i}` }));
    server.use(
      http.get(`${API}/workspaces/ws-1/spools`, () => HttpResponse.json({ spools: many })),
    );
    answerWith({ type: 'spools', ids: many.map(({ id }) => id) });
    ask('show me all my PLA');

    const showAll = await screen.findByRole('button', { name: 'Show all 12' });
    expect(screen.getAllByRole('link')).toHaveLength(5);
    fireEvent.click(showAll);
    expect(screen.getAllByRole('link')).toHaveLength(12);
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
  });

  test('has no button for only one more', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ ...mockSpools[0], id: `six-${i}` }));
    server.use(http.get(`${API}/workspaces/ws-1/spools`, () => HttpResponse.json({ spools: six })));
    answerWith({ type: 'spools', ids: six.map(({ id }) => id) });
    ask('show me all my PLA');

    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(6));
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
  });

  test('shows the projects it is about, and only then reads them', async () => {
    let reads = 0;
    server.use(
      http.get(`${API}/workspaces/ws-1/projects`, () => {
        reads += 1;
        return HttpResponse.json({
          projects: [mockProject, { ...mockProject, id: 'project-other', name: 'Vase' }],
        });
      }),
    );
    answerWith(
      { type: 'text', delta: 'This one.' },
      { type: 'projects', ids: ['project-lamp', 'project-gone'] },
    );
    openChat();
    await delay(50);
    expect(reads).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'What did I print this week?' }));

    const card = await screen.findByRole('link', { name: /desk lamp/i });
    expect(card).toHaveAttribute('href', '/projects/project-lamp');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  test('offers to get the projects again when they did not load', async () => {
    server.use(
      http.get(`${API}/workspaces/ws-1/projects`, () => new HttpResponse(null, { status: 500 })),
    );
    answerWith({ type: 'projects', ids: ['project-lamp'] });
    ask('which project?');
    const again = await screen.findByRole('button', { name: 'Try again' });

    server.use(
      http.get(`${API}/workspaces/ws-1/projects`, () =>
        HttpResponse.json({ projects: [mockProject] }),
      ),
    );
    fireEvent.click(again);
    expect(await screen.findByRole('link', { name: /desk lamp/i })).toBeInTheDocument();
  });

  test('offers questions, and asks the one that is chosen', async () => {
    answerWith({ type: 'text', delta: 'Nothing is low.' });
    openChat();

    fireEvent.click(screen.getByRole('button', { name: 'Am I running low on anything?' }));

    expect(await screen.findByText('Nothing is low.')).toBeInTheDocument();
    expect(screen.getByText('Am I running low on anything?').closest('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /black filament/ })).not.toBeInTheDocument();
  });

  test('says what it is looking at while the answer is on its way', async () => {
    let finish!: () => void;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `{"type":"step","lookingAt":"projects"}\n{"type":"spools","ids":["${mockSpools[0].id}"]}\n`,
          ),
        );
        finish = () => {
          controller.enqueue(
            new TextEncoder().encode('{"type":"text","delta":"All done."}\n{"type":"done"}\n'),
          );
          controller.close();
        };
      },
    });
    server.use(http.post(CHAT, () => new HttpResponse(body)));
    ask('What is left?');

    expect(await screen.findByText('Looking at the projects…')).toBeInTheDocument();
    expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    // Cards wait for the answer, or they would be above it.
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    finish();
    expect(await screen.findByText('All done.')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'));
    expect(
      screen.getByRole('link', { name: new RegExp(mockSpools[0].materialName) }),
    ).toBeVisible();
  });

  test('can start over', async () => {
    answerWith({ type: 'text', delta: 'Three.' });
    ask('How many?');
    await screen.findByText('Three.');

    const startOver = screen.getByRole('button', { name: 'New chat' });
    await waitFor(() => expect(startOver).toBeEnabled());
    fireEvent.click(startOver);

    expect(screen.queryByText('Three.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /black filament/ })).toBeInTheDocument();
    expect(startOver).not.toBeInTheDocument();
  });

  test('shows what went wrong', async () => {
    answerWith({ type: 'error', message: 'Your session has expired. Please sign in again.' });
    ask('hi');

    expect(await screen.findByText(/session has expired/i)).toBeInTheDocument();
  });

  test('has nothing to send until something is typed', () => {
    openChat();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  test("doesn't take a question longer than the server does", () => {
    expect(openChat()).toHaveAttribute('maxlength', '2000');
  });

  test('spins its icon only while an answer is coming', async () => {
    server.use(
      http.post(CHAT, async () => {
        await delay(20);
        return HttpResponse.text('{"type":"text","delta":"Done."}\n');
      }),
    );
    const icon = () => badge().querySelector('svg');
    const box = openChat();
    expect(icon()).not.toHaveClass(spinStyles.spin);

    fireEvent.change(box, { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(icon()).toHaveClass(spinStyles.spin);

    await screen.findByText('Done.');
    expect(icon()).not.toHaveClass(spinStyles.spin);
  });
});

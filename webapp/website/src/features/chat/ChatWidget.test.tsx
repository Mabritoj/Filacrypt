import { beforeEach, describe, expect, test } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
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

const badge = () => screen.getByRole('button', { name: /inventory assistant chat/i });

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
    expect(badge()).toHaveAccessibleName('Close inventory assistant chat');

    fireEvent.click(badge());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(badge()).toHaveAccessibleName('Open inventory assistant chat');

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

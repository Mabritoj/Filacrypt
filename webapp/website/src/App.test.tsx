/**
 * The app as it is served: every route, the guards in front of them and the
 * pages behind them. Only the network and the sign-in service are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { confirmSignIn, fetchAuthSession, signOut } from 'aws-amplify/auth';
import { http, HttpResponse } from 'msw';
import { App } from './App';
import { mockPrinters } from './api/mock/printers';
import { mockProject } from './api/mock/projects';
import { mockSpools } from './api/mock/spools';
import { mockUsageEvents } from './api/mock/usageEvents';
import { mockUser } from './api/mock/user';
import { mockWorkspace } from './api/mock/workspace';
import { server } from './test/msw/server';

const API = import.meta.env.VITE_API_URL;
const CHAT = import.meta.env.VITE_CHAT_URL;
const profile = { user: mockUser, workspaceIds: ['ws-1'] };

/** Opens the app at a path, as a fresh page load does: nothing cached, nothing remembered. */
function open(path: string, { signedIn = true } = {}) {
  let session = signedIn;
  vi.mocked(fetchAuthSession).mockImplementation(
    async () => (session ? { tokens: { idToken: { toString: () => 'token' } } } : {}) as never,
  );
  vi.mocked(confirmSignIn).mockImplementation(async () => {
    session = true;
    return { isSignedIn: true, nextStep: { signInStep: 'DONE' } } as never;
  });
  vi.mocked(signOut).mockImplementation(async () => {
    session = false;
  });
  window.history.replaceState(null, '', path);
  render(<App />);
}

const path = () => window.location.pathname;

beforeEach(() => {
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(profile)),
    http.get(`${API}/workspaces/ws-1`, () => HttpResponse.json({ workspace: mockWorkspace })),
    http.get(`${API}/workspaces/ws-1/spools`, () => HttpResponse.json({ spools: mockSpools })),
    http.get(`${API}/workspaces/ws-1/printers`, () =>
      HttpResponse.json({ printers: mockPrinters }),
    ),
    http.get(`${API}/workspaces/ws-1/prints/needs-spool`, () => HttpResponse.json({ waiting: [] })),
    http.get(`${API}/workspaces/ws-1/projects`, () =>
      HttpResponse.json({ projects: [mockProject] }),
    ),
    http.get(`${API}/workspaces/ws-1/projects/:id`, () =>
      HttpResponse.json({ project: mockProject }),
    ),
    http.get(`${API}/workspaces/ws-1/spools/:id`, ({ params }) =>
      HttpResponse.json({ spool: mockSpools.find((spool) => spool.id === params.id) }),
    ),
    http.get(`${API}/workspaces/ws-1/spools/:id/usage`, () =>
      HttpResponse.json({ usageEvents: mockUsageEvents }),
    ),
  );
});

describe('App', () => {
  it.each([
    ['/inventory', 'Inventory'],
    ['/inventory/spool-galaxy-black', 'Galaxy Black'],
    ['/printers', 'Printers'],
    ['/projects', 'Projects'],
    ['/projects/project-lamp', 'Desk lamp'],
    ['/scan', 'Manual entry'],
    ['/account', 'Account settings'],
    ['/setup', 'Welcome to Filacrypt'],
  ])('shows %s to someone signed in', async (route, heading) => {
    open(route);

    expect(
      await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(path()).toBe(route);
  });

  it.each([
    '/inventory',
    '/inventory/spool-galaxy-black',
    '/printers',
    '/projects',
    '/projects/project-lamp',
    '/scan',
    '/account',
    '/setup',
  ])(
    'sends someone signed out from %s to sign in, without asking the API for anything',
    async (route) => {
      const requests: string[] = [];
      server.events.on('request:start', ({ request }) => requests.push(request.url));

      open(route, { signedIn: false });

      expect(await screen.findByLabelText('Email')).toBeInTheDocument();
      expect(path()).toBe('/login');
      expect(requests).toEqual([]);
      server.events.removeAllListeners();
    },
  );

  it('answers an address it does not know, with the way back to the app around it', async () => {
    open('/no-such-page');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'This page wandered off' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to inventory' })).toBeInTheDocument();
  });

  it('returns someone to the page they were after, once signed in', async () => {
    open('/inventory/spool-galaxy-black', { signedIn: false });

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'jo@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.paste(await screen.findByLabelText('Digit 1'), {
      clipboardData: { getData: () => '12345678' },
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy Black' })).toBeVisible();
    expect(path()).toBe('/inventory/spool-galaxy-black');
  });

  it('leads back through signing in when the session ends while a page is open', async () => {
    open('/inventory');
    fireEvent.click(await screen.findByRole('link', { name: /galaxy black/i }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy Black' })).toBeVisible();

    vi.mocked(fetchAuthSession).mockResolvedValue({});
    fireEvent.click(screen.getByRole('link', { name: 'Printers' }));

    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(path()).toBe('/login');
  });

  it('takes a new person through setting up their profile first', async () => {
    let isSetUp = false;
    server.use(
      http.get(`${API}/me`, () =>
        isSetUp ? HttpResponse.json(profile) : HttpResponse.json({}, { status: 404 }),
      ),
      http.post(`${API}/user/setup`, () => {
        isSetUp = true;
        return HttpResponse.json(profile, { status: 201 });
      }),
    );
    open('/inventory');

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Jo' } });
    expect(path()).toBe('/setup');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'jo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Inventory' })).toBeInTheDocument();
  });

  it('uses the theme saved in the profile', async () => {
    server.use(
      http.get(`${API}/me`, () =>
        HttpResponse.json({
          ...profile,
          user: { ...mockUser, preferences: { ...mockUser.preferences, theme: 'light' } },
        }),
      ),
    );
    open('/inventory');

    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'light'));
  });

  it('keeps the chat conversation while moving between pages', async () => {
    server.use(
      http.post(CHAT, () =>
        HttpResponse.text('{"type":"text","delta":"You have three."}\n{"type":"done"}\n'),
      ),
    );
    open('/inventory');

    fireEvent.click(await screen.findByRole('button', { name: /open assistant chat/i }));
    fireEvent.change(screen.getByLabelText('Ask a question'), { target: { value: 'How many?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('You have three.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /galaxy black/i }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Galaxy Black' })).toBeVisible();
    expect(screen.getByText('You have three.')).toBeInTheDocument();
  });

  it('shows nothing of one person to the next one who signs in', async () => {
    open('/inventory');
    expect(await screen.findByText('Galaxy Black')).toBeInTheDocument();

    server.use(
      http.post(CHAT, () =>
        HttpResponse.text('{"type":"text","delta":"You have three."}\n{"type":"done"}\n'),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /open assistant chat/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Am I running low on anything?' }));
    expect(await screen.findByText('You have three.')).toBeInTheDocument();
    await waitFor(() => expect(JSON.stringify(sessionStorage)).toContain('You have three.'));

    fireEvent.click(screen.getByRole('button', { name: /profile|account menu/i }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(path()).toBe('/'));
    await waitFor(() => expect(JSON.stringify(sessionStorage)).not.toContain('You have three.'));

    server.use(
      http.get(`${API}/me`, () =>
        HttpResponse.json({ user: { ...mockUser, id: 'user-2' }, workspaceIds: ['ws-2'] }),
      ),
      http.get(`${API}/workspaces/ws-2`, () => HttpResponse.json({ workspace: mockWorkspace })),
      http.get(`${API}/workspaces/ws-2/printers`, () => HttpResponse.json({ printers: [] })),
      http.get(`${API}/workspaces/ws-2/spools`, () =>
        HttpResponse.json({ spools: [{ ...mockSpools[1], materialName: 'Their Spool' }] }),
      ),
    );
    // The address changes just before the page does.
    fireEvent.click((await screen.findAllByRole('link', { name: /sign in|log in/i }))[0]);
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'two@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.paste(await screen.findByLabelText('Digit 1'), {
      clipboardData: { getData: () => '12345678' },
    });

    expect(await screen.findByText('Their Spool')).toBeInTheDocument();
    expect(screen.queryByText('Galaxy Black')).not.toBeInTheDocument();
  });
});

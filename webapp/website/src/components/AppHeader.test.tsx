import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../test/msw/server';
import { renderWithProviders } from '../test/helpers';
import { AppHeader } from './AppHeader';
import { mockUser } from '../api/mock/user';
import { mockWorkspace } from '../api/mock/workspace';

describe('AppHeader', () => {
  beforeEach(() => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
      ),
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
        HttpResponse.json({ workspace: mockWorkspace }),
      ),
    );
  });

  it('renders the brand link and profile menu', () => {
    renderWithProviders(<AppHeader />);
    expect(screen.getByText('Filacrypt')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Filacrypt/i })).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: 'Open profile menu' })).toBeInTheDocument();
  });

  it.each([
    ['/inventory', 'Inventory'],
    ['/inventory/spool-1', 'Inventory'],
    ['/printers', 'Printers'],
    ['/account', undefined],
  ])('marks where %s is in the main links', (path, current) => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <AppHeader />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Inventory', '/inventory'],
      ['Printers', '/printers'],
      ['Projects', '/projects'],
    ]);
    expect(
      links.filter((link) => link.hasAttribute('aria-current')).map((link) => link.textContent),
    ).toEqual(current ? [current] : []);
  });

  it('shows where a page is when it is below a main one', () => {
    renderWithProviders(
      <AppHeader breadcrumb={[{ label: 'Printers', to: '/printers' }, { label: 'CORE One' }]} />,
    );
    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(trail.getByRole('link', { name: 'Printers' })).toHaveAttribute('href', '/printers');
    expect(trail.getByText('CORE One')).toBeInTheDocument();
  });

  it("renders the page's own controls", () => {
    renderWithProviders(<AppHeader actions={<button>Reorder</button>} />);
    expect(screen.getByRole('button', { name: 'Reorder' })).toBeInTheDocument();
  });

  it('shows the real signed-in user in the profile menu once loaded', async () => {
    renderWithProviders(<AppHeader />);

    fireEvent.click(screen.getByRole('button', { name: 'Open profile menu' }));

    expect(await screen.findByText(mockUser.name)).toBeInTheDocument();
    expect(screen.getByText(mockUser.email)).toBeInTheDocument();
  });

  it('links to adding a spool, unless the page opts out', async () => {
    renderWithProviders(
      <>
        <AppHeader />
        <AppHeader showAddSpool={false} />
      </>,
    );
    // Both headers share the loaded workspace, so finding just one means the other opted out.
    expect(await screen.findByRole('link', { name: 'Add spool' })).toHaveAttribute('href', '/scan');
  });

  it('leaves out adding a spool for a member who may not', async () => {
    const queried: string[] = [];
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () => {
        queried.push('workspace');
        return HttpResponse.json({
          workspace: {
            ...mockWorkspace,
            callerRole: 'member',
            callerFilamentPermissions: { create: false, read: true, update: false, delete: false },
          },
        });
      }),
    );
    renderWithProviders(<AppHeader />);
    await waitFor(() => expect(queried).toHaveLength(1));
    expect(screen.queryByRole('link', { name: 'Add spool' })).not.toBeInTheDocument();
  });
});

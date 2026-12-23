import { describe, expect, it, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { http, HttpResponse, delay } from 'msw';
import { server } from '../../test/msw/server';
import { renderWithProviders } from '../../test/helpers';
import { InventoryHome } from './InventoryHome';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import { mockSpools } from '../../api/mock/spools';
import type { Spool } from '../../api/types';

const mixedSpools: Spool[] = [
  { ...mockSpools[0], id: 'a', materialType: 'PLA', materialName: 'Red' },
  { ...mockSpools[0], id: 'b', materialType: 'PLA', materialName: 'Blue' },
  { ...mockSpools[0], id: 'c', materialType: 'PETG', materialName: 'Clear' },
  { ...mockSpools[0], id: 'd', materialType: 'PC', materialName: 'Smoke' },
];

function serveSpools(spools: Spool[]) {
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools`, () =>
      HttpResponse.json({ spools }),
    ),
  );
}

function sectionTitles() {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

describe('InventoryHome', () => {
  beforeEach(() => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
      ),
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
        HttpResponse.json({ workspace: mockWorkspace }),
      ),
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools`, () =>
        HttpResponse.json({ spools: mockSpools }),
      ),
    );
  });

  it('renders the loaded inventory with a summary and all mock spools', async () => {
    renderWithProviders(<InventoryHome />);

    expect(await screen.findByRole('heading', { name: 'Inventory' })).toBeInTheDocument();

    expect(screen.getByText('Galaxy Black')).toBeInTheDocument();
    expect(screen.getByText('Signal Orange')).toBeInTheDocument();
    expect(screen.getByText('Sakura Pink')).toBeInTheDocument();

    // (720 + 310 + 880) g = 1910 g, default weight unit is grams
    expect(screen.getByText('3 spools, 1910 g left')).toBeInTheDocument();
  });

  it("shows the total in the user's preferred weight unit", async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({
          user: { ...mockUser, preferences: { ...mockUser.preferences, weightUnit: 'kg' } },
          workspaceIds: ['ws-1'],
        }),
      ),
    );
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    // 1910 g = 1.91 kg
    expect(screen.getByText('3 spools, 1.91 kg left')).toBeInTheDocument();
  });

  it('offers the low stock filter only when something is low', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });
    expect(screen.queryByRole('button', { name: /\d+ low/ })).not.toBeInTheDocument();
  });

  it('narrows to low spools from the low stock button', async () => {
    serveSpools([
      { ...mockSpools[0], id: 'low', materialName: 'Nearly Gone', remainingWeightG: 5 },
      { ...mockSpools[0], id: 'full', materialName: 'Fresh Roll', remainingWeightG: 1000 },
    ]);
    renderWithProviders(<InventoryHome />);

    const lowButton = await screen.findByRole('button', { name: '1 low' });
    fireEvent.click(lowButton);

    expect(lowButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Nearly Gone')).toBeInTheDocument();
    expect(screen.queryByText('Fresh Roll')).not.toBeInTheDocument();
  });

  it('gathers spools under material sections, with one-offs sharing the last', async () => {
    serveSpools(mixedSpools);
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    expect(sectionTitles()).toEqual(['PLA', 'Other materials']);
    const pla = screen.getByRole('region', { name: 'PLA' });
    expect(within(pla).getAllByRole('link')).toHaveLength(2);
  });

  it('saves a new section order and shows it', async () => {
    serveSpools(mixedSpools);
    let saved: unknown;
    server.use(
      http.patch(`${import.meta.env.VITE_API_URL}/me`, async ({ request }) => {
        const { preferences } = (await request.json()) as { preferences: object };
        saved = preferences;
        return HttpResponse.json({
          user: { ...mockUser, preferences: { ...mockUser.preferences, ...preferences } },
        });
      }),
    );
    renderWithProviders(<InventoryHome />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reorder' }));
    // PLA, PC, PETG -> PETG, PLA, PC
    fireEvent.click(screen.getByRole('button', { name: 'Move PETG up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move PETG up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(sectionTitles()).toEqual(['PETG', 'PLA', 'PC']));
    expect(saved).toEqual({ materialOrder: ['PETG', 'PLA'] });
  });

  it('keeps the editor open with a message when the order fails to save', async () => {
    serveSpools(mixedSpools);
    server.use(
      http.patch(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, { status: 500 }),
      ),
    );
    renderWithProviders(<InventoryHome />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reorder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move PETG up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByText(/couldn't save the order/i)).toBeInTheDocument();
  });

  it('filters the grid by search query', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    fireEvent.change(screen.getByRole('textbox', { name: 'Search spools' }), {
      target: { value: 'bambu' },
    });

    expect(screen.getByText('Signal Orange')).toBeInTheDocument();
    expect(screen.queryByText('Galaxy Black')).not.toBeInTheDocument();
    expect(screen.queryByText('Sakura Pink')).not.toBeInTheDocument();
  });

  it('opens the filter panel and filters by material type', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    fireEvent.click(screen.getByRole('button', { name: /filters/i }));
    const petgChip = screen.getByRole('button', { name: 'PETG' });
    expect(petgChip).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(petgChip);
    expect(petgChip).toHaveAttribute('aria-pressed', 'true');

    expect(screen.getByText('Signal Orange')).toBeInTheDocument();
    expect(screen.queryByText('Galaxy Black')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Showing 1–1 of 1')).toBeInTheDocument();
    });
  });

  it('closes the filter panel on outside click', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    fireEvent.click(screen.getByRole('button', { name: /filters/i }));
    expect(screen.getByText('Material type')).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('heading', { name: 'Inventory' }));
    expect(screen.queryByText('Material type')).not.toBeInTheDocument();
  });

  it('closes the filter panel on Escape', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    fireEvent.click(screen.getByRole('button', { name: /filters/i }));
    expect(screen.getByText('Material type')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Material type')).not.toBeInTheDocument();
  });

  it('shows an empty state when no spools match', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    fireEvent.change(screen.getByRole('textbox', { name: 'Search spools' }), {
      target: { value: 'nonexistent brand' },
    });

    expect(screen.getByText('No spools match your search or filters.')).toBeInTheDocument();
  });

  it('shows an error message, not an empty inventory, when the spools fetch fails', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools`, () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Could not load spools' } },
          { status: 500 },
        ),
      ),
    );
    renderWithProviders(<InventoryHome />);

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText('No spools match your search or filters.')).not.toBeInTheDocument();
  });

  it('shows the header while inventory data is still loading', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/spools`, async () => {
        await delay('infinite');
        return HttpResponse.json({ spools: mockSpools });
      }),
    );
    renderWithProviders(<InventoryHome />);

    expect(await screen.findByText('Filacrypt')).toBeInTheDocument();
    expect(screen.getByText('Loading inventory…')).toBeInTheDocument();
  });

  it('hides the add-spool button when the caller lacks filament:create', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
        HttpResponse.json({
          workspace: {
            ...mockWorkspace,
            callerRole: 'member',
            callerFilamentPermissions: { create: false, read: true, update: false, delete: false },
          },
        }),
      ),
    );

    renderWithProviders(<InventoryHome />);

    await screen.findByRole('heading', { name: 'Inventory' });
    expect(screen.queryByRole('link', { name: /scan.*add spool/i })).not.toBeInTheDocument();
  });

  it('shows the add-spool button when a member caller has filament:create', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
        HttpResponse.json({
          workspace: {
            ...mockWorkspace,
            callerRole: 'member',
            callerFilamentPermissions: { create: true, read: true, update: false, delete: false },
          },
        }),
      ),
    );

    renderWithProviders(<InventoryHome />);

    await screen.findByRole('heading', { name: 'Inventory' });
    expect(screen.getByRole('link', { name: /scan.*add spool/i })).toHaveAttribute('href', '/scan');
  });
});

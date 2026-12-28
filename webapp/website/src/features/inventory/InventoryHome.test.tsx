import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { http, HttpResponse, delay } from 'msw';
import { server } from '../../test/msw/server';
import { renderWithProviders } from '../../test/helpers';
import { InventoryHome } from './InventoryHome';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import { mockPrinters } from '../../api/mock/printers';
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

/** Saves preference changes like the API does, returning what it was sent. */
function acceptPreferences(): object[] {
  const saved: object[] = [];
  server.use(
    http.patch(`${import.meta.env.VITE_API_URL}/me`, async ({ request }) => {
      const { preferences } = (await request.json()) as { preferences: object };
      saved.push(preferences);
      return HttpResponse.json({
        user: { ...mockUser, preferences: { ...mockUser.preferences, ...preferences } },
      });
    }),
  );
  return saved;
}

async function moveSection(material: string, action: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Move ${material} section` }));
  fireEvent.click(screen.getByRole('menuitem', { name: action }));
}

function sectionTitles() {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

/** jsdom has no matchMedia, so tests get the wide layout unless they call this. */
function stubPhone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 640px)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('InventoryHome', () => {
  afterEach(() => vi.unstubAllGlobals());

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
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/printers`, () =>
        HttpResponse.json({ printers: mockPrinters }),
      ),
    );
  });

  it('labels the spools that are in a printer', async () => {
    renderWithProviders(<InventoryHome />);

    expect(await screen.findByRole('link', { name: /in MK3.9$/ })).toHaveTextContent(
      'Galaxy Black',
    );
    expect(screen.getAllByText('MK3.9')).toHaveLength(1);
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

  it('groups spools under material sections, biggest first', async () => {
    serveSpools(mixedSpools);
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    expect(sectionTitles()).toEqual(['PLA', 'PC', 'PETG']);
    const pla = screen.getByRole('region', { name: 'PLA' });
    expect(within(pla).getAllByRole('link')).toHaveLength(2);
  });

  it('moves a section from its menu, shows it at once and saves it', async () => {
    serveSpools(mixedSpools);
    const saved = acceptPreferences();
    renderWithProviders(<InventoryHome />);

    await moveSection('PETG', 'Move up');
    expect(sectionTitles()).toEqual(['PLA', 'PETG', 'PC']);
    await moveSection('PETG', 'Move up');
    expect(sectionTitles()).toEqual(['PETG', 'PLA', 'PC']);

    await waitFor(() =>
      expect(saved).toEqual([
        { materialOrder: ['PLA', 'PETG', 'PC'] },
        { materialOrder: ['PETG', 'PLA', 'PC'] },
      ]),
    );
    expect(sectionTitles()).toEqual(['PETG', 'PLA', 'PC']);

    await moveSection('PLA', 'Use automatic order');
    expect(sectionTitles()).toEqual(['PLA', 'PC', 'PETG']);
  });

  it('puts the sections back with a message when the order fails to save', async () => {
    serveSpools(mixedSpools);
    server.use(
      http.patch(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, { status: 500 }),
      ),
    );
    renderWithProviders(<InventoryHome />);

    await moveSection('PETG', 'Move up');

    expect(await screen.findByText(/couldn't save the new order/i)).toBeInTheDocument();
    expect(sectionTitles()).toEqual(['PLA', 'PC', 'PETG']);
  });

  it('locks the order while a search is hiding sections', async () => {
    serveSpools(mixedSpools);
    renderWithProviders(<InventoryHome />);
    expect(await screen.findByRole('button', { name: 'Move PLA section' })).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search spools' }), {
      target: { value: 'e' },
    });

    expect(screen.queryByRole('button', { name: /move .* section/i })).not.toBeInTheDocument();
  });

  it('filters the grid by search query', async () => {
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search spools' }), {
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

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search spools' }), {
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
    expect(screen.queryByRole('link', { name: 'Add spool' })).not.toBeInTheDocument();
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
    expect(screen.getByRole('link', { name: 'Add spool' })).toHaveAttribute('href', '/scan');
  });

  it('puts search in the header, or under the title on a phone', async () => {
    const { unmount } = renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });
    expect(screen.getByRole('banner')).toContainElement(screen.getByRole('searchbox'));
    unmount();

    stubPhone();
    renderWithProviders(<InventoryHome />);
    await screen.findByRole('heading', { name: 'Inventory' });
    expect(screen.getByRole('banner')).not.toContainElement(screen.getByRole('searchbox'));
    // Both show only an icon there, so the name has to come from hidden text.
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add spool' })).toHaveAttribute('href', '/scan');
  });

  it('shows 24 spools a page, and starts over at the first one for a search', async () => {
    serveSpools(
      Array.from({ length: 30 }, (_, i) => ({
        ...mockSpools[0],
        id: `s${i}`,
        materialName: `Spool ${i}`,
      })),
    );
    renderWithProviders(<InventoryHome />);
    expect(await screen.findByText('Showing 1–24 of 30')).toBeInTheDocument();
    const pages = screen.getByRole('navigation', { name: 'Inventory pages' });

    fireEvent.click(within(pages).getByRole('button', { name: /2/ }));
    expect(screen.getByText('Showing 25–30 of 30')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /spool \d+/i })).toHaveLength(6);

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'spool' } });
    expect(screen.getByText('Showing 1–24 of 30')).toBeInTheDocument();
  });

  it('resets the filters, and closes them once applied', async () => {
    renderWithProviders(<InventoryHome />);
    fireEvent.click(await screen.findByRole('button', { name: /filters/i }));
    fireEvent.click(screen.getByRole('button', { name: 'PETG' }));
    expect(screen.queryByText('Galaxy Black')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByText('Galaxy Black')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(screen.queryByText('Material type')).not.toBeInTheDocument();
  });

  describe('with no spools yet', () => {
    it('offers to add the first one, and nothing to search or filter', async () => {
      serveSpools([]);
      renderWithProviders(<InventoryHome />);

      expect(await screen.findByRole('heading', { name: 'No spools yet' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Add your first spool' })).toHaveAttribute(
        'href',
        '/scan',
      );
      expect(screen.queryByText(/match your search/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /filters/i })).not.toBeInTheDocument();
    });

    it('does not offer it to someone who may not add spools', async () => {
      serveSpools([]);
      server.use(
        http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
          HttpResponse.json({
            workspace: {
              ...mockWorkspace,
              callerRole: 'member',
              callerFilamentPermissions: { create: false, read: true, update: true, delete: true },
            },
          }),
        ),
      );
      renderWithProviders(<InventoryHome />);

      expect(await screen.findByText(/will show up here/i)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /add/i })).not.toBeInTheDocument();
    });
  });
});

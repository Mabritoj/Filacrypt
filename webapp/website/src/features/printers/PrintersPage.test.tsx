import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { mockPrinters } from '../../api/mock/printers';
import { mockWaitingPrints } from '../../api/mock/prints';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import type { Printer, Spool, Workspace } from '../../api/types';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { PrintersPage } from './PrintersPage';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
const MMU = `${API}/printers/printer-mmu`;

/** What the API holds, and the changes it was asked for. */
let printers: Printer[];
let spools: Spool[];
let recentSpoolIds: string[];
let sent: { method: string; path: string; body?: unknown }[];

const refuse = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status });

/** Puts a spool in a slot, or takes out what's there, like the API does. */
function setSlot(printerId: string, slot: number, spoolId: string | null) {
  printers = printers.map((printer) => ({
    ...printer,
    slots: [
      ...printer.slots.filter(
        (item) => item.spoolId !== spoolId && !(printer.id === printerId && item.slot === slot),
      ),
      ...(spoolId && printer.id === printerId
        ? [{ slot, spoolId, loadedAt: '2026-07-04T09:00:00.000Z', loadedBy: 'user-1' }]
        : []),
    ],
  }));
}

function serveWorkspace(changes: Partial<Workspace>) {
  server.use(
    http.get(API, () => HttpResponse.json({ workspace: { ...mockWorkspace, ...changes } })),
  );
}

beforeEach(() => {
  printers = mockPrinters;
  spools = mockSpools;
  recentSpoolIds = [];
  sent = [];
  const record = async (request: Request) => {
    const text = await request.text();
    const { pathname, search } = new URL(request.url);
    const body = text ? JSON.parse(text) : undefined;
    sent.push({
      method: request.method,
      path: pathname.replace('/workspaces/ws-1', '') + search,
      body,
    });
    return body;
  };
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(API, () => HttpResponse.json({ workspace: mockWorkspace })),
    http.get(`${API}/spools`, () => HttpResponse.json({ spools })),
    http.get(`${API}/prints/needs-spool`, () => HttpResponse.json({ waiting: [] })),
    http.get(`${API}/printers`, () => HttpResponse.json({ printers })),
    http.post(`${API}/printers`, async ({ request }) => {
      const printer = { ...mockPrinters[1], ...(await record(request)), id: 'printer-new' };
      printers = [...printers, printer];
      return HttpResponse.json({ printer }, { status: 201 });
    }),
    http.patch(`${API}/printers/:id`, async ({ request, params }) => {
      const updates = await record(request);
      printers = printers.map((item) => (item.id === params.id ? { ...item, ...updates } : item));
      return HttpResponse.json({ printer: printers.find(({ id }) => id === params.id) });
    }),
    http.delete(`${API}/printers/:id`, async ({ request, params }) => {
      await record(request);
      printers = printers.filter(({ id }) => id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${API}/printers/:id/slots/:slot`, () =>
      HttpResponse.json({ slot: { loaded: null, recentSpoolIds } }),
    ),
    http.put(`${API}/printers/:id/slots/:slot`, async ({ request, params }) => {
      const { spoolId } = await record(request);
      setSlot(String(params.id), Number(params.slot), spoolId);
      return HttpResponse.json({ loaded: { slot: Number(params.slot), spoolId } });
    }),
    http.delete(`${API}/printers/:id/slots/:slot`, async ({ request, params }) => {
      await record(request);
      setSlot(String(params.id), Number(params.slot), null);
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

async function openPage() {
  renderWithProviders(<PrintersPage />);
  await screen.findByRole('region', { name: 'MK3.9' });
}

const printer = (name: string) => within(screen.getByRole('region', { name }));
type Area = Pick<typeof screen, 'getByRole'>;
const click = (name: string | RegExp, area: Area = screen) =>
  fireEvent.click(area.getByRole('button', { name }));

/** Opens a slot's panel, once it knows which spools were there before. */
async function openSlot(printerName: string, name: string | RegExp) {
  click(name, printer(printerName));
  const panel = within(screen.getByRole('dialog'));
  await waitFor(() => expect(panel.queryByText('Loading spools…')).not.toBeInTheDocument());
  return panel;
}

/** The spools on offer, under their headings. */
const offered = (panel: Pick<typeof screen, 'getAllByRole'>) =>
  Object.fromEntries(
    panel.getAllByRole('region').map((group) => [
      within(group).getByRole('heading').textContent,
      within(group)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ]),
  );

const panelClosed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('PrintersPage', () => {
  it('shows every slot of every printer, with what is in it', async () => {
    await openPage();

    expect(screen.getByText('1 of 6 slots loaded')).toBeInTheDocument();
    expect(printer('MK3.9').getByText('1 of 5 slots loaded')).toBeInTheDocument();
    expect(
      printer('MK3.9')
        .getAllByRole('listitem')
        .map((item) => within(item).getByRole('button').getAttribute('aria-label')),
    ).toEqual([
      'Slot 1, empty. Load a spool',
      'Slot 2, Galaxy Black, PLA, 720 g left',
      'Slot 3, empty. Load a spool',
      'Slot 4, empty. Load a spool',
      'Slot 5, empty. Load a spool',
    ]);
    expect(printer('CORE One').getByText('Empty')).toBeInTheDocument();
  });

  it('says what is running low, going by the workspace', async () => {
    serveWorkspace({ lowStockThresholdG: 800 });
    await openPage();

    expect(screen.getByText('1 of 6 slots loaded, 1 running low')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Slot 2, Galaxy Black, PLA, 720 g left, low stock' }),
    ).toHaveTextContent('Low');
  });

  it('still shows a slot whose spool it does not know yet', async () => {
    spools = [];
    await openPage();

    expect(screen.getByRole('button', { name: 'Slot 2, loaded' })).toBeInTheDocument();
  });

  it('reads the printers and spools again when the person comes back to the tab', async () => {
    await openPage();
    setSlot('printer-core', 1, 'spool-sakura-pink');
    spools = spools.map((spool) => ({ ...spool, remainingWeightG: 500 }));

    window.dispatchEvent(new Event('visibilitychange'));

    expect(
      await screen.findByRole('button', { name: 'Slot 1, Sakura Pink, PLA, 500 g left' }),
    ).toBeInTheDocument();
  });

  it('shows that it is loading', () => {
    renderWithProviders(<PrintersPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading printers…');
  });

  it('says so when they cannot be loaded, and tries again', async () => {
    server.use(
      http.get(`${API}/printers`, () => new HttpResponse(null, { status: 500 }), { once: true }),
    );
    renderWithProviders(<PrintersPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent("Your printers didn't load.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Printers' })).toBeInTheDocument();
  });

  it('lets someone who may not update filament look, but not change anything', async () => {
    serveWorkspace({
      callerRole: 'member',
      callerFilamentPermissions: { create: false, read: true, update: false, delete: false },
    });
    await openPage();

    expect(
      printer('MK3.9').getByRole('group', { name: 'Slot 2, Galaxy Black, PLA, 720 g left' }),
    ).toBeInTheDocument();
    expect(printer('MK3.9').getByRole('group', { name: 'Slot 1, empty' })).toBeInTheDocument();
    expect(printer('MK3.9').queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /printer/i })).not.toBeInTheDocument();
  });
});

describe('loading a slot', () => {
  it('loads a spool with one tap, and shows it when the panel closes', async () => {
    await openPage();
    const panel = await openSlot('CORE One', 'Slot 1, empty. Load a spool');

    click(/Signal Orange/, panel);

    await panelClosed();
    expect(sent).toEqual([
      {
        method: 'PUT',
        path: '/printers/printer-core/slots/1',
        body: { spoolId: 'spool-signal-orange', expectedSpoolId: null },
      },
    ]);
    expect(
      screen.getByRole('button', { name: 'Slot 1, Signal Orange, PETG, 310 g left' }),
    ).toBeInTheDocument();
  });

  it('groups the spools by how likely each is, and says where each one is', async () => {
    recentSpoolIds = ['deleted-spool', 'spool-sakura-pink'];
    spools = [
      ...mockSpools,
      { ...mockSpools[1], id: 'gone', materialName: 'Used Up', status: 'empty' },
      { ...mockSpools[1], id: 'old', materialName: 'Put Away', status: 'archived' },
      { ...mockSpools[1], id: 'shelf', materialName: 'White', storageLocation: 'Shelf 2' },
    ];
    await openPage();
    const panel = await openSlot('MK3.9', 'Slot 3, empty. Load a spool');

    expect(offered(panel)).toEqual({
      'Used in this slot before': ['Sakura PinkPolymaker PLA880 g'],
      'Not loaded': ['Signal OrangeBambu Lab PETG310 g', 'WhiteBambu Lab PETG · Shelf 2310 g'],
      'In another slot': ['Galaxy BlackPrusament PLA · MK3.9, slot 2720 g'],
    });
  });

  it('tells spools of the same filament apart', async () => {
    const orange = mockSpools[1];
    spools = [
      { ...orange, openedAt: '2026-02-03T00:00:00.000Z', batchLot: '77' },
      { ...orange, id: 'second', materialName: 'signal orange', createdAt: '2025-03-04T12:00:00Z' },
      mockSpools[2],
    ];
    await openPage();
    const panel = await openSlot('CORE One', 'Slot 1, empty. Load a spool');

    expect(offered(panel)['Not loaded']).toEqual([
      'Sakura PinkPolymaker PLA880 g',
      'Signal OrangeBambu Lab PETGOpened Feb 3, 2026, batch 77310 g',
      'signal orangeBambu Lab PETGAdded Mar 4, 2025310 g',
    ]);
  });

  it('narrows the list by search and material', async () => {
    await openPage();
    const panel = await openSlot('CORE One', 'Slot 1, empty. Load a spool');

    click('PETG', panel);
    expect(offered(panel)).toEqual({ 'Not loaded': ['Signal OrangeBambu Lab PETG310 g'] });
    click('PETG', panel);
    fireEvent.change(panel.getByLabelText('Search spools'), { target: { value: 'pla polymaker' } });
    expect(offered(panel)).toEqual({ 'Not loaded': ['Sakura PinkPolymaker PLA880 g'] });
    fireEvent.change(panel.getByLabelText('Search spools'), { target: { value: 'nothing' } });
    expect(panel.getByText('No spools match your search.')).toBeInTheDocument();
  });

  it('asks before taking a spool out of another slot', async () => {
    await openPage();
    const panel = await openSlot('CORE One', 'Slot 1, empty. Load a spool');

    click(/Galaxy Black/, panel);
    const question = within(screen.getByRole('dialog', { name: 'Move Galaxy Black?' }));
    expect(question.getByText(/in MK3.9, slot 2 now.*in CORE One/)).toBeInTheDocument();
    click('Cancel', question);
    expect(sent).toEqual([]);

    click(/Galaxy Black/, panel);
    click('Move it');

    await panelClosed();
    expect(printer('MK3.9').getByText('0 of 5 slots loaded')).toBeInTheDocument();
    expect(printer('CORE One').getByRole('button', { name: /Galaxy Black/ })).toBeInTheDocument();
  });

  it('unloads what is there, or opens it', async () => {
    await openPage();
    const panel = await openSlot('MK3.9', /^Slot 2, Galaxy Black/);
    expect(panel.getByText('Galaxy Black, 720 g')).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Open spool' })).toHaveAttribute(
      'href',
      '/inventory/spool-galaxy-black',
    );

    click('Unload', panel);

    await panelClosed();
    expect(sent).toEqual([
      {
        method: 'DELETE',
        path: '/printers/printer-mmu/slots/2?expectedSpoolId=spool-galaxy-black',
        body: undefined,
      },
    ]);
    expect(printer('MK3.9').getByText('0 of 5 slots loaded')).toBeInTheDocument();
  });

  it('says what is there when someone else changed the slot first', async () => {
    await openPage();
    const panel = await openSlot('MK3.9', /^Slot 2, Galaxy Black/);
    server.use(
      http.put(
        `${MMU}/slots/2`,
        () => {
          setSlot('printer-mmu', 2, 'spool-sakura-pink');
          return refuse(409, 'SLOT_CHANGED', 'This slot was just changed.');
        },
        { once: true },
      ),
    );

    click(/Signal Orange/, panel);
    expect(await panel.findByRole('alert')).toHaveTextContent(
      'This slot was just changed. It has Sakura Pink now.',
    );

    // The next tap is about what they see now.
    click(/Signal Orange/, panel);
    await panelClosed();
    expect(sent).toEqual([
      expect.objectContaining({
        body: { spoolId: 'spool-signal-orange', expectedSpoolId: 'spool-sakura-pink' },
      }),
    ]);
  });

  it('keeps the panel open when it fails, and the slot as it was', async () => {
    server.use(
      http.put(`${MMU}/slots/1`, () => refuse(500, 'INTERNAL_ERROR', 'Failed to load spool')),
    );
    await openPage();
    const panel = await openSlot('MK3.9', /^Slot 1/);

    click(/Signal Orange/, panel);

    expect(await panel.findByRole('alert')).toHaveTextContent('Failed to load spool');
    expect(printer('MK3.9').getByText('1 of 5 slots loaded')).toBeInTheDocument();
  });

  it('points to adding a spool when there is no other to choose', async () => {
    spools = [mockSpools[0]];
    await openPage();
    const panel = await openSlot('MK3.9', /^Slot 2, Galaxy Black/);

    expect(panel.getByText('No other spools')).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Add spool' })).toHaveAttribute('href', '/scan');
  });
});

describe('managing printers', () => {
  it('starts with adding one, for an owner or admin', async () => {
    printers = [];
    renderWithProviders(<PrintersPage />);
    expect(await screen.findByText('No printers yet')).toBeInTheDocument();

    click('Add printer');
    const dialog = within(screen.getByRole('dialog', { name: 'Add printer' }));
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: ' XL ' } });
    const choices = within(dialog.getByRole('radiogroup', { name: 'Spools it holds at once' }));
    expect(choices.getAllByRole('radio').map((choice) => choice.textContent)).toEqual([
      ...['1', '4', '5', '8', 'Other'],
    ]);
    expect(dialog.queryByRole('radio', { name: 'Tool' })).not.toBeInTheDocument();
    fireEvent.click(choices.getByRole('radio', { name: '5' }));
    expect(dialog.queryByLabelText('How many')).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('radio', { name: 'Tool' }));
    expect(dialog.getByText('Filacrypt will say “XL, tool 2”.')).toBeInTheDocument();
    click('Add printer', dialog);

    expect(await screen.findByRole('region', { name: 'XL' })).toHaveTextContent(
      '0 of 5 tools loaded',
    );
    expect(sent).toEqual([
      { method: 'POST', path: '/printers', body: { name: 'XL', slotCount: 5, slotWord: 'tool' } },
    ]);
  });

  it('tells everyone else to ask for one', async () => {
    printers = [];
    serveWorkspace({ callerRole: 'member' });
    renderWithProviders(<PrintersPage />);

    expect(await screen.findByText(/owner or admin of this workspace/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add printer' })).not.toBeInTheDocument();
  });

  it('changes a printer, and shows why it could not', async () => {
    server.use(
      http.patch(MMU, () => refuse(409, 'SLOTS_IN_USE', 'Unload slot 2 before removing it.'), {
        once: true,
      }),
    );
    await openPage();
    click('MK3.9 options');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit printer' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit printer' }));
    expect(dialog.getByRole('radio', { name: '5' })).toBeChecked();
    fireEvent.click(dialog.getByRole('radio', { name: '1' }));
    click('Save changes', dialog);
    expect(await dialog.findByRole('alert')).toHaveTextContent('Unload slot 2');

    fireEvent.click(dialog.getByRole('radio', { name: 'Other' }));
    const count = dialog.getByLabelText('How many');
    expect(count).toBeInvalid();
    fireEvent.change(count, { target: { value: '21' } });
    expect(count).toBeInvalid();
    fireEvent.change(count, { target: { value: '2' } });
    expect(count).toBeValid();
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'MMU' } });
    click('Save changes', dialog);

    expect(await screen.findByRole('region', { name: 'MMU' })).toHaveTextContent(
      '1 of 2 slots loaded',
    );
    click('MMU options');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit printer' }));
    expect(screen.getByRole('radio', { name: 'Other' })).toBeChecked();
    expect(screen.getByLabelText('How many')).toHaveValue(2);
  });

  it('logs a print from the menu', async () => {
    await openPage();
    click('MK3.9 options');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Log a print' }));

    expect(screen.getByRole('dialog', { name: 'Log a print on MK3.9' })).toBeInTheDocument();
  });

  it('puts prints that need a spool at the top', async () => {
    server.use(
      http.get(`${API}/prints/needs-spool`, () =>
        HttpResponse.json({ waiting: mockWaitingPrints }),
      ),
    );
    await openPage();
    await screen.findByText('hinge.stl');

    const names = screen
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-labelledby'));
    expect(document.getElementById(names[0] ?? '')).toHaveTextContent('1 print needs a spool');
  });

  it('asks before removing a printer', async () => {
    await openPage();
    click('MK3.9 options');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove printer' }));
    const question = within(screen.getByRole('dialog', { name: 'Remove MK3.9?' }));
    expect(question.getByText(/spools are unloaded and keep their weight/)).toBeInTheDocument();
    expect(sent).toEqual([]);

    click('Remove printer', question);

    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'MK3.9' })).not.toBeInTheDocument(),
    );
    expect(sent).toEqual([{ method: 'DELETE', path: '/printers/printer-mmu', body: undefined }]);
  });
});

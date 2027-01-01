import { describe, expect, it, beforeEach, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse, delay } from 'msw';
import { refusal } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { FilamentDetail } from './FilamentDetail';
import type { Printer, Spool } from '../../api/types';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import { mockPrinters } from '../../api/mock/printers';
import { mockSpools } from '../../api/mock/spools';
import { mockUsageEvents } from '../../api/mock/usageEvents';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;

beforeEach(() => {
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(API, () => HttpResponse.json({ workspace: mockWorkspace })),
    http.get(`${API}/spools/:id`, ({ params }) => {
      const spool = mockSpools.find((s) => s.id === params.id);
      if (!spool) {
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Spool not found' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ spool });
    }),
    http.get(`${API}/spools/:id/usage`, ({ params }) =>
      HttpResponse.json({
        usageEvents: mockUsageEvents.filter((event) => event.spoolId === params.id),
      }),
    ),
    http.get(`${API}/printers`, () => HttpResponse.json({ printers: mockPrinters })),
    http.get(`${API}/spools`, () => HttpResponse.json({ spools: mockSpools })),
    http.patch(`${API}/spools/:id`, async ({ params, request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      const spool = mockSpools.find((s) => s.id === params.id);
      patchBodies.push(body);
      return HttpResponse.json({ spool: { ...spool, ...body } });
    }),
    http.delete(`${API}/spools/:id`, () => {
      deleteCalled = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

let patchBodies: Record<string, unknown>[] = [];
let deleteCalled = false;

beforeEach(() => {
  patchBodies = [];
  deleteCalled = false;
});

function renderAtSpool(id: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/inventory/${id}`]}>
        <Routes>
          <Route path="/inventory/:id" element={<FilamentDetail />} />
          <Route path="/inventory" element={<div>Inventory Home</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openSpool(id = 'spool-galaxy-black') {
  renderAtSpool(id);
  await screen.findByRole('heading', { level: 1 });
  await screen.findByRole('heading', { name: 'Usage history' });
}

function mockSpool(changes: Partial<Spool>) {
  server.use(
    http.get(`${API}/spools/:id`, () =>
      HttpResponse.json({ spool: { ...mockSpools[0], ...changes } }),
    ),
  );
}

function mockPermissions(permissions: { update: boolean; delete: boolean }) {
  server.use(
    http.get(API, () =>
      HttpResponse.json({
        workspace: {
          ...mockWorkspace,
          callerRole: 'member',
          callerFilamentPermissions: { create: true, read: true, ...permissions },
        },
      }),
    ),
  );
}

const failWith = (message: string) => () =>
  HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message } }, { status: 500 });

/** A real click focuses the button first; fireEvent doesn't. */
function click(name: string) {
  const button = screen.getByRole('button', { name });
  button.focus();
  fireEvent.click(button);
}
const slider = () => screen.getByRole('slider', { name: 'Weight left' });
const slideTo = (grams: number) => fireEvent.change(slider(), { target: { value: String(grams) } });
const editPanel = () => screen.getByRole('dialog', { name: 'Edit spool' });
const type = (label: string, value: string) =>
  fireEvent.change(within(editPanel()).getByLabelText(label), { target: { value } });
const fact = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling;

describe('FilamentDetail', () => {
  it('shows what the spool is, what is left, and how to print with it', async () => {
    await openSpool();

    expect(screen.getByRole('heading', { name: 'Galaxy Black' })).toBeInTheDocument();
    expect(screen.getByText('720 g', { selector: 'span:not(li *)' })).toBeInTheDocument();
    expect(screen.getByText('left of 1000 g (72%)')).toBeInTheDocument();
    expect(fact('Nozzle')).toHaveTextContent('205–225 °C');
    expect(fact('Chamber')).toHaveTextContent('Ambient');
    expect(fact('Dry first')).toHaveTextContent('55 °C, 6 h');
    expect(fact('Length left')).toHaveTextContent('238 m');
  });

  it('leaves out print facts that are not known', async () => {
    mockSpool({ dryingTempC: undefined, dryingTimeMin: undefined, partCoolingFanPct: undefined });
    await openSpool();

    expect(screen.queryByText('Dry first')).not.toBeInTheDocument();
    expect(screen.queryByText('Fan', { selector: 'dt' })).not.toBeInTheDocument();
  });

  it('converts weight, temperature, length, and currency per the user preferences', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({
          user: {
            ...mockUser,
            preferences: {
              ...mockUser.preferences,
              weightUnit: 'kg',
              temperatureUnit: 'F',
              lengthUnit: 'ft',
              currency: 'EUR',
            },
          },
          workspaceIds: ['ws-1'],
        }),
      ),
    );
    await openSpool();

    expect(screen.getByText('0.72 kg')).toBeInTheDocument();
    expect(screen.getByText('left of 1.00 kg (72%)')).toBeInTheDocument();
    expect(fact('Nozzle')).toHaveTextContent('401–437 °F');
    expect(fact('Length left')).toHaveTextContent('782 ft');
    expect(fact('Paid')).toHaveTextContent('€29.99');
    expect(fact('Value left')).toHaveTextContent('€21.59');
    // Diameter is a spec number, not a converted "length" -- always literal mm.
    expect(fact('Diameter')).toHaveTextContent('1.75 mm');
  });

  it('shows the day a date was picked, not the day before', async () => {
    await openSpool();
    expect(fact('Opened')).toHaveTextContent('Nov 20, 2025');
  });

  it('keeps the rest of the NFC tag behind a button', async () => {
    await openSpool();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('E0:04:01:50:8A:3F:2C:11')).not.toBeVisible();

    click('Tag details');

    expect(screen.getByText('E0:04:01:50:8A:3F:2C:11')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Hide details' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  describe('updating the weight', () => {
    it('follows the slider live, saves only the weight, and puts the button back', async () => {
      await openSpool();
      expect(screen.queryByRole('slider')).not.toBeInTheDocument();

      click('Update weight');
      expect(slider()).toHaveValue('720');
      expect(slider()).toHaveFocus();
      expect(screen.getByText('No change yet')).toBeInTheDocument();

      slideTo(500);
      expect(screen.getByText('500 g')).toBeInTheDocument();
      expect(screen.getByText('left of 1000 g (50%)')).toBeInTheDocument();
      expect(screen.getByText('220 g used')).toBeInTheDocument();
      expect(slider()).toHaveAttribute('aria-valuetext', '500 g');

      click('Save weight');

      const button = await screen.findByRole('button', { name: 'Update weight' });
      expect(button).toHaveFocus();
      expect(patchBodies).toEqual([{ remainingWeightG: 500, expectedRemainingWeightG: 720 }]);
      expect(screen.getByText('left of 1000 g (50%)')).toBeInTheDocument();
    });

    it('moves a gram at a time with the buttons, and stops at full', async () => {
      await openSpool();
      click('Update weight');

      click('One gram less');
      click('One gram less');
      expect(screen.getByText('2 g used')).toBeInTheDocument();

      slideTo(999);
      expect(screen.getByText('279 g added back')).toBeInTheDocument();
      click('One gram more');
      expect(slider()).toHaveValue('1000');
      expect(screen.getByRole('button', { name: 'One gram more' })).toBeDisabled();
    });

    it.each([
      ['Cancel', () => click('Cancel')],
      ['Escape', () => fireEvent.keyDown(slider(), { key: 'Escape' })],
    ])('%s puts the weight back without saving', async (_how, leave) => {
      await openSpool();
      click('Update weight');
      slideTo(100);

      leave();

      expect(screen.getByText('left of 1000 g (72%)')).toBeInTheDocument();
      expect(screen.queryByRole('slider')).not.toBeInTheDocument();
      expect(patchBodies).toEqual([]);
    });

    it('saves nothing when the weight has not changed', async () => {
      await openSpool();
      click('Update weight');
      click('Save weight');

      expect(screen.getByRole('button', { name: 'Update weight' })).toBeInTheDocument();
      expect(patchBodies).toEqual([]);
    });

    it('says when a print changed the weight meanwhile, and goes by the new one', async () => {
      await openSpool();
      click('Update weight');
      slideTo(500);
      server.use(
        http.patch(
          `${API}/spools/:id`,
          () =>
            HttpResponse.json(
              { error: { code: 'WEIGHT_CHANGED', message: 'Refused' } },
              { status: 409 },
            ),
          { once: true },
        ),
      );
      mockSpool({ remainingWeightG: 678 });
      click('Save weight');

      expect(await screen.findByText(/weight just changed. It has 678 g now/)).toBeInTheDocument();
      expect(screen.queryByText('Refused')).not.toBeInTheDocument();
      expect(slider()).toHaveValue('500');
      expect(screen.getByText('178 g used')).toBeInTheDocument();

      click('Save weight');
      await screen.findByRole('button', { name: 'Update weight' });
      expect(patchBodies).toEqual([{ remainingWeightG: 500, expectedRemainingWeightG: 678 }]);
    });

    it('says so too when the page finds out by itself', async () => {
      await openSpool();
      click('Update weight');
      mockSpool({ remainingWeightG: 678 });

      fireEvent(document, new Event('visibilitychange', { bubbles: true }));

      expect(await screen.findByText(/It has 678 g now/)).toBeInTheDocument();
    });

    it('goes up to a full spool, even for one with more on it than that', async () => {
      mockSpool({ remainingWeightG: 1200 });
      await openSpool();

      click('Update weight');

      expect(slider()).toHaveValue('1000');
      expect(slider()).toHaveAttribute('max', '1000');
      expect(screen.getByText('200 g used')).toBeInTheDocument();
    });

    it('keeps the slider where it was when saving fails', async () => {
      await openSpool();
      server.use(http.patch(`${API}/spools/:id`, failWith('Could not save the weight')));
      click('Update weight');
      slideTo(500);
      click('Save weight');

      expect(await screen.findByText('Could not save the weight')).toBeInTheDocument();
      expect(slider()).toHaveValue('500');
    });
  });

  describe('usage history', () => {
    it('is loaded again after the weight changes', async () => {
      await openSpool();
      await screen.findByText('42 g');
      server.use(
        http.get(`${API}/spools/:id/usage`, () =>
          HttpResponse.json({
            usageEvents: [
              ...mockUsageEvents,
              {
                ...mockUsageEvents[3],
                id: 'usage-new',
                remainingWeightG: 709,
                usedWeightG: 11,
                occurredAt: new Date().toISOString(),
              },
            ],
          }),
        ),
      );
      click('Update weight');
      slideTo(709);
      click('Save weight');

      const line = (await screen.findByText('11 g')).closest('li');
      expect(line).toHaveTextContent('Today');
    });

    it('fails on its own, leaving the rest of the page usable', async () => {
      server.use(http.get(`${API}/spools/:id/usage`, failWith('Could not load usage')));
      await openSpool();

      expect(await screen.findByText(/history didn't load/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Update weight' })).toBeInTheDocument();
    });
  });

  describe('where it is loaded', () => {
    const place = async () => within(await screen.findByRole('region', { name: 'Loaded in' }));
    let printers: Printer[];
    let sent: unknown[];

    beforeEach(() => {
      printers = mockPrinters;
      sent = [];
      server.use(
        http.get(`${API}/printers`, () => HttpResponse.json({ printers })),
        http.put(`${API}/printers/:id/slots/:slot`, async ({ params, request }) => {
          const { spoolId, expectedSpoolId } = (await request.json()) as Record<string, string>;
          sent.push([params.id, params.slot, spoolId, expectedSpoolId]);
          const loaded = { ...mockPrinters[0].slots[0], slot: Number(params.slot), spoolId };
          printers = mockPrinters.map((printer) => ({
            ...printer,
            slots: printer.id === params.id ? [loaded] : [],
          }));
          return HttpResponse.json({ loaded });
        }),
        http.delete(`${API}/printers/:id/slots/:slot`, ({ params }) => {
          sent.push([params.id, params.slot]);
          printers = mockPrinters.map((printer) => ({ ...printer, slots: [] }));
          return new HttpResponse(null, { status: 204 });
        }),
      );
    });

    it('moves it to another slot', async () => {
      await openSpool();
      expect((await place()).getByText('MK3.9, slot 2')).toBeInTheDocument();

      click('Move');
      const panel = within(screen.getByRole('dialog', { name: 'Load Galaxy Black' }));
      expect(panel.getByRole('button', { name: 'Slot 2 Here now' })).toBeDisabled();
      fireEvent.click(
        within(panel.getByRole('region', { name: 'CORE One' })).getByRole('button', {
          name: 'Slot 1 Empty',
        }),
      );

      expect(await (await place()).findByText('CORE One')).toBeInTheDocument();
      expect(sent).toEqual([['printer-core', '1', 'spool-galaxy-black', null]]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('unloads it', async () => {
      await openSpool();
      await place();

      click('Unload');

      expect(await screen.findByText('Not in a printer')).toBeInTheDocument();
      expect(sent).toEqual([['printer-mmu', '2']]);
    });

    it('loads one that is not in a printer, in place of what is there', async () => {
      await openSpool('spool-sakura-pink');
      expect((await place()).getByText('Not in a printer')).toBeInTheDocument();

      click('Load');
      fireEvent.click(await screen.findByRole('button', { name: 'Slot 2 Galaxy Black' }));

      expect(await screen.findByText('MK3.9, slot 2')).toBeInTheDocument();
      expect(sent).toEqual([['printer-mmu', '2', 'spool-sakura-pink', 'spool-galaxy-black']]);
    });

    it('says what went wrong', async () => {
      server.use(
        http.delete(`${API}/printers/:id/slots/:slot`, failWith('Failed to unload spool')),
        http.put(`${API}/printers/:id/slots/:slot`, failWith('Failed to load spool')),
      );
      await openSpool();
      await place();

      click('Unload');
      expect(await screen.findByText('Failed to unload spool')).toBeInTheDocument();

      click('Move');
      click('Slot 3 Empty');
      expect(await screen.findByText('Failed to load spool')).toBeInTheDocument();
    });

    it('shows where it is without buttons to someone who may not update it', async () => {
      mockPermissions({ update: false, delete: false });
      await openSpool();

      expect((await place()).getByText('MK3.9, slot 2')).toBeInTheDocument();
      expect((await place()).queryByRole('button')).not.toBeInTheDocument();
    });

    it('does not offer to load an empty spool', async () => {
      printers = [mockPrinters[1]];
      mockSpool({ status: 'empty' });
      await openSpool();

      expect((await place()).queryByRole('button')).not.toBeInTheDocument();
    });

    it('is left out of a workspace without printers', async () => {
      printers = [];
      await openSpool();
      await waitFor(() => expect(screen.queryByText('Loaded in')).not.toBeInTheDocument());
    });

    it('says so when the printers cannot be loaded', async () => {
      server.use(http.get(`${API}/printers`, failWith('nope')));
      await openSpool();

      expect(await screen.findByText(/^Your printers didn't load\./)).toBeInTheDocument();
    });
  });

  describe('details', () => {
    it('has a card per subject when everything is filled in', async () => {
      await openSpool();
      for (const name of ['Storage', 'Cost', 'Spool and batch']) {
        expect(screen.getByRole('heading', { name })).toBeInTheDocument();
      }
      expect(screen.queryByText('Not filled in yet')).not.toBeInTheDocument();
    });

    it('offers to fill in what is blank, starting at that field', async () => {
      mockSpool({ vendor: undefined, storageLocation: '' });
      await openSpool();

      expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add location' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add price' })).not.toBeInTheDocument();

      click('Add vendor');

      const vendor = within(editPanel()).getByLabelText('Vendor');
      expect(vendor).toBeVisible();
      expect(vendor).toHaveFocus();
      expect(within(editPanel()).getByLabelText('Location')).not.toBeVisible();
    });
  });

  describe('editing', () => {
    it('unfolds a group, says what is in it, and folds it again', async () => {
      await openSpool();
      click('Edit');
      const storage = within(screen.getByRole('dialog')).getByText('Storage').closest('details')!;
      expect(storage).toHaveProperty('open', false);

      storage.open = true;
      fireEvent(storage, new Event('toggle'));
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Dry box 2' } });
      expect(within(storage).getByText(/Dry box 2/)).toBeInTheDocument();

      storage.open = false;
      fireEvent(storage, new Event('toggle'));
      expect(storage).toHaveProperty('open', false);
    });

    it('does not take a half-typed number for an emptied one', async () => {
      await openSpool();
      click('Edit');
      const nozzle = screen.getByLabelText(/nozzle from/i);
      // Browsers report "2e" as an empty value, with only this to tell them apart.
      Object.defineProperty(nozzle, 'validity', { value: { badInput: true } });
      fireEvent.change(nozzle, { target: { value: '' } });

      click('Save changes');

      expect(screen.getByText('Enter a number.')).toBeInTheDocument();
      expect(nozzle).toHaveFocus();
      expect(patchBodies).toEqual([]);
    });

    it('saves only the changed fields and shows them', async () => {
      await openSpool();
      click('Edit');
      expect(within(editPanel()).getByLabelText('Brand')).toHaveValue('Prusament');
      expect(within(editPanel()).getByLabelText('Price')).toHaveValue(29.99);

      type('Brand', 'New Brand');
      type('Location', 'Shelf 2');
      type('Vendor', '');
      type('Color hex code', '#ff0000');
      click('Save changes');

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(patchBodies).toEqual([
        { brand: 'New Brand', storageLocation: 'Shelf 2', vendor: null, colorHex: '#ff0000' },
      ]);
      expect(screen.getByText('New Brand')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus();
    });

    it('closes without a request when nothing changed', async () => {
      await openSpool();
      click('Edit');
      click('Save changes');

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(patchBodies).toEqual([]);
    });

    it('explains what is wrong, unfolding the group it is in', async () => {
      await openSpool();
      click('Edit');
      type('Full weight', '100');
      expect(within(editPanel()).getByLabelText('Full weight')).not.toBeVisible();
      click('Save changes');

      const field = within(editPanel()).getByLabelText('Full weight');
      expect(field).toBeVisible();
      expect(field).toBeInvalid();
      expect(field).toHaveFocus();
      expect(screen.getByText('There are still 720 g left on it.')).toBeInTheDocument();
      expect(patchBodies).toEqual([]);
    });

    it('takes a range error away when either end is fixed', async () => {
      await openSpool();
      click('Edit');
      type('Nozzle from', '300');
      click('Save changes');
      expect(within(editPanel()).getByLabelText('Nozzle to')).toBeInvalid();

      type('Nozzle from', '200');
      expect(within(editPanel()).getByLabelText('Nozzle to')).toBeValid();
    });

    it('a tap outside closes it, unless something was typed', async () => {
      await openSpool();
      click('Edit');
      type('Brand', 'Half-typed');
      fireEvent.click(editPanel());
      expect(editPanel()).toBeInTheDocument();

      type('Brand', 'Prusament');
      fireEvent.click(editPanel());
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('Cancel throws the edits away', async () => {
      await openSpool();
      click('Edit');
      type('Brand', 'Discarded Brand');
      click('Cancel');

      expect(patchBodies).toEqual([]);
      expect(screen.getByText('Prusament')).toBeInTheDocument();
    });

    it('shows why saving failed and keeps what was typed', async () => {
      await openSpool();
      server.use(http.patch(`${API}/spools/:id`, failWith('Could not save changes')));
      click('Edit');
      type('Brand', 'New Brand');
      click('Save changes');

      expect(await screen.findByText('Could not save changes')).toBeInTheDocument();
      expect(within(editPanel()).getByLabelText('Brand')).toHaveValue('New Brand');
    });
  });

  describe('an edit the API refuses', () => {
    const refuse = (...fields: Parameters<typeof refusal>) =>
      server.use(http.patch(`${API}/spools/:id`, () => refusal(...fields)));

    it('is explained beside the field, with its group opened', async () => {
      await openSpool();
      refuse({ field: 'vendor', message: 'can be at most 80 characters' });
      click('Edit');
      type('Brand', 'New Brand');
      click('Save changes');

      const vendor = within(editPanel()).getByLabelText('Vendor');
      await waitFor(() => expect(vendor).toHaveFocus());
      expect(vendor).toHaveAccessibleDescription('Can be at most 80 characters.');
      expect(vendor).toBeVisible();
      expect(within(editPanel()).queryByText('Refused')).not.toBeInTheDocument();
    });

    it('is explained at the bottom when the panel has no such field', async () => {
      await openSpool();
      refuse({ field: 'remainingWeightG', message: "can't be more than the full weight" });
      click('Edit');
      type('Brand', 'New Brand');
      click('Save changes');

      expect(await within(editPanel()).findByText('Refused')).toBeInTheDocument();
    });
  });

  describe('deleting', () => {
    const confirmation = () => screen.getByRole('dialog', { name: 'Delete this spool?' });

    async function askToDelete() {
      await openSpool();
      click('Spool options');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete spool' }));
    }

    it('asks first, and is not dismissed by a click outside', async () => {
      await askToDelete();
      // The <dialog> element itself receives clicks on its backdrop.
      fireEvent.click(confirmation());
      expect(confirmation()).toBeInTheDocument();
      expect(deleteCalled).toBe(false);
    });

    it('Escape cancels it', async () => {
      await askToDelete();
      // Escape reaches a <dialog> as a cancelable `cancel` event.
      fireEvent(confirmation(), new Event('cancel', { cancelable: true }));

      expect(screen.queryByText('Delete this spool?')).not.toBeInTheDocument();
      expect(deleteCalled).toBe(false);
    });

    it('deletes the spool and goes back to the inventory', async () => {
      await askToDelete();
      click('Delete');

      expect(await screen.findByText('Inventory Home')).toBeInTheDocument();
      expect(deleteCalled).toBe(true);
    });

    it('shows an error message if it fails', async () => {
      await askToDelete();
      server.use(http.delete(`${API}/spools/:id`, failWith('Could not delete spool')));
      click('Delete');

      expect(await screen.findByText('Could not delete spool')).toBeInTheDocument();
    });
  });

  describe('permissions', () => {
    it('offers no way to change a spool to someone who may only look', async () => {
      mockPermissions({ update: false, delete: false });
      mockSpool({ vendor: undefined });
      await openSpool();

      for (const name of ['Edit', 'Update weight', 'Spool options', 'Add vendor']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
    });

    it('offers no menu to someone who may only update', async () => {
      mockPermissions({ update: true, delete: false });
      await openSpool();

      expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Spool options' })).not.toBeInTheDocument();
    });

    it('offers the menu to someone who may delete but not edit', async () => {
      mockPermissions({ update: false, delete: true });
      await openSpool();

      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
      click('Spool options');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete spool' }));
      expect(screen.getByRole('dialog', { name: 'Delete this spool?' })).toBeInTheDocument();
    });
  });

  it('shows an error message, not a "not found" state, when the spool fetch fails', async () => {
    server.use(http.get(`${API}/spools/:id`, failWith('Could not load spool')));
    renderAtSpool('spool-galaxy-black');

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText('Spool not found')).not.toBeInTheDocument();
  });

  it('shows a not-found state for an unknown spool id', async () => {
    renderAtSpool('does-not-exist');
    expect(await screen.findByText('Spool not found')).toBeInTheDocument();
  });

  it('shows the header while spool data is still loading', async () => {
    server.use(
      http.get(`${API}/spools/:id`, async () => {
        await delay('infinite');
        return HttpResponse.json({ spool: mockSpools[0] });
      }),
    );
    renderAtSpool('spool-galaxy-black');

    expect(await screen.findByText('Filacrypt')).toBeInTheDocument();
    expect(screen.getByText('Loading spool…')).toBeInTheDocument();
  });

  it('says when the NFC tag needs attention, or has not been scanned', async () => {
    mockSpool({ tag: { uid: 'E0:04', standard: 'NFC', writeProtection: 'no', healthy: false } });
    await openSpool();

    expect(screen.getByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByText('Not scanned yet')).toBeInTheDocument();
  });

  it('shows the one nozzle temperature it knows, rather than half a range', async () => {
    mockSpool({ minNozzleTempC: undefined, maxNozzleTempC: 230 });
    await openSpool();

    expect(screen.getByText('230 °C')).toBeInTheDocument();
  });

  it('has the same actions on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 640px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await openSpool();
    expect(screen.getByRole('banner')).not.toContainElement(
      screen.getByRole('button', { name: 'Edit' }),
    );

    click('Edit');

    expect(screen.getByRole('dialog', { name: 'Edit spool' })).toBeInTheDocument();
  });
});

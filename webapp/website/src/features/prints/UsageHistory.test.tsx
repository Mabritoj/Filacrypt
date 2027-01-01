import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { mockPrinters } from '../../api/mock/printers';
import { mockPrintEvent } from '../../api/mock/prints';
import { mockSpools } from '../../api/mock/spools';
import { mockUsageEvents } from '../../api/mock/usageEvents';
import { mockUser } from '../../api/mock/user';
import type { UsageEvent } from '../../api/types';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { UsageHistory } from './UsageHistory';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
const [spool, other] = mockSpools;

let events: UsageEvent[];
let assigned: unknown[];

beforeEach(() => {
  events = mockUsageEvents;
  assigned = [];
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(`${API}/spools/:id/usage`, () => HttpResponse.json({ usageEvents: events })),
    http.get(`${API}/spools`, () => HttpResponse.json({ spools: mockSpools })),
    http.get(`${API}/printers`, () => HttpResponse.json({ printers: mockPrinters })),
    http.put(`${API}/prints/:printId/slots/:slot/spool`, async ({ params, request }) => {
      assigned.push([params.printId, params.slot, await request.json()]);
      events = mockUsageEvents;
      return HttpResponse.json({ print: {} });
    }),
  );
});

const print = (id: number, changes: Partial<UsageEvent> = {}): UsageEvent => ({
  ...mockPrintEvent,
  id: `print-${id}:2`,
  printId: `print-${id}`,
  ...changes,
});

async function openHistory(canUpdate = true) {
  renderWithProviders(<UsageHistory workspaceId="ws-1" spool={spool} canUpdate={canUpdate} />);
  await screen.findByText('Added');
}
const rows = () => screen.getAllByRole('listitem').map((item) => item.textContent);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('UsageHistory', () => {
  it('lists weights set by hand and the day it was added, newest first', async () => {
    await openHistory();

    expect(rows()).toEqual([
      expect.stringMatching(/^Jul 4.*Weight updatedBy hand42 g720 g left$/),
      expect.stringMatching(/^Jul 2.*Weight updatedAdded back by hand\+62 g762 g left$/),
      expect.stringMatching(/^Jun 28.*Weight updatedBy hand300 g700 g left$/),
      expect.stringMatching(/^Nov 20, 2025Added1000 g left$/),
    ]);
    expect(screen.getByText('280 g used')).toBeInTheDocument();
  });

  it('lists a print with where, how long, what it used and what was left', async () => {
    events = [...events, mockPrintEvent];
    await openHistory();

    expect(rows()[0]).toMatch(/^Jul 5.*bracket\.stlMK3\.9, slot 2 · 2h\s10m42 g678 g left$/);
    expect(screen.getByText('322 g used, 1 print')).toBeInTheDocument();
  });

  it('says which connection reported it', async () => {
    events = [print(1, { connectionName: 'Prusa Connect' })];
    await openHistory();

    expect(screen.getByText(/2h\s10m · via Prusa Connect/)).toBeInTheDocument();
  });

  it('leaves out the slot of a printer with one, and a duration nobody knows', async () => {
    events = [print(1, { slotWord: undefined, durationMin: undefined, usedWeightG: 0.2 })];
    await openHistory();

    expect(rows()[0]).toMatch(/bracket\.stlMK3\.9<1 g678 g left$/);
  });

  it.each([
    ['failed', 'Failed'],
    ['cancelled', 'Cancelled'],
    ['unknown', 'Outcome unknown'],
  ] as const)('says when a print %s', async (outcome, label) => {
    events = [print(1, { outcome })];
    await openHistory();

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('folds cancelled prints in a row into one line that opens', async () => {
    const cancelled = { outcome: 'cancelled', usedWeightG: 4 } as const;
    events = [
      ...mockUsageEvents,
      print(1, { ...cancelled, remainingWeightG: 716 }),
      print(2, { ...cancelled, remainingWeightG: 712 }),
      print(3, { ...cancelled, remainingWeightG: 708 }),
      print(4),
      print(5, cancelled),
    ];
    await openHistory();

    expect(rows()).toHaveLength(7);
    expect(rows()[0]).toContain('Cancelled');
    expect(rows()[2]).toMatch(/3 cancelled prints12 g708 g left$/);

    click('Show 3 cancelled prints');

    const list = within(screen.getByRole('list', { name: '3 cancelled prints' }));
    expect(list.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Cancelled4 g708 g left$/),
      expect.stringMatching(/Cancelled4 g712 g left$/),
      expect.stringMatching(/Cancelled4 g716 g left$/),
    ]);
    expect(screen.getByText(/, 5 prints$/)).toBeInTheDocument();

    click('Hide 3 cancelled prints');
    expect(screen.queryByRole('list', { name: '3 cancelled prints' })).not.toBeInTheDocument();
  });

  it('keeps a cancelled print that needs a look out of the fold', async () => {
    events = [
      print(1, { outcome: 'cancelled' }),
      print(2, { outcome: 'cancelled', flags: ['spool_changed'] }),
      print(3, { outcome: 'cancelled', flags: ['already_weighed'] }),
    ];
    await openHistory();

    expect(screen.getAllByText('bracket.stl')).toHaveLength(3);
    expect(screen.getByText(/spool was changed during this print/)).toBeInTheDocument();
  });

  it('says what to check about a print', async () => {
    events = [print(1, { flags: ['other_material', 'ran_out'], reportedMaterial: 'PETG' })];
    await openHistory();

    expect(screen.getByText(/The printer reported PETG\./)).toBeInTheDocument();
    expect(screen.getByText(/used more than this spool had left/)).toBeInTheDocument();
  });

  it('moves a print to another spool', async () => {
    events = [...events, mockPrintEvent];
    await openHistory();
    click('bracket.stl options');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to another spool' }));
    const panel = within(screen.getByRole('dialog', { name: 'Move to another spool' }));

    fireEvent.click(await panel.findByRole('button', { name: new RegExp(other.materialName) }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(assigned).toEqual([
      ['print-bracket', '2', { spoolId: other.id, fromSpoolId: spool.id }],
    ]);
    expect(screen.queryByText('bracket.stl')).not.toBeInTheDocument();
  });

  it('moves part of it, and nothing for an amount that makes no sense', async () => {
    events = [...events, mockPrintEvent];
    await openHistory();
    click('bracket.stl options');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to another spool' }));
    const panel = within(screen.getByRole('dialog'));
    const choice = await panel.findByRole('button', { name: new RegExp(other.materialName) });
    const amount = panel.getByLabelText('How much to move');

    fireEvent.change(amount, { target: { value: '43' } });
    expect(panel.getByText('Fill in more than 0 and at most 42 g.')).toBeInTheDocument();
    fireEvent.click(choice);
    fireEvent.change(amount, { target: { value: '12.5' } });
    fireEvent.click(choice);

    await waitFor(() => expect(assigned).toHaveLength(1));
    expect(assigned).toEqual([
      ['print-bracket', '2', { spoolId: other.id, fromSpoolId: spool.id, keepWeightG: 29.5 }],
    ]);
  });

  it('offers no moving to someone who may not change filament', async () => {
    events = [...events, mockPrintEvent];
    await openHistory(false);

    expect(screen.getByText('bracket.stl')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'bracket.stl options' })).not.toBeInTheDocument();
  });

  it('starts with the day it was added for a spool from before there was a history', async () => {
    events = [];
    await openHistory();

    expect(rows()).toEqual([expect.stringMatching(/Added$/)]);
    expect(screen.getByText('Prints and new weights are added here.')).toBeInTheDocument();
  });

  it('says that it loads, and when it did not', async () => {
    server.use(http.get(`${API}/spools/:id/usage`, () => new HttpResponse(null, { status: 500 })));
    renderWithProviders(<UsageHistory workspaceId="ws-1" spool={spool} canUpdate />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the history…');
    expect(await screen.findByRole('alert')).toHaveTextContent("didn't load");
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('is read again when the person comes back to the tab', async () => {
    await openHistory();
    events = [...events, mockPrintEvent];

    fireEvent(document, new Event('visibilitychange', { bubbles: true }));

    expect(await screen.findByText('bracket.stl')).toBeInTheDocument();
  });

  it('comes into view when a notification links to it, once it has loaded', async () => {
    const scrolledWith: number[] = [];
    // jsdom has no layout, and so no scrollIntoView.
    Element.prototype.scrollIntoView = () =>
      void scrolledWith.push(screen.queryAllByRole('listitem').length);
    const at = (entry: string) => (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter key={entry} initialEntries={[entry]}>
          <UsageHistory workspaceId="ws-1" spool={spool} canUpdate />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const { rerender } = render(at('/inventory/spool'));
    await screen.findByText('Added');
    expect(scrolledWith).toEqual([]);

    rerender(at('/inventory/spool#history'));
    await screen.findByText('Added');
    expect(scrolledWith).toEqual([rows().length]);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
});

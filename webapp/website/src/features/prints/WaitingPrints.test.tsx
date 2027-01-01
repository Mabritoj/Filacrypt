import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { mockPrinters } from '../../api/mock/printers';
import { mockWaitingPrints } from '../../api/mock/prints';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import type { WaitingPart } from '../../api/types';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { WaitingPrints } from './WaitingPrints';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
const [black, other] = mockSpools;
const [hinge] = mockWaitingPrints;

let waiting: WaitingPart[];
let assigned: unknown[];

beforeEach(() => {
  waiting = mockWaitingPrints;
  assigned = [];
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(`${API}/prints/needs-spool`, () => HttpResponse.json({ waiting })),
    http.get(`${API}/spools`, () => HttpResponse.json({ spools: mockSpools })),
    http.get(`${API}/printers`, () => HttpResponse.json({ printers: mockPrinters })),
    http.put(`${API}/prints/:printId/slots/:slot/spool`, async ({ params, request }) => {
      assigned.push([params.printId, params.slot, await request.json()]);
      waiting = [];
      return HttpResponse.json({ print: {} });
    }),
  );
});

const show = (canUpdate = true) =>
  renderWithProviders(<WaitingPrints workspaceId="ws-1" canUpdate={canUpdate} />);
const chooseFor = async (place: string) =>
  fireEvent.click(
    await screen.findByRole('button', { name: `Choose spool for hinge.stl, ${place}` }),
  );

describe('WaitingPrints', () => {
  it('lists each print with where it ran, what it used and when it ended', async () => {
    show();

    expect(await screen.findByRole('region', { name: '1 print needs a spool' })).toBeVisible();
    expect(screen.getByRole('listitem')).toHaveTextContent(
      /hinge\.stlMK3\.9, slot 3 · 42 g PETG · Jul 5.*, \d+:00 [AP]M/,
    );
  });

  it('counts prints, not slots', async () => {
    waiting = [hinge, { ...hinge, slot: 4 }, { ...hinge, printId: 'print-2' }];
    show();

    expect(await screen.findByText('2 prints need a spool')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('suggests the spool that is in the slot now, saves the choice and clears the print', async () => {
    waiting = [{ ...hinge, slot: 2 }];
    show();
    await chooseFor('MK3.9, slot 2');

    const panel = within(screen.getByRole('dialog', { name: 'Choose spool' }));
    const suggested = await panel.findByRole('region', { name: 'In MK3.9, slot 2 now' });
    fireEvent.click(
      within(suggested).getByRole('button', { name: new RegExp(black.materialName) }),
    );

    await waitFor(() => expect(screen.queryByText(/needs a spool/)).not.toBeInTheDocument());
    expect(assigned).toEqual([['print-hinge', '2', { spoolId: black.id }]]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('also offers a spool that has run out since', async () => {
    server.use(
      http.get(`${API}/spools`, () =>
        HttpResponse.json({ spools: [black, { ...other, status: 'empty', remainingWeightG: 0 }] }),
      ),
    );
    show();
    await chooseFor('MK3.9, slot 3');

    expect(
      await screen.findByRole('button', { name: new RegExp(other.materialName) }),
    ).toBeEnabled();
  });

  it('says when someone else chose first', async () => {
    server.use(
      http.put(`${API}/prints/:printId/slots/:slot/spool`, () =>
        HttpResponse.json(
          { error: { code: 'PRINT_CHANGED', message: 'This print was just changed.' } },
          { status: 409 },
        ),
      ),
    );
    show();
    await chooseFor('MK3.9, slot 3');
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(other.materialName) }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This print was just changed.');
  });

  it('only shows them to someone who may not change filament', async () => {
    show(false);

    expect(await screen.findByText('hinge.stl')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says when it could not check', async () => {
    server.use(
      http.get(`${API}/prints/needs-spool`, () => new HttpResponse(null, { status: 500 })),
    );
    show();

    expect(
      await screen.findByText(/^The prints that need a spool didn't load\./),
    ).toBeInTheDocument();
  });
});

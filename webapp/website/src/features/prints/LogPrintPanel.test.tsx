import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { mockPrinters } from '../../api/mock/printers';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import type { NewPrint, Printer } from '../../api/types';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { LogPrintPanel } from './LogPrintPanel';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
const [mmu, core] = mockPrinters;
const [black, other] = mockSpools;
const twoLoaded: Printer = {
  ...mmu,
  slots: [...mmu.slots, { ...mmu.slots[0], slot: 4, spoolId: other.id }],
};

let sent: NewPrint[];

beforeEach(() => {
  sent = [];
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.post(`${API}/prints`, async ({ request }) => {
      sent.push((await request.json()) as NewPrint);
      return HttpResponse.json({ print: {} }, { status: 201 });
    }),
  );
});

function open(printer: Printer) {
  const onClose = vi.fn();
  renderWithProviders(
    <LogPrintPanel
      workspaceId="ws-1"
      printer={printer}
      spoolsById={new Map(mockSpools.map((spool) => [spool.id, spool]))}
      onClose={onClose}
    />,
  );
  return onClose;
}
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Log print' }));

describe('LogPrintPanel', () => {
  it('has the loaded spools filled in, and records only the ones that were used', async () => {
    const onClose = open(twoLoaded);
    expect(screen.getByLabelText(`${black.materialName} used, slot 2`)).toHaveValue(null);
    fill('What was printed', ' bracket.stl ');
    fireEvent.click(screen.getByRole('radio', { name: 'Failed' }));
    fill(`${other.materialName} used, slot 4`, '12.5');
    save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent).toEqual([
      {
        printId: expect.stringMatching(/^[0-9a-f]{32}$/),
        printerId: mmu.id,
        name: 'bracket.stl',
        outcome: 'failed',
        endedAt: expect.any(String),
        used: [{ slot: 4, spoolId: other.id, grams: 12.5 }],
      },
    ]);
  });

  it('asks for an amount when there is none', () => {
    open(twoLoaded);
    fill('What was printed', 'bracket.stl');
    save();

    expect(screen.getByRole('alert')).toHaveTextContent('at least one spool');
    expect(sent).toEqual([]);
  });

  it('sends the same print again after a failure, so it never counts twice', async () => {
    server.use(
      http.post(`${API}/prints`, async ({ request }) => {
        sent.push((await request.json()) as NewPrint);
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Failed to record print' } },
          { status: 500 },
        );
      }),
    );
    const onClose = open(twoLoaded);
    fill('What was printed', 'bracket.stl');
    fill(`${black.materialName} used, slot 2`, '5');
    save();
    expect(await screen.findByText('Failed to record print')).toBeInTheDocument();
    save();
    await waitFor(() => expect(sent).toHaveLength(2));

    expect(sent[1].printId).toBe(sent[0].printId);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks to load a spool first when there is none', () => {
    open(core);

    expect(screen.getByText('Nothing is loaded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log print' })).not.toBeInTheDocument();
  });
});

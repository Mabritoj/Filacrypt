import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { mockConnections } from '../../api/mock/connections';
import { mockPrinters } from '../../api/mock/printers';
import type { Connection } from '../../api/types';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { ConnectionsSection } from './ConnectionsSection';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
const [prusa] = mockConnections;
const KEY = 'filacrypt_connection-2_abc';

let connections: Connection[];
let sent: { method: string; body?: unknown }[];

beforeEach(() => {
  connections = mockConnections;
  sent = [];
  server.use(
    http.get(`${API}/connections`, () => HttpResponse.json({ connections })),
    http.get(`${API}/printers`, () => HttpResponse.json({ printers: mockPrinters })),
    http.post(`${API}/connections`, async ({ request }) => {
      const body = (await request.json()) as { name: string };
      sent.push({ method: 'POST', body });
      const connection = {
        ...prusa,
        id: 'connection-2',
        ...body,
        lastUsedAt: undefined,
        printers: [],
      };
      connections = [...connections, connection];
      return HttpResponse.json({ connection, key: KEY }, { status: 201 });
    }),
    http.patch(`${API}/connections/connection-1`, async ({ request }) => {
      sent.push({ method: 'PATCH', body: await request.json() });
      return HttpResponse.json({ connection: prusa });
    }),
    http.delete(`${API}/connections/connection-1`, () => {
      sent.push({ method: 'DELETE' });
      connections = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = () => renderWithProviders(<ConnectionsSection workspaceId="ws-1" />);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('ConnectionsSection', () => {
  it('lists connections with when they were last used and what their printers are', async () => {
    show();

    expect(await screen.findByRole('heading', { name: 'Prusa Connect' })).toBeInTheDocument();
    expect(screen.getByText(/^Last used .* ago$/)).toBeInTheDocument();
    expect(screen.getByLabelText('Printer for Shed MK3.9')).toHaveDisplayValue('MK3.9');
    expect(screen.getByLabelText('Printer for CORE One')).toHaveDisplayValue('Choose a printer');
    expect(screen.getByText(/Until then, its prints need a spool/)).toBeInTheDocument();
  });

  it('matches a printer at once, and offers none that is taken', async () => {
    show();
    const select = await screen.findByLabelText('Printer for CORE One');
    expect(within(select).getByRole('option', { name: 'MK3.9' })).toBeDisabled();

    fireEvent.change(select, { target: { value: 'printer-core' } });

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ printers: [{ id: 'theirs-core', printerId: 'printer-core' }] });
  });

  it.each(['connections', 'printers'])(
    'says that it loads, and when the %s did not',
    async (what) => {
      server.use(http.get(`${API}/${what}`, () => new HttpResponse(null, { status: 500 })));
      show();
      expect(screen.getByRole('status')).toHaveTextContent('Loading connections…');
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    },
  );

  it('leaves a printer out, and says why it could not', async () => {
    server.use(
      http.patch(`${API}/connections/connection-1`, async ({ request }) => {
        sent.push({ method: 'PATCH', body: await request.json() });
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Failed to update connection' } },
          { status: 500 },
        );
      }),
    );
    show();
    fireEvent.change(await screen.findByLabelText('Printer for Shed MK3.9'), {
      target: { value: 'left_out' },
    });

    expect(await screen.findByText('Failed to update connection')).toBeInTheDocument();
    expect(sent[0].body).toEqual({ printers: [{ id: 'theirs-mk39', printerId: null }] });
    expect(screen.getByLabelText('Printer for Shed MK3.9')).toHaveDisplayValue('MK3.9');
  });

  it('shows the code of a new connection once, to copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    show();
    await screen.findByRole('heading', { name: 'Prusa Connect' });
    click('Add connection');
    const dialog = within(screen.getByRole('dialog', { name: 'Add connection' }));
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: ' Garage ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add connection' }));

    const code = await screen.findByLabelText('Connection code');
    expect(sent).toEqual([{ method: 'POST', body: { name: 'Garage' } }]);
    const { value } = code as HTMLInputElement;
    expect(value).toMatch(/^[\w-]+$/);
    expect(JSON.parse(atob(value.replace(/-/g, '+').replace(/_/g, '/')))).toEqual({
      api: import.meta.env.VITE_API_URL,
      workspaceId: 'ws-1',
      key: KEY,
    });
    expect(screen.getByText(/isn't shown again/)).toBeInTheDocument();

    click('Copy');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(value);

    click('Done');
    expect(screen.queryByDisplayValue(value)).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Garage' })).toBeInTheDocument();
    expect(screen.getByText('Not used yet')).toBeInTheDocument();
    expect(screen.getByText(/show up here once it has reported them/)).toBeInTheDocument();
  });

  it('selects the code when the browser will not copy it', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    show();
    await screen.findByRole('heading', { name: 'Prusa Connect' });
    click('Add connection');
    fireEvent.submit(screen.getByLabelText('Name'));
    const code = await screen.findByLabelText('Connection code');

    click('Copy');

    expect(await screen.findByText(/Copy the selected code/)).toBeInTheDocument();
    expect(code).toHaveFocus();
  });

  it('asks before disconnecting', async () => {
    show();
    await screen.findByRole('heading', { name: 'Prusa Connect' });
    click('Disconnect Prusa Connect');
    const question = within(screen.getByRole('dialog', { name: 'Disconnect Prusa Connect?' }));
    expect(sent).toEqual([]);

    fireEvent.click(question.getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(screen.queryByText('Prusa Connect')).not.toBeInTheDocument());
    expect(sent).toEqual([{ method: 'DELETE' }]);
  });
});

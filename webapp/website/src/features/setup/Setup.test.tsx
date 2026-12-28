import { describe, expect, it } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server';
import { refusal, renderWithProviders } from '../../test/helpers';
import { Setup } from './Setup';
import { mockUser } from '../../api/mock/user';

describe('Setup', () => {
  it('renders the name and username fields', () => {
    renderWithProviders(<Setup />);

    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toBeInTheDocument();
  });

  it('submits the form and calls POST /user/setup with the entered values', async () => {
    let receivedBody: unknown = null;
    server.use(
      http.post(`${import.meta.env.VITE_API_URL}/user/setup`, async ({ request }) => {
        receivedBody = await request.json();
        return HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }, { status: 201 });
      }),
    );

    renderWithProviders(<Setup />);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Jonathan Mabrito' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'jmabrito' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() =>
      expect(receivedBody).toEqual({ name: 'Jonathan Mabrito', username: 'jmabrito' }),
    );
  });

  const fill = (name: string, username: string) => {
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  };

  it('says what a username can be, and sends none that breaks it', () => {
    // Any request would fail the test: none is expected.
    renderWithProviders(<Setup />);
    const username = screen.getByLabelText<HTMLInputElement>('Username');
    expect(username).toHaveAccessibleDescription(/^3 to 30 letters, numbers, dots/);

    fill('Jonathan', 'two words');

    expect(username.validity.patternMismatch).toBe(true);
  });

  it('shows what the backend refuses beside each field, until it is changed', async () => {
    const fields = [
      { field: 'name', message: 'can be at most 80 characters' },
      { field: 'username', message: 'must be at least 3 characters' },
    ];
    server.use(http.post(`${import.meta.env.VITE_API_URL}/user/setup`, () => refusal(...fields)));
    renderWithProviders(<Setup />);

    fill('Jonathan', 'jon');

    const name = screen.getByLabelText('Name');
    await waitFor(() => expect(name).toHaveAccessibleDescription('Can be at most 80 characters.'));
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(
      'Must be at least 3 characters.',
    );
    expect(screen.queryByText('Refused')).not.toBeInTheDocument();

    fireEvent.change(name, { target: { value: 'Jon' } });
    await waitFor(() => expect(name).not.toHaveAccessibleDescription());
  });

  it('shows any other failure', async () => {
    server.use(
      http.post(`${import.meta.env.VITE_API_URL}/user/setup`, () =>
        HttpResponse.json({ error: { message: 'Something broke' } }, { status: 500 }),
      ),
    );
    renderWithProviders(<Setup />);

    fill('Jonathan', 'jon');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something broke');
  });

  it('says beside the username that it is taken', async () => {
    server.use(
      http.post(`${import.meta.env.VITE_API_URL}/user/setup`, () =>
        HttpResponse.json(
          { error: { code: 'USERNAME_TAKEN', message: 'Username is already taken' } },
          { status: 409 },
        ),
      ),
    );

    renderWithProviders(<Setup />);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Jonathan' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'taken' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(
        'Username is already taken',
      ),
    );
  });
});

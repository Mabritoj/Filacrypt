import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fetchAuthSession } from 'aws-amplify/auth';
import { renderWithProviders } from '../test/helpers';
import { NotFound } from './NotFound';

describe('NotFound', () => {
  // For someone signed in, see App.test.tsx, which has all the data behind the bar.
  it('sends anyone else to the landing page', async () => {
    vi.mocked(fetchAuthSession).mockResolvedValue({ tokens: undefined } as never);
    renderWithProviders(<NotFound />);
    expect(await screen.findByRole('link', { name: 'Back to Filacrypt' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });
});

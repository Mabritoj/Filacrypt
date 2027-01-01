import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test/helpers';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

describe('EmptyState', () => {
  it('renders the picture, title, body and action', () => {
    const { container } = renderWithProviders(
      <EmptyState
        picture="notFound"
        title="This page wandered off"
        titleAs="h1"
        action={<Button to="/">Back to Filacrypt</Button>}
      >
        Check back later.
      </EmptyState>,
    );

    expect(container.querySelector('img')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'This page wandered off' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Check back later.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Filacrypt' })).toHaveAttribute('href', '/');
  });

  it('uses an h2 by default', () => {
    renderWithProviders(<EmptyState title="Spool not found" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Spool not found' })).toBeInTheDocument();
  });
});

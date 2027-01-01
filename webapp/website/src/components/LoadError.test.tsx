import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../test/helpers';
import { Button } from './Button';
import { LoadError } from './LoadError';

describe('LoadError', () => {
  it('says what is missing, and tries again', () => {
    const onRetry = vi.fn();
    renderWithProviders(<LoadError message="Your inventory didn't load." onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent("Your inventory didn't load.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('can offer a way out', () => {
    renderWithProviders(
      <LoadError
        message="This spool didn't load."
        onRetry={vi.fn()}
        action={<Button to="/inventory">Back to inventory</Button>}
      />,
    );
    expect(screen.getByRole('link', { name: 'Back to inventory' })).toBeInTheDocument();
  });
});

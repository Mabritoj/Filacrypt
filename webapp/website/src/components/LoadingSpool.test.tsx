import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LoadingSpool } from './LoadingSpool';
import spinStyles from './spoolSpin.module.css';

describe('LoadingSpool', () => {
  it('renders the given message', () => {
    render(<LoadingSpool message="Loading spool…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading spool…');
  });

  it.each(['sm', 'lg'] as const)('spins at size %s', (size) => {
    const { container } = render(<LoadingSpool message="Loading spool…" size={size} />);
    expect(container.querySelector('svg')).toHaveClass(spinStyles.spin);
  });
});

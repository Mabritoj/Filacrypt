import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Stat } from './Stat';

describe('Stat', () => {
  it('renders the label and value', () => {
    render(<Stat label="Brands" value={3} />);
    expect(screen.getByText('Brands')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('puts the label before the value', () => {
    const { container } = render(<Stat label="Weight" value="720 g" />);
    expect(container.firstElementChild?.firstElementChild).toHaveTextContent('Weight');
  });
});

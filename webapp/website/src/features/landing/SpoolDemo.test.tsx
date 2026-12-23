import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SAMPLE_FILAMENTS } from './sampleFilaments';
import { SpoolDemo } from './SpoolDemo';

function Harness() {
  const [filament, setFilament] = useState(SAMPLE_FILAMENTS[0]);
  return <SpoolDemo filament={filament} onFilamentChange={setFilament} />;
}

describe('SpoolDemo', () => {
  it('starts on a partly used spool that is not low', () => {
    render(<Harness />);
    expect(screen.getByText('720 g')).toBeInTheDocument();
    expect(screen.getByText('72% left, 242 m')).toBeInTheDocument();
    expect(screen.queryByText('Low stock')).not.toBeInTheDocument();
  });

  it('updates the readout and flags low stock as filament is used', () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole('slider', { name: 'Drag to use some filament' }), {
      target: { value: '120' },
    });
    expect(screen.getByText('120 g')).toBeInTheDocument();
    expect(screen.getByText('12% left, 40 m')).toBeInTheDocument();
    expect(screen.getByText('Low stock')).toBeInTheDocument();
  });

  it('switches filament and marks the chosen swatch as pressed', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Galaxy Black' }));
    expect(screen.getByText('Galaxy Black')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Galaxy Black' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Viva La Bronze' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });
});

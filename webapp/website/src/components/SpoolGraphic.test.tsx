import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SpoolGraphic } from './SpoolGraphic';

describe('SpoolGraphic', () => {
  it('draws the winding in the filament color, sized to what is left', () => {
    const winding = (grams: number) => {
      const { container } = render(
        <SpoolGraphic colorHex="#26272f" remainingWeightG={grams} netWeightG={1000} />,
      );
      return Number(container.querySelector('circle[fill="#26272f"]')?.getAttribute('r'));
    };
    expect(winding(900)).toBeGreaterThan(winding(100));
  });

  it('labels the scale from the net weight', () => {
    render(<SpoolGraphic colorHex="#26272f" remainingWeightG={500} netWeightG={750} />);
    expect(screen.getByText('750')).toBeInTheDocument();
    expect(screen.queryByText('1k')).not.toBeInTheDocument();
  });

  it('can leave the scale out, and survives an unknown net weight', () => {
    render(
      <SpoolGraphic colorHex="#26272f" remainingWeightG={0} netWeightG={1000} showScale={false} />,
    );
    expect(screen.queryByText('250')).not.toBeInTheDocument();
    expect(() =>
      render(<SpoolGraphic colorHex="#26272f" remainingWeightG={0} netWeightG={0} />),
    ).not.toThrow();
  });
});

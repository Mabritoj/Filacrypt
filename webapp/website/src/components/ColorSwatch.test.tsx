import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ColorSwatch } from './ColorSwatch';

it('is only a patch of color by default', () => {
  const { container } = render(<ColorSwatch color="#cf9161" />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect((container.firstChild as HTMLElement).style.getPropertyValue('--swatch')).toBe('#cf9161');
});

it('is a labelled toggle when given a pressed state', () => {
  const onClick = vi.fn();
  render(<ColorSwatch color="#cf9161" pressed aria-label="Copper" onClick={onClick} />);
  const swatch = screen.getByRole('button', { name: 'Copper', pressed: true });
  fireEvent.click(swatch);
  expect(onClick).toHaveBeenCalledOnce();
});

it('is a labelled button for changing the color when given only a click', () => {
  const onClick = vi.fn();
  render(<ColorSwatch color="#cf9161" aria-label="Change color" onClick={onClick} />);
  const swatch = screen.getByRole('button', { name: 'Change color' });
  expect(swatch).not.toHaveAttribute('aria-pressed');
  fireEvent.click(swatch);
  expect(onClick).toHaveBeenCalledOnce();
});

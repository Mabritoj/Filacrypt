import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Slider } from './Slider';

describe('Slider', () => {
  it('reports numbers and reads its value out as text', () => {
    const onChange = vi.fn();
    render(
      <Slider
        aria-label="Weight left"
        value={250}
        max={1000}
        onChange={onChange}
        valueText="250 g"
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Weight left' });

    expect(slider).toHaveValue('250');
    expect(slider).toHaveAttribute('aria-valuetext', '250 g');
    expect(slider.style.getPropertyValue('--fill')).toBe('25%');

    fireEvent.change(slider, { target: { value: '300' } });
    expect(onChange).toHaveBeenCalledWith(300);
  });

  it('goes back to where it was when the touch turns into a scroll', () => {
    const onChange = vi.fn();
    render(<Slider aria-label="Weight left" value={250} max={1000} onChange={onChange} />);
    const slider = screen.getByRole('slider');

    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '900' } });
    fireEvent.pointerCancel(slider);

    expect(onChange).toHaveBeenLastCalledWith(250);
  });

  it('keeps the fill inside the track', () => {
    const { rerender } = render(
      <Slider aria-label="Amount" value={20} max={10} onChange={() => {}} />,
    );
    expect(screen.getByRole('slider').style.getPropertyValue('--fill')).toBe('100%');

    rerender(<Slider aria-label="Amount" value={0} max={0} onChange={() => {}} />);
    expect(screen.getByRole('slider').style.getPropertyValue('--fill')).toBe('0%');
  });
});

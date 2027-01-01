import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Stepper } from './Stepper';

const onChange = vi.fn();
function Example({ start }: { start: number }) {
  const [value, setValue] = useState(start);
  const change = (next: number) => {
    onChange(next);
    setValue(next);
  };
  return <Stepper label="Quantity" value={value} onChange={change} max={12} />;
}
const number = () => screen.getByRole('spinbutton', { name: 'Quantity' });
const button = (name: string) => screen.getByRole('button', { name });

describe('Stepper', () => {
  it('goes up and down by one, within its limits', () => {
    render(<Example start={11} />);
    fireEvent.click(button('One more, Quantity'));
    expect(number()).toHaveValue(12);
    expect(button('One more, Quantity')).toBeDisabled();
    fireEvent.click(button('One less, Quantity'));
    expect(number()).toHaveValue(11);
  });

  it('can’t go below one', () => {
    render(<Example start={1} />);
    expect(button('One less, Quantity')).toBeDisabled();
  });

  it('takes a typed number, and goes back when it’s no good', () => {
    onChange.mockClear();
    render(<Example start={3} />);
    fireEvent.change(number(), { target: { value: '' } });
    expect(number()).toHaveValue(null);
    fireEvent.change(number(), { target: { value: '10' } });
    fireEvent.change(number(), { target: { value: '100' } });
    expect(onChange.mock.calls).toEqual([[10]]);
    fireEvent.blur(number());
    expect(number()).toHaveValue(10);
  });
});

import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Radio } from './Radio';

it('is picked by clicking its label', () => {
  const onChange = vi.fn();
  render(
    <Radio name="fate" onChange={onChange}>
      Delete it
    </Radio>,
  );
  fireEvent.click(screen.getByText('Delete it'));
  expect(onChange).toHaveBeenCalledOnce();
  expect(screen.getByRole('radio', { name: 'Delete it' })).toHaveAttribute('name', 'fate');
});

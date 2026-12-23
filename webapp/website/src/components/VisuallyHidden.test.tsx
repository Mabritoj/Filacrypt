import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VisuallyHidden } from './VisuallyHidden';

it('names a control that shows only an icon', () => {
  render(
    <button>
      <svg aria-hidden="true" />
      <VisuallyHidden>Filters</VisuallyHidden>
    </button>,
  );
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

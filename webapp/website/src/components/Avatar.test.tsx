import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Avatar } from './Avatar';

it('shows the first letter in upper case, hidden from screen readers', () => {
  const { container } = render(<Avatar name="morgan Reyes" />);
  expect(container).toHaveTextContent(/^M$/);
  expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
});

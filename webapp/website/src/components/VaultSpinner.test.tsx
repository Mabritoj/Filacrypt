import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { VaultSpinner } from './VaultSpinner';
import styles from './VaultSpinner.module.css';

it.each([14, 24, 180])('has a turning wheel at %i pixels', (size) => {
  const { container } = render(<VaultSpinner size={size} />);
  expect(container.querySelector('svg')).toHaveAttribute('width', `${size}`);
  expect(container.querySelector(`.${styles.wheel}`)).toBeInTheDocument();
});

it('has bolts only where there’s room for them', () => {
  const bolts = (size: number) =>
    render(<VaultSpinner size={size} />).container.querySelectorAll('rect');
  expect(bolts(24)).toHaveLength(0);
  expect(bolts(180)).toHaveLength(6);
});

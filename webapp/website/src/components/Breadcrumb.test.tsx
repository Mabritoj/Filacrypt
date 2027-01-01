import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../test/helpers';
import { Breadcrumb } from './Breadcrumb';

it('links to the pages above this one', () => {
  renderWithProviders(
    <Breadcrumb items={[{ label: 'Inventory', to: '/inventory' }, { label: 'Galaxy Black' }]} />,
  );
  const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
  expect(trail.getAllByRole('link')).toHaveLength(1);
  expect(trail.getByRole('link', { name: 'Inventory' })).toHaveAttribute('href', '/inventory');
  expect(trail.getByText('Galaxy Black')).toHaveAttribute('aria-current', 'page');
});

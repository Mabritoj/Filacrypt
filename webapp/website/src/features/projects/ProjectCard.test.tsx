import { expect, test } from 'vitest';
import { screen } from '@testing-library/react';
import { mockProject } from '../../api/mock/projects';
import { renderWithProviders } from '../../test/helpers';
import { ProjectCard } from './ProjectCard';

test.each(['sm', 'lg'] as const)('opens its project, %s', (size) => {
  renderWithProviders(<ProjectCard project={mockProject} spools={[]} size={size} />);

  const card = screen.getByRole('link', { name: /desk lamp/i });
  expect(card).toHaveAttribute('href', '/projects/project-lamp');
  expect(card).toHaveTextContent('0 ready');
});

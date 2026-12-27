import { Suspense } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { lazyPage } from './lazyPage';

const page = { Page: () => <h1>The page</h1> };

it('opens the page once it has downloaded', async () => {
  const Page = lazyPage(() => Promise.resolve(page), 'Page');

  render(
    <Suspense fallback="Loading">
      <Page />
    </Suspense>,
  );

  expect(screen.getByText('Loading')).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'The page' })).toBeInTheDocument();
});

it('tries again when it is opened, if fetching it ahead of time failed', async () => {
  const load = vi.fn(() => Promise.resolve(page));
  load.mockRejectedValueOnce(new Error('offline'));
  const Page = lazyPage(load, 'Page');

  Page.preload();
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
  render(<Page />);

  expect(await screen.findByRole('heading', { name: 'The page' })).toBeInTheDocument();
  expect(load).toHaveBeenCalledTimes(2);
});

import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { mockModel, mockProject, mockSliced } from '../../api/mock/projects';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import type { Project } from '../../api/types';
import { refusal } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { ProjectsPage } from './ProjectsPage';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
let projects: Project[];

beforeEach(() => {
  projects = [mockProject];
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(API, () => HttpResponse.json({ workspace: mockWorkspace })),
    http.get(`${API}/spools`, () => HttpResponse.json({ spools: mockSpools })),
    http.get(`${API}/projects`, () => HttpResponse.json({ projects })),
  );
});

function openPage() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/projects']}>
        <Routes>
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/project-new" element={<p>The new project</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('shows each project with how far along it is', async () => {
  const black = { colorHex: '#000000', materialType: 'PLA' as const };
  const printed = { ...mockSliced, copies: 1 };
  projects = [
    mockProject,
    { ...mockProject, id: 'project-empty', name: 'Vase', files: [] },
    {
      ...mockProject,
      id: 'project-ready',
      name: 'Clips',
      files: [mockSliced],
      choices: [{ ...black, spoolIds: ['spool-galaxy-black'] }],
    },
    { ...mockProject, id: 'project-done', name: 'Hooks', files: [printed] },
  ];
  openPage();

  const card = async (name: RegExp) => within(await screen.findByRole('link', { name }));
  expect((await card(/Desk lamp/)).getByText('2 files, 2 filaments, 0 ready')).toBeInTheDocument();
  expect((await card(/Vase/)).getByText('No files yet')).toBeInTheDocument();
  expect((await card(/Clips/)).getByText('Ready')).toBeInTheDocument();
  expect((await card(/Hooks/)).getByText('1 file, 1 filament, printed')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Desk lamp/ })).toHaveAttribute(
    'href',
    '/projects/project-lamp',
  );
});

it('shows that it is loading', async () => {
  openPage();
  expect(screen.getByRole('status')).toHaveTextContent('Loading projects…');
  expect(await screen.findByRole('link', { name: /Desk lamp/ })).toBeInTheDocument();
  expect(screen.queryByText('Loading projects…')).not.toBeInTheDocument();
});

it('shows the picture from its files, if there is one', async () => {
  const picture = 'data:image/webp;base64,AAAA';
  projects = [{ ...mockProject, picture, files: [mockModel] }];
  openPage();
  const link = await screen.findByRole('link', { name: /Desk lamp/ });
  expect(link.querySelector('img')).toHaveAttribute('src', picture);
});

it('adds the first project and opens it', async () => {
  projects = [];
  let sent: unknown;
  server.use(
    http.post(`${API}/projects`, async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({ project: { ...mockProject, id: 'project-new' } }, { status: 201 });
    }),
  );
  openPage();

  expect(await screen.findByText('No projects yet')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'New project' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Name'), { target: { value: ' Desk lamp ' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Add project' }));

  expect(await screen.findByText('The new project')).toBeInTheDocument();
  expect(sent).toEqual({ name: 'Desk lamp' });
});

it('keeps the dialog open when the project can’t be added', async () => {
  server.use(http.post(`${API}/projects`, () => refusal()));
  openPage();
  fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Lamp' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Add project' }));
  expect(await dialog.findByText('Refused')).toBeInTheDocument();
});

it('offers no changes to someone who may only look', async () => {
  server.use(
    http.get(API, () =>
      HttpResponse.json({
        workspace: {
          ...mockWorkspace,
          callerRole: 'member',
          callerFilamentPermissions: { create: false, read: true, update: false, delete: false },
        },
      }),
    ),
  );
  openPage();
  await screen.findByRole('link', { name: /Desk lamp/ });
  expect(screen.queryByRole('button', { name: 'New project' })).not.toBeInTheDocument();
});

it('says so when the projects can’t be loaded', async () => {
  server.use(http.get(`${API}/projects`, () => new HttpResponse(null, { status: 500 })));
  openPage();
  expect(
    await screen.findByText('Something went wrong loading your projects.'),
  ).toBeInTheDocument();
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { dropKeptModels } from '../../api/keptModels';
import { mockPrinters } from '../../api/mock/printers';
import { mockModel, mockProject, mockSliced } from '../../api/mock/projects';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import type { Project, Spool, SpoolsForFilament } from '../../api/types';
import { fakeCaches } from '../../test/caches';
import { fakeGraphics } from '../../test/graphics';
import { chooseFiles, refusal } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { gcodeFile, projectFile, solidFile, TWO_COLORS } from '../../test/printFiles';
import { ProjectPage } from './ProjectPage';

const API = `${import.meta.env.VITE_API_URL}/workspaces/ws-1`;
const LAMP = `${API}/projects/project-lamp`;
const STORAGE = 'https://models.test';

const [galaxyBlack, orange] = mockSpools;
const jetBlack: Spool = {
  ...galaxyBlack,
  id: 'spool-jet-black',
  brand: 'Overture',
  materialName: 'Jet Black',
  colorHex: '#17171a',
  remainingWeightG: 210,
  storageLocation: undefined,
  loadedInPrinterId: undefined,
  loadedInSlot: undefined,
};

/** What the API holds, and the changes it was asked for. */
let project: Project | null;
let spools: Spool[];
/** What happened to a model that was added. */
let stored: string[];
let sent: { method: string; path: string; body?: Record<string, unknown> }[];

beforeEach(() => {
  project = mockProject;
  spools = [...mockSpools, jetBlack];
  sent = [];
  stored = [];
  const change =
    (apply: (body: never, id: string, current: Project) => Partial<Project>) =>
    async ({ request, params }: { request: Request; params: Record<string, unknown> }) => {
      const text = await request.text();
      const body = text ? JSON.parse(text) : undefined;
      const { pathname } = new URL(request.url);
      sent.push({
        method: request.method,
        path: pathname.replace('/workspaces/ws-1/projects/project-lamp', ''),
        ...(body && { body }),
      });
      project = { ...project!, ...apply(body as never, String(params.fileId), project!) };
      return HttpResponse.json({ project, file: project.files.at(-1) });
    };
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(API, () => HttpResponse.json({ workspace: mockWorkspace })),
    http.get(`${API}/spools`, () => HttpResponse.json({ spools })),
    http.get(`${API}/printers`, () => HttpResponse.json({ printers: mockPrinters })),
    http.get(`${API}/projects`, () => HttpResponse.json({ projects: project ? [project] : [] })),
    http.get(LAMP, () =>
      project
        ? HttpResponse.json({ project })
        : HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Gone' } }, { status: 404 }),
    ),
    http.patch(
      LAMP,
      change(({ name }: { name: string }) => ({ name })),
    ),
    http.delete(LAMP, () => {
      sent.push({ method: 'DELETE', path: '' });
      project = null;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(
      `${LAMP}/files`,
      change((file: { replaces: string[] }, _id, { files }) => ({
        files: [
          ...files.filter(({ id }) => !file.replaces.includes(id)),
          { ...mockModel, ...file, id: `file-${files.length}` },
        ],
      })),
    ),
    http.post(`${LAMP}/files/:fileId/model`, async ({ request }) => {
      stored.push(`asked for ${((await request.json()) as { bytes: number }).bytes} bytes`);
      return HttpResponse.json({ upload: { url: STORAGE, fields: { key: 'pending/1' } } });
    }),
    http.post(STORAGE, ({ request }) => {
      // Our sign-in is none of the storage's business.
      stored.push(`sent${request.headers.has('authorization') ? ', signed in' : ''}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.put(`${LAMP}/files/:fileId/model`, ({ params }) => {
      stored.push('done');
      project = {
        ...project!,
        files: project!.files.map((file) =>
          file.id === params.fileId ? { ...file, modelBytes: 1 } : file,
        ),
      };
      return HttpResponse.json({ file: project.files.at(-1) });
    }),
    http.get(`${LAMP}/files/:fileId/model`, () => HttpResponse.json({ url: `${STORAGE}/lamp` })),
    http.patch(
      `${LAMP}/files/:fileId`,
      change((updates: object, fileId, { files }) => ({
        files: files.map((file) => (file.id === fileId ? { ...file, ...updates } : file)),
      })),
    ),
    http.delete(
      `${LAMP}/files/:fileId`,
      change((_body, fileId, { files }) => ({ files: files.filter(({ id }) => id !== fileId) })),
    ),
    http.put(
      `${LAMP}/filament`,
      change(({ colorHex, materialType, spoolIds }: SpoolsForFilament, _id, { choices }) => {
        return spoolIds
          ? {
              choices: [
                ...choices.filter((choice) => choice.colorHex !== colorHex),
                { colorHex, materialType, spoolIds },
              ],
            }
          : {};
      }),
    ),
  );
});

async function openPage() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/projects/project-lamp']}>
        <Routes>
          <Route path="/projects" element={<p>Every project</p>} />
          <Route path="/projects/:id" element={<ProjectPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1 });
}

const black = { colorHex: '#000000', materialType: 'PLA' as const };
const choose = (...spoolIds: string[]) => {
  project = { ...mockProject, choices: [{ ...black, spoolIds }] };
};
const need = (name: RegExp) => within(screen.getByRole('region', { name }));
const dialog = () => within(screen.getByRole('dialog'));
type Area = Pick<typeof screen, 'getByRole'>;
const click = (name: string | RegExp, area: Area = screen) =>
  fireEvent.click(area.getByRole('button', { name }));
async function chooseInMenu(menu: string, item: string) {
  click(menu);
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

describe('filament', () => {
  it('shows what each one is for, and how much of it', async () => {
    await openPage();
    const blacks = need(/^Black PLA$/);
    expect(blacks.getByText('300 g needed')).toBeInTheDocument();
    expect(blacks.getByText('Base, Arm, clips.gcode')).toBeInTheDocument();
    expect(blacks.getByText('Choose a spool')).toBeInTheDocument();
    expect(blacks.getByText(/isn’t sliced yet: 1 bed of lamp.3mf/)).toBeInTheDocument();

    // No grams, so none are mentioned.
    const oranges = need(/^Orange PETG$/);
    expect(oranges.queryByText(/ g\b/)).not.toBeInTheDocument();
    expect(oranges.getByRole('button', { name: 'Choose a spool, 1 close match' })).toBeEnabled();
  });

  it('says what to look for when no spool is close', async () => {
    spools = [orange];
    await openPage();
    expect(
      need(/Black PLA/).getByText('None of your spools is close. You need 300 g of black PLA.'),
    ).toBeInTheDocument();
  });

  it('adds spools until they are enough', async () => {
    await openPage();
    click('Choose a spool, 2 close matches', need(/Black PLA/));
    const panel = dialog();
    expect(panel.getByRole('heading', { name: 'Close matches' })).toBeInTheDocument();

    fireEvent.click(panel.getByRole('button', { name: /Jet Black/ }));
    expect(await panel.findByText('Jet Black chosen, 90 g to go.')).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: /Jet Black/ })).not.toBeInTheDocument();

    fireEvent.click(panel.getByRole('button', { name: /Galaxy Black/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent.map(({ body }) => body)).toEqual([
      { ...black, spoolIds: ['spool-jet-black'] },
      { ...black, spoolIds: ['spool-jet-black', 'spool-galaxy-black'] },
    ]);

    const list = within(screen.getByRole('list', { name: 'Spools for Black PLA' }));
    expect(list.getByText('260 g for lamp_base.bgcode')).toBeInTheDocument();
    expect(list.getByText('40 g for clips.gcode ×2')).toBeInTheDocument();
    expect(list.getByText('210 g')).toBeInTheDocument();
    expect(list.getAllByText('available')).toHaveLength(2);
    expect(list.getByRole('link', { name: 'Galaxy Black' })).toHaveAttribute(
      'href',
      '/inventory/spool-galaxy-black',
    );
  });

  it('is done after one spool when the grams aren’t known', async () => {
    await openPage();
    click('Choose a spool, 1 close match', need(/Orange PETG/));
    fireEvent.click(dialog().getByRole('button', { name: /Signal Orange/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(need(/Orange PETG/).getByText('Spool chosen')).toBeInTheDocument();
  });

  it('shows how much is missing, and takes a spool off', async () => {
    choose('spool-jet-black');
    await openPage();
    const blacks = need(/Black PLA/);
    expect(blacks.getByText('90 g short')).toBeInTheDocument();
    expect(
      blacks.getByRole('button', { name: 'Add another spool for the last 90 g' }),
    ).toBeEnabled();

    click('Don’t use Jet Black', blacks);
    await waitFor(() => expect(blacks.queryByText('90 g short')).not.toBeInTheDocument());
    expect(sent).toEqual([{ method: 'PUT', path: '/filament', body: { ...black, spoolIds: [] } }]);
  });

  it('names a print that has to change spools partway', async () => {
    choose('spool-jet-black', 'spool-galaxy-black');
    spools = [{ ...galaxyBlack, remainingWeightG: 220 }, jetBlack];
    await openPage();
    expect(
      need(/Black PLA/).getByText(
        /lamp_base.bgcode needs a change of spool partway: .+ and .+ Black\./,
      ),
    ).toBeInTheDocument();
  });

  it('corrects a color, and says when that makes two of them one', async () => {
    await openPage();
    click('Change color, Orange PETG');
    fireEvent.change(dialog().getByLabelText('Color hex code'), { target: { value: '#zz' } });
    expect(dialog().getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.change(dialog().getByLabelText('Color hex code'), { target: { value: '#000000' } });
    fireEvent.change(dialog().getByLabelText('Material'), { target: { value: 'PLA' } });
    expect(dialog().getByText(/They become one/)).toBeInTheDocument();

    click('Save changes', dialog());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent[0].body).toEqual({
      colorHex: '#e8621d',
      materialType: 'PETG',
      correction: black,
    });
  });

  it('says so on the page when a change isn’t saved', async () => {
    choose('spool-jet-black');
    server.use(http.put(`${LAMP}/filament`, () => refusal()));
    await openPage();
    click('Don’t use Jet Black');
    expect(await screen.findByText('Refused')).toBeInTheDocument();
  });
});

describe('colors the slicer filled in', () => {
  const filament = { index: 1, colorHex: '#17171a', materialType: 'PLA' as const, parts: ['1'] };
  const other = { ...filament, index: 2, colorHex: '#ff8000', parts: ['2'] };
  const file = { ...mockModel, beds: [], bedCount: 1 };
  beforeEach(() => {
    const filaments = [filament, other].map((one) => ({ ...one, isStarterColor: true }));
    project = { ...mockProject, files: [{ ...file, filaments }] };
  });

  it('match no spools until they are set', async () => {
    await openPage();
    // There is a spool in this very color, but nobody asked for it.
    const blacks = need(/Black PLA/);
    expect(blacks.getByText('Starter color')).toBeInTheDocument();
    expect(blacks.getByRole('button', { name: 'Choose a spool' })).toBeEnabled();
    expect(blacks.queryByText(/None of your spools/)).not.toBeInTheDocument();

    click('Change color, Black PLA');
    expect(dialog().getByText(/PrusaSlicer filled this in/)).toBeInTheDocument();
    // It happens to be the right one.
    project = { ...project!, files: [{ ...file, filaments: [filament] }] };
    click('Save changes', dialog());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const correction = { colorHex: '#17171a', materialType: 'PLA' };
    expect(sent.map(({ body }) => body)).toEqual([
      { ...correction, isStarterColor: true, correction },
    ]);
    expect(need(/Black PLA/).getByRole('button', { name: /close match/ })).toBeEnabled();
  });

  it('are settled by choosing a spool', async () => {
    const choices = [
      { ...filament, isStarterColor: true, spoolIds: ['spool-jet-black'] },
      { ...other, isStarterColor: true, spoolIds: ['spool-jet-black'] },
    ];
    project = { ...project!, choices };
    await openPage();
    expect(screen.queryByText('Starter color')).not.toBeInTheDocument();
    click('Don’t use Jet Black', need(/Orange PLA/));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({
      colorHex: '#ff8000',
      materialType: 'PLA',
      isStarterColor: true,
      spoolIds: [],
    });
  });
});

describe('files', () => {
  const add = (...files: File[]) =>
    chooseFiles(screen.getByRole('button', { name: 'Add files' }), ...files);

  it('adds the first ones, and shows what they need', async () => {
    project = { ...mockProject, files: [] };
    await openPage();
    add(await projectFile('vase.3mf'), gcodeFile('hook.gcode', '10.85, 5.52'));

    fireEvent.click(await screen.findByRole('tab', { name: 'Files (2)' }));
    expect(await screen.findByRole('heading', { name: 'vase.3mf' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'hook.gcode' })).toBeInTheDocument();
    expect(sent.map(({ path }) => path)).toEqual(['/files', '/files']);
    expect(sent[1].body).toMatchObject({
      name: 'hook.gcode',
      kind: 'sliced',
      beds: [
        {
          name: 'hook.gcode',
          grams: [
            { index: 1, grams: 10.85 },
            { index: 2, grams: 5.52 },
          ],
        },
      ],
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks whether a sliced file was made from a model', async () => {
    project = { ...mockProject, files: [] };
    await openPage();
    add(await projectFile('vase.3mf'), gcodeFile('vase_0.2mm.gcode'));

    const question = await screen.findByRole('group', {
      name: 'Was vase_0.2mm.gcode sliced from vase.3mf?',
    });
    expect(within(question).getByRole('radio', { name: /^Yes/ })).toBeChecked();
    expect(sent).toEqual([]);
    click('Add 2 files', dialog());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({
      name: 'vase.3mf',
      beds: [{ name: 'vase_0.2mm.gcode' }],
    });
    expect(screen.getByText('16 g · Grams from vase_0.2mm.gcode')).toBeInTheDocument();
  });

  it('keeps both of the same name when asked to', async () => {
    await openPage();
    add(gcodeFile('clips.gcode'));
    fireEvent.click(await screen.findByRole('radio', { name: 'Keep both' }));
    click('Add 1 file', dialog());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ name: 'clips.gcode', replaces: [] });
  });

  it('says which files it can’t read and why, and adds the others', async () => {
    await openPage();
    add(new File(['no'], 'photo.jpg'), gcodeFile('hook.gcode'));
    expect(await screen.findByText('photo.jpg')).toBeInTheDocument();
    click('Add 1 file', dialog());
    await waitFor(() => expect(sent).toHaveLength(1));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    add(new File(['no'], 'photo.jpg'));
    expect(await screen.findByRole('dialog', { name: 'Nothing to add' })).toBeInTheDocument();
    click('Close', dialog());
    expect(sent).toHaveLength(1);
  });

  it('keeps the files at hand when they can’t be saved', async () => {
    await openPage();
    server.use(http.post(`${LAMP}/files`, () => refusal(), { once: true }));
    add(gcodeFile('hook.gcode'));
    expect(await dialogText('Refused')).toBeInTheDocument();
    click('Add 1 file', dialog());
    expect(await screen.findByRole('heading', { name: 'hook.gcode' })).toBeInTheDocument();
  });
  const dialogText = async (text: string) =>
    within(await screen.findByRole('dialog')).findByText(text);

  const lampRow = () =>
    within(screen.getByRole('heading', { name: 'lamp.3mf' }).closest('li') as HTMLElement);

  it('takes a sliced file for a model, if it fits', async () => {
    await openPage();
    const button = lampRow().getByRole('button', { name: 'Add sliced file' });
    chooseFiles(button, gcodeFile('shade_bed2.gcode', '0, 5.52'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      method: 'PATCH',
      path: '/files/file-lamp',
      body: { beds: [mockModel.beds[0], { name: 'shade_bed2.gcode', number: 2, printed: 0 }] },
    });
    // Both beds have one now.
    await waitFor(() => expect(button).not.toBeInTheDocument());
  });

  it('refuses a sliced file with filament the model doesn’t have', async () => {
    await openPage();
    chooseFiles(
      lampRow().getByRole('button', { name: 'Add sliced file' }),
      gcodeFile('other.gcode', '1, 0, 4'),
    );
    expect(await dialogText('other.gcode')).toBeInTheDocument();
    expect(dialog().getByText(/It uses filament 3, and lamp.3mf doesn’t\./)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  describe('which bed a sliced file is', () => {
    const [blackPla, petg] = mockModel.filaments;
    const both = [1, 2];
    const twoBeds = {
      ...mockModel,
      filaments: [
        { ...blackPla, onBeds: both },
        { ...petg, onBeds: both },
      ],
      beds: [{ name: 'old.gcode', number: 1, grams: [{ index: 1, grams: 9 }], printed: 0 }],
    };
    const radio = (name: string) => dialog().getByRole('radio', { name });
    beforeEach(() => {
      project = { ...mockProject, files: [twoBeds] };
    });

    it('is asked when the file doesn’t say', async () => {
      await openPage();
      chooseFiles(
        lampRow().getByRole('button', { name: 'Add sliced file' }),
        gcodeFile('renamed.gcode'),
      );
      await screen.findByRole('group', { name: 'Which bed of lamp.3mf is renamed.gcode?' });
      // The only one without a sliced file.
      expect(radio('Bed 2 · 2 filaments')).toBeChecked();
      fireEvent.click(radio('Bed 1 · 2 filaments · replaces old.gcode'));
      click('Add 1 file', dialog());
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].body).toMatchObject({ beds: [{ name: 'renamed.gcode', number: 1 }] });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('has to be chosen when any could be it', async () => {
      project = { ...mockProject, files: [{ ...twoBeds, beds: [] }] };
      await openPage();
      chooseFiles(
        lampRow().getByRole('button', { name: 'Add sliced file' }),
        gcodeFile('renamed.gcode'),
      );
      await screen.findByRole('dialog');
      const confirm = dialog().getByRole('button', { name: 'Add 1 file' });
      expect(confirm).toBeDisabled();
      fireEvent.click(radio('Bed 1 · 2 filaments'));
      expect(confirm).toBeEnabled();
    });

    it('is the one it was added to, unless its name says another', async () => {
      await openPage();
      fireEvent.click(screen.getByRole('tab', { name: 'By bed' }));
      const button = () => screen.getByRole('button', { name: 'Add sliced file, Bed 2' });
      chooseFiles(button(), gcodeFile('lamp_bed1.gcode'));
      await screen.findByRole('dialog');
      expect(radio('Bed 1 · 2 filaments · replaces old.gcode')).toBeChecked();
      click('Cancel', dialog());

      chooseFiles(button(), gcodeFile('renamed.gcode'));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].body).toMatchObject({
        beds: [{ name: 'old.gcode' }, { name: 'renamed.gcode', number: 2 }],
      });
      await waitFor(() => expect(button).toThrow());
    });
  });

  describe('the hint about sliced files', () => {
    it('says what they are for, and takes them', async () => {
      project = { ...mockProject, files: [{ ...mockModel, bedCount: 1, beds: [] }] };
      await openPage();
      const hint = screen.getByText('Only colors so far');
      const [button] = screen.getAllByRole('button', { name: 'Add sliced file' });
      chooseFiles(button, gcodeFile('lamp.gcode'));
      await waitFor(() => expect(hint).not.toBeInTheDocument());
      expect(sent[0].body).toMatchObject({ beds: [{ name: 'lamp.gcode' }] });
    });

    it('names the bed that’s left', async () => {
      const beds = [{ ...mockModel.beds[0], number: 1 }];
      project = { ...mockProject, files: [{ ...mockModel, beds }] };
      await openPage();
      expect(screen.getByText('Bed 2 of lamp.3mf isn’t sliced yet.')).toBeInTheDocument();
    });

    it('leads to the files when there are several', async () => {
      const vase = { ...mockModel, id: 'file-vase', name: 'vase.3mf' };
      project = { ...mockProject, files: [mockModel, vase] };
      await openPage();
      expect(screen.getByText('lamp.3mf and vase.3mf aren’t sliced yet.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Show files' })).toBeInTheDocument();
    });

    it('isn’t there when everything is sliced', async () => {
      project = { ...mockProject, files: [mockSliced] };
      await openPage();
      expect(screen.queryByText(/from PrusaSlicer/)).not.toBeInTheDocument();
    });
  });

  it('marks one copy as printed, and takes it back', async () => {
    await openPage();
    expect(screen.getByText('1 of 3 printed')).toBeInTheDocument();
    click('Mark one printed, clips.gcode');
    expect(await screen.findByText('2 of 3 printed')).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ path: '/files/file-clips', body: { beds: [{ printed: 2 }] } });
    // Less to print, so less to choose spools for.
    expect(need(/Black PLA/).getByText('280 g needed')).toBeInTheDocument();

    click('Undo printed, clips.gcode');
    expect(await screen.findByText('1 of 3 printed')).toBeInTheDocument();
  });

  it('marks a bed that isn’t sliced as printed too', async () => {
    await openPage();
    click('Mark printed, 1 bed of lamp.3mf');
    await waitFor(() =>
      expect(sent).toEqual([{ method: 'PATCH', path: '/files/file-lamp', body: { printed: 1 } }]),
    );
    expect(await screen.findByText('Printed', { selector: 'section *' })).toBeInTheDocument();
  });

  it('takes a sliced file off, or a whole file out', async () => {
    await openPage();
    await chooseInMenu('lamp.3mf options', 'Take off lamp_base.bgcode');
    await waitFor(() => expect(sent[0]?.body).toEqual({ beds: [] }));

    await chooseInMenu('clips.gcode options', 'Remove file');
    click('Remove file', dialog());
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'clips.gcode' })).not.toBeInTheDocument(),
    );
    expect(sent.at(-1)).toMatchObject({ method: 'DELETE', path: '/files/file-clips' });
  });
});

describe('the project itself', () => {
  it('is renamed', async () => {
    await openPage();
    await chooseInMenu('Project options', 'Rename project');
    fireEvent.change(dialog().getByLabelText('Name'), { target: { value: 'Floor lamp' } });
    click('Save', dialog());
    expect(await screen.findByRole('heading', { level: 1, name: 'Floor lamp' })).toBeVisible();
  });

  it('is deleted, and the list is next', async () => {
    await openPage();
    await chooseInMenu('Project options', 'Delete project');
    click('Delete project', dialog());
    expect(await screen.findByText('Every project')).toBeInTheDocument();
  });

  it('may be gone', async () => {
    project = null;
    await openPage();
    expect(screen.getByRole('heading', { name: 'Project not found.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to projects' })).toBeInTheDocument();
  });

  it('can’t be changed by someone who may only look', async () => {
    choose('spool-jet-black');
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
    await openPage();
    expect(screen.getByRole('link', { name: 'Jet Black' })).toBeInTheDocument();
    const main = screen.getByRole('region', { name: /Black PLA/ });
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
    for (const name of [/Add/, /options/, /Mark/, /Undo/]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('says so when it can’t be loaded', async () => {
    server.use(http.get(LAMP, () => new HttpResponse(null, { status: 500 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/projects/project-lamp']}>
          <Routes>
            <Route path="/projects/:id" element={<ProjectPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText('Something went wrong loading this project.'),
    ).toBeInTheDocument();
  });
});

describe('the model in 3D', () => {
  const view = () => screen.findByRole('img', { name: /^lamp\.3mf in 3D/ });
  const section = () => within(screen.getByRole('tabpanel', { name: '3D view' }));
  const addLamp = async () =>
    chooseFiles(screen.getByRole('button', { name: 'Add files' }), await solidFile('lamp.3mf'));
  /** The colors on screen: "rrggbb" for each filament drawn last. */
  let drawn: () => string[];
  /** What the graphics card was told last. */
  let uniforms: Record<string, number[]>;

  beforeEach(() => {
    const { colors, ...graphics } = fakeGraphics();
    uniforms = graphics.uniforms;
    drawn = () => colors.slice(-2);
    project = { ...mockProject, files: [] };
  });

  it('shows one that is added, in its own colors, and stores it', async () => {
    await openPage();
    await addLamp();
    expect(await view()).toBeInTheDocument();
    expect(drawn()).toEqual(['26272f', 'e8621d']);
    await waitFor(() =>
      expect(stored).toEqual([expect.stringMatching(/^asked for \d+ bytes$/), 'sent', 'done']),
    );
    await waitFor(() => expect(section().queryByRole('status')).not.toBeInTheDocument());
  });

  it('takes the color of a spool once it is chosen', async () => {
    await openPage();
    await addLamp();
    await view();
    click(/^Choose a spool/, need(/PLA/));
    fireEvent.click(dialog().getByRole('button', { name: /Jet Black/ }));
    await waitFor(() => expect(drawn()).toEqual(['17171a', 'e8621d']));
  });

  it('shows the parts of each filament, and only those when asked', async () => {
    await openPage();
    await addLamp();
    await view();
    // jsdom has no layout, and so no scrollIntoView.
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const show = await screen.findByRole('button', { name: 'Show only these parts, Orange PETG' });
    expect(show).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(show);
    expect(scrollIntoView).toHaveBeenCalled();
    expect(show).toHaveAttribute('aria-pressed', 'true');
    expect(section().getByText('Showing the parts for Orange PETG.')).toBeInTheDocument();
    // The body is glass now.
    expect(drawn()).toEqual(['999999', '999999']);

    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');

    click('Show everything', section());
    expect(show).toHaveAttribute('aria-pressed', 'false');
    expect(drawn()).toEqual(['26272f', 'e8621d']);
  });

  describe('with several beds', () => {
    const show = (name: string) => screen.findByRole('button', { name });
    const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
    const addTwoBeds = async (...more: File[]) =>
      chooseFiles(
        screen.getByRole('button', { name: 'Add files' }),
        await solidFile('lamp.3mf', 2),
        ...more,
      );
    beforeEach(() => {
      Element.prototype.scrollIntoView = vi.fn();
    });
    afterEach(() => void Reflect.deleteProperty(Element.prototype, 'scrollIntoView'));

    it('shows the first bed, or the one that is picked, up close', async () => {
      await openPage();
      await addTwoBeds();
      await view();
      await waitFor(() => expect(drawn()).toEqual(['26272f', 'e8621d']));
      const whole = uniforms.view[0];
      openTab('By bed');
      expect(await show('Show only this bed, Bed 1')).toHaveAttribute('aria-pressed', 'true');
      expect(section().getByText('Showing bed 1.')).toBeInTheDocument();
      // What it comes from is said here, not on its card.
      expect(section().getByText('lamp.3mf')).toBeInTheDocument();
      expect(section().getByText('Not added yet')).toBeInTheDocument();

      const second = await show('Show only this bed, Bed 2');
      fireEvent.click(second);
      expect(second).toHaveAttribute('aria-pressed', 'true');
      expect(section().getByText('Showing bed 2.')).toBeInTheDocument();
      const close = uniforms.view[0];
      expect(close).not.toBe(whole);

      click('Zoom in');
      expect(uniforms.view[0]).toBeCloseTo(close * 1.3);
      // Drawn twice now: only the lid, and never the body.
      expect(drawn()).toEqual(['e8621d', 'e8621d']);
      openTab('Total filament');
      expect(section().queryByText('Showing bed 2.')).not.toBeInTheDocument();
      expect(drawn()).toEqual(['26272f', 'e8621d']);
      expect(uniforms.view[0]).toBe(whole);
    });

    it('goes back to the bed from before, and never to a filament', async () => {
      await openPage();
      await addTwoBeds();
      await view();
      openTab('By bed');
      fireEvent.click(await show('Show only this bed, Bed 2'));
      openTab('Total filament');
      fireEvent.click(await show('Show only these parts, Orange PETG'));
      openTab('By bed');
      expect(section().getByText('Showing bed 2.')).toBeInTheDocument();

      click('Show everything', section());
      openTab('Total filament');
      const parts = await show('Show only these parts, Orange PETG');
      expect(parts).toHaveAttribute('aria-pressed', 'false');
      openTab('By bed');
      expect(section().queryByText(/^Showing bed/)).not.toBeInTheDocument();
      expect(await show('Show only this bed, Bed 2')).toHaveAttribute('aria-pressed', 'false');
    });

    it('opens the model of the bed that is picked', async () => {
      const vase = { ...mockModel, id: 'file-vase', name: 'vase.3mf', bedCount: 1, beds: [] };
      project = { ...mockProject, files: [{ ...vase, modelBytes: 1 }] };
      const content = await (await solidFile('vase.3mf')).arrayBuffer();
      server.use(http.get(`${STORAGE}/lamp`, () => HttpResponse.arrayBuffer(content)));
      await openPage();
      await addTwoBeds();
      await view();
      openTab('By bed');
      fireEvent.click(await show('Show only this bed, vase.3mf'));
      expect(await screen.findByRole('img', { name: /^vase\.3mf in 3D/ })).toBeInTheDocument();
      expect(section().getByRole('combobox')).toHaveDisplayValue('vase.3mf');

      // Another model from the list starts at its own first bed.
      fireEvent.click(await show('Show only this bed, Bed 1'));
      expect(await section().findByText('Showing bed 1.')).toBeInTheDocument();
      fireEvent.change(section().getByRole('combobox'), { target: { value: 'file-vase' } });
      expect(section().queryByText('Showing bed 1.')).not.toBeInTheDocument();
    });

    const pictureOf = (bed: string) =>
      within(dialog().getByText(bed, { selector: 'figcaption' }).parentElement!);

    it('shows the bed that is chosen for a sliced file', async () => {
      const [blackPla, petg] = mockModel.filaments;
      const onBeds = [1, 2];
      const filaments = [
        { ...blackPla, onBeds },
        { ...petg, onBeds },
      ];
      project = { ...mockProject, files: [{ ...mockModel, filaments, beds: [], modelBytes: 1 }] };
      const content = await (await solidFile('lamp.3mf', 2)).arrayBuffer();
      server.use(http.get(`${STORAGE}/lamp`, () => HttpResponse.arrayBuffer(content)));
      await openPage();
      await view();
      const [button] = screen.getAllByRole('button', { name: 'Add sliced files' });
      chooseFiles(button, gcodeFile('renamed.gcode'));
      await screen.findByRole('dialog');
      expect(dialog().getByText('Choose a bed to see it')).toBeInTheDocument();
      fireEvent.click(dialog().getByRole('radio', { name: 'Bed 2 · 2 filaments' }));
      await waitFor(() =>
        expect(pictureOf('Bed 2').getByRole('presentation')).toHaveAttribute('src'),
      );
      const second = pictureOf('Bed 2').getByRole('presentation').getAttribute('src');
      fireEvent.click(dialog().getByRole('radio', { name: 'Bed 1 · 2 filaments' }));
      await waitFor(() =>
        expect(pictureOf('Bed 1').getByRole('presentation')).not.toHaveAttribute('src', second),
      );
    });

    it('shows the beds of a model that is added in the same go', async () => {
      await openPage();
      await addTwoBeds(gcodeFile('lamp-again.gcode'));
      fireEvent.click(await screen.findByRole('radio', { name: 'Bed 2 · 1 filament' }));
      await waitFor(() =>
        expect(pictureOf('Bed 2').getByRole('presentation')).toHaveAttribute('src'),
      );
    });
  });

  it('stays while the files are looked at', async () => {
    await openPage();
    await addLamp();
    const model = await view();
    fireEvent.click(screen.getByRole('tab', { name: 'Files (1)' }));
    expect(screen.getByRole('heading', { name: 'lamp.3mf' })).toBeVisible();
    expect(model).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: '3D view' }));
    expect(await view()).toBe(model);
  });

  it('loads by itself, and then the pictures one by one', async () => {
    let send = () => {};
    const isSent = new Promise<void>((resolve) => (send = resolve));
    server.use(
      http.get(`${STORAGE}/lamp`, async () => {
        await isSent;
        return HttpResponse.arrayBuffer(await (await solidFile('lamp.3mf')).arrayBuffer());
      }),
    );
    project = { ...mockProject, files: [{ ...mockModel, modelBytes: 58_000_000 }, mockSliced] };
    await openPage();
    expect(section().getByText('Getting the model…')).toBeInTheDocument();
    // The rest of the page doesn't wait for it.
    expect(need(/Black PLA/).getByText('Choose a spool')).toBeInTheDocument();
    const pictures = () => screen.queryAllByRole('button', { name: /^Show only these parts/ });
    expect(pictures()).toHaveLength(0);

    send();
    expect(await view()).toBeInTheDocument();
    await waitFor(() => expect(pictures()).toHaveLength(1), { interval: 5 });
    await waitFor(() => expect(pictures().length).toBeGreaterThan(1));
  });

  it('is only downloaded the first time, until someone signs out', async () => {
    const device = fakeCaches();
    const content = await (await solidFile('lamp.3mf')).arrayBuffer();
    const download = vi.fn(() => HttpResponse.arrayBuffer(content));
    server.use(http.get(`${STORAGE}/lamp`, download));
    project = { ...mockProject, files: [{ ...mockModel, modelBytes: 1 }] };
    await openPage();
    await view();
    await waitFor(() => expect(device.size).toBe(1));
    cleanup();
    await openPage();
    await view();
    expect(download).toHaveBeenCalledTimes(1);

    await dropKeptModels();
    cleanup();
    await openPage();
    await view();
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('can be loaded again when that fails', async () => {
    server.use(http.get(`${STORAGE}/lamp`, () => new HttpResponse(null, { status: 503 })));
    project = { ...mockProject, files: [{ ...mockModel, modelBytes: 1 }] };
    await openPage();
    expect(await section().findByRole('alert')).toHaveTextContent('couldn’t be loaded');
    const content = await (await solidFile('lamp.3mf')).arrayBuffer();
    server.use(http.get(`${STORAGE}/lamp`, () => HttpResponse.arrayBuffer(content)));
    click('Try again', section());
    expect(await view()).toBeInTheDocument();
  });

  it('is still shown when it can’t be stored, and says so', async () => {
    server.use(
      http.post(
        `${LAMP}/files/:fileId/model`,
        () =>
          HttpResponse.json(
            { error: { code: 'STORAGE_FULL', message: 'No room.' } },
            { status: 409 },
          ),
        {
          once: true,
        },
      ),
    );
    await openPage();
    await addLamp();
    expect(await view()).toBeInTheDocument();
    expect(await section().findByText(/isn’t stored.* No room\.$/)).toBeInTheDocument();
    click('Try again', section());
    await waitFor(() => expect(stored.at(-1)).toBe('done'));
    await waitFor(() => expect(section().queryByText(/isn’t stored/)).not.toBeInTheDocument());
  });

  it('can be any of several', async () => {
    const content = await (await solidFile('lamp.3mf')).arrayBuffer();
    server.use(http.get(`${STORAGE}/lamp`, () => HttpResponse.arrayBuffer(content)));
    project = {
      ...mockProject,
      files: [
        { ...mockModel, modelBytes: 1 },
        { ...mockModel, id: 'file-vase', name: 'vase.3mf', modelBytes: 9_000_000 },
        mockSliced,
      ],
    };
    await openPage();
    const model = section().getByRole('combobox', { name: 'Model' });
    expect(within(model).getAllByRole('option')).toHaveLength(2);
    fireEvent.change(model, { target: { value: 'file-vase' } });
    expect(await screen.findByRole('img', { name: /^vase\.3mf in 3D/ })).toBeInTheDocument();
  });

  it('isn’t there for a project without one', async () => {
    project = mockProject;
    await openPage();
    expect(screen.queryByRole('tab', { name: '3D view' })).not.toBeInTheDocument();
  });
});

describe('by bed', () => {
  const byBed = () => fireEvent.click(screen.getByRole('tab', { name: 'By bed' }));
  const bed = (name: string) => within(screen.getByRole('region', { name }));

  it('shows what to have in the printer for each bed, and where it is', async () => {
    const [black, petg] = mockModel.filaments;
    const file = {
      ...mockModel,
      filaments: [
        { ...black, onBeds: [1] },
        { ...petg, onBeds: [1, 2] },
      ],
      beds: [],
    };
    project = {
      ...mockProject,
      files: [file],
      choices: [{ colorHex: '#000000', materialType: 'PLA', spoolIds: [galaxyBlack.id] }],
    };
    await openPage();
    byBed();

    expect(screen.queryByRole('region', { name: /PLA/ })).not.toBeInTheDocument();
    expect(bed('Bed 1').getByText('2 filaments · Not sliced yet')).toBeInTheDocument();
    expect(bed('Bed 1').getByText(/^Galaxy Black · /)).toBeInTheDocument();
    expect(bed('Bed 2').queryByText(/PLA/)).not.toBeInTheDocument();

    click('Choose a spool, Orange PETG, Bed 2', bed('Bed 2'));
    fireEvent.click(dialog().getAllByRole('button', { name: new RegExp(orange.materialName) })[0]);
    await waitFor(() =>
      expect(bed('Bed 2').queryByText('No spool chosen')).not.toBeInTheDocument(),
    );
  });

  describe('changes a spool', () => {
    const [black, petg] = mockModel.filaments;
    const filaments = [
      { ...black, onBeds: [1] },
      { ...petg, onBeds: [1, 2] },
    ];
    const use = (...spoolIds: string[]) => {
      project = { ...project!, choices: [{ colorHex: '#000000', materialType: 'PLA', spoolIds }] };
    };
    beforeEach(() => {
      project = { ...mockProject, files: [{ ...mockModel, filaments, beds: [] }] };
    });

    it('for another one', async () => {
      use(galaxyBlack.id);
      await openPage();
      byBed();
      click('Change spool, Black PLA, Bed 1');
      expect(dialog().getByRole('status')).toHaveTextContent(
        'Pick one to use instead of Galaxy Black, on every bed with this filament.',
      );
      expect(dialog().queryByRole('button', { name: /Galaxy Black/ })).not.toBeInTheDocument();
      fireEvent.click(dialog().getByRole('button', { name: /Jet Black/ }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(sent[0].body).toMatchObject({ spoolIds: [jetBlack.id] });
      expect(bed('Bed 1').getByText(/^Jet Black/)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Choose a spool, Orange PETG, Bed 1' }),
      ).toBeVisible();
    });

    it('and asks for one more when that isn’t enough', async () => {
      const beds = [
        { name: 'a_bed1.gcode', number: 1, grams: [{ index: 1, grams: 300 }], printed: 0 },
      ];
      project = { ...project!, files: [{ ...mockModel, filaments, beds }] };
      use(galaxyBlack.id);
      await openPage();
      byBed();
      expect(bed('Bed 1').getByText('300 g needed')).toBeInTheDocument();
      click('Change spool, Black PLA, Bed 1');
      fireEvent.click(dialog().getByRole('button', { name: /Jet Black/ }));
      expect(await dialog().findByText('Jet Black chosen, 90 g to go.')).toBeInTheDocument();
      // Free to pick again.
      expect(dialog().getByRole('button', { name: /Galaxy Black/ })).toBeEnabled();
      click('Close', dialog());
      expect(bed('Bed 1').getByText('Not enough for this bed')).toBeInTheDocument();
      click('Add another spool, Black PLA, Bed 1');
      fireEvent.click(dialog().getByRole('button', { name: /Galaxy Black/ }));
      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[1].body).toMatchObject({ spoolIds: [jetBlack.id, galaxyBlack.id] });
    });
  });

  describe('has a quantity for each bed', () => {
    const number = (name: string) => screen.getByRole('spinbutton', { name: `Quantity, ${name}` });
    const beds = [1, 2].map((n) => ({
      name: `lamp_bed${n}.bgcode`,
      number: n,
      grams: [{ index: 1, grams: n * 100 }],
      printed: 0,
    }));
    const [black] = mockModel.filaments;
    const model = { ...mockModel, filaments: [{ ...black, onBeds: [1, 2] }], beds };

    it('that counts at once, and is saved when the clicks are over', async () => {
      project = { ...mockProject, files: [model] };
      await openPage();
      byBed();
      click('One more, Quantity, Bed 2');
      click('One more, Quantity, Bed 2');
      click('One more, Quantity, Bed 1');
      click('One less, Quantity, Bed 1');
      expect(number('Bed 2')).toHaveValue(3);
      expect(bed('Bed 2').getByText('1 filament · 600 g (200 g each)')).toBeInTheDocument();
      expect(bed('Bed 2').getByText('600 g needed')).toBeInTheDocument();
      expect(bed('Bed 1').getByText('100 g needed')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Total filament' }));
      expect(need(/Black PLA/).getByText('700 g needed')).toBeInTheDocument();
      expect(sent).toEqual([]);

      await waitFor(() =>
        expect(sent).toEqual([
          { method: 'PATCH', path: '/files/file-lamp', body: { copies: 1, bedCopies: [1, 3] } },
        ]),
      );
      byBed();
      expect(number('Bed 2')).toHaveValue(3);
    });

    it('and the files say which bed each of them is', async () => {
      project = { ...mockProject, files: [{ ...model, beds: [beds[0]], bedCopies: [2, 1] }] };
      await openPage();
      expect(screen.getByText('Bed 1: lamp_bed1.bgcode')).toBeInTheDocument();
      expect(screen.getByText('0 of 2 printed')).toBeInTheDocument();
      expect(screen.getByText('Bed 2, not sliced yet')).toBeInTheDocument();
    });

    it('that goes back when it can’t be saved', async () => {
      project = { ...mockProject, files: [model] };
      server.use(
        http.patch(`${LAMP}/files/:fileId`, () => new HttpResponse(null, { status: 503 })),
      );
      await openPage();
      byBed();
      click('One more, Quantity, Bed 1');
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await waitFor(() => expect(number('Bed 1')).toHaveValue(1));
    });

    it('that is saved when the page is left right away', async () => {
      project = { ...mockProject, files: [model] };
      await openPage();
      byBed();
      click('One more, Quantity, Bed 1');
      fireEvent.click(screen.getByRole('link', { name: 'Projects', current: false }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].body).toEqual({ copies: 1, bedCopies: [2, 1] });
    });

    it('beside the heading when there is only one', async () => {
      project = { ...mockProject, files: [mockSliced] };
      await openPage();
      expect(number('clips.gcode')).toHaveValue(3);
      fireEvent.change(number('clips.gcode'), { target: { value: '5' } });
      expect(need(/Black PLA/).getByText('80 g needed')).toBeInTheDocument();
      await waitFor(() => expect(sent[0]?.body).toEqual({ copies: 5 }));
    });
  });

  it('says which model a bed is of only when there are several', async () => {
    const other = { ...mockModel, id: 'file-vase', name: 'vase.3mf' };
    project = { ...mockProject, files: [mockModel, other, mockSliced] };
    await openPage();
    byBed();
    const [lamp, vase] = screen.getAllByRole('region', { name: '1 more bed' });
    expect(within(lamp).getByText('lamp.3mf')).toBeInTheDocument();
    expect(within(vase).getByText('vase.3mf')).toBeInTheDocument();
    expect(bed('clips.gcode').getAllByText('clips.gcode')).toHaveLength(1);
  });

  it('asks for the file again when its beds were never read', async () => {
    await openPage();
    byBed();
    expect(bed('lamp_base.bgcode').getByText('1 filament · 260 g')).toBeInTheDocument();
    expect(bed('lamp_base.bgcode').queryByText('lamp.3mf')).not.toBeInTheDocument();
    expect(bed('1 more bed').getByText(/Add lamp\.3mf again/)).toBeInTheDocument();
    expect(
      bed('clips.gcode').getByText('1 filament · 40 g (20 g each) · 1 of 3 printed'),
    ).toBeVisible();
  });

  describe('finds out which bed needs what from the stored 3MF', () => {
    const at = (x: number, id: number) =>
      `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${x} 90 5"/>`;
    const unread = { ...mockModel, modelBytes: 1, beds: [] };
    let downloads: number;
    /** Lets the storage answer. */
    let answer: () => void;
    beforeEach(() => {
      downloads = 0;
      project = { ...mockProject, files: [unread] };
    });
    const storeLamp = async (model: string) => {
      const file = await projectFile('lamp.3mf', {
        beds: 2,
        model,
        settings: { ...TWO_COLORS, bed_shape: '0x0,250x0,250x210,0x210' },
      });
      const content = await file.arrayBuffer();
      server.use(
        http.get(`${STORAGE}/lamp`, async () => {
          downloads += 1;
          await new Promise<void>((resolve) => (answer = resolve));
          return HttpResponse.arrayBuffer(content);
        }),
      );
    };

    it('and saves it', async () => {
      await storeLamp(at(100, 1) + at(450, 2));
      await openPage();
      byBed();
      expect(bed('2 beds').getByRole('status')).toHaveTextContent(/^Finding out which bed/);
      await waitFor(() => expect(downloads).toBe(1));
      answer();
      await screen.findByRole('region', { name: 'Bed 1' });
      // The color in the file is another one: it was corrected here.
      expect(bed('Bed 1').getByText('Black PLA')).toBeInTheDocument();
      expect(bed('Bed 2').getByText('Orange PETG')).toBeInTheDocument();
      await waitFor(() =>
        expect(sent).toEqual([
          { method: 'PATCH', path: '/files/file-lamp', body: { filamentBeds: [[1], [2]] } },
        ]),
      );
      // The 3D view was getting it already.
      expect(downloads).toBe(1);
    });

    it('but only shows it to someone who can’t change filament', async () => {
      await storeLamp(at(100, 1) + at(450, 2));
      server.use(
        http.get(API, () =>
          HttpResponse.json({
            workspace: {
              ...mockWorkspace,
              callerRole: 'member',
              callerFilamentPermissions: {
                create: false,
                read: true,
                update: false,
                delete: false,
              },
            },
          }),
        ),
      );
      await openPage();
      byBed();
      await waitFor(() => expect(downloads).toBe(1));
      answer();
      expect(await screen.findByRole('region', { name: 'Bed 2' })).toBeInTheDocument();
      expect(sent).toEqual([]);
    });

    it('and says so when the file doesn’t tell', async () => {
      await storeLamp(at(100, 1) + at(900, 2));
      await openPage();
      byBed();
      await waitFor(() => expect(downloads).toBe(1));
      answer();
      expect(await bed('2 beds').findByText(/a part stands beside the beds/)).toBeInTheDocument();
      expect(sent).toEqual([]);
    });

    it('and asks for the file when the stored one can’t be loaded', async () => {
      server.use(http.get(`${STORAGE}/lamp`, () => new HttpResponse(null, { status: 503 })));
      await openPage();
      byBed();
      expect(await bed('2 beds').findByText(/Add lamp\.3mf again/)).toBeInTheDocument();
    });
  });

  it('isn’t there for a single bed', async () => {
    project = { ...mockProject, files: [mockSliced] };
    await openPage();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Filament' })).toBeInTheDocument();
  });
});

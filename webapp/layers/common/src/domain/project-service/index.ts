import { randomUUID } from 'crypto';
import { getMainTable, isTransactionOutdated, type Table, type TransactOperation } from 'data-layer';
import { httpError } from 'domain-errors';
import { omitDynamoKeys } from 'dynamo-utils';
import { color, identifier, invalidInput, isDistinct, LIMITS, materialType, positiveAmount, text, z } from 'input-validation';
import { createLogger, traceMethods } from 'logger';

export { projectNeeds, printProgress, type FilamentNeed } from './needs.js';

const logger = createLogger('project-service');

/** How often a change starts over because someone else changed the project first. */
const MAX_ATTEMPTS = 4;

export const FILE_KINDS = ['model', 'sliced'] as const;

const index = () => z.int().min(1).max(999);
const count = (max: number) => z.int().min(0).max(max);

const bedSchema = z.strictObject({
  name: text(LIMITS.fileName),
  /** Which bed of its model it is, from 1. Left out when there is one bed, or when it isn't known. */
  number: z.int().min(1).max(LIMITS.beds).optional(),
  grams: z.array(z.strictObject({ index: index(), grams: positiveAmount(LIMITS.weightG) })).max(LIMITS.fileFilaments),
  printed: count(LIMITS.copies).default(0),
});
const beds = z
  .array(bedSchema)
  .max(LIMITS.beds)
  .refine((list) => isDistinct(list.map(({ name }) => name)), { error: 'has the same sliced file twice' })
  .refine((list) => isDistinct(list.flatMap(({ number }) => number ?? [])), { error: 'has two sliced files for the same bed' });
const copies = z.int().min(1).max(LIMITS.copies);
/** How often each bed is printed, in their order. */
const bedCopies = z.array(copies).max(LIMITS.beds);
/** The beds a filament is used on, from 1. */
const onBeds = z.array(z.int().min(1).max(LIMITS.beds)).max(LIMITS.beds).refine(isDistinct, { error: 'has the same bed twice' });

/** What adding a project, or renaming one, takes. */
export const projectSchema = z.strictObject({ name: text(LIMITS.name) });

/** What adding a file takes: what the browser read from it. */
export const newFileSchema = z.strictObject({
  name: text(LIMITS.fileName),
  kind: z.enum(FILE_KINDS),
  bedCount: z.int().min(1).max(LIMITS.beds),
  filaments: z
    .array(
      z.strictObject({
        index: index(),
        colorHex: color().toLowerCase().optional(),
        materialType: materialType().optional(),
        isStarterColor: z.boolean().optional(),
        parts: z.array(text(LIMITS.name)).max(LIMITS.filamentParts),
        onBeds: onBeds.optional(),
      }),
    )
    .min(1)
    .max(LIMITS.fileFilaments),
  beds,
  picture: z
    .string()
    .max(LIMITS.picture)
    .regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/, { error: 'must be a small WebP, JPEG or PNG as a data URL' })
    .optional(),
  copies: copies.default(1),
  bedCopies: bedCopies.optional(),
  printed: count(LIMITS.copies).default(0),
  /** Files this one takes the place of, such as the version from before. */
  replaces: z.array(identifier()).max(LIMITS.beds).default([]),
});

/**
 * What changing a file takes. `beds` is the whole list. `filamentBeds` has the
 * `onBeds` of every filament, in the same order: for a file that was added
 * before they were read.
 */
export const fileChangeSchema = z
  .strictObject({ copies, bedCopies, printed: count(LIMITS.copies), beds, filamentBeds: z.array(onBeds).max(LIMITS.fileFilaments) })
  .partial();

/** What makes two filaments the same one here. `null` is for one the file doesn't say. */
const filamentSchema = z.strictObject({ colorHex: color().toLowerCase().nullable(), materialType: materialType().nullable() });

/** What changing one of a project's filaments takes: which one, and its spools or what it should have been. */
export const filamentChangeSchema = z
  .strictObject({
    ...filamentSchema.shape,
    isStarterColor: z.boolean().optional(),
    spoolIds: z.array(identifier()).max(LIMITS.filamentSpools).refine(isDistinct, { error: 'has the same spool twice' }).optional(),
    correction: filamentSchema.optional(),
  })
  .refine(({ spoolIds, correction }) => (spoolIds === undefined) !== (correction === undefined), { error: 'needs either spoolIds or correction' });

export type ProjectInput = z.output<typeof projectSchema>;
export type NewFile = z.output<typeof newFileSchema>;
export type FileChange = z.output<typeof fileChangeSchema>;
export type FilamentChange = z.output<typeof filamentChangeSchema>;

// These match website/src/api/types/project.ts.

/** A sliced file: one bed of a project, with what it uses of each filament. */
export type Bed = z.output<typeof bedSchema>;

/** A filament a file needs. `index` is its place in the slicer. */
export interface FileFilament {
  index: number;
  colorHex?: string;
  materialType?: string;
  /** The slicer filled in its color, and nobody has said yet that it's the one they want. */
  isStarterColor?: boolean;
  /** The parts printed with it. */
  parts: string[];
  /** The beds it's used on, from 1. Left out when there is one bed, or when it isn't known. */
  onBeds?: number[];
}

export interface ProjectFile {
  id: string;
  projectId: string;
  name: string;
  /** A model to slice, or a file that was added sliced. */
  kind: (typeof FILE_KINDS)[number];
  /** How many beds it takes to print, sliced or not. */
  bedCount: number;
  filaments: FileFilament[];
  beds: Bed[];
  /** How often it's printed. */
  copies: number;
  /** How often each of its beds is printed, in their order, when they have their own. `copies` is then for a bed without a known number. */
  bedCopies?: number[];
  /** How many copies are printed of what isn't in `beds`. Each bed has its own. */
  printed: number;
  picture?: string;
  /** How large its model is, once that is stored for the 3D view. */
  modelBytes?: number;
  addedAt: string;
  addedBy: string;
}

/** The spools chosen for one filament, in the order they were chosen. */
export interface SpoolChoice {
  colorHex?: string;
  materialType?: string;
  isStarterColor?: boolean;
  spoolIds: string[];
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  /** The first picture in its files. */
  picture?: string;
  choices: SpoolChoice[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

export interface ProjectWithFiles extends Project {
  /** In the order they were added. */
  files: ProjectFile[];
}

/** A `PROJECT#` item. Every change to the project or a file of it counts `version` up. */
interface ProjectItem extends Project {
  version: number;
}

const partition = (workspaceId: string) => `WORKSPACE#${workspaceId}`;
const projectKey = (workspaceId: string, projectId: string) => ({ PK: partition(workspaceId), SK: `PROJECT#${projectId}` });
const filePrefix = (projectId = '') => `PROJECTFILE#${projectId}${projectId && '#'}`;
const fileKey = (workspaceId: string, { projectId, id }: Pick<ProjectFile, 'projectId' | 'id'>) => ({ PK: partition(workspaceId), SK: filePrefix(projectId) + id });

/** How much the models of a workspace take together. */
const storageKey = (workspaceId: string) => ({ PK: partition(workspaceId), SK: 'MODELSTORAGE' });
const bytesOf = (files: ProjectFile[]) => files.reduce((sum, { modelBytes = 0 }) => sum + modelBytes, 0);

const storageFull = () => httpError(409, 'STORAGE_FULL', 'There is no room for this model. Remove files you no longer need and try again.');
const fileNotFound = () => httpError(404, 'NOT_FOUND', 'File not found');
const projectNotFound = () => httpError(404, 'NOT_FOUND', 'Project not found');

interface Filament {
  colorHex?: string | null;
  materialType?: string | null;
  isStarterColor?: boolean;
}
/** A color the slicer filled in isn't the same as one that was chosen, even when they look alike. */
const isSame = (a: Filament, b: Filament) =>
  (a.colorHex ?? null) === (b.colorHex ?? null) &&
  (a.materialType ?? null) === (b.materialType ?? null) &&
  (a.isStarterColor ?? false) === (b.isStarterColor ?? false);

const byAdded = (a: ProjectFile, b: ProjectFile) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id);

/** How often a bed is printed, at most when it isn't known which one it is. */
function copiesOf({ bedCount, copies: all, bedCopies: own = [] }: ProjectFile, bed?: number): number {
  if (bedCount === 1) return all;
  return (bed && own[bed - 1]) || Math.max(all, ...own);
}

/** No more printed than there are copies, and nothing about filaments or beds the file doesn't have. */
function checkedFile(file: ProjectFile): ProjectFile {
  const known = new Set(file.filaments.map((filament) => filament.index));
  const problems = [
    ...file.beds.flatMap((bed, i) =>
      bed.grams.some((used) => !known.has(used.index)) ? [{ field: `beds.${i}.grams`, message: "is for a filament this file doesn't have" }] : [],
    ),
    ...file.beds.flatMap(({ number = 1 }, i) =>
      number > file.bedCount ? [{ field: `beds.${i}.number`, message: "is a bed this file doesn't have" }] : [],
    ),
    ...file.filaments.flatMap(({ onBeds = [] }, i) =>
      onBeds.some((bed) => bed > file.bedCount) ? [{ field: `filaments.${i}.onBeds`, message: "has a bed this file doesn't have" }] : [],
    ),
    ...(file.bedCopies && file.bedCopies.length !== file.bedCount ? [{ field: 'bedCopies', message: 'must have one number for each bed of the file' }] : []),
  ];
  if (problems.length > 0) throw invalidInput(problems);
  return {
    ...file,
    printed: Math.min(file.printed, copiesOf(file)),
    beds: file.beds.map((bed) => ({ ...bed, printed: Math.min(bed.printed, copiesOf(file, bed.number)) })),
  };
}

/**
 * Projects: print files, what they need, and the spools chosen for it.
 *
 * A project is one item and each of its files another. They only change
 * together, in one transaction that checks the project's `version`: whoever
 * comes second starts over from what the first one saved, so no change is lost
 * and none is saved half.
 */
export class ProjectService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  /** Every project, changed last first. Pictures of files are left out: together they'd be too much for one answer. */
  async listProjects(workspaceId: string): Promise<ProjectWithFiles[]> {
    const [projects, files] = await Promise.all([this.query(workspaceId, 'PROJECT#'), this.query(workspaceId, filePrefix())]);
    const withoutPicture = files.map((item) => {
      const { picture: _picture, ...file } = omitDynamoKeys<ProjectFile>(item);
      return file;
    });
    return projects
      .map((item) => {
        const { version: _version, ...project } = omitDynamoKeys<ProjectItem>(item);
        return { ...project, files: withoutPicture.filter(({ projectId }) => projectId === project.id).sort(byAdded) };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProject(workspaceId: string, projectId: string): Promise<ProjectWithFiles | null> {
    const found = await this.read(workspaceId, projectId);
    return found && { ...found.project, files: found.files };
  }

  async createProject(workspaceId: string, { name }: ProjectInput, createdBy: string): Promise<ProjectWithFiles> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const project: Project = { id, workspaceId, name, choices: [], createdAt: now, createdBy, updatedAt: now };
    await this.table.put({
      Item: { ...project, version: 1, ...projectKey(workspaceId, id), type: 'PROJECT' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    logger.info('Project created', { workspaceId, projectId: id });
    return { ...project, files: [] };
  }

  async renameProject(workspaceId: string, projectId: string, { name }: ProjectInput): Promise<Project> {
    const { files: _files, removed: _removed, ...project } = await this.change(workspaceId, projectId, (current) => ({ ...current, name }));
    return project;
  }

  /** Deletes a project and its files, which it returns. The spools chosen for it stay as they are. */
  async deleteProject(workspaceId: string, projectId: string): Promise<ProjectFile[]> {
    const { removed } = await this.change(workspaceId, projectId, () => null);
    logger.info('Project deleted', { workspaceId, projectId });
    return removed;
  }

  async getFile(workspaceId: string, projectId: string, fileId: string): Promise<ProjectFile> {
    const file = await this.findFile(workspaceId, projectId, fileId);
    if (!file) throw fileNotFound();
    return file;
  }

  /** Only this one: a project has up to a picture for every file. Null when it's gone. */
  async findFile(workspaceId: string, projectId: string, fileId: string): Promise<ProjectFile | null> {
    const item = await this.table.get({ Key: fileKey(workspaceId, { projectId, id: fileId }), ConsistentRead: true });
    return item ? omitDynamoKeys<ProjectFile>(item) : null;
  }

  /** Refuses a model that the workspace has no room for. */
  async requireRoomFor(workspaceId: string, bytes: number): Promise<void> {
    const item = await this.table.get({ Key: storageKey(workspaceId), ConsistentRead: true });
    const used = (item?.bytes as number | undefined) ?? 0;
    if (used + bytes > LIMITS.workspaceModelBytes) throw storageFull();
  }

  /** Saves that the model of a file is stored. Refused when the workspace has no room for it. */
  async setModel(workspaceId: string, projectId: string, fileId: string, modelBytes: number): Promise<ProjectFile> {
    return this.changeOne(workspaceId, projectId, fileId, (file) => ({ ...file, modelBytes }));
  }

  /** Adds what was read from a file, in the place of the ones it `replaces`. Those are returned too. */
  async addFile(workspaceId: string, projectId: string, { replaces, ...input }: NewFile, addedBy: string): Promise<{ file: ProjectFile; replaced: ProjectFile[] }> {
    const file = checkedFile({ ...input, id: randomUUID(), projectId, addedAt: new Date().toISOString(), addedBy });
    const { removed } = await this.change(workspaceId, projectId, (current) => {
      const files = [...current.files.filter(({ id }) => !replaces.includes(id)), file];
      if (files.length > LIMITS.projectFiles) throw httpError(409, 'PROJECT_FULL', `A project can have at most ${LIMITS.projectFiles} files.`);
      return { ...current, files };
    });
    return { file, replaced: removed };
  }

  /** Changes how often a file is printed, how much of it is done, its sliced files, or the beds its filaments are on. */
  async updateFile(workspaceId: string, projectId: string, fileId: string, { filamentBeds, ...updates }: FileChange): Promise<ProjectFile> {
    const changes = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
    return this.changeOne(workspaceId, projectId, fileId, (file) => {
      if (filamentBeds && filamentBeds.length !== file.filaments.length) {
        throw invalidInput([{ field: 'filamentBeds', message: 'must have one list for each filament of the file' }]);
      }
      const filaments = filamentBeds ? file.filaments.map((filament, i) => ({ ...filament, onBeds: filamentBeds[i] })) : file.filaments;
      return checkedFile({ ...file, ...changes, filaments });
    });
  }

  private async changeOne(workspaceId: string, projectId: string, fileId: string, edit: (file: ProjectFile) => ProjectFile): Promise<ProjectFile> {
    const { files } = await this.change(workspaceId, projectId, (current) => {
      if (!current.files.some(({ id }) => id === fileId)) throw fileNotFound();
      return { ...current, files: current.files.map((file) => (file.id === fileId ? edit(file) : file)) };
    });
    return files.find(({ id }) => id === fileId)!;
  }

  /** Removes a file from its project, and returns it. */
  async deleteFile(workspaceId: string, projectId: string, fileId: string): Promise<ProjectFile> {
    const { removed } = await this.change(workspaceId, projectId, (current) => {
      const files = current.files.filter(({ id }) => id !== fileId);
      if (files.length === current.files.length) throw fileNotFound();
      return { ...current, files };
    });
    return removed[0];
  }

  /**
   * Sets the spools for one filament, or corrects its color and material in
   * every file. A corrected filament keeps its spools, and its color counts as
   * chosen from then on, also when it stays the same. When the project had
   * the corrected one already, the two become one, with the spools of both.
   */
  async changeFilament(workspaceId: string, projectId: string, { spoolIds, correction, ...filament }: FilamentChange): Promise<void> {
    await this.change(workspaceId, projectId, (current) => {
      if (!current.files.some(({ filaments }) => filaments.some((other) => isSame(other, filament)))) {
        throw httpError(409, 'FILAMENT_CHANGED', 'This filament was just corrected or removed. Check the project and try again.');
      }
      const chosen = (wanted: Filament) => current.choices.find((choice) => isSame(choice, wanted))?.spoolIds ?? [];
      const others = (...left: Filament[]) => current.choices.filter((choice) => !left.some((one) => isSame(one, choice)));
      const named = ({ colorHex, materialType: material, isStarterColor }: Filament) => ({
        ...(colorHex ? { colorHex } : {}),
        ...(material ? { materialType: material } : {}),
        ...(isStarterColor ? { isStarterColor } : {}),
      });

      if (!correction) return { ...current, choices: [...others(filament), { ...named(filament), spoolIds: spoolIds! }] };
      if (isSame(correction, filament)) return current;
      const together = [...new Set([...chosen(correction), ...chosen(filament)])].slice(0, LIMITS.filamentSpools);
      return {
        ...current,
        choices: [...others(filament, correction), { ...named(correction), spoolIds: together }],
        files: current.files.map((file) =>
          file.filaments.some((other) => isSame(other, filament))
            ? {
                ...file,
                filaments: file.filaments.map((other) => {
                  if (!isSame(other, filament)) return other;
                  const { index: place, parts, onBeds } = other;
                  return { index: place, ...named(correction), parts, ...(onBeds ? { onBeds } : {}) };
                }),
              }
            : file,
        ),
      };
    });
  }

  /** Keeps the total of what is stored right, in the same transaction as what changes it. */
  private async storageChange(workspaceId: string, bytes: number): Promise<TransactOperation[]> {
    if (bytes === 0) return [];
    if (bytes > 0) await this.requireRoomFor(workspaceId, bytes);
    return [
      {
        Update: {
          Key: storageKey(workspaceId),
          UpdateExpression: 'ADD #bytes :bytes SET #type = :type',
          ConditionExpression: 'attribute_not_exists(#bytes) OR #bytes <= :room',
          ExpressionAttributeNames: { '#bytes': 'bytes', '#type': 'type' },
          ExpressionAttributeValues: { ':bytes': bytes, ':room': LIMITS.workspaceModelBytes - bytes, ':type': 'MODELSTORAGE' },
        },
      },
    ];
  }

  private query(workspaceId: string, skPrefix: string) {
    return this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': skPrefix },
      ConsistentRead: true,
    });
  }

  private async read(workspaceId: string, projectId: string): Promise<{ project: Project; files: ProjectFile[]; version: number } | null> {
    // One after the other: files read before the version could be older than it says.
    const item = await this.table.get({ Key: projectKey(workspaceId, projectId), ConsistentRead: true });
    if (!item) return null;
    const files = await this.query(workspaceId, filePrefix(projectId));
    const { version, ...project } = omitDynamoKeys<ProjectItem>(item);
    return { project, version, files: files.map((file) => omitDynamoKeys<ProjectFile>(file)).sort(byAdded) };
  }

  /**
   * Saves what `edit` makes of the project as it is now, or deletes it for
   * `null`. Started over when someone else saved first, so `edit` must only
   * depend on what it gets. Files it returns untouched aren't written again.
   * `removed` has the files that are no longer there.
   */
  private async change(
    workspaceId: string,
    projectId: string,
    edit: (current: ProjectWithFiles) => ProjectWithFiles | null,
  ): Promise<ProjectWithFiles & { removed: ProjectFile[] }> {
    for (let attempt = 1; ; attempt++) {
      const before = await this.read(workspaceId, projectId);
      if (!before) throw projectNotFound();
      const current = { ...before.project, files: before.files };
      const edited = edit(current);
      if (edited === current) return { ...current, removed: [] };

      const { files: nextFiles, ...rest } = edited ?? { ...current, files: [] };
      const project: Project = {
        ...rest,
        picture: nextFiles.find(({ picture }) => picture)?.picture,
        // Only for filaments the project still needs.
        choices: rest.choices.filter(
          (choice) => choice.spoolIds.length > 0 && nextFiles.some(({ filaments }) => filaments.some((filament) => isSame(filament, choice))),
        ),
        updatedAt: new Date().toISOString(),
      };
      if (!project.picture) delete project.picture;

      const removed = before.files.filter(({ id }) => !nextFiles.some((file) => file.id === id));
      const ifUnchanged = { ConditionExpression: '#version = :version', ExpressionAttributeNames: { '#version': 'version' }, ExpressionAttributeValues: { ':version': before.version } };
      const key = projectKey(workspaceId, projectId);
      const operations: TransactOperation[] = [
        edited
          ? { Put: { Item: { ...project, version: before.version + 1, ...key, type: 'PROJECT' }, ...ifUnchanged } }
          : { Delete: { Key: key, ...ifUnchanged } },
        ...nextFiles
          .filter((file) => !before.files.includes(file))
          .map((file) => ({ Put: { Item: { ...file, ...fileKey(workspaceId, file), type: 'PROJECTFILE' } } })),
        ...removed.map((file) => ({ Delete: { Key: fileKey(workspaceId, file) } })),
        ...(await this.storageChange(workspaceId, bytesOf(nextFiles) - bytesOf(before.files))),
      ];
      try {
        await this.table.transactWrite(operations);
        return { ...project, files: nextFiles, removed };
      } catch (err) {
        if (!isTransactionOutdated(err)) throw err;
        if (attempt >= MAX_ATTEMPTS) throw httpError(409, 'PROJECT_CHANGED', 'This project was just changed. Check it and try again.');
      }
    }
  }
}

traceMethods(ProjectService, logger, 'ProjectService');

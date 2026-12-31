import { httpError } from 'domain-errors';
import { identifier, LIMITS, z } from 'input-validation';
import { createLogger, traceMethods } from 'logger';
import * as modelStore from 'model-store';
import type { UploadForm } from 'model-store';

const logger = createLogger('model-service');

/** What asking to upload a model takes: exactly how large it is, which S3 holds the browser to. */
export const modelUploadSchema = z.strictObject({ bytes: z.int().min(1).max(LIMITS.modelBytes) });
export type ModelUpload = z.output<typeof modelUploadSchema>;

/** What the cleanup function is started with. */
export const modelCleanupSchema = z.strictObject({ workspaceId: identifier() });

/** The part of a project's file that says where its model is. */
export interface ModelOf {
  id: string;
  projectId: string;
  modelBytes?: number;
}

type ModelStore = Pick<typeof modelStore, 'uploadForm' | 'downloadLink' | 'move' | 'remove' | 'removeFolder'>;

const folderOf = (workspaceId: string) => `workspaces/${workspaceId}/`;
/** Always made from the checked workspace and a saved file, never taken from a request. */
const keyOf = (workspaceId: string, { projectId, id }: ModelOf) => `${folderOf(workspaceId)}projects/${projectId}/${id}`;
/** Where uploads land. S3 empties it by itself, so one that nobody finished doesn't stay. */
const pendingKeyOf = (workspaceId: string, file: ModelOf) => `pending/${keyOf(workspaceId, file)}`;

/**
 * The models people can look at in 3D: files in a private bucket, with a folder
 * per workspace. A browser uploads and downloads them itself, with a link this
 * makes for one file. How much a workspace has stored is kept with its projects.
 */
export class ModelService {
  private readonly store: ModelStore;

  constructor({ store }: { store?: ModelStore } = {}) {
    this.store = store ?? modelStore;
  }

  /** `used` is what the workspace has stored so far. */
  async startUpload(workspaceId: string, file: ModelOf, { bytes }: ModelUpload, used: number): Promise<UploadForm> {
    if (file.modelBytes) throw httpError(409, 'MODEL_STORED', 'The model of this file is stored already.');
    if (used + bytes > LIMITS.workspaceModelBytes) throw httpError(409, 'STORAGE_FULL', 'There is no room for this model. Remove files you no longer need and try again.');
    return this.store.uploadForm(pendingKeyOf(workspaceId, file), bytes);
  }

  /** Puts an uploaded model in its place, and says how large it is. */
  async finishUpload(workspaceId: string, file: ModelOf): Promise<number> {
    const bytes = await this.store.move(pendingKeyOf(workspaceId, file), keyOf(workspaceId, file));
    if (bytes === null) throw httpError(409, 'MODEL_NOT_UPLOADED', "The model isn't uploaded yet.");
    return bytes;
  }

  async linkTo(workspaceId: string, file: ModelOf): Promise<string> {
    if (!file.modelBytes) throw httpError(404, 'NOT_FOUND', 'This file has no model to show.');
    return this.store.downloadLink(keyOf(workspaceId, file));
  }

  /**
   * Deletes the models of files that are gone. Their project has already
   * changed, so a failure is logged and doesn't fail the request.
   */
  async remove(workspaceId: string, files: ModelOf[]): Promise<void> {
    const keys = files.filter(({ modelBytes }) => modelBytes).map((file) => keyOf(workspaceId, file));
    if (keys.length === 0) return;
    try {
      await this.store.remove(keys);
    } catch (err) {
      logger.error('Files removed, but their models are still stored', { workspaceId, keys, error: (err as Error)?.message });
    }
  }

  /** Deletes every model of a workspace, and what was still being uploaded. */
  async removeWorkspace(workspaceId: string): Promise<void> {
    let removed = 0;
    for (const folder of [folderOf(workspaceId), `pending/${folderOf(workspaceId)}`]) removed += await this.store.removeFolder(folder);
    logger.info('Models of a workspace deleted', { workspaceId, removed });
  }
}

traceMethods(ModelService, logger, 'ModelService');

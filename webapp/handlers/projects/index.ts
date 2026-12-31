import { correlationIdFor } from 'event-utils';
import { errorResponse, requestError, statusSummary } from 'http-response';
import { runWithCorrelationId, traceRequest } from 'logger';
import { logger } from './util/logger.js';
import { inputsOf } from './util/inputs.js';
import type { ProjectsEvent, Response } from './types.js';

import { handleListProjects } from './orchestrators/handleListProjects.js';
import { handleCreateProject } from './orchestrators/handleCreateProject.js';
import { handleGetProject } from './orchestrators/handleGetProject.js';
import { handleRenameProject } from './orchestrators/handleRenameProject.js';
import { handleDeleteProject } from './orchestrators/handleDeleteProject.js';
import { handleAddFile } from './orchestrators/handleAddFile.js';
import { handleUpdateFile } from './orchestrators/handleUpdateFile.js';
import { handleDeleteFile } from './orchestrators/handleDeleteFile.js';
import { handleStartModelUpload } from './orchestrators/handleStartModelUpload.js';
import { handleFinishModelUpload } from './orchestrators/handleFinishModelUpload.js';
import { handleGetModelLink } from './orchestrators/handleGetModelLink.js';
import { handleChangeFilament } from './orchestrators/handleChangeFilament.js';

const ROUTE = {
  projects: /^\/workspaces\/[^/]+\/projects$/,
  project: /^\/workspaces\/[^/]+\/projects\/[^/]+$/,
  files: /^\/workspaces\/[^/]+\/projects\/[^/]+\/files$/,
  file: /^\/workspaces\/[^/]+\/projects\/[^/]+\/files\/[^/]+$/,
  model: /^\/workspaces\/[^/]+\/projects\/[^/]+\/files\/[^/]+\/model$/,
  filament: /^\/workspaces\/[^/]+\/projects\/[^/]+\/filament$/,
};

const KNOWN_PATHS = Object.values(ROUTE);

/** Web layer for a workspace's projects: one correlation ID per call, and one catch for whatever a route throws. */
export const handler = (event: ProjectsEvent): Promise<Response> => {
  const correlationId = correlationIdFor(event);
  const request = { method: event.requestContext.http.method, path: event.rawPath };
  return runWithCorrelationId(correlationId, () =>
    traceRequest(logger, request, () => route(event, correlationId), statusSummary),
  );
};

async function route(event: ProjectsEvent, correlationId: string): Promise<Response> {
  const method = event.requestContext.http.method;
  const url = event.rawPath;
  const { userId } = event.requestContext.authorizer.lambda;
  const read = inputsOf(event);

  // The client-facing message when a route fails unexpectedly.
  let failure = 'Internal server error';

  try {
    if (ROUTE.projects.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to list projects';
        const { path } = read('GET /workspaces/{workspaceId}/projects');
        return await handleListProjects(correlationId, path.workspaceId);
      }
      if (method === 'POST') {
        failure = 'Failed to add project';
        const { path, body } = read('POST /workspaces/{workspaceId}/projects');
        return await handleCreateProject(correlationId, path.workspaceId, body, userId);
      }
    }

    if (ROUTE.project.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to load project';
        const { path } = read('GET /workspaces/{workspaceId}/projects/{projectId}');
        return await handleGetProject(correlationId, path.workspaceId, path.projectId);
      }
      if (method === 'PATCH') {
        failure = 'Failed to rename project';
        const { path, body } = read('PATCH /workspaces/{workspaceId}/projects/{projectId}');
        return await handleRenameProject(correlationId, path.workspaceId, path.projectId, body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to delete project';
        const { path } = read('DELETE /workspaces/{workspaceId}/projects/{projectId}');
        return await handleDeleteProject(correlationId, path.workspaceId, path.projectId);
      }
    }

    if (ROUTE.files.test(url) && method === 'POST') {
      failure = 'Failed to add file';
      const { path, body } = read('POST /workspaces/{workspaceId}/projects/{projectId}/files');
      return await handleAddFile(correlationId, path.workspaceId, path.projectId, body, userId);
    }

    if (ROUTE.file.test(url)) {
      if (method === 'PATCH') {
        failure = 'Failed to update file';
        const { path, body } = read('PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}');
        return await handleUpdateFile(correlationId, path.workspaceId, path.projectId, path.fileId, body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to remove file';
        const { path } = read('DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}');
        return await handleDeleteFile(correlationId, path.workspaceId, path.projectId, path.fileId);
      }
    }

    if (ROUTE.model.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to load model';
        const { path } = read('GET /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model');
        return await handleGetModelLink(correlationId, path.workspaceId, path.projectId, path.fileId);
      }
      if (method === 'POST') {
        failure = 'Failed to upload model';
        const { path, body } = read('POST /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model');
        return await handleStartModelUpload(correlationId, path.workspaceId, path.projectId, path.fileId, body);
      }
      if (method === 'PUT') {
        failure = 'Failed to upload model';
        const { path } = read('PUT /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model');
        return await handleFinishModelUpload(correlationId, path.workspaceId, path.projectId, path.fileId);
      }
    }

    if (ROUTE.filament.test(url) && method === 'PUT') {
      failure = 'Failed to change filament';
      const { path, body } = read('PUT /workspaces/{workspaceId}/projects/{projectId}/filament');
      return await handleChangeFilament(correlationId, path.workspaceId, path.projectId, body);
    }

    // A known resource with an unsupported method is a 405; anything else a 404.
    if (KNOWN_PATHS.some((pattern) => pattern.test(url))) {
      logger.warning('Method not allowed', { method, path: url });
      return requestError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', correlationId);
    }

    logger.warning('No route matched', { method, path: url });
    return requestError(404, 'NOT_FOUND', 'Not found', correlationId);
  } catch (err) {
    const response = errorResponse(err, failure, correlationId);
    const { statusCode } = response;
    if (statusCode >= 500) {
      logger.error('Projects request failed', { method, path: url, error: (err as Error)?.message });
    } else {
      logger.warning('Projects request rejected', { method, path: url, statusCode, reason: (err as Error)?.message });
    }
    return response;
  }
}

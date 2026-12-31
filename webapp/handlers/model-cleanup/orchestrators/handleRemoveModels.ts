import { parseInput } from 'input-validation';
import { traceAsync } from 'logger';
import { ModelService, modelCleanupSchema } from 'model-service';
import { logger } from '../util/logger.js';

const modelService = new ModelService();

/** Deletes every stored model of a workspace that is being deleted. */
export const handleRemoveModels = traceAsync(logger, 'orchestrator', 'handleRemoveModels', async (event: unknown): Promise<void> => {
  const { workspaceId } = parseInput(modelCleanupSchema, event);
  await modelService.removeWorkspace(workspaceId);
});

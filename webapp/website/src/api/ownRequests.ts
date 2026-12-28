/**
 * The IDs of the requests this page made itself. Live updates carry the ID of
 * the request that caused them, and the page already has what its own changed.
 */
const recent = new Set<string>();
const KEEP = 100;

export function rememberOwnRequest(response: Response) {
  const id = response.headers.get('X-Correlation-Id');
  if (!id) return;
  recent.add(id);
  if (recent.size > KEEP) recent.delete(recent.values().next().value!);
}

export const isOwnRequest = (id: string | undefined) => id !== undefined && recent.has(id);

interface FailedQuery {
  isError: boolean;
  refetch: () => unknown;
}

/** Gets again what didn't load, and leaves alone what did. */
export function retryFailed(queries: FailedQuery[]) {
  for (const query of queries) if (query.isError) void query.refetch();
}

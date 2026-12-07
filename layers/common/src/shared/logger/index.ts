import { AsyncLocalStorage } from 'async_hooks';

type Level = 'INFO' | 'WARN' | 'ERROR';
type Meta = Record<string, unknown>;

/**
 * The current request's correlation ID. A web layer starts it once per
 * request with runWithCorrelationId; it then follows every await and
 * Promise.all branch of that request, so code at any depth (orchestrators,
 * services, the data tier) logs under it without being passed it.
 */
const requestContext = new AsyncLocalStorage<{ correlationId: string }>();

/** Runs `fn` as one request: every log line written during it carries `correlationId`. */
export function runWithCorrelationId<T>(correlationId: string, fn: () => Promise<T>): Promise<T> {
  return requestContext.run({ correlationId }, fn);
}

/** The correlation ID of the request in progress, or undefined outside one. */
export function currentCorrelationId(): string | undefined {
  return requestContext.getStore()?.correlationId;
}

function write(level: Level, message: string, service: string, meta?: Meta) {
  const correlationId = currentCorrelationId();
  console.log(
    JSON.stringify({
      level,
      message,
      service,
      ...(correlationId ? { correlationId } : {}),
      timestamp: new Date().toISOString(),
      // Last, so an explicit correlationId (code running outside a request) wins.
      ...meta,
    }),
  );
}

export interface ServiceLogger {
  info(message: string, meta?: Meta): void;
  warning(message: string, meta?: Meta): void;
  error(message: string, meta?: Meta): void;
}

/**
 * Module-scope logger for a service or a handler's web/orchestration layers,
 * created once at cold start. Each line carries the current request's
 * correlation ID automatically (see runWithCorrelationId).
 */
export function createLogger(service: string): ServiceLogger {
  return {
    info: (message, meta) => write('INFO', message, service, meta),
    warning: (message, meta) => write('WARN', message, service, meta),
    error: (message, meta) => write('ERROR', message, service, meta),
  };
}

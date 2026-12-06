type Level = 'INFO' | 'WARN' | 'ERROR';
type Meta = Record<string, unknown>;

function write(level: Level, message: string, base: Meta, meta?: Meta) {
  console.log(JSON.stringify({
    level,
    message,
    ...base,
    timestamp: new Date().toISOString(),
    ...meta,
  }));
}

export class Logger {
  constructor(private correlationId: string) {}

  info(message: string, meta?: Meta) {
    write('INFO', message, { correlationId: this.correlationId }, meta);
  }

  warning(message: string, meta?: Meta) {
    write('WARN', message, { correlationId: this.correlationId }, meta);
  }

  error(message: string, meta?: Meta) {
    write('ERROR', message, { correlationId: this.correlationId }, meta);
  }
}

export interface ServiceLogger {
  info(message: string, meta?: Meta): void;
  warning(message: string, meta?: Meta): void;
  error(message: string, meta?: Meta): void;
}

/**
 * Module-scope logger for a service or a handler's web/orchestration layers,
 * created once at cold start. Unlike `Logger`, it isn't bound to one request:
 * pass `correlationId` in `meta` on each call.
 */
export function createLogger(service: string): ServiceLogger {
  return {
    info: (message, meta) => write('INFO', message, { service }, meta),
    warning: (message, meta) => write('WARN', message, { service }, meta),
    error: (message, meta) => write('ERROR', message, { service }, meta),
  };
}

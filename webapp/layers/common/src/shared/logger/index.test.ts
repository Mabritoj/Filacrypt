import { createLogger, currentCorrelationId, runWithCorrelationId, traceAsync, traceMethods, traceRequest } from './index.js';

test('writes one structured JSON line with level, message, service, timestamp and metadata', () => {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

  createLogger('spool-service').info('hello', { correlationId: 'cid-1', foo: 'bar' });

  expect(logSpy).toHaveBeenCalledTimes(1);
  const logged = JSON.parse(logSpy.mock.calls[0][0] as string);
  expect(logged).toMatchObject({ level: 'INFO', message: 'hello', service: 'spool-service', correlationId: 'cid-1', foo: 'bar' });
  expect(typeof logged.timestamp).toBe('string');

  logSpy.mockRestore();
});

test('createLogger() tags every line with the service and takes correlationId per call', () => {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  const logger = createLogger('spool-service');

  logger.info('created', { correlationId: 'cid-1', spoolId: 's1' });
  logger.warning('careful', { correlationId: 'cid-2' });
  logger.error('broken');

  const lines = logSpy.mock.calls.map((call) => JSON.parse(call[0] as string));
  expect(lines[0]).toMatchObject({ level: 'INFO', message: 'created', service: 'spool-service', correlationId: 'cid-1', spoolId: 's1' });
  expect(lines[1]).toMatchObject({ level: 'WARN', service: 'spool-service', correlationId: 'cid-2' });
  expect(lines[2]).toMatchObject({ level: 'ERROR', service: 'spool-service' });

  logSpy.mockRestore();
});

describe('request context', () => {
  const lines = (spy: jest.SpyInstance) => spy.mock.calls.map((call) => JSON.parse(call[0] as string));
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => logSpy.mockRestore());

  test('every line written inside runWithCorrelationId carries the ID, from any logger', async () => {
    const web = createLogger('web');
    const service = createLogger('spool-service');

    await runWithCorrelationId('req-1', async () => {
      web.info('start');
      await new Promise((resolve) => setTimeout(resolve, 1));
      service.warning('after an await');
      await Promise.all([1, 2].map(async (n) => service.info(`branch ${n}`)));
    });

    expect(lines(logSpy).map((line) => [line.service, line.correlationId])).toEqual([
      ['web', 'req-1'],
      ['spool-service', 'req-1'],
      ['spool-service', 'req-1'],
      ['spool-service', 'req-1'],
    ]);
  });

  test('returns what the function returns, and rethrows what it throws', async () => {
    await expect(runWithCorrelationId('req-1', async () => 42)).resolves.toBe(42);
    await expect(
      runWithCorrelationId('req-1', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  test('overlapping requests never see each other\'s ID', async () => {
    const logger = createLogger('svc');
    const run = (id: string, waitMs: number) =>
      runWithCorrelationId(id, async () => {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        logger.info(id);
        return currentCorrelationId();
      });

    const results = await Promise.all([run('a', 5), run('b', 1)]);

    expect(results).toEqual(['a', 'b']);
    expect(lines(logSpy).map((line) => [line.message, line.correlationId])).toEqual([
      ['b', 'b'],
      ['a', 'a'],
    ]);
  });

  test('outside a request there is no ID', () => {
    createLogger('svc').info('cold start');

    expect(currentCorrelationId()).toBeUndefined();
    expect(lines(logSpy)[0]).not.toHaveProperty('correlationId');
  });

  test('an explicit correlationId in the metadata still wins', async () => {
    await runWithCorrelationId('req-1', async () => createLogger('svc').info('x', { correlationId: 'override' }));

    expect(lines(logSpy)[0].correlationId).toBe('override');
  });
});

describe('tracing: an entry and a finish line per step', () => {
  let logSpy: jest.SpyInstance;
  const lines = () => logSpy.mock.calls.map((call) => JSON.parse(call[0] as string));
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => logSpy.mockRestore());

  const logger = createLogger('svc');

  test('traceAsync logs start and finish (ok, duration) and returns the result', async () => {
    const step = traceAsync(logger, 'orchestrator', 'handleThing', async (a: number, b: number) => a + b);

    await expect(runWithCorrelationId('req-1', () => step(2, 3))).resolves.toBe(5);

    expect(lines()).toEqual([
      expect.objectContaining({ message: 'handleThing started', service: 'svc', correlationId: 'req-1', layer: 'orchestrator', step: 'handleThing', phase: 'start' }),
      expect.objectContaining({ message: 'handleThing finished', layer: 'orchestrator', step: 'handleThing', phase: 'end', outcome: 'ok', durationMs: expect.any(Number) }),
    ]);
  });

  test('traceAsync marks a failure on the finish line, at info level, and rethrows', async () => {
    const step = traceAsync(logger, 'data', 'dynamodb.get', async () => {
      throw Object.assign(new Error('throttled'), { name: 'ThrottlingException' });
    });

    await expect(step()).rejects.toThrow('throttled');

    expect(lines()[1]).toMatchObject({ level: 'INFO', phase: 'end', outcome: 'error', errorName: 'ThrottlingException', errorMessage: 'throttled' });
  });

  test('traceAsync returns a real async function (orchestrators must stay async)', () => {
    expect(traceAsync(logger, 'orchestrator', 'x', async () => 1).constructor.name).toBe('AsyncFunction');
  });

  describe('traceMethods', () => {
    class Thing {
      constructor(private readonly base: number) {}
      async load(n: number) {
        return this.base + n;
      }
      validate(value: unknown) {
        if (value === undefined) throw new Error('required');
        return value;
      }
      relay() {
        // Not async, but returns a promise: still traced to the promise's end.
        return this.load(1);
      }
    }
    traceMethods(Thing, logger, 'Thing');

    test('wraps every method: async ones end when their promise settles, with `this` intact', async () => {
      await expect(new Thing(10).load(5)).resolves.toBe(15);

      expect(lines().map((line) => [line.message, line.layer, line.phase])).toEqual([
        ['Thing.load started', 'service', 'start'],
        ['Thing.load finished', 'service', 'end'],
      ]);
    });

    test('synchronous methods are traced too, including when they throw', () => {
      expect(new Thing(0).validate('ok')).toBe('ok');
      expect(() => new Thing(0).validate(undefined)).toThrow('required');

      expect(lines().map((line) => [line.message, line.outcome ?? null])).toEqual([
        ['Thing.validate started', null],
        ['Thing.validate finished', 'ok'],
        ['Thing.validate started', null],
        ['Thing.validate finished', 'error'],
      ]);
    });

    test('nested calls nest: the outer step finishes after the inner one', async () => {
      await new Thing(0).relay();

      expect(lines().map((line) => line.message)).toEqual([
        'Thing.relay started',
        'Thing.load started',
        'Thing.load finished',
        'Thing.relay finished',
      ]);
    });
  });

  test('traceRequest brackets a request with "Request started" / "Request completed"', async () => {
    await runWithCorrelationId('req-9', () =>
      traceRequest(logger, { method: 'GET', path: '/x' }, async () => ({ statusCode: 404 }), (res) => ({ status: res.statusCode })),
    );

    expect(lines()).toEqual([
      expect.objectContaining({ message: 'Request started', correlationId: 'req-9', layer: 'web', step: 'request', phase: 'start', method: 'GET', path: '/x' }),
      expect.objectContaining({ message: 'Request completed', correlationId: 'req-9', layer: 'web', phase: 'end', outcome: 'ok', status: 404, durationMs: expect.any(Number) }),
    ]);
  });

  test('traceRequest lets the summary mark an error outcome (a 500 response), and logs a thrown error', async () => {
    await traceRequest(logger, {}, async () => ({ statusCode: 500 }), (res) => ({ status: res.statusCode, outcome: 'error' }));
    await expect(
      traceRequest(logger, {}, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const ends = lines().filter((line) => line.phase === 'end');
    expect(ends).toEqual([
      expect.objectContaining({ outcome: 'error', status: 500 }),
      expect.objectContaining({ outcome: 'error', errorMessage: 'boom' }),
    ]);
  });
});

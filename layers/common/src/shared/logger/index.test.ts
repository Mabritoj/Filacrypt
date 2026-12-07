import { createLogger, currentCorrelationId, runWithCorrelationId } from './index.js';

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

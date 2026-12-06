import { Logger, createLogger } from './index.js';

test('writes structured JSON with the correlation id and level', () => {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  const logger = new Logger('test-correlation-id');

  logger.info('hello', { foo: 'bar' });

  expect(logSpy).toHaveBeenCalledTimes(1);
  const logged = JSON.parse(logSpy.mock.calls[0][0] as string);
  expect(logged).toMatchObject({
    level: 'INFO',
    message: 'hello',
    correlationId: 'test-correlation-id',
    foo: 'bar',
  });
  expect(typeof logged.timestamp).toBe('string');

  logSpy.mockRestore();
});

test('warning() and error() use the right level', () => {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  const logger = new Logger('cid');

  logger.warning('careful');
  logger.error('broken');

  const levels = logSpy.mock.calls.map((call) => JSON.parse(call[0] as string).level);
  expect(levels).toEqual(['WARN', 'ERROR']);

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

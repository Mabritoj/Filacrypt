import { isStorableNumber, omitDynamoKeys } from './index.js';

test('omitDynamoKeys strips the internal keys and keeps everything else', () => {
  const result = omitDynamoKeys<{ id: string; name: string }>({
    PK: 'WORKSPACE#ws-1',
    SK: 'SPOOL#spool-1',
    type: 'SPOOL',
    id: 'spool-1',
    name: 'Galaxy Black',
  });

  expect(result).toEqual({ id: 'spool-1', name: 'Galaxy Black' });
});

test.each([0, -5, 1.75, Number.MAX_SAFE_INTEGER])('isStorableNumber accepts %d', (value) => {
  expect(isStorableNumber(value)).toBe(true);
});

test.each([Infinity, -Infinity, NaN, 1e300, '5', null, undefined])('isStorableNumber rejects %p', (value) => {
  expect(isStorableNumber(value)).toBe(false);
});

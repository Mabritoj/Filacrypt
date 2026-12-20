import { omitDynamoKeys } from './index.js';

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

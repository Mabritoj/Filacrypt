import { downloadLink, move, remove, removeFolder, uploadForm } from './index.js';

const ORIGIN = 'https://test-models.s3.us-east-1.amazonaws.com';
let requests: string[];

/** Answers each request with the next of these. */
function answer(...answers: [status: number, body?: string, headers?: Record<string, string>][]) {
  requests = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    requests.push(`${init?.method} ${String(url).replace(ORIGIN, '')}`);
    const [status, body, headers] = answers.shift()!;
    return new Response(status === 204 ? null : (body ?? ''), { status, headers });
  });
}
const keys = (...names: string[]) => `<ListBucketResult>${names.map((name) => `<Contents><Key>${name}</Key></Contents>`).join('')}</ListBucketResult>`;

afterEach(() => jest.restoreAllMocks());

test('gives a browser what it needs to upload one file, and a link to download one', async () => {
  const { url, fields } = await uploadForm('pending/a', 58);
  expect(url).toBe(ORIGIN);
  expect(fields).toMatchObject({ key: 'pending/a', 'Content-Type': 'model/3mf', Policy: expect.any(String) });

  const link = new URL(await downloadLink('workspaces/a'));
  expect(link.origin + link.pathname).toBe(`${ORIGIN}/workspaces/a`);
  // Saved and never opened, whatever is in it.
  expect(Object.fromEntries(link.searchParams)).toMatchObject({ 'response-content-disposition': 'attachment', 'X-Amz-Expires': '300' });
});

test('moves a file', async () => {
  answer([200, '', { 'content-length': '58', etag: '"abc"' }], [200, '<CopyObjectResult/>'], [204]);
  expect(await move('pending/a', 'a')).toBe(58);
  expect(jest.mocked(fetch).mock.calls[1][1]!.headers).toMatchObject({ 'x-amz-copy-source': '/test-models/pending/a', 'x-amz-copy-source-if-match': '"abc"' });
  expect(requests).toEqual(['HEAD /pending/a', 'PUT /a', 'DELETE /pending/a']);
});

test('has moved a file also when the first one can’t be deleted: S3 clears that up', async () => {
  answer([200, '', { 'content-length': '58' }], [200, '<CopyObjectResult/>'], [503]);
  expect(await move('pending/a', 'a')).toBe(58);
});

test.each([403, 404])('says when there is no such file (%i)', async (status) => {
  answer([status]);
  expect(await move('pending/a', 'a')).toBeNull();
});

test('keeps the file when copying it fails halfway, which S3 answers with a 200', async () => {
  answer([200, '', { 'content-length': '58' }], [200, '<Error><Code>InternalError</Code></Error>']);
  await expect(move('pending/a', 'a')).rejects.toThrow("S3 didn't copy the file");
  expect(requests).toHaveLength(2);
});

test('deletes files, and everything in a folder however many pages that is', async () => {
  answer([204], [204]);
  await remove(['a', 'b']);
  expect(requests).toEqual(['DELETE /a', 'DELETE /b']);

  answer([200, keys('w/1', 'w/2')], [204], [204], [200, keys('w/3')], [204], [200, keys()]);
  expect(await removeFolder('w/')).toBe(3);
  expect(requests).toEqual(['GET /?list-type=2&prefix=w%2F', 'DELETE /w/1', 'DELETE /w/2', 'GET /?list-type=2&prefix=w%2F', 'DELETE /w/3', 'GET /?list-type=2&prefix=w%2F']);
});

test('fails when S3 refuses', async () => {
  answer([403, '<Code>AccessDenied</Code>']);
  await expect(removeFolder('w/')).rejects.toThrow('S3 answered 403: <Code>AccessDenied</Code>');
});

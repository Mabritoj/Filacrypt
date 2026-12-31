import { signedForm, signedHeaders, signedLink } from './index.js';

// The expected signatures were made with AWS's own SDK for the same requests.
const CREDENTIALS = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'an-example-secret', sessionToken: 'an-example/token+=' };
const NOW = new Date('2026-12-31T12:00:00.000Z');
const BUCKET = 'https://a-bucket.s3.us-east-1.amazonaws.com';
const signatureOf = (headers: Record<string, string>) => headers.authorization.split('Signature=')[1];

test('signs a request with a body', () => {
  const headers = signedHeaders(
    { method: 'POST', url: 'https://events.test/event', headers: { 'content-type': 'application/json' }, body: '{"channel":"/users/a"}', service: 'appsync', region: 'us-east-1' },
    { ...CREDENTIALS, sessionToken: 'an-example-token' },
    new Date('2026-12-28T12:00:00.000Z'),
  );
  expect(headers).toEqual({
    'content-type': 'application/json',
    'x-amz-date': '20261228T120000Z',
    'x-amz-security-token': 'an-example-token',
    authorization:
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261228/us-east-1/appsync/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=de89618f66363ef0f7efa57b1749b21df46485b7530d09006cf2fb58c09590c6',
  });
});

test.each([
  ['with a query', 'GET', '/?list-type=2&prefix=workspaces%2Fws-1%2F', {}, '549445460082ed27da4040aca85fe1651a361fddc1a211ac73e1751e2bfda8fb'],
  ['with a header of its own', 'PUT', '/workspaces/a%3Ab', { 'x-amz-copy-source': '/a-bucket/pending/x' }, '3896842e53f5f7bb21feba153d52a0f22983f63425b2983192ddbac13138453c'],
])('signs a request to S3 %s', (_what, method, path, headers, expected) => {
  expect(signatureOf(signedHeaders({ method, url: BUCKET + path, headers, service: 's3', region: 'us-east-1' }, CREDENTIALS, NOW))).toBe(expected);
});

test('makes a link that works for a while', () => {
  // The SDK adds the last two by itself.
  const url = `${BUCKET}/workspaces/ws-1/projects/p-1/f-1?response-content-disposition=attachment&response-content-type=model%2F3mf&x-id=GetObject&X-Amz-Content-Sha256=UNSIGNED-PAYLOAD`;
  const link = new URL(signedLink({ url, seconds: 300, service: 's3', region: 'us-east-1' }, CREDENTIALS, NOW));
  expect(link.searchParams.get('X-Amz-Signature')).toBe('446aed373e08aedd745a566736476e189c945f1d346aac108b915be177f354de');
  expect(link.searchParams.get('X-Amz-Expires')).toBe('300');
});

test('makes a form for one file of one size', () => {
  const form = signedForm({ bucket: 'a-bucket', key: 'pending/f-1', contentType: 'model/3mf', bytes: 5, seconds: 900, region: 'us-east-1' }, CREDENTIALS, NOW);
  const { expiration, conditions } = JSON.parse(Buffer.from(form.Policy, 'base64').toString());
  expect(expiration).toBe('2026-12-31T12:15:00.000Z');
  expect(conditions).toContainEqual(['content-length-range', 5, 5]);
  expect(conditions).toContainEqual({ bucket: 'a-bucket' });
  // S3 refuses a field that the policy doesn't mention.
  const { Policy: _policy, 'X-Amz-Signature': signature, ...fields } = form;
  for (const [name, value] of Object.entries(fields)) expect(conditions).toContainEqual({ [name]: value });
  expect(signature).toBe('0ce88ed84569fb3bffb373643aa06d60ff5f0df484f6b943a491beda5880f228');
});

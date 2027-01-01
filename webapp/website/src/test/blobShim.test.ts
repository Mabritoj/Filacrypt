import { expect, it } from 'vitest';

it('a file can be the body of a response', async () => {
  const response = new Response(new Blob(['abc'], { type: 'text/plain' }), { status: 201 });
  expect(response).toBeInstanceOf(Response);
  expect(response.status).toBe(201);
  expect(response.headers.get('Content-Type')).toBe('text/plain');
  expect(await response.text()).toBe('abc');
});

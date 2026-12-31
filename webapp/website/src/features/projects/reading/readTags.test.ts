import { expect, it, vi } from 'vitest';
import { readTags } from './readTags';

/** Hands out `chunks` one by one, and says when it's told to stop. */
function streamOf(chunks: Iterable<string>, cancel = vi.fn()) {
  const all = chunks[Symbol.iterator]();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const { done, value } = all.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    cancel,
  });
}

it('hands over whole tags, wherever the text is cut', async () => {
  const taken: string[] = [];
  await readTags(streamOf(['<a x="1"', '/><b', ' y="2"/>', '<c/>']), (text) => taken.push(text));
  expect(taken.join('')).toBe('<a x="1"/><b y="2"/><c/>');
  expect(taken.filter((text) => text && !text.endsWith('>'))).toEqual([]);
});

it('gives up on a tag that never ends', async () => {
  function* endless() {
    yield '<a ';
    for (;;) yield ' '.repeat(1024 * 1024);
  }
  const cancel = vi.fn();
  await expect(readTags(streamOf(endless(), cancel), () => {})).rejects.toThrow('damaged');
  expect(cancel).toHaveBeenCalled();
});

it('stops unpacking when it’s told to', async () => {
  function* endless() {
    for (;;) yield '<a/>';
  }
  const stop = new AbortController();
  let count = 0;
  const reading = readTags(
    streamOf(endless()),
    () => void (++count === 5 && stop.abort()),
    stop.signal,
  );
  await expect(reading).rejects.toThrow(/abort/i);
  expect(count).toBe(5);
});

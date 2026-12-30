import { UnreadableFile } from './types';

/** Far more than any settings or preview picture, and little enough to hold in memory. */
const MAX_BYTES = 32 * 1024 * 1024;

export const decodeText = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export async function readBytes(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Unpacks a stream as it's read, so a large one never has to fit in memory. */
export const unpack = (blob: Blob, format: CompressionFormat): ReadableStream<Uint8Array> =>
  blob.stream().pipeThrough(new DecompressionStream(format));

/** Everything a stream has, for something small. A tiny file that unpacks into gigabytes is refused. */
export async function collect(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
    if (length > MAX_BYTES) {
      await reader.cancel();
      throw new UnreadableFile('This file has more in it than can be read.');
    }
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

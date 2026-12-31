import { collect, decodeText, readBytes, unpack } from './bytes';
import { UnreadableFile } from './types';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const END_BYTES = 22;
const ENTRY_BYTES = 46;
const LOCAL_BYTES = 30;
const MAX_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;

export interface ZipFile {
  has(path: string): boolean;
  /** A small file in it as text, or undefined when it isn't there. */
  text(path: string): Promise<string | undefined>;
  bytes(path: string): Promise<Uint8Array<ArrayBuffer> | undefined>;
  /** A file of any size, unpacked while it's read. */
  stream(path: string): Promise<ReadableStream<Uint8Array> | undefined>;
}

interface Entry {
  method: number;
  packedBytes: number;
  /** Where its own header starts. */
  start: number;
}

const broken = () => new UnreadableFile('This file is damaged, or not a 3MF file.');

/** Opens a zip by the list at its end, so a large one is only read where it's needed. */
export async function openZip(file: Blob): Promise<ZipFile> {
  const tailStart = Math.max(0, file.size - END_BYTES - MAX_COMMENT);
  const tail = await readBytes(file.slice(tailStart));
  const view = new DataView(tail.buffer);
  let end = tail.length - END_BYTES;
  while (end >= 0 && view.getUint32(end, true) !== END) end--;
  if (end < 0) throw broken();

  const listBytes = view.getUint32(end + 12, true);
  const listStart = view.getUint32(end + 16, true);
  const list = await readBytes(file.slice(listStart, listStart + listBytes));
  const entries = readList(list);

  async function find(path: string) {
    const entry = entries.get(path);
    if (!entry) return undefined;
    const { method, packedBytes, start } = entry;
    const header = await readBytes(file.slice(start, start + LOCAL_BYTES));
    if (header.length < LOCAL_BYTES) throw broken();
    const local = new DataView(header.buffer);
    const from = start + LOCAL_BYTES + local.getUint16(26, true) + local.getUint16(28, true);
    const packed = file.slice(from, from + packedBytes);
    if (method === STORED) return packed.stream() as ReadableStream<Uint8Array>;
    if (method === DEFLATED) return unpack(packed, 'deflate-raw');
    throw broken();
  }

  async function bytes(path: string) {
    const stream = await find(path);
    return stream && collect(stream);
  }

  return {
    has: (path) => entries.has(path),
    stream: find,
    bytes,
    async text(path) {
      const content = await bytes(path);
      return content && decodeText(content);
    },
  };
}

function readList(list: Uint8Array<ArrayBuffer>): Map<string, Entry> {
  const view = new DataView(list.buffer);
  const entries = new Map<string, Entry>();
  let at = 0;
  while (at + ENTRY_BYTES <= list.length && view.getUint32(at, true) === ENTRY) {
    const nameBytes = view.getUint16(at + 28, true);
    const name = decodeText(list.subarray(at + ENTRY_BYTES, at + ENTRY_BYTES + nameBytes));
    entries.set(name, {
      method: view.getUint16(at + 10, true),
      packedBytes: view.getUint32(at + 20, true),
      start: view.getUint32(at + 42, true),
    });
    at += ENTRY_BYTES + nameBytes + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  if (entries.size === 0) throw broken();
  return entries;
}

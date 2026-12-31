/**
 * jsdom's `Blob` and `File` can't be read with `arrayBuffer()`, `text()` or
 * `stream()`, only with the older `FileReader`. This adds the three.
 */
export function installBlobShim() {
  if (typeof Blob === 'undefined' || 'stream' in Blob.prototype) return;

  Object.assign(Blob.prototype, {
    arrayBuffer(this: Blob): Promise<ArrayBuffer> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer).slice().buffer);
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the blob'));
        reader.readAsArrayBuffer(this);
      });
    },
    async text(this: Blob): Promise<string> {
      return new TextDecoder().decode(await this.arrayBuffer());
    },
    stream(this: Blob): ReadableStream<Uint8Array> {
      const read = () => this.arrayBuffer();
      return new ReadableStream({
        async start(controller) {
          controller.enqueue(new Uint8Array(await read()));
          controller.close();
        },
      });
    },
  });
}

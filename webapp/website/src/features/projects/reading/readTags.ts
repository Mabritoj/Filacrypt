/** How long to work before the page gets a turn. */
const TURN_MS = 30;
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Hands over the text of a stream piece by piece, as it's unpacked. A tag is
 * always whole, and the page stays usable meanwhile.
 */
export async function readTags(
  stream: ReadableStream<Uint8Array>,
  take: (text: string) => void,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let turnEnds = performance.now() + TURN_MS;
  for (;;) {
    const { done, value } = await reader.read();
    text += done ? decoder.decode() : decoder.decode(value, { stream: true });
    // Up to the last whole tag. The rest waits for what follows.
    const whole = done ? text.length : text.lastIndexOf('>') + 1;
    take(text.slice(0, whole));
    if (done) return;
    text = text.slice(whole);
    if (performance.now() > turnEnds) {
      await nextTurn();
      turnEnds = performance.now() + TURN_MS;
    }
  }
}

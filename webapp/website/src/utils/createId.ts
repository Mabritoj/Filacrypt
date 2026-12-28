/** A random ID. `crypto.randomUUID` is missing when the app is opened over plain HTTP, as on a LAN. */
export function createId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

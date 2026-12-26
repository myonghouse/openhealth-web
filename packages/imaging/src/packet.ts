// OHAI v1. Integers are little-endian. The digest covers framing, metadata and payload.
const magic = 0x4941484f;
const prefix = 8,
  trailer = 32,
  maxHeader = 16 * 1024;
export const requestLimit = 16 * 1024 * 1024;
export const volumeLimit = 64 * 1024 * 1024;
export const maxResultBytes = prefix + maxHeader + volumeLimit / 8 + trailer;
export function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error("protocol");
}
async function checksum(body: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", body));
}
export async function packet(
  header: object,
  length: number,
  fill: (bytes: Uint8Array) => void | Promise<void>,
) {
  requireValid(
    Number.isSafeInteger(length) && length >= 0 && length <= requestLimit * 4,
  );
  const json = new TextEncoder().encode(JSON.stringify(header));
  requireValid(json.length <= maxHeader);
  const offset = prefix + json.length;
  const bytes = new Uint8Array(offset + length + trailer);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, magic, true);
  view.setUint32(4, json.length, true);
  bytes.set(json, prefix);
  await fill(bytes.subarray(offset, -trailer));
  bytes.set(
    await checksum(bytes.subarray(0, -trailer)),
    bytes.length - trailer,
  );
  return bytes;
}
export async function unpack(input: Uint8Array, limit: number) {
  requireValid(input.length >= prefix + trailer && input.length <= limit);
  // Snapshot before the asynchronous digest, including for Node Buffer subviews.
  const bytes = new Uint8Array(input);
  const view = new DataView(bytes.buffer);
  const length = view.getUint32(4, true);
  requireValid(
    view.getUint32(0, true) === magic &&
      length <= maxHeader &&
      prefix + length + trailer <= bytes.length,
  );
  const digest = await checksum(bytes.subarray(0, -trailer));
  requireValid(digest.every((v, i) => bytes[bytes.length - trailer + i] === v));
  const json = new TextDecoder("utf-8", { fatal: true }).decode(
    bytes.subarray(prefix, prefix + length),
  );
  const header: unknown = JSON.parse(json);
  requireValid(header && typeof header === "object" && !Array.isArray(header));
  return {
    header: header as Record<string, unknown>,
    payload: bytes.subarray(prefix + length, -trailer),
  };
}
export const maxRequestBytes = prefix + maxHeader + requestLimit * 4 + trailer;

import { config } from "./config";
import type { Grant } from "./provider";

// Only a sealed refresh credential survives a browser restart. Never persist
// access tokens, provider endpoints, PKCE state or chart data here.
export const storageKey = "openhealth.oauth.v1";
const binding = JSON.stringify([
  location.origin,
  location.pathname,
  config.mode,
  config.issuer,
  config.clientId,
  config.scope,
  config.fhirRead,
  config.dicomRead,
  config.dicomWrite,
]);
const encode = (s: string) => new TextEncoder().encode(s);
const pack = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (c) => String.fromCharCode(c)).join(""));
const unpack = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
type Envelope = { id: string; iv: string; data: string };
export type Credentials = Pick<Grant, "refresh" | "subject" | "scope"> & {
  until: number;
};
export function envelope(): Envelope | undefined {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw || raw.length > 131072) return;
    const e = JSON.parse(raw);
    if (
      typeof e?.id === "string" &&
      /^[0-9a-f-]{36}$/.test(e.id) &&
      typeof e.iv === "string" &&
      typeof e.data === "string"
    )
      return e;
  } catch {
    /* Blocked or unusable storage never enables automatic access. */
  }
}
export function forget(id?: string) {
  try {
    if (!id || envelope()?.id === id) localStorage.removeItem(storageKey);
  } catch {
    /* memory session only */
  }
}
export async function exclusive<T>(task: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw Error("storage_unavailable");
  return navigator.locks.request(
    storageKey,
    { signal: AbortSignal.timeout(35000) },
    task,
  );
}
async function deviceKey(create: boolean): Promise<CryptoKey> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(storageKey, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    const current = await new Promise<CryptoKey | undefined>(
      (resolve, reject) => {
        const request = db
          .transaction("keys")
          .objectStore("keys")
          .get("device");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      },
    );
    if (current) return current;
    if (!create) throw Error("missing_key");
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("keys", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore("keys").add(key, "device");
    });
    return key;
  } finally {
    db.close();
  }
}
export async function unlock(e: Envelope): Promise<Credentials> {
  const bytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: unpack(e.iv),
      additionalData: encode(binding + e.id),
    },
    await deviceKey(false),
    unpack(e.data),
  );
  const saved = JSON.parse(new TextDecoder().decode(bytes));
  if (
    !Number.isFinite(saved.until) ||
    saved.until <= Date.now() ||
    typeof saved.refresh !== "string" ||
    !saved.refresh ||
    typeof saved.scope !== "string"
  )
    throw Error("expired");
  return saved;
}
export async function persist(
  grant: Grant,
  id: string,
  until: number,
  valid: () => boolean,
) {
  if (!grant.refresh || until <= Date.now()) throw Error("not_persistent");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deviceKey(true);
  const payload: Credentials = {
    refresh: grant.refresh,
    subject: grant.subject,
    scope: grant.scope,
    until,
  };
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encode(binding + id) },
    key,
    encode(JSON.stringify(payload)),
  );
  const raw = JSON.stringify({
    id,
    iv: pack(iv),
    data: pack(new Uint8Array(data)),
  });
  if (raw.length > 131072 || !valid()) throw Error("stale");
  localStorage.setItem(storageKey, raw);
}

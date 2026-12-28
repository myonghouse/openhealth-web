import { config } from "./config";
import type { Grant } from "./provider";
import {
  envelope,
  exclusive,
  forget,
  persist,
  storageKey,
  unlock,
} from "./vault";

const required = {
  patient: "emr.self.read",
  desk: "emr.desk.read",
  queue: "emr.queue.read",
  followups: "emr.followups.read",
  emr: "emr.read",
  fhir: config.fhirRead,
  pacs: config.dicomRead,
  store: config.dicomWrite,
};
type Permission = keyof typeof required;
export const enabled =
  config.gate === "oauth" || config.gate === "configuration";
type Phase =
  | "disabled"
  | "ready"
  | "login"
  | "busy"
  | "failed"
  | "configuration"
  | "expired";
let phase: Phase =
  config.gate === "configuration"
    ? "configuration"
    : enabled
      ? "login"
      : "disabled";
let active: Grant | undefined;
let remembered: string | undefined;
let timer: number | undefined;
let generation = 0;
let warning = false;
const listeners = new Set<() => void>();
export const snapshot = () => phase;
export const storageWarning = () => warning;
export const privileges = () => active?.scope ?? "";
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish(next: Phase) {
  phase = next;
  listeners.forEach((listener) => listener());
}
export function dismissWarning() {
  warning = false;
  publish(phase);
}
function clear(next: Phase, remove = true) {
  ++generation;
  window.clearTimeout(timer);
  if (remove && remembered) forget(remembered);
  remembered = undefined;
  warning = false;
  active = undefined;
  publish(next);
}

// Read the latest rotated token under a cross-tab lock. Re-check ownership
// after every asynchronous exchange so a late response cannot undo logout.
async function rotate(id: string, version: number, prior?: Grant) {
  await exclusive(async () => {
    const stored = envelope();
    const valid = () =>
      version === generation && remembered === id && envelope()?.id === id;
    if (!stored || stored.id !== id || !valid()) throw Error("stale");
    const saved = await unlock(stored);
    if (!valid() || (prior && prior.subject !== saved.subject))
      throw Error("stale");
    const provider = await import("./provider");
    const next = prior
      ? await provider.renew({
          ...prior,
          refresh: saved.refresh,
          scope: saved.scope,
        })
      : await provider.resume(saved);
    if (!valid()) throw Error("stale");
    await persist(next, id, saved.until, valid);
    if (valid()) activate(next);
  });
}
function activate(grant: Grant) {
  const ttl = grant.expires - Date.now();
  if (ttl <= 0) {
    clear("expired");
    return;
  }
  active = grant;
  const lead = grant.refresh ? Math.min(30000, ttl * 0.2) : 0;
  window.clearTimeout(timer);
  timer = window.setTimeout(
    async () => {
      if (active !== grant) return;
      if (Date.now() < grant.expires - lead) {
        activate(grant);
        return;
      }
      if (Date.now() >= grant.expires || !grant.refresh) {
        clear("expired");
        return;
      }
      timer = window.setTimeout(() => {
        if (active === grant) clear("expired");
      }, grant.expires - Date.now());
      try {
        if (remembered) await rotate(remembered, generation, grant);
        else {
          const next = await (await import("./provider")).renew(grant);
          if (active === grant) activate(next);
        }
      } catch {
        if (active === grant) clear("expired");
      }
    },
    Math.min(2147483647, Math.max(0, ttl - lead)),
  );
  publish("ready");
}
async function authenticate(params?: URLSearchParams, remember = false) {
  const version = ++generation;
  publish("busy");
  const provider = await import("./provider").catch(() => null);
  if (version !== generation) return;
  if (!provider) {
    publish("configuration");
    return;
  }
  try {
    if (!params) {
      await provider.authorize(remember);
      return;
    }
    const result = await provider.exchange(params);
    if (version !== generation) return;
    forget();
    if (result.remember) {
      const id = crypto.randomUUID();
      try {
        await exclusive(async () => {
          await persist(
            result.grant,
            id,
            Date.now() + 30 * 86400000,
            () => version === generation,
          );
          remembered = id;
        });
      } catch {
        warning = true;
      }
    }
    if (version === generation) activate(result.grant);
  } catch {
    if (version === generation) clear("failed");
  }
}
export function login(remember = false) {
  if (enabled && phase !== "busy" && !active)
    void authenticate(undefined, remember);
}
export async function logout() {
  const server = active?.server;
  clear("login");
  const version = generation;
  if (server)
    try {
      const provider = await import("./provider");
      if (version === generation) provider.endSession(server);
    } catch {
      if (version === generation) publish("failed");
    }
}
export function allowed(permission: Permission) {
  if (import.meta.env.VITE_PUBLIC_DEMO === "true") return false;
  if (!enabled) return true;
  if (!active || Date.now() >= active.expires) return false;
  if (permission === "store" && !required.store?.trim()) return false;
  const scopes = new Set(active.scope.split(/\s+/));
  return String(required[permission] ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .every((s) => scopes.has(s));
}
export function accessToken(permission: Permission = "fhir") {
  if (import.meta.env.VITE_PUBLIC_DEMO === "true") throw Error("denied");
  if (!enabled) return undefined;
  if (!active || Date.now() >= active.expires) {
    clear("expired");
    throw Error("Session expired");
  }
  if (!allowed(permission)) throw Error("denied");
  return active.access;
}
export function unauthorized(access?: string) {
  if (access && active?.access === access) clear("expired");
}
if (config.gate === "oauth") {
  const params = new URLSearchParams(location.search);
  const saved = envelope();
  if (params.has("code") || params.has("error") || params.has("state")) {
    history.replaceState(null, "", location.pathname);
    void authenticate(params);
  } else if (saved) {
    remembered = saved.id;
    const version = ++generation;
    publish("busy");
    void rotate(saved.id, version).catch(() => {
      if (version === generation) clear("expired");
    });
  }
  const check = () => {
    if (remembered && envelope()?.id !== remembered) clear("login", false);
    else if (active && Date.now() >= active.expires) clear("expired");
  };
  window.addEventListener("storage", (e) => {
    if (e.key === storageKey || e.key === null) check();
  });
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
}

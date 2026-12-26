import type { Grant } from "./provider";
export const enabled = [
  import.meta.env.VITE_AUTH_ISSUER,
  import.meta.env.VITE_AUTH_CLIENT_ID,
  import.meta.env.VITE_AUTH_MODE,
  import.meta.env.VITE_AUTH_SCOPE,
].some((value) => value !== undefined);
type Phase =
  | "disabled"
  | "ready"
  | "login"
  | "busy"
  | "failed"
  | "configuration"
  | "expired";
let phase: Phase = enabled ? "login" : "disabled";
let active: Grant | undefined;
let timer: number | undefined;
const listeners = new Set<() => void>();
export const snapshot = () => phase;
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
function clear(next: Phase) {
  window.clearTimeout(timer);
  active = undefined;
  publish(next);
}
function activate(grant: Grant) {
  active = grant;
  const ttl = grant.expires - Date.now();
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
      // A delayed refresh must not keep patient data visible beyond expiry.
      timer = window.setTimeout(() => {
        if (active === grant) clear("expired");
      }, grant.expires - Date.now());
      try {
        const next = await (await import("./provider")).renew(grant);
        if (active === grant) activate(next);
      } catch {
        if (active === grant) clear("expired");
      }
    },
    Math.min(2147483647, Math.max(0, ttl - lead)),
  );
  publish("ready");
}
async function authenticate(params?: URLSearchParams) {
  publish("busy");
  const provider = await import("./provider").catch(() => null);
  if (!provider) {
    publish("configuration");
    return;
  }
  try {
    if (params) activate(await provider.exchange(params));
    else await provider.authorize();
  } catch {
    publish("failed");
  }
}
export function login() {
  if (enabled && phase !== "busy" && !active) void authenticate();
}
export async function logout() {
  const server = active?.server;
  clear("login");
  if (server)
    try {
      (await import("./provider")).endSession(server);
    } catch {
      publish("failed");
    }
}
export function accessToken() {
  if (!enabled) return undefined;
  if (!active || Date.now() >= active.expires) {
    clear("expired");
    throw Error("Session expired");
  }
  return active.access;
}
export function unauthorized(access?: string) {
  if (access && active?.access === access) clear("expired");
}
if (enabled) {
  const params = new URLSearchParams(location.search);
  if (params.has("code") || params.has("error") || params.has("state")) {
    history.replaceState(null, "", location.pathname);
    void authenticate(params);
  }
  const check = () => {
    if (active && Date.now() >= active.expires) clear("expired");
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
}

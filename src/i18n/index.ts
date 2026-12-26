import { useSyncExternalStore } from "react";
import english from "./en.json";

export type Language = "ko" | "en";
const key = "openhealth.language";
function initial(): Language {
  try {
    const saved = localStorage.getItem(key);
    if (saved === "ko" || saved === "en") return saved;
  } catch {
    /* Browser storage can be disabled. */
  }
  return navigator.languages
    .find((language) => /^(ko|en)(-|$)/i.test(language))
    ?.toLowerCase()
    .startsWith("en")
    ? "en"
    : "ko";
}
let language = initial();
document.documentElement.lang = language;
export const locale = () => language;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useLocale() {
  return useSyncExternalStore(subscribe, locale);
}
export function setLocale(next: Language) {
  if (next === language) return;
  language = next;
  document.documentElement.lang = next;
  try {
    localStorage.setItem(key, next);
  } catch {
    /* Keep the in-memory preference. */
  }
  listeners.forEach((notify) => notify());
}
// Only pass UI messages. Never translate patient-supplied text or identifiers.
export function tr(message: string): string {
  return language === "en" && Object.hasOwn(english, message)
    ? english[message as keyof typeof english]
    : message;
}

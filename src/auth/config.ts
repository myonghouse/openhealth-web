// Only public identifiers belong here. A release archive can be configured
// without rebuilding by editing the JSON block in its index.html.
const build = {
  mode: import.meta.env.VITE_AUTH_MODE,
  issuer: import.meta.env.VITE_AUTH_ISSUER,
  clientId: import.meta.env.VITE_AUTH_CLIENT_ID,
  scope: import.meta.env.VITE_AUTH_SCOPE,
  fhirRead: import.meta.env.VITE_FHIR_READ_SCOPE,
  dicomRead: import.meta.env.VITE_DICOM_READ_SCOPE,
  dicomWrite: import.meta.env.VITE_DICOM_WRITE_SCOPE,
};
type Settings = Partial<Record<keyof typeof build, string>>;
type Config = Settings & {
  gate: "public" | "gateway" | "oauth" | "configuration";
};
function load(): Config {
  if (import.meta.env.VITE_PUBLIC_DEMO === "true") return { gate: "public" };
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const invalid: Config = { gate: "configuration" };
  if (!local && location.protocol !== "https:") return invalid;
  let settings: Settings = build;
  if (!Object.values(build).some((v) => v !== undefined)) {
    try {
      const block = document.getElementById("openhealth-auth");
      const value = JSON.parse(block?.textContent ?? "null");
      if (!value || typeof value !== "object" || Array.isArray(value))
        return invalid;
      if (local && !Object.keys(value).length) return { gate: "gateway" };
      if (
        Object.entries(value).some(
          ([k, v]) => !Object.hasOwn(build, k) || typeof v !== "string",
        )
      )
        return invalid;
      settings = value;
    } catch {
      return invalid;
    }
  }
  if (
    settings.mode === "gateway" &&
    Object.values(settings).filter((v) => v !== undefined).length === 1
  )
    return { gate: "gateway" };
  if (
    !settings.clientId?.trim() ||
    !settings.issuer ||
    !isSecureContext ||
    !["oidc", "oauth2"].includes(settings.mode ?? "oidc")
  )
    return invalid;
  try {
    if (new URL(settings.issuer).protocol !== "https:") return invalid;
  } catch {
    return invalid;
  }
  return { ...settings, gate: "oauth" };
}
export const config = load();

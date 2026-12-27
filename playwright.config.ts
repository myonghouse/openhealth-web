import { defineConfig } from "@playwright/test";
const auth = process.env.OH_TEST_AUTH;
if (auth && auth !== "oauth2" && auth !== "oidc")
  throw Error("Unknown test provider");
export default defineConfig({
  ...(auth
    ? { testMatch: "**/auth.spec.ts" }
    : { testIgnore: "**/auth.spec.ts" }),
  testDir: "tests",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4286",
    channel: process.env.PW_CHANNEL,
    locale: "ko-KR",
  },
  webServer: {
    ...(auth
      ? {
          env: {
            VITE_AUTH_MODE: auth,
            VITE_AUTH_ISSUER: "https://identity.test/realms/test",
            VITE_AUTH_CLIENT_ID: "openhealth-test",
            VITE_AUTH_SCOPE: auth === "oidc" ? "openid profile" : "health.read",
            VITE_DATA_SOURCE: "api",
            VITE_FHIR_READ_SCOPE: auth === "oidc" ? "profile" : "health.read",
          },
        }
      : {}),
    command: auth
      ? "./node_modules/.bin/vite build --outDir node_modules/.cache/openhealth-auth && ./node_modules/.bin/vite preview --outDir node_modules/.cache/openhealth-auth --host 127.0.0.1 --port 4286 --strictPort"
      : "npm run preview -- --host 127.0.0.1 --port 4286 --strictPort",
    url: "http://127.0.0.1:4286",
    reuseExistingServer: false,
  },
});

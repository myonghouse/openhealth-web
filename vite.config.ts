import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig(({ mode }) => {
  const { FHIR_PROXY, DICOMWEB_PROXY } = loadEnv(mode, process.cwd(), [
    "FHIR_",
    "DICOMWEB_",
  ]);
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@openhealth/imaging": fileURLToPath(
          new URL("./packages/imaging/src", import.meta.url),
        ),
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/local-models/**",
        ],
      },
      proxy: {
        ...(DICOMWEB_PROXY
          ? { "/dicom-web": { target: DICOMWEB_PROXY, changeOrigin: true } }
          : {}),
        "/api/fhir": {
          target: FHIR_PROXY || "http://127.0.0.1:8080",
          changeOrigin: true,
        },
      },
    },
    worker: { format: "es" },
  };
});

import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig(({ mode }) => {
  const { FHIR_PROXY, DICOMWEB_PROXY, EMR_PROXY } = loadEnv(
    mode,
    process.cwd(),
    ["FHIR_", "EMR_", "DICOMWEB_"],
  );
  const records = {
    target: EMR_PROXY || "http://127.0.0.1:8087",
    changeOrigin: true,
  };
  return {
    publicDir: "imaging/public",
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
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
        "/dicom-web": DICOMWEB_PROXY
          ? { target: DICOMWEB_PROXY, changeOrigin: true }
          : records,
        "/api/ai/": records,
        "/api/measurements/": records,
        "/api/emr/v1/": records,
        "^/api/(summary|stats|history|codes)(?:/|\\?|$)": records,
        "/api/fhir": {
          target: FHIR_PROXY || EMR_PROXY || "http://127.0.0.1:8087",
          changeOrigin: true,
        },
      },
    },
    worker: { format: "es" },
  };
});

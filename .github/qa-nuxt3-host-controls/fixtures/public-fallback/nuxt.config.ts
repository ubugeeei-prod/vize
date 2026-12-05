import { fileURLToPath } from "node:url";
import { hostMeta, hostTrace, hostTraceModule } from "./qa-host-trace";
import { createNuxtPageMetaModulePlugin } from "./qualified-page-meta-module";

const mode = process.env.QA_HOST_PROBE_MODE;
if (!["stock", "public", "qualified-bridge"].includes(mode ?? "")) {
  throw new Error("QA_HOST_PROBE_MODE must be stock, public or qualified-bridge");
}

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  srcDir: "app/",
  serverDir: fileURLToPath(new URL("./server", import.meta.url)),
  buildDir: fileURLToPath(new URL("./.nuxt", import.meta.url)),
  vite: {
    cacheDir: fileURLToPath(new URL("./.nuxt/vite-cache", import.meta.url)),
    plugins: [hostTrace, ...(mode === "qualified-bridge" ? [createNuxtPageMetaModulePlugin()] : []), hostMeta],
  },
  modules: [hostTraceModule, ...(mode === "stock" ? [] : ["@vizejs/nuxt"])],
  devtools: { enabled: false },
  vize: { lint: false, musea: false, checker: false, unocss: false },
});

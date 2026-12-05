import { fileURLToPath } from "node:url";

const hostMetaId = `${fileURLToPath(new URL("./app/pages/host.vue", import.meta.url)).replaceAll("\\", "/")}?macro=true`;
const hostVirtualId = `\0qa:host-owned:${hostMetaId}`;
const hostMeta = {
  name: "qa:host-owned-page-metadata",
  enforce: "post" as const,
  resolveId: {
    order: "pre" as const,
    handler(id: string) {
      if (id === hostMetaId) return hostVirtualId;
    },
  },
  load(id: string) {
    if (id === hostVirtualId)
      return 'const __nuxt_page_meta = { publicQa: "host-owned" }; export default __nuxt_page_meta;';
  },
};

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  srcDir: "app/",
  serverDir: fileURLToPath(new URL("./server", import.meta.url)),
  buildDir: fileURLToPath(new URL("./.nuxt", import.meta.url)),
  vite: { cacheDir: fileURLToPath(new URL("./.nuxt/vite-cache", import.meta.url)), plugins: [hostMeta] },
  modules: ["@vizejs/nuxt"],
  devtools: { enabled: false },
  vize: { lint: false, musea: false, checker: false, unocss: false },
});

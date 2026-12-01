import { hostPlugins } from "./host-plugins.mjs";
import { noteBlock } from "./note-block.mjs";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  srcDir: "app/",
  modules: process.env.VIZE_LIVE_STOCK ? [] : ["@vizejs/nuxt"],
  runtimeConfig: { public: { release: "release-one" } },
  vue: { compilerOptions: { whitespace: "condense" } },
  vite: {
    // Nuxt loads DevTools after the initial crawl. Discovering it again during
    // configuration reload can invalidate the entry URL before hydration.
    optimizeDeps: { include: ["@vue/devtools-core"] },
    plugins: [noteBlock(), ...hostPlugins()],
  },
  ...(process.env.VIZE_LIVE_STOCK ? {} : { vize: { lint: false, musea: false } }),
});

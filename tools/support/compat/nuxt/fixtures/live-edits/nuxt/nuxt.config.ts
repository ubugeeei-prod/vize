import { noteBlock } from "./note-block.mjs";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  srcDir: "app/",
  modules: process.env.VIZE_LIVE_STOCK ? [] : ["@vizejs/nuxt"],
  runtimeConfig: { public: { release: "release-one" } },
  vue: { compilerOptions: { whitespace: "condense" } },
  vite: { plugins: [noteBlock()] },
  ...(process.env.VIZE_LIVE_STOCK ? {} : { vize: { lint: false, musea: false } }),
});

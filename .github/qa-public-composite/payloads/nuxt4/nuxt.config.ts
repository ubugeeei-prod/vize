import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
  buildDir: fileURLToPath(new URL("./.nuxt", import.meta.url)),
  vite: { cacheDir: fileURLToPath(new URL("./.nuxt/vite-cache", import.meta.url)) },
  modules: ["@vizejs/nuxt", "@nuxtjs/i18n"],
  devtools: { enabled: false },
  vize: { lint: false, musea: false, checker: false, unocss: false },
  i18n: {
    strategy: "no_prefix",
    defaultLocale: "en",
    locales: [{ code: "en", language: "en" }],
    vueI18n: "./i18n.config.ts",
  },
});

// The reported setup with the reported files; VIZE_ENABLED=false builds with
// Nuxt's own @vitejs/plugin-vue.
export default defineNuxtConfig({
  compatibilityDate: "2026-11-01",
  devtools: { enabled: false },
  modules: process.env.VIZE_ENABLED === "false" ? [] : ["@vizejs/nuxt"],
  vize: { lint: false },
});

import { writeFileSync } from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version ?? "")) {
  throw new Error("Pass the exact published @vizejs/nuxt version");
}
writeFileSync(new URL("package.json", import.meta.url), JSON.stringify({
  name: "vize-nuxt-i18n-public-consumer",
  private: true,
  type: "module",
  devDependencies: { typescript: "6.0.3" },
  dependencies: {
    "@vizejs/nuxt": version,
    "@nuxtjs/i18n": "10.8.0",
    nuxt: "4.7.1",
    vue: "3.5.47",
    "vue-router": "4.6.5",
  },
}, null, 2) + "\n");

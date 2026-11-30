// The fresh consumer projects that every package manager installs and builds.

export interface ProjectKind {
  name: "vite" | "nuxt";
  /** Vize packages the project depends on. */
  packages: readonly string[];
  files(version: string): Record<string, string>;
  /** A script that prints the rendered application. */
  renderEntry?: string;
  /** A production server that answers with the rendered application. */
  serverEntry?: string;
  rendered: string;
  assets: string;
  css: RegExp;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const CARD = `<script setup lang="ts">
const { items } = defineProps<{ items: readonly string[] }>();
</script>

<template>
  <ul>
    <li v-for="item in items" :key="item" class="item">{{ item }}</li>
  </ul>
</template>

<style scoped>
.item {
  color: rgb(12 34 56);
}
</style>
`;
const CSS = /\.item\[data-v-[0-9a-f]{8}\]\s*\{\s*color:\s*(?:rgb\(12 34 56\)|#0c2238)/u;
const APP = `<script setup lang="ts">
import { ref } from "vue";
import ItemList from "./ItemList.vue";

const items = ref<string[]>(["first", "second"]);
</script>

<template>
  <main><ItemList :items="items" /></main>
</template>
`;
const RENDERED =
  '<main><ul><!--[--><li class="item">first</li><li class="item">second</li><!--]--></ul></main>';

export const projectKinds: readonly ProjectKind[] = [
  {
    name: "vite",
    packages: ["@vizejs/vite-plugin"],
    files: (version) => ({
      "package.json": json({
        name: "vize-fresh-vite",
        private: true,
        type: "module",
        scripts: { build: "vite build && vite build --ssr src/server.ts --outDir dist-server" },
        dependencies: { vue: "^3.5.44" },
        devDependencies: { "@vizejs/vite-plugin": version, vite: "8.4.0" },
      }),
      "vite.config.ts": `import vize from "@vizejs/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [vize()] });
`,
      "index.html": `<!doctype html>
<html lang="en">
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`,
      "src/main.ts": `import { createApp } from "vue";
import App from "./App.vue";

createApp(App).mount("#app");
`,
      "src/server.ts": `import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import App from "./App.vue";

console.log(await renderToString(createSSRApp(App)));
`,
      "src/App.vue": APP,
      "src/ItemList.vue": CARD,
    }),
    renderEntry: "dist-server/server.js",
    rendered: RENDERED,
    assets: "dist",
    css: CSS,
  },
  {
    name: "nuxt",
    packages: ["@vizejs/nuxt", "vize"],
    files: (version) => ({
      "package.json": json({
        name: "vize-fresh-nuxt",
        private: true,
        type: "module",
        scripts: { build: "nuxt build" },
        dependencies: { "@vizejs/nuxt": version, nuxt: "4.6.4", vize: version, vue: "^3.5.44" },
      }),
      "nuxt.config.ts": `export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  telemetry: false,
  modules: ["@vizejs/nuxt"],
  vize: { lint: false, musea: false },
});
`,
      // Auto-imported names instead of the explicit imports of the Vite project.
      "app/app.vue": APP.replace('import { ref } from "vue";\n', "").replace(
        'import ItemList from "./ItemList.vue";\n\n',
        "",
      ),
      "app/components/ItemList.vue": CARD,
    }),
    serverEntry: ".output/server/index.mjs",
    rendered: RENDERED,
    assets: ".output/public",
    css: CSS,
  },
];

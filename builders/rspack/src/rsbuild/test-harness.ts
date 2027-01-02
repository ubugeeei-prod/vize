/** Shared Rsbuild project builder for the integration tests in this folder. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { createRsbuild, type RsbuildConfig, type RsbuildPlugin } from "@rsbuild/core";
import { createSSRApp, type Component } from "vue";
import { renderToString } from "vue/server-renderer";
import { pluginVize, type PluginVizeOptions } from "./index.ts";

const require = createRequire(import.meta.url);

const app = `<script setup lang="ts">
import { ref } from "vue";
const props = defineProps<{ label: string }>();
const count = ref<number>(0);
const step: number = 2;
function bump(): void { count.value += step; }
</script>
<template>
  <button class="counter" :class="$style.accent" @click="bump">{{ props.label }}: {{ count }}</button>
</template>
<style scoped>
.counter { color: rgb(11, 22, 33); }
</style>
<style module>
.accent { font-weight: 700; }
</style>`;

export interface BuildOptions {
  config?: RsbuildConfig;
  plugin?: PluginVizeOptions;
  plugins?: RsbuildPlugin[];
  files?: Record<string, string>;
}

function project(t: TestContext, files: Record<string, string>): string {
  // Rspack reports resources by their real path (macOS links the tmpdir).
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rsbuild-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const filename = path.join(root, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
  }
  return root;
}

export function read(dir: string, extension: string): string {
  if (!fs.existsSync(dir)) return "";
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(extension))
    .map((file) => fs.readFileSync(path.join(dir, file), "utf8"))
    .join("\n");
}

export async function build(t: TestContext, options: BuildOptions = {}) {
  const root = project(t, {
    "src/index.ts": 'import App from "./App.vue";\nexport default App;\n',
    "src/App.vue": app,
    ...options.files,
  });
  const rsbuild = await createRsbuild({
    cwd: root,
    rsbuildConfig: {
      logLevel: "error",
      mode: "production",
      plugins: [...(options.plugins ?? []), pluginVize(options.plugin)],
      source: { entry: { index: "./src/index.ts" } },
      output: {
        minify: false,
        filenameHash: false,
        externals: { vue: "Vue" },
        sourceMap: false,
      },
      performance: { chunkSplit: { strategy: "all-in-one" } },
      ...options.config,
    },
  });
  await rsbuild.build();
  const dist = path.join(root, "dist");
  return { root, js: read(dist, ".js"), css: read(dist, ".css") };
}

/** Build for Node as CommonJS and render the default export to HTML. */
export async function render(
  t: TestContext,
  plugin?: PluginVizeOptions,
  config: RsbuildConfig = {},
  files?: Record<string, string>,
): Promise<string> {
  const { root, js } = await build(t, {
    plugin,
    files,
    config: {
      ...config,
      output: {
        target: "node",
        module: false,
        minify: false,
        filenameHash: false,
        sourceMap: false,
        externals: {
          vue: `commonjs ${require.resolve("vue")}`,
          "vue/server-renderer": `commonjs ${require.resolve("vue/server-renderer")}`,
          "@vue/server-renderer": `commonjs ${require.resolve("vue/server-renderer")}`,
        },
      },
      tools: { rspack: { output: { library: { type: "commonjs2" } } } },
    },
  });
  assert.match(js, /\S/);
  const bundle = path.join(root, "dist", "index.js");
  const component = require(bundle).default as Component;
  return renderToString(createSSRApp(component, { label: "Clicks" }));
}

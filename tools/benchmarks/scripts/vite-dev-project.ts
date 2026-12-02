/**
 * The Vite dev-server project for the tool comparison's dev rows.
 *
 * This is the reproduction from the dev-server comparison against
 * `@vitejs/plugin-vue` (`generate.mjs` and `vite.config.ts` there): every
 * component imports a props type from `src/types.ts`, which extends a type
 * taken from a star barrel of model modules, and three environments are
 * configured as Nuxt's dev server configures them (`client`, `ssr`, and a
 * `worker` that imports no `.vue` file). The same project is written for each
 * compiler; only the plugin differs.
 *
 * The config times every hot-update hook call of the compiler's plugins and
 * pushes the timing onto `globalThis.__viteDevBenchHotCalls`, which the
 * benchmark worker in the same process reads after each edit.
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompilerKind } from "./benchmark-types.ts";

interface ProjectOptions {
  compiler: CompilerKind;
  vizePluginUrl?: string;
  components?: number;
  barrelModules?: number;
}

export const VITE_DEV_COMPONENTS = 1000;
export const VITE_DEV_BARREL_MODULES = 200;

function configSource(compiler: CompilerKind, vizePluginUrl: string | undefined): string {
  const pluginImport =
    compiler === "vue"
      ? `import vue from "@vitejs/plugin-vue";
import { createRequire } from "node:module";
import { registerTS } from "vue/compiler-sfc";

// plugin-vue resolves imported props types with TypeScript, which a real
// project installs; the benchmark passes the one it pins.
if (process.env.VITE_DEV_BENCH_TYPESCRIPT) {
  const require = createRequire(import.meta.url);
  registerTS(() => require(process.env.VITE_DEV_BENCH_TYPESCRIPT));
}
const compilerPlugins = () => vue();`
      : `import vize from ${JSON.stringify(vizePluginUrl)};\nconst compilerPlugins = () => vize();`;
  return `${pluginImport}
import { performance } from "node:perf_hooks";

const hotCalls = (globalThis.__viteDevBenchHotCalls ??= []);
const timeHook = (hookName, hook) => {
  const handler = typeof hook === "function" ? hook : hook?.handler;
  if (typeof handler !== "function") return hook;
  const timed = async function (...args) {
    const start = performance.now();
    try {
      return await handler.apply(this, args);
    } finally {
      hotCalls.push({
        environment: this?.environment?.name ?? "?",
        hook: hookName,
        ms: performance.now() - start,
      });
    }
  };
  return typeof hook === "function" ? timed : { ...hook, handler: timed };
};
const timePlugins = (option) =>
  [option]
    .flat(Infinity)
    .filter((plugin) => plugin && typeof plugin === "object" && "name" in plugin)
    .map((plugin) => {
      const wrapped = { ...plugin };
      for (const hookName of ["hotUpdate", "handleHotUpdate"])
        if (plugin[hookName]) wrapped[hookName] = timeHook(hookName, plugin[hookName]);
      return wrapped;
    });

export default {
  builder: {},
  environments: {
    client: { build: { outDir: "dist/client" } },
    ssr: { build: { outDir: "dist/server", rollupOptions: { input: "src/entry-server.ts" } } },
    worker: {
      consumer: "server",
      build: { outDir: "dist/worker", rollupOptions: { input: "src/worker.ts" } },
    },
  },
  logLevel: "silent",
  plugins: timePlugins(compilerPlugins()),
};
`;
}

/**
 * Write the project into `dir`, replacing whatever was there, so each
 * measured server starts with no `node_modules/.vite` or `.vize` cache.
 */
export function writeViteDevProject(
  dir: string,
  {
    compiler,
    vizePluginUrl,
    components = VITE_DEV_COMPONENTS,
    barrelModules = VITE_DEV_BARREL_MODULES,
  }: ProjectOptions,
) {
  if (compiler !== "vue" && compiler !== "vize") {
    throw new Error(`vite-dev-project: unknown compiler ${String(compiler)}`);
  }
  if (compiler === "vize" && !vizePluginUrl) {
    throw new Error("vite-dev-project: the vize compiler needs the plugin entry URL");
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "src", "components"), { recursive: true });
  mkdirSync(join(dir, "src", "models"), { recursive: true });
  const write = (file: string, source: string) => writeFileSync(join(dir, file), source);

  write("package.json", `${JSON.stringify({ private: true, type: "module" }, null, 2)}\n`);
  write("vite.config.mjs", configSource(compiler, vizePluginUrl));
  write("index.html", `<div id="app"></div>\n<script type="module" src="/src/main.ts"></script>\n`);
  for (let i = 0; i < barrelModules; i++) {
    write(`src/models/Model${i}.ts`, `export interface Model${i} {\n  field${i}: string;\n}\n`);
  }
  write(
    "src/models/index.ts",
    Array.from({ length: barrelModules }, (_, i) => `export * from "./Model${i}";\n`).join(""),
  );
  write(
    "src/types.ts",
    `import type { Model0 } from "./models";\n\nexport interface ItemProps extends Model0 {\n  id: string;\n  label: string;\n}\n`,
  );
  for (let i = 0; i < components; i++) {
    write(
      `src/components/Item${i}.vue`,
      `<script setup lang="ts">\nimport type { ItemProps } from "../types";\n\nconst props = defineProps<ItemProps>();\n</script>\n\n<template><div>{{ props.label }} ${i}</div></template>\n`,
    );
  }
  const names = Array.from({ length: components }, (_, i) => `Item${i}`);
  write(
    "src/app.ts",
    `import { h } from "vue";\n${names.map((name) => `import ${name} from "./components/${name}.vue";`).join("\n")}\n\nexport const Root = { render: () => [${names.map((name, i) => `h(${name}, { field0: "", id: "${i}", label: "item" })`).join(", ")}] };\n`,
  );
  write(
    "src/main.ts",
    `import { createApp } from "vue";\nimport { Root } from "./app";\n\ncreateApp(Root).mount("#app");\n`,
  );
  write(
    "src/entry-server.ts",
    `import { createSSRApp } from "vue";\nimport { renderToString } from "vue/server-renderer";\nimport { Root } from "./app";\n\nexport const render = () => renderToString(createSSRApp(Root));\n`,
  );
  write("src/worker.ts", `export const handler = (): string => "ok";\n`);
  return { dir, components, barrelModules };
}

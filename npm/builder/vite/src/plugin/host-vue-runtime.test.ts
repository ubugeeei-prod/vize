import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { interpreter } from "@rolldown/pluginutils";
import { createBuilder, type Plugin } from "vite";
import { vize } from "./index.ts";
import { hostResolvedVueImporters, type HostVueRuntimeEnvironment } from "./host-vue-runtime.ts";
import { leavingVueImportsToHost } from "./resolve-filter.ts";

const require = createRequire(import.meta.url);
const vuePackage = path.dirname(require.resolve("vue/package.json"));

function projectWithVue(prefix: string): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.symlinkSync(vuePackage, path.join(root, "node_modules", "vue"), "dir");
  return root;
}

function clientBuild(overrides: Partial<HostVueRuntimeEnvironment["config"]> = {}) {
  return {
    name: "client",
    config: {
      command: "build",
      consumer: "client",
      isProduction: true,
      resolve: { conditions: ["module", "browser", "development|production"] },
      ...overrides,
    },
  };
}

void test("a browser build leaves the SFCs' vue imports to the host resolver", () => {
  const root = projectWithVue("vize-host-vue-");
  try {
    const importers = hostResolvedVueImporters(root, clientBuild());
    assert(importers);
    for (const importer of [
      `${root}/src/App.vue?vue&vize`,
      `${root}/src/App.vue`,
      `${root}/node_modules/ui/Button.vue?vue&vize`,
      `${root.replaceAll("/", "\\")}\\src\\App.vue?vue&vize`,
    ]) {
      assert.equal(importers.test(importer), true, importer);
    }
    for (const importer of [
      `${root}/src/main.ts`,
      `${root}-sibling/src/App.vue?vue&vize`,
      `${path.dirname(root)}/linked/App.vue?vue&vize`,
      `\0${root}/src/App.vue.ts`,
      `${root}/src/App.vue?vue&vize-ssr`,
      "vize:/src/App.vue",
    ]) {
      assert.equal(importers.test(importer), false, importer);
    }

    // The hook still sees every other request, `vue` from other modules included.
    const hook = leavingVueImportsToHost(() => "resolved", importers) as {
      filter: Parameters<typeof interpreter>[0];
    };
    const reaches = (id: string, importer: string) =>
      interpreter(hook.filter, undefined, id, undefined, importer);
    assert.equal(reaches("vue", `${root}/src/App.vue?vue&vize`), false);
    assert.equal(reaches("vue", `${root}/src/main.ts`), true);
    assert.equal(reaches("vue/server-renderer", `${root}/src/App.vue?vue&vize`), true);
    assert.equal(reaches("./Child.vue", `${root}/src/App.vue?vue&vize`), true);
    assert.equal(reaches("vue", `\0${root}/src/App.vue.ts`), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("the plugin keeps resolving vue wherever the host could answer differently", () => {
  const root = projectWithVue("vize-host-vue-kept-");
  const isolated = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-host-vue-none-")));
  const custom = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-host-vue-custom-")));
  try {
    assert.equal(hostResolvedVueImporters(root, clientBuild({ command: "serve" })), null, "dev");
    assert.equal(hostResolvedVueImporters(root, clientBuild({ consumer: "server" })), null, "ssr");
    const symlinks = clientBuild({ resolve: { preserveSymlinks: true } });
    assert.equal(hostResolvedVueImporters(root, symlinks), null, "symlinked ids");
    const node = clientBuild({ resolve: { conditions: ["node", "import"] } });
    assert.equal(hostResolvedVueImporters(root, node), null, "node condition");
    assert.equal(hostResolvedVueImporters("", clientBuild()), null, "no root");

    // Only the plugin's pnpm hoist fallback finds a `vue` the root cannot resolve.
    assert.equal(hostResolvedVueImporters(isolated, clientBuild()), null, "unresolvable");

    // A `vue` package whose exports pick a file other than the one the plugin pins.
    const vue = path.join(custom, "node_modules", "vue");
    fs.mkdirSync(path.join(vue, "dist"), { recursive: true });
    fs.writeFileSync(path.join(vue, "dist", "vue.runtime.esm-bundler.js"), "export {};");
    fs.writeFileSync(path.join(vue, "custom.mjs"), "export {};");
    fs.writeFileSync(
      path.join(vue, "package.json"),
      JSON.stringify({
        name: "vue",
        exports: { ".": { import: "./custom.mjs" }, "./package.json": "./package.json" },
      }),
    );
    assert.equal(hostResolvedVueImporters(custom, clientBuild()), null, "custom exports");
    fs.writeFileSync(
      path.join(vue, "package.json"),
      JSON.stringify({
        name: "vue",
        exports: {
          ".": { import: { node: "./custom.mjs", default: "./dist/vue.runtime.esm-bundler.js" } },
          "./package.json": "./package.json",
        },
      }),
    );
    assert(hostResolvedVueImporters(custom, clientBuild()), "the pinned entry under exports");
  } finally {
    for (const dir of [root, isolated, custom]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

void test("a build resolves SFC vue imports outside the plugin with the same output", async () => {
  const root = projectWithVue("vize-host-vue-build-");
  fs.mkdirSync(path.join(root, "src"));
  const count = 6;
  for (let index = 0; index < count; index++) {
    fs.writeFileSync(
      path.join(root, "src", `Item${index}.vue`),
      `<script setup lang="ts">
import { ref } from "vue";
const props = defineProps<{ label: string }>();
const count = ref(${index});
</script>
<template><p>{{ props.label }} {{ count }}</p></template>`,
    );
  }
  const imports = Array.from({ length: count }, (_, i) => `import Item${i} from "./Item${i}.vue";`);
  const items = Array.from({ length: count }, (_, i) => `Item${i}`).join(", ");
  fs.writeFileSync(
    path.join(root, "src", "client.ts"),
    `import { createApp, h } from "vue";\n${imports.join("\n")}\ncreateApp({ render: () => [${items}].map((c) => h(c, { label: "x" })) }).mount("#app");\n`,
  );
  fs.writeFileSync(
    path.join(root, "src", "server.ts"),
    `import { createSSRApp, h } from "vue";\nimport { renderToString } from "vue/server-renderer";\n${imports.join("\n")}\nexport const render = () => renderToString(createSSRApp({ render: () => [${items}].map((c) => h(c, { label: "x" })) }));\n`,
  );

  const run = async (leaveToHost: boolean, filters: boolean) => {
    const vueFromSfc = new Map<string, number>();
    const loads = new Map<string, number>();
    const count = (hook: Plugin["resolveId"]) => {
      assert(hook && typeof hook === "object" && "handler" in hook);
      const { handler } = hook;
      const counted = {
        ...hook,
        handler: function (this: { environment?: { name: string } }, ...args: unknown[]) {
          const [source, importer] = args as [string, string | undefined];
          if (source === "vue" && importer?.includes(".vue")) {
            const name = this.environment?.name ?? "?";
            vueFromSfc.set(name, (vueFromSfc.get(name) ?? 0) + 1);
          }
          return (handler as (...a: unknown[]) => unknown).apply(this, args);
        },
      };
      if (!filters) Object.assign(counted, { filter: undefined });
      return counted as Plugin["resolveId"];
    };
    const plugins = vize({}).map((plugin) => {
      if (plugin.name !== "vite-plugin-vize") return plugin;
      const { applyToEnvironment, load } = plugin;
      assert(applyToEnvironment && load && typeof load === "object");
      // A tool that wraps the plugin's hooks, as a profiler or Nuxt's probes do.
      const wrappedLoad = {
        ...load,
        handler: function (this: { environment?: { name: string } }, ...args: unknown[]) {
          const name = this.environment?.name ?? "?";
          loads.set(name, (loads.get(name) ?? 0) + 1);
          return (load.handler as (...a: unknown[]) => unknown).apply(this, args);
        },
      };
      return {
        ...plugin,
        load: wrappedLoad as Plugin["load"],
        resolveId: count(plugin.resolveId),
        async applyToEnvironment(environment: Parameters<typeof applyToEnvironment>[0]) {
          if (!leaveToHost) return true;
          const applied = await applyToEnvironment.call(this, environment);
          if (applied === true || !applied || Array.isArray(applied)) return applied;
          const own = applied as Plugin;
          // Vite warns about, and ignores, config hooks on an environment's copy.
          for (const hook of ["config", "configEnvironment", "configResolved", "configureServer"]) {
            assert.equal(hook in own, false, hook);
          }
          return { ...own, resolveId: count(own.resolveId), applyToEnvironment: undefined };
        },
      } satisfies Plugin;
    });
    const outDir = path.join(root, "dist", `${leaveToHost}-${filters}`);
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: "silent",
      plugins,
      builder: {},
      environments: {
        client: {
          build: {
            outDir: path.join(outDir, "client"),
            minify: false,
            rollupOptions: { input: path.join(root, "src", "client.ts") },
          },
        },
        ssr: {
          build: {
            outDir: path.join(outDir, "ssr"),
            rollupOptions: { input: path.join(root, "src", "server.ts") },
          },
        },
      },
    });
    await builder.buildApp();
    const files = (dir: string): Record<string, string> =>
      Object.fromEntries(
        fs
          .readdirSync(dir, { recursive: true, encoding: "utf8" })
          .filter((file) => fs.statSync(path.join(dir, file)).isFile())
          .sort()
          .map((file) => [file, fs.readFileSync(path.join(dir, file), "utf8")]),
      );
    return {
      vueFromSfc,
      loads,
      client: files(path.join(outDir, "client")),
      ssr: files(path.join(outDir, "ssr")),
    };
  };

  try {
    const plugin = await run(false, true);
    const host = await run(true, true);
    const unfiltered = await run(true, false);
    assert.equal(plugin.vueFromSfc.get("client"), count, "the plugin used to answer each SFC");
    assert.equal(host.vueFromSfc.get("client") ?? 0, 0, "the host filter skips the hook");
    // A host that ignores the filter still reaches the handler, which declines.
    assert.equal(unfiltered.vueFromSfc.get("client"), count);
    // The server environment keeps its own `vue` resolution.
    assert.equal(host.vueFromSfc.get("ssr"), count);
    // The environment's copy keeps the hooks a tool wrapped on the plugin.
    assert.equal(host.loads.get("client"), plugin.loads.get("client"));
    assert((host.loads.get("client") ?? 0) > 0, "the wrapped load hook runs in the client");
    for (const result of [host, unfiltered]) {
      assert.deepEqual(result.client, plugin.client);
      assert.deepEqual(result.ssr, plugin.ssr);
    }
    assert.match(Object.values(plugin.client).join("\n"), /createApp/u, "Vue is bundled");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

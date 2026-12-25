import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import type { Plugin, ResolvedConfig } from "vite";

type Native = typeof import("@vizejs/native");

// Count native calls before the source modules capture the bindings.
const native = createRequire(import.meta.url)("@vizejs/native") as Native;
const calls = new Map<string, number>();
const originals = new Map<string, unknown>();
for (const name of [
  "classifyVitePluginRequest",
  "resolveViteVuePath",
  "resolveViteAliasRequest",
  "splitViteIdQuery",
  "isViteBareSpecifier",
] as const) {
  const original = native[name] as (...args: unknown[]) => unknown;
  originals.set(name, original);
  (native as Record<string, unknown>)[name] = (...args: unknown[]) => {
    calls.set(name, (calls.get(name) ?? 0) + 1);
    return original(...args);
  };
}
after(() => Object.assign(native, Object.fromEntries(originals)));
const count = (name: string) => calls.get(name) ?? 0;

const { makeState } = await import("../test/precompile-cache-project.ts");
const { getSfcModuleRequest } = await import("./sfc-module.ts");
const { loadHook, transformHook } = await import("./load.ts");
const { isPotentialVizeResolveId, resolveVuePath } = await import("./resolve.ts");
const { vize } = await import("./index.ts");

const IDS = [
  "/app/src/Foo.vue",
  "/app/src/Foo.vue?vue&vize",
  "/app/src/Foo.vue?vue&vize-ssr",
  "/app/src/Foo.vue?vue&vize&t=1",
  "/app/src/Foo.vue?vue&type=style&index=0&lang=css",
  "/app/src/Foo.vue?macro=true",
  "/app/src/Foo.vue?nuxt_component=async",
  "/app/src/Foo.vue?raw",
  "/app/src/Foo.client.vue?vue&vize",
  "/@fs/app/src/Foo.vue?vue&vize",
  "\0/app/src/Foo.vue.ts",
  "\0vize-ssr:/app/src/Foo.vue.ts",
  "\0/app/src/Foo.vue.ts?macro=true",
];

function devState() {
  const state = makeState("/app");
  state.server = {} as never;
  return state;
}

void test("a dev server classifies an id once across the hooks of its requests", async () => {
  const state = devState();
  for (const id of IDS) {
    const before = count("classifyVitePluginRequest");
    const answer = getSfcModuleRequest(state, id);
    const classified = count("classifyVitePluginRequest") - before;
    assert.deepEqual(answer, getSfcModuleRequest(makeState("/app"), id), id);
    for (let request = 0; request < 3; request++) {
      const again = count("classifyVitePluginRequest");
      assert.equal(getSfcModuleRequest(state, id), answer, id);
      await transformHook(state, "", id);
      assert.equal(count("classifyVitePluginRequest"), again, `${id} is classified once`);
    }
    assert.ok(classified <= 3, id);
  }
});

void test("a build classifies every request afresh", () => {
  const state = makeState("/app");
  for (const id of ["/app/src/Foo.vue?vue&vize", "\0/app/src/Foo.vue.ts"]) {
    const first = getSfcModuleRequest(state, id);
    const before = count("classifyVitePluginRequest");
    const second = getSfcModuleRequest(state, id);
    assert.deepEqual(second, first, id);
    assert.notEqual(second, first, id);
    assert.ok(count("classifyVitePluginRequest") > before, id);
    assert.equal(state.requestFacts, undefined, id);
  }
});

void test("dev answers are shared, so they cannot be changed", () => {
  const state = devState();
  const sfc = getSfcModuleRequest(state, "/app/src/Foo.vue?vue&vize");
  assert.ok(sfc && Object.isFrozen(sfc));
  assert.throws(() => {
    (sfc as { realPath: string }).realPath = "/elsewhere.vue";
  }, TypeError);
  assert.equal(loadHook(state, "/app/src/Missing.vue?vue&vize"), null);
});

void test("a root-relative Vue path asks the filesystem on every resolve", () => {
  const state = devState();
  const before = count("resolveViteVuePath");
  for (let request = 0; request < 3; request++) {
    assert.equal(
      resolveVuePath(state, "./Bar.vue", "/app/src/Foo.vue?vue&vize"),
      "/app/src/Bar.vue",
    );
  }
  assert.equal(count("resolveViteVuePath"), before + 1, "a relative path is kept");
  for (let request = 0; request < 3; request++) {
    assert.equal(resolveVuePath(state, "/src/Bar.vue"), "/app/src/Bar.vue");
  }
  assert.equal(count("resolveViteVuePath"), before + 4, "a root-relative path is not");
});

void test("ordinary dependency ids never reach the native request parsers", () => {
  const split = count("splitViteIdQuery");
  const bare = count("isViteBareSpecifier");
  for (const id of ["react", "./util.ts", "/src/main.ts", "@scope/pkg", "lodash-es?v=1"]) {
    assert.equal(isPotentialVizeResolveId(id), false, id);
  }
  assert.equal(count("splitViteIdQuery"), split);
  assert.equal(count("isViteBareSpecifier"), bare);
  for (const id of [
    "vue",
    "vue?v=1",
    "vue/dist/vue.esm-bundler.js",
    "vue-router",
    "vue-router/auto",
  ]) {
    assert.equal(isPotentialVizeResolveId(id), true, id);
  }
  for (const id of ["vuex", "vue/server-renderer", "vue-routerx", "vue-demi"]) {
    assert.equal(isPotentialVizeResolveId(id), false, id);
  }
});

function hook<T>(value: T | { handler: T } | undefined): T {
  assert.ok(value);
  return typeof value === "function" ? value : (value as { handler: T }).handler;
}

function resolvedConfig(alias: { find: string; replacement: string }[]): ResolvedConfig {
  return {
    root: "/app",
    base: "/",
    mode: "development",
    command: "serve",
    isProduction: false,
    build: { assetsDir: "assets", ssr: false, sourcemap: false },
    define: {},
    plugins: [],
    resolve: { alias },
  } as unknown as ResolvedConfig;
}

void test("a dev server's answers start over when its config resolves again", async () => {
  // A restarted dev server resolves its config again with the same plugin objects.
  const plugin = vize({ configMode: false }).find(
    (candidate) => candidate.name === "vite-plugin-vize",
  ) as Plugin;
  const asked: string[] = [];
  const context = {
    environment: { name: "client" },
    async resolve(id: string) {
      asked.push(id);
      return null;
    },
  };
  const importer = "/app/src/App.vue?vue&vize";
  for (const replacement of ["/app/lib-a", "/app/lib-b"]) {
    await hook(plugin.configResolved).call(
      {} as never,
      resolvedConfig([{ find: "@lib", replacement }]),
    );
    await hook(plugin.configureServer).call(
      {} as never,
      {
        config: {},
        httpServer: new EventEmitter(),
        watcher: new EventEmitter(),
        middlewares: { use() {} },
      } as never,
    );
    asked.length = 0;
    await hook(plugin.resolveId).call(context as never, "@lib/util", importer, {} as never);
    assert.ok(asked.includes(`${replacement}/util`), `${replacement}: ${asked.join(", ")}`);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { BUN_LOAD_FILTER, BUN_RESOLVE_FILTER } from "./bun-filters.ts";
import { BUN_RUNTIME_FILTER, createBunRuntimeCompiler, uncompiledModule } from "./bun-runtime.ts";
import { bunHotReloadCode } from "./bun-hot-reload.ts";
import { normalizeOptions } from "./unplugin.ts";
import { resolveFixturePath } from "./test/helpers.ts";

void test("Bun bundler filters admit every id the shared hooks claim", () => {
  for (const id of [
    "/p/App.vue",
    "/p/App.vue?vue&type=style&index=0&lang.css",
    "/p/App.vue?vue&type=style&index=0&module&lang.module.css",
    "/p/Comp.tsx",
    "/p/Comp.jsx",
    "/p/view.tsrx",
    "/p/styles/a.css.__vize_style_0?vue&type=style&index=0&owner=%2Fp%2FApp.vue&lang.css",
  ]) {
    assert.ok(BUN_LOAD_FILTER.test(id), id);
  }
  for (const id of [
    "/p/main.ts",
    "/p/node_modules/vue/index.mjs",
    "/p/a.css",
    "/p/vue.config.js",
  ]) {
    assert.ok(!BUN_LOAD_FILTER.test(id), id);
  }
  assert.ok(BUN_RESOLVE_FILTER.test("./App.vue?vue&type=style&index=0&lang.css"));
  assert.ok(!BUN_RESOLVE_FILTER.test("./App.vue"));
  assert.ok(!BUN_RESOLVE_FILTER.test("vue"));
  assert.ok(!BUN_RESOLVE_FILTER.test("./vue-helpers.ts?vuex"));
});

void test("the Bun runtime compiler compiles an SFC with run-time style injection", (t) => {
  const compile = createBunRuntimeCompiler(normalizeOptions({ isProduction: false }));
  const app = resolveFixturePath("basic", "App.vue");
  assert.ok(BUN_RUNTIME_FILTER.test(app));
  const module = compile(app);
  t.assert.equal(module?.loader, "ts");
  t.assert.match(module?.contents ?? "", /Hello from Vize unplugin/);
  t.assert.doesNotMatch(module?.contents ?? "", /<template>/);
  t.assert.match(module?.contents ?? "", /typeof document !== "undefined"/);
  t.assert.match(module?.contents ?? "", /color:\s*tomato/);
  // The runtime has no style modules to import.
  t.assert.doesNotMatch(module?.contents ?? "", /\?vue&type=style/);
});

void test("the Bun runtime compiler leaves excluded modules to Bun", (t) => {
  const compile = createBunRuntimeCompiler(normalizeOptions({ exclude: [/App\.vue$/] }));
  t.assert.equal(compile(resolveFixturePath("basic", "App.vue")), undefined);
  const hostCompiler = createBunRuntimeCompiler(
    normalizeOptions({ compatibility: { hostCompiler: true } }),
  );
  t.assert.equal(hostCompiler(resolveFixturePath("basic", "App.vue")), undefined);
  t.assert.deepEqual(uncompiledModule("/p/node_modules/lib/Widget.vue"), {
    contents: 'export default "/p/node_modules/lib/Widget.vue";',
    loader: "js",
  });
  const jsx = uncompiledModule(resolveFixturePath("jsx", "App.jsx"));
  t.assert.equal(jsx.loader, "jsx");
});

void test("Bun dev-server HMR code self-accepts through the literal import.meta.hot form", (t) => {
  const code = bunHotReloadCode("0123abcd");
  t.assert.match(code, /typeof __VUE_HMR_RUNTIME__ !== "undefined"/);
  t.assert.match(code, /if \(import\.meta\.hot\)/);
  t.assert.match(code, /import\.meta\.hot\.accept\(\)/);
  t.assert.match(code, /import\.meta\.hot\.data\.vize = current/);
  t.assert.doesNotMatch(code, /\.dispose\(/);
  t.assert.match(code, /api\.createRecord\('0123abcd', _sfc_main\)/);
  t.assert.doesNotMatch(code, /module\.hot/);
});

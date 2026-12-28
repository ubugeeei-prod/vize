import assert from "node:assert/strict";
import { test } from "node:test";
import { clearCompilationCache, compileFile } from "./compiler.ts";

const filename = "/app/src/App.vue";
const source = "<template><scene><x-button></x-button></scene></template>";

// The loader forwards additional native options from JavaScript configurations.
for (const [option, a, b, marker] of [
  ["runtimeModuleName", "runtime-one", "runtime-two", /from "runtime-two"/],
  ["customElements", ["x-button"], [], /resolveComponent\("x-button"\)/],
  ["customRenderer", true, false, /resolveComponent\("scene"\)/],
] as const) {
  void test(`changing ${option} on the same file matches a cold compile`, () => {
    const compile = (value: typeof a | typeof b) =>
      compileFile(filename, source, { compilerOptions: { sourceMap: false, [option]: value } });
    clearCompilationCache();
    const first = compile(a);
    const second = compile(b);
    assert.deepEqual(first.errors, []);
    assert.deepEqual(second.errors, []);
    assert.doesNotMatch(first.code, marker);
    assert.match(second.code, marker);
    assert.notEqual(first.hmr?.options, second.hmr?.options);
    assert.equal(compile(a), first);
    clearCompilationCache();
    assert.deepEqual(second, compile(b));
  });
}

void test("cache hits use effective loader overrides and current array contents", () => {
  clearCompilationCache();
  const customElements = ["x-button"];
  const compilerOptions = { customElements, sourceMap: false, runtimeModuleName: "custom-vue" };
  const first = compileFile(filename, source, { compilerOptions });
  const reordered = {
    runtimeModuleName: "custom-vue",
    sourceMap: true,
    filename: "ignored.vue",
    scopeId: "ignored",
    customElements: [...customElements],
  };
  const equivalent = { sourceMap: false, compilerOptions: reordered };
  assert.equal(compileFile(filename, source, equivalent), first);
  customElements.length = 0;
  const changed = compileFile(filename, source, { compilerOptions });
  assert.doesNotMatch(first.code, /resolveComponent\("x-button"\)/);
  assert.match(changed.code, /resolveComponent\("x-button"\)/);
  clearCompilationCache();
  assert.deepEqual(compileFile(filename, source, equivalent), first);
});

void test("cache separates adapter-only inputs and replaces stale source", () => {
  clearCompilationCache();
  const asset = '<template><img src="./logo.png"></template>';
  const first = compileFile(filename, asset, { rootContext: "/app" });
  assert.equal(first.templateAssetUrls.length, 1);
  assert.equal(
    compileFile(filename, asset, { rootContext: "/app", transformAssetUrls: true }),
    first,
  );
  assert.notEqual(compileFile(filename, asset, { rootContext: "/app/src" }).scopeId, first.scopeId);
  const disabled = compileFile(filename, asset, { rootContext: "/app", transformAssetUrls: false });
  assert.deepEqual(disabled.templateAssetUrls, []);
  const ce = compileFile(filename, asset, { rootContext: "/app", isCustomElement: true });
  assert.equal(ce.isCustomElement, true);
  const changed = compileFile(filename, source, { rootContext: "/app" });
  assert.deepEqual(changed.templateAssetUrls, []);
  assert.notEqual(compileFile(filename, asset, { rootContext: "/app" }), first);
});

void test("production edits replace the entry even when the scope ID changes", () => {
  clearCompilationCache();
  const options = { isProduction: true, rootContext: "/app" };
  const first = compileFile(filename, source, options);
  const edited = compileFile(filename, "<template><p>edited</p></template>", options);
  assert.notEqual(edited.scopeId, first.scopeId);
  assert.equal(compileFile(filename, "<template><p>edited</p></template>", options), edited);
  assert.notEqual(compileFile(filename, source, options), first);
});

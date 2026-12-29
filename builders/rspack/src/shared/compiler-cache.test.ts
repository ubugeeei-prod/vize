import assert from "node:assert/strict";
import { test } from "node:test";
import { clearCompilationCache, compileFile } from "./compiler.ts";

const filename = "/app/src/App.vue";
const source = "<template><scene><x-button></x-button></scene></template>";

const props = `<script setup>const { label } = defineProps(['label'])</script>
<template>{{ label }}</template>`;

for (const [option, input, a, b, marker] of [
  ["runtimeModuleName", source, "runtime-one", "runtime-two", /from "runtime-two"/],
  ["customElements", source, ["x-button"], [], /resolveComponent\("x-button"\)/],
  ["customRenderer", source, true, false, /resolveComponent\("scene"\)/],
  ["whitespace", "<template><p>a   b</p></template>", "condense", "preserve", /a   b/],
  ["propsDestructure", props, false, true, /\$props\.label/],
  ["templateComments", "<template><p><!--keep-->x</p></template>", false, true, /keep/],
  [
    "templateHoistStatic",
    '<template><div class="a">{{ x }}</div></template>',
    false,
    true,
    /_hoisted_/,
  ],
  [
    "templateCacheHandlers",
    '<template><button @click="save" /></template>',
    false,
    true,
    /_cache\[/,
  ],
] as const) {
  void test(`changing ${option} changes render output and HMR identity`, () => {
    const compile = (value: typeof a | typeof b) =>
      compileFile(filename, input, { compilerOptions: { sourceMap: false, [option]: value } });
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
    assert.deepEqual(compile(b), second);
  });
}

void test("propsDestructure can reject destructuring after a successful compile", () => {
  assert.deepEqual(compileFile(filename, props).errors, []);
  const result = compileFile(filename, props, { compilerOptions: { propsDestructure: "error" } });
  assert.match(result.errors.join("\n"), /props destructure.*prohibited/i);
});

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

void test("Vapor protocol overrides participate in cache and HMR identity", () => {
  const conditional = "<template><p v-if='ok'>yes</p><b v-else>no</b></template>";
  const compile = (vaporIndexedIf: boolean) =>
    compileFile(filename, conditional, { vapor: true, compilerOptions: { vaporIndexedIf } });
  const older = compile(false);
  const newer = compile(true);
  assert.match(older.code, /_createIf\(.*?, \(\) =>/);
  assert.match(newer.code, /_createIf\(.*?\? 0 : 1, _branch =>/);
  assert.notEqual(older.hmr?.options, newer.hmr?.options);
  assert.equal(compile(false), older);
});

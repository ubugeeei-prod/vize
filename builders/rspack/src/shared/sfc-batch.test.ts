import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type * as Native from "@vizejs/native";

// Intercept the binding before the adapter loads it. Count both APIs so a
// fallback cannot make the parity assertions pass without exercising a batch.
const binding = createRequire(import.meta.url)("@vizejs/native") as typeof Native;
const { compileSfc, compileSfcBatchWithResults } = binding;
const calls: string[][] = [];
let singles = 0;
const failures = [
  "throws",
  "drops a result",
  "changes the scope",
  "reorders files",
  "omits styles",
] as const;
let failure: (typeof failures)[number] | undefined;

void test("native groups preserve the per-file compiler contract", async (t) => {
  t.mock.method(binding, "compileSfc", (...args: Parameters<typeof compileSfc>) => {
    singles++;
    return compileSfc(...args);
  });
  t.mock.method(
    binding,
    "compileSfcBatchWithResults",
    (...args: Parameters<typeof compileSfcBatchWithResults>) => {
      calls.push(args[0].map((file) => file.path));
      if (failure === "throws") throw new Error("unsupported batch");
      const batch = compileSfcBatchWithResults(...args);
      if (failure === "drops a result") batch.results.pop();
      if (failure === "changes the scope") batch.results[1].scopeId = "wrong";
      if (failure === "reorders files") batch.results.reverse();
      if (failure === "omits styles") Reflect.deleteProperty(batch.results[1], "styles");
      return batch;
    },
  );
  const { clearCompilationCache, compileFile, compileLoaderFile } = await import("./compiler.ts");
  const source = `<script setup lang="ts">
const label: string = "title"
const count = defineModel<number>()
</script>
<template><x-item>{{ label }} {{ count }}</x-item></template>
<style scoped>.a { color: red }</style>
<i18n lang="json">{}</i18n>`;
  const compilation = {};

  await t.test(
    "interleaved inputs group by effective options, keeping maps, HMR and scoped styles",
    async () => {
      const cases = [
        {},
        { isProduction: true },
        { isProduction: true, ssr: true },
        { compilerOptions: { customElements: ["x-item"], runtimeModuleName: "custom-vue" } },
        { sourceMap: false },
        { vapor: true },
        { compilerOptions: { isTs: false } },
      ];
      const inputs = [0, 1].flatMap((copy) =>
        cases.map((options, id) => ({ path: `/src/Test${id}-${copy}.vue`, options })),
      );
      clearCompilationCache();
      const output = await Promise.all(
        inputs.map((file) =>
          Promise.resolve(compileLoaderFile(compilation, file.path, source, file.options)),
        ),
      );
      assert.deepEqual(
        calls,
        cases.map((_, id) => [`/src/Test${id}-0.vue`, `/src/Test${id}-1.vue`]),
      );
      assert.equal(singles, 0);
      assert.ok(output[0].map);
      assert.ok(output[0].hasScoped);
      assert.equal(output[0].styles.length, 1);
      assert.equal(output[0].customBlocks.length, 1);
      assert.ok(output[0].hmr?.template);
      assert.ok(output[0].hmr?.script);
      assert.equal(output[4].map, undefined);
      clearCompilationCache();
      assert.deepEqual(
        output,
        inputs.map((file) => compileFile(file.path, source, file.options)),
      );
    },
  );

  await t.test(
    "each loader receives its own result even if a sibling has a template error",
    async () => {
      clearCompilationCache();
      const bad = "<template><div></template>";
      const good = "<template><h1>ok</h1></template>";
      const before = singles;
      const batches = calls.length;
      const [error, success] = await Promise.all([
        compileLoaderFile(compilation, "Bad.vue", bad, {}),
        compileLoaderFile(compilation, "Good.vue", good, {}),
      ]);
      assert.equal(calls.length, batches + 1);
      assert.equal(singles, before);
      assert.ok(error.errors.length);
      assert.deepEqual(success.errors, []);
      assert.equal(compileFile("Good.vue", good), success);
      assert.notEqual(compileFile("Bad.vue", bad), error);
      assert.deepEqual(compileFile("Bad.vue", bad), error);
    },
  );

  await t.test("adapter-only options stay local to each file in a shared batch", async () => {
    clearCompilationCache();
    const template = '<template><img src="./icon.png" /></template>';
    const before = singles;
    const [regular, element] = await Promise.all([
      compileLoaderFile(compilation, "Regular.vue", template, {}),
      compileLoaderFile(compilation, "Element.vue", template, {
        isCustomElement: true,
        transformAssetUrls: false,
      }),
    ]);
    assert.deepEqual(calls.at(-1), ["Regular.vue", "Element.vue"]);
    assert.equal(singles, before);
    assert.equal(regular.templateAssetUrls.length, 1);
    assert.equal(element.templateAssetUrls.length, 0);
    assert.equal(regular.hmr?.canRerender, true);
    assert.equal(element.hmr?.canRerender, false);
  });

  for (const kind of failures) {
    await t.test(`retry files individually when the batch ${kind}`, async () => {
      clearCompilationCache();
      failure = kind;
      const before = singles;
      const batches = calls.length;
      const paths = ["First.vue", "Second.vue"];
      const output = await Promise.all(
        paths.map((file) => Promise.resolve(compileLoaderFile(compilation, file, source, {}))),
      );
      assert.equal(calls.length, batches + 1);
      assert.equal(singles - before, paths.length);
      clearCompilationCache();
      assert.deepEqual(
        output,
        paths.map((file) => compileFile(file, source)),
      );
      failure = undefined;
    });
  }
});

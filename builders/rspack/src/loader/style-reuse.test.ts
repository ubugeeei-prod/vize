import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

void test("style requests reuse the SFC descriptor only for matching loader input", async (t) => {
  // Count extractions before the loaders capture the native bindings.
  const native = createRequire(import.meta.url)(
    "@vizejs/native",
  ) as typeof import("@vizejs/native");
  const extract = t.mock.method(native, "extractSfcStyleBlocks");
  const { default: main } = await import("./index.ts");
  const { default: style } = await import("./style-loader.ts");
  const source = `<template><p /></template>
<style scoped>p { color: red }</style>
<style module="theme">.text { color: blue }</style>
<style lang="scss">  $color: green;  </style>`;
  const taps: ((stats: { compilation: object }) => void)[] = [];
  const done = { tap: (_name: string, release: (typeof taps)[number]) => taps.push(release) };
  const compiler = { hooks: { done, failed: { tap() {} } } };
  const compilation = { compiler };
  const dependencies: string[] = [];
  function load(input: string, owner: object | undefined, index?: number, file = "/src/App.vue") {
    return new Promise<string>((resolve, reject) => {
      const context = {
        _compilation: owner,
        resourcePath: file,
        resourceQuery: index === undefined ? "" : `?vue&type=style&index=${index}`,
        rootContext: "/src",
        mode: "development",
        getOptions: () => ({ hotReload: false }),
        addDependency: (name: string) => dependencies.push(name),
        emitError: reject,
        async: () => (error: Error | null, code: string) => (error ? reject(error) : resolve(code)),
      } as never;
      if (index === undefined) main.call(context, input);
      else style.call(context, input);
    });
  }

  await load(source, compilation);
  assert.equal(await load(source, compilation, 2), "  $color: green;  ");
  assert.equal(await load(source, compilation, 0), "p { color: red }");
  assert.equal(await load(source, compilation, 1), ".text { color: blue }");
  assert.equal(extract.mock.callCount(), 0);
  assert.deepEqual(dependencies, Array(4).fill("/src/App.vue"));

  // A pre-loader can transform the input differently for style sub-requests.
  const edited = source.replace("red", "tan");
  assert.equal(await load(edited, compilation, 0), "p { color: tan }");
  assert.equal(await load(edited, compilation, 1), ".text { color: blue }");
  assert.equal(extract.mock.callCount(), 1);
  assert.equal(await load(edited, compilation, 0, "/src/Other.vue"), "p { color: tan }");
  assert.equal(extract.mock.callCount(), 2);

  // A rebuild can start at the style loader without running the owner again.
  const rebuild = { compiler };
  assert.equal(await load(edited, rebuild, 0), "p { color: tan }");
  assert.equal(await load(edited, rebuild, 1), ".text { color: blue }");
  assert.equal(extract.mock.callCount(), 3);
  await load(source, undefined);
  assert.equal(await load(source, undefined, 0), "p { color: red }");
  assert.equal(extract.mock.callCount(), 4);

  // Release source text even if stats keep the finished compilation alive.
  assert.equal(taps.length, 1);
  taps[0]({ compilation });
  assert.equal(await load(edited, rebuild, 0), "p { color: tan }");
  assert.equal(extract.mock.callCount(), 4);
  assert.equal(await load(edited, compilation, 0), "p { color: tan }");
  assert.equal(extract.mock.callCount(), 5);
});

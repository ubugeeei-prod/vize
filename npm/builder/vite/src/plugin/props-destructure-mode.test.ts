import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import native from "@vizejs/native";
import ts from "typescript";
import { compileFile, VizeSfcCompileError } from "../compiler.ts";
import { buildCompileBatchOptions, buildCompileFileOptions } from "../compile-options.ts";
import type { VizeOptions } from "../types.ts";
import { getCompileOptionsForRequest } from "./state.ts";
import { computePrecompileCacheKey } from "./precompile-cache-key.ts";
import { mergeCompilerOptions } from "./compiler-config.ts";
import { createFileCompilerOptions } from "./compiler-scopes.ts";

void test("native False SSR output matches the pinned source-built CLI module byte for byte", () => {
  const root = new URL(
    "../../../../../tests/_fixtures/differential/compiler/props-destructure-disabled/",
    import.meta.url,
  );
  const input = fs.readFileSync(new URL("Layout.vue.txt", root), "utf8");
  const expected = fs.readFileSync(new URL("module.expected.txt", root), "utf8");
  const result = native.compileSfc(input, {
    filename: "Layout.vue",
    propsDestructure: false,
    ssr: true,
    inlineTemplate: false,
    isTs: false,
    isProd: false,
  });
  assert.equal(result.code, expected);
  assert.deepEqual(
    [result.css, result.errors, result.warnings, result.macroArtifacts],
    [undefined, [], [], []],
  );
});

const require = createRequire(import.meta.url);
const source =
  '<script setup>const { count } = defineProps(["count"])</script><template>{{ count }}</template>';
const filename = "/app/Widget.vue";

for (const [form, init] of [
  ["outer assertion", "defineProps<{ count: number }>() as any"],
  ["parenthesized callee", "(defineProps)<{ count: number }>()"],
] as const) {
  for (const mode of [undefined, true, false] as const) {
    void test(`typed ${form} declares runtime props and delivers SSR values (${String(mode)})`, async () => {
      const input = `<script setup lang="ts">const { count } = ${init};</script><template><p>{{ count }}</p></template>`;
      assert.equal(await renderNativeSsr(input, mode, { count: 7 }), "<p>7</p>");
    });
  }
}

void test("typed callee wrappers remain ordinary local calls in every props mode", async () => {
  const input =
    '<script setup lang="ts">function defineProps(n: number) { return { count: n }; } const { count: first } = defineProps!(1); const { count: second } = (defineProps as typeof defineProps)(2); const { count: third } = (defineProps satisfies typeof defineProps)(3); const { count: fourth } = defineProps?.(4);</script><template><p>{{ first }}:{{ second }}:{{ third }}:{{ fourth }}</p></template>';
  for (const mode of [undefined, true, false, "error"] as const) {
    assert.equal(await renderNativeSsr(input, mode), "<p>1:2:3:4</p>");
  }
});

const cases: [string, VizeOptions, boolean][] = [
  ["default", {}, true],
  ["features true", { features: { propsDestructure: true } }, true],
  ["script true", { script: { propsDestructure: true } }, true],
  ["features false", { features: { propsDestructure: false } }, false],
  ["script false", { script: { propsDestructure: false } }, false],
  [
    "features false overrides script true",
    { features: { propsDestructure: false }, script: { propsDestructure: true } },
    false,
  ],
  [
    "features true overrides script false",
    { features: { propsDestructure: true }, script: { propsDestructure: false } },
    true,
  ],
  [
    "features false overrides script error",
    { features: { propsDestructure: false }, script: { propsDestructure: "error" } },
    false,
  ],
];

void test("shared compiler.script.propsDestructure reaches runtime with plugin overrides", () => {
  for (const mode of [false, true, "error"] as const) {
    const shared = { compiler: { script: { propsDestructure: mode } }, entries: [] };
    const mergedOptions = mergeCompilerOptions({}, shared);
    const options = getCompileOptionsForRequest({ isProduction: true, mergedOptions }, false);
    if (mode === "error") assert.throws(() => compileFile(filename, new Map(), options, source));
    else
      assert.deepEqual(
        observe(compileFile(filename, new Map(), options, source).code),
        mode ? ["1", "2"] : ["1", "1"],
      );
    const override = mergeCompilerOptions({ script: { propsDestructure: false } }, shared);
    assert.equal(override.script?.propsDestructure, false);
    assert.equal(
      mergeCompilerOptions({ script: { propsDestructure: undefined } }, shared).script
        ?.propsDestructure,
      mode,
    );
  }
});

void test("shared scoped script mode applies per file and preserves an empty nested override", () => {
  const resolve = createFileCompilerOptions(
    {
      compiler: { script: { propsDestructure: false } },
      entries: [
        { files: ["reactive/**"], compiler: { script: { propsDestructure: true } } },
        { files: ["captured/**"], compiler: { script: {} } },
      ],
    },
    "/app",
    {},
  )!;
  for (const [file, expected] of [
    ["reactive/Widget.vue", ["1", "2"]],
    ["captured/Widget.vue", ["1", "1"]],
  ] as const) {
    const options = getCompileOptionsForRequest(
      { isProduction: true, mergedOptions: resolve(`/app/${file}`) },
      false,
    );
    assert.deepEqual(observe(compileFile(filename, new Map(), options, source).code), expected);
  }
});

void test("undefined scoped mode inherits shared False and Error semantics", () => {
  for (const mode of [false, "error"] as const) {
    const resolve = createFileCompilerOptions(
      {
        compiler: { script: { propsDestructure: mode } },
        entries: [{ compiler: { script: { propsDestructure: undefined } } }],
      },
      "/app",
      {},
    )!;
    const mergedOptions = resolve(filename);
    assert.equal(mergedOptions.script?.propsDestructure, mode);
    const options = getCompileOptionsForRequest({ isProduction: true, mergedOptions }, false);
    if (mode === "error") assert.throws(() => compileFile(filename, new Map(), options, source));
    else
      assert.deepEqual(observe(compileFile(filename, new Map(), options, source).code), ["1", "1"]);
  }
});

for (const [name, mergedOptions, reactive] of cases) {
  void test(`props destructure runtime: ${name}`, () => {
    const options = getCompileOptionsForRequest({ isProduction: true, mergedOptions }, false);
    const compiled = compileFile(filename, new Map(), options, source);
    assert.deepEqual(observe(compiled.code), reactive ? ["1", "2"] : ["1", "1"]);
  });
}

void test("props destructure error mode reaches compilation with features precedence", () => {
  for (const mergedOptions of [
    { features: { propsDestructure: "error" } },
    { script: { propsDestructure: "error" } },
    { features: { propsDestructure: "error" }, script: { propsDestructure: false } },
  ] satisfies VizeOptions[]) {
    const options = getCompileOptionsForRequest({ isProduction: true, mergedOptions }, false);
    for (const input of [
      source,
      '<script setup lang="ts">const { count } = (defineProps<{ count: number }>() as { count: number })</script><template>{{ count }}</template>',
      '<script setup lang="ts">const { count } = (defineProps)<{ count: number }>()</script><template>{{ count }}</template>',
    ]) {
      assert.throws(
        () => compileFile(filename, new Map(), options, input),
        (error) =>
          error instanceof VizeSfcCompileError &&
          error.diagnostics[0] === "Props destructure is explicitly prohibited via config.",
      );
    }
  }
});

for (const [form, init] of [
  ["bare", "withDefaults(defineProps<{ count?: number }>(), { count: 1 })"],
  ["parenthesized", "(withDefaults)((defineProps)<{ count?: number }>(), { count: 1 })"],
  ["inner parentheses", "withDefaults((defineProps<{ count?: number }>()), { count: 1 })"],
  ["outer assertion", "withDefaults(defineProps<{ count?: number }>(), { count: 1 }) as any"],
] as const) {
  for (const mode of [undefined, true, false, "error"] as const) {
    void test(`withDefaults ${form} keeps captured props in every mode (${String(mode)})`, async () => {
      const script = `<script setup lang="ts">const { count } = ${init};</script>`;
      const input = script + "<template>{{ count }}</template>";
      const options = getCompileOptionsForRequest(
        { isProduction: true, mergedOptions: { script: { propsDestructure: mode } } },
        false,
      );
      const compiled = compileFile(filename, new Map(), options, input);
      assert.deepEqual(observe(compiled.code), ["1", "1"]);
      const batchOptions = { ...buildCompileBatchOptions(options), threads: 1 };
      const files = [{ path: filename, source: input }];
      const single = native.compileSfcBatchWithResults(files, batchOptions);
      const targets = native.compileSfcBatchForTargets(files, batchOptions, [
        { ssr: false, inlineTemplate: true },
      ]);
      for (const result of [single, ...targets.targets]) {
        assert.deepEqual([result.successCount, result.failedCount], [1, 0]);
        assert.deepEqual(result.results[0].errors, []);
        assert.deepEqual(observe(result.results[0].code), ["1", "1"]);
      }
      const ssr = script + "<template><p>{{ count }}</p></template>";
      assert.equal(await renderNativeSsr(ssr, mode), "<p>1</p>");
      assert.equal(await renderNativeSsr(ssr, mode, { count: 7 }), "<p>7</p>");
    });
  }
}

void test("withDefaults rejects a TypeScript-wrapped first argument in every mode", () => {
  const input =
    '<script setup lang="ts">definePage({name:"counter"}); const { count } = withDefaults((defineProps<{count?:number}>() as {count?:number}), {count:1});</script><template>{{count}}</template>';
  for (const propsDestructure of [undefined, true, false, "error"] as const) {
    const result = native.compileSfc(input, { filename, propsDestructure });
    assert.deepEqual(result.errors, ["withDefaults' first argument must be a defineProps call."]);
  }
});

void test("local withDefaults callees retain their runtime meaning in every mode", async () => {
  const input =
    '<script setup lang="ts">function withDefaults(n: number) { return { count: n }; } const { count: first } = withDefaults!(1); const { count: second } = (withDefaults as typeof withDefaults)(2); const { count: third } = (withDefaults satisfies typeof withDefaults)(3); const { count: fourth } = withDefaults?.(4); function make() { function withDefaults(n: number) { return { count: n }; } return withDefaults(5); } const { count: fifth } = make();</script><template><p>{{ first }}:{{ second }}:{{ third }}:{{ fourth }}:{{ fifth }}</p></template>';
  for (const mode of [undefined, true, false, "error"] as const) {
    assert.equal(await renderNativeSsr(input, mode), "<p>1:2:3:4:5</p>");
  }
});

void test("error mode admits a props object without destructuring", () => {
  const options = getCompileOptionsForRequest(
    { isProduction: true, mergedOptions: { features: { propsDestructure: "error" } } },
    false,
  );
  const result = compileFile(
    filename,
    new Map(),
    options,
    '<script setup>const props = defineProps(["count"])</script><template>{{ props.count }}</template>',
  );
  assert.deepEqual(observe(result.code), ["1", "2"]);
});

void test("disabled destructures retain aliases, defaults, rest, nested locals and parentheses", () => {
  const options = getCompileOptionsForRequest(
    { isProduction: true, mergedOptions: { features: { propsDestructure: false } } },
    false,
  );
  for (const [script, expression] of [
    ['const { count: initial } = defineProps(["count"])', "initial"],
    ['const { count = 3 } = defineProps(["count"])', "count"],
    ['const { ...rest } = defineProps(["count"])', "rest.count"],
    ['const { count: { value } } = defineProps(["count"])', "value"],
    ['const { count } = (defineProps(["count"]))', "count"],
  ]) {
    const nested = expression === "value";
    const compiled = compileFile(
      filename,
      new Map(),
      options,
      `<script setup>${script}</script><template>{{ ${expression} }}</template>`,
    );
    assert.deepEqual(observe(compiled.code, nested), ["1", "1"]);
  }
});

void test("disabled typed destructures retain local reads through TypeScript wrappers", () => {
  const options = getCompileOptionsForRequest(
    { isProduction: true, mergedOptions: { script: { propsDestructure: false } } },
    false,
  );
  for (const init of [
    "defineProps<{ count: number }>()",
    "(defineProps<{ count: number }>() as { count: number })",
    "(defineProps<{ count: number }>() satisfies { count: number })",
  ]) {
    const compiled = compileFile(
      filename,
      new Map(),
      options,
      `<script setup lang="ts">const { count } = ${init}</script><template>{{ count }}</template>`,
    );
    assert.deepEqual(observe(compiled.code), ["1", "1"]);
  }
});

void test("a disabled props destructure retains a sibling slots destructure", () => {
  const options = getCompileOptionsForRequest(
    { isProduction: true, mergedOptions: { features: { propsDestructure: false } } },
    false,
  );
  const compiled = compileFile(
    filename,
    new Map(),
    options,
    '<script setup>const { count } = defineProps(["count"]), { header } = defineSlots();</script><template>{{ count + header() }}</template>',
  );
  assert.deepEqual(observe(compiled.code, false, { header: () => "header" }), [
    "1header",
    "1header",
  ]);
});

void test("both native code-returning batch routes honor every mode", () => {
  for (const mode of [false, true, "error"] as const) {
    const options = getCompileOptionsForRequest(
      { isProduction: true, mergedOptions: { features: { propsDestructure: mode } } },
      false,
    );
    const batchOptions = { ...buildCompileBatchOptions(options), threads: 1 };
    const files = [{ path: filename, source }];
    const singleTarget = native.compileSfcBatchWithResults(files, batchOptions);
    const multipleTargets = native.compileSfcBatchForTargets(files, batchOptions, [
      { ssr: false, inlineTemplate: true },
      { ssr: true, inlineTemplate: false },
    ]);
    assert.equal(multipleTargets.targets.length, 2);
    for (const [index, batch] of [singleTarget, ...multipleTargets.targets].entries()) {
      assert.deepEqual([batch.successCount, batch.failedCount], mode === "error" ? [0, 1] : [1, 0]);
      assert.equal(batch.results.length, 1);
      const result = batch.results[0];
      assert.deepEqual(
        result.errors,
        mode === "error" ? ["Props destructure is explicitly prohibited via config."] : [],
      );
      if (mode !== "error" && index < 2)
        assert.deepEqual(observe(result.code), mode ? ["1", "2"] : ["1", "1"]);
    }
  }
});

void test("the stats-only native batch route rejects prohibited destructures", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-props-mode-"));
  try {
    const file = path.join(root, "Widget.vue");
    fs.writeFileSync(file, source);
    const pattern = file.split(path.sep).join("/");
    const options = { propsDestructure: "error", threads: 1 };
    const result = native.compileSfcBatch(pattern, options);
    assert.deepEqual([result.success, result.failed], [0, 1]);
    fs.writeFileSync(
      file,
      '<script setup lang="ts">const { count } = withDefaults(defineProps<{count?:number}>(), {count:1});</script><template>{{count}}</template>',
    );
    const captured = native.compileSfcBatch(pattern, options);
    assert.deepEqual([captured.success, captured.failed], [1, 0]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function observe(code: string, nested = false, slots?: Record<string, unknown>): string[] {
  const exports: { default?: { setup: (props: { count: unknown }) => () => string } } = {};
  const output = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const load = (id: string) =>
    id === "vue" && slots ? { ...require(id), useSlots: () => slots } : require(id);
  runInNewContext(output, { require: load, exports });
  assert.ok(exports.default);
  const props = { count: nested ? { value: 1 } : 1 };
  const render = exports.default.setup(props);
  const first = render();
  if (typeof props.count === "object") props.count.value = 2;
  else props.count = 2;
  return [first, render()];
}

void test("native single and batch options and persistent cache retain the mode", () => {
  const keys = new Set<string>();
  for (const mode of [false, true, "error"] as const) {
    const options = getCompileOptionsForRequest(
      { isProduction: true, mergedOptions: { features: { propsDestructure: mode } } },
      false,
    );
    const single = buildCompileFileOptions(filename, options);
    const batch = buildCompileBatchOptions(options);
    assert.deepEqual([single.propsDestructure, batch.propsDestructure], [mode, mode]);
    keys.add(computePrecompileCacheKey(batch));
  }
  assert.equal(keys.size, 3);
});

async function renderNativeSsr(
  input: string,
  mode: boolean | "error" | undefined,
  props: Record<string, unknown> = {},
): Promise<string> {
  const vue = require("vue") as typeof import("vue");
  const renderer = require("vue/server-renderer") as typeof import("vue/server-renderer");
  const result = native.compileSfc(input, {
    filename: "Runtime.vue",
    ssr: true,
    inlineTemplate: false,
    isProd: false,
    ...(mode === undefined ? {} : { propsDestructure: mode }),
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.map, undefined);
  const exports: { default?: import("vue").Component } = {};
  const output = ts.transpileModule(result.code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  runInNewContext(output, {
    exports,
    require: (id: string) => (id === "@vue/server-renderer" ? renderer : require(id)),
  });
  assert.ok(exports.default);
  return renderer.renderToString(vue.createSSRApp(exports.default, props));
}

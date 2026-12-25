import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const stable = createRequire(new URL("../../inspector/devtools/package.json", import.meta.url));
const fromVue = createRequire(stable.resolve("vue/package.json"));
const compiler = stable("@vue/compiler-sfc") as typeof import("@vue/compiler-sfc");
const vue = stable("vue") as typeof import("vue");
const renderer = stable("vue/server-renderer") as typeof import("vue/server-renderer");
const ts = stable("typescript") as typeof import("typescript");
const fixtureUrl = new URL(
  "../_fixtures/differential/compiler/props-destructure-disabled/modes.vue3.5.35.json.txt",
  import.meta.url,
);
const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const modes = ["default", true, false, "error"] as const;
type Mode = (typeof modes)[number];
type ErrorRecord = { name: string; message: string };
type Definition = { id: string; source: string };
type Row = {
  id: string;
  source: string;
  sourceSHA256: string;
  mode: Mode;
  filename: string;
  options: { id: string; inlineTemplate: true; propsDestructure?: boolean | "error" };
  parseErrors: ErrorRecord[];
  compile: {
    content: string | null;
    bindings: Record<string, unknown> | null;
    errors: ErrorRecord[];
  };
  warnings: unknown[][];
  runtime: { setupCalls: 1; propInputs: Record<string, number>[]; html: string[] } | null;
};

function definitions(): Definition[] {
  const cases: Definition[] = [];
  for (const [macro, call] of [
    ["defineProps", "defineProps<{ count: number }>()"],
    ["withDefaults", "withDefaults(defineProps<{ count?: number }>(), { count: 0 })"],
  ] as const) {
    const parenthesized =
      macro === "defineProps"
        ? "(defineProps)<{ count: number }>()"
        : "(withDefaults)(defineProps<{ count?: number }>(), { count: 0 })";
    for (const [form, init] of [
      ["bare-callee", call],
      ["parenthesized-callee", parenthesized],
      ["outer-initializer-assertion", `(${call} as { count: number })`],
    ]) {
      cases.push({
        id: `${macro}-${form}`,
        source: `<script setup lang="ts">\nconst { count } = ${init};\n</script>\n<template><p>{{ count }}</p></template>`,
      });
    }
  }
  for (const name of ["defineProps", "withDefaults"]) {
    cases.push({
      id: `${name}-ordinary-local-calls`,
      source: `<script setup lang="ts">\nfunction ${name}(n: number) { return { count: n }; }\nconst { count: nonNull } = ${name}!(1);\nconst { count: asserted } = (${name} as typeof ${name})(2);\nconst { count: satisfied } = (${name} satisfies typeof ${name})(3);\nconst { count: optional } = ${name}?.(4);\nfunction localCall() {\n  function ${name}(n: number) { return { count: n }; }\n  const { count } = ${name}(5);\n  return count;\n}\nconst nested = localCall();\n</script>\n<template><p>{{ nonNull }}:{{ asserted }}:{{ satisfied }}:{{ optional }}:{{ nested }}</p></template>`,
    });
  }
  cases.push({
    id: "withDefaults-l2-original-pattern",
    source:
      '<script setup lang="ts">\nconst { a, b: c = 1, \'d-e\': f, "g": g = () => 1, ...rest } =\nwithDefaults(defineProps<{ a: 1 }>(), {})\n</script>\n<template><p>{{ a }}</p></template>',
  });
  for (const [form, argument] of [
    ["parenthesized-inner-call", "(defineProps<{ count?: number }>())"],
    ["asserted-inner-call", "(defineProps<{ count?: number }>() as { count?: number })"],
  ]) {
    cases.push({
      id: `withDefaults-${form}`,
      source: `<script setup lang="ts">\nconst { count } = withDefaults(${argument}, { count: 1 });\n</script>\n<template><p>{{ count }}</p></template>`,
    });
  }
  return cases;
}

function errorRecord(error: unknown): ErrorRecord {
  assert(error instanceof Error);
  // Error stack locations belong to the host; the stock error name and complete
  // message, including its original filename and code frame, are retained verbatim.
  return { name: error.name, message: error.message };
}

async function capture(): Promise<{
  schema: string;
  reference: { compiler: string; runtime: string; serverRenderer: string; typescript: string };
  fixtures: Row[];
}> {
  const fixtures: Row[] = [];
  for (const definition of definitions()) {
    for (const mode of modes) {
      const warnings: unknown[][] = [];
      const warn = console.warn;
      console.warn = (...args: unknown[]) => warnings.push(args);
      try {
        const filename = `${definition.id}.vue`;
        const options = {
          id: "props-destructure-modes",
          inlineTemplate: true as const,
          ...(mode === "default" ? {} : { propsDestructure: mode }),
        };
        const parsed = compiler.parse(definition.source, { filename });
        const row: Row = {
          ...definition,
          sourceSHA256: sha256(definition.source),
          mode,
          filename,
          options,
          parseErrors: parsed.errors.map(errorRecord),
          compile: { content: null, bindings: null, errors: [] },
          warnings,
          runtime: null,
        };
        assert.deepEqual(row.parseErrors, []);
        try {
          const script = compiler.compileScript(parsed.descriptor, options);
          row.compile.content = script.content;
          row.compile.bindings = script.bindings!;
        } catch (error) {
          row.compile.errors.push(errorRecord(error));
        }
        if (row.compile.content !== null) {
          const transpiled = ts.transpileModule(row.compile.content, {
            fileName: filename + ".ts",
            reportDiagnostics: true,
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
          });
          assert.deepEqual(transpiled.diagnostics, []);
          const exports: { default?: { setup: (props: Record<string, number>) => () => unknown } } =
            {};
          runInNewContext(transpiled.outputText, { require: stable, exports });
          assert(exports.default);
          const prop = definition.id === "withDefaults-l2-original-pattern" ? "a" : "count";
          const propInputs = [{ [prop]: 1 }, { [prop]: 2 }];
          const props = vue.reactive({ ...propInputs[0] });
          // One real compiled setup closure is reused for both actual Vue SSR
          // renders. Recreating setup here would hide ordinary JS capture.
          const render = exports.default.setup(props);
          assert.equal(typeof render, "function");
          const component = { render } as import("vue").Component;
          const html = [await renderer.renderToString(vue.createSSRApp(component))];
          props[prop] = 2;
          html.push(await renderer.renderToString(vue.createSSRApp(component)));
          row.runtime = { setupCalls: 1, propInputs, html };
        }
        fixtures.push(row);
      } finally {
        console.warn = warn;
      }
    }
  }
  return {
    schema: "vize.propsDestructureModes.vueReference.v1",
    reference: {
      compiler: `@vue/compiler-sfc@${compiler.version}`,
      runtime: `vue@${vue.version}`,
      serverRenderer: `@vue/server-renderer@${fromVue("@vue/server-renderer/package.json").version}`,
      typescript: `typescript@${ts.version}`,
    },
    fixtures,
  };
}

if (process.argv.includes("--capture-props-destructure-reference")) {
  process.stdout.write(JSON.stringify(await capture(), null, 2) + "\n");
} else {
  void test("all stock Vue props modes retain the complete pinned compile and same-setup SSR packet", async () => {
    const bytes = readFileSync(fixtureUrl);
    assert.equal(sha256(bytes), "5c8804d9ef5b7d4af11466737978ca3510830e21f0ebdb82e757eda23647ed22");
    const expected = JSON.parse(bytes.toString()) as Awaited<ReturnType<typeof capture>>;
    assert.equal(expected.schema, "vize.propsDestructureModes.vueReference.v1");
    assert.deepEqual(expected.reference, {
      compiler: "@vue/compiler-sfc@3.5.35",
      runtime: "vue@3.5.35",
      serverRenderer: "@vue/server-renderer@3.5.35",
      typescript: "typescript@6.0.3",
    });
    assert.equal(expected.fixtures.length, 44);
    assert.deepEqual(await capture(), expected);
  });
}

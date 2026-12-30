import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import vizeLoader from "./index.ts";
import type { VizeSfcLoaderOptions } from "../types/index.ts";
import type { SourceMapV3 } from "../shared/source-map.ts";

const source = '<script>export default { name: "Example" }</script><template><div /></template>';

function compileModule(
  options: VizeSfcLoaderOptions,
  mode = "development",
  context: { sourceMap?: boolean; source?: string; rootContext?: string } = { sourceMap: false },
) {
  const rootContext = context.rootContext ?? path.resolve("/project");
  let output: string | undefined;
  let outputMap: SourceMapV3 | undefined;
  vizeLoader.call(
    {
      resourcePath: path.join(rootContext, "src", "App.vue"),
      resourceQuery: "",
      rootContext,
      context: path.join(rootContext, "src"),
      mode,
      sourceMap: context.sourceMap,
      getOptions: () => ({ hotReload: false, ...options }),
      addDependency() {},
      emitWarning() {},
      emitError(error: Error) {
        throw error;
      },
      async: () => (error: Error | null, code: string, map?: string) => {
        if (error) throw error;
        output = code;
        outputMap = map ? (JSON.parse(map) as SourceMapV3) : undefined;
      },
    } as never,
    context.source ?? source,
  );
  assert.equal(typeof output, "string");
  return { code: output!, map: outputMap };
}

function compile(options: VizeSfcLoaderOptions, mode = "development"): string {
  return compileModule(options, mode).code;
}

void test("relative loader root controls development component paths", () => {
  assert.match(compile({ root: "src", isProduction: false }), /__file = "App.vue"/);
  assert.match(compile({ isProduction: false }), /__file = "src\/App.vue"/);
});

void test("loader production override controls component metadata independently of build mode", () => {
  assert.doesNotMatch(compile({ isProduction: true }), /__file/);
  assert.match(compile({ isProduction: false }, "production"), /__file/);
});

void test("the SFC loader forwards native maps through output assembly", () => {
  const { code, map } = compileModule({ sourceMap: true });
  assert.ok(map);
  const index = code.indexOf("name:");
  const prefix = code.slice(0, index);
  const original = originalPositionFor(new TraceMap(JSON.stringify(map)), {
    line: prefix.split("\n").length,
    column: index - prefix.lastIndexOf("\n") - 1,
  });
  assert.equal(original.line, 1);
  assert.equal(original.column, source.indexOf("name:"));
  assert.equal(original.source, path.resolve("/project", "src", "App.vue"));
  assert.deepEqual(map.sourcesContent, [source]);
});

void test("source-map options override nested aliases and Rspack context without reusing stale cache entries", () => {
  assert.ok(compileModule({ compilerOptions: { sourceMap: true } }).map);
  assert.equal(
    compileModule({ sourceMap: false, compilerOptions: { sourceMap: true } }).map,
    undefined,
  );
  assert.ok(compileModule({ sourceMap: true, compilerOptions: { sourceMap: false } }).map);
  assert.ok(compileModule({}, "development", { sourceMap: true }).map);
  assert.equal(compileModule({}, "development", { sourceMap: false }).map, undefined);
  assert.ok(compileModule({}, "development", {}).map);
  assert.equal(compileModule({}, "production", {}).map, undefined);
});

void test("template mappings are opt-in and respect the loader's sourceMap setting", () => {
  const context = { source: "<template><b>{{ label }}</b></template>", sourceMap: true };
  const options = { compilerOptions: { templateSourceMap: true } };
  const plain = compileModule({}, "development", context);
  const mapped = compileModule(options, "development", context);
  assert.equal(plain.map, undefined);
  assert.ok(mapped.map);
  assert.equal(mapped.code, plain.code);
  assert.equal(compileModule({}, "development", context).map, undefined);
  assert.equal(
    compileModule({ ...options, sourceMap: false }, "development", context).map,
    undefined,
  );
});

for (const mode of ["development", "production"]) {
  void test(`maps inline and external template expressions after ${mode} assembly`, (t) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-template-map-")));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, "src"));
    const template = "<div>\n  <b>{{ count }}</b>\n</div>";
    fs.writeFileSync(path.join(root, "src", "template.html"), template);
    for (const external of [false, true]) {
      const block = external
        ? '<template src="./template.html" />'
        : `<template>\n${template}\n</template>`;
      const source = `<script setup>\nconst count = 2\n</script>\n${block}`;
      const { code, map } = compileModule(
        { sourceMap: true, compilerOptions: { templateSourceMap: true } },
        mode,
        { source, rootContext: root },
      );
      assert.ok(map);
      const lines = code.split("\n");
      const line = lines.findIndex((row) => row.includes("toDisplayString("));
      assert.notEqual(line, -1);
      const column = lines[line].indexOf("count");
      assert.notEqual(column, -1);
      const original = originalPositionFor(new TraceMap(JSON.stringify(map)), {
        line: line + 1,
        column,
      });
      assert.equal(original.source, path.join(root, "src", external ? "template.html" : "App.vue"));
      assert.equal(original.line, external ? 2 : 6);
      assert.equal(original.column, 8);
      assert.ok(map.sourcesContent?.includes(external ? template : source));
    }
  });
}

void test("SSR aliases reach native and top-level false disables SSR explicitly", () => {
  const server = compile({ compilerOptions: { ssr: true }, hotReload: true });
  assert.match(server, /ssrRender/);
  assert.doesNotMatch(server, /module\.hot/);
  const client = compile({ ssr: false, compilerOptions: { ssr: true } });
  assert.doesNotMatch(client, /ssrRender/);
  assert.match(client, /\.render\b/);
});

void test("Vapor aliases reach native and top-level false restores VDOM output", () => {
  assert.match(compile({ compilerOptions: { vapor: true } }), /__vapor/);
  assert.doesNotMatch(compile({ vapor: false, compilerOptions: { vapor: true } }), /__vapor/);
});

for (const externalScript of [false, true]) {
  for (const selfClosing of [false, true]) {
    void test(`source maps survive external ${externalScript ? "script" : "template"} inlining (${selfClosing ? "self-closing" : "paired"})`, (t) => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-src-map-")));
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      fs.mkdirSync(path.join(root, "src"));
      const script = 'export default { name: "ExternalProbe" };';
      fs.writeFileSync(path.join(root, "src", "script.js"), script);
      fs.writeFileSync(path.join(root, "src", "template.html"), "<div>\n<p>External</p>\n</div>");
      const sfc =
        (selfClosing
          ? '<template src="./template.html" />\n'
          : '<template src="./template.html"></template>\n') +
        (externalScript
          ? selfClosing
            ? '<script src="./script.js" />'
            : '<script src="./script.js"></script>'
          : `<script>${script}</script>`);
      const { code, map } = compileModule({ sourceMap: true }, "development", {
        source: sfc,
        rootContext: root,
      });
      assert.ok(map);
      const offset = code.indexOf("name:");
      const prefix = code.slice(0, offset);
      const original = originalPositionFor(new TraceMap(JSON.stringify(map)), {
        line: prefix.split("\n").length,
        column: offset - prefix.lastIndexOf("\n") - 1,
      });
      assert.equal(
        original.source,
        path.join(root, "src", externalScript ? "script.js" : "App.vue"),
      );
      assert.equal(original.line, externalScript ? 1 : 2);
      assert.equal(
        original.column,
        script.indexOf("name:") + (externalScript ? 0 : "<script>".length),
      );
      assert.ok(map.sourcesContent?.includes(externalScript ? script : sfc));
    });
  }
}

void test("the real loader preserves src decoys while compiling both external blocks", (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-src-decoy-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "src"));
  const script = 'export default { name: "Actual" };';
  const template = "<p>Actual template</p>";
  fs.writeFileSync(path.join(root, "src", "script.js"), script);
  fs.writeFileSync(path.join(root, "src", "template.html"), template);
  for (const [source, inlined] of [
    [
      '<!-- <script src="./decoy.js"></script> -->\r\n<script src="./script.js" />\r\n<template src="./template.html" />',
      `<!-- <script src="./decoy.js"></script> -->\r\n<script>\n${script}\n</script>\r\n<template>\n${template}\n</template>`,
    ],
    [
      '<script>export default { decoy: `<template src="./decoy.html"></template>` };</script>\r\n<template src="./template.html" />',
      `<script>export default { decoy: \`<template src="./decoy.html"></template>\` };</script>\r\n<template>\n${template}\n</template>`,
    ],
  ]) {
    const actual = compileModule({}, "development", { source, rootContext: root });
    const control = compileModule({}, "development", { source: inlined, rootContext: root });
    assert.equal(actual.code, control.code);
  }
});

void test("production inlines client setup renders and strips development prop metadata", () => {
  const source = `<script setup lang="ts">defineProps<{ label: string }>();</script>
<template><button>{{ label }}</button></template>`;
  const client = compileModule({ sourceMap: true }, "production", { source });
  assert.match(client.code, /setup\(__props[^)]*\) \{\s*return \(_ctx[^)]*\) =>/);
  assert.match(client.code, /props: \{\s*label: \{\}\s*\}/);
  assert.match(client.code, /toDisplayString\(__props\.label\)/);
  assert.doesNotMatch(client.code, /_sfc_render|__expose|required: true|render:/);

  const dev = compileModule({ isProduction: false }, "production", { source });
  assert.match(dev.code, /render: _sfc_render/);
  assert.match(dev.code, /label: \{ type: String, required: true \}/);

  const ssr = compileModule({ ssr: true, isProduction: true }, "development", { source });
  assert.match(ssr.code, /ssrRender/);
  assert.doesNotMatch(ssr.code, /required: true|return \(_ctx[^)]*\) =>|module\.hot/);
});

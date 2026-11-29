import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { patchNuxtVueTypeGatedTransform } from "./vue-transform-bridge.ts";

const fixture = new URL("./__fixtures__/nuxt-component-name-plugin.ts.txt", import.meta.url);
const source = readFileSync(fixture, "utf8");
const provenance = JSON.parse(
  readFileSync(new URL("./__fixtures__/nuxt-component-name-plugin.json", import.meta.url), "utf8"),
) as {
  bytes: number;
  sha256: string;
  upstream: Array<{ version: string; commit: string }>;
  filterPatterns: { VUE_FILE_RE: string; SX_RE: string };
};

type Component = { filePath: string; pascalName: string };
type Result = { code: string } | undefined;
type Patterns = RegExp[] | { include: RegExp[]; exclude?: RegExp[] };
type Plugin = {
  name: string;
  transform: {
    filter: { id: Patterns; code?: RegExp };
    handler: (code: string, id: string, ...args: unknown[]) => Result;
  };
};

// Execute the complete upstream body, rather than duplicating its name/index
// logic. Registration and string emission are host doubles: these tests do not
// qualify Nuxt's bundler, fallback name emission or source maps.
function upstreamPlugin(components: Component[]): Plugin {
  assert.equal(Buffer.byteLength(source), provenance.bytes);
  assert.equal(createHash("sha256").update(source).digest("hex"), provenance.sha256);
  const imports = [
    "import { createUnplugin } from 'unplugin'",
    "import { generateTransform, rolldownString } from 'rolldown-string'",
    "import { SX_RE, VUE_FILE_RE } from '../../core/utils/index.ts'",
    "import { assignDefaultExportName } from '../utils.ts'",
    "import type { Component } from 'nuxt/schema'",
  ];
  let executable = source;
  for (const statement of imports) {
    assert.equal(executable.split(statement).length, 2);
    executable = executable.replace(statement, "");
  }
  executable = stripTypeScriptTypes(
    executable.replace("export const ComponentNamePlugin", "const ComponentNamePlugin"),
  );
  const factory = runInNewContext(`${executable}\nComponentNamePlugin;`, {
    VUE_FILE_RE: new RegExp(provenance.filterPatterns.VUE_FILE_RE),
    SX_RE: new RegExp(provenance.filterPatterns.SX_RE),
    createUnplugin: (create: () => Plugin) => create(),
    rolldownString(code: string) {
      let output = code;
      return {
        overwrite(start: number, end: number, replacement: string) {
          output = code.slice(0, start) + replacement + code.slice(end);
        },
        toString: () => output,
      };
    },
    generateTransform: (value: { toString(): string }) => ({ code: value.toString() }),
    assignDefaultExportName() {
      throw new Error("fixture control must exercise compiled __name, not fallback emission");
    },
  }) as (options: { getComponents: () => Component[] }) => Plugin;
  return factory({ getComponents: () => components });
}

function hostCalls(plugin: Plugin, id: string, code: string): boolean {
  const { id: patterns, code: codeFilter } = plugin.transform.filter;
  const { include, exclude = [] } = Array.isArray(patterns) ? { include: patterns } : patterns;
  return (
    !exclude.some((pattern) => pattern.test(id)) &&
    include.some((pattern) => pattern.test(id)) &&
    (!codeFilter || codeFilter.test(code))
  );
}

const compiled = 'export default { __name: "Bar", setup() {} };';
const renamed = 'export default { __name: "FooBar", setup() {} };';

for (const { version } of provenance.upstream) {
  test(`Nuxt ${version} uses registered names for compiled Vize components`, () => {
    const components = [
      { filePath: "/app/components/Foo/Bar.vue", pascalName: "FooBar" },
      { filePath: "C:/app/components/Foo/Bar.vue", pascalName: "FooBar" },
    ];
    const ids = [
      "/app/components/Foo/Bar.vue?vue&vize",
      "/app/components/Foo/Bar.vue?vue&vize-ssr",
      "/app/components/Foo/Bar.vue?vue&vize&used=true",
      "C:\\app\\components\\Foo\\Bar.vue?vue&vize",
      "C:\\app\\components\\Foo\\Bar.vue?vue&vize-ssr",
    ];
    for (const id of ids) {
      const plugin = upstreamPlugin(components);
      assert.equal(hostCalls(plugin, id, compiled), false, id);
      assert.equal(plugin.transform.handler(compiled, id), undefined, id);
      if (id.includes("\\")) {
        const queryFree = id.slice(0, id.indexOf("?"));
        assert.equal(hostCalls(plugin, queryFree, compiled), true);
        assert.equal(plugin.transform.handler(compiled, queryFree), undefined);
      }
      patchNuxtVueTypeGatedTransform(plugin);
      assert.equal(hostCalls(plugin, id, compiled), true, id);
      assert.equal(plugin.transform.handler(compiled, id)?.code, renamed, id);
      patchNuxtVueTypeGatedTransform(plugin);
      assert.equal(plugin.transform.handler(compiled, id)?.code, renamed, id);
    }
  });
}

test("registered host paths and exact component membership retain their behavior", () => {
  const plugin = upstreamPlugin([
    { filePath: "/app/components/Foo/Bar.vue", pascalName: "FooBar" },
  ]);
  assert.equal(plugin.transform.handler(compiled, "/app/components/Foo/Bar.vue")?.code, renamed);
  patchNuxtVueTypeGatedTransform(plugin);
  assert.equal(plugin.transform.handler(compiled, "/app/components/Foo/Bar.vue")?.code, renamed);
  assert.equal(
    plugin.transform.handler(compiled, "/app/components/Other/Bar.vue?vue&vize"),
    undefined,
  );
  for (const id of [
    "/app/components/Foo/Bar.vue?raw",
    "/app/components/Foo/Bar.vue?vue&type=style&index=0",
    "/app/components/Foo/Bar.vue?vue&type=template&lang.js",
    "/app/components/Foo/Bar.vue?vue&vizes",
  ]) {
    assert.equal(hostCalls(plugin, id, compiled), false, id);
    assert.equal(plugin.transform.handler(compiled, id), undefined, id);
  }
});

test("component naming preserves hook receiver, arguments and original filters", () => {
  const receiver = { host: true };
  const metadata = { ssr: true };
  const extra = { extension: true };
  const exclude = [/node_modules/];
  const codeFilter = /__name/;
  const moduleType = ["js"];
  const filter = { id: { include: [/\.vue$/], exclude }, code: codeFilter, moduleType };
  const calls: unknown[][] = [];
  const plugin = {
    name: "nuxt:component-name-plugin",
    transform: {
      filter,
      handler(this: unknown, ...args: unknown[]) {
        calls.push([this, ...args]);
        return metadata;
      },
    },
  };
  patchNuxtVueTypeGatedTransform(plugin);
  assert.equal(
    plugin.transform.handler.call(
      receiver,
      compiled,
      "C:\\app\\components\\Foo\\Bar.vue?vue&vize",
      metadata,
      extra,
    ),
    metadata,
  );
  assert.deepEqual(calls, [[receiver, compiled, "C:/app/components/Foo/Bar.vue", metadata, extra]]);
  assert.deepEqual(filter.id.include, [/\.vue$/]);
  assert.notEqual(plugin.transform.filter, filter);
  assert.equal(plugin.transform.filter.id.exclude, exclude);
  assert.equal(plugin.transform.filter.code, codeFilter);
  assert.equal(plugin.transform.filter.moduleType, moduleType);
  assert.equal(
    hostCalls(plugin as unknown as Plugin, "/node_modules/A.vue?vue&vize", compiled),
    false,
  );
  assert.equal(hostCalls(plugin as unknown as Plugin, "/app/A.vue?vue&vize", "plain"), false);
});

test("function-form hooks adapt only Vize component IDs", () => {
  const plugin = {
    name: "nuxt:component-name-plugin",
    transform: (_code: string, id: string) => id,
  };
  patchNuxtVueTypeGatedTransform(plugin);
  assert.equal(plugin.transform(compiled, "C:\\app\\Bar.vue?vue&vize"), "C:/app/Bar.vue");
  for (const id of ["C:\\app\\Bar.vue", "C:\\app\\Bar.vue?raw", "/app/Bar.vue?vue&type=style"]) {
    assert.equal(plugin.transform(compiled, id), id);
  }
});

test("other consumers retain canonical CSS/HMR IDs and their original hooks", () => {
  for (const name of ["third-party:transform", "vite:css", "unhead:use-seo-meta-transform"]) {
    const handler = (_code: string, id: string) => id;
    const filter = { id: [/\.vue$/] };
    const plugin = { name, transform: { filter, handler } };
    patchNuxtVueTypeGatedTransform(plugin);
    assert.equal(plugin.transform.handler, handler, name);
    assert.equal(plugin.transform.filter, filter, name);
    const id = "C:\\app\\Bar.vue?vue&vize";
    assert.equal(plugin.transform.handler(compiled, id), id, name);
  }
});

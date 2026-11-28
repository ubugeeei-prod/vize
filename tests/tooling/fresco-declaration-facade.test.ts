import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { publicVueDeclarationChunk } from "../../npm/fresco/scripts/public-vue-declarations.ts";

const fresco = createRequire(new URL("../../npm/fresco/package.json", import.meta.url));
const compiler = createRequire(fresco.resolve("@vue/compiler-sfc/package.json"));
const { SourceMapConsumer } = compiler("source-map-js");

void test("the declaration repair preserves types, comments, quotes and unrelated literal values", () => {
  const source = `// 🚀 @vue/runtime-core in this comment remains unchanged.
export type Component = import("@vue/runtime-core").DefineComponent<{ value: string }>;
export type Mixins = import('@vue/runtime-core').ComponentOptionsMixin;
export type Public = import("@vue/runtime-core").PublicProps;
export type Provide = import("@vue/runtime-core").ComponentProvideOptions;
export type Label = "@vue/runtime-core";
`;
  for (const extension of [".d.ts", ".d.mts", ".d.cts"]) {
    const result = publicVueDeclarationChunk(source, `component${extension}`);
    assert.ok(result);
    assert.equal(result.rewrites, 4);
    assert.equal(
      result.code
        .replaceAll('import("vue")', 'import("@vue/runtime-core")')
        .replaceAll("import('vue')", "import('@vue/runtime-core')"),
      source,
      "All bytes outside the four module specifiers are preserved",
    );
    assert.equal(publicVueDeclarationChunk(result.code, `component${extension}`), null);
  }
});

void test("the real high-resolution map locates tokens after shortened inline imports", () => {
  const source =
    '/* 🚀 */ export type Component = import("@vue/runtime-core").DefineComponent<{ value: string }>;\n' +
    'export type Public = import("@vue/runtime-core").PublicProps;\n';
  const filename = "component.d.mts";
  const result = publicVueDeclarationChunk(source, filename);
  assert.ok(result);
  const encoded = JSON.parse(result.map) as { version: number; mappings: string };
  assert.equal(encoded.version, 3);
  assert.ok(encoded.mappings.length > 0, "The actual returned map must serialize for the bundler");
  const consumer = new SourceMapConsumer(result.map);
  assert.equal(consumer.sourceContentFor(filename), source);
  for (const token of ["DefineComponent", "PublicProps"]) {
    const generatedLines: readonly string[] = result.code.split("\n");
    const originalLines: readonly string[] = source.split("\n");
    const line: number = generatedLines.findIndex((text) => text.includes(token));
    const generatedColumn: number = generatedLines[line]!.indexOf(token);
    const originalColumn: number = originalLines[line]!.indexOf(token);
    assert.notEqual(generatedColumn, originalColumn, "An identity map would be incorrect");
    const position: { source: string | null; line: number | null; column: number | null } =
      consumer.originalPositionFor({ line: line + 1, column: generatedColumn });
    assert.equal(position.source, filename);
    assert.equal(position.line, line + 1);
    assert.equal(position.column, originalColumn);
  }
});

void test("unknown inline types, namespace queries and other module shapes refuse rewriting", () => {
  for (const source of [
    'export type Unknown = import("@vue/runtime-core").UnreviewedType;',
    'export type Namespace = typeof import("@vue/runtime-core");',
    'export type Query = typeof import("@vue/runtime-core").PublicProps;',
    'import type { PublicProps } from "@vue/runtime-core";',
    'export type { PublicProps } from "@vue/runtime-core";',
  ])
    assert.throws(() => publicVueDeclarationChunk(source, "component.d.mts"), /Unreviewed/u);
});

void test("runtime chunks and declarations using other modules remain untouched", () => {
  const source = 'export type Public = import("@vue/runtime-core").PublicProps;';
  assert.equal(publicVueDeclarationChunk(source, "component.mjs"), null);
  assert.equal(publicVueDeclarationChunk(source, "component.js"), null);
  assert.equal(
    publicVueDeclarationChunk(source.replace("runtime-core", "runtime-dom"), "component.d.mts"),
    null,
  );
});

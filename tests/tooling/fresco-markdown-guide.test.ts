import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { parse } from "@vue/compiler-sfc";

import {
  frescoMarkdownGuideRecipes,
  markdownGuide,
} from "../../docs/scripts/fresco-markdown-guide/contracts.ts";
import { requireNativeReceipt } from "../../docs/scripts/fresco-markdown-guide/native-producer.ts";
import { markdownRecipes } from "../../tools/support/documentation/markdown-recipes.ts";

const root = resolve(import.meta.dirname, "../..");
const source = readFileSync(resolve(root, markdownGuide), "utf8");

void test("the actual Markdown guide supplies a complete real SFC and provider module", () => {
  const recipes = frescoMarkdownGuideRecipes();
  assert.equal(recipes.length, 2);
  const component = recipes[0];
  assert.ok(component);
  const { descriptor, errors } = parse(component.source, { filename: component.filename });
  assert.deepEqual(errors, []);
  assert.equal(descriptor.scriptSetup?.lang, "ts");
  assert.ok(descriptor.template);
  assert.ok(component.source.includes('import { Markdown } from "@vizejs/fresco"'));
  assert.ok(
    recipes[1]?.source.includes('import type { MarkdownBlockProvider } from "@vizejs/fresco"'),
  );
});

void test("missing, unnamed, extra, traversal, duplicate and unsupported SFC fences refuse admission", () => {
  for (const changed of [
    source.replace(' filename="markdown-example.vue"', ""),
    source.replace('filename="markdown-example.vue"', 'filename="../escaped.vue"'),
    source.replaceAll("```", "~~~"),
    `${source}\n\n\`\`\`js\nexport const unqualified = true;\n\`\`\`\n`,
    `${source}\n\n\`\`\`vue filename="markdown-example.vue"\n<template>Changed</template>\n\`\`\`\n`,
    source.replace("```vue", "```text"),
  ]) {
    assert.notEqual(changed, source);
    assert.throws(() => frescoMarkdownGuideRecipes(changed));
  }
});

void test("shared TypeScript extraction preserves its original complete-module refusals", () => {
  const valid = '```ts filename="module.ts"\nexport const value = 1;\n```';
  assert.equal(markdownRecipes(valid)[0]?.source, "export const value = 1;\n");
  for (const changed of [
    valid.replace(' filename="module.ts"', ""),
    valid.replace("export const value = 1;", ""),
    valid.replace("module.ts", "../escaped.ts"),
    `  ${valid.replaceAll("\n", "\n  ")}`,
    valid.replaceAll("```", "~~~"),
  ])
    assert.throws(() => markdownRecipes(changed));
});

void test("unknown, version-only, WASI and unrelated-source receipts cannot authorize a compiler", () => {
  const head = "a".repeat(40);
  for (const receipt of [
    null,
    { version: "0.474.0" },
    { schema: "vize.native-image-build-token.v1", source: "b".repeat(40) },
    {
      schema: "vize.native-image-build-token.v1",
      source: head,
      identity: { kind: "process", nonce: "unknown" },
    },
    {
      schema: "vize.native-image-build-token.v1",
      source: head,
      identity: { kind: "native", token: "invalid" },
    },
  ])
    assert.throws(() => requireNativeReceipt(receipt, head));
});

void test("Docs seals the existing source image before the real current-compiler gate", () => {
  for (const filename of [
    "tools/ci/workflows/11-docs-build/workflow.pkl",
    ".github/workflows/11-docs-build.yml",
  ]) {
    const workflow = readFileSync(resolve(root, filename), "utf8");
    const build =
      workflow.indexOf('name = "Build @vizejs/vite-plugin"') !== -1
        ? workflow.indexOf('name = "Build @vizejs/vite-plugin"')
        : workflow.indexOf("name: Build @vizejs/vite-plugin");
    const seal = workflow.indexOf("node npm/native/scripts/native-build-receipt.mjs");
    const qualify = workflow.indexOf("node docs/scripts/check-fresco-public-defaults.ts");
    assert.ok(build >= 0 && seal > build && qualify > seal, filename);
  }
});

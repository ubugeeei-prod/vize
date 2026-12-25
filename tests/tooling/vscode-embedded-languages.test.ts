import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadVueTextMateGrammar } from "./support/vue-textmate.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

type GrammarContribution = {
  embeddedLanguages?: Record<string, string>;
  language?: string;
  scopeName?: string;
};

function grammarContribution(language: string): GrammarContribution {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "language_tools/editors/vscode/package.json"), "utf8"),
  ) as { contributes?: { grammars?: GrammarContribution[] } };
  const contribution = manifest.contributes?.grammars?.find((entry) => entry.language === language);
  assert.ok(contribution, `missing ${language} grammar contribution`);
  return contribution;
}

/**
 * The VS Code languages of each line's non-blank tokens. VS Code picks comment
 * toggling, bracket pairs, on-enter rules and snippets from the language at
 * the cursor, which it resolves through the contribution's `embeddedLanguages`.
 */
async function languagesByLine(language: string, lines: string[]): Promise<string[][]> {
  const contribution = grammarContribution(language);
  const mapping = Object.entries(contribution.embeddedLanguages ?? {});
  // Id 0 means "no language" and id 1 is the document's own language.
  const names = ["", language, ...new Set(mapping.map(([, name]) => name))];
  const { grammar, registry } = await loadVueTextMateGrammar(
    contribution.scopeName,
    Object.fromEntries(mapping.map(([scope, name]) => [scope, names.indexOf(name)])),
  );
  try {
    let ruleStack: unknown = null;
    return lines.map((line) => {
      const { ruleStack: nextStack, tokens } = grammar.tokenizeLine2(line, ruleStack);
      ruleStack = nextStack;
      const seen: string[] = [];
      for (let index = 0; index < tokens.length; index += 2) {
        const text = line.slice(tokens[index], tokens[index + 2] ?? line.length);
        const name = names[(tokens[index + 1] ?? 0) & 0xff] ?? "";
        if (text.trim() !== "" && !seen.includes(name)) seen.push(name);
      }
      return seen;
    });
  } finally {
    registry.dispose();
  }
}

const blocks: Array<[open: string, body: string, close: string, language: string]> = [
  ["<script>", "export default {}", "</script>", "javascript"],
  ['<script lang="jsx">', "export default {}", "</script>", "javascriptreact"],
  ['<script setup lang="ts">', "const count = 1", "</script>", "typescript"],
  ['<script setup lang="tsx">', "const count = 1", "</script>", "typescriptreact"],
  ["<style scoped>", ".card { color: red; }", "</style>", "css"],
  ['<style lang="scss">', ".card { color: red; }", "</style>", "scss"],
  ['<style lang="less">', ".card { color: red; }", "</style>", "less"],
  ['<style lang="sass">', ".card", "</style>", "sass"],
  ['<style lang="stylus">', ".card", "</style>", "stylus"],
  ['<style lang="postcss">', ".card { color: red; }", "</style>", "postcss"],
  // VS Code's built-in Pug extension registers the language id `jade`.
  ['<template lang="pug">', "div hello", "</template>", "jade"],
  ['<i18n lang="json">', '{ "hello": "world" }', "</i18n>", "json"],
  ['<i18n lang="yaml">', "hello: world", "</i18n>", "yaml"],
  ['<config lang="toml">', 'hello = "world"', "</config>", "toml"],
  ['<page-query lang="graphql">', "query { posts { id } }", "</page-query>", "graphql"],
];

test("vscode-vize resolves each SFC block body to its embedded VS Code language", async () => {
  for (const documentLanguage of ["vue", "art-vue"]) {
    for (const [open, body, close, language] of blocks) {
      assert.deepEqual(
        await languagesByLine(documentLanguage, [open, body, close]),
        [[documentLanguage], [language], [documentLanguage]],
        `${open} in a ${documentLanguage} document`,
      );
    }
  }
});

test("vscode-vize resolves a script body after a multi-line opening tag", async () => {
  assert.deepEqual(
    await languagesByLine("vue", [
      "<script",
      "  setup",
      '  lang="ts"',
      ">",
      "const count = 1",
      "</script>",
    ]),
    [["vue"], ["vue"], ["vue"], ["vue"], ["typescript"], ["vue"]],
  );
});

test("vscode-vize keeps template markup and expressions in the document language", async () => {
  assert.deepEqual(
    await languagesByLine("vue", [
      "<template>",
      '  <p :title="label" @click="count++">{{ label }}</p>',
      "</template>",
    ]),
    [["vue"], ["vue"], ["vue"]],
  );
});

test("vscode-vize resolves Art variant args to JSON", async () => {
  assert.deepEqual(
    await languagesByLine("art-vue", [
      '<art title="Button">',
      '  <variant name="typed" args=\'{"items":[1]}\'>',
      "    <Button />",
      "  </variant>",
      "</art>",
    ]),
    [["art-vue"], ["art-vue", "json"], ["art-vue"], ["art-vue"], ["art-vue"]],
  );
});

test("vscode-vize maps only scopes its grammars assign, and every embedded block scope", () => {
  const assigned = new Set<string>();
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) collect(child);
    } else if (node != null && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if ((key === "name" || key === "contentName") && typeof value === "string") {
          assigned.add(value);
        } else {
          collect(value);
        }
      }
    }
  };
  for (const grammar of ["vue", "vue-script", "vue-pattern", "art-vue"]) {
    collect(
      JSON.parse(
        fs.readFileSync(
          path.join(root, `language_tools/editors/vscode/syntaxes/${grammar}.tmLanguage.json`),
          "utf8",
        ),
      ),
    );
  }
  const embeddedBlockScopes = [...assigned]
    .filter((scope) => scope.startsWith("meta.embedded.block."))
    .sort();

  for (const language of ["vue", "art-vue"]) {
    const mapped = Object.keys(grammarContribution(language).embeddedLanguages ?? {}).sort();
    assert.deepEqual(mapped, embeddedBlockScopes, language);
  }
});

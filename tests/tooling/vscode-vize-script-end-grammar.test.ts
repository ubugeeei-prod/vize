// A script body must end at `</script>` even when the embedded grammar is in
// the middle of a statement, a comment or a template literal: that is what
// the file looks like while its last line is being typed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { IRawGrammar } from "vscode-textmate";
import {
  onigurumaModulePath,
  onigurumaWasmPath,
  textmateModulePath,
} from "./support/textmate-deps.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * Stand-in for the JavaScript and TypeScript grammars: an initializer waits
 * for its `;` and a block comment for its end, across lines, as the real
 * grammars do.
 */
function openStatementGrammar(scopeName: string): IRawGrammar {
  return {
    scopeName,
    patterns: [
      { begin: "=", end: ";", name: "meta.initializer.test" },
      { begin: "/\\*", end: "\\*/", name: "comment.block.test" },
    ],
    repository: { $base: { patterns: [] }, $self: { patterns: [] } },
  };
}

type ScopedText = [text: string, scopes: string];

async function tokenizeSfc(lines: string[]): Promise<ScopedText[][]> {
  const [textmateNamespace, onigurumaNamespace] = await Promise.all([
    import(pathToFileURL(textmateModulePath).href),
    import(pathToFileURL(onigurumaModulePath).href),
  ]);
  const textmate = textmateNamespace.default as typeof import("vscode-textmate");
  const oniguruma = onigurumaNamespace.default as typeof import("vscode-oniguruma");
  await oniguruma.loadWASM(new Uint8Array(fs.readFileSync(onigurumaWasmPath)));
  const shipped: Record<string, string> = {
    "source.vue": "vue",
    "source.vue.pattern": "vue-pattern",
    "source.vue.script": "vue-script",
  };
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns: string[]) => new oniguruma.OnigScanner(patterns),
      createOnigString: (value: string) => new oniguruma.OnigString(value),
    }),
    loadGrammar: async (scopeName: string) => {
      const name = shipped[scopeName];
      if (name == null) return openStatementGrammar(scopeName);
      const file = path.join(
        root,
        `language_tools/editors/vscode/syntaxes/${name}.tmLanguage.json`,
      );
      return JSON.parse(fs.readFileSync(file, "utf8")) as IRawGrammar;
    },
  });
  try {
    const grammar = await registry.loadGrammar("source.vue");
    assert.ok(grammar);
    let ruleStack: Parameters<typeof grammar.tokenizeLine>[1] = null;
    return lines.map((line) => {
      const result = grammar.tokenizeLine(line, ruleStack);
      ruleStack = result.ruleStack;
      return result.tokens
        .map((token): ScopedText => [
          line.slice(token.startIndex, token.endIndex),
          token.scopes.slice(1).join(" "),
        ])
        .filter(([text]) => text.trim() !== "");
    });
  } finally {
    registry.dispose();
  }
}

const tagBegin = "punctuation.definition.tag.begin.html";
const tagEnd = "punctuation.definition.tag.end.html";
const closeScript: ScopedText[] = [
  ["</", tagBegin],
  ["script", "entity.name.tag.script.html"],
  [">", tagEnd],
];
const template: ScopedText[][] = [
  [
    ["<", tagBegin],
    ["template", "entity.name.tag.template.html"],
    [">", tagEnd],
  ],
  [
    ["<", tagBegin],
    ["p", "entity.name.tag.html"],
    [">", tagEnd],
    ["{{", "meta.embedded.expression.vue punctuation.definition.template-expression.begin.vue"],
    ["label", "meta.embedded.expression.vue variable.other.readwrite.ts"],
    ["}}", "meta.embedded.expression.vue punctuation.definition.template-expression.end.vue"],
    ["</", tagBegin],
    ["p", "entity.name.tag.html"],
    [">", tagEnd],
  ],
  [
    ["</", tagBegin],
    ["template", "entity.name.tag.template.html"],
    [">", tagEnd],
  ],
];
const templateLines = ["<template>", "  <p>{{ label }}</p>", "</template>"];

const dialects: Array<[openTag: string, body: string]> = [
  ["<script>", "meta.embedded.block.javascript"],
  ['<script lang="jsx">', "meta.embedded.block.jsx"],
  ['<script setup lang="ts">', "meta.embedded.block.typescript"],
  ['<script setup lang="tsx">', "meta.embedded.block.tsx"],
];

test("vscode-vize grammar ends a script body whose last statement is unfinished", async () => {
  for (const [openTag, body] of dialects) {
    const lines = await tokenizeSfc([openTag, "const label =", "</script>", ...templateLines]);

    assert.deepEqual(
      lines.slice(1),
      [
        [
          ["const label ", body],
          ["=", `${body} meta.initializer.test`],
        ],
        closeScript,
        ...template,
      ],
      openTag,
    );
  }
});

test("vscode-vize grammar ends a script body inside an open comment at an indented end tag", async () => {
  for (const [openTag, body] of dialects) {
    const lines = await tokenizeSfc([openTag, "/* note", "  </script>", ...templateLines]);

    assert.deepEqual(
      lines.slice(1),
      [
        [
          ["/*", `${body} comment.block.test`],
          [" note", `${body} comment.block.test`],
        ],
        closeScript,
        ...template,
      ],
      openTag,
    );
  }
});

test("vscode-vize grammar ends an unfinished script body after a multi-line opening tag", async () => {
  for (const [lang, body] of [
    [undefined, "meta.embedded.block.javascript"],
    ["jsx", "meta.embedded.block.jsx"],
    ["ts", "meta.embedded.block.typescript"],
    ["tsx", "meta.embedded.block.tsx"],
  ] as const) {
    const openTag = ["<script", "  setup", ...(lang == null ? [] : [`  lang="${lang}"`]), ">"];
    const lines = await tokenizeSfc([...openTag, "const label =", "</script>", ...templateLines]);

    assert.deepEqual(
      lines.slice(openTag.length - 1),
      [
        [[">", tagEnd]],
        [
          ["const label ", body],
          ["=", `${body} meta.initializer.test`],
        ],
        closeScript,
        ...template,
      ],
      lang ?? "js",
    );
  }
});

test("vscode-vize grammar keeps a script that closes on its opening line within that line", async () => {
  for (const [openTag, scope] of dialects) {
    const lines = await tokenizeSfc([
      `${openTag}</script>`,
      `${openTag}const label = 1;</script>`,
      `${openTag}const label =</script>`,
      ...templateLines,
    ]);
    // Everything after the opening tag's `>`.
    const body = (line: ScopedText[] | undefined) =>
      line?.slice(line.findIndex(([text, scopes]) => text === ">" && scopes === tagEnd) + 1);

    assert.deepEqual(body(lines[0]), closeScript, openTag);
    assert.deepEqual(
      body(lines[1]),
      [
        ["const label ", scope],
        ["=", `${scope} meta.initializer.test`],
        [" 1", `${scope} meta.initializer.test`],
        [";", `${scope} meta.initializer.test`],
        ...closeScript,
      ],
      openTag,
    );
    // The body is tokenized inside its own span, so an unfinished statement stops there.
    assert.deepEqual(
      body(lines[2]),
      [["const label ", scope], ["=", `${scope} meta.initializer.test`], ...closeScript],
      openTag,
    );
    assert.deepEqual(lines.slice(3), template, openTag);
  }
});

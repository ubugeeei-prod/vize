import assert from "node:assert/strict";
import { test } from "node:test";
import { loadVueTextMateGrammar } from "./support/vue-textmate.ts";

type ScopedText = [text: string, scopes: string];

/** Non-blank tokens of each source line, with the root scope dropped. */
async function tokenizeSfc(lines: string[]): Promise<ScopedText[][]> {
  const { grammar, registry } = await loadVueTextMateGrammar();
  try {
    let ruleStack: unknown = null;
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
const attributeName = "entity.other.attribute-name.html";
const keyValue = "punctuation.separator.key-value.html";
const stringBegin = "string.quoted.double.html punctuation.definition.string.begin.html";
const stringBody = "string.quoted.double.html";
const stringEnd = "string.quoted.double.html punctuation.definition.string.end.html";

/** Script and style tags scope their known attribute names without the separator. */
function srcAttribute(value: string, separator = keyValue): ScopedText[] {
  return [
    ["src", attributeName],
    ["=", separator],
    ['"', stringBegin],
    [value, stringBody],
    ['"', stringEnd],
  ];
}

const openTemplate: ScopedText[] = [
  ["<", tagBegin],
  ["template", "entity.name.tag.template.html"],
  [">", tagEnd],
];
const closeTemplate: ScopedText[] = [
  ["</", tagBegin],
  ["template", "entity.name.tag.template.html"],
  [">", tagEnd],
];
const boundParagraph: ScopedText[] = [
  ["<", tagBegin],
  ["p", "entity.name.tag.html"],
  [":", "punctuation.definition.directive.vue"],
  ["title", "entity.other.attribute-name.binding.vue"],
  ["=", keyValue],
  ['"', "punctuation.definition.string.begin.html"],
  ["label", "meta.embedded.expression.vue variable.other.readwrite.ts"],
  ['"', "punctuation.definition.string.end.html"],
  [">", tagEnd],
  ["{{", "meta.embedded.expression.vue punctuation.definition.template-expression.begin.vue"],
  ["label", "meta.embedded.expression.vue variable.other.readwrite.ts"],
  ["}}", "meta.embedded.expression.vue punctuation.definition.template-expression.end.vue"],
  ["</", tagBegin],
  ["p", "entity.name.tag.html"],
  [">", tagEnd],
];

test("vscode-vize grammar ends a self-closing script block at its tag", async () => {
  const lines = await tokenizeSfc([
    '<script src="./logic.ts" />',
    "<template>",
    '  <p :title="label">{{ label }}</p>',
    "</template>",
  ]);

  assert.deepEqual(lines, [
    [
      ["<", tagBegin],
      ["script", "entity.name.tag.script.html"],
      ...srcAttribute("./logic.ts", ""),
      ["/>", tagEnd],
    ],
    openTemplate,
    boundParagraph,
    closeTemplate,
  ]);
});

test("vscode-vize grammar ends a self-closing script block whose tag spans lines", async () => {
  const lines = await tokenizeSfc([
    "<script",
    '  lang="ts"',
    '  src="./logic.ts"',
    "/>",
    "<template>",
    '  <p :title="label">{{ label }}</p>',
    "</template>",
  ]);

  assert.deepEqual(lines.slice(3), [[["/>", tagEnd]], openTemplate, boundParagraph, closeTemplate]);
});

test("vscode-vize grammar ends a self-closing style block at its tag", async () => {
  const lines = await tokenizeSfc([
    '<style scoped src="./theme.css" />',
    "<template>",
    '  <p :title="label">{{ label }}</p>',
    "</template>",
  ]);

  assert.deepEqual(lines, [
    [
      ["<", tagBegin],
      ["style", "entity.name.tag.style.html"],
      ["scoped", attributeName],
      ...srcAttribute("./theme.css", ""),
      ["/>", tagEnd],
    ],
    openTemplate,
    boundParagraph,
    closeTemplate,
  ]);
});

test("vscode-vize grammar ends self-closing template and custom blocks at their tags", async () => {
  const lines = await tokenizeSfc([
    '<template src="./view.html" />',
    '<i18n src="./locale.json" />',
    '<script setup lang="ts">',
    "const label = 1",
    "</script>",
  ]);

  assert.deepEqual(lines.slice(0, 2), [
    [
      ["<", tagBegin],
      ["template", "entity.name.tag.template.html"],
      ...srcAttribute("./view.html"),
      ["/>", tagEnd],
    ],
    [
      ["<", tagBegin],
      ["i18n", "entity.name.tag.custom.html"],
      ...srcAttribute("./locale.json"),
      ["/>", tagEnd],
    ],
  ]);
  assert.deepEqual(lines[2]?.slice(0, 2), [
    ["<", tagBegin],
    ["script", "entity.name.tag.script.html"],
  ]);
  assert.deepEqual(lines[3], [
    ["const", "meta.embedded.block.typescript meta.embedded.source-ts"],
    ["label", "meta.embedded.block.typescript meta.embedded.source-ts"],
    ["=", "meta.embedded.block.typescript meta.embedded.source-ts"],
    ["1", "meta.embedded.block.typescript meta.embedded.source-ts"],
  ]);
});

test("vscode-vize grammar keeps the root template open after a self-closing slot template", async () => {
  const lines = await tokenizeSfc([
    "<template>",
    "  <Card>",
    "    <template #header />",
    '    <p :title="label">{{ label }}</p>',
    "  </Card>",
    "</template>",
    '<script setup lang="ts">',
    "const label = 1",
    "</script>",
  ]);

  assert.deepEqual(lines.slice(2, 6), [
    [
      ["<", tagBegin],
      ["template", "entity.name.tag.template.html"],
      ["#", "punctuation.definition.directive.vue"],
      ["header", "entity.other.attribute-name.slot.vue"],
      ["/>", tagEnd],
    ],
    boundParagraph,
    [
      ["</", tagBegin],
      ["Card", "entity.name.tag.html"],
      [">", tagEnd],
    ],
    closeTemplate,
  ]);
  assert.deepEqual(lines[7]?.[0], [
    "const",
    "meta.embedded.block.typescript meta.embedded.source-ts",
  ]);
});

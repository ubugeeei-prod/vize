import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  loadVueTextMateGrammar,
  tokenizeLines,
  type TextMateToken,
} from "./support/vue-textmate.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readJson<T>(relativePath: string): T {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf-8")) as T;
}

function tokensForText(tokens: TextMateToken[], text: string): TextMateToken[] {
  return tokens.filter((token) => token.text.includes(text));
}

function assertTextHasScope(tokens: TextMateToken[], text: string, scopePart: string): void {
  assert.equal(
    tokensForText(tokens, text).some((token) =>
      token.scopes.some((scope) => scope.includes(scopePart)),
    ),
    true,
    `${JSON.stringify(text)} should include scope ${scopePart}. Tokens: ${JSON.stringify(
      tokensForText(tokens, text),
    )}`,
  );
}

function assertTextDoesNotHaveScope(
  tokens: TextMateToken[],
  text: string,
  scopePart: string,
): void {
  assert.equal(
    tokensForText(tokens, text).some((token) =>
      token.scopes.some((scope) => scope.includes(scopePart)),
    ),
    false,
    `${JSON.stringify(text)} should not include scope ${scopePart}. Tokens: ${JSON.stringify(
      tokensForText(tokens, text),
    )}`,
  );
}

interface GrammarPattern {
  begin?: string;
  include?: string;
  match?: string;
  name?: string;
  patterns?: GrammarPattern[];
}

test("vscode-vize template grammar recurses through template content", () => {
  const grammar = readJson<{
    repository?: Record<string, { patterns?: GrammarPattern[] }>;
  }>("editors/vscode/syntaxes/vue.tmLanguage.json");
  const repository = grammar.repository ?? {};

  assert.deepEqual(
    (repository["vue-template-content"]?.patterns ?? []).map((pattern) => pattern.include),
    [
      "#vue-comments",
      "#vue-interpolation",
      "#vue-self-closing-template",
      "#vue-template",
      "#vue-directives",
      "#html-tags",
      "#html-entities",
    ],
  );
  // The template tag and every element tag share one attribute list; the
  // pattern grammar runs first so `v-when` is not read as an expression.
  assert.deepEqual(repository["vue-template-tag"]?.patterns, [{ include: "#vue-tag-content" }]);
  const tagPatterns = repository["vue-tag-content"]?.patterns ?? [];
  assert.equal(tagPatterns[0]?.match, "(?<!\\S)//.*$");
  assert.equal(tagPatterns[0]?.name, "comment.line.double-slash.vue");
  assert.deepEqual(
    tagPatterns.slice(1).map((pattern) => pattern.include),
    ["source.vue.pattern", "#vue-directive-attributes", "#vue-directives", "#vue-tag-attributes"],
  );
  assert.equal(
    repository["vue-generic-attribute"]?.patterns?.[0]?.patterns?.[0]?.include,
    "#vue-ts-type",
  );
  assert.equal(
    repository["vue-directive-attributes"]?.patterns?.[0]?.patterns?.[0]?.include,
    "#vue-ts-expression",
  );
  assert.match(
    "generic='T extends Foo<User>'",
    new RegExp(repository["vue-generic-attribute"]?.patterns?.[0]?.begin ?? ""),
  );
});

test("vscode-vize grammar highlights Vue in-tag comments", async () => {
  const { grammar, registry } = await loadVueTextMateGrammar();

  try {
    const tokens = tokenizeLines(grammar, [
      "<template>",
      "  <LegacySelect",
      '    :options="options"',
      "    // @vue-expect-error legacy API",
      '    :selected-id="selectedId"',
      "  />",
      '  <div title="not // a comment" data-id="ok" />',
      "</template>",
    ]);

    assertTextHasScope(tokens, "@vue-expect-error", "comment.line.double-slash.vue");
    assertTextHasScope(tokens, "selected-id", "entity.other.attribute-name.binding.vue");
    assertTextDoesNotHaveScope(tokens, "selected-id", "comment.line.double-slash.vue");
    assertTextDoesNotHaveScope(tokens, "not // a comment", "comment.line.double-slash.vue");
    assertTextHasScope(tokens, "data-id", "entity.other.attribute-name.html");
  } finally {
    registry.dispose();
  }
});

test("vscode-vize grammar keeps Vue scopes after nested template blocks", async () => {
  const { grammar, registry } = await loadVueTextMateGrammar();

  try {
    const tokens = tokenizeLines(grammar, [
      "<template>",
      '  <div class="foo">',
      "    <!-- nested branch -->",
      '    <template v-if="true">',
      "      <Foo>label</Foo>",
      "    </template>",
      "    <div v-else>fallback</div>",
      "",
      '    <Bar :open="false">',
      "      message<br />more",
      "    </Bar>",
      "  </div>",
      "</template>",
    ]);

    assertTextHasScope(tokens, "nested branch", "comment.block.html");
    assertTextHasScope(tokens, "v-if", "keyword.control.directive.vue");
    assertTextHasScope(tokens, "true", "meta.embedded.expression.vue");
    assertTextHasScope(tokens, "v-else", "keyword.control.directive.vue");
    assertTextHasScope(tokens, "open", "entity.other.attribute-name.binding.vue");
    assertTextHasScope(tokens, "false", "meta.embedded.expression.vue");
    assertTextHasScope(tokens, "Bar", "entity.name.tag.html");
    assertTextHasScope(tokens, "br", "entity.name.tag.html");
  } finally {
    registry.dispose();
  }
});

test("vscode-vize grammar closes multiline end tags before the next component", async () => {
  const { grammar, registry } = await loadVueTextMateGrammar();

  try {
    const tokens = tokenizeLines(grammar, [
      "<template>",
      '  <label for="password">Password <span>*</span></label',
      "  >",
      "  <AfsTextField",
      "    :append-icon=\"isShowedPassword ? 'mdi-eye' : 'mdi-eye-off'\"",
      '    @click:append="isShowedPassword = !isShowedPassword"',
      "  />",
      "</template>",
    ]);

    assertTextHasScope(tokens, "AfsTextField", "entity.name.tag.html");
    assertTextHasScope(tokens, "append-icon", "entity.other.attribute-name.binding.vue");
    assertTextHasScope(tokens, "click:append", "entity.other.attribute-name.event.vue");
    assertTextHasScope(tokens, "isShowedPassword", "meta.embedded.expression.vue");
  } finally {
    registry.dispose();
  }
});

test("vscode-vize grammar keeps TS generics and assertions inside attribute values", async () => {
  const { grammar, registry } = await loadVueTextMateGrammar();

  try {
    const tokens = tokenizeLines(grammar, [
      '<script setup lang="ts" generic="T extends Record<string, unknown> = Foo<User>">',
      "const value = makeValue<T>() as T",
      "</script>",
      "<template>",
      '  <button :items="makeList<User>() as Array<User>" v-bind:[activeKey as keyof Props].camel="makeValue<User>() as User" data-x="ok">',
      "    {{ makeValue<User>() as User }}",
      "  </button>",
      "  <input :value='makeValue<User>() as User' data-single=\"ok\" />",
      "  <span>after</span>",
      "</template>",
    ]);

    assertTextHasScope(tokens, "Record", "meta.embedded.type.typescript");
    assertTextHasScope(tokens, "makeList", "entity.name.function.ts");
    assertTextHasScope(tokens, "as", "keyword.control.as.ts");
    assertTextHasScope(tokens, "Props", "entity.name.type.ts");
    assertTextHasScope(tokens, "data-x", "entity.other.attribute-name.html");
    assertTextHasScope(tokens, "data-single", "entity.other.attribute-name.html");
    assertTextHasScope(tokens, "span", "entity.name.tag.html");
    assertTextDoesNotHaveScope(tokens, "data-x", "meta.embedded.expression.vue");
    assertTextDoesNotHaveScope(tokens, "data-single", "meta.embedded.expression.vue");
    assertTextDoesNotHaveScope(tokens, "span", "meta.embedded.expression.vue");
    assertTextDoesNotHaveScope(tokens, "after", "meta.embedded.type.typescript");
  } finally {
    registry.dispose();
  }
});

test("vscode-vize grammar preserves multiline script generic parameters", async () => {
  const { grammar, registry } = await loadVueTextMateGrammar();

  try {
    const tokens = tokenizeLines(grammar, [
      "<script",
      "  setup",
      '  lang="ts"',
      '  generic="',
      "    Mode extends DateSelectionMode = 'single',",
      "    TEvent extends CalendarEventLike = CalendarEventLike",
      '  "',
      ">",
      "const selected = null",
      "</script>",
      "<template><div>after</div></template>",
    ]);

    for (const text of ["Mode", "DateSelectionMode", "TEvent", "CalendarEventLike"]) {
      assertTextHasScope(tokens, text, "meta.embedded.type.typescript");
      assertTextDoesNotHaveScope(tokens, text, "entity.other.attribute-name.html");
    }
    assertTextHasScope(tokens, "selected", "meta.embedded.block.typescript");
    assertTextDoesNotHaveScope(tokens, "selected", "meta.embedded.type.typescript");
    assertTextHasScope(tokens, "div", "entity.name.tag.html");
    assertTextDoesNotHaveScope(tokens, "after", "meta.embedded.type.typescript");
  } finally {
    registry.dispose();
  }
});

test("vscode-vize art grammar preserves Musea art highlighting around TS attributes", async () => {
  const { grammar, registry } = await loadVueTextMateGrammar("source.art-vue");

  try {
    const tokens = tokenizeLines(grammar, [
      '<art title="Button" component="Button">',
      '  <variant name="typed" args=\'{"items":[1]}\'>',
      '    <Button :items="makeList<User>() as Array<User>" v-bind:[activeKey as keyof Props].camel="makeValue<User>() as User" data-x="ok">',
      "      {{ makeValue<User>() as User }}",
      "    </Button>",
      "  </variant>",
      "</art>",
    ]);

    assertTextHasScope(tokens, "art", "entity.name.tag.art.vue");
    assertTextHasScope(tokens, "variant", "entity.name.tag.variant.vue");
    assertTextHasScope(tokens, "makeList", "entity.name.function.ts");
    assertTextHasScope(tokens, "as", "keyword.control.as.ts");
    assertTextHasScope(tokens, "Props", "entity.name.type.ts");
    assertTextHasScope(tokens, "data-x", "entity.other.attribute-name.html");
    assertTextHasScope(tokens, "Button", "entity.name.tag.html");
    assertTextDoesNotHaveScope(tokens, "variant", "meta.embedded.expression.vue");
    assertTextDoesNotHaveScope(tokens, "data-x", "meta.embedded.expression.vue");
  } finally {
    registry.dispose();
  }
});

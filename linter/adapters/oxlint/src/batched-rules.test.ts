import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { Context } from "@oxlint/plugins";
import { afterAll, afterEach, it, vi } from "vite-plus/test";

import type { PatinaDiagnostic, PatinaRuleOptions, PatinaSettings } from "./model.js";
import { clearFileStateCache, getDiagnosticsForRule, getFileState } from "./file-state.ts";
import { getRuleOptions } from "./rule-options.ts";
import { parseRuleSelection } from "./rule-selection.ts";

const { nativeLint } = vi.hoisted(() => ({ nativeLint: vi.fn() }));
vi.mock("./binding.js", () => ({ lintPatina: nativeLint }));

const corpus = new URL(
  "../../../../tests/_fixtures/differential/linter/oxlint-batched-selection/",
  import.meta.url,
);
const rules = JSON.parse(fs.readFileSync(new URL("n8n-rules.json", corpus), "utf8")) as Record<
  string,
  unknown
>;
const source = fs.readFileSync(new URL("App.vue.txt", corpus), "utf8");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-batched-rules-"));

afterEach(() => {
  clearFileStateCache();
  nativeLint.mockReset();
});
afterAll(() => fs.rmSync(root, { force: true, recursive: true }));

function contextFor(filename: string, settings: PatinaSettings): Context {
  return {
    filename,
    physicalFilename: filename,
    settings: { vize: settings },
    sourceCode: { text: "const items = [1, 2];" },
  } as unknown as Context;
}

function writeFixture(name = "App.vue"): string {
  fs.mkdirSync(root, { recursive: true });
  const filename = path.join(root, name);
  fs.writeFileSync(filename, source);
  return filename;
}

function emptyNativeResult(): void {
  nativeLint.mockReturnValue({
    filename: "App.vue",
    diagnostics: [],
    errorCount: 0,
    warningCount: 0,
  });
}

it("the exact 51-rule n8n selection uses one native call for each of 1,127 SFCs", () => {
  emptyNativeResult();
  const selection = parseRuleSelection(rules)!;
  assert.equal(selection.names.length, 51);

  try {
    for (let index = 0; index < 1127; index += 1) {
      const context = contextFor(writeFixture(`${index}.vue`), { preset: "incremental", rules });
      for (const name of selection.names) {
        getDiagnosticsForRule(
          context,
          getFileState(context),
          name,
          selection.optionsByRule.get(name),
        );
      }
    }

    assert.equal(nativeLint.mock.calls.length, 1127);
    for (const call of nativeLint.mock.calls) {
      assert.deepEqual(call[3], selection.names);
      assert.deepEqual(call[4], {
        attributeHyphenation: "always",
        componentNameInTemplateCasing: "PascalCase",
        sfcElementOrder: { order: ["script", "template", "style"] },
      });
    }
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
});

it("a selected rule without diagnostics does not repeat the native pass", () => {
  fs.mkdirSync(root, { recursive: true });
  emptyNativeResult();
  const context = contextFor(writeFixture(), {
    preset: "incremental",
    rules: ["vize/vue/no-v-html", "vue/require-v-for-key", "vue/no-v-html"],
  });
  const state = getFileState(context);
  assert.deepEqual(getDiagnosticsForRule(context, state, "vue/no-v-html"), []);
  assert.deepEqual(getDiagnosticsForRule(context, state, "vue/require-v-for-key"), []);
  assert.deepEqual(getDiagnosticsForRule(context, state, "vue/no-v-html"), []);
  assert.equal(nativeLint.mock.calls.length, 1);
  assert.deepEqual(nativeLint.mock.calls[0]?.[3], ["vue/no-v-html", "vue/require-v-for-key"]);
});

it("an override can add a rule or change options without reusing the selected result", () => {
  emptyNativeResult();
  const context = contextFor(writeFixture(), {
    preset: "incremental",
    rules: { "vize/vue/attribute-hyphenation": ["error", "always"] },
  });
  const state = getFileState(context);
  const always: PatinaRuleOptions = { attributeHyphenation: "always" };
  const never: PatinaRuleOptions = { attributeHyphenation: "never" };
  getDiagnosticsForRule(context, state, "vue/attribute-hyphenation", always);
  getDiagnosticsForRule(context, state, "vue/attribute-hyphenation", never);
  getDiagnosticsForRule(context, state, "vue/no-v-html");
  getDiagnosticsForRule(context, state, "vue/attribute-hyphenation", never);
  assert.equal(nativeLint.mock.calls.length, 3);
  assert.deepEqual(nativeLint.mock.calls[1]?.[3], ["vue/attribute-hyphenation"]);
  assert.deepEqual(nativeLint.mock.calls[1]?.[4], never);
  assert.deepEqual(nativeLint.mock.calls[2]?.[3], ["vue/no-v-html"]);
});

it("source and selection option changes each invalidate the native result", () => {
  emptyNativeResult();
  const filename = writeFixture();
  const makeContext = (style: string) =>
    contextFor(filename, {
      preset: "incremental",
      rules: { "vize/vue/attribute-hyphenation": ["warn", style] },
    });
  const first = makeContext("always");
  getDiagnosticsForRule(first, getFileState(first), "vue/attribute-hyphenation", {
    attributeHyphenation: "always",
  });
  fs.writeFileSync(filename, `${source}\n<!-- changed -->`);
  const changed = makeContext("always");
  getDiagnosticsForRule(changed, getFileState(changed), "vue/attribute-hyphenation", {
    attributeHyphenation: "always",
  });
  const optionChange = makeContext("never");
  getDiagnosticsForRule(optionChange, getFileState(optionChange), "vue/attribute-hyphenation", {
    attributeHyphenation: "never",
  });
  assert.equal(nativeLint.mock.calls.length, 3);
});

it("in-place settings edits cannot revive stale selection options", () => {
  emptyNativeResult();
  const rules: Record<string, unknown> = {
    "vize/vue/attribute-hyphenation": ["error", "always"],
  };
  const context = contextFor(writeFixture(), { preset: "incremental", rules });
  const first = getFileState(context);
  getDiagnosticsForRule(context, first, "vue/attribute-hyphenation", {
    attributeHyphenation: "always",
  });
  rules["vize/vue/attribute-hyphenation"] = ["error", "never"];
  const changed = getFileState(context);
  assert.notStrictEqual(first, changed);
  getDiagnosticsForRule(context, changed, "vue/attribute-hyphenation", {
    attributeHyphenation: "never",
  });
  assert.equal(nativeLint.mock.calls.length, 2);
  assert.deepEqual(nativeLint.mock.calls[1]?.[4], { attributeHyphenation: "never" });
});

it("mixed type-aware selections eagerly enable native type checks and report runtime failure once", () => {
  const runtime: PatinaDiagnostic = {
    rule: "type/corsa-runtime",
    severity: "error",
    message: "Corsa unavailable",
    help: null,
    location: { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 } },
  };
  nativeLint.mockReturnValue({
    filename: "App.vue",
    diagnostics: [runtime],
    errorCount: 1,
    warningCount: 0,
  });
  const context = contextFor(writeFixture(), {
    preset: "incremental",
    rules: ["vue/no-v-html", "type/require-typed-props", "type/no-unsafe-assignment"],
  });
  const state = getFileState(context);
  assert.deepEqual(getDiagnosticsForRule(context, state, "vue/no-v-html"), []);
  assert.deepEqual(getDiagnosticsForRule(context, state, "type/require-typed-props"), [runtime]);
  assert.deepEqual(getDiagnosticsForRule(context, state, "type/no-unsafe-assignment"), []);
  assert.equal(nativeLint.mock.calls.length, 1);
  assert.equal(nativeLint.mock.calls[0]?.[2].typeAware, true);
});

it("complete Oxlint maps select only Vize entries and ignore disabled rules", () => {
  const selection = parseRuleSelection({
    "no-console": "error",
    "vue/no-v-html": "error",
    "typescript/no-explicit-any": "error",
    "vize/vue/no-v-html": "off",
    "vize/vue/require-v-for-key": [2],
    "vize/vue/attribute-hyphenation": [1, "always"],
  })!;
  assert.deepEqual(selection.names, ["vue/attribute-hyphenation", "vue/require-v-for-key"]);
  assert.deepEqual(selection.options, { attributeHyphenation: "always" });
  assert.deepEqual(getRuleOptions("vue/attribute-hyphenation", ["never"]), {
    attributeHyphenation: "never",
  });
});

it("projects define-macros-order options into the native batch", () => {
  const options = getRuleOptions("script/define-macros-order", [
    { order: ["defineOptions", "defineProps", "defineEmits"] },
  ]);
  assert.deepEqual(options, {
    defineMacrosOrder: { order: ["defineOptions", "defineProps", "defineEmits"] },
  });
  assert.equal(
    getRuleOptions("script/define-macros-order", [{ order: ["defineProps", "defineProps"] }]),
    undefined,
  );
});

it("projects v-on style into the typed CLI-compatible option map", () => {
  assert.deepEqual(getRuleOptions("vue/v-on-style", ["longform"]), {
    ruleOptions: { "vue/v-on-style": "longform" },
  });
  assert.equal(getRuleOptions("vue/v-on-style", ["sometimes"]), undefined);
});

it("projects v-slot style into the typed CLI-compatible option map", () => {
  assert.deepEqual(getRuleOptions("vue/v-slot-style", ["longform"]), {
    ruleOptions: { "vue/v-slot-style": "longform" },
  });
  assert.deepEqual(
    getRuleOptions("vue/v-slot-style", [
      { atComponent: "v-slot", default: "shorthand", named: "longform" },
    ]),
    {
      ruleOptions: {
        "vue/v-slot-style": {
          atComponent: "v-slot",
          default: "shorthand",
          named: "longform",
        },
      },
    },
  );
  assert.equal(getRuleOptions("vue/v-slot-style", ["v-slot"]), undefined);
  assert.equal(getRuleOptions("vue/v-slot-style", [{ named: "v-slot" }]), undefined);
});

it("projects html-quotes style and avoidEscape into the typed option map", () => {
  assert.deepEqual(getRuleOptions("vue/html-quotes", ["single"]), {
    ruleOptions: { "vue/html-quotes": "single" },
  });
  assert.deepEqual(getRuleOptions("vue/html-quotes", ["double", { avoidEscape: true }]), {
    ruleOptions: { "vue/html-quotes": { style: "double", avoidEscape: true } },
  });
  assert.equal(getRuleOptions("vue/html-quotes", ["backtick"]), undefined);
  assert.equal(getRuleOptions("vue/html-quotes", ["double", { avoidEscape: "yes" }]), undefined);
});

it("projects mustache interpolation spacing into the typed option map", () => {
  assert.deepEqual(getRuleOptions("vue/mustache-interpolation-spacing", ["never"]), {
    ruleOptions: { "vue/mustache-interpolation-spacing": "never" },
  });
  assert.equal(getRuleOptions("vue/mustache-interpolation-spacing", ["sometimes"]), undefined);
});

it("projects the nextTick style into the typed option map", () => {
  assert.deepEqual(getRuleOptions("vue/next-tick-style", ["callback"]), {
    ruleOptions: { "vue/next-tick-style": "callback" },
  });
  assert.deepEqual(getRuleOptions("vue/next-tick-style", ["promise"]), {
    ruleOptions: { "vue/next-tick-style": "promise" },
  });
  assert.equal(getRuleOptions("vue/next-tick-style", ["sometimes"]), undefined);
});

it("projects the component definition name casing into the typed option map", () => {
  for (const casing of ["PascalCase", "kebab-case"]) {
    assert.deepEqual(getRuleOptions("vue/component-definition-name-casing", [casing]), {
      ruleOptions: { "vue/component-definition-name-casing": casing },
    });
  }
  for (const options of [["camelCase"], [{ casing: "kebab-case" }], ["kebab-case", {}]]) {
    assert.equal(getRuleOptions("vue/component-definition-name-casing", options), undefined);
  }
});

it("projects real-project allowance options into the typed option map", () => {
  const authored = {
    "vue/warn-custom-directive": { ignore: ["hover-tooltip"] },
    "vue/no-bare-strings-in-template": {
      allowlist: ["Cancel", "/^[DRWXYmvx]$/u"],
      attributes: { "/.+/": ["title"], input: ["placeholder"] },
      directives: ["v-text"],
    },
    "a11y/anchor-has-content": { accessibleChildren: ["RetryImage"] },
    "a11y/label-has-for": { controlComponents: ["CInputField"] },
  };

  for (const [rule, option] of Object.entries(authored)) {
    assert.deepEqual(getRuleOptions(rule, [option]), {
      ruleOptions: { [rule]: option },
    });
  }
});

it("projects v-bind style into the typed CLI-compatible option map", () => {
  assert.deepEqual(getRuleOptions("vue/v-bind-style", ["longform"]), {
    ruleOptions: { "vue/v-bind-style": "longform" },
  });
  assert.equal(getRuleOptions("vue/v-bind-style", ["sometimes"]), undefined);
});

it("collects every CLI-shaped rule option into one native option map", () => {
  const authored = {
    "script/consistent-type-imports": {
      prefer: "type-imports",
      fixStyle: "inline-type-imports",
      disallowTypeAnnotations: false,
      emitDecoratorMetadata: false,
    },
    "script/define-props-destructuring": { destructure: "always" },
    "html/no-empty-palpable-content": { contentDirectives: ["v-text"] },
    "type/strict-boolean-expressions": { allowString: true },
    "script/no-restricted-globals": { globals: [{ name: "window" }] },
    "script/no-restricted-members": {
      members: [{ object: "window", property: "localStorage" }],
    },
    "vue/component-name-in-template-casing": {
      casing: "kebab-case",
      registeredComponentsOnly: false,
      globals: ["my-button"],
    },
    "script/custom-event-name-casing": { casing: "kebab-case" },
    "vue/require-component-registration": { globals: ["MyButton"] },
    "vue/valid-v-on": { modifiers: ["debounce"] },
    "vue/valid-v-slot": { allowModifiers: true },
    "musea/prefer-design-tokens": {
      tokens: [{ path: "color.primary", value: "#3b82f6" }],
    },
  };
  const selection = parseRuleSelection(
    Object.fromEntries(
      Object.entries(authored).map(([name, option]) => [`vize/${name}`, ["error", option]]),
    ),
  )!;

  assert.deepEqual(selection.options.ruleOptions, authored);
});

it("canonical CSS map entries join the same selected native batch", () => {
  emptyNativeResult();
  const rules = { "css/no-important": "error", "vue/no-v-html": "warn" };
  const context = contextFor(writeFixture(), { preset: "incremental", rules });
  const selection = parseRuleSelection(rules)!;
  assert.deepEqual(selection.names, ["css/no-important", "vue/no-v-html"]);
  for (const name of selection.names) {
    assert.deepEqual(getDiagnosticsForRule(context, getFileState(context), name), []);
  }
  assert.equal(nativeLint.mock.calls.length, 1);
  assert.deepEqual(nativeLint.mock.calls[0]?.[3], selection.names);
});

it("projects Boolean default policies without accepting invalid or extra values", () => {
  for (const policy of ["no-default", "default-false"] as const) {
    assert.deepEqual(getRuleOptions("script/no-boolean-default", [policy]), {
      ruleOptions: { "script/no-boolean-default": policy },
    });
  }
  for (const options of [[], [true], [null], [{}], ["allow-false"], ["default-false", {}]]) {
    assert.equal(getRuleOptions("script/no-boolean-default", options), undefined);
  }
});

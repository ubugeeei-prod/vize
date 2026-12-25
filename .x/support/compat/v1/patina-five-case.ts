import { PATINA_RULES } from "./patina-rule-registry.ts";
import assert from "node:assert/strict";
import { V1_CASES, type V1Case } from "./support-matrix.ts";

const extensions = [
  "vue",
  "htm",
  "html",
  "jsx",
  "tsx",
  "js",
  "mjs",
  "cjs",
  "ts",
  "mts",
  "cts",
] as const;
const layouts = ["unicode 雪🌸", "crlf", "symlink"] as const;
const deprecated = "script/no-deprecated-destroyed-lifecycle";
const nativeEvent = "vue/no-deprecated-v-on-native-modifier";
const shorthand = "vue/v-on-style";
const condition = "vue/valid-v-if";

type Edit = { start: number; end: number; newText: string };
type Position = { line: number; column: number; offset: number };
type Diagnostic = {
  rule: string;
  severity: "error" | "warning";
  message: string;
  help: null;
  location: { start: Position; end: Position };
  fix: { message: string; edits: Edit[] } | null;
};

function position(text: string, at: number): Position {
  const prefix = text.slice(0, at);
  const lines = prefix.split("\n");
  return {
    line: lines.length,
    column: lines.at(-1)!.length + 1,
    offset: Buffer.byteLength(prefix),
  };
}

function diagnostic(
  text: string,
  token: string,
  rule: string,
  message: string,
  replacement?: [string, string],
): Diagnostic {
  const at = text.lastIndexOf(token);
  assert.ok(at >= 0, token);
  const start = position(text, at);
  const end = position(text, at + token.length);
  return {
    rule,
    severity: rule === shorthand ? "warning" : "error",
    message,
    help: null,
    location: { start, end },
    fix: replacement
      ? {
          message: replacement[0],
          edits: [{ start: start.offset, end: end.offset, newText: replacement[1] }],
        }
      : null,
  };
}

function plainScript(ext: string, filename: string, nl: string, kind: V1Case, legacy: boolean) {
  const common = ext === "cjs" || ext === "cts";
  const jsx = ext === "jsx" || ext === "tsx";
  const annotation = ext.endsWith("ts") ? ": null" : "";
  const optionsHook = legacy ? "destroyed() {}, " : "";
  const script = (body: string) =>
    [
      "/* 雪🌸 */",
      common
        ? 'const { defineComponent } = require("vue");'
        : 'import { defineComponent } from "vue";',
      (common ? "module.exports = " : "export default ") +
        "defineComponent({ " +
        optionsHook +
        "render()" +
        annotation +
        " { " +
        body +
        " } });",
      "",
    ].join(nl);
  // An incomplete return is legal syntax but violates the Vue render contract.
  const value = jsx ? "<p />" : "null";
  const good = script("return " + value + ";");
  const text =
    kind === "negative"
      ? script("if (this.ok) return " + value + ";")
      : kind === "boundary"
        ? script("if (this.ok) return " + value + "; else return null;")
        : kind === "malformed-edit"
          ? script("return;")
          : good;
  const rule = "script/require-render-return";
  const diagnostics =
    kind === "negative" || kind === "malformed-edit"
      ? [diagnostic(text, "render", rule, "Expected to return a value in render function.")]
      : [];
  const start = Buffer.byteLength(good.slice(0, good.lastIndexOf(" " + value + ";")));
  const edit =
    kind === "malformed-edit"
      ? { start, end: start + 1 + value.length, newText: "" }
      : kind === "repair"
        ? { start, end: start, newText: " " + value }
        : null;
  return {
    id: (legacy ? "native-linter-vue27/" : "native-linter-vue3x/") + ext + "/" + kind,
    kind,
    text,
    edit,
    options: {
      filename,
      vueVersion: legacy ? "2.7" : "3",
      enabledRules: legacy ? [rule, deprecated] : [rule],
      includeFixes: true,
      helpLevel: "none",
    },
    expected: { filename, diagnostics, errorCount: diagnostics.length, warningCount: 0 },
    fixed: null,
  };
}

function example(
  ext: (typeof extensions)[number],
  layout: (typeof layouts)[number],
  kind: V1Case,
  legacy: boolean,
) {
  const filename = layout + (legacy ? "/Legacy." : "/Probe.") + ext;
  const nl = layout === "crlf" ? "\r\n" : "\n";
  const jsx = ext === "jsx" || ext === "tsx";
  if ((legacy || !jsx) && ext !== "vue" && ext !== "html" && ext !== "htm")
    return plainScript(ext, filename, nl, kind, legacy);
  const markup = (attr: string) => {
    const event = legacy ? ' @click.native="hit"' : "";
    const body = ["<!-- 雪🌸 -->", '<Card title="雪🌸"' + event + " " + attr + " />"];
    return (ext === "vue" ? ["<template>", ...body, "</template>", ""] : [...body, ""]).join(nl);
  };
  const script = (hook: string) =>
    [
      "/* 雪🌸 */",
      'import { defineComponent } from "vue";',
      'export default defineComponent({ render() { return <p title="雪🌸" /> }, ' + hook + " });",
      "",
    ].join(nl);
  const good = jsx ? script("unmounted() {}") : markup('v-if="ok"');
  const broken = jsx ? script("unmounted( {}") : markup('v-if=""');
  const negative = jsx ? script("destroyed() {}") : markup(legacy ? "v-if" : '@click.native="ok"');
  const boundary = jsx ? script("beforeDestroy() {}") : markup('v-on:click="ok"');
  const text =
    kind === "malformed-edit"
      ? broken
      : kind === "negative"
        ? negative
        : kind === "boundary"
          ? boundary
          : good;
  const diagnostics: Diagnostic[] = [];
  if (jsx) {
    if (kind === "negative" || kind === "boundary") {
      const old = kind === "negative" ? "destroyed" : "beforeDestroy";
      const next = kind === "negative" ? "unmounted" : "beforeUnmount";
      diagnostics.push(
        diagnostic(
          text,
          old,
          deprecated,
          "The `" + old + "` lifecycle hook is deprecated. Use `" + next + "` instead.",
          ["Rename `" + old + "` to `" + next + "`", next],
        ),
      );
    }
    if (kind === "malformed-edit")
      diagnostics.push(diagnostic(text, "}", "parser/jsx", "Expected `,` or `)` but found `}`"));
  } else if (legacy && kind === "negative") {
    diagnostics.push(diagnostic(text, "v-if", condition, "v-if directive requires an expression"));
  } else if (kind === "negative") {
    diagnostics.push(
      diagnostic(
        text,
        "native",
        nativeEvent,
        ".native modifier on v-on is deprecated and was removed in Vue 3",
      ),
    );
  } else if (kind === "boundary") {
    diagnostics.push(
      diagnostic(text, 'v-on:click="ok"', shorthand, "Prefer shorthand `@` over `v-on:`", [
        "Use shorthand syntax",
        '@click="ok"',
      ]),
    );
  } else if (kind === "malformed-edit") {
    diagnostics.push(
      diagnostic(text, 'v-if=""', condition, "v-if directive requires an expression"),
    );
  }
  const token = jsx ? ")" : "ok";
  const at = Buffer.byteLength(good.slice(0, good.lastIndexOf(jsx ? ") {}" : 'ok"')));
  const edit =
    kind === "malformed-edit"
      ? { start: at, end: at + token.length, newText: "" }
      : kind === "repair"
        ? { start: at, end: at, newText: token }
        : null;
  const expected = {
    filename,
    diagnostics,
    errorCount: diagnostics.filter((d) => d.severity === "error").length,
    warningCount: diagnostics.filter((d) => d.severity === "warning").length,
  };
  const options = {
    filename,
    vueVersion: legacy ? "2.7" : "3",
    enabledRules: jsx ? [deprecated] : [nativeEvent, shorthand, condition],
    includeFixes: true,
    helpLevel: "none",
  };
  const fixed =
    kind === "boundary"
      ? jsx
        ? script("beforeUnmount() {}")
        : markup('@click="ok"')
      : kind === "negative" && jsx
        ? good
        : null;
  return {
    id: (legacy ? "native-linter-vue27/" : "native-linter-vue3x/") + ext + "/" + kind,
    kind,
    text,
    options,
    edit,
    expected,
    fixed,
  };
}

export function patinaFixture() {
  return { registry: PATINA_RULES, examples: patinaExamples() };
}

export function patinaExamples() {
  return extensions.flatMap((ext) =>
    layouts.flatMap((layout) =>
      V1_CASES.flatMap((kind) => [
        example(ext, layout, kind, false),
        example(ext, layout, kind, true),
      ]),
    ),
  );
}

function apply(source: string, edit: Edit) {
  const bytes = Buffer.from(source);
  return Buffer.concat([
    bytes.subarray(0, edit.start),
    Buffer.from(edit.newText),
    bytes.subarray(edit.end),
  ]).toString("utf8");
}

type Example = ReturnType<typeof example>;
export function observePatina(lint: (source: string, options: Example["options"]) => unknown) {
  const fixtures = patinaExamples();
  return fixtures.map(({ id, kind, text, options, edit, expected, fixed }) => {
    const { filename } = options;
    if (edit) {
      const prior = fixtures.find(
        (row) =>
          row.options.filename === filename &&
          row.kind === (kind === "repair" ? "malformed-edit" : "positive"),
      )!;
      assert.equal(apply(prior.text, edit), text);
    }
    const report = lint(text, options);
    assert.deepEqual(report, expected, id + " " + filename);
    let repaired: { output: string; clean: typeof expected } | null = null;
    if (fixed !== null) {
      const actual = (report as typeof expected).diagnostics[0]!.fix!.edits[0]!;
      const output = apply(text, actual);
      assert.equal(output, fixed);
      const clean = lint(output, options);
      assert.deepEqual(clean, { filename, diagnostics: [], errorCount: 0, warningCount: 0 });
      repaired = { output, clean };
    }
    return { id, text, options, edit, report: report as typeof expected, repaired };
  });
}
export type PatinaRows = ReturnType<typeof observePatina>;

export function expectedPatinaRows(): PatinaRows {
  return patinaExamples().map(({ id, text, options, edit, expected: report, fixed }) => ({
    id,
    text,
    options,
    edit,
    report,
    repaired:
      fixed === null
        ? null
        : {
            output: fixed,
            clean: { filename: options.filename, diagnostics: [], errorCount: 0, warningCount: 0 },
          },
  }));
}

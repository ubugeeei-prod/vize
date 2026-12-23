import assert from "node:assert/strict";
import { V1_CASES, type V1Case } from "./support-matrix.ts";

/**
 * Authored documents for the language server. Every document sits in a
 * monorepo application that reads a referenced project through an alias, and
 * each case is replayed from a Unicode, a CRLF and a symlinked directory.
 *
 * The Vue mode always comes from the selector's Vue line. A line without an
 * entry here has no observations, so its selectors stay missing.
 */
export const LSP_VUE_LINES = {
  "2.7": { mode: "2.7", runtime: "vue-2.7", removedApis: false },
  "3.x": { mode: "3", runtime: "vue-3.x", removedApis: true },
} as const;
export type LspVueLine = keyof typeof LSP_VUE_LINES;

export const LSP_LANGUAGES = { vue: "vue", js: "javascript", ts: "typescript" } as const;
export type LspSourceKind = keyof typeof LSP_LANGUAGES;
export const LSP_LAYOUTS = ["unicode 雪🌸", "crlf", "symlink"] as const;

export type Position = { line: number; character: number };
export type Range = { start: Position; end: Position };
export type Diagnostic = {
  range: Range;
  severity: number;
  code?: string | number;
  codeDescription?: { href: string };
  source: string;
  message: string;
};
/** `anchor` occurs once in the document and contains the reported `token`. */
type Finding = { anchor: string; token: string; details: Omit<Diagnostic, "range"> };
export type LspStep = {
  text: string;
  edit: { range: Range; text: string } | null;
  diagnostics: Diagnostic[];
};

/** JavaScript strings index UTF-16 code units, the unit LSP positions use. */
export function positionAt(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)!.length };
}

export function offsetAt(text: string, { line, character }: Position): number {
  const lines = text.split("\n");
  assert.ok(line < lines.length && character <= lines[line]!.length, "position in the document");
  return lines.slice(0, line).reduce((sum, value) => sum + value.length + 1, 0) + character;
}

export function applyEdit(text: string, edit: { range: Range; text: string }): string {
  return (
    text.slice(0, offsetAt(text, edit.range.start)) +
    edit.text +
    text.slice(offsetAt(text, edit.range.end))
  );
}

/** The smallest incremental change between two texts, on whole code points. */
export function editBetween(before: string, after: string): { range: Range; text: string } {
  const left = Array.from(before);
  const right = Array.from(after);
  let head = 0;
  while (head < left.length && head < right.length && left[head] === right[head]) head++;
  let tail = 0;
  while (
    tail < left.length - head &&
    tail < right.length - head &&
    left[left.length - 1 - tail] === right[right.length - 1 - tail]
  )
    tail++;
  const start = left.slice(0, head).join("").length;
  const end = left.slice(0, left.length - tail).join("").length;
  return {
    range: { start: positionAt(before, start), end: positionAt(before, end) },
    text: right.slice(head, right.length - tail).join(""),
  };
}

const typeFinding = (
  anchor: string,
  token: string,
  code: number,
  message: string,
  severity = 1,
): Finding => ({
  anchor,
  token,
  details: { code, message, severity, source: "vize/types" },
});

type Variant = "clean" | "wrong" | "edge" | "half-typed" | "broken";
const INITIALIZERS: Record<Variant, string> = {
  clean: "label.length",
  wrong: "label.missing",
  edge: "label.𠮷野",
  "half-typed": "label.",
  broken: "",
};

/** What the checker reports on the initializer each variant leaves behind. */
function initializerFindings(variant: Variant): Finding[] {
  const absent = (name: string) =>
    typeFinding("label." + name, name, 2339, `Property '${name}' does not exist on type 'string'.`);
  return {
    clean: [],
    wrong: [absent("missing")],
    edge: [absent("𠮷野")],
    "half-typed": [typeFinding("label.;", ";", 1003, "Identifier expected.")],
    broken: [typeFinding("= ;", ";", 1109, "Expression expected.")],
  }[variant];
}

function script(kind: "js" | "ts", line: LspVueLine, variant: Variant) {
  const { removedApis } = LSP_VUE_LINES[line];
  // Vue 3 declares the renamed hook as deprecated; Vue 2.7 calls it.
  const hook = removedApis && variant !== "wrong" ? "unmounted" : "destroyed";
  const text = [
    "/* 雪🌸 */",
    'import { defineComponent } from "vue";',
    'import { label } from "@shared/label";',
    `/* 🌸 */ export const count${kind === "ts" ? ": number" : ""} = ${INITIALIZERS[variant]};`,
    `/* 🌸 */ export default defineComponent({ ${hook}() {}, render() { return null; } });`,
    "",
  ];
  const findings = initializerFindings(variant);
  if (removedApis && variant === "wrong")
    findings.push(typeFinding("destroyed", "destroyed", 6385, "'destroyed' is deprecated.", 4));
  if (variant === "broken")
    findings.push(
      typeFinding(
        "{ label }",
        "label",
        6133,
        "'label' is declared but its value is never read.",
        4,
      ),
    );
  return { text, findings };
}

function component(line: LspVueLine, variant: Variant) {
  const { removedApis } = LSP_VUE_LINES[line];
  // Vue 3 removed `.native`; Vue 2.7 needs it to reach the child's root element.
  const event = removedApis && variant !== "wrong" ? "@click" : "@click.native";
  const member = variant === "wrong" ? "nope" : "toFixed(1)";
  const text = [
    '<script setup lang="ts">',
    'import { label } from "@shared/label";',
    'import Leaf from "../Leaf.vue";',
    `/* 🌸 */ const count: number = ${INITIALIZERS[variant]};`,
    "const hit = () => count;",
    "</script>",
    "",
    "<template>",
    "  <!-- 雪🌸 -->",
    `  <Leaf title="雪🌸" ${event}="hit">{{ label }}{{ count.${member} }}</Leaf>`,
    "</template>",
    "",
  ];
  const findings = initializerFindings(variant);
  if (variant === "wrong") {
    findings.push(
      typeFinding("count.nope", "nope", 2339, "Property 'nope' does not exist on type 'number'."),
    );
    // Lint findings precede the checker's, whatever their position.
    if (removedApis)
      findings.unshift({
        anchor: "@click.native",
        token: "native",
        details: {
          code: "vue/no-deprecated-v-on-native-modifier",
          codeDescription: {
            href: "https://eslint.vuejs.org/rules/no-deprecated-v-on-native-modifier.html",
          },
          message:
            ".native modifier on v-on is deprecated and was removed in Vue 3\n\nHelp: Vue 3 removed the .native modifier: listeners that are not declared component events fall through to the root element automatically. Remove .native (e.g. @click.native -> @click).",
          severity: 1,
          source: "vize/lint",
        },
      });
  }
  return { text, findings };
}

function state(
  kind: LspSourceKind,
  line: LspVueLine,
  layout: (typeof LSP_LAYOUTS)[number],
  variant: Variant,
) {
  const { text: lines, findings } =
    kind === "vue" ? component(line, variant) : script(kind, line, variant);
  const text = lines.join(layout === "crlf" ? "\r\n" : "\n");
  const diagnostics = findings.map(({ anchor, token, details }): Diagnostic => {
    const at = text.indexOf(anchor);
    assert.ok(at >= 0 && text.indexOf(anchor, at + 1) < 0, `unique anchor ${anchor}`);
    const start = at + anchor.lastIndexOf(token);
    return {
      ...details,
      range: { start: positionAt(text, start), end: positionAt(text, start + token.length) },
    };
  });
  return { text, diagnostics };
}

/** The saved document first, then the unsaved edits typed over it. */
const SEQUENCES: Record<V1Case, Variant[]> = {
  positive: ["clean", "broken", "clean"],
  negative: ["wrong", "broken", "clean"],
  boundary: ["edge", "broken", "clean"],
  "malformed-edit": ["clean", "half-typed", "broken", "clean"],
  repair: ["broken", "clean", "half-typed", "clean"],
};

export function lspExample(
  kind: LspSourceKind,
  line: LspVueLine,
  layout: (typeof LSP_LAYOUTS)[number],
  kase: V1Case,
) {
  let previous: string | null = null;
  const steps = SEQUENCES[kase].map((variant): LspStep => {
    const { text, diagnostics } = state(kind, line, layout, variant);
    const edit = previous === null ? null : editBetween(previous, text);
    if (edit) assert.equal(applyEdit(previous!, edit), text);
    previous = text;
    return { text, edit, diagnostics };
  });
  return {
    vue: line,
    sourceKind: kind,
    case: kase,
    filename: `${layout}/Probe.${kind}`,
    languageId: LSP_LANGUAGES[kind],
    steps,
  };
}
export type LspExample = ReturnType<typeof lspExample>;

export function lspExamples(): LspExample[] {
  return (Object.keys(LSP_VUE_LINES) as LspVueLine[]).flatMap((line) =>
    (Object.keys(LSP_LANGUAGES) as LspSourceKind[]).flatMap((kind) =>
      V1_CASES.flatMap((kase) => LSP_LAYOUTS.map((layout) => lspExample(kind, line, layout, kase))),
    ),
  );
}

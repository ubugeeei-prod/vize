import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { V1Case } from "./support-matrix.ts";

export const VDOM_COMBINATION = "compiler-vdom-vue3/sfc-js";
export const VDOM_FIXTURE = "tests/fixtures/qualification/v1-vdom-five-case";
export const VDOM_SOURCE_KINDS = ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"] as const;
export type VdomSourceKind = (typeof VDOM_SOURCE_KINDS)[number];
export const COMPILER_BACKENDS = ["vdom", "vapor"] as const;
export type CompilerBackend = (typeof COMPILER_BACKENDS)[number];

export function compilerFiveCaseConfiguration(
  sourceKind: string = "sfc-js",
  backend: string = "vdom",
) {
  const kind = VDOM_SOURCE_KINDS.find((value) => value === sourceKind);
  assert.ok(kind, `unknown compiler source kind: ${sourceKind}`);
  const target = COMPILER_BACKENDS.find((value) => value === backend);
  assert.ok(target, `unknown compiler backend: ${backend}`);
  const vapor = target === "vapor";
  const fixture = vapor ? "tests/fixtures/qualification/v1-vapor-five-case" : VDOM_FIXTURE;
  return {
    sourceKind: kind,
    backend: target,
    vapor,
    vue: vapor ? ("3.6+-vapor" as const) : ("3.x" as const),
    combination: `${vapor ? "compiler-vapor-vue36" : "compiler-vdom-vue3"}/${kind}`,
    fixture: kind === "sfc-js" ? fixture : `${fixture}-${kind.slice(4)}`,
    fixtureSchema: `vize.v1-${target}-five-case-fixtures.v1`,
    observationSchema: `vize.v1-${target}-five-case-observations.v1`,
    receiptPrefix: `compiler-${target}-${kind}`,
    referenceExtension: kind === "sfc-ts" || kind === "sfc-tsx" ? "mts" : "mjs",
    jsx: kind === "sfc-jsx" || kind === "sfc-tsx",
    baselineVersion: vapor
      ? kind === "sfc-jsx" || kind === "sfc-tsx"
        ? "0.922.0"
        : "0.887.0"
      : kind === "sfc-jsx" || kind === "sfc-tsx"
        ? "0.886.0"
        : "0.885.0",
  };
}
export const VDOM_TOPOLOGIES = ["unicode-space", "crlf", "symlink"] as const;
export type VdomTopology = (typeof VDOM_TOPOLOGIES)[number];
export const VDOM_MODES = ["development", "production"] as const;
export type VdomMode = (typeof VDOM_MODES)[number];

export interface InputEdit {
  startUtf16: number;
  before: string;
  after: string;
}

export function editInput(source: string, edit: InputEdit): string {
  assert.equal(source.slice(edit.startUtf16, edit.startUtf16 + edit.before.length), edit.before);
  return (
    source.slice(0, edit.startUtf16) +
    edit.after +
    source.slice(edit.startUtf16 + edit.before.length)
  );
}

export function uniqueEdit(source: string, before: string, after: string): InputEdit {
  const startUtf16 = source.indexOf(before);
  assert.ok(startUtf16 >= 0, `missing edit anchor: ${before}`);
  assert.equal(source.indexOf(before, startUtf16 + 1), -1, `ambiguous edit anchor: ${before}`);
  return { startUtf16, before, after };
}

export function compilerFiveCaseInputs(
  root: string,
  topology: VdomTopology,
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
) {
  const configuration = compilerFiveCaseConfiguration(sourceKind, backend);
  const read = (name: string) => {
    const original = readFileSync(path.join(root, configuration.fixture, name), "utf8");
    assert.ok(!original.includes("\r"), "fixture sources use LF; CRLF is an explicit topology");
    return topology === "crlf" ? original.replaceAll("\n", "\r\n") : original;
  };
  const positive = read("positive.vue.txt");
  const negative = editInput(
    positive,
    configuration.vapor && configuration.jsx
      ? uniqueEdit(positive, "</span>", "</em>")
      : uniqueEdit(positive, "<button ", "<button v-else "),
  );
  const boundary = read("boundary.vue.txt");
  const expr = configuration.jsx && configuration.vapor ? "<span>{count.value}" : "{{ count }}";
  const bad = configuration.jsx && configuration.vapor ? "<span>{count.value + }" : "{{ count + }}";
  const malformedEdit = uniqueEdit(positive, expr, bad);
  const malformed = editInput(positive, malformedEdit);
  const repairEdit = uniqueEdit(malformed, bad, expr);
  assert.equal(editInput(malformed, repairEdit), positive);
  return { positive, negative, boundary, malformed, malformedEdit, repairEdit };
}

export function compilerFilename(topology: VdomTopology): string {
  return topology === "unicode-space" ? "unicode 雪🌸/Probe.vue" : `${topology}/Probe.vue`;
}

export function expectedCompilerFailure(kind: V1Case): boolean {
  return kind === "negative" || kind === "malformed-edit";
}

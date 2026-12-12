import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { V1Case } from "./support-matrix.ts";

export const VDOM_COMBINATION = "compiler-vdom-vue3/sfc-js";
export const VDOM_FIXTURE = "tests/fixtures/qualification/v1-vdom-five-case";
export const VDOM_SOURCE_KINDS = ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"] as const;
export type VdomSourceKind = (typeof VDOM_SOURCE_KINDS)[number];

export function compilerFiveCaseConfiguration(sourceKind: string = "sfc-js") {
  const kind = VDOM_SOURCE_KINDS.find((value) => value === sourceKind);
  assert.ok(kind, `unknown compiler source kind: ${sourceKind}`);
  return {
    sourceKind: kind,
    combination: `compiler-vdom-vue3/${kind}`,
    fixture: kind === "sfc-js" ? VDOM_FIXTURE : `${VDOM_FIXTURE}-${kind.slice(4)}`,
    receiptPrefix: `compiler-vdom-${kind}`,
    referenceExtension: kind === "sfc-ts" || kind === "sfc-tsx" ? "mts" : "mjs",
    jsx: kind === "sfc-jsx" || kind === "sfc-tsx",
    baselineVersion: kind === "sfc-jsx" || kind === "sfc-tsx" ? "0.886.0" : "0.885.0",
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
) {
  const configuration = compilerFiveCaseConfiguration(sourceKind);
  const read = (name: string) => {
    const original = readFileSync(path.join(root, configuration.fixture, name), "utf8");
    assert.ok(!original.includes("\r"), "fixture sources use LF; CRLF is an explicit topology");
    return topology === "crlf" ? original.replaceAll("\n", "\r\n") : original;
  };
  const positive = read("positive.vue.txt");
  const negative = editInput(positive, uniqueEdit(positive, "<button ", "<button v-else "));
  const boundary = read("boundary.vue.txt");
  const malformedEdit = uniqueEdit(positive, "{{ count }}", "{{ count + }}");
  const malformed = editInput(positive, malformedEdit);
  const repairEdit = uniqueEdit(malformed, "{{ count + }}", "{{ count }}");
  assert.equal(editInput(malformed, repairEdit), positive);
  return { positive, negative, boundary, malformed, malformedEdit, repairEdit };
}

export function compilerFilename(topology: VdomTopology): string {
  return topology === "unicode-space" ? "unicode 雪🌸/Probe.vue" : `${topology}/Probe.vue`;
}

export function expectedCompilerFailure(kind: V1Case): boolean {
  return kind === "negative" || kind === "malformed-edit";
}

import assert from "node:assert/strict";
import fs from "node:fs";
import type { ExportSurface } from "./public-slot-export-surface.ts";

/** Admit exactly the shared fallthrough key walk, with its source custody oracle present. */
export function withProvenExtraFallthroughKeysAdditionRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const name = "$ExtraFallthroughKeys";
  if (expected.exports.some((entry) => entry.name === name)) return actual;
  const addition = actual.exports.find((entry) => entry.name === name);
  if (!addition) return actual;
  const oracle = new URL("../extra-fallthrough-keys.test.ts", import.meta.url);
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  assert.deepEqual(addition, {
    name,
    type: true,
    value: false,
    namespace: false,
    declarations: [
      {
        kind: "TypeAliasDeclaration",
        parameters: [{ name: "C", constraint: null, default: null }],
        signatures: [],
      },
    ],
  });
  return { ...actual, exports: actual.exports.filter((entry) => entry.name !== name) };
}

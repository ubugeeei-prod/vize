import assert from "node:assert/strict";
import fs from "node:fs";
import type { ExportSurface } from "./public-slot-export-surface.ts";

// The full original #13689 public declaration default, without a forwarding rewrite.
const originalDefault =
  "NoInfer<C> extends {\n    readonly __vizeComponentMarker: true;\n    readonly __vizeComponentSelf?: { (): infer S; readonly raw: infer P };\n  }\n    ? $IsAny<S> extends true\n      ? $ExpandedComponentUsageProps<C>\n      : unknown extends P\n        ? $ExpandedComponentUsageProps<C>\n        : (<T>() => T extends S ? 1 : 2) extends <T>() => T extends C ? 1 : 2\n          ? P\n          : $ExpandedComponentUsageProps<C>\n    : $ExpandedComponentUsageProps<C>";

/** Only the new usage alias is an addition; all historical names remain exact. */
export function withProvenComponentUsageAdditionRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const name = "$ComponentUsageProps";
  const index = exports.findIndex((entry) => entry.name === name);
  if (expected.exports.some((entry) => entry.name === name) || index < 0)
    return { ...actual, exports };
  const oracle = new URL("../sdk-component-usage-layout.test.ts", import.meta.url);
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  assert.deepEqual(exports[index], {
    name,
    type: true,
    value: false,
    namespace: false,
    declarations: [
      {
        kind: "TypeAliasDeclaration",
        parameters: [
          { name: "C", constraint: null, default: null },
          { name: "__P", constraint: null, default: originalDefault },
        ],
        signatures: [],
      },
    ],
  });
  exports.splice(index, 1);
  return { ...actual, exports };
}

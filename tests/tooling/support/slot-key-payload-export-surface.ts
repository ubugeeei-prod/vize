import assert from "node:assert/strict";
import fs from "node:fs";
import type { ExportSurface } from "./public-slot-export-surface.ts";

/** Retain the old surface and explicitly expect the additive computed-key helper. */
export function withSlotKeyPayloadExpected(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const name = "$SlotPayloadForKey";
  if (
    expected.exports.some((entry) => entry.name === name) ||
    !actual.exports.some((entry) => entry.name === name)
  )
    return expected;
  const oracle = new URL("../content-mapper-slot-key-payload.test.ts", import.meta.url);
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  return {
    ...expected,
    exports: [
      ...expected.exports,
      {
        name,
        type: true,
        value: false,
        namespace: false,
        declarations: [
          {
            kind: "TypeAliasDeclaration",
            parameters: [
              { name: "S", constraint: null, default: null },
              { name: "N", constraint: null, default: null },
            ],
            signatures: [],
          },
        ],
      },
    ],
  };
}

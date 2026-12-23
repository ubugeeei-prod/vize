import assert from "node:assert/strict";
import fs from "node:fs";
import type { ExportSurface } from "./public-slot-export-surface.ts";

const additions = { $NativeSlotContract: ["C", "N"], $ResolvedVueType: ["T"] };

/** Admit exactly the two shared usage contracts, with their equivalence oracle present. */
export function withProvenSharedUsageContractsRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const oracle = fs.readFileSync(
    new URL("../canon-shared-usage-contracts-equivalence.test.ts", import.meta.url),
    "utf8",
  );
  let exports = actual.exports;
  for (const [name, parameters] of Object.entries(additions)) {
    if (expected.exports.some((entry) => entry.name === name)) continue;
    const addition = exports.find((entry) => entry.name === name);
    if (!addition) continue;
    assert.ok(oracle.includes(`line("${name}")`), `${name} has an equivalence oracle`);
    assert.deepEqual(addition, {
      name,
      type: true,
      value: false,
      namespace: false,
      declarations: [
        {
          kind: "TypeAliasDeclaration",
          parameters: parameters.map((parameter) => ({
            name: parameter,
            constraint: null,
            default: null,
          })),
          signatures: [],
        },
      ],
    });
    exports = exports.filter((entry) => entry.name !== name);
  }
  return { ...actual, exports };
}

/** The library component keeps its generic call signature until props are known. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Entry } from "./shared-usage-contracts-transition.ts";

const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/library-slot-inference-15194.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "1fce3881772b80e78b888e2c5180950ae73796da2aafc3e78d515563d0f4ea79",
);
export const slotInference = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  issue: number;
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(slotInference.schema, "vize.librarySlotInferenceSource.v1");
assert.equal(slotInference.issue, 15194);

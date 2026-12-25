import { recordedSource } from "../../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "../_helpers/tool-commands.ts";

type Identity = { sha256: string; bytes: number };
type Output = {
  path: string;
  before: Identity;
  after: Identity;
  edits: { before: string; after: string }[];
};

const receiptPath = "tests/_fixtures/tooling/declaration-fallthrough-key-witness.json";
const bytes = fs.readFileSync(recordedSource(receiptPath));
const sha256 = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
assert.equal(sha256(bytes), "c9ec3ae5918f4b2e03e0a4bb12e0efc40aedafdca635c16cad1692124bee7d0e");
const receipt = JSON.parse(bytes.toString("utf8")) as {
  schema: string;
  qualificationCredit: boolean;
  outputs: Output[];
};
assert.equal(receipt.schema, "vize.declaration-fallthrough-key-witness-successor.v1");
assert.equal(receipt.qualificationCredit, false);

/**
 * Restore/replay the shared fallthrough key witness in the declaration helpers
 * of a slot-reexport declaration snapshot, the newest declaration layer.
 * Snapshots without it pass through to the older transitions.
 */
export function fallthroughKeyWitnessOutputTransition(
  current: Buffer,
  direction: "forward" | "inverse",
): Buffer {
  const [from, to] =
    direction === "forward" ? (["before", "after"] as const) : (["after", "before"] as const);
  const output = receipt.outputs.find((entry) => sha256(current) === entry[from].sha256);
  if (!output) return current;
  assert.equal(current.byteLength, output[from].bytes);
  let text = current.toString("utf8");
  const edits = direction === "forward" ? output.edits : [...output.edits].reverse();
  for (const edit of edits) {
    assert.equal(text.split(edit[from]).length - 1, 1);
    text = text.replace(edit[from], () => edit[to]);
  }
  const changed = Buffer.from(text);
  assert.deepEqual({ sha256: sha256(changed), bytes: changed.byteLength }, output[to]);
  return changed;
}

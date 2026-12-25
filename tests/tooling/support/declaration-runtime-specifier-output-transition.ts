import { recordedSource } from "../../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "../_helpers/tool-commands.ts";

const receiptPath = "tests/_fixtures/tooling/declaration-runtime-specifier-14169.json";
const bytes = fs.readFileSync(recordedSource(receiptPath));
const sha256 = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
assert.equal(sha256(bytes), "7e5b346fc206d2024a90fef1ab06fea702fdd0280316e63462e6c6a8e9b31d4c");
const receipt = JSON.parse(bytes.toString("utf8"));
assert.equal(receipt.schema, "vize.declaration-runtime-specifier-successor.v1");
assert.equal(receipt.issue, 14169);
assert.equal(receipt.qualificationCredit, false);

/** Restore/replay the observed #14169 declaration entry before older whole-packet audits. */
export function runtimeSpecifierOutputTransition(
  current: Buffer,
  direction: "forward" | "inverse",
): Buffer {
  const [from, to] = direction === "forward" ? ["before", "after"] : ["after", "before"];
  const output = receipt.output;
  // Other declaration snapshots have no runtime-specifier successor. Their
  // complete identities remain authenticated by the older transition below us.
  if (sha256(current) !== output[from].sha256) return current;
  assert.equal(current.byteLength, output[from].bytes);
  const text = current.toString("utf8");
  assert.equal(text.split(output.edit[from]).length - 1, 1);
  assert.equal(text.split(output.edit[to]).length - 1, 0);
  const changed = Buffer.from(text.replace(output.edit[from], () => output.edit[to]));
  assert.deepEqual({ sha256: sha256(changed), bytes: changed.byteLength }, output[to]);
  return changed;
}

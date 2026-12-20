import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { readDisplayNameSnapshotSuccessor } from "./check-snapshot-display-names.ts";

const digests = {
  "compiler-macros": "cd583c1ffa94fe0913da3b28d98aa8badf94e5e45705567ba54d3e516d2fbdc7",
  "typecheck-errors": "34cff6201f21a8e099827b85bad05522e0246d458a09af2477a58146ea8923ac",
};
const publicSlots =
  "$slots: $PublicSlots<Slots extends infer S ? { [K in keyof S]: NonNullable<Required<S>[K]> extends NonNullable<import('vue').ComponentPublicInstance['$slots'][string]> ? Required<S>[K] : NonNullable<Required<S>[K]> extends (...args: infer P) => unknown ? (((...args: P & { readonly __vizeSlotCompatibility: never }) => ReturnType<NonNullable<import('vue').ComponentPublicInstance['$slots'][string]>>) & NonNullable<Required<S>[K]>) | Extract<Required<S>[K], null | undefined> : Required<S>[K] } : never>;";

// The two constructor signatures change together. Undoing exactly those two
// annotations must reproduce every byte of the authenticated display-name snapshot.
export function readPublicSlotSnapshotSuccessor<T extends Record<string, unknown>>(
  root: string,
  id: keyof typeof digests,
  previousReceipt: T,
): { snapshotName: string; receipt: T } {
  const previous = readDisplayNameSnapshotSuccessor(root, id, previousReceipt);
  const snapshotName = id + "-current-public-slots-check";
  const read = (name: string) =>
    readFileSync(path.join(root, "tests/snapshots/check/__snapshots__", name + ".snap"), "utf8");
  const current = read(snapshotName);
  const snapshotSha256 = createHash("sha256").update(current).digest("hex");
  assert.equal(snapshotSha256, digests[id]);
  const parts = current.split(publicSlots);
  assert.equal(parts.length, 3);
  assert.equal(parts.join("$slots: $PublicSlots<Slots>;"), read(previous.snapshotName));
  return { snapshotName, receipt: { ...previous.receipt, snapshotSha256 } };
}

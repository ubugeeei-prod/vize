import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";

import { forwardNativeSlotContractAliases } from "./native-slot-contract-alias-transition.ts";
import { forwardSharedNamespace } from "./shared-namespace-output-transition.ts";
import { forwardSharedUsageContracts } from "./shared-usage-contracts-output-transition.ts";

const bytes = fs.readFileSync(
  new URL("../_fixtures/ecosystem-current-packet-463bb/native-slot-names.json", import.meta.url),
);
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
assert.equal(sha256(bytes), "14e55036cbd33fdc81e07dfdd78361cb05d6fa70b3e477cbcba803e4b4de68d3");
const record = JSON.parse(bytes.toString("utf8")) as {
  schema: string;
  qualificationCredit: boolean;
  file: string;
  before: { bytes: number; sha256: string };
  after: { bytes: number; sha256: string };
  hunks: Array<{ before: string; after: string }>;
};
assert.equal(record.schema, "vize.ecosystem-native-slot-successor.v1");
assert.equal(record.qualificationCredit, false);
const identity = (source: string) => ({ bytes: Buffer.byteLength(source), sha256: sha256(source) });

/** Forward the complete recorded predecessor before the caller's cache import relocation. */
export function forwardEcosystemNativeSlots(file: string, source: string): string {
  if (file !== record.file) return source;
  assert.deepEqual(
    identity(source),
    record.before,
    "native-slot successor requires its whole predecessor",
  );
  let current = source;
  for (const hunk of record.hunks) {
    assert.equal(current.split(hunk.before).length, 2, "one exact native-slot hunk owner");
    current = current.replace(hunk.before, () => hunk.after);
  }
  assert.deepEqual(identity(current), record.after);
  return current;
}

/** The recorded native-slot successor, the per-usage alias, the shared contracts, then their import. */
export function forwardEcosystemSlotChecks(file: string, source: string): string {
  return forwardSharedNamespace(
    forwardSharedUsageContracts(
      forwardNativeSlotContractAliases(forwardEcosystemNativeSlots(file, source)),
    ),
  );
}

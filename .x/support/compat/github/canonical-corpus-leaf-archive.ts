import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  Boundary,
  CorpusIdentity,
  NativeObservation,
  NativeReceipt,
} from "./canonical-corpus-types.ts";

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const filename = (sha256: string) => `native-leaf-refusals-${sha256}.json`;

// Copy the already persisted first observation. No re-stat, regenerated
// metadata, retry or later successful observation can supply this archive.
export function archiveLeafRefusals(
  observation: string,
  directory: string,
  boundary: Boundary,
): string | undefined {
  if (!boundary.leafRefusals?.length) return;
  const bytes = readFileSync(join(observation, "physical.json"));
  verifyLeafRefusalObservation(boundary, JSON.parse(bytes.toString("utf8")));
  const sha256 = digest(bytes);
  const path = join(directory, filename(sha256));
  if (existsSync(path))
    assert.deepEqual(readFileSync(path), bytes, "Retained first leaf observation changed");
  else {
    const temporary = mkdtempSync(join(directory, ".native-leaf-refusals-"));
    const complete = join(temporary, "observation.json");
    try {
      writeFileSync(complete, bytes, { flag: "wx" });
      // A link publishes only the complete file and never replaces another
      // writer's archive. A failed write leaves no digest-named partial file.
      try {
        linkSync(complete, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        assert.deepEqual(readFileSync(path), bytes, "Retained first leaf observation changed");
      }
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }
  return sha256;
}

export function validateLeafRefusalArchive(directory: string, receipt: NativeReceipt): void {
  if (!receipt.boundary?.leafRefusals?.length) {
    assert.equal(receipt.leafEvidenceSha256, undefined, "Leaf archive lacks a witnessed refusal");
    return;
  }
  assert.match(
    receipt.leafEvidenceSha256 ?? "",
    /^[0-9a-f]{64}$/u,
    "Missing first leaf observation digest",
  );
  const bytes = readFileSync(join(directory, filename(receipt.leafEvidenceSha256!)));
  assert.equal(
    digest(bytes),
    receipt.leafEvidenceSha256,
    "Archived first leaf observation bytes changed",
  );
  verifyLeafRefusalObservation(receipt.boundary, JSON.parse(bytes.toString("utf8")));
}

export function requireLeafRefusalIdentity(identity: CorpusIdentity, receipt: NativeReceipt): void {
  if (!receipt.boundary?.leafRefusals?.length) return;
  assert.match(
    receipt.leafEvidenceSha256 ?? "",
    /^[0-9a-f]{64}$/u,
    "Missing first leaf observation digest",
  );
  assert.equal(
    identity.nativeWalk?.leafEvidenceSha256,
    receipt.leafEvidenceSha256,
    "First leaf observation lacks an independently sealed native identity",
  );
}

// Independently compare boundary evidence with both original raw sequences.
// A self-declared leaf flag cannot replace the census, failed stat or bytes.
export function verifyLeafRefusalObservation(boundary: Boundary, raw: NativeObservation): void {
  assert(
    Array.isArray(raw.physical) && Array.isArray(raw.metadata),
    "Missing first physical leaf observation",
  );
  const physical = new Map(raw.physical.map((row) => [row.path, row]));
  const metadata = new Map(raw.metadata.map((row) => [row.path, row]));
  assert.equal(physical.size, raw.physical.length, "Duplicate first physical census paths");
  assert.equal(metadata.size, raw.metadata.length, "Duplicate first metadata paths");
  assert.deepEqual(raw.rejected, boundary.rejected, "First observation refusal vector changed");
  assert.equal(
    raw.successfulFollows + 1,
    boundary.firstRejected,
    "First observation successful prefix changed",
  );
  assert.deepEqual(
    raw.metadata.filter(
      (row) =>
        row.leafRefusal && row.followed !== undefined && row.followed + 1 < boundary.firstRejected,
    ),
    boundary.leafRefusals,
    "First observation leaf proof order or census changed",
  );
  for (const observed of boundary.leafRefusals ?? []) {
    assert.deepEqual(
      metadata.get(observed.path),
      observed,
      "Boundary leaf differs from the first failed stat row",
    );
    assert(observed.leafRefusal, "Missing first whole-byte leaf proof");
    assert.deepEqual(
      physical.get(observed.leafRefusal.physical.path),
      observed.leafRefusal.physical,
      "Leaf proof differs from the first physical census",
    );
  }
}

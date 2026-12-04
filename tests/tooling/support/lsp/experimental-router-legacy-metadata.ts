/** One independently observed public metadata gap, kept separate from the lazy-return fix. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
type Entry = { file: string; sha256: string };
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export function legacyRouterMetadataPredecessor(custody: string, entry: Entry, bytes: Buffer) {
  if (entry.file !== "explicit.invalid.public-0.838.0-original-input.virtual.ts.txt")
    return { entry, bytes };
  const raw = fs.readFileSync(path.join(custody, "legacy-metadata-public-0.838.0.json"));
  assert.equal(sha(raw), "fac5c009b2569a91460e71119c1f8b68e6f329678c67da8087b8d3bf99520a55");
  const record = JSON.parse(raw.toString());
  assert.equal(record.schema, "vize.experimental-router-legacy-metadata.v1");
  assert.equal(record.qualificationCredit, false);
  assert.equal(record.publicVersion, "0.838.0");
  assert.equal(entry.file, record.current.file);
  assert.equal(entry.sha256, record.current.sha256);
  assert.equal(bytes.length, record.current.bytes);
  assert.equal(sha(bytes), record.current.sha256);
  assert.equal(bytes.toString(), record.publicPacket.generated);
  const previous = fs.readFileSync(path.join(custody, record.previous.file));
  assert.equal(previous.length, record.previous.bytes);
  assert.equal(sha(previous), record.previous.sha256);
  assert.equal(previous.toString().split(record.hunk.before).length, 2);
  assert.equal(
    previous.toString().replace(record.hunk.before, () => record.hunk.after),
    bytes.toString(),
  );
  return { entry: { file: record.previous.file, sha256: record.previous.sha256 }, bytes: previous };
}

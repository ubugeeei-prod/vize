/** Authenticate the file-named component types while retaining every older router image. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { beforeComponentDisplayNames } from "../../../_helpers/component-display-names-transition.ts";

type Entry = { file: string; sha256: string; bytes?: number };
const RECEIPT_SHA256 = "8165c7d659cc707e13e3039b19e99a0e7a0a4d5fe5a45bc68ef3a3a30fe51bc4";
const custodyRoot = path.join(
  import.meta.dirname,
  "../../../_fixtures/differential/lsp/experimental-router-params-10518",
);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function receipt(custody: string) {
  const raw = fs.readFileSync(path.join(custody, "component-display-names.json"));
  assert.equal(sha(raw), RECEIPT_SHA256);
  const record = JSON.parse(raw.toString());
  assert.equal(record.schema, "vize.experimental-router-component-display-names.v1");
  assert.equal(record.qualificationCredit, false);
  return record;
}
function read(custody: string, entry: Entry): Buffer {
  const bytes = fs.readFileSync(path.join(custody, entry.file));
  assert.equal(bytes.length, entry.bytes);
  assert.equal(sha(bytes), entry.sha256);
  return bytes;
}

/** The older image of a display-name successor; every other image is returned as is. */
export function componentDisplayNamesPredecessor(custody: string, entry: Entry, bytes: Buffer) {
  if (!entry.file.includes(".component-display-names.")) return { entry, bytes };
  const row = receipt(custody).entries.find(
    (row: { current: Entry }) => row.current.file === entry.file,
  );
  assert.ok(row);
  assert.equal(entry.sha256, row.current.sha256);
  assert.deepEqual(bytes, read(custody, row.current));
  const previous = read(custody, row.previous);
  assert.equal(beforeComponentDisplayNames(bytes.toString()), previous.toString());
  return { entry: { file: row.previous.file, sha256: row.previous.sha256 }, bytes: previous };
}

/** The expected packet the older layers pinned for `variant`. */
export function componentDisplayNamesExpectedPredecessor(custody: string, variant: string): Buffer {
  const packet = receipt(custody).expectedPackets.find(
    (packet: { current: Entry }) => packet.current.file === `${variant}.expected.json`,
  );
  assert.ok(packet);
  read(custody, packet.current);
  return read(custody, packet.previous);
}

/** The recorded successor of a complete older image. */
export function applyComponentDisplayNames(previous: Buffer): Buffer {
  const row = receipt(custodyRoot).entries.find((row: { previous: Entry }) =>
    previous.equals(read(custodyRoot, row.previous)),
  );
  assert.ok(row, "only a recorded older image has a display-name successor");
  return read(custodyRoot, row.current);
}

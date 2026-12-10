/** Authenticate a TSX-helper successor while retaining every older router image. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  componentDisplayNamesExpectedPredecessor,
  componentDisplayNamesPredecessor,
} from "./experimental-router-component-display-names.ts";
import { applyTsxPropValues } from "../../../../tools/support/compat/content-mapper/tsx-prop-values-transition.ts";
export { applyTsxPropValues };

type Entry = { file: string; sha256: string; bytes?: number };
const RECEIPT_SHA256 = "6875d8c205b7cd0b0242b46d287b5313fbaf877fdb5d245586f0b2be78a4c6dc";
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function receipt(custody: string) {
  const raw = fs.readFileSync(path.join(custody, "tsx-prop-values-14166.json"));
  assert.equal(sha(raw), RECEIPT_SHA256);
  const record = JSON.parse(raw.toString());
  assert.equal(record.schema, "vize.experimental-router-tsx-prop-values.v1");
  assert.equal(record.sourceIssue, 14166);
  assert.equal(record.qualificationCredit, false);
  return record;
}
function read(custody: string, entry: Entry): Buffer {
  const bytes = fs.readFileSync(path.join(custody, entry.file));
  assert.equal(bytes.length, entry.bytes);
  assert.equal(sha(bytes), entry.sha256);
  return bytes;
}
export function tsxPropValuesPredecessor(custody: string, entry: Entry, bytes: Buffer) {
  // The display-name layer followed this one; peel it first.
  ({ entry, bytes } = componentDisplayNamesPredecessor(custody, entry, bytes));
  if (!entry.file.includes(".tsx-prop-values-14166.")) return { entry, bytes };
  const row = receipt(custody).entries.find(
    (row: { current: Entry }) => row.current.file === entry.file,
  );
  assert.ok(row);
  assert.equal(entry.sha256, row.current.sha256);
  assert.deepEqual(bytes, read(custody, row.current));
  const previous = read(custody, row.previous);
  assert.deepEqual(applyTsxPropValues(previous), bytes);
  return { entry: { file: row.previous.file, sha256: row.previous.sha256 }, bytes: previous };
}
export function tsxPropValuesExpectedPredecessor(custody: string, variant: string): Buffer {
  const packet = receipt(custody).expectedPackets.find(
    (packet: { current: Entry }) => packet.current.file === `${variant}.expected.json`,
  );
  assert.ok(packet);
  // The display-name layer moved the live packet on; it retains this one.
  const current = componentDisplayNamesExpectedPredecessor(custody, variant);
  assert.equal(current.length, packet.current.bytes);
  assert.equal(sha(current), packet.current.sha256);
  return read(custody, packet.previous);
}

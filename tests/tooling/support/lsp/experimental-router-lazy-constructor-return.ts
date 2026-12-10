/** Authenticate the finite constructor-return successor before older router layers. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { addLazyConstructorReturn } from "../../../_helpers/lazy-constructor-return-output-transition.ts";
import { tsxPropValuesExpectedPredecessor } from "./experimental-router-tsx-prop-values-14166.ts";

type Entry = { file: string; sha256: string };
const RECEIPT_SHA256 = "f3a73d52597c778b4d0b5106e22e112329e7fcbb461d374a44016fd8ceb3fa8c";
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export function lazyConstructorReturnPredecessor(custody: string, entry: Entry, bytes: Buffer) {
  if (!entry.file.includes(".lazy-constructor-return.")) return { entry, bytes };
  const raw = fs.readFileSync(path.join(custody, "lazy-constructor-return.json"));
  assert.equal(sha(raw), RECEIPT_SHA256);
  const receipt = JSON.parse(raw.toString());
  assert.equal(receipt.schema, "vize.experimental-router-lazy-constructor-return.v1");
  assert.equal(receipt.sourceIssue, 14325);
  assert.equal(receipt.qualificationCredit, false);
  const row = receipt.entries.find((row: { current: Entry }) => row.current.file === entry.file);
  assert.ok(row);
  assert.equal(entry.sha256, row.current.sha256);
  assert.equal(bytes.length, row.current.bytes);
  assert.equal(sha(bytes), row.current.sha256);
  const previous = fs.readFileSync(path.join(custody, row.previous.file));
  assert.equal(previous.length, row.previous.bytes);
  assert.equal(sha(previous), row.previous.sha256);
  assert.deepEqual(Buffer.from(addLazyConstructorReturn(previous.toString())), bytes);
  return { entry: { file: row.previous.file, sha256: row.previous.sha256 }, bytes: previous };
}

export function lazyConstructorReturnExpectedPredecessor(custody: string, variant: string): Buffer {
  const raw = fs.readFileSync(path.join(custody, "lazy-constructor-return.json"));
  assert.equal(sha(raw), RECEIPT_SHA256);
  const receipt = JSON.parse(raw.toString());
  const packet = receipt.expectedPackets.find(
    (packet: { current: Entry }) => packet.current.file === `${variant}.expected.json`,
  );
  assert.ok(packet);
  for (const entry of [packet.previous, packet.current]) {
    const bytes =
      entry === packet.current
        ? tsxPropValuesExpectedPredecessor(custody, variant)
        : fs.readFileSync(path.join(custody, entry.file));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(sha(bytes), entry.sha256);
  }
  return fs.readFileSync(path.join(custody, packet.previous.file));
}

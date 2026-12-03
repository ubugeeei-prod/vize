/** A separate source successor; every earlier router packet stays byte-exact. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { addReadonlyPublicProps } from "../../../_helpers/public-instance-props-output-transition.ts";

type Entry = { file: string; sha256: string };
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export function applyPublicInstanceProps(previous: Buffer): Buffer {
  return Buffer.from(addReadonlyPublicProps(previous.toString("utf8")));
}

export function publicInstancePropsPredecessor(custody: string, entry: Entry, bytes: Buffer) {
  if (!entry.file.includes(".public-instance-props.")) return { entry, bytes };
  const raw = fs.readFileSync(path.join(custody, "public-instance-props.json"));
  assert.equal(sha(raw), "6d3bc872b7fa0c780de23bb7a95d35b017941b1dbec68e30bcf3fdaee98fbeb7");
  const receipt = JSON.parse(raw.toString());
  assert.equal(receipt.schema, "vize.experimental-router-public-instance-props.v1");
  assert.equal(receipt.pullRequest, 14332);
  assert.equal(receipt.qualificationCredit, false);
  const row = receipt.entries.find((row: { current: Entry }) => row.current.file === entry.file);
  assert.ok(row);
  assert.equal(entry.sha256, row.current.sha256);
  assert.equal(bytes.length, row.current.bytes);
  assert.equal(sha(bytes), row.current.sha256);
  const previous = fs.readFileSync(path.join(custody, row.previous.file));
  assert.equal(previous.length, row.previous.bytes);
  assert.equal(sha(previous), row.previous.sha256);
  assert.deepEqual(applyPublicInstanceProps(previous), bytes);
  return { entry: { file: row.previous.file, sha256: row.previous.sha256 }, bytes: previous };
}

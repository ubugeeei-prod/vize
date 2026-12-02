import assert from "node:assert/strict";
import test from "node:test";
import { formatterPacket } from "./formatter-packet.ts";

const files = ["a.vue", "b.vue", "c.vue"];
const packet = (records: string, ordered = false) =>
  formatterPacket({
    stdout: Buffer.alloc(0),
    stderr: Buffer.from(
      `Found 3 file(s)\n${records}\nChecked 3 file(s)\n  2 file(s) would be reformatted\n  1 file(s) already formatted\n`,
    ),
    status: 1,
    signal: null,
    error: null,
    files,
    changed: ["a.vue", "b.vue"],
    mode: "check",
    ordered,
  });
test("known atomic records may reorder, with complete summary and duplicate custody", () => {
  assert.equal(packet("Would reformat: b.vue\nWould reformat: a.vue\n").records.length, 2);
  assert.doesNotThrow(() => packet("Would reformat: a.vue\nWould reformat: b.vue\n", true));
});
test("ordered streams reject record permutation", () => {
  assert.throws(() => packet("Would reformat: b.vue\nWould reformat: a.vue\n", true), /ordered/);
});
for (const records of [
  "Would reformat: a.vue\nWould reformat: a.vue\n",
  "Would reformat: a.vue\n  multiline diagnostic\nWould reformat: b.vue\n",
  "Would reformat: a.vue\nError formatting b.vue: error\n",
  "Would reformat: a.vue\nWould reformat: outside.vue\n",
])
  test(`malformed/duplicate/foreign record rejected: ${JSON.stringify(records)}`, () => {
    assert.throws(() => packet(records));
  });

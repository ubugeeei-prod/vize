import assert from "node:assert/strict";
import { test } from "node:test";
import { callgrindInstructions } from "./script-binding-instruction-study.ts";

void test("instruction admission requires one positive integral Ir-only summary", () => {
  assert.equal(callgrindInstructions("version: 1\nevents: Ir\nsummary: 123456789\n"), 123456789);
  for (const profile of [
    "",
    "events: Ir\nsummary: 0\n",
    "events: Ir Dr\nsummary: 12 3\n",
    "events: Ir\nsummary: 12\nsummary: 12\n",
    "events: Ir\nsummary: 9007199254740992\n",
  ]) {
    assert.throws(() => callgrindInstructions(profile));
  }
});

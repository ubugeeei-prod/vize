import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  captureRetainedSlotPolicyContract,
  retainedSlotPolicyInputs,
} from "./support/jsx-component-reference-contract.ts";

test("whole classic functions and property sequences retain the original complete traces", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/retained-slot-values-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "713ae3f233bb872d4feaca0bd3e8951c90018c69ed21bc7aaed7cc3d9e9263bf",
  );
  assert.deepEqual(
    retainedSlotPolicyInputs.map((input) => input.id),
    [
      "classic-default-function-retains-arguments-and-array-return",
      "sole-object-retains-default-getter",
      "inline-object-getter-overrides-unread-lazy-default",
    ],
  );
  const frozen: unknown = JSON.parse(bytes.toString("utf8"));
  assert.deepEqual(await captureRetainedSlotPolicyContract(), frozen);
});

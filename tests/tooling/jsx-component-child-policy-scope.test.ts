import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  additionalComponentPolicies,
  captureAdditionalComponentPolicyContract,
} from "./support/jsx-component-child-policy-scope.ts";

test("module scope, array-policy exceptions and original map calls retain complete independent reference packets", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/component-child-policy-scope-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "92b54d792762dc0f946a81e5dc9322122a24fcbdc92dfccbcc94282cb21d480c",
  );
  assert.deepEqual(
    additionalComponentPolicies.map((input) => input.id),
    [
      "callback-object-shadow-cannot-capture-module-slot-helper",
      "module-object-binding-controls-original-slot-helper",
      "bound-keepalive-identifier-uses-array-children",
      "member-keepalive-call-is-eager-array-child-without-slot-probe",
      "member-fragment-number-identifier-uses-array-children",
      "fragment-prefix-with-suffix-remains-component-slot-probe",
      "array-policy-function-child-retains-authored-default-function",
      "array-policy-object-child-retains-authored-slots-object",
      "array-policy-external-slots-expression-is-unused",
      "sole-authored-map-retains-species-this-arguments-and-once-order",
      "comments-do-not-split-sole-authored-call-policy",
    ],
  );
  const frozen: unknown = JSON.parse(bytes.toString("utf8"));
  const replayed = await captureAdditionalComponentPolicyContract();
  assert.equal(replayed.cases.length, 11);
  for (const row of replayed.cases) {
    assert.equal(row.expected.production.length, 4);
    assert.equal(row.expected.development.length, 4);
  }
  assert.deepEqual(replayed, frozen);
});

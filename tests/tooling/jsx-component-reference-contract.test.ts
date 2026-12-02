import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  captureComponentReferenceContract,
  captureComponentChildPolicyContract,
  componentChildPolicyInputs,
  componentReferenceInputs,
} from "./support/jsx-component-reference-contract.ts";

test("component values retain their complete pinned Babel development and production traces", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/component-reference-value-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "3e4aa4909da11811564e3f8dc344a9d1de0f2ef90f9e34e42147ab8b629dbb21",
  );
  assert.deepEqual(
    componentReferenceInputs.map((input) => input.id),
    [
      "bound-registered-string",
      "member-registered-string",
      "bound-unregistered-string",
      "bound-null",
      "bound-false",
      "bound-empty-string",
      "bound-undefined",
      "bound-zero",
      "bound-function-authored-is",
      "bound-object-authored-is",
      "member-function-authored-is",
    ],
  );
  const frozen: unknown = JSON.parse(bytes.toString("utf8"));
  assert.deepEqual(await captureComponentReferenceContract(), frozen);
});

test("opaque slot values and lazy default regions retain distinct pinned evaluation rules", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/component-child-policy-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "5f2be60fa18262d494f9cbc578e3cd0470f326351db4ef22c63effafc356f28a",
  );
  assert.deepEqual(
    componentChildPolicyInputs.map((input) => input.id),
    [
      "call-expression-function-slots",
      "call-expression-object-slots",
      "identifier-function-slots",
      "identifier-object-slots",
      "identifier-default-retains-later-binding-read",
      "sequence-expression-lazy-default",
      "member-expression-lazy-default",
    ],
  );
  const frozen: unknown = JSON.parse(bytes.toString("utf8"));
  assert.deepEqual(await captureComponentChildPolicyContract(), frozen);
});

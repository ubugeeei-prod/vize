import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  captureResolvedAssetReference,
  resolvedAssetInputs,
} from "./support/jsx-resolved-asset-reference.ts";
test("asset resolution and runtime Fragment retain complete original scope and warning traces", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/resolved-asset-runtime-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "e8c77b318c5d4adff25dd81d70db1a83c50b486c08a7d9e1db6bb0d08faef971",
  );
  assert.deepEqual(
    resolvedAssetInputs.map((input) => input.id),
    [
      "registered-asset-slots",
      "unregistered-asset-slots",
      "unbound-keepalive-is-an-asset-with-array-children",
      "unbound-fragment-is-a-runtime-value",
      "asset-resolution-stays-in-each-callback-invocation",
      "callback-bindings-do-not-capture-runtime-imports",
      "escaped-bindings-retain-values-and-cannot-capture-imports",
      "fragment-imports-cannot-capture-unresolved-typeof-references",
    ],
  );
  const frozen: unknown = JSON.parse(bytes.toString("utf8"));
  assert.deepEqual(await captureResolvedAssetReference(), frozen);
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  captureSsrCalleeReference,
  ssrCalleeInputs,
} from "./support/ssr-component-callee-contract.ts";

test("SSR direct values, exact framework selection and slot fallback retain independent original traces", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/ssr-component-callee-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "2a621796e4b6cd85450a770875240ceb9ae502f576f6edb87cf0f0476ad5d69a",
  );
  assert.deepEqual(
    ssrCalleeInputs.map(({ id }) => id),
    [
      "direct-function",
      "direct-registered-string",
      "framework-second-binding",
      "direct-in-vnode-slot-fallback",
    ],
  );
  assert.deepEqual(await captureSsrCalleeReference(), JSON.parse(bytes.toString("utf8")));
});

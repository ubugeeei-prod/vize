import assert from "node:assert/strict";
import { test } from "node:test";

import { admitFirstHost, firstHostCapabilities } from "../src/native-config.ts";

void test("the supported native fixture can mount", () => {
  assert.deepEqual(admitFirstHost("counter"), { compatible: true, mismatches: [] });
});

void test("unsupported rendering refuses with the capability consumed by the host diagnostic", () => {
  assert.deepEqual(admitFirstHost("unsupported-capability"), {
    compatible: false,
    mismatches: [{ code: "missing-capability", capability: "native.images" }],
  });
});

void test("a refused scenario cannot change later admissions or the supported capabilities", () => {
  const before = [...firstHostCapabilities];
  const refusal = admitFirstHost("unsupported-capability");
  refusal.mismatches.length = 0;
  assert.equal(admitFirstHost("unsupported-capability").compatible, false);
  assert.equal(admitFirstHost("counter").compatible, true);
  assert.deepEqual(firstHostCapabilities, before);
});

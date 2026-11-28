import assert from "node:assert/strict";
import test from "node:test";
import { validateClaim } from "./preflight.ts";

test("accepted data requires the complete, correctly bound pre-timer proof", () => {
  const hash = "a".repeat(64),
    design = "b".repeat(64);
  const recordHashes = { packet: hash, counter: hash, binding: hash };
  const claim = {
    schema: "vize.oxlint.balanced-preflight.v1",
    planSha256: hash,
    designSha256: design,
    fullNativeInputGuard: true,
    expectedNativeFilenamesSha256: hash,
    functionalProcessSha256: hash,
    functionalPacketsSha256: hash,
    recordIds: ["preflight-A", "preflight-B"],
    records: { A: recordHashes, B: recordHashes },
    report: { complete: "packet" },
    passed: true,
  };
  assert.equal(validateClaim(claim, hash, design), claim);
  for (const changed of [
    { ...claim, passed: false },
    { ...claim, fullNativeInputGuard: false },
    { ...claim, schema: "other" },
    { ...claim, planSha256: design },
    { ...claim, designSha256: hash },
    { ...claim, recordIds: ["preflight-A"] },
    { ...claim, functionalProcessSha256: undefined },
    { ...claim, expectedNativeFilenamesSha256: "wrong" },
    { ...claim, report: undefined },
  ])
    assert.throws(() => validateClaim(changed, hash, design));
  for (const key of Object.keys(claim)) {
    const partial = { ...claim } as Record<string, unknown>;
    delete partial[key];
    assert.throws(() => validateClaim(partial, hash, design));
  }
});

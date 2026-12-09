import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadLspManifest } from "../differential/lsp-manifest.ts";
import { sourceSessionUnsupportedLegacy } from "../differential/lsp-source-sessions.ts";
import {
  NESTED_POLICY_UNIT_ID,
  NESTED_POLICY_UNIT_SESSION,
  NESTED_POLICY_UNIT_REASON,
  validateNestedPolicySourceUnit,
} from "../differential/lsp-nested-tsconfig-policy.ts";
import type { FixtureData } from "../differential/lsp-types.ts";

const root = fileURLToPath(new URL("../_fixtures/differential/lsp/", import.meta.url));
const directory = path.join(root, "nested-tsconfig-policy-14635");
const data = JSON.parse(fs.readFileSync(path.join(directory, "case.json"), "utf8")) as FixtureData;
const reports: unknown = JSON.parse(
  fs.readFileSync(path.join(directory, "reports.expected.json"), "utf8"),
);
const files = () =>
  new Map(
    data.files!.map((file) => [
      file.runtimePath,
      fs.readFileSync(path.join(directory, file.source)),
    ]),
  );

test("nested tsconfig source unit retains all authored inputs and complete process reports", () => {
  validateNestedPolicySourceUnit(data, files(), reports);
  const loaded = loadLspManifest(path.join(root, "manifest.json"));
  const fixture = loaded.cases.find((fixture) => fixture.id === NESTED_POLICY_UNIT_ID);
  assert.ok(fixture);
  assert.deepEqual(fixture.requests, []);
  assert.deepEqual(fixture.data.sourceSession, NESTED_POLICY_UNIT_SESSION);
  assert.deepEqual(sourceSessionUnsupportedLegacy(NESTED_POLICY_UNIT_SESSION), {
    state: "unsupported",
    verdict: "unsupported-source-unit",
    comparator: "source-inspected-unit",
    reason: NESTED_POLICY_UNIT_REASON,
  });
});

test("nested tsconfig source unit refuses missing, altered and additional authored sources", () => {
  for (const name of files().keys()) {
    const missing = files();
    missing.delete(name);
    assert.throws(() => validateNestedPolicySourceUnit(data, missing, reports));
    const changed = files();
    changed.set(name, Buffer.from("{}\n"));
    assert.throws(() => validateNestedPolicySourceUnit(data, changed, reports));
  }
  const additional = files();
  additional.set("unowned.json", Buffer.from("{}\n"));
  assert.throws(() => validateNestedPolicySourceUnit(data, additional, reports));
});

test("nested tsconfig source unit refuses truncated reports and fabricated adapter credit", () => {
  assert.throws(() => validateNestedPolicySourceUnit(data, files(), []));
  for (const [key, value] of Object.entries({
    executor: "foreign.rs",
    test: "foreign::test",
    sourceVariants: 1,
    plannedClientRpcCount: 1,
    capturedSessions: 1,
    nativeParityChecked: 1,
    qualified: true,
  })) {
    const changed = structuredClone(data);
    Object.assign(changed.sourceSession!, { [key]: value });
    assert.throws(() => validateNestedPolicySourceUnit(changed, files(), reports));
  }
  const changed = structuredClone(data);
  changed.provenance.witness!.sha256 = "0".repeat(64);
  assert.throws(() => validateNestedPolicySourceUnit(changed, files(), reports));
});

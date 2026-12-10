import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { FixtureData } from "./lsp-types.ts";

export const NESTED_PACKAGE_POLICY_ID = "lsp/regression/nested-package-policy";
export const NESTED_PACKAGE_POLICY_REASON =
  "The dedicated Rust CLI/editor process test executes this multi-file package policy reproduction; the generic single-document adapter supplies no requests, native parity or capture credit.";
export const NESTED_PACKAGE_POLICY_SESSION = {
  kind: "reported-nested-package-policy-source-unit-v1",
  state: "source-inspected",
  executor: "crates/vize/tests/project_config_cli/nested_lsp/package_policy.rs",
  test: "project_config_cli::nested_lsp::package_policy::nested_package_preserves_complete_cli_and_editor_lint_reports",
  sourceVariants: 2,
  plannedClientRpcCount: 0,
  nativeParityChecked: 0,
  capturedSessions: 0,
  qualified: false,
} as const;
export type NestedPackagePolicySourceUnit = typeof NESTED_PACKAGE_POLICY_SESSION;
const pinnedFiles = [
  {
    source: "package.json.txt",
    runtimePath: "package.json",
    sha256: "609158e6c5fbc237939fa3ddf7faab80ab690bdc0c8d584414a885130103c4e8",
  },
  {
    source: "vite.config.ts.txt",
    runtimePath: "vite.config.ts",
    sha256: "4dfac6a9887471e99030e795d1d0d36a7bbbaacf5b91bbe57ea03a306a44a500",
  },
  {
    source: "packages/pkg/package.json.txt",
    runtimePath: "packages/pkg/package.json",
    sha256: "10fb64718c51a8213c4e04769a0c0184fd80b70a2e566fd9c50d007b92a5fb9b",
  },
  {
    source: "packages/pkg/src/components/Probe.test.vue.txt",
    runtimePath: "packages/pkg/src/components/Probe.test.vue",
    sha256: "acc43dd168ab619a55bc1ef7fc708c685a2e2eed9474d6bf4e27261fafbb1c75",
  },
  {
    source: "packages/pkg/src/components/probe_control.vue.txt",
    runtimePath: "packages/pkg/src/components/probe_control.vue",
    sha256: "acc43dd168ab619a55bc1ef7fc708c685a2e2eed9474d6bf4e27261fafbb1c75",
  },
];
const expectedReference = {
  source: "reports.expected.json",
  sha256: "4366724b9e0527070e120ed9c4d4514afb8fba0eb449596960f53a6b80a07edf",
};
const witness = {
  path: "crates/vize/tests/project_config_cli/nested_lsp/package_policy.rs",
  sha256: "7f4ccf0fb89182e4acc1cef3d8982463426d4284b6a2c96cfbb9a1454ae66505",
};
const CASING = "vue/component-file-name-casing";

export function validateNestedPackagePolicySourceUnit(
  data: FixtureData,
  files: ReadonlyMap<string, Buffer>,
  reports: unknown,
): void {
  assert.deepEqual(
    Object.keys(data).sort(),
    [
      "version",
      "id",
      "provenance",
      "documentVersion",
      "openDocument",
      "initializationOptions",
      "files",
      "entry",
      "expected",
      "method",
      "sourceSession",
    ].sort(),
  );
  assert.equal(data.version, 1);
  assert.equal(data.id, NESTED_PACKAGE_POLICY_ID);
  assert.deepEqual(data.provenance, {
    fixCommit: "584ba9ecaeffa5508d3b58ffea21a9a60a2be36b",
    witness,
  });
  assert.equal(data.documentVersion, 1);
  assert.equal(data.openDocument, false);
  assert.deepEqual(data.initializationOptions, { editor: true, lint: true, typecheck: false });
  assert.equal(data.entry, "packages/pkg/src/components/Probe.test.vue");
  assert.equal(data.method, "source-session/reported-nested-package-policy-unit");
  assert.deepEqual(data.sourceSession, NESTED_PACKAGE_POLICY_SESSION);
  assert.deepEqual(data.files, pinnedFiles);
  assert.deepEqual(data.expected, expectedReference);
  assert.deepEqual(
    [...files.keys()],
    pinnedFiles.map((file) => file.runtimePath),
  );
  for (const file of pinnedFiles) {
    const bytes = files.get(file.runtimePath);
    assert.ok(bytes);
    assert.equal(sha256(bytes), file.sha256);
  }
  assert.equal(
    sha256(Buffer.from(JSON.stringify(reports, null, 2) + "\n")),
    expectedReference.sha256,
  );
  // The executor itself is pinned: it must still compare the complete reports.
  readPinnedArtifact(fileURLToPath(new URL("../../", import.meta.url)), witness);
  assert.ok(Array.isArray(reports));
  assert.deepEqual(
    reports.map((row) => row.nestedPackage),
    [true, false],
  );
  assert.deepEqual(reports[0].cli, reports[1].cli);
  assert.deepEqual(reports[0].lspDiagnostics, reports[1].lspDiagnostics);
  // The root entry override silences the test file; the control keeps the rule.
  assert.deepEqual(
    reports[0].cli.map((file: { messages: { ruleId: string }[] }) =>
      file.messages.map((message) => message.ruleId),
    ),
    [[], [CASING]],
  );
  assert.deepEqual(
    reports[0].lspDiagnostics.map((diagnostics: { code: string }[]) =>
      diagnostics.map((diagnostic) => diagnostic.code),
    ),
    [[], [CASING]],
  );
}

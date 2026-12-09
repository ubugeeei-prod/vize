import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { FixtureData } from "./lsp-types.ts";

export const NESTED_POLICY_UNIT_ID = "lsp/regression/nested-tsconfig-policy-14635";
export const NESTED_POLICY_UNIT_REASON =
  "The dedicated Rust CLI/editor process test executes this multi-file policy reproduction; the generic single-document adapter supplies no requests, native parity or capture credit.";
export const NESTED_POLICY_UNIT_SESSION = {
  kind: "reported-nested-tsconfig-policy-source-unit-v1",
  state: "source-inspected",
  executor: "crates/vize/tests/project_config_cli/nested_lsp/tsconfig_policy.rs",
  test: "project_config_cli::nested_lsp::tsconfig_policy::nested_tsconfig_preserves_complete_cli_and_editor_lint_reports",
  sourceVariants: 2,
  plannedClientRpcCount: 0,
  nativeParityChecked: 0,
  capturedSessions: 0,
  qualified: false,
} as const;
export type NestedPolicySourceUnit = typeof NESTED_POLICY_UNIT_SESSION;
const pinnedFiles = [
  {
    source: "tsconfig.json.txt",
    runtimePath: "tsconfig.json",
    sha256: "73dce63e9c962f5ea05146f97d84b62433681083fd4b033d0c0b21f466c0045c",
  },
  {
    source: "vite.config.ts.txt",
    runtimePath: "vite.config.ts",
    sha256: "5c909cf9de71c22fd07e4ae50d232375453878941b39e4cce5c7e9299116da4e",
  },
  {
    source: "packages/app/tsconfig.json.txt",
    runtimePath: "packages/app/tsconfig.json",
    sha256: "3eaece88abf7eca5d2cdefe21b1dc8e64bfffb808ffdc8b2fd5e3570eea033cc",
  },
  {
    source: "packages/app/src/Widget.vue.txt",
    runtimePath: "packages/app/src/Widget.vue",
    sha256: "87839e8f0f6def0c2a4e39c1fc069a6e4a9f5b09bb4730e8f7ea205e8db8c422",
  },
];
const expectedReference = {
  source: "reports.expected.json",
  sha256: "653db56b313c319a7b19948a5224b20a5bc97d33fb8a35612f46d78d7b6f51db",
};
const witness = {
  path: "crates/vize/tests/project_config_cli/nested_lsp/tsconfig_policy.rs",
  sha256: "8e560e9b6813ab8f92e95be270149c957f845abdc058834bef3b674868bec63b",
};

export function validateNestedPolicySourceUnit(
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
  assert.equal(data.id, NESTED_POLICY_UNIT_ID);
  assert.deepEqual(data.provenance, {
    fixCommit: "328fd0e619ff1855263ee5c44a02f818eb4ccf32",
    witness,
  });
  assert.equal(data.documentVersion, 1);
  assert.equal(data.openDocument, false);
  assert.deepEqual(data.initializationOptions, { editor: true, lint: true, typecheck: false });
  assert.equal(data.entry, "packages/app/src/Widget.vue");
  assert.equal(data.method, "source-session/reported-nested-tsconfig-policy-unit");
  assert.deepEqual(data.sourceSession, NESTED_POLICY_UNIT_SESSION);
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
    reports.map((row) => row.nestedTsconfig),
    [true, false],
  );
  assert.deepEqual(reports[0].cli, reports[1].cli);
  assert.deepEqual(reports[0].lspDiagnostics, reports[1].lspDiagnostics);
  assert.deepEqual(
    reports[0].lspDiagnostics.map((diagnostic: { code: string }) => diagnostic.code),
    ["vue/multi-word-component-names", "vue/require-scoped-style", "css/no-hardcoded-values"],
  );
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { planPrChecks, prCheckOutputs } from "../../tools/support/compat/github/plan-pr-checks.ts";

// An oracle-only edit still gets the mandatory compiler baseline; that baseline
// cannot supply or replace the actual LSP or Vue runtime observations.
const cargoMetadata = {
  workspace_root: "/repo",
  workspace_members: ["vize_relief"],
  packages: [
    {
      id: "vize_relief",
      name: "vize_relief",
      manifest_path: "/repo/crates/vize_relief/Cargo.toml",
      dependencies: [],
    },
  ],
};
const plan = (paths: string[], labels: string[] = []) =>
  planPrChecks({ paths, labels, eventName: "pull_request", workspace: [], cargoMetadata });

test("ordinary and hotfix PRs execute affected native oracles without a future merge queue", () => {
  for (const [path, lanes] of [
    ["tests/tooling/lsp-hover-type-backed.test.ts", ["lsp"]],
    [
      "tests/tooling/native-original-for-value-sfc-dom-reference.test.ts",
      ["setup", "selected-template"],
    ],
  ] as const) {
    for (const labels of [[], ["hotfix"], ["full-ci"]]) {
      const selected = plan([path], labels);
      const outputs = prCheckOutputs(selected);
      assert.equal(selected.native.run, true, `${path}: ${labels.join(",")}`);
      assert.deepEqual(selected.native.matrix.lane, lanes, `${path}: ${labels.join(",")}`);
      assert.deepEqual(JSON.parse(outputs["native-runtime-matrix"]), { lane: lanes });
      assert.equal(outputs.rust, "true");
      assert.deepEqual(selected.rust.packages, ["vize_relief"]);
      assert.equal(outputs.heavy, String(labels.includes("full-ci")));
    }
  }
});

test("unknown predecessors and shared native inputs retain all eight real runtime lanes", () => {
  const lanes = [
    "canon",
    "lsp",
    "ssr",
    "scoped-css",
    "setup",
    "vapor",
    "attributes",
    "selected-template",
  ];
  for (const paths of [[], ["Cargo.lock"], [".github/workflows/check.yml"]])
    for (const labels of [[], ["hotfix"], ["full-ci"]]) {
      const selected = plan(paths, labels);
      assert.equal(selected.native.run, true);
      assert.deepEqual(selected.native.matrix.lane, lanes);
    }
});

test("unrelated prose and reporting tests keep the compiler baseline without adding runtime work", () => {
  for (const path of ["docs/project/sre.md", "tests/tooling/ci-cost.test.ts"])
    for (const labels of [[], ["hotfix"], ["full-ci"]]) {
      const selected = plan([path], labels);
      assert.equal(selected.native.run, false);
      assert.deepEqual(selected.native.matrix, { lane: ["none"] });
      assert.deepEqual(selected.rust.packages, ["vize_relief"]);
    }
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { generatedBody } from "../../tools/support/ci/generated-header.ts";
import {
  priorRegisteredWorkflow,
  workflowPredecessor,
} from "../../tools/support/ci/workflow-program-history.ts";
import transitions from "../../tools/support/ci/workflow-program-history.json" with { type: "json" };

const root = fileURLToPath(new URL("../../", import.meta.url));
const owner = "06-native-smoke";
const current = readFileSync(join(root, ".github/workflows/06-native-smoke.yml"));
const read = (file: string) => readFileSync(join(root, file));
const step =
  "      - name: Test CLI materialization identities\n" +
  "        if: github.event_name == 'workflow_dispatch' && inputs.host_only && inputs.target == 'darwin-arm64'\n" +
  "        run: cargo test --locked --profile ci -p vize_canon --lib cli_materialization_tests\n";
const build = "      - name: Build CLI\n        run: cargo build --profile ci -p vize\n";

void test("the canonical additive identity tests retain both frozen workflow authorities", () => {
  const previous = Buffer.from(generatedBody(current).toString("utf8").replace(step, ""));
  const original = workflowPredecessor(owner, previous, read);
  assert.deepEqual(workflowPredecessor(owner, current, read), original);
  assert.deepEqual(priorRegisteredWorkflow(owner, current, read), original);
  assert.deepEqual(priorRegisteredWorkflow(owner, previous, read), original);
  assert.deepEqual(workflowPredecessor(owner, original, read), original);
});

const mutations: Array<[string, (source: string) => string]> = [
  ["duplicate tests", (source) => source.replace(step, step + step)],
  ["relocated tests", (source) => source.replace(step, "").replace(build, build + step)],
  ["weakened selector", (source) => source.replace(step, step.replace("inputs.host_only", "true"))],
  [
    "wrong test filter",
    (source) => source.replace("--lib cli_materialization_tests", "--lib nonexistent_tests"),
  ],
  ["unlocked tests", (source) => source.replace("cargo test --locked", "cargo test")],
  [
    "wrong profile",
    (source) =>
      source.replace("cargo test --locked --profile ci", "cargo test --locked --profile dev"),
  ],
  [
    "ignored test failures",
    (source) => source.replace(step, step + "        continue-on-error: true\n"),
  ],
  [
    "missing token law",
    (source) =>
      source.replace("run: node --test tests/tooling/native-build-token.test.ts", "run: true"),
  ],
  ["removed CLI build", (source) => source.replace(build, "")],
  ["changed host", (source) => source.replace("blacksmith-12vcpu-macos-15", "macos-latest")],
  [
    "changed artifact failure policy",
    (source) => source.replace("if-no-files-found: error", "if-no-files-found: warn"),
  ],
  [
    "changed artifact retention",
    (source) => source.replace("retention-days: 14", "retention-days: 13"),
  ],
  [
    "unrelated workflow field",
    (source) => source.replace("timeout-minutes: 30", "timeout-minutes: 31"),
  ],
];

for (const [name, mutate] of mutations)
  void test("materialization workflow history refuses " + name, () => {
    const altered = Buffer.from(mutate(current.toString("utf8")));
    assert.notDeepEqual(altered, current);
    assert.throws(() => workflowPredecessor(owner, altered, read), { code: "ERR_ASSERTION" });
    // Callers that own an older validator must receive the unknown bytes intact.
    assert.deepEqual(priorRegisteredWorkflow(owner, altered, read), altered);
  });

void test("new workflow admission still authenticates every executable and historical archive", () => {
  for (const target of [
    ...transitions[owner].programs,
    `tests/_fixtures/tooling/named-workflow-programs/${owner}.yml.gz`,
  ]) {
    const changed = (file: string) =>
      file === target ? Buffer.concat([read(file), Buffer.from("\nchanged\n")]) : read(file);
    const missing = (file: string) => (file === target ? null : read(file));
    assert.throws(() => workflowPredecessor(owner, current, changed));
    assert.throws(() => workflowPredecessor(owner, current, missing));
  }
});

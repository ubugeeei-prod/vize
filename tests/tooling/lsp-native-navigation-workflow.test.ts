import { requireResultOutputs } from "./support/composed-report-contract.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";
import { RUST_SOURCE_LANES, readRepoFile } from "./support/github-workflows.ts";
import { differentialMatrix } from "../../.x/support/compat/github/rust-differential-lanes.ts";

const action = "./.github/actions/test-native-navigation";

test("native Program and Vue whole responses share the same actual feature validation recipe", () => {
  const recipe = parse(
    readAutomationPrograms(".github", "actions", "test-native-navigation", "action.yml"),
  );
  assert.equal(recipe.runs.using, "composite");
  assert.equal(recipe.runs.steps.length, 1);
  const step = recipe.runs.steps[0];
  assert.equal(step.shell, "bash");
  assert.notEqual(step["continue-on-error"], true);
  assert.equal(step.if, undefined);
  assert.deepEqual(step.run.trim().split("\n"), [
    "cargo test --locked -p vize_language_server --test file_rename_declarations -- --nocapture",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --test file_rename_declarations -- --nocapture",
    "cargo test --locked -p vize_language_server --lib server::state::project_contexts::lock_order_tests::linked_admission:: -- --nocapture",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::state::project_contexts::lock_order_tests::linked_admission:: -- --nocapture",
    "cargo test --locked -p vize_language_server --lib source_project::navigation::linked_tests:: -- --nocapture",
    "cargo test --locked -p vize_language_server --lib server::linked_editing:: -- --nocapture",
    "cargo test --locked -p vize_language_server --lib server::state::native_names:: -- --nocapture",
    "cargo test --locked -p vize_language_server --no-default-features --features retained-program --lib server::linked_editing:: -- --nocapture",
    "cargo test --locked -p vize_language_server --no-default-features --features retained-program --lib source_project::navigation::linked_tests:: -- --nocapture",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::linked_editing:: -- --nocapture",
    "cargo clippy --locked -p vize_language_server --all-targets -- -D warnings",
    "cargo clippy --locked -p vize_language_server --no-default-features --features retained-program --all-targets -- -D warnings",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --lib source_project:: -- --nocapture",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::native_navigation:: -- --nocapture",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::project_contexts:: -- --nocapture",
    "cargo test --locked -p vize_language_server --features experimental-source-navigation --lib module_link -- --nocapture",
    "cargo test --locked -p vize_language_server --no-default-features --features experimental-source-navigation --lib module_link -- --nocapture",
    "cargo check --locked -p vize_language_server --no-default-features --features experimental-source-navigation",
    "cargo clippy --locked -p vize_language_server --features experimental-source-navigation --all-targets -- -D warnings",
  ]);
  const full = parse(
    readRepoFile(".github", "actions", "test-rust-workspace-differential", "action.yml"),
  );
  const callers = full.runs.steps.filter(
    (candidate: { uses?: string }) => candidate.uses === action,
  );
  assert.equal(callers.length, 1);
  assert.equal(callers[0].env.VIZE_TEST_REQUIRE_TSGO, "1");
  assert.equal(callers[0].if, undefined);
  assert.notEqual(callers[0]["continue-on-error"], true);
});

test("affected Maestro source builds require real native feature tests before required Rust aggregation", () => {
  const workflow = parse(readAutomationPrograms(".github", "workflows", "pr-rust-checks.yml"));
  const build = workflow.jobs["pr-rust-build"];
  assert.equal(build.if, "${{ inputs.run-rust }}");
  assert.equal(build.strategy.matrix.lane, RUST_SOURCE_LANES);
  assert.ok(
    RUST_SOURCE_LANES.includes(
      "github.event_name == 'pull_request' && contains(fromJSON(inputs.rust-plan).packages, 'vize_language_server') && ',\"navigation\"'",
    ),
  );
  const callers = build.steps.filter((candidate: { uses?: string }) => candidate.uses === action);
  assert.equal(callers.length, 1);
  assert.equal(callers[0].if, "${{ matrix.lane == 'navigation' }}");
  assert.notEqual(callers[0]["continue-on-error"], true);
  assert.notEqual(build["continue-on-error"], true);
  requireResultOutputs(workflow, "rust-source");
});

test("affected merge candidates require the same native navigation recipe in the differential lane", () => {
  const lanes = (packages: string[]) =>
    differentialMatrix(packages).include.map(({ lane }) => lane);
  assert.ok(lanes(["vize_language_server"]).includes("navigation"));
  assert.equal(lanes(["vize_compiler_ssr"]).includes("navigation"), false);
  const workflow = parse(readAutomationPrograms(".github", "workflows", "pr-rust-checks.yml"));
  const merge = workflow.jobs["merge-rust-differential"];
  assert.equal(merge.if, "${{ github.event_name == 'merge_group' && inputs.run-rust }}");
  assert.equal(merge.with["rust-plan"], "${{ inputs.rust-plan }}");
  requireResultOutputs(workflow, "rust-source");
  const differential = parse(
    readAutomationPrograms(".github", "workflows", "pr-rust-differential.yml"),
  );
  const job = differential.jobs.differential;
  assert.equal(job.if, "${{ github.event_name == 'merge_group' && inputs.run-rust }}");
  assert.equal(job.strategy["fail-fast"], false);
  assert.equal(job.strategy.matrix, "${{ fromJSON(inputs.rust-plan).differentialMatrix }}");
  assert.equal(job.env.VIZE_TEST_REQUIRE_TSGO, "1");
  const callers = job.steps.filter((candidate: { uses?: string }) => candidate.uses === action);
  assert.equal(callers.length, 1);
  assert.equal(callers[0].if, "${{ matrix.lane == 'navigation' }}");
  assert.notEqual(callers[0]["continue-on-error"], true);
  assert.notEqual(job["continue-on-error"], true);
});

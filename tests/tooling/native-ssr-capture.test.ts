import { requireSourceJobResult } from "./support/composed-report-contract.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { planNativeRuntime } from "../../.x/support/compat/github/plan-native-runtime.ts";
import { nativeSsrCaptureRequired } from "../../.x/support/compat/github/native-ssr-capture.ts";
import { directChildHistoricalSuccessor } from "./support/native-ssr-direct-child-successor.ts";

void test("the original whole SSR archives permit only the named nested-refusal successor", () => {
  const original = JSON.parse(
    fs.readFileSync(
      new URL("../../compiler/sfc/tests/fixtures/native-setup-ssr-output.json", import.meta.url),
      "utf8",
    ),
  );
  for (const packet of [original.capture, original.runtime]) {
    const before = structuredClone(packet);
    const successor = directChildHistoricalSuccessor(packet);
    assert.equal(successor.refusals.length, 19);
    assert.deepEqual({ ...successor, refusals: packet.refusals }, before);
    assert.deepEqual(packet, before);
    const unknown = structuredClone(packet);
    unknown.refusals[15].diagnostics.push({ unknown: true });
    assert.throws(() => directChildHistoricalSuccessor(unknown));
    const reordered = structuredClone(packet);
    [reordered.refusals[14], reordered.refusals[15]] = [
      reordered.refusals[15],
      reordered.refusals[14],
    ];
    assert.throws(() => directChildHistoricalSuccessor(reordered));
  }
});

void test("authentic SSR source dependencies require an affected PR capture", () => {
  for (const path of [
    "compiler/sfc/src/native_ssr.rs",
    "compiler/sfc/src/native_ssr_setup.rs",
    "compiler/sfc/src/native_ssr/output.rs",
    "compiler/sfc/src/lib.rs",
    "compiler/sfc/tests/native_scriptless_ssr.rs",
    "compiler/sfc/tests/native_scriptless_setup_ssr.rs",
    "compiler/sfc/tests/native_setup_ssr/rows.rs",
    "compiler/sfc/tests/native_setup_ssr/refusals.rs",
    "compiler/sfc/tests/native_setup_ssr/direct_child.rs",
    "compiler/sfc/tests/native_setup_ssr/nested_custody.rs",
    "compiler/sfc/tests/fixtures/native_sfc_setup_ssr_sources.json",
    "compiler/sfc/tests/fixtures/native-setup-ssr-output.json",
    "compiler/sfc/tests/fixtures/native-setup-ssr-direct-child-sources.json",
    "compiler/sfc/tests/fixtures/native-setup-ssr-direct-child-output.json",
    "compiler/sfc/tests/fixtures/native-setup-ssr-vue-3.5.35.json",
    "compiler/sfc/tests/fixtures/native-sfc-ssr-vue-3.5.35.json",
    "compiler/sfc/tests/fixtures/native-scriptless-ssr-output.json",
    "compiler/sfc/tests/fixtures/native-scriptless-ssr-output-v2.json",
    "compiler/sfc/tests/native_scriptless_ssr/class_successor.rs",
    "shared/lib/src/markup/tags.rs",
    "next/l1/src/container/vue/descriptor.rs",
    "next/l1/src/markup/htmlish/view.rs",
    "next/l1/src/markup/htmlish/event/record.rs",
    "next/l1_to_l2/src/native_file.rs",
    "next/l1_to_l2/src/native_file/selected/walk.rs",
    "next/l1_to_l2/src/native_file/selected_setup.rs",
    "next/l1_to_l2/src/native_file/selected_setup/tests/accepted.rs",
    "next/l2/src/lang/js/file/native/header.rs",
    "next/l2/src/lang/js/handler/native.rs",
    "next/l3/src/decision/build.rs",
    "next/l3/tests/native_setup_ssr.rs",
    "next/l3/tests/native_ssr_receipt.rs",
    "next/l3/src/decision/ssr/build.rs",
    "next/emitter/src/targets/ssr/write.rs",
    "next/emitter/src/targets/static_class.rs",
    "next/emitter/src/targets.rs",
    "next/emitter/src/write/source_map.rs",
    "next/emitter/src/module.rs",
    "next/emitter/src/module/imports.rs",
    "next/emitter/src/module/setup.rs",
    "next/emitter/src/module/setup/segments.rs",
    "next/emitter/src/module/scope.rs",
    "next/emitter/src/expr.rs",
    "next/emitter/src/expr/resolved.rs",
    "next/emitter/src/expr/vue.rs",
    "tests/tooling/native-sfc-scriptless-ssr-reference.test.ts",
    "tests/tooling/native-sfc-setup-ssr-reference.test.ts",
    "tests/tooling/native-sfc-setup-ssr-direct-child-reference.test.ts",
    "compiler/jsx/src/ssr.rs",
    "compiler/jsx/src/lower/v_slots.rs",
    "compiler/template/ssr/src/l4/emit/component.rs",
    "compiler/jsx/tests/ssr.rs",
    "compiler/jsx/tests/falsy_and.rs",
    ".x/upstream/forks/oxc_parser/src/lib.rs",
    "tests/tooling/support/jsx-falsy-and-runtime.mjs",
    "tests/tooling/jsx-runtime-slots-ssr.test.ts",
    "tests/tooling/l4-native-ssr-reference.test.ts",
    "tests/tooling/native-ssr-static-class-reference.test.ts",
    "tests/tooling/l4-selected-ssr-reference.test.ts",
    "tests/tooling/support/native-sfc-ssr-reference.ts",
    "tests/tooling/support/native-sfc-setup-ssr-reference.ts",
    "tests/tooling/support/native-sfc-setup-ssr-loader.ts",
    "tests/tooling/support/native-ssr-direct-child-successor.ts",
    ".github/actions/test-native-ssr/action.yml",
    ".github/workflows/pr-source-checks.yml",
    ".github/workflows/check.yml",
    ".x/support/compat/github/native-ssr-capture.mjs",
    ".x/support/compat/github/native-ssr-capture.ts",
    "pnpm-lock.yaml",
    "Cargo.lock",
  ])
    assert.equal(nativeSsrCaptureRequired([path]), true, path);
});

void test("prose, generated ledgers and independent target consumers do not grant SSR capture inputs", () => {
  for (const path of [
    "docs/next/decisions/2026-10-04-native-scriptless-ssr-sfc.md",
    "docs/next/plan/croquis-consumption/vize_compiler_sfc.md",
    "docs/next/plan/storage-inventory.tsv",
    "compiler/sfc/src/native_vapor.rs",
    "compiler/sfc/src/native_selected.rs",
    "compiler/sfc/src/native/setup.rs",
    "next/l1/src/css.rs",
    "next/emitter/src/targets/vapor/write.rs",
    "next/emitter/src/targets/dom/output.rs",
    "README.md",
    ".x/support/compat/github/native-ssr-capture.tsx",
    ".x/support/compat/github/native-ssr-capture.ts/child",
    ".x/support/compat/github/native-ssr-capture.mjs.bak",
    ".x/support/compat/github/plan-tooling-tests.ts",
  ])
    assert.equal(nativeSsrCaptureRequired([path]), false, path);
  assert.equal(nativeSsrCaptureRequired([]), false);
  assert.equal(nativeSsrCaptureRequired(["README.md", "compiler/sfc/src/native_ssr.rs"]), true);
});

void test("the native runtime matrix requires SSR for affected sources and broad qualification", () => {
  const workflow = parse(
    fs.readFileSync(
      new URL("../../.github/workflows/pr-source-checks.yml", import.meta.url),
      "utf8",
    ),
  );
  const action = readAutomationPrograms(
    new URL("../../.github/actions/test-native-ssr/action.yml", import.meta.url),
    "utf8",
  );
  const worker = workflow.jobs["pr-native-runtime"];
  assert.equal(worker.needs, "pr-source-plan");
  assert.equal(worker.strategy["fail-fast"], false);
  assert.equal(
    worker.strategy.matrix,
    "${{ fromJSON(needs.pr-source-plan.outputs.native-runtime-matrix) }}",
  );
  const hooks = worker.steps.filter(
    (step: { uses?: string }) => step.uses === "./.github/actions/test-native-ssr",
  );
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].if, "${{ matrix.lane == 'ssr' }}");
  assert.notEqual(hooks[0]["continue-on-error"], true);
  requireSourceJobResult(workflow, "pr-native-runtime");
  assert.ok(planNativeRuntime([]).matrix.lane.includes("ssr"));
  assert.ok(planNativeRuntime(["compiler/sfc/src/native_ssr.rs"]).matrix.lane.includes("ssr"));
  assert.ok(planNativeRuntime(["next/l1/src/css.rs"]).matrix.lane.includes("ssr"));
  assert.equal(planNativeRuntime(["docs/unrelated.md"]).matrix.lane.includes("ssr"), false);
  assert(action.includes('VIZE_L4_SSR_REQUIRE_NATIVE: "1"'));
  assert(action.includes("VIZE_JSX_SLOTS_SSR_CAPTURE:"));
  assert(action.includes("VIZE_JSX_VAPOR_SLOTS_SSR_CAPTURE:"));
  const native = parse(action).runs.steps.find((step: { id?: string }) => step.id === "native-ssr");
  assert.notEqual(
    native.env.VIZE_JSX_VAPOR_SLOTS_SSR_CAPTURE,
    native.env.VIZE_JSX_SLOTS_SSR_CAPTURE,
    "each native entrypoint owns its capture path",
  );
  assert(action.includes("-p vize_compiler_jsx --test ssr -- --nocapture"));
  assert(action.includes("tests/tooling/jsx-runtime-slots-ssr.test.ts"));
  assert(action.includes("jsx-runtime-slots-ssr.json.runtime.json"));
  assert(action.includes("jsx-vapor-runtime-slots-ssr.json.runtime.json"));
  assert(action.includes("--test native_scriptless_ssr -- --nocapture"));
  assert(action.includes("--test native_scriptless_setup_ssr -- --nocapture"));
  assert(action.includes("vp node --test tests/tooling/native-sfc-setup-ssr-reference.test.ts"));
  assert(action.includes("native-setup-ssr-modules.json.positive.json"));
  assert(action.includes("native-setup-ssr-runtime.json"));
  assert(action.includes("native-sfc-setup-ssr-direct-child-reference.test.ts"));
  assert(action.includes("native-setup-ssr-modules.json.direct-child.json"));
  assert(action.includes("native-setup-ssr-runtime.json.direct-child.json"));
  assert(
    action.includes("native-sfc-ssr-modules.json") &&
      action.includes("native-sfc-ssr-runtime.json"),
  );
});

void test("NativeSSR retains complete value-sensitive JSX modules and runtime outcomes", () => {
  const action = parse(
    readAutomationPrograms(".github/actions/test-native-ssr/action.yml", "utf8"),
  );
  const native = action.runs.steps.find((step: { id?: string }) => step.id === "native-ssr");
  assert.equal(
    native.env.VIZE_JSX_VALUE_CAPTURE,
    "${{ runner.temp }}/jsx-value-sensitive-modules.json",
  );
  assert.equal(
    native.env.VIZE_JSX_FALSY_RECEIPT,
    "${{ runner.temp }}/jsx-value-sensitive-runtime.json",
  );
  assert(
    native.run
      .split("\n")
      .includes(
        "cargo test --locked --profile ci -p vize_compiler_jsx --test falsy_and actual_values_updates_and_hydration_match_jsx_child_semantics -- --exact --nocapture",
      ),
  );
  const upload = action.runs.steps.find((step: { uses?: string; name?: string }) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  for (const capture of [native.env.VIZE_JSX_VALUE_CAPTURE, native.env.VIZE_JSX_FALSY_RECEIPT])
    assert(upload.with.path.split("\n").includes(capture));
  assert.equal(upload.if, "${{ always() && steps.native-ssr.outcome != 'skipped' }}");
});

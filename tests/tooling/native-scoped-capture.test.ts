import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeScopedCaptureRequired } from "../../.x/support/compat/github/native-scoped-capture.ts";
import { nativeSsrCaptureRequired } from "../../.x/support/compat/github/native-ssr-capture.ts";
import { planNativeRuntime } from "../../.x/support/compat/github/plan-native-runtime.ts";
import { assertNativeRuntimeHook } from "./support/native-runtime-workflow.ts";

void test("every new original scoped dependency selects both source proofs even without ordinary tooling files", () => {
  for (const path of [
    "next/l1/src/css.rs",
    "next/l1/src/css/empty.rs",
    "next/l1/src/css/parser.rs",
    "next/l1_to_l2/src/native_file/selected_scoped.rs",
    "next/l1_to_l2/src/dialect/vue3/native_file/selected_scoped.rs",
    "next/emitter/src/module/scope.rs",
    "compiler/sfc/src/native.rs",
    "compiler/sfc/src/native/styles/scoped.rs",
    "compiler/sfc/src/native/scope.rs",
    "compiler/sfc/src/native_scoped_ssr.rs",
    "compiler/sfc/tests/native_scoped_ssr.rs",
    "compiler/sfc/tests/fixtures/native-scoped-ssr-vue-3.5.35.json",
    "tests/tooling/native-sfc-scoped-ssr-reference.test.ts",
    "tests/tooling/support/native-scoped-ssr-maps.ts",
    "tests/tooling/support/native-scoped-ssr-browser.ts",
    ".github/actions/test-native-scoped-css/action.yml",
    ".x/support/compat/github/native-scoped-capture.mjs",
    ".x/support/compat/github/native-scoped-capture.ts",
  ]) {
    assert.equal(nativeScopedCaptureRequired([path]), true, path);
    const plan = planNativeRuntime([path]);
    assert(plan.run, path);
    assert(plan.matrix.lane.includes("ssr"), path);
    assert(plan.matrix.lane.includes("scoped-css"), path);
  }
});

void test("SSR input classification stays precise and affected changes select both runtime proofs", () => {
  for (const path of [
    "next/l1_to_l2/src/native_file/selected.rs",
    "next/l2/src/lang/js/file/native/scoped.rs",
    "next/l3/src/decision/ssr/scoped.rs",
    "next/emitter/src/targets/ssr.rs",
    "compiler/sfc/src/native_ssr.rs",
  ]) {
    assert.equal(nativeSsrCaptureRequired([path]), true, path);
    const plan = planNativeRuntime([path]);
    assert(plan.run, path);
    assert(plan.matrix.lane.includes("ssr"), path);
    assert(plan.matrix.lane.includes("scoped-css"), path);
  }
  for (const path of [
    "README.md",
    ".x/support/compat/github/native-scoped-capture.tsx",
    ".x/support/compat/github/native-scoped-capture.ts/child",
    ".x/support/compat/github/native-scoped-capture.mjs.bak",
    "docs/next/decisions/2026-10-04-native-selected-scoped-ssr.md",
    "docs/next/plan/storage-inventory.tsv",
    "docs/next/plan/croquis-consumption/vize_compiler_sfc.md",
    "compiler/sfc/src/native_vapor.rs",
    "next/emitter/src/targets/dom.rs",
  ]) {
    assert.equal(nativeScopedCaptureRequired([path]), false, path);
    assert.equal(nativeSsrCaptureRequired([path]), false, path);
  }
  assert.equal(nativeSsrCaptureRequired([]), false);
  assert.equal(planNativeRuntime(["README.md"]).run, false);
});

void test("SSR and scoped CSS lanes require their complete runtime capture and source report", () => {
  assertNativeRuntimeHook("ssr", "test-native-ssr");
  assertNativeRuntimeHook("scoped-css", "test-native-scoped-css");
  const action = readAutomationPrograms(".github/actions/test-native-scoped-css/action.yml");
  assert(action.includes('VIZE_NATIVE_SCOPED_SSR_REQUIRE_NATIVE: "1"'));
  assert(
    action.includes(
      "--test native_scoped_ssr three_whole_original_scoped_ssr_modules_css_maps_and_file_custody_match -- --exact",
    ),
  );
  assert(action.includes("if: always()") && action.includes("if-no-files-found: error"));
});

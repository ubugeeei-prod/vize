import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse, stringify } from "yaml";
import {
  assertNativeRuntimeReleaseInventory,
  type NativeRuntimeReleaseWorkflow,
} from "./support/native-runtime-release-inventory.ts";

const release = readFileSync(
  new URL("../../.github/workflows/release.yml", import.meta.url),
  "utf8",
);
const smoke = parse(
  readFileSync(new URL("../../.github/workflows/06-native-smoke.yml", import.meta.url), "utf8"),
);
const ordinary: string[] = smoke.env.RELEASE_JS_PACKAGES.split(" ");
const prefix = "  RELEASE_JS_PACKAGES: ";
const line = release.split("\n").find((value) => value.startsWith(prefix));
assert(line);
const packages = line.slice(prefix.length).split(" ");

void test("the live SDK has a separate authenticated producer while all original ordinary packages remain", () => {
  assert.equal(ordinary.length, 19);
  assert.equal(packages.length, 20);
  assertNativeRuntimeReleaseInventory(ordinary, release);
  // Reserialization is the common control for the role mutations below.
  assertNativeRuntimeReleaseInventory(ordinary, stringify(parse(release), { lineWidth: 0 }));
});

void test("no omitted, duplicated, reordered or unowned package can reuse SDK or Babel admission", () => {
  const changed = (values: string[]) => release.replace(line, prefix + values.join(" "));
  for (const name of packages)
    assert.throws(() =>
      assertNativeRuntimeReleaseInventory(
        ordinary,
        changed(packages.filter((value) => value !== name)),
      ),
    );
  assert.throws(() =>
    assertNativeRuntimeReleaseInventory(ordinary, changed([...packages, "npm/native-runtime"])),
  );
  assert.throws(() =>
    assertNativeRuntimeReleaseInventory(ordinary, changed([...packages, "npm/unowned"])),
  );
  const reordered = [...packages];
  [reordered[0], reordered[1]] = [reordered[1]!, reordered[0]!];
  assert.throws(() => assertNativeRuntimeReleaseInventory(ordinary, changed(reordered)));
  assert.throws(() => assertNativeRuntimeReleaseInventory(ordinary.slice(1), release));
  assert.throws(() =>
    assertNativeRuntimeReleaseInventory([...ordinary, "npm/native-runtime"], release),
  );
  assert.throws(() => assertNativeRuntimeReleaseInventory(ordinary, release + line + "\n"));
});

void test("the SDK extension cannot drop, skip or soften its producer, installed qualification or tag gate", () => {
  const mutations = [
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["build-native"].steps = value.jobs["build-native"].steps.filter(
        (step) => step.uses !== "./.github/actions/build-native-runtime",
      );
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["build-native"].steps.find(
        (step) => step.uses === "./.github/actions/build-native-runtime",
      )!.if = "false";
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["build-native"].steps.find(
        (step) => step.uses === "./.github/actions/build-native-runtime",
      )!["continue-on-error"] = true;
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["build-native"].steps.find(
        (step) => step.uses === "./.github/actions/build-native-runtime",
      )!.with!["native-receipt"] = "counterfeit.json";
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["smoke-native-runtime"].needs = ["version"];
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["smoke-native-runtime"].if = "false";
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["smoke-native-runtime"]["continue-on-error"] = true;
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs["smoke-native-runtime"].steps.find(
        (step) => step.uses === "./.github/actions/qualify-native-runtime",
      )!.if = "false";
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      const needs = value.jobs.tag.needs;
      assert(Array.isArray(needs));
      value.jobs.tag.needs = needs.filter((name) => name !== "smoke-native-runtime");
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs.tag.if = "always()";
    },
    (value: NativeRuntimeReleaseWorkflow) => {
      value.jobs.tag["continue-on-error"] = true;
    },
  ];
  for (const mutate of mutations) {
    const value = parse(release) as NativeRuntimeReleaseWorkflow;
    mutate(value);
    assert.throws(() =>
      assertNativeRuntimeReleaseInventory(ordinary, stringify(value, { lineWidth: 0 })),
    );
  }
});

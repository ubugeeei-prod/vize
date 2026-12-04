import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { parse, parseAllDocuments } from "yaml";

const root = resolve(import.meta.dirname, "../..");
const fixture = "tests/_fixtures/tooling/retired-application-contract/";
const read = (file: string) => readFileSync(resolve(root, file), "utf8");

void test("retiring the application contract preserves every other importer and external resolution", () => {
  const previous = parseAllDocuments(read(`${fixture}pnpm-lock.yaml.before.txt`)).map((document) =>
    document.toJS(),
  );
  const record = JSON.parse(read(`${fixture}transition.json`));
  const current = parseAllDocuments(read(record.after.source ?? "pnpm-lock.yaml")).map((document) =>
    document.toJS(),
  );
  const graph = previous.find((document) => document?.importers?.["npm/marquette"]);
  assert.ok(graph);
  assert.ok(graph.importers["npm/marquette"]);
  delete graph.importers["npm/marquette"];
  assert.ok(graph.importers["npm/native-host-fixture"].dependencies["@vizejs/marquette"]);
  delete graph.importers["npm/native-host-fixture"].dependencies["@vizejs/marquette"];
  assert.deepEqual(current, previous);
});

void test("the complete before and after lock bytes retain provenance without native acceptance credit", () => {
  const record = JSON.parse(read(`${fixture}transition.json`));
  assert.equal(record.nativeAcceptanceCredit, false);
  for (const [binding, file] of [
    [record.before, record.before.source],
    [record.after, record.after.source ?? record.path],
  ]) {
    const bytes = readFileSync(resolve(root, file));
    assert.equal(bytes.length, binding.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), binding.sha256);
  }
});

void test("workspace and release inputs no longer register the retired product", () => {
  assert.equal(existsSync(resolve(root, "crates/vize_marquette")), false);
  assert.equal(existsSync(resolve(root, "npm/marquette")), false);
  for (const file of [
    "Cargo.toml",
    "Cargo.lock",
    "npm/native-host-fixture/package.json",
    "tools/support/release/product-channels.ts",
    "tools/support/release/jsr/packages.ts",
    "tools/support/release/publish_crates/main.ts",
    "tools/config/vite-plus/task-inputs.ts",
    "tools/config/vite-plus/tested-package-groups.ts",
    "tools/config/clippy-test-targets.json",
  ])
    assert.doesNotMatch(read(file), /marquette/i, file);
});

void test("generated workflows keep the native host check and omit retired build and evidence steps", () => {
  for (const file of [
    ".github/workflows/06-native-application-host.yml",
    ".github/workflows/06-native-smoke.yml",
    ".github/workflows/release.yml",
    ".github/workflows/pkg-pr-new.yml",
    ".github/workflows/pr-js-checks.yml",
    ".github/workflows/full-qualification.yml",
    ".github/actions/release-build-packages/action.yml",
    ".github/actions/test-js-packages-with-history/action.yml",
  ]) {
    assert.doesNotMatch(read(file), /marquette/i, file);
    assert.ok(parse(read(file)), file);
  }
  assert.match(
    read(".github/workflows/06-native-application-host.yml"),
    /scripts\/test-application\.ts/,
  );
});

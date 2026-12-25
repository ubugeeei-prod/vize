import { readToolingProgram } from "./support/program-path.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { at, parseJson } from "../../.x/support/json-value.ts";
import {
  captureComputedEvents,
  computedEventFiles,
  computedEventFilter,
  selectCanonTestBinary,
} from "../../.x/support/compat/github/capture-computed-event-snapshots.ts";

type SnapshotMode = "complete" | "overwrite-reference" | "ignored" | "change-head";

function fixture(mode: SnapshotMode = "complete") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "canon-observation-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.name", "Observation fixture");
  git("config", "user.email", "fixture@example.invalid");
  for (const file of computedEventFiles) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "original exact snapshot\n");
  }
  git("add", ".");
  git("commit", "-qm", "fixture");
  const deps = path.join(root, "target/ci/deps");
  fs.mkdirSync(deps, { recursive: true });
  const binary = path.join(deps, "vize_typechecker_generator-fixture");
  const reference = path.join(root, computedEventFiles[1]!);
  const snapshot = mode === "overwrite-reference" ? reference : reference + ".new";
  fs.writeFileSync(
    binary,
    readToolingProgram("commands/capture-computed-event-snapshots/binary.cjs.in", {
      NODE: process.execPath,
      FILTER_LISTING: JSON.stringify(`${computedEventFilter}: test`),
      FILTER_ARGS: JSON.stringify([
        computedEventFilter,
        "--exact",
        "--nocapture",
        "--test-threads=1",
      ]),
      SNAPSHOT_PATH: JSON.stringify(snapshot),
      MODE: JSON.stringify(mode),
    }),
  );
  fs.chmodSync(binary, 0o755);
  const message = {
    reason: "compiler-artifact",
    package_id: `path+file://${root}/typechecker/generator#vize_typechecker_generator@0.474.0`,
    target: { name: "vize_typechecker_generator", kind: ["lib"] },
    profile: { test: true },
    executable: binary,
  };
  const evidence = path.join(root, "evidence");
  fs.mkdirSync(evidence);
  fs.writeFileSync(path.join(evidence, "cargo.jsonl"), `${JSON.stringify(message)}\n`);
  return { root, binary, message, evidence, source: git("rev-parse", "HEAD") };
}

void test("capture reuses one binary and labels generated observations separately from matched references", () => {
  const f = fixture();
  try {
    const receipt = captureComputedEvents(f.root, f.evidence, f.source);
    assert.equal(receipt.qualified, false);
    assert.equal(receipt.mode, "artifact-only");
    assert.equal(receipt.status, 0);
    assert.equal(receipt.observations.length, 8);
    assert.equal(
      receipt.observations.filter((x) => x.origin === "generated-pending-snapshot").length,
      1,
    );
    assert.equal(
      receipt.observations.filter((x) => x.origin === "reference-matched-by-complete-filter")
        .length,
      7,
    );
    for (const file of computedEventFiles)
      assert.equal(fs.readFileSync(path.join(f.root, file), "utf8"), "original exact snapshot\n");
    assert.throws(
      () => captureComputedEvents(f.root, f.evidence, "0".repeat(40)),
      /source changed/,
    );
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

void test("binary selection rejects missing, foreign, non-test and ambiguous Cargo artifacts", () => {
  const f = fixture();
  try {
    const select = (message: unknown) => selectCanonTestBinary(JSON.stringify(message), f.root);
    assert.equal(
      selectCanonTestBinary(`null\nnot JSON\n${JSON.stringify(f.message)}\n`, f.root),
      fs.realpathSync(f.binary),
    );
    for (const message of [
      { ...f.message, target: { name: "other", kind: ["lib"] } },
      { ...f.message, target: { name: "vize_typechecker_generator", kind: ["bin"] } },
      { ...f.message, profile: { test: false } },
      { ...f.message, package_id: "other 0.474.0" },
    ])
      assert.throws(() => select(message), /require one/);
    const second = path.join(path.dirname(f.binary), "vize_typechecker_generator-other");
    fs.copyFileSync(f.binary, second);
    assert.throws(
      () =>
        selectCanonTestBinary(
          `${JSON.stringify(f.message)}\n${JSON.stringify({ ...f.message, executable: second })}`,
          f.root,
        ),
      /require one/,
    );
    const foreign = path.join(f.root, "vize_typechecker_generator-foreign");
    fs.copyFileSync(f.binary, foreign);
    assert.throws(() => select({ ...f.message, executable: foreign }), /foreign test binary/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

void test("an artifact-only execution cannot modify a checked-in snapshot", () => {
  const f = fixture("overwrite-reference");
  try {
    assert.throws(() => captureComputedEvents(f.root, f.evidence, f.source), /source changed/);
    const receipt = parseJson(
      fs.readFileSync(path.join(f.evidence, "computed-event-observations/receipt.json"), "utf8"),
    );
    assert.equal(at(receipt, "qualified"), false);
    assert.equal(at(receipt, "formalSnapshotsUnchanged"), false);
    const observations = at(receipt, "observations");
    assert(Array.isArray(observations));
    assert.equal(
      observations.filter((item) => at(item, "origin") === "reference-matched-by-complete-filter")
        .length,
      0,
    );
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

void test("ignored filters and a changed HEAD cannot become complete observations", () => {
  for (const [mode, expectedError] of [
    ["ignored", /non-ignored/],
    ["change-head", /source changed/],
  ] as const) {
    const f = fixture(mode);
    try {
      assert.throws(() => captureComputedEvents(f.root, f.evidence, f.source), expectedError);
      const receipt = parseJson(
        fs.readFileSync(path.join(f.evidence, "computed-event-observations/receipt.json"), "utf8"),
      );
      const observations = at(receipt, "observations");
      assert(Array.isArray(observations));
      assert.equal(at(receipt, "qualified"), false);
      assert.equal(
        observations.filter((item) => at(item, "origin") === "reference-matched-by-complete-filter")
          .length,
        0,
      );
    } finally {
      fs.rmSync(f.root, { recursive: true, force: true });
    }
  }
});

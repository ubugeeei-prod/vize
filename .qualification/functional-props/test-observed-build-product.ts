/** Synthetic byte candidates and terminal records only; nothing is compiled, executed or admitted as an image. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { CommandCapture } from "../../.github/actions/qualify-normal-observer/command.ts";
import { admitCargoOutput, admitObservedCapture, mainCompilerInvocation } from "./build-capture.ts";
import {
  prepareObservedBuildProduct,
  retainObservedBuildProduct,
  linkObservedBuildProduct,
} from "./observed-build-product.ts";
import { object, readJson, sha } from "./protocol.ts";
const synthetic = Buffer.from("SYNTHETIC BYTE CANDIDATE: never compiled or executed\n");
async function fixture(run: (root: string) => void | Promise<void>): Promise<void> {
  const kept = process.env.NORMAL_OBSERVER_CONTROL_ROOT;
  if (kept) fs.mkdirSync(kept, { recursive: true });
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(kept ?? os.tmpdir(), "observed-product-component-")),
  );
  let passed = false;
  try {
    await run(root);
    passed = true;
  } finally {
    if (!kept && passed) fs.rmSync(root, { recursive: true });
  }
}
function prepare(root: string, label: string, profile: "ci-opt" | "release" = "ci-opt") {
  const directory = path.join(root, "archived");
  fs.mkdirSync(directory, { recursive: true });
  return prepareObservedBuildProduct(
    path.join(root, "target-" + label),
    profile,
    path.join(directory, label),
  );
}
function writeCandidate(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, synthetic);
  fs.chmodSync(file, 0o751);
}
function outcome(prefix: string, status: number, stdout: string): CommandCapture {
  const direct = {
    status,
    signal: null,
    error: null,
    nativeError: null,
    directClosed: true,
    pid: 12345,
    elapsedNs: 1000,
    clockId: "node-hrtime-before-payload-spawn-to-direct-close-v1" as const,
    residualAtClose: false,
  };
  fs.writeFileSync(prefix + ".jsonl", stdout);
  fs.writeFileSync(prefix + ".stderr", "");
  fs.mkdirSync(prefix + ".guardian");
  fs.writeFileSync(
    path.join(prefix + ".guardian", "direct-status.json"),
    JSON.stringify({ ...direct, syntheticNotLaunched: true }),
  );
  return {
    command: ["synthetic-command-not-launched"],
    rawDirectory: prefix + ".guardian",
    stdoutFile: prefix + ".jsonl",
    stderrFile: prefix + ".stderr",
    direct,
    group: {
      ...direct,
      timeoutMs: 62000,
      executionTimeoutMs: 60000,
      cleanupReserveMs: 2000,
      finalization: { residualAtClose: false, confirmed: true, killAttempted: false, error: null },
      hookErrors: { onSpawn: null, onDirectClose: null },
    },
    captureIssues: [],
    completedAtMs: 1000,
  };
}

test("closed expected candidates retain synthetic bytes modes absence and read refusals without image admission", async () => {
  await fixture((root) => {
    for (const profile of ["ci-opt", "release"] as const) {
      const spec = prepare(root, profile, profile);
      assert.equal(
        spec.expectedPath,
        path.join(
          spec.target,
          profile === "release" ? "x86_64-unknown-linux-gnu/release/vize" : "ci-opt/vize",
        ),
      );
      assert.ok(fs.existsSync(path.join(spec.directory, "product-intent.json")));
      writeCandidate(spec.expectedPath);
      const observed = retainObservedBuildProduct(spec, Date.now() + 10000);
      assert.equal(observed.state, "retained");
      assert.deepEqual(fs.readFileSync(spec.candidatePath), synthetic);
      assert.ok(observed.candidate);
      assert.equal(observed.candidate?.sha256, sha(synthetic));
      assert.equal(observed.candidate.bytes, synthetic.length);
      assert.equal(observed.candidate.mode, fs.statSync(spec.expectedPath).mode);
      assert.equal(observed.compilerAdmission, false);
      assert.equal(observed.abiAdmission, false);
      assert.equal(observed.productAdmission, false);
      const linked = path.join(root, "archived", profile + "-accepted-file");
      linkObservedBuildProduct(spec, observed, linked);
      assert.equal(fs.statSync(linked).ino, fs.statSync(spec.candidatePath).ino);
      assert.equal(fs.statSync(linked).dev, fs.statSync(spec.candidatePath).dev);
      assert.deepEqual(fs.readFileSync(linked), synthetic);
      fs.chmodSync(spec.expectedPath, 0o700);
      assert.throws(() => linkObservedBuildProduct(spec, observed, linked + "-mode-changed"));
      fs.chmodSync(spec.expectedPath, 0o751);
      fs.writeFileSync(spec.expectedPath, Buffer.alloc(synthetic.length, 0x78));
      assert.throws(() => linkObservedBuildProduct(spec, observed, linked + "-changed"));
      assert.deepEqual(fs.readFileSync(spec.candidatePath), synthetic);
    }
    const missing = prepare(root, "absent"),
      absent = retainObservedBuildProduct(missing, Date.now() + 10000);
    assert.equal(absent.state, "absent");
    assert.equal(absent.failure?.code, "ENOENT");
    assert.equal(absent.candidate, null);
    assert.equal(object(readJson(missing.receiptPath)).state, "absent");
    const symlink = prepare(root, "symlink"),
      outside = path.join(root, "outside.bytes");
    fs.writeFileSync(outside, synthetic);
    fs.mkdirSync(path.dirname(symlink.expectedPath), { recursive: true });
    fs.symlinkSync(outside, symlink.expectedPath);
    const refused = retainObservedBuildProduct(symlink, Date.now() + 10000);
    assert.equal(refused.state, "refused");
    assert.equal(refused.candidate, null);
    assert.equal(fs.existsSync(symlink.candidatePath), false);
    const unreadable = prepare(root, "read-refused");
    writeCandidate(unreadable.expectedPath);
    assert.notEqual(
      process.getuid?.(),
      0,
      "actual read refusal requires the unprivileged component runner",
    );
    fs.chmodSync(unreadable.expectedPath, 0);
    try {
      assert.throws(() => fs.readFileSync(unreadable.expectedPath));
      const denied = retainObservedBuildProduct(unreadable, Date.now() + 10000);
      assert.equal(denied.state, "read-refused");
      assert.equal(denied.candidate, null);
      assert.equal(denied.failure?.operation, "read-open");
      assert.equal(object(readJson(unreadable.receiptPath)).state, "read-refused");
    } finally {
      fs.chmodSync(unreadable.expectedPath, 0o751);
    }
    const expired = prepare(root, "expired");
    writeCandidate(expired.expectedPath);
    const late = retainObservedBuildProduct(expired, Date.now() - 1);
    assert.equal(late.state, "refused");
    assert.match(late.failure?.error ?? "", /retention deadline exhausted/u);
    assert.equal(late.candidate, null);
    assert.deepEqual(fs.readFileSync(expired.expectedPath), synthetic);
  });
});

test("candidate observation precedes original refusals and defers secondary observation errors until caller admission", async () => {
  for (const gate of [
    "nonzero",
    "transport",
    "cargo-json",
    "compiler",
    "profile",
    "glibc",
    "observer",
    "observation-only",
  ] as const) {
    await fixture(async (root) => {
      const spec = prepare(root, gate);
      writeCandidate(spec.expectedPath);
      const prefix = path.join(root, "capture");
      const actual = outcome(
        prefix,
        gate === "nonzero" ? 1 : 0,
        gate === "cargo-json" ? "not JSON" : '{"reason":"build-finished","success":true}\n',
      );
      if (gate === "transport") {
        assert.ok(actual.group);
        actual.group.error = "synthetic transport refusal";
      }
      const primary = new Error("synthetic original observer refusal"),
        secondary = new Error("synthetic observation receipt refusal");
      let calls = 0;
      const observe = (): void => {
        calls++;
        assert.ok(fs.existsSync(actual.stdoutFile) && fs.existsSync(actual.stderrFile));
        assert.ok(fs.existsSync(path.join(actual.rawDirectory, "direct-status.json")));
        assert.equal(
          fs.existsSync(prefix + ".process.json"),
          false,
          "observation must precede transport admission",
        );
        retainObservedBuildProduct(spec, Date.now() + 10000);
        throw secondary;
      };
      if (gate === "observer") {
        await assert.rejects(
          admitObservedCapture({ ok: false, error: primary }, root, prefix, observe),
          (error: unknown) => error === primary,
        );
        assert.equal(
          object(readJson(prefix + ".observation-error.json")).primaryError,
          String(primary),
        );
      } else if (gate === "nonzero") {
        await assert.rejects(
          admitObservedCapture({ ok: true, outcome: actual }, root, prefix, observe),
          (error: unknown) =>
            error instanceof assert.AssertionError && error.actual === 1 && error.expected === 0,
        );
        assert.equal(object(readJson(prefix + ".observation-error.json")).primaryPresent, true);
      } else if (gate === "transport") {
        await assert.rejects(
          admitObservedCapture({ ok: true, outcome: actual }, root, prefix, observe),
          (error: unknown) =>
            error instanceof assert.AssertionError &&
            error.actual === "synthetic transport refusal" &&
            error.expected === null,
        );
        assert.equal(object(readJson(prefix + ".observation-error.json")).primaryPresent, true);
      } else {
        const captured = await admitObservedCapture(
          { ok: true, outcome: actual },
          root,
          prefix,
          observe,
        );
        assert.equal(captured.observationFailure?.error, secondary);
        assert.equal(
          object(readJson(prefix + ".observation-error.json")).callerAdmissionPending,
          true,
        );
        if (gate === "cargo-json")
          assert.throws(() => admitCargoOutput(captured.stdout, captured.stderr));
        else if (gate === "compiler") assert.throws(() => mainCompilerInvocation("", "ci-opt"));
        else if (gate === "profile") {
          const badProfile =
            "Running `/toolchain/rustc --crate-name vize crates/vize/src/main.rs --crate-type bin -C opt-level=3 -C lto=fat -C codegen-units=16 --cfg 'feature=\"default\"' --cfg 'feature=\"glyph\"' --cfg 'feature=\"maestro\"'`";
          assert.throws(() => mainCompilerInvocation(badProfile, "ci-opt"));
        } else if (gate === "glibc") {
          const verifierFailure = new Error("synthetic later glibc refusal; no verifier executed");
          assert.throws(
            () => {
              throw verifierFailure;
            },
            (error: unknown) => error === verifierFailure,
          );
        } else
          assert.throws(
            () => {
              throw captured.observationFailure?.error;
            },
            (error: unknown) => error === secondary,
          );
      }
      assert.equal(calls, 1);
      assert.deepEqual(fs.readFileSync(spec.candidatePath), synthetic);
      const record = object(readJson(spec.receiptPath));
      assert.equal(record.productAdmission, false);
      assert.equal(object(record.candidate).sha256, sha(synthetic));
      assert.equal(fs.existsSync(path.join(root, "archived", "accepted-product")), false);
      assert.equal(
        object(readJson(prefix + ".observation-error.json")).observationError,
        String(secondary),
      );
    });
  }
});

/** Controller custody controls, using a Node marker writer rather than Cargo. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { captureBuild } from "../../tools/benchmarks/scripts/tsrx-build-capture.ts";
const budgetKey = "TSRX_OBSERVER_WORK_DEADLINE_MS";
const inheritedBudget = process.env[budgetKey];
if (inheritedBudget === undefined) process.env[budgetKey] = String(Date.now() + 120_000);
after(() => {
  if (inheritedBudget === undefined) delete process.env[budgetKey];
});

function probe(status: number, writeBinary: boolean, missingCommand = false) {
  const root = mkdtempSync(join(tmpdir(), "vize-build-custody-control-"));
  const options = {
    cwd: root,
    env: process.env,
    stdout: join(root, "stdout.bin"),
    stderr: join(root, "stderr.bin"),
    outcome: join(root, "outcome.json"),
    executable: join(root, "unqualified-marker"),
    binary: join(root, "retained-marker"),
    timeoutMs: 5000,
  };
  const script =
    'const fs=require("node:fs");' +
    (writeBinary ? 'fs.writeFileSync(process.argv[1],"controller-marker");' : "") +
    "process.stdout.write(Buffer.from([0xff,0x41]));process.stderr.write(Buffer.from([0xfe,0x42]));" +
    `process.exitCode=${status};`;
  return {
    root,
    options,
    run: () =>
      captureBuild(
        missingCommand ? join(root, "missing") : process.execPath,
        ["-e", script, options.executable],
        options,
      ),
  };
}

test("successful marker and both raw streams are retained as unqualified custody", () => {
  const { root, options, run } = probe(0, true);
  try {
    const result = run();
    assert.equal(readFileSync(result.path, "utf8"), "controller-marker");
    assert.deepEqual(readFileSync(options.stdout), Buffer.from([0xff, 0x41]));
    assert.deepEqual(readFileSync(options.stderr), Buffer.from([0xfe, 0x42]));
    const outcome: unknown = JSON.parse(readFileSync(options.outcome, "utf8"));
    assert.ok(outcome && typeof outcome === "object" && "qualified" in outcome);
    assert.equal(outcome.qualified, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("a failed writer still retains its marker, raw bytes and outcome before refusal", () => {
  const { root, options, run } = probe(1, true);
  try {
    assert.throws(run);
    assert.equal(readFileSync(options.binary, "utf8"), "controller-marker");
    assert.deepEqual(readFileSync(options.stdout), Buffer.from([0xff, 0x41]));
    assert.deepEqual(readFileSync(options.stderr), Buffer.from([0xfe, 0x42]));
    assert.ok(existsSync(options.outcome));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("exit zero without the canonical marker is refused after retaining streams/outcome", () => {
  const { root, options, run } = probe(0, false);
  try {
    assert.throws(run);
    assert.ok(existsSync(options.outcome) && existsSync(options.stdout));
    assert.equal(existsSync(options.binary), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("spawn failure retains a concrete outcome instead of losing the failure phase", () => {
  const { root, options, run } = probe(0, false, true);
  try {
    assert.throws(run);
    assert.ok(existsSync(options.outcome) && existsSync(options.stderr));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("binary-copy failure keeps the original direct status and executable intent", () => {
  const { root, options, run } = probe(0, true);
  mkdirSync(options.binary);
  try {
    assert.throws(run);
    const outcome = JSON.parse(readFileSync(options.outcome, "utf8"));
    assert.equal(outcome.status, 0);
    assert.equal(outcome.directClosed, true);
    assert.equal(outcome.qualified, false);
    assert.equal(readFileSync(options.executable, "utf8"), "controller-marker");
    const intent = JSON.parse(readFileSync(`${options.outcome}.expected-executable.json`, "utf8"));
    assert.equal(intent.executable, options.executable);
    const custody = JSON.parse(readFileSync(`${options.outcome}.custody.json`, "utf8"));
    assert.equal(custody.originalOutcome, options.outcome);
    assert.equal(custody.originalTargetPreserved, true);
    assert.equal(typeof custody.custodyError, "string");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

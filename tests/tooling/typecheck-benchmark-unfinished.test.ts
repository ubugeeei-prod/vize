import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createSurface } from "../../tools/benchmarks/scripts/compare-tools-report.mjs";
import {
  didNotFinish,
  runTypecheckCommand,
} from "../../tools/benchmarks/scripts/typecheck-command.mjs";
import {
  didNotFinishOf,
  recordTypecheckRejection,
} from "../../tools/benchmarks/scripts/typecheck-readiness.mjs";

function script(body: string) {
  const dir = mkdtempSync(join(tmpdir(), "vize-unfinished-"));
  const file = join(dir, "checker");
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return { file, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

void test("a checker that exhausts its heap is recorded as not finished, with its elapsed time", () => {
  const checker = script(
    'echo "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory" >&2; exit 134',
  );
  try {
    assert.throws(
      () => runTypecheckCommand(checker.file, [], { cwd: tmpdir() }),
      (error: { didNotFinish?: { kind: string; elapsedMs: number }; message: string }) =>
        error.didNotFinish?.kind === "out-of-memory" &&
        error.didNotFinish.elapsedMs > 0 &&
        /did not finish: ran out of memory/u.test(error.message),
    );
  } finally {
    checker.cleanup();
  }
});

void test("a checker that dies on an uncaught exception did not finish; diagnostics never qualify", () => {
  const crashed = script(
    [
      'echo "/checker/index.js:71" >&2',
      'echo "            throw err;" >&2',
      'echo "RangeError: Maximum call stack size exceeded" >&2',
      'echo "    at checkSourceFile (/checker/typescript.js:1:2)" >&2',
      "exit 1",
    ].join("\n"),
  );
  const diagnostics = script(
    "echo \"Component0001.vue(2,3): error TS2322: Type 'string' is not assignable.\"; exit 2",
  );
  try {
    assert.throws(
      () => runTypecheckCommand(crashed.file, [], { cwd: tmpdir() }),
      (error: { didNotFinish?: { kind: string }; message: string }) =>
        error.didNotFinish?.kind === "crashed" &&
        /RangeError: Maximum call stack/u.test(error.message),
    );
    assert.equal(runTypecheckCommand(diagnostics.file, [], { cwd: tmpdir() }).status, 2);
  } finally {
    crashed.cleanup();
    diagnostics.cleanup();
  }
});

void test("an uncaught non-Error value is a crash too", () => {
  const crashed = script(
    [
      'echo "/checker/index.js:71" >&2',
      'echo "            throw err;" >&2',
      'echo "            ^" >&2',
      'echo "" >&2',
      'echo "[object Object]" >&2',
      "echo '(Use node --trace-uncaught to show where the exception was thrown)' >&2",
      "exit 1",
    ].join("\n"),
  );
  try {
    assert.throws(
      () => runTypecheckCommand(crashed.file, [], { cwd: tmpdir() }),
      (error: { didNotFinish?: { kind: string }; message: string }) =>
        error.didNotFinish?.kind === "crashed" && /\[object Object\]/u.test(error.message),
    );
  } finally {
    crashed.cleanup();
  }
});

void test("a checker past the invocation limit is recorded as not finished", () => {
  const checker = script("sleep 5");
  const previous = process.env.VIZE_TYPECHECK_LIMIT_MS;
  process.env.VIZE_TYPECHECK_LIMIT_MS = "1000";
  try {
    assert.throws(
      () => runTypecheckCommand(checker.file, [], { cwd: tmpdir() }),
      (error: { didNotFinish?: { kind: string; limitMs: number } }) =>
        error.didNotFinish?.kind === "time-limit" && error.didNotFinish.limitMs === 1000,
    );
  } finally {
    if (previous == null) delete process.env.VIZE_TYPECHECK_LIMIT_MS;
    else process.env.VIZE_TYPECHECK_LIMIT_MS = previous;
    checker.cleanup();
  }
});

void test("any lane may not finish, but other failures still reject only optional lanes", () => {
  const rejected: Array<{ didNotFinish?: { kind: string } }> = [];
  const wrapped = new Error("vue-tsc: refusing", {
    cause: didNotFinish("out-of-memory", 570_000, 1_200_000),
  });
  assert.deepEqual(didNotFinishOf(wrapped), {
    kind: "out-of-memory",
    elapsedMs: 570_000,
    limitMs: 1_200_000,
  });
  recordTypecheckRejection(rejected, { id: "vue-tsc", label: "vue-tsc" }, wrapped, "preflight");
  assert.equal(rejected[0]?.didNotFinish?.kind, "out-of-memory");
  assert.throws(
    () =>
      recordTypecheckRejection(
        rejected,
        { id: "vue-tsc", label: "vue-tsc" },
        new Error("wrong diagnostics"),
        "preflight",
      ),
    /wrong diagnostics/u,
  );
});

void test("an unfinished baseline publishes no measured ratio", () => {
  const variant = (id: string, ms: number) => ({ id, label: id, medianMs: ms, runs: [ms] });
  const surface = createSurface({
    id: "fmt",
    label: "Format",
    files: 1,
    bytes: 1,
    variants: [variant("vize-fmt-max", 10)],
    rejectedVariants: [],
    baselineId: "prettier-cli",
    vizeSingleId: null,
    vizeMaxId: "vize-fmt-max",
  });
  assert.equal(surface.primarySpeedup, null);
  assert.equal(surface.speedupStatus, "unavailable");
});

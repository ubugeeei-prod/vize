import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  archivePreservedCaches,
  withRetainedObservationCache,
} from "./retained-cache-lifecycle.ts";
import { requireLaunchBudget } from "./work-budget.ts";
import { cargoRows } from "./correctness-source-contract.ts";
import { strictUtf8 } from "./raw-bytes.ts";
import { runRawCommand } from "./raw-command.ts";
import { fileURLToPath } from "node:url";

test("failed retention preserves the physical cache and archives uncopied binary bytes before cleanup", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "canon-cache-retention-"))),
    prior = process.env.TMPDIR;
  const cwd = join(root, "input"),
    evidence = join(root, "evidence"),
    parent = join(root, "temporary");
  for (const path of [cwd, evidence, parent]) mkdirSync(path);
  process.env.TMPDIR = parent;
  const bytes = Buffer.from([0xff, 0, 0xfe, 10]);
  let failed = "",
    successful = "";
  try {
    assert.throws(
      () =>
        withRetainedObservationCache(cwd, evidence, (cache) => {
          failed = cache.root;
          writeFileSync(join(cache.root, "canon/observed.tsbuildinfo"), bytes);
          throw Error("first witness storage write refused");
        }),
      /storage write refused/u,
    );
    assert.deepEqual(readFileSync(join(failed, "canon/observed.tsbuildinfo")), bytes);
    archivePreservedCaches(evidence);
    const index: unknown = JSON.parse(
      readFileSync(join(evidence, "preserved-cache-roots/index.json"), "utf8"),
    );
    assert(Array.isArray(index) && index.length === 1);
    const row = index[0] as Record<string, unknown>;
    assert.equal(row.root, failed);
    assert.equal(row.status, 0);
    assert(typeof row.archive === "string");
    const restored = spawnSync("tar", ["-xOzf", row.archive, "./canon/observed.tsbuildinfo"]);
    assert.equal(restored.status, 0);
    assert.deepEqual(restored.stdout, bytes);
    assert(existsSync(failed));
    withRetainedObservationCache(cwd, evidence, (cache) => {
      successful = cache.root;
      return "admitted";
    });
    assert(!existsSync(successful));
  } finally {
    if (prior === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = prior;
    rmSync(root, { recursive: true, force: true });
  }
});

test("a job budget refuses a late launch instead of consuming the archive reserve", () => {
  const prior = process.env.CANON_KEY_WORK_DEADLINE_MS;
  try {
    delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    assert.throws(() => requireLaunchBudget(1, "missing"));
    process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 1000);
    assert.throws(() => requireLaunchBudget(1000, "late", 10_000), /before launch/u);
    process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 20_000);
    assert.doesNotThrow(() => requireLaunchBudget(1000, "bounded", 10_000));
  } finally {
    if (prior === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = prior;
  }
});

test("correctness consumer refuses unknown Cargo lines and invalid UTF8 after preserving raw bytes", () => {
  assert.deepEqual(cargoRows(strictUtf8(Buffer.from('{"reason":"compiler-artifact"}\n'))), [
    { reason: "compiler-artifact" },
  ]);
  assert.throws(() =>
    cargoRows(strictUtf8(Buffer.from('unknown line\n{"reason":"compiler-artifact"}\n'))),
  );
  const invalid = Buffer.concat([
    Buffer.from('{"message":"'),
    Buffer.from([0xff]),
    Buffer.from('"}\n'),
  ]);
  assert.throws(() => strictUtf8(invalid));
  assert.equal(invalid.includes(0xff), true);
});

test("raw compiler capture retains invalid UTF8 and timeout output with status before decoding", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "canon-raw-command-"))),
    prior = process.env.CANON_KEY_WORK_DEADLINE_MS;
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 60_000);
  try {
    for (const mode of ["exit", "timeout"]) {
      const response = await runRawCommand({
        command: [
          process.execPath,
          fileURLToPath(new URL("./raw-command-fixture.ts", import.meta.url)),
          mode,
        ],
        cwd: root,
        env: process.env,
        stdout: join(root, `${mode}.out`),
        stderr: join(root, `${mode}.err`),
        receipt: join(root, `${mode}.outcome.json`),
        timeoutMs: mode === "timeout" ? 500 : 2000,
      });
      assert.deepEqual(response.stdout, Buffer.from([0xff, 0, 0xfe, 10]));
      assert.deepEqual(response.stderr, Buffer.from([0xfd, 10]));
      const outcome: unknown = JSON.parse(readFileSync(join(root, `${mode}.outcome.json`), "utf8"));
      assert(outcome !== null && typeof outcome === "object");
      assert.equal(Reflect.get(outcome, "status"), mode === "exit" ? 7 : null);
      assert.equal(Reflect.get(outcome, "signal"), mode === "exit" ? null : "SIGKILL");
      assert.throws(() => strictUtf8(response.stdout));
    }
  } finally {
    if (prior === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = prior;
    rmSync(root, { recursive: true, force: true });
  }
});

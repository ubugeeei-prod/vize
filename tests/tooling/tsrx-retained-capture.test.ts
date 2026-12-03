/** Prospective observer fault controls, never real product/native receipts. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { captureProcessWithFiles } from "../../tools/benchmarks/scripts/tsrx-observation/retained-process-capture.ts";
const key = "TSRX_OBSERVER_WORK_DEADLINE_MS",
  inherited = process.env[key];
if (inherited === undefined) process.env[key] = String(Date.now() + 120_000);
after(() => {
  if (inherited === undefined) delete process.env[key];
});

test("malformed GNU RSS retains immutable original exit and raw bytes before refusal", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrx-rss-before-parse-")),
    raw = join(root, "raw");
  const rss = join(raw, "gnu-time.txt"),
    outcome = join(raw, "invocation.json");
  const code =
    'require("node:fs").writeFileSync(process.argv[1],"Maximum resident set size (kbytes): not-a-number\\n");process.stdout.write(Buffer.from([255,0,97]));process.stderr.write(Buffer.from([254,0,98]));';
  const command = [process.execPath, "-e", code, rss];
  try {
    assert.throws(
      () =>
        captureProcessWithFiles({
          command,
          supervisor: command,
          cwd: root,
          env: {},
          rawDir: raw,
          stdoutFile: join(raw, "stdout.bin"),
          stderrFile: join(raw, "stderr.bin"),
          nativeOutcomeFile: outcome,
          rssFile: rss,
          observerTimeoutMs: 5000,
          phase: "typed malformed RSS",
        }),
      /RSS observation missing/u,
    );
    const result = JSON.parse(readFileSync(outcome, "utf8"));
    assert.equal(result.status, 0);
    assert.equal(result.signal, null);
    assert.equal(result.qualified, false);
    assert.equal(result.directClosed, true);
    assert.deepEqual(readFileSync(join(raw, "stdout.bin")), Buffer.from([255, 0, 97]));
    assert.deepEqual(readFileSync(join(raw, "stderr.bin")), Buffer.from([254, 0, 98]));
    assert.equal(readFileSync(rss, "utf8"), "Maximum resident set size (kbytes): not-a-number\n");
    assert(existsSync(join(raw, "guardian-group-result.json")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("expired fixed work budget refuses before launching or inventing a native outcome", () => {
  const root = mkdtempSync(join(tmpdir(), "tsrx-before-budget-")),
    raw = join(root, "raw");
  const previous = process.env[key];
  process.env[key] = String(Math.min(Number(previous), Date.now() + 20));
  const marker = join(root, "must-not-launch");
  const command = [
    process.execPath,
    "-e",
    'require("node:fs").writeFileSync(process.argv[1],"launched")',
    marker,
  ];
  try {
    assert.throws(
      () =>
        captureProcessWithFiles({
          command,
          supervisor: command,
          cwd: root,
          env: {},
          rawDir: raw,
          stdoutFile: join(raw, "stdout.bin"),
          stderrFile: join(raw, "stderr.bin"),
          observerTimeoutMs: 5000,
          phase: "typed expired fixed budget",
        }),
      /insufficient absolute work budget/u,
    );
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(join(raw, "native-outcome.json")), false);
    assert.equal(existsSync(join(raw, "guardian-request.json")), false);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    rmSync(root, { recursive: true, force: true });
  }
});

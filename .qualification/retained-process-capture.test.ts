import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { captureProcessWithFiles } from "./retained-process-capture.ts";
import { invokeCampaign, type InvocationContext } from "./cache-campaign-invocation.ts";
import { RetentionStore } from "./cache-campaign-retention.ts";
import { encoded, object, sha } from "./cache-campaign-schema.ts";
import { frozen } from "./cache-campaign-fixtures.ts";
import {
  fixtureCacheBytes,
  fixturePacket,
  rawFixtureStderr,
  rawFixtureStdout,
} from "./retained-process-fixture.ts";

const fixture = fileURLToPath(new URL("./retained-process-fixture.ts", import.meta.url));
function scope(run: (root: string) => void): void {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "retained-process-controls-")));
  const previous = process.env.CANON_KEY_WORK_DEADLINE_MS,
    previousPath = process.env.PATH;
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 300000);
  process.env.PATH = `${dirname(process.execPath)}:${previousPath ?? ""}`;
  try {
    run(root);
  } finally {
    if (previous === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = previous;
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    rmSync(root, { recursive: true, force: true });
  }
}
function record(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  object(value, "retained process outcome");
  return value;
}
function payloadEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("CANON_KEY_") && !name.startsWith("VIZE_PREFLIGHT_"),
    ),
  );
}

test("descriptor capture retains exact non-UTF8 bytes and native timeout outcome before decoding", () => {
  scope((root) => {
    for (const mode of ["--raw-normal", "--raw-timeout"]) {
      const rawDir = join(root, mode),
        command = [process.execPath, fixture, mode];
      const options = {
        command,
        supervisor: command,
        cwd: root,
        env: payloadEnvironment(),
        rawDir,
        stdoutFile: join(rawDir, "stdout.bin"),
        stderrFile: join(rawDir, "stderr.bin"),
        observerTimeoutMs: mode === "--raw-normal" ? 5000 : 750,
        phase: `typed-${mode}`,
      };
      const result = mode === "--raw-normal" ? captureProcessWithFiles(options) : undefined;
      if (!result)
        assert.throws(
          () => captureProcessWithFiles(options),
          /guardian launcher did not exit cleanly/u,
        );
      if (result) {
        assert.deepEqual(result.stdout, rawFixtureStdout);
        assert.deepEqual(result.stderr, rawFixtureStderr);
      }
      assert.deepEqual(readFileSync(join(rawDir, "stdout.bin")), rawFixtureStdout);
      assert.deepEqual(readFileSync(join(rawDir, "stderr.bin")), rawFixtureStderr);
      const outcome = record(join(rawDir, "native-outcome.json"));
      assert.equal(outcome.rawFileDescriptors, true);
      if (result) {
        assert.equal(outcome.status, result.status);
        assert.equal(outcome.signal, result.signal);
        assert.equal(outcome.error, result.error);
        assert.equal(outcome.elapsedNs, result.elapsedNs);
      }
      assert.deepEqual(outcome.environment, payloadEnvironment());
      assert.equal(outcome.directClosed, true);
      const group = record(join(rawDir, "guardian-group-result.json"));
      assert.equal(group.elapsedNs, outcome.elapsedNs);
      assert.equal(group.clockId, "node-hrtime-before-payload-spawn-to-direct-close-v1");
      if (mode === "--raw-normal") assert.equal(outcome.status, 7);
      else {
        assert.equal(outcome.status, null);
        assert.equal(outcome.signal, "SIGKILL");
        assert.match(String(outcome.error), /ETIMEDOUT/u);
      }
    }
  });
});

test("native status and raw RSS bytes survive malformed RSS decoding before any after-cache read", () => {
  scope((root) => {
    const rawDir = join(root, "rss"),
      rssFile = join(rawDir, "gnu-time.txt"),
      command = [process.execPath, fixture, "--malformed-rss", rssFile];
    assert.throws(
      () =>
        captureProcessWithFiles({
          command,
          supervisor: command,
          cwd: root,
          env: payloadEnvironment(),
          rawDir,
          stdoutFile: join(rawDir, "stdout.bin"),
          stderrFile: join(rawDir, "stderr.bin"),
          rssFile,
          observerTimeoutMs: 5000,
          phase: "typed-malformed-rss",
        }),
      /RSS observation missing/u,
    );
    const outcome = record(join(rawDir, "native-outcome.json"));
    assert.equal(outcome.status, 0);
    assert.equal(outcome.signal, null);
    assert.equal(outcome.error, null);
    assert.equal(outcome.rssFile, rssFile);
    assert.equal(
      readFileSync(rssFile, "utf8"),
      "Maximum resident set size (kbytes): not-a-number\n",
    );
    assert.deepEqual(readFileSync(join(rawDir, "stdout.bin")), rawFixtureStdout);
    assert(existsSync(join(rawDir, "rss-capture.json")));
    const oversized = join(root, "oversized"),
      oversizedCommand = [process.execPath, fixture, "--oversized"];
    assert.throws(
      () =>
        captureProcessWithFiles({
          command: oversizedCommand,
          supervisor: oversizedCommand,
          cwd: root,
          env: payloadEnvironment(),
          rawDir: oversized,
          stdoutFile: join(oversized, "stdout.bin"),
          stderrFile: join(oversized, "stderr.bin"),
          observerTimeoutMs: 5000,
          phase: "typed-oversized",
        }),
      /oversized raw file retained/u,
    );
    assert.equal(record(join(oversized, "native-outcome.json")).status, 0);
    assert.equal(statSync(join(oversized, "stdout.bin")).size, 33 * 1024 * 1024);
  });
});

test("corrupt first AFTER-cache snapshot preserves the prior native outcome raw row and original cache root", () => {
  scope((root) => {
    const corpus = join(root, "input"),
      output = join(root, "evidence");
    mkdirSync(corpus);
    mkdirSync(output);
    writeFileSync(join(corpus, "A.vue"), "<template />\n");
    writeFileSync(join(corpus, "tsconfig.json"), "{}\n");
    class CorruptFirstAfter extends RetentionStore {
      override put(_data: Uint8Array): never {
        throw new Error("corrupt first AFTER-cache snapshot");
      }
    }
    const context: InvocationContext = {
      plan: {
        ...frozen,
        corpus: {
          ...frozen.corpus,
          packetSha256: sha(encoded(fixturePacket)),
          errorCount: 0,
          warningCount: 0,
          fileCount: 1,
        },
      },
      corpus,
      output,
      backend: join(root, "unused-fixture-backend"),
      executables: { base: fixture, head: fixture },
      raw: [],
      baseline: undefined,
      retention: new CorruptFirstAfter(output),
    };
    try {
      assert.throws(
        () =>
          invokeCampaign(
            context,
            "check-1",
            "fresh",
            "candidate",
            0,
            "timing",
            0,
            join(output, "cache", "typed-fresh"),
          ),
        /corrupt first AFTER-cache/u,
      );
      assert.equal(context.raw.length, 1);
      const row = context.raw[0]!;
      assert.equal(row.exitCode, 0);
      assert.equal(row.signal, null);
      assert.equal(row.error, null);
      assert.equal(row.after, null);
      assert.match(row.cacheWitnessError ?? "", /corrupt first AFTER/u);
      assert(row.nativeOutcomePath);
      const outcome = record(row.nativeOutcomePath);
      assert.equal(outcome.status, 0);
      assert.equal(outcome.error, null);
      assert.deepEqual(JSON.parse(readFileSync(row.stdoutFile, "utf8")) as unknown, fixturePacket);
      assert.equal(record(join(row.rawDir, "invocation.json")).exitCode, 0);
      assert(existsSync(row.cacheRoot));
      assert.deepEqual(
        readFileSync(join(row.cacheRoot, "canon", "program.tsbuildinfo")),
        fixtureCacheBytes,
      );
    } finally {
      for (const row of context.raw) rmSync(row.cacheRoot, { recursive: true, force: true });
    }
  });
});

test("insufficient absolute work budget refuses before the native process is launched", () => {
  scope((root) => {
    process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 1000);
    const rawDir = join(root, "deadline"),
      command = [process.execPath, fixture, "--raw-normal"];
    assert.throws(
      () =>
        captureProcessWithFiles({
          command,
          supervisor: command,
          cwd: root,
          env: payloadEnvironment(),
          rawDir,
          stdoutFile: join(rawDir, "stdout.bin"),
          stderrFile: join(rawDir, "stderr.bin"),
          observerTimeoutMs: 5000,
          phase: "typed-deadline",
        }),
      /insufficient fixed work budget/u,
    );
    assert(!existsSync(join(rawDir, "native-outcome.json")));
    assert(!existsSync(join(rawDir, "guardian-request.json")));
    assert(!existsSync(join(rawDir, "stdout.bin")));
    assert(!existsSync(join(rawDir, "stderr.bin")));
  });
});

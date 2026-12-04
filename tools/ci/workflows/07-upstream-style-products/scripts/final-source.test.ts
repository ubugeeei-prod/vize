import assert from "node:assert/strict";
import fs, { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { decode, object, parse, run, sha } from "./literal-style-io.ts";
import {
  assertFinalSource,
  retainFinalSource,
  withFinalSource,
} from "./literal-style-final-source.ts";
function fixture(context: TestContext) {
  const parent = process.env.VIZE_UPSTREAM_FINAL_CONTROLS ?? tmpdir();
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "final-source-control-"));
  if (process.env.VIZE_UPSTREAM_FINAL_CONTROLS === undefined)
    context.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source"),
    setup = join(root, "setup");
  mkdirSync(source);
  const lock = Buffer.from("actual finite lock witness\n");
  writeFileSync(join(source, "Cargo.lock"), lock);
  run("git", ["init", "--initial-branch=main"], source, setup, "init");
  run("git", ["add", "Cargo.lock"], source, setup, "add");
  run(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "commit.gpgSign=false",
      "-c",
      "user.name=Source control",
      "-c",
      "user.email=source-control@example.invalid",
      "commit",
      "-m",
      "retain lock witness",
    ],
    source,
    setup,
    "commit",
  );
  const pair = decode(run("git", ["rev-parse", "HEAD", "HEAD^{tree}"], source, setup, "head"))
    .trim()
    .split("\n");
  const [sourceSha, sourceTree] = pair;
  assert(pair.length === 2 && sourceSha !== undefined && sourceTree !== undefined);
  assert(/^[a-f0-9]{40}$/.test(sourceSha) && /^[a-f0-9]{40}$/.test(sourceTree));
  return {
    root,
    source,
    context: { sourceSha, sourceTree, expectedLocks: { "Cargo.lock": sha(lock) } },
  };
}
await test("final retention preserves values and original errors and refuses dirty or unwritable post-state", async (testContext) => {
  const { root, source, context } = fixture(testContext);
  const value = { original: "value" };
  assert.equal(
    await withFinalSource(async () => value, source, join(root, "success"), context),
    value,
  );
  const state = (name: string) =>
    object(
      parse(readFileSync(join(root, name, "final-source-state.json"))),
      "actual retained state",
    );
  assert.equal(state("success").matchesExpected, true);
  const original = new Error("original work failure");
  const failedWork = async (): Promise<never> => {
    throw original;
  };
  await assert.rejects(
    withFinalSource(failedWork, source, join(root, "work-failure"), context),
    (error) => error === original,
  );
  assert.equal(state("work-failure").matchesExpected, true);
  writeFileSync(join(source, "Cargo.lock"), "changed bytes\n");
  await assert.rejects(withFinalSource(async () => value, source, join(root, "dirty"), context));
  assert.equal(state("dirty").matchesExpected, false);
  await assert.rejects(
    withFinalSource(failedWork, source, join(root, "dirty-failure"), context),
    (error) => error === original,
  );
  assert.equal(state("dirty-failure").matchesExpected, false);
  const blocked = join(root, "not-a-directory");
  writeFileSync(blocked, "retention and error receipt cannot be written here");
  const messages: string[] = [];
  const stderr = testContext.mock.method(process.stderr, "write", (message: unknown) => {
    assert(typeof message === "string");
    messages.push(message);
    return true;
  });
  await assert.rejects(
    withFinalSource(failedWork, source, blocked, context),
    (error) => error === original,
  );
  await assert.rejects(withFinalSource(async () => value, source, blocked, context));
  assert.equal(messages.length, 2);
  assert(messages.every((message) => message.includes("Final source verification failed")));
  stderr.mock.restore();
  const loggingError = new Error("stderr logging also failed");
  testContext.mock.method(process.stderr, "write", () => {
    throw loggingError;
  });
  await assert.rejects(
    withFinalSource(failedWork, source, blocked, context),
    (error) => error === original,
  );
  await assert.rejects(
    withFinalSource(async () => value, source, blocked, context),
    (error) => error !== loggingError,
  );
});
await test("an unwritable individual failure receipt cannot skip diff locks or aggregate refusal", (context) => {
  const f = fixture(context),
    artifacts = join(f.root, "blocked-one-receipt");
  mkdirSync(artifacts);
  mkdirSync(join(artifacts, "final-source-status.stdout.bin"));
  mkdirSync(join(artifacts, "final-source-status.file.json"));
  const state = retainFinalSource(f.source, artifacts, f.context);
  assert.equal(state.matchesExpected, false);
  assert(state.errors.some((message) => message.includes("failure receipt")));
  assert.equal(readFileSync(join(artifacts, "final-source-diff.stdout.bin")).length, 0);
  assert.equal(state.lockFiles["Cargo.lock"]?.actual, f.context.expectedLocks["Cargo.lock"]);
  assert.deepEqual(
    readFileSync(join(artifacts, "final-lock-Cargo.lock.bin")),
    readFileSync(join(f.source, "Cargo.lock")),
  );
  assert.equal(
    object(parse(readFileSync(join(artifacts, "final-source-state.json"))), "aggregate")
      .matchesExpected,
    false,
  );
});
await test("the same full finalization deadline refuses late lock reads writes and aggregate retention", (context) => {
  for (const phase of ["read", "write", "aggregate"]) {
    const f = fixture(context),
      artifacts = join(f.root, "late-" + phase);
    let late: number | undefined;
    const originalNow = Date.now;
    const clock = context.mock.method(Date, "now", () => late ?? originalNow());
    const originalRead = fs.readFileSync,
      originalWrite = fs.writeFileSync;
    const expire = (): void => {
      const start = object(
        parse(originalRead(join(artifacts, "final-source-started.json"))),
        "fixed deadline",
      );
      assert(typeof start.absoluteDeadline === "number");
      late = start.absoluteDeadline + 1;
    };
    const read = context.mock.method(
      fs,
      "readFileSync",
      (...args: Parameters<typeof fs.readFileSync>) => {
        const value = originalRead(...args);
        if (phase === "read" && args[0] === join(f.source, "Cargo.lock")) expire();
        return value;
      },
    );
    const write = context.mock.method(
      fs,
      "writeFileSync",
      (...args: Parameters<typeof fs.writeFileSync>) => {
        originalWrite(...args);
        if (
          (phase === "write" && args[0] === join(artifacts, "final-lock-Cargo.lock.bin")) ||
          (phase === "aggregate" && args[0] === join(artifacts, "final-source-state.json"))
        )
          expire();
      },
    );
    syncBuiltinESMExports();
    try {
      const state = retainFinalSource(f.source, artifacts, f.context);
      assert.equal(state.matchesExpected, false);
      assert.equal(state.deadlineExceeded, true);
      assert(state.completedAt >= state.absoluteDeadline);
      assert.throws(() => assertFinalSource(state));
      assert.equal(
        object(parse(originalRead(join(artifacts, "final-source-state.json"))), "late refusal")
          .matchesExpected,
        false,
      );
    } finally {
      read.mock.restore();
      write.mock.restore();
      clock.mock.restore();
      syncBuiltinESMExports();
    }
  }
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { runWithRetainedCapture } from "./capture-retention.ts";
import { decode, object, parse, run, sha } from "./literal-style-io.ts";
import { assertExecutedHelpers, assertObserverChanges, observerChanges } from "./source-guard.ts";

function root(): string {
  const folder = process.env.VIZE_UPSTREAM_FINAL_CONTROLS ?? tmpdir();
  mkdirSync(folder, { recursive: true });
  return mkdtempSync(join(folder, "controller-custody-"));
}
await test("capture credit requires retained raw bytes and digest while producer errors stay primary", () => {
  const directory = root();
  const capture = join(directory, "actual-capture.json");
  const raw = Buffer.from("complete original producer bytes\n");
  writeFileSync(capture, raw);
  for (const [index, failure] of [new Error("producer failed"), null, undefined].entries()) {
    const artifacts = join(directory, "failed-" + index);
    mkdirSync(artifacts);
    assert.throws(
      () =>
        runWithRetainedCapture(
          () => {
            throw failure;
          },
          capture,
          artifacts,
        ),
      (error) => error === failure,
    );
    assert.deepEqual(readFileSync(join(artifacts, "native-capture.raw.json")), raw);
    const receipt = object(
      parse(readFileSync(join(artifacts, "native-capture.file.json"))),
      "receipt",
    );
    assert.equal(receipt.sha256, sha(raw));
    assert.equal(receipt.producerErrorPreserved, true);
  }
  const artifacts = join(directory, "successful");
  mkdirSync(artifacts);
  assert.deepEqual(
    runWithRetainedCapture(() => {}, capture, artifacts),
    raw,
  );
  const receipt = object(
    parse(readFileSync(join(artifacts, "native-capture.file.json"))),
    "receipt",
  );
  assert.equal(receipt.bytes, raw.length);
  assert.equal(receipt.sha256, sha(raw));
  assert.equal(receipt.producerErrorPreserved, false);
});
await test("failed raw or receipt writes never qualify and even failed fallback logging preserves errors", (context) => {
  const directory = root();
  const capture = join(directory, "capture.json");
  writeFileSync(capture, "complete capture");
  const original = new Error("original producer failure");
  const logging = new Error("stderr also unavailable");
  context.mock.method(process.stderr, "write", () => {
    throw logging;
  });
  for (const file of ["native-capture.raw.json", "native-capture.file.json"]) {
    const artifacts = join(directory, file);
    mkdirSync(artifacts);
    mkdirSync(join(artifacts, file));
    assert.throws(
      () => runWithRetainedCapture(() => {}, capture, artifacts),
      (error) => error instanceof Error && error !== logging,
    );
    assert.throws(
      () =>
        runWithRetainedCapture(
          () => {
            throw original;
          },
          capture,
          artifacts,
        ),
      (error) => error === original,
    );
    if (file === "native-capture.raw.json") {
      const receipt = object(
        parse(readFileSync(join(artifacts, "native-capture.file.json"))),
        "failed receipt",
      );
      assert.equal(receipt.retentionFailed, true);
    } else
      assert.deepEqual(
        readFileSync(join(artifacts, "native-capture.raw.json")),
        readFileSync(capture),
      );
  }
  const blocked = join(directory, "not-a-directory");
  writeFileSync(blocked, "neither raw copy nor fallback receipt can be written");
  assert.throws(
    () =>
      runWithRetainedCapture(
        () => {
          throw original;
        },
        capture,
        blocked,
      ),
    (error) => error === original,
  );
  assert.throws(
    () => runWithRetainedCapture(() => {}, capture, blocked),
    (error) => error instanceof Error && error !== logging,
  );
});
await test("staged helper custody rejects changed executed bytes despite matching source pins", () => {
  const directory = root();
  const source = join(directory, "source");
  const executed = join(directory, "executed");
  const artifacts = join(directory, "artifacts");
  for (const path of [source, executed, artifacts]) mkdirSync(path);
  const name = "literal-style-io.ts";
  const bytes = Buffer.from("export const original = true;\n");
  const files = [{ name, sha256: sha(bytes) }];
  writeFileSync(join(source, name), bytes);
  writeFileSync(join(executed, name), bytes);
  assertExecutedHelpers(source, executed, files, artifacts);
  assert.deepEqual(readFileSync(join(artifacts, "executed-" + name + ".bin")), bytes);
  writeFileSync(join(executed, name), "export const changed = true;\n");
  assert.throws(
    () => assertExecutedHelpers(source, executed, files, artifacts),
    /executed helper differs/,
  );
  writeFileSync(join(executed, name), bytes);
  writeFileSync(join(source, name), "export const future = true;\n");
  assert.throws(
    () => assertExecutedHelpers(source, executed, files, artifacts),
    /source helper pin/,
  );
});
await test("observer boundary checks the forbidden old path of an actual identical-file rename", () => {
  const directory = root();
  const source = join(directory, "source");
  const artifacts = join(directory, "artifacts");
  mkdirSync(source);
  const git = (args: readonly string[], name: string): Buffer =>
    run("git", args, source, artifacts, name, process.env, { childTimeoutMs: 15000 });
  git(["init", "--initial-branch=main"], "init");
  writeFileSync(join(source, "production.ts"), "export const existing = true;\n");
  const commit = (name: string): void => {
    git(["add", "."], "add-" + name);
    git(
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "user.name=Source control",
        "-c",
        "user.email=source-control@example.invalid",
        "commit",
        "-m",
        name,
      ],
      "commit-" + name,
    );
  };
  commit("original");
  const baseline = decode(git(["rev-parse", "HEAD"], "original-head")).trim();
  const target = "tools/ci/workflows/07-upstream-style-products/scripts/renamed.ts";
  mkdirSync(dirname(join(source, target)), { recursive: true });
  renameSync(join(source, "production.ts"), join(source, target));
  commit("renamed");
  const changed = observerChanges(source, artifacts, baseline);
  assert.deepEqual([...changed].sort(), ["production.ts", target].sort());
  assertObserverChanges([target]);
  assert.throws(() => assertObserverChanges(changed), /owning source changed production.ts/);
});

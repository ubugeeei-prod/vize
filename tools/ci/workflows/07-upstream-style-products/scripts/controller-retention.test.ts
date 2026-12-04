import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { runWithRetainedCapture } from "./capture-retention.ts";
import { decode, object, parse, run, sha } from "./literal-style-io.ts";
import { assertExecutedHelpers, assertObserverChanges, observerChanges } from "./source-guard.ts";

function root(context: TestContext): string {
  const folder = process.env.VIZE_UPSTREAM_FINAL_CONTROLS ?? tmpdir();
  mkdirSync(folder, { recursive: true });
  const directory = mkdtempSync(join(folder, "controller-custody-"));
  if (process.env.VIZE_UPSTREAM_FINAL_CONTROLS === undefined)
    context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
await test("capture credit requires retained raw bytes and digest while producer errors stay primary", (context) => {
  const directory = root(context);
  const raw = Buffer.from("complete original producer bytes\n");
  for (const [index, failure] of [new Error("producer failed"), null, undefined].entries()) {
    const artifacts = join(directory, "failed-" + index);
    const capture = join(directory, "capture-" + index + ".json");
    mkdirSync(artifacts);
    assert.throws(
      () =>
        runWithRetainedCapture(
          () => {
            writeFileSync(capture, raw);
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
  const capture = join(directory, "successful-capture.json");
  mkdirSync(artifacts);
  assert.deepEqual(
    runWithRetainedCapture(() => writeFileSync(capture, raw), capture, artifacts),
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
  const directory = root(context);
  const original = new Error("original producer failure");
  const logging = new Error("stderr also unavailable");
  context.mock.method(process.stderr, "write", () => {
    throw logging;
  });
  for (const [index, file] of [
    "native-capture.raw.json",
    "native-capture.file.json",
    "not-a-directory",
  ].entries()) {
    for (const fails of [false, true]) {
      const label = index + "-" + String(fails);
      const artifacts = join(directory, "artifacts-" + label);
      const capture = join(directory, "capture-" + label + ".json");
      if (file === "not-a-directory") writeFileSync(artifacts, "blocked custody");
      else mkdirSync(artifacts);
      assert.throws(
        () =>
          runWithRetainedCapture(
            () => {
              writeFileSync(capture, "complete capture");
              if (file !== "not-a-directory") mkdirSync(join(artifacts, file));
              if (fails) throw original;
            },
            capture,
            artifacts,
          ),
        (error) => (fails ? error === original : error instanceof Error && error !== logging),
      );
      assert.equal(readFileSync(capture, "utf8"), "complete capture");
      if (file === "native-capture.file.json")
        assert.deepEqual(
          readFileSync(join(artifacts, "native-capture.raw.json")),
          readFileSync(capture),
        );
    }
  }
});
await test("preexisting capture or retained evidence is preserved and never attributed to a new attempt", (context) => {
  const directory = root(context);
  for (const [index, leaf] of [
    "capture.json",
    "native-capture.raw.json",
    "native-capture.file.json",
  ].entries()) {
    const folder = join(directory, String(index));
    mkdirSync(folder);
    const capture = join(folder, "capture.json");
    const witness = join(folder, leaf);
    writeFileSync(witness, "prior immutable evidence");
    let called = false;
    assert.throws(
      () =>
        runWithRetainedCapture(
          () => {
            called = true;
          },
          capture,
          folder,
        ),
      /fresh paths/,
    );
    assert.equal(called, false);
    assert.equal(readFileSync(witness, "utf8"), "prior immutable evidence");
  }
});
await test("staged helper custody rejects changed executed bytes despite matching source pins", (context) => {
  const directory = root(context);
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
await test("observer boundary checks the forbidden old path of an actual identical-file rename", (context) => {
  const directory = root(context);
  const source = join(directory, "source");
  const artifacts = join(directory, "artifacts");
  mkdirSync(source);
  const git = (args: readonly string[], name: string): Buffer =>
    run("git", args, source, artifacts, name, process.env, { childTimeoutMs: 15000 });
  git(["init", "--initial-branch=main"], "init");
  git(["config", "commit.gpgSign", "true"], "enable-signing");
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
        "commit.gpgSign=false",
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

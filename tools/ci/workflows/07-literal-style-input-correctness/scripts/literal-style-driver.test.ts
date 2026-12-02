import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareCapture, preserveNativeCapture, testSummary } from "./literal-style-driver.ts";
import { validateMetadata } from "./literal-style-creusot.ts";
import { withFinalSource } from "./literal-style-final-source.ts";
import { locks } from "./literal-style-pins.ts";
import {
  array,
  decode,
  integer,
  json,
  object,
  readJson,
  run,
  sha,
  string,
} from "./literal-style-io.ts";

const root = process.env.VIZE_LITERAL_SOURCE_ROOT;
if (root === undefined) throw new Error("Original reviewed source root is required");
const bundle = object(
  readJson(join(root, "crates/vize_atelier_sfc/tests/preprocessor_products/reference/bundle.json")),
  "frozen bundle",
);
const expected = json(bundle.expectedCapture);
function guardDirectory(name: string): string {
  const artifacts = process.env.VIZE_LITERAL_ARTIFACT_ROOT;
  return artifacts === undefined
    ? mkdtempSync(join(tmpdir(), "vize-literal-guard-"))
    : join(artifacts, "guards", name);
}
function packet(): Record<string, unknown> {
  const value = object(structuredClone(expected), "packet");
  for (const row of array(value.rows, "packet rows")) {
    const result = object(object(row, "row").result, "result");
    if (result.kind !== "output") continue;
    for (const name of ["mapped", "scopedMapped", "trimmedMapped"]) {
      const snapshot = object(result[name], "snapshot");
      snapshot.sourceMap = JSON.stringify(snapshot.sourceMap);
    }
  }
  return value;
}
test("complete frozen packet validates every output and refusal", () => {
  assert.deepEqual(compareCapture(packet(), expected), expected);
});
test("malformed, missing and altered full contracts fail closed", () => {
  const extra = packet();
  extra.unexpected = true;
  assert.throws(() => compareCapture(extra, expected));
  const missing = packet();
  array(missing.rows, "rows").pop();
  assert.throws(() => compareCapture(missing, expected));
  const duplicate = packet();
  const rows = array(duplicate.rows, "rows");
  rows.splice(1, 1, rows.at(0));
  assert.throws(() => compareCapture(duplicate, expected));
  const altered = packet();
  const first = object(array(altered.rows, "rows").at(0), "first row");
  object(object(first.result, "result").plain, "plain").code = ".card { padding: 2px; }";
  assert.throws(() => compareCapture(altered, expected));
  const wrongMap = packet();
  const mapped = object(
    object(object(array(wrongMap.rows, "rows").at(0), "row").result, "result").mapped,
    "mapped",
  );
  mapped.sourceMap = JSON.stringify({
    version: 3,
    file: "Original.vue",
    sources: ["Original.vue"],
    sourcesContent: ["wrong"],
    names: [],
    mappings: "AAAA",
  });
  assert.throws(() => compareCapture(wrongMap, expected));
  const wrongRefusal = packet();
  object(
    object(object(array(wrongRefusal.rows, "rows").at(9), "row").result, "result").issue,
    "issue",
  ).code = "statement";
  assert.throws(() => compareCapture(wrongRefusal, expected));
  const fallback = packet();
  object(object(array(fallback.rows, "rows").at(0), "row").result, "result").fallbackCount = 1;
  assert.throws(() => compareCapture(fallback, expected));
});
test("failed invalid-UTF8 process preserves raw bytes and status before decode", () => {
  const custody = guardDirectory("failure");
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "literal-style-process-fixture.ts");
  assert.throws(
    () => run(process.execPath, [fixture], custody, custody, "failure"),
    /process failed/,
  );
  assert.deepEqual(readFileSync(join(custody, "failure.stdout.bin")), Buffer.from([0xff]));
  assert.deepEqual(readFileSync(join(custody, "failure.stderr.bin")), Buffer.from([0xfe]));
  const status = object(readJson(join(custody, "failure.status.json")), "raw process status");
  assert.equal(status.status, 23);
  assert.equal(status.signal, null);
});
test("failed producer retains partial capture and its original nonzero process status", () => {
  const custody = guardDirectory("capture");
  const capture = join(custody, "native-capture.raw.json");
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "literal-style-process-fixture.ts");
  assert.throws(() => {
    try {
      run(process.execPath, [fixture], custody, custody, "native-capture", {
        ...process.env,
        VIZE_LITERAL_PROCESS_PARTIAL_CAPTURE: capture,
      });
    } finally {
      preserveNativeCapture(capture, custody);
    }
  }, /process failed/);
  assert.deepEqual(readFileSync(join(custody, "native-capture.bin")), Buffer.from([0xff, 0x00]));
  assert.equal(
    object(readJson(join(custody, "native-capture.status.json")), "original producer status")
      .status,
    23,
  );
  assert.equal(
    object(readJson(join(custody, "native-capture.file.json")), "capture custody")
      .producerStatusFile,
    "native-capture.status.json",
  );
});
test("timed-out processes retain partial raw output and respect the absolute work bound", () => {
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "literal-style-process-fixture.ts");
  for (const limit of ["child", "work"] as const) {
    const custody = guardDirectory(`timeout-${limit}`);
    const capture = join(custody, "native-capture.raw.json");
    const startedAt = Date.now();
    assert.throws(() => {
      try {
        run(
          process.execPath,
          [fixture],
          custody,
          custody,
          "native-capture",
          {
            ...process.env,
            VIZE_LITERAL_PROCESS_PARTIAL_CAPTURE: capture,
            VIZE_LITERAL_PROCESS_TIMEOUT: "1",
          },
          {
            childTimeoutMs: limit === "child" ? 2000 : 10000,
            absoluteDeadlineMs: startedAt + (limit === "work" ? 2000 : 10000),
          },
        );
      } finally {
        preserveNativeCapture(capture, custody);
      }
    }, /process failed/);
    assert.deepEqual(readFileSync(join(custody, "native-capture.stdout.bin")), Buffer.from([0xff]));
    assert.deepEqual(readFileSync(join(custody, "native-capture.stderr.bin")), Buffer.from([0xfe]));
    assert.deepEqual(readFileSync(join(custody, "native-capture.bin")), Buffer.from([0xff, 0x00]));
    const status = object(readJson(join(custody, "native-capture.status.json")), "timeout status");
    assert.equal(status.timedOut, true);
    assert.equal(status.status, null);
    assert.equal(status.signal, "SIGKILL");
    assert.equal(status.ownerStatus, 124);
    const receipt = object(
      readJson(join(custody, "native-capture.started.json")),
      "started receipt",
    );
    assert.equal(receipt.absoluteDeadline, startedAt + (limit === "work" ? 2000 : 10000));
    assert.equal(
      receipt.deadline,
      Math.min(
        integer(receipt.absoluteDeadline, "absolute deadline"),
        integer(receipt.startedAt, "child started") +
          integer(receipt.childTimeout, "child timeout"),
      ),
    );
    assert(existsSync(join(custody, "native-capture.child-started.json")));
  }
  const expired = guardDirectory("timeout-expired");
  assert.throws(
    () =>
      run(process.execPath, [fixture], expired, expired, "expired", process.env, {
        absoluteDeadlineMs: Date.now() - 1,
      }),
    /process failed/,
  );
  assert.equal(readFileSync(join(expired, "expired.stdout.bin")).length, 0);
  assert.equal(readFileSync(join(expired, "expired.stderr.bin")).length, 0);
  assert(!existsSync(join(expired, "expired.child-started.json")));
  assert.equal(
    object(readJson(join(expired, "expired.status.json")), "expired status").timedOut,
    true,
  );
});
test("locked metadata requires exact graph counts, pin19 and the owning Creusot path", () => {
  const id = "registry+https://github.com/rust-lang/crates.io-index#pin-project-lite@0.2.19";
  const pin = {
    id,
    name: "pin-project-lite",
    version: "0.2.19",
    source: "registry+https://github.com/rust-lang/crates.io-index",
  };
  const valid = { packages: [pin], resolve: { nodes: [{ id, deps: [] }] } };
  assert.equal(object(validateMetadata(valid, 1), "metadata result").pinProjectLite, "0.2.19");
  assert.throws(() => validateMetadata(valid, 2));
  assert.throws(() => validateMetadata({ ...valid, packages: [{ ...pin, version: "0.2.18" }] }, 1));
  assert.throws(() =>
    validateMetadata({ ...valid, resolve: { nodes: [{ id, deps: [{ pkg: "foreign" }] }] } }, 1),
  );
  const standard = "/owner/creusot-context/creusot-std";
  const stdId = "path+file:///owner/creusot-context/creusot-std#0.14.0";
  const std = {
    id: stdId,
    name: "creusot-std",
    version: "0.14.0",
    source: null,
    manifest_path: join(standard, "Cargo.toml"),
  };
  const context = {
    packages: [pin, std],
    resolve: {
      nodes: [
        { id, deps: [] },
        { id: stdId, deps: [] },
      ],
    },
  };
  assert.equal(
    object(validateMetadata(context, 2, standard), "Creusot metadata").creusotStdPath,
    standard,
  );
  assert.throws(() =>
    validateMetadata(
      { ...context, packages: [pin, { ...std, manifest_path: "/unlocked/substitute/Cargo.toml" }] },
      2,
      standard,
    ),
  );
});
test("Rustdoc requires both exact retained groups and the named compile-fail without extra results", () => {
  const fixture = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "literal-style-neutral-doc.fixture.txt"),
  );
  assert.equal(sha(fixture), "6efd20f8a88f7b33438a89a9f830b4d078a41cad56c333f152dbb4ddabf331a1");
  testSummary(fixture, 1, 0, "neutral-doc");
  const output = fixture.toString("utf8");
  for (const malformed of [
    output.replace(
      "test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out;",
      "",
    ),
    output + "\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;\n",
    output.replace("1 filtered out;", "2 filtered out;"),
    output.replace("86 filtered out;", "85 filtered out;"),
    output.replace("1 passed;", "0 passed;"),
    output.replace("0 failed;", "1 failed;"),
    output.replace("0 ignored;", "1 ignored;"),
    output.replace("compile fail ... ok", "compile fail ... FAILED"),
    output.replace("style::end_scoped::EndScopedRuleProgram", "style::unrelated::OtherProof"),
    output + "\ntest unrelated_test ... ok\n",
    output + "\ntest result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out;\n",
    output.replace("running 0 tests", "running 1 test"),
  ])
    assert.throws(() => testSummary(Buffer.from(malformed), 1, 0, "neutral-doc"));
  assert.throws(() => testSummary(fixture, 2, 0, "neutral-doc"));
  assert.throws(() => testSummary(fixture, 1, 1, "neutral-doc"));
});
test("exit-zero parents with live delayed-write descendants cannot qualify raw output", async () => {
  const custody = guardDirectory("descendant");
  const marker = join(custody, "descendant");
  const fixture = join(
    dirname(fileURLToPath(import.meta.url)),
    "literal-style-descendant-fixture.ts",
  );
  assert.throws(
    () =>
      run(process.execPath, [fixture], custody, custody, "parent", {
        ...process.env,
        VIZE_LITERAL_DESCENDANT_MARKER: marker,
      }),
    /process failed/,
  );
  const status = object(readJson(join(custody, "parent.status.json")), "descendant refusal");
  assert.equal(status.status, 0);
  assert.equal(status.signal, null);
  assert.equal(status.ownerStatus, 1);
  assert.equal(status.timedOut, false);
  assert.equal(status.groupDrained, false);
  assert.equal(status.forcedCleanup, true);
  assert(existsSync(marker + ".started"));
  await new Promise<void>((resolve) => setTimeout(resolve, 1200));
  assert(!existsSync(marker + ".late"));
  const stdout = readFileSync(join(custody, "parent.stdout.bin"));
  const stderr = readFileSync(join(custody, "parent.stderr.bin"));
  assert.deepEqual(stdout, Buffer.from([0xff]));
  assert.deepEqual(stderr, Buffer.from([0xfe]));
  assert.equal(sha(stdout), status.stdoutSha256);
  assert.equal(sha(stderr), status.stderrSha256);
});
test("final source and every lock are retained on work failure and dirty source cannot publish success", async () => {
  const custody = guardDirectory("final-source");
  const source = join(custody, "source");
  mkdirSync(source, { recursive: true });
  const expectedLocks: Record<string, string> = {};
  for (const [index, path] of Object.keys(locks).entries()) {
    const file = join(source, path);
    mkdirSync(dirname(file), { recursive: true });
    const bytes = Buffer.from(`fixture lock ${index}\n`);
    writeFileSync(file, bytes);
    expectedLocks[path] = sha(bytes);
  }
  const commands = join(custody, "commands");
  run("git", ["init", "-q"], source, commands, "init");
  run("git", ["add", "."], source, commands, "add");
  run(
    "git",
    [
      "-c",
      "user.name=Source fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-qm",
      "fixture",
    ],
    source,
    commands,
    "commit",
  );
  const identity = decode(
    run("git", ["rev-parse", "HEAD", "HEAD^{tree}"], source, commands, "identity"),
  )
    .trim()
    .split("\n");
  const context = {
    sourceSha: string(identity.at(0), "fixture source"),
    sourceTree: string(identity.at(1), "fixture tree"),
    expectedLocks,
    // Post-state capture has its own bounded packaging allocation after work.
    workDeadlineMs: Date.now() - 1,
  };
  const clean = join(custody, "clean");
  assert.equal(await withFinalSource(async () => "complete", source, clean, context), "complete");
  assert.equal(
    object(readJson(join(clean, "final-source-state.json")), "clean post-state").matchesExpected,
    true,
  );
  for (const path of Object.keys(expectedLocks))
    assert.equal(
      sha(readFileSync(join(clean, "final-lock-" + path.replaceAll("/", "-") + ".bin"))),
      expectedLocks[path],
    );
  writeFileSync(join(source, "Cargo.lock"), "changed\n");
  unlinkSync(join(source, "crates/vize_incremental/providers/graph/Cargo.lock"));
  writeFileSync(join(source, "untracked.txt"), "unexpected\n");
  const original = new Error("original work failure");
  const failed = join(custody, "failed");
  await assert.rejects(
    withFinalSource(
      async () => {
        throw original;
      },
      source,
      failed,
      context,
    ),
    (error: unknown) => error === original,
  );
  const retained = object(
    readJson(join(failed, "final-source-state.json")),
    "failed work post-state",
  );
  assert.equal(retained.matchesExpected, false);
  assert.equal(Object.keys(object(retained.lockFiles, "all four lock attempts")).length, 4);
  assert.equal(readFileSync(join(failed, "final-lock-Cargo.lock.bin"), "utf8"), "changed\n");
  assert.equal(
    object(
      readJson(
        join(failed, "final-lock-crates-vize_incremental-providers-graph-Cargo.lock.file.json"),
      ),
      "missing lock receipt",
    ).complete,
    false,
  );
  assert(
    readFileSync(join(failed, "final-source-status.stdout.bin"), "utf8").includes("untracked.txt"),
  );
  assert(readFileSync(join(failed, "final-source-diff.stdout.bin")).length > 0);
  const rejected = join(custody, "success-rejected");
  await assert.rejects(
    withFinalSource(async () => "would otherwise pass", source, rejected, context),
    /complete final source/,
  );
  assert.equal(
    object(readJson(join(rejected, "final-source-state.json")), "rejected post-state")
      .matchesExpected,
    false,
  );
});

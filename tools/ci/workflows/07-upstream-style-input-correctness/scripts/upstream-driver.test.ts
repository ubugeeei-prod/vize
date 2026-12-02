import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareRecords, referenceContract, syntheticRecords } from "./upstream-contracts.ts";
import { commands, plannedCounts, unitTests } from "./upstream-protocol.ts";
import { selectedSummary } from "./upstream-summary.ts";
import { validateMetadata } from "./literal-style-creusot.ts";
import { withFinalSource } from "./literal-style-final-source.ts";
import { array, decode, object, readJson, run, sha, string } from "./literal-style-io.ts";
import { locks, referenceSha256 } from "./literal-style-pins.ts";

const source = process.env.VIZE_UPSTREAM_TEST_ROOT;
const artifacts = process.env.VIZE_UPSTREAM_TEST_ARTIFACTS;
if (source === undefined || artifacts === undefined)
  throw new Error("Controlled source/artifacts required");
const here = dirname(fileURLToPath(import.meta.url));
const temporaryRoot = join(artifacts, "synthetic-temporary-sfcs");
const directory = (name: string): string => join(artifacts, "guards", name);
function packet(): Record<string, unknown> {
  return object(structuredClone(syntheticRecords(temporaryRoot)), "synthetic packet");
}
test("the full frozen request contract includes canonical jobs, policies, versions and required binding data", () => {
  const bytes = readFileSync(
    join(source, "tools/ci/workflows/07-upstream-style-input-correctness/scripts/reference.json"),
  );
  assert.equal(sha(bytes), referenceSha256);
  assert.deepEqual(
    readJson(
      join(source, "tools/ci/workflows/07-upstream-style-input-correctness/scripts/reference.json"),
    ),
    { contract: referenceContract(), counts: plannedCounts },
  );
  compareRecords(packet(), temporaryRoot);
  assert.equal(Object.keys(packet()).length, 41);
  assert.equal(commands.length, 2);
});
test("missing binding, changed source/order/span/policy/version and foreign temporary paths fail closed", () => {
  const absent = packet();
  delete absent["unit-bindings"];
  assert.throws(() => compareRecords(absent, temporaryRoot));
  const source = packet();
  object(array(object(source["cli-scss-0"], "packet").referenceJobs, "jobs").at(0), "job").source =
    "rewritten";
  assert.throws(() => compareRecords(source, temporaryRoot));
  const attrs = packet();
  array(
    object(array(object(attrs["unit-alias-layout"], "packet").facts, "facts").at(0), "fact").attrs,
    "attrs",
  ).reverse();
  assert.throws(() => compareRecords(attrs, temporaryRoot));
  const span = packet();
  array(
    object(array(object(span["unit-bindings"], "packet").calls, "calls").at(0), "call").argument,
    "argument",
  )[0] = 0;
  assert.throws(() => compareRecords(span, temporaryRoot));
  const stale = packet();
  object(
    array(object(stale["unit-versions"], "packet").foreign, "foreign").at(1),
    "foreign result",
  ).result = { Ok: ".card {}" };
  assert.throws(() => compareRecords(stale, temporaryRoot));
  const policy = packet();
  object(policy["cli-policy-external"], "policy").native = { kind: "input" };
  assert.throws(() => compareRecords(policy, temporaryRoot));
  const order = packet();
  object(
    array(object(order["cli-aliases"], "packet").nativePending, "pending").at(0),
    "pending row",
  ).index = 0;
  assert.throws(() => compareRecords(order, temporaryRoot));
  const escaped = packet();
  object(escaped["cli-plain-css"], "packet").temporaryDirectory = "/foreign";
  assert.throws(() => compareRecords(escaped, temporaryRoot));
  const extra = packet();
  object(extra["cli-malformed"], "packet").unknown = true;
  assert.throws(() => compareRecords(extra, temporaryRoot));
});
test("selected test summaries require every exact name including the non-skipped binding law", () => {
  const stdout = Buffer.from(
    "running 5 tests\n" +
      unitTests.map((name) => `test ${name} ... ok`).join("\n") +
      "\ntest result: ok. 5 passed; 0 failed; 0 ignored; 0 measured; 37 filtered out; finished in 0.01s\n",
  );
  assert.equal(object(selectedSummary(stdout, unitTests), "selected summary").passed, 5);
  for (const text of [
    stdout.toString().replace(unitTests.at(4) ?? "missing", "other_test"),
    stdout.toString().replace("5 passed", "4 passed"),
    stdout.toString().replace("0 ignored", "1 ignored"),
    stdout.toString() +
      "test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out;\n",
    "",
  ])
    assert.throws(() => selectedSummary(Buffer.from(text), unitTests));
});
test("locked metadata requires exact graphs, pin19 and the owning Creusot path", () => {
  const id = "registry+https://github.com/rust-lang/crates.io-index#pin-project-lite@0.2.19";
  const pin = {
    id,
    name: "pin-project-lite",
    version: "0.2.19",
    source: "registry+https://github.com/rust-lang/crates.io-index",
  };
  const valid = { packages: [pin], resolve: { nodes: [{ id, deps: [] }] } };
  assert.equal(object(validateMetadata(valid, 1), "metadata").pinProjectLite, "0.2.19");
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
  assert.equal(object(validateMetadata(context, 2, standard), "Creusot").creusotStdPath, standard);
  assert.throws(() =>
    validateMetadata(
      { ...context, packages: [pin, { ...std, manifest_path: "/foreign/Cargo.toml" }] },
      2,
      standard,
    ),
  );
});
test("failed invalid UTF8 children retain raw bytes and their actual nonzero status", () => {
  const custody = directory("failure");
  assert.throws(
    () =>
      run(
        process.execPath,
        [join(here, "literal-style-process-fixture.ts")],
        custody,
        custody,
        "failure",
      ),
    /process failed/,
  );
  assert.deepEqual(readFileSync(join(custody, "failure.stdout.bin")), Buffer.from([0xff]));
  assert.deepEqual(readFileSync(join(custody, "failure.stderr.bin")), Buffer.from([0xfe]));
  assert.equal(object(readJson(join(custody, "failure.status.json")), "failed status").status, 23);
});
test("partial capture survives a producer failure without replacing its status", () => {
  const custody = directory("partial");
  const capture = join(custody, "capture.raw.json");
  assert.throws(
    () =>
      run(
        process.execPath,
        [join(here, "literal-style-process-fixture.ts")],
        custody,
        custody,
        "producer",
        { ...process.env, VIZE_LITERAL_PROCESS_PARTIAL_CAPTURE: capture },
      ),
    /process failed/,
  );
  const bytes = readFileSync(capture);
  writeFileSync(join(custody, "capture.bin"), bytes);
  assert.deepEqual(bytes, Buffer.from([0xff, 0x00]));
  assert.equal(
    object(readJson(join(custody, "producer.status.json")), "original status").status,
    23,
  );
});
test("child and absolute work deadlines preserve partial stdout stderr capture and timeout receipts", () => {
  for (const limit of ["child", "work"] as const) {
    const custody = directory(`timeout-${limit}`);
    const capture = join(custody, "capture.raw.json");
    assert.throws(
      () =>
        run(
          process.execPath,
          [join(here, "literal-style-process-fixture.ts")],
          custody,
          custody,
          "producer",
          {
            ...process.env,
            VIZE_LITERAL_PROCESS_PARTIAL_CAPTURE: capture,
            VIZE_LITERAL_PROCESS_TIMEOUT: "1",
          },
          {
            childTimeoutMs: limit === "child" ? 2000 : 10000,
            absoluteDeadlineMs: Date.now() + (limit === "work" ? 2000 : 10000),
          },
        ),
      /process failed/,
    );
    assert.deepEqual(readFileSync(capture), Buffer.from([0xff, 0x00]));
    assert.deepEqual(readFileSync(join(custody, "producer.stdout.bin")), Buffer.from([0xff]));
    assert.deepEqual(readFileSync(join(custody, "producer.stderr.bin")), Buffer.from([0xfe]));
    const status = object(readJson(join(custody, "producer.status.json")), "timeout");
    assert.equal(status.timedOut, true);
    assert.equal(status.status, null);
    assert.equal(status.signal, "SIGKILL");
    assert.equal(status.ownerStatus, 124);
  }
  const custody = directory("expired");
  assert.throws(
    () =>
      run(
        process.execPath,
        [join(here, "literal-style-process-fixture.ts")],
        custody,
        custody,
        "expired",
        process.env,
        { absoluteDeadlineMs: Date.now() - 1 },
      ),
    /process failed/,
  );
  assert.equal(readFileSync(join(custody, "expired.stdout.bin")).length, 0);
  assert(!existsSync(join(custody, "expired.child-started.json")));
});
test("exit-zero parent with a live delayed writer is refused and never qualifies forced cleanup", async () => {
  const custody = directory("descendant");
  const marker = join(custody, "descendant");
  assert.throws(
    () =>
      run(
        process.execPath,
        [join(here, "literal-style-descendant-fixture.ts")],
        custody,
        custody,
        "parent",
        { ...process.env, VIZE_LITERAL_DESCENDANT_MARKER: marker },
      ),
    /process failed/,
  );
  const status = object(readJson(join(custody, "parent.status.json")), "group refusal");
  assert.equal(status.status, 0);
  assert.equal(status.ownerStatus, 1);
  assert.equal(status.groupDrained, false);
  assert.equal(status.forcedCleanup, true);
  assert(existsSync(marker + ".started"));
  await new Promise<void>((resolve) => setTimeout(resolve, 1200));
  assert(!existsSync(marker + ".late"));
  assert.equal(sha(readFileSync(join(custody, "parent.stdout.bin"))), status.stdoutSha256);
});
test("finally retains all four locks on failure and prevents success on changed missing or untracked source", async () => {
  const custody = directory("final-source");
  const source = join(custody, "source");
  const commands = join(custody, "commands");
  mkdirSync(source, { recursive: true });
  const expectedLocks: Record<string, string> = {};
  for (const [index, path] of Object.keys(locks).entries()) {
    const file = join(source, path);
    mkdirSync(dirname(file), { recursive: true });
    const bytes = Buffer.from(`fixture ${index}\n`);
    writeFileSync(file, bytes);
    expectedLocks[path] = sha(bytes);
  }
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
    sourceSha: string(identity.at(0), "fixture commit"),
    sourceTree: string(identity.at(1), "fixture tree"),
    expectedLocks,
    workDeadlineMs: Date.now() - 1,
  };
  assert.equal(
    await withFinalSource(async () => "ok", source, join(custody, "clean"), context),
    "ok",
  );
  writeFileSync(join(source, "Cargo.lock"), "changed\n");
  unlinkSync(join(source, "crates/vize_incremental/providers/graph/Cargo.lock"));
  writeFileSync(join(source, "untracked.txt"), "extra\n");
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
  const retained = object(readJson(join(failed, "final-source-state.json")), "post-state");
  assert.equal(retained.matchesExpected, false);
  assert.equal(Object.keys(object(retained.lockFiles, "all locks")).length, 4);
  assert.equal(readFileSync(join(failed, "final-lock-Cargo.lock.bin"), "utf8"), "changed\n");
  await assert.rejects(
    withFinalSource(async () => "would pass", source, join(custody, "rejected"), context),
    /complete final source/,
  );
});

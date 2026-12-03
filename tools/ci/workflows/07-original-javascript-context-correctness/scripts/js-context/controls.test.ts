import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cargoMessages, retainRlibs, selectArtifacts } from "./artifacts.ts";
import { cleanGroup, validateList, validateRuntime, type Result } from "./custody.ts";
import { validateCompiler } from "./diagnostics.ts";
import { here, plan, requireReviewed, verifyDocumentation } from "./protocol.ts";
import {
  copyLinkedElf,
  linkedElf,
  positiveLinkRecipe,
  requireNativeLinkInputs,
  retainNativeLinkInputs,
  validatePositiveExecution,
} from "./linked.ts";
import { prepareEvidenceDirectory } from "./evidence-directory.ts";
import { sourceState } from "./source-state.ts";
import { array, parse, record, utf8 } from "./values.ts";
const raw: unknown = JSON.parse(readFileSync(join(here, "protocol.json"), "utf8"));
function clone(): Record<string, unknown> {
  return record(structuredClone(raw), "fixture plan");
}
test("exact frozen27 runtime and seven paired documentation controls are bound", () => {
  const selected = plan();
  assert.equal(selected.runtimeNames.length, 27);
  assert.equal(selected.cases.length, 7);
  positiveLinkRecipe(selected.raw.positiveLinkRecipeSha256);
  verifyDocumentation(join(here, "../../../../../.."), selected.cases);
  assert.equal(typeof selected.reviewed, "boolean");
});
test("missing duplicate foreign runtime names and incorrect negative target causes refuse", () => {
  for (const mutate of [
    (row: Record<string, unknown>) => {
      row.runtimeNames = [];
    },
    (row: Record<string, unknown>) => {
      row.source = {};
    },
    (row: Record<string, unknown>) => {
      row.compileCases = [];
    },
    (row: Record<string, unknown>) => {
      row.runtimeCounts = { total: 26 };
    },
    (row: Record<string, unknown>) => {
      row.sourceSuccessorSha256 = "0".repeat(64);
    },
    (row: Record<string, unknown>) => {
      row.sourcePaths = array(row.sourcePaths, "source paths").slice(0, 13);
    },
    (row: Record<string, unknown>) => {
      row.locks = [];
    },
    (row: Record<string, unknown>) => {
      record(row.inverse, "inverse").sha256 = "0".repeat(64);
    },
  ]) {
    const row = clone();
    mutate(row);
    assert.throws(() => plan(row));
  }
});
test("unreviewed admission stops before any provider or compiler", () => {
  assert.throws(() => requireReviewed(false), /Unreviewed protocol/);
  requireReviewed(true);
});
test("exact named list closure rejects omission duplication and unknown output", () => {
  const valid = Buffer.from("a: test\nb: test\n\n2 tests, 0 benchmarks\n");
  validateList(valid, ["a", "b"]);
  for (const value of [
    "a: test\n1 tests, 0 benchmarks\n",
    "a: test\na: test\n2 tests, 0 benchmarks\n",
    "a: test\nb: test\nunclassified\n2 tests, 0 benchmarks\n",
  ])
    assert.throws(() => validateList(Buffer.from(value), ["a", "b"]));
});
test("one runtime cannot qualify through skipped failed unrelated or multiple summaries", () => {
  const valid =
    "running 1 test\ntest a ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 42 filtered out; finished in 0.01s\n";
  validateRuntime(Buffer.from(valid), "a");
  for (const value of [
    valid.replace("... ok", "... ignored"),
    valid.replace("test a", "test b"),
    valid.replace("0 failed", "1 failed"),
    valid + valid,
  ])
    assert.throws(() => validateRuntime(Buffer.from(value), "a"));
});
test("expected rustc exit1 still requires clean drained group and exact actual terminal", () => {
  const valid = {
    exitCode: 1,
    signal: null,
    spawnError: null,
    budgetExhaustedBeforeSpawn: false,
    groupFinalization: { forcedCleanup: false, drained: true, termSent: false, killSent: false },
  };
  cleanGroup(valid, 1);
  for (const group of [
    { ...valid.groupFinalization, forcedCleanup: true },
    { ...valid.groupFinalization, drained: false },
    { ...valid.groupFinalization, killSent: true },
  ])
    assert.throws(() => cleanGroup({ ...valid, groupFinalization: group }, 1));
  for (const changes of [
    { exitCode: 0 },
    { exitCode: 124 },
    { signal: "SIGKILL" },
    { spawnError: "ENOENT" },
    { budgetExhaustedBeforeSpawn: true },
  ])
    assert.throws(() => cleanGroup({ ...valid, ...changes }, 1));
});
test("raw invalid UTF8 is refused and never silently normalized", () => {
  assert.throws(() => utf8(Buffer.from([255])));
  assert.throws(() => parse(Buffer.from([239, 187, 191, 123, 125])));
});
test("Cargo reason error and unsuccessful or duplicate completion cannot qualify", () => {
  const valid = Buffer.from('{"reason":"build-finished","success":true}');
  assert.deepEqual(cargoMessages(valid), []);
  for (const text of [
    '{"reason":"build-finished","success":false}',
    '{"reason":"unknown"}',
    '{"reason":"compiler-message","message":{"level":"error"}}',
    '{"reason":"build-finished","success":true}\n{"reason":"build-finished","success":true}',
    "not JSON",
  ])
    assert.throws(() => cargoMessages(Buffer.from(text)));
});
test("exact ownership compiler rejection requires source-owned span and refuses dependency failures", () => {
  const directory = mkdtempSync(join(tmpdir(), "js-context-validator-"));
  try {
    const item = plan().cases[0];
    assert.ok(item);
    const fixture = join(directory, "consumer.rs"),
      emitted = join(directory, "libfixture.rmeta");
    const source = readFileSync(join(here, item.negative), "utf8");
    writeFileSync(fixture, source);
    const start = Buffer.byteLength(source.slice(0, source.indexOf(item.target))),
      end = start + Buffer.byteLength(item.target);
    const before = source.slice(0, source.indexOf(item.target)),
      line = before.split("\n").length,
      column = (before.split("\n").at(-1)?.length ?? 0) + 1;
    const span = {
      file_name: fixture,
      byte_start: start,
      byte_end: end,
      line_start: line,
      line_end: line,
      column_start: column,
      column_end: column + item.target.length,
      is_primary: true,
      text: [
        {
          text: source.split("\n")[line - 1],
          highlight_start: column,
          highlight_end: column + item.target.length,
        },
      ],
    };
    const diagnostic = {
      $message_type: "diagnostic",
      level: "error",
      message: "private fields",
      code: { code: "E0451", explanation: null },
      spans: [span],
      children: [],
    };
    const ending = {
      $message_type: "diagnostic",
      level: "error",
      message: "aborting due to 1 previous error",
      code: null,
      spans: [],
      children: [],
    };
    const result = (rows: unknown[]): Result => ({
      stdout: Buffer.alloc(0),
      stderr: Buffer.from(rows.map((row) => JSON.stringify(row)).join("\n")),
      status: { exitCode: 1, signal: null, spawnError: null },
      supervision: {},
    });
    validateCompiler(result([diagnostic, ending]), item, fixture, emitted, false);
    for (const changed of [
      { ...diagnostic, code: { code: "E0433" } },
      { ...diagnostic, spans: [{ ...span, file_name: "foreign.rs" }] },
      { ...diagnostic, spans: [] },
      {
        ...diagnostic,
        children: [
          {
            level: "error",
            message: "dependency",
            code: { code: "E0432" },
            spans: [],
            children: [],
          },
        ],
      },
    ])
      assert.throws(() =>
        validateCompiler(result([changed, ending]), item, fixture, emitted, false),
      );
    writeFileSync(emitted, "unexpected metadata");
    assert.throws(() =>
      validateCompiler(result([diagnostic, ending]), item, fixture, emitted, false),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("failed Git custody still attempts and retains all four raw poststate locks", () => {
  const directory = mkdtempSync(join(tmpdir(), "js-context-poststate-"));
  try {
    const source = join(directory, "source"),
      artifacts = join(directory, "evidence");
    mkdirSync(source);
    mkdirSync(artifacts);
    const selected = plan(),
      locks = selected.raw.locks;
    assert.ok(Array.isArray(locks));
    for (const value of locks) {
      if (
        !value ||
        typeof value !== "object" ||
        !("file" in value) ||
        typeof value.file !== "string"
      )
        throw new Error("lock fixture");
      const path = join(source, value.file);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, "fixture bytes\n");
    }
    const context = {
      donorRoot: join(directory, "missing-helper"),
      env: { HOME: process.env.HOME ?? directory, PATH: process.env.PATH ?? "" },
      deadline: Date.now() + 60000,
    };
    assert.equal(sourceState(context, source, artifacts, "after", selected.raw), false);
    for (const value of locks) {
      if (
        !value ||
        typeof value !== "object" ||
        !("file" in value) ||
        typeof value.file !== "string"
      )
        throw new Error("lock fixture");
      assert.equal(
        readFileSync(
          join(artifacts, "source-after", value.file.replaceAll("/", "-") + ".raw"),
          "utf8",
        ),
        "fixture bytes\n",
      );
    }
    for (const label of ["identity", "status", "diff"])
      assert.ok(readFileSync(join(artifacts, "source-after", label, "status.json")).length > 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("actual Cargo split build directories retain all transitive and proc-macro dependency roots", () => {
  const directory = mkdtempSync(join(tmpdir(), "js-context-artifacts-"));
  try {
    const source = join(directory, "source"),
      target = join(directory, "target"),
      copies = join(directory, "retained");
    mkdirSync(join(source, "owner/src"), { recursive: true });
    writeFileSync(join(source, "owner/Cargo.toml"), "fixture");
    writeFileSync(join(source, "owner/src/lib.rs"), "fixture");
    mkdirSync(copies);
    const paths = [
      "owner/aaa/out/libfixture-aabb.rlib",
      "transitive/bbb/out/libother-bbcc.rlib",
      "macro/ccc/out/libderive-ccdd.so",
    ].map((name) => join(target, name));
    for (const path of paths) {
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, "!<arch>\nfixture");
    }
    const messages = paths.map((path, index) => ({
      reason: "compiler-artifact",
      target: {
        name: index === 0 ? "fixture" : index === 1 ? "other" : "derive",
        kind: [index === 2 ? "proc-macro" : "lib"],
        src_path: join(source, "owner/src/lib.rs"),
      },
      profile: { test: false },
      fresh: false,
      package_id: "fixture",
      manifest_path: join(source, "owner/Cargo.toml"),
      filenames: [path],
      features: [],
      executable: null,
    }));
    const actual = cargoMessages(
      Buffer.from(
        [...messages, { reason: "build-finished", success: true }]
          .map((value) => JSON.stringify(value))
          .join("\n"),
      ),
    );
    const selected = selectArtifacts(actual, source, target, { fixture: "owner" }, false);
    const retained = retainRlibs(selected, copies, actual);
    assert.equal(retained.records.length, 1);
    assert.equal(retained.dependencies.length, 6);
    for (const path of paths)
      assert.ok(retained.dependencies.includes(`dependency=${join(path, "..")}`));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("separate exact prelude admits a fresh result root and rejects every preexisting or foreign root", () => {
  const root = mkdtempSync(join(tmpdir(), "js-context-prelude-"));
  try {
    const prelude = join(root, "prelude"),
      evidence = join(root, "evidence"),
      startedAt = Date.now(),
      deadline = Math.floor(startedAt / 1000) * 1000 + 1440000;
    mkdirSync(prelude);
    writeFileSync(
      join(prelude, "deadline.json"),
      JSON.stringify({
        startedAt,
        absoluteDeadline: deadline,
        preludeMaximumSeconds: 300,
        remainingWorkSeconds: 1440,
        qualifiedWorkCeilingSeconds: 1800,
        archiveSeconds: 300,
        hardJobSeconds: 2100,
        hardJobMarginSeconds: 60,
      }),
    );
    prepareEvidenceDirectory(evidence, prelude, deadline);
    assert.throws(() => prepareEvidenceDirectory(evidence, prelude, deadline));
    assert.throws(() => prepareEvidenceDirectory(prelude, prelude, deadline));
    writeFileSync(join(prelude, "unknown.txt"), "foreign");
    assert.throws(() => prepareEvidenceDirectory(join(root, "another-result"), prelude, deadline));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("linked ELF structural and copy guards refuse metadata, altered architecture and changed bytes", () => {
  const root = mkdtempSync(join(tmpdir(), "js-context-elf-"));
  try {
    const input = join(root, "built"),
      copied = join(root, "copy");
    writeFileSync(input, "metadata-only");
    assert.throws(() => linkedElf(input));
    const header = Buffer.alloc(64);
    Buffer.from([127, 69, 76, 70, 2, 1, 1]).copy(header);
    header.writeUInt16LE(3, 16);
    header.writeUInt16LE(62, 18);
    header.writeUInt32LE(1, 20);
    header.writeUInt16LE(64, 52);
    writeFileSync(input, header);
    const identity = copyLinkedElf(input, copied);
    assert.equal(identity.sha256, linkedElf(input).sha256);
    const foreign = Buffer.from(header);
    foreign.writeUInt16LE(183, 18);
    writeFileSync(input, foreign);
    assert.throws(() => linkedElf(input));
    header[63] = 1;
    writeFileSync(copied, header);
    assert.notEqual(linkedElf(copied).sha256, identity.sha256);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("linked positive execution requires its declared observable witness and clean owned completion", () => {
  const item = plan().cases[0];
  assert.ok(item);
  const group = {
    exitCode: 0,
    signal: null,
    spawnError: null,
    budgetExhaustedBeforeSpawn: false,
    groupFinalization: { forcedCleanup: false, drained: true, termSent: false, killSent: false },
  };
  const valid: Result = {
    stdout: Buffer.from(item.positiveStdout),
    stderr: Buffer.alloc(0),
    status: { exitCode: 0, signal: null, spawnError: null },
    supervision: group,
  };
  validatePositiveExecution(valid, item.positiveStdout);
  for (const changed of [
    { ...valid, stdout: Buffer.alloc(0) },
    { ...valid, stdout: Buffer.from("wrapper-only") },
    { ...valid, stderr: Buffer.from("panic") },
    { ...valid, status: { ...valid.status, exitCode: 1 } },
    {
      ...valid,
      supervision: {
        ...group,
        groupFinalization: { ...group.groupFinalization, forcedCleanup: true },
      },
    },
  ])
    assert.throws(() => validatePositiveExecution(changed, item.positiveStdout));
});

test("native link inputs are copied from the exact fresh build target and copied graph mutations refuse", () => {
  const root = mkdtempSync(join(tmpdir(), "js-context-native-link-"));
  try {
    const target = join(root, "target"),
      native = join(target, "ci/build/psm/out"),
      retained = join(root, "retained");
    mkdirSync(native, { recursive: true });
    writeFileSync(join(native, "libpsm_s.a"), "source-built-archive-fixture");
    const cargo = Buffer.from(
      JSON.stringify({ reason: "build-script-executed", linked_paths: [`native=${native}`] }),
    );
    const inputs = retainNativeLinkInputs(cargo, target, retained);
    assert.equal(inputs.files.length, 1);
    requireNativeLinkInputs(inputs);
    const copied = inputs.files[0];
    assert.ok(copied);
    assert.deepEqual(readFileSync(copied.retained), readFileSync(copied.original));
    writeFileSync(copied.original, "later-build-output");
    requireNativeLinkInputs(inputs);
    writeFileSync(copied.retained, "changed-retained-graph");
    assert.throws(() => requireNativeLinkInputs(inputs));
    const foreign = Buffer.from(
      JSON.stringify({ reason: "build-script-executed", linked_paths: [`native=${root}`] }),
    );
    assert.throws(() => retainNativeLinkInputs(foreign, target, join(root, "foreign-copy")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

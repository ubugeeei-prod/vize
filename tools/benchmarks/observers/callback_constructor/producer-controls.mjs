// Loaded explicitly by the unchanged five-file integration provider.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { executor } from "./custody.mjs";
import { producerPath, retainProducer, guardProducer, buildWithRetention } from "./producer.mjs";
import { buildFixture, HEAD, OVERLAYS as MEASURED_OVERLAYS } from "./contract-fixtures.mjs";
import { variantIds, validateBuild, assertRuntimeIdentity } from "./contract.mjs";

function producerFixture(id = "head-x86_64-normal", status = 101, foreign = false) {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), "constructor-producer-custody-")));
  const evidence = path.join(folder, "evidence"),
    source = path.join(folder, "source");
  mkdirSync(evidence);
  mkdirSync(source);
  const fixture = buildFixture(id),
    target = path.join(folder, "fresh-target");
  const previous = fixture.binding;
  const relocate = (text) =>
    text
      .replaceAll(previous.source_root, source)
      .replaceAll(previous.target_root, target)
      .replaceAll("/targets/cargo-home", path.join(folder, "cargo-home"));
  fixture.records = JSON.parse(relocate(JSON.stringify(fixture.records)));
  fixture.binding = JSON.parse(relocate(JSON.stringify(previous)));
  const attempt = {
    id,
    role: previous.role,
    arch: previous.arch,
    mode: previous.mode,
    target_root: target,
    args: ["--synthetic-cargo-producer-only"],
    status: "started",
  };
  const payload = path.join(folder, "payload.json");
  const expected = producerPath(attempt),
    actual = foreign ? path.join(folder, "foreign-image") : expected;
  let originalError;
  const manifest = { command_count: 0 };
  const persist = () => writeFileSync(path.join(evidence, "attempt.json"), JSON.stringify(attempt));
  const recorded = executor(evidence, manifest, persist);
  const run = (label, executable, args, cwd, env, timeout) => {
    assert.equal(executable, "cargo");
    assert.deepEqual(args, attempt.args);
    assert.equal(cwd, source);
    const stdout = fixture.records.map((row) => JSON.stringify(row)).join("\n") + "\n";
    writeFileSync(
      payload,
      JSON.stringify({
        file: actual,
        status,
        bytes: fixture.binary.toString("base64"),
        stdout,
        stderr: fixture.rustc + "\n",
      }),
    );
    try {
      return recorded(
        label,
        process.execPath,
        [fileURLToPath(new URL("fixtures/controls/producer.mjs", import.meta.url)), payload],
        cwd,
        env,
        timeout,
      );
    } catch (error) {
      originalError = error;
      throw error;
    }
  };
  return {
    folder,
    evidence,
    source,
    target,
    fixture,
    attempt,
    expected,
    actual,
    manifest,
    get originalError() {
      return originalError;
    },
    invoke: () =>
      buildWithRetention({
        run,
        attempt,
        cwd: source,
        env: process.env,
        timeout: 10000,
        evidence,
        persist,
      }),
    close: () => rmSync(folder, { recursive: true, force: true }),
  };
}

test("all8 owned fresh producers survive actual synthetic nonzero exits without execution eligibility", () => {
  for (const id of variantIds()) {
    const f = producerFixture(id);
    try {
      assert(!existsSync(f.target), "synthetic command starts with an absent fresh target");
      let caught;
      try {
        f.invoke();
      } catch (error) {
        caught = error;
      }
      assert(caught);
      assert.equal(caught, f.originalError, "original executor failure must be rethrown");
      assert.equal(f.attempt.status, "failed-command");
      assert.equal(f.attempt.producer.metadata_validated, false);
      assert.equal(f.attempt.producer.original.file, f.expected);
      assert(readFileSync(f.attempt.producer.retained.file).equals(f.fixture.binary));
      assert.equal(f.attempt.producer.original.sha256, f.attempt.producer.retained.sha256);
      assert.equal(
        JSON.parse(readFileSync(path.join(f.evidence, "attempt.json"))).producer.metadata_validated,
        false,
      );
      const journal = readFileSync(path.join(f.evidence, "commands.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map(JSON.parse);
      assert.equal(journal.length, 2);
      assert.equal(journal[1].status, 101);
      assert(journal[1].child_pid > 0);
      assert.equal(journal[1].signal, null);
      assert.equal(f.manifest.command_count, 1);
      assert.throws(
        () =>
          assertRuntimeIdentity(
            f.fixture.binding,
            f.expected,
            f.fixture.binary,
            readFileSync(f.attempt.producer.retained.file),
          ),
        /immutable successful Cargo/u,
      );
    } finally {
      f.close();
    }
  }
});

test("foreign Cargo executable metadata cannot direct any copy on success or nonzero exit", () => {
  for (const status of [0, 101]) {
    const f = producerFixture("head-x86_64-normal", status, true);
    try {
      f.fixture.records[0].executable = f.actual;
      assert.throws(
        () => f.invoke(),
        status === 0 ? /no owned exact fresh-target producer/u : /native failure retained/u,
      );
      assert.equal(f.attempt.producer, null);
      assert(existsSync(f.actual));
      assert(!existsSync(f.expected));
      assert(!existsSync(path.join(f.evidence, `${f.attempt.id}.elf`)));
      assert.equal(f.manifest.last_command.status, status);
      assert(readFileSync(f.manifest.last_command.stdout, "utf8").includes(f.actual));
    } finally {
      f.close();
    }
  }
});

test("canonical path custody refuses symlinked producers, target roots and intermediate directories before copy", () => {
  for (const kind of ["file", "target", "parent"]) {
    const f = producerFixture();
    try {
      const foreign = path.join(f.folder, "foreign");
      mkdirSync(foreign);
      if (kind === "target") {
        mkdirSync(path.join(foreign, path.relative(f.target, path.dirname(f.expected))), {
          recursive: true,
        });
        writeFileSync(path.join(foreign, path.relative(f.target, f.expected)), f.fixture.binary);
        symlinkSync(foreign, f.target, "dir");
      } else if (kind === "parent") {
        mkdirSync(path.dirname(path.dirname(f.expected)), { recursive: true });
        writeFileSync(path.join(foreign, path.basename(f.expected)), f.fixture.binary);
        symlinkSync(foreign, path.dirname(f.expected), "dir");
      } else {
        mkdirSync(path.dirname(f.expected), { recursive: true });
        const external = path.join(foreign, "image");
        writeFileSync(external, f.fixture.binary);
        symlinkSync(external, f.expected);
      }
      assert.throws(
        () => retainProducer(f.attempt, f.evidence),
        /real regular|canonical fresh|redirect/u,
      );
      assert(!existsSync(path.join(f.evidence, `${f.attempt.id}.elf`)));
    } finally {
      f.close();
    }
  }
});

test("owned output is retained before unchanged profile and terminal refusal; valid runtime remains original Cargo path", () => {
  for (const kind of ["profile", "terminal", "valid"]) {
    const f = producerFixture("base-i686-normal", 0);
    try {
      if (kind === "profile") f.fixture.records[0].profile.opt_level = "2";
      if (kind === "terminal") f.fixture.records.at(-1).success = false;
      const { producer } = f.invoke();
      assert(readFileSync(producer.retained.file).equals(f.fixture.binary));
      const validate = () =>
        validateBuild(
          f.fixture.binding,
          f.fixture.records,
          f.fixture.rustc,
          f.fixture.binary,
          HEAD,
          MEASURED_OVERLAYS,
        );
      if (kind === "valid") {
        const variant = validate();
        assertRuntimeIdentity(
          variant,
          f.expected,
          f.fixture.binary,
          readFileSync(producer.retained.file),
        );
        assert.throws(
          () =>
            assertRuntimeIdentity(
              variant,
              producer.retained.file,
              f.fixture.binary,
              readFileSync(producer.retained.file),
            ),
          /original Cargo path/u,
        );
      } else {
        assert.throws(validate, (error) =>
          kind === "profile"
            ? error.actual === "2" && error.expected === "3"
            : error.actual === false && error.expected === true,
        );
      }
    } finally {
      f.close();
    }
  }
});

test("partial producer receipts stay guarded after failure and a second copy cannot overwrite evidence", () => {
  for (const side of ["original", "retained"]) {
    const f = producerFixture();
    try {
      assert.throws(() => f.invoke(), /native failure retained/u);
      guardProducer(f.attempt, f.evidence);
      assert.throws(() => retainProducer(f.attempt, f.evidence), /never replace producer custody/u);
      chmodSync(f.attempt.producer[side].file, 0o644);
      writeFileSync(f.attempt.producer[side].file, "mutated retained failure witness");
      assert.throws(() => guardProducer(f.attempt, f.evidence));
    } finally {
      f.close();
    }
  }
});

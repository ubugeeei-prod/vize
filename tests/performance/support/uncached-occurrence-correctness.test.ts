import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cargoArtifact } from "./uncached-occurrence-correctness.ts";
import { expected } from "./uncached-occurrence-inventory.ts";
import {
  capture,
  decode,
  hash,
  listed,
  requireSuccess,
  verifyNames,
  verifyPassed,
  verifyTap,
} from "./uncached-occurrence-process.ts";

function run(...args: Parameters<typeof capture>): { stdout: string; stderr: string } {
  const value = capture(...args);
  requireSuccess(value);
  return { stdout: decode(value.stdout), stderr: decode(value.stderr) };
}
function footer(passed: number, failed = 0, ignored = 0, measured = 0): string {
  return `test result: ok. ${passed} passed; ${failed} failed; ${ignored} ignored; ${measured} measured; 42 filtered out; finished in 0.00s\n`;
}
function result(names: readonly string[]): string {
  return names.map((name) => `test ${name} ... ok\n`).join("") + footer(names.length);
}
function temporary(body: (root: string) => void): void {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "uncached-controller-unit-")));
  try {
    body(root);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
}

await test("prospective source inventory pins eight exact and21/nine named surrounding positives", () => {
  assert.equal(expected.exact.length, 8);
  assert.deepEqual(
    expected.groups.map((group) => group.names.length),
    [21, 9],
  );
  const unique = new Set([...expected.exact, ...expected.groups.flatMap((group) => group.names)]);
  assert.equal(unique.size, 36); // The two reader positives also run in their full group.
  for (const name of unique) assert.doesNotMatch(name, /::(?:parses|reuse_tests|profile)::/u);
});
await test("exact libtest names and positive footer are accepted", () => {
  assert.deepEqual(listed("first: test\nsecond: test\n\n2 tests, 0 benchmarks\n"), [
    "first",
    "second",
  ]);
  verifyPassed(result(["first", "second"]), ["second", "first"]);
});
await test("missing, substituted and duplicate test names cannot satisfy a scope", () => {
  assert.throws(() => verifyPassed(result(["first"]), ["first", "second"]));
  assert.throws(() => verifyPassed(result(["wrong"]), ["first"]));
  assert.throws(() => verifyPassed(result(["first", "first"]), ["first"]));
  assert.throws(() => listed("first: test\nfirst: test\n"));
});
await test("empty scopes and a zero-test successful process cannot pass", () => {
  assert.throws(() => verifyNames([], []));
  assert.throws(() => verifyPassed(footer(0), ["first"]));
  const tap =
    "ok 1 - first\n1..1\n# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n";
  verifyTap(tap, ["first"]);
  assert.throws(() => verifyTap(tap.replace("# pass 1", "# pass 0"), ["first"]));
  assert.throws(() => verifyTap(tap.replace("first", "other"), ["first"]));
  assert.throws(() => verifyTap(tap.replace("# skipped 0", "# skipped 1"), ["first"]));
});
await test("ignored, failed, measured and duplicated result summaries are rejected", () => {
  for (const suffix of [
    footer(1, 1),
    footer(1, 0, 1),
    footer(1, 0, 0, 1),
    footer(0),
    footer(1) + footer(1),
  ]) {
    assert.throws(() => verifyPassed("test first ... ok\n" + suffix, ["first"]));
  }
  assert.throws(() => verifyPassed(result(["first"]) + "test extra ... ignored\n", ["first"]));
});
await test("a failing process preserves raw invalid UTF8 and status before decoding", () =>
  temporary((root) => {
    const destination = path.join(root, "nonzero");
    assert.throws(
      () =>
        run(
          process.execPath,
          [
            "-e",
            "process.stdout.write(Buffer.from([255,0,254]));process.stderr.write('original');process.exitCode=7",
          ],
          destination,
          root,
        ),
      { name: "AssertionError" },
    );
    const stdout = fs.readFileSync(path.join(destination, "stdout.bin"));
    const record = JSON.parse(fs.readFileSync(path.join(destination, "process.json"), "utf8")) as {
      status: number;
    };
    assert.deepEqual(stdout, Buffer.from([255, 0, 254]));
    assert.equal(record.status, 7);
    const streams = JSON.parse(fs.readFileSync(path.join(destination, "streams.json"), "utf8")) as {
      stdoutSha256: string;
    };
    assert.equal(streams.stdoutSha256, hash(stdout));
    assert.equal(fs.readFileSync(path.join(destination, "stderr.bin"), "utf8"), "original");
  }));
await test("successful invalid UTF8 is still retained before the strict decoder rejects it", () =>
  temporary((root) => {
    const destination = path.join(root, "utf8");
    assert.throws(
      () =>
        run(
          process.execPath,
          ["-e", "process.stdout.write(Buffer.from([255]))"],
          destination,
          root,
        ),
      { name: "TypeError" },
    );
    assert.deepEqual(fs.readFileSync(path.join(destination, "stdout.bin")), Buffer.from([255]));
    assert.equal(
      (
        JSON.parse(fs.readFileSync(path.join(destination, "process.json"), "utf8")) as {
          status: number;
        }
      ).status,
      0,
    );
  }));
await test("spawn errors and original error properties survive as retained evidence", () =>
  temporary((root) => {
    const destination = path.join(root, "missing");
    assert.throws(() => run(path.join(root, "does-not-exist"), [], destination, root));
    const record = JSON.parse(fs.readFileSync(path.join(destination, "process.json"), "utf8")) as {
      status: null;
      error: { code: string };
    };
    assert.equal(record.status, null);
    assert.equal(record.error.code, "ENOENT");
    assert.equal(fs.statSync(path.join(destination, "stdout.bin")).size, 0);
  }));
await test("evidence destinations cannot be overwritten", () =>
  temporary((root) => {
    const destination = path.join(root, "once");
    run(process.execPath, ["-e", "process.stdout.write('first')"], destination, root);
    assert.throws(() =>
      run(process.execPath, ["-e", "process.stdout.write('second')"], destination, root),
    );
    assert.equal(fs.readFileSync(path.join(destination, "stdout.bin"), "utf8"), "first");
  }));

function artifactFixture(root: string) {
  const repository = path.join(root, "source");
  const target = path.join(root, "target");
  fs.mkdirSync(repository);
  fs.mkdirSync(target);
  const executable = path.join(target, "synthetic-not-executed");
  fs.writeFileSync(executable, Buffer.from("7f454c46010203", "hex"));
  const artifact = {
    reason: "compiler-artifact",
    executable,
    fresh: false,
    target: {
      name: "vize_canon",
      kind: ["lib"],
      crate_types: ["lib"],
      src_path: path.join(repository, "crates/vize_canon/src/lib.rs"),
    },
    profile: { test: true, opt_level: "0", debug_assertions: true, overflow_checks: true },
  };
  return { repository, target, executable, artifact };
}
await test("the real CLI cannot silently succeed through a linked driver path", () =>
  temporary((root) => {
    const linked = path.join(root, "driver-link");
    fs.symlinkSync(path.dirname(fileURLToPath(import.meta.url)), linked, "junction");
    const destination = path.join(root, "entrypoint");
    assert.throws(
      () =>
        run(
          process.execPath,
          [path.join(linked, "uncached-occurrence-correctness.ts")],
          destination,
          root,
        ),
      { name: "AssertionError" },
    );
    const record = JSON.parse(fs.readFileSync(path.join(destination, "process.json"), "utf8")) as {
      status: number;
    };
    assert.equal(record.status, 1);
    assert.match(
      fs.readFileSync(path.join(destination, "stderr.bin"), "utf8"),
      /source-directory target-directory output-directory required/u,
    );
  }));
await test("artifact parser binds the actual image bytes to source/profile/independent target", () =>
  temporary((root) => {
    const fixture = artifactFixture(root);
    const image = cargoArtifact(
      JSON.stringify(fixture.artifact),
      fixture.repository,
      fixture.target,
    );
    assert.equal(image.sha256, hash(fs.readFileSync(fixture.executable)));
    assert.equal(image.original, fs.realpathSync(fixture.executable));
  }));
await test("fresh or multiple compiler images cannot satisfy source custody", () =>
  temporary((root) => {
    const fixture = artifactFixture(root);
    assert.throws(() =>
      cargoArtifact(
        JSON.stringify({ ...fixture.artifact, fresh: true }),
        fixture.repository,
        fixture.target,
      ),
    );
    assert.throws(() =>
      cargoArtifact(
        [fixture.artifact, fixture.artifact].map((row) => JSON.stringify(row)).join("\n"),
        fixture.repository,
        fixture.target,
      ),
    );
  }));
await test("wrong profile, source, target or nonELF bytes cannot satisfy image custody", () =>
  temporary((root) => {
    const fixture = artifactFixture(root);
    for (const profile of [
      { ...fixture.artifact.profile, test: false },
      { ...fixture.artifact.profile, opt_level: "3" },
      { ...fixture.artifact.profile, overflow_checks: false },
    ]) {
      assert.throws(() =>
        cargoArtifact(
          JSON.stringify({ ...fixture.artifact, profile }),
          fixture.repository,
          fixture.target,
        ),
      );
    }
    assert.throws(() => cargoArtifact(JSON.stringify(fixture.artifact), root, fixture.target));
    assert.throws(() =>
      cargoArtifact(
        JSON.stringify(fixture.artifact),
        fixture.repository,
        fixture.target + "-other",
      ),
    );
    fs.writeFileSync(fixture.executable, "not-an-elf");
    assert.throws(() =>
      cargoArtifact(JSON.stringify(fixture.artifact), fixture.repository, fixture.target),
    );
  }));

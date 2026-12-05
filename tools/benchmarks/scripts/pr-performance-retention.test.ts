import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { flags, verifyPrPerformanceBuildPair } from "./pr-performance-build.ts";
import {
  assertReceiptReport,
  retainOriginalFile,
  retainPrPerformanceEvidence,
  sourceIdentity,
} from "./pr-performance-retention.ts";

import {
  digest,
  fixture,
  image,
  readJson,
  write,
  writeJson,
} from "./pr-performance-retention-fixture.ts";

void test("retention preserves original bytes, including incomplete producer output, without overwriting", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-stock-retention-")));
  t.after(() => rmSync(root, { recursive: true }));
  for (const [name, bytes] of [
    ["elf", image],
    ["partial", Buffer.from("partial producer output")],
  ] as const) {
    const original = join(root, name);
    const retained = join(root, "packet", name);
    write(original, bytes);
    const capture = retainOriginalFile(original, retained);
    assert.deepEqual(readFileSync(retained), bytes);
    assert.equal(capture.sha256, digest(original));
    assert.equal(capture.bytes, bytes.length);
    assert.throws(() => retainOriginalFile(original, retained));
    assert.deepEqual(readFileSync(retained), bytes);
  }
  symlinkSync(join(root, "elf"), join(root, "link"));
  assert.throws(() => retainOriginalFile(join(root, "link"), join(root, "packet/link")));
});

void test("the original report receipt map binds exact path, bytes, and complete contents", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-stock-receipt-")));
  t.after(() => rmSync(root, { recursive: true }));
  const file = join(root, "base.json");
  const receipt = { role: "base", untouched: { complete: [1, 2, 3] } };
  writeJson(file, receipt);
  const captured = { path: file, sha256: digest(file), contents: receipt };
  assert.doesNotThrow(() => assertReceiptReport(file, receipt, captured));
  for (const changed of [
    { ...captured, path: file + ".other" },
    { ...captured, sha256: "0".repeat(64) },
    { ...captured, contents: { role: "base" } },
  ])
    assert.throws(() => assertReceiptReport(file, receipt, changed));
});

void test("complete regular PR custody accepts exact Git sources and actual owning Cargo output", (t) => {
  const f = fixture(t);
  retainPrPerformanceEvidence("finish", f.env);
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, true);
  assert.deepEqual(final.failures, []);
  assert.equal(final.sources.base.sourceSha, f.shas.base);
  assert.deepEqual(final.sources.base.locks, ["Cargo.lock", "nested/Cargo.lock"]);
  for (const role of ["base", "head"])
    assert.deepEqual(readFileSync(join(f.custody, "elfs", `${role}-vize.elf`)), image);
});

void test("both actual images and partial raw survive malformed metadata, then final JSON precedes rejection", (t) => {
  const f = fixture(t);
  write(f.reportPath, "{ corrupt report");
  write(join(f.evidence, "build/base.json"), "{ corrupt receipt");
  write(f.binary("base"), "incomplete owner image");
  assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, false);
  assert(final.failures.length > 0);
  assert.equal(
    readFileSync(join(f.custody, "elfs/base-vize.elf"), "utf8"),
    "incomplete owner image",
  );
  assert.deepEqual(readFileSync(join(f.custody, "elfs/head-vize.elf")), image);
  assert.equal(readFileSync(join(f.custody, "raw/build/base.json"), "utf8"), "{ corrupt receipt");
  assert.equal(
    readFileSync(join(f.custody, "raw/measurements/report.json"), "utf8"),
    "{ corrupt report",
  );
  assert.equal(
    readFileSync(join(f.custody, "raw/measurements/raw/incomplete/stdout.txt"), "utf8"),
    "controlled partial raw\n",
  );
});

void test("a missing owner image cannot be replaced with a forged receipt path", (t) => {
  const f = fixture(t);
  rmSync(f.binary("base"));
  const receiptPath = join(f.evidence, "build/base.json");
  const receipt = readJson(receiptPath);
  const foreign = join(f.root, "foreign.elf");
  write(foreign, image);
  receipt.binary = foreign;
  receipt.cargoArtifact.executable = foreign;
  writeJson(receiptPath, receipt);
  assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, false);
  assert.equal(existsSync(join(f.custody, "elfs/base-vize.elf")), false);
  assert.deepEqual(readFileSync(join(f.custody, "elfs/head-vize.elf")), image);
});

void test("new locks, changed committed locks, source swaps, and driver swaps are rejected", async (t) => {
  for (const mutation of [
    "new-lock",
    "ignored-lock",
    "changed-lock",
    "source-swap",
    "driver-swap",
  ] as const) {
    await t.test(mutation, (t) => {
      const f = fixture(t);
      if (mutation === "new-lock")
        write(join(f.workspace, "head/foreign/Cargo.lock"), "foreign lock");
      if (mutation === "ignored-lock") {
        write(join(f.workspace, "head/.git/info/exclude"), "ignored/\n");
        write(join(f.workspace, "head/ignored/Cargo.lock"), "ignored foreign lock");
      }
      if (mutation === "changed-lock")
        write(join(f.workspace, "head/nested/Cargo.lock"), "changed lock");
      if (mutation === "source-swap") f.env.HEAD_SHA = f.shas.base;
      if (mutation === "driver-swap") f.env.GITHUB_WORKFLOW_SHA = f.shas.head;
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      assert.equal(readJson(join(f.custody, "finish.json")).custodyVerified, false);
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", `${role}-vize.elf`)), image);
      if (mutation === "new-lock" || mutation === "ignored-lock" || mutation === "changed-lock")
        assert.throws(() => sourceIdentity(join(f.workspace, "head"), f.shas.head));
    });
  }
});

void test("wrong Cargo owner, report receipt schema, or image bytes stay unqualified after retention", async (t) => {
  for (const mutation of ["owner", "receipt-map", "changed-image", "non-elf"] as const) {
    await t.test(mutation, (t) => {
      const f = fixture(t);
      if (mutation === "owner") {
        const producer = join(f.evidence, "build/head.json.stdout.jsonl");
        const row = readJson(producer);
        row.executable = f.binary("base");
        writeJson(producer, row);
      }
      if (mutation === "receipt-map") {
        const report = readJson(f.reportPath);
        report.sourceBuildReceipts = { qualified: true };
        writeJson(f.reportPath, report);
      }
      if (mutation === "changed-image" || mutation === "non-elf")
        write(f.binary("head"), "changed image bytes");
      if (mutation === "non-elf") {
        const receiptPath = join(f.evidence, "build/head.json");
        const receipt = readJson(receiptPath);
        receipt.binarySha256 = digest(f.binary("head"));
        receipt.binaryBytes = readFileSync(f.binary("head")).length;
        writeJson(receiptPath, receipt);
        const report = readJson(f.reportPath);
        report.binaries.head = {
          path: f.binary("head"),
          sha256: receipt.binarySha256,
          bytes: receipt.binaryBytes,
        };
        report.sourceBuildReceipts["head.json"] = {
          path: receiptPath,
          sha256: digest(receiptPath),
          contents: receipt,
        };
        writeJson(f.reportPath, report);
      }
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      assert.equal(readJson(join(f.custody, "finish.json")).custodyVerified, false);
      for (const role of ["base", "head"])
        assert.deepEqual(
          readFileSync(join(f.custody, "elfs", `${role}-vize.elf`)),
          readFileSync(f.binary(role)),
        );
    });
  }
});

void test("failed preparation and raw symlinks still preserve both originals and all safe partial raw", async (t) => {
  for (const mutation of ["missing-prepare", "raw-symlink"] as const) {
    await t.test(mutation, (t) => {
      const f = fixture(t);
      if (mutation === "missing-prepare") rmSync(join(f.custody, "prepare.json"));
      else symlinkSync(f.binary("base"), join(f.evidence, "measurements/raw/foreign-link"));
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, false);
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", `${role}-vize.elf`)), image);
      assert.equal(
        readFileSync(join(f.custody, "raw/measurements/raw/incomplete/stdout.txt"), "utf8"),
        "controlled partial raw\n",
      );
      if (mutation === "raw-symlink") {
        assert.equal(existsSync(join(f.custody, "raw/measurements/raw/foreign-link")), false);
        const link = final.links.find(
          (entry: { original: string; retained: string }) =>
            entry.original === join(f.evidence, "measurements/raw/foreign-link"),
        );
        assert(link);
        assert.equal(dirname(link.retained), join(f.custody, "link-metadata"));
        assert.match(basename(link.retained), /^[a-f0-9]{64}\.json$/u);
        assert.equal(readJson(link.retained).traversed, false);
      }
    });
  }
});

void test("raw Cargo owner binds independently to the exact committed CLI manifest, entrypoint, and package", async (t) => {
  for (const mutation of [
    "missing-manifest",
    "foreign-manifest",
    "missing-entrypoint",
    "foreign-entrypoint",
    "missing-package",
    "foreign-package-path",
    "foreign-package-name",
    "foreign-package-version",
    "wrong-target-kind",
    "wrong-crate-types",
    "changed-source-manifest",
    "changed-source-entrypoint",
  ] as const) {
    await t.test(mutation, (t) => {
      const f = fixture(t);
      const producer = join(f.evidence, "build/head.json.stdout.jsonl");
      const row = readJson(producer);
      if (mutation === "missing-manifest") delete row.manifest_path;
      if (mutation === "foreign-manifest")
        row.manifest_path = join(f.workspace, "base/crates/vize/Cargo.toml");
      if (mutation === "missing-entrypoint") delete row.target.src_path;
      if (mutation === "foreign-entrypoint")
        row.target.src_path = join(f.workspace, "base/crates/vize/src/main.rs");
      if (mutation === "missing-package") delete row.package_id;
      if (mutation === "foreign-package-path")
        row.package_id = `path+${pathToFileURL(join(f.workspace, "base/crates/vize")).href}#1.0.0`;
      if (mutation === "foreign-package-name")
        row.package_id = `path+${pathToFileURL(join(f.workspace, "head/crates/vize")).href}#foreign@1.0.0`;
      if (mutation === "foreign-package-version")
        row.package_id = `path+${pathToFileURL(join(f.workspace, "head/crates/vize")).href}#9.9.9`;
      if (mutation === "wrong-target-kind") row.target.kind = ["bin", "lib"];
      if (mutation === "wrong-crate-types") row.target.crate_types = ["lib"];
      if (mutation === "changed-source-manifest")
        write(
          join(f.workspace, "head/crates/vize/Cargo.toml"),
          '[package]\nname = "foreign"\nversion = "1.0.0"\n',
        );
      if (mutation === "changed-source-entrypoint")
        write(
          join(f.workspace, "head/crates/vize/src/main.rs"),
          "// changed committed entrypoint\n",
        );
      writeJson(producer, row);
      // Synchronize every self-reported package claim: only the independent source binding can reject it.
      const receiptPath = join(f.evidence, "build/head.json");
      const receipt = readJson(receiptPath);
      receipt.cargoArtifact.packageId = row.package_id;
      writeJson(receiptPath, receipt);
      const report = readJson(f.reportPath);
      report.sourceBuildReceipts["head.json"] = {
        path: receiptPath,
        sha256: digest(receiptPath),
        contents: receipt,
      };
      writeJson(f.reportPath, report);
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, false);
      assert(final.failures.length > 0);
      if (!mutation.startsWith("changed-source"))
        assert.match(
          final.failures.join("\n"),
          /Cargo manifest|Cargo entrypoint|Cargo package|Cargo target|Cargo crate type/,
        );
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", `${role}-vize.elf`)), image);
      assert.deepEqual(
        readFileSync(join(f.custody, "raw/build/head.json.stdout.jsonl")),
        readFileSync(producer),
      );
      assert.equal(
        readFileSync(join(f.custody, "raw/measurements/raw/incomplete/stdout.txt"), "utf8"),
        "controlled partial raw\n",
      );
    });
  }
});

void test("large unrelated committed inventories retain every exact lock without buffering the whole tree", (t) => {
  const f = fixture(t);
  const root = join(f.workspace, "head");
  const prefix = `${"p".repeat(100)}/`.repeat(6);
  for (let index = 0; index < 1800; index++)
    write(join(root, prefix, `${index}-${"f".repeat(100)}.txt`), "unrelated\n");
  execFileSync("git", ["-C", root, "add", "."]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Controlled fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--quiet",
    "--no-verify",
    "-m",
    "test: unrelated source inventory",
  ]);
  const source = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const fullTree = execFileSync("git", ["-C", root, "ls-tree", "-r", "--name-only", "-z", "HEAD"], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
  assert(Buffer.byteLength(fullTree) > 1024 * 1024);
  const expectedLocks = fullTree
    .split("\0")
    .filter((file) => file === "Cargo.lock" || file.endsWith("/Cargo.lock"))
    .sort();
  const identity = sourceIdentity(root, source);
  assert.deepEqual(identity.locks, expectedLocks);
  assert.deepEqual(identity.locks, ["Cargo.lock", "nested/Cargo.lock"]);
  for (const lock of expectedLocks) {
    const expected = execFileSync("git", ["-C", root, "show", `HEAD:${lock}`]);
    assert(readFileSync(join(root, lock)).equals(expected));
    assert.equal(identity.files[lock]?.sha256, digest(join(root, lock)));
  }
});

void test("NUL-delimited source paths preserve leading whitespace in every committed lock", (t) => {
  const f = fixture(t);
  const root = join(f.workspace, "head");
  const paths = [" leading/Cargo.lock", "  first/Cargo.lock", " leading/nested/Cargo.lock"];
  for (const path of paths) write(join(root, path), `exact ${path}\n`);
  execFileSync("git", ["-C", root, "add", "."]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Controlled fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--quiet",
    "--no-verify",
    "-m",
    "test: preserve literal source paths",
  ]);
  const source = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const original = execFileSync("git", ["-C", root, "ls-tree", "-r", "--name-only", "-z", "HEAD"], {
    encoding: "utf8",
  });
  const expected = original
    .split("\0")
    .filter((path) => basename(path) === "Cargo.lock")
    .sort();
  assert(expected[0]?.startsWith(" "));
  const identity = sourceIdentity(root, source);
  assert.deepEqual(identity.locks, expected);
  assert.equal(identity.locks.length, paths.length + 2);
  for (const path of expected) {
    assert.equal(identity.files[path]?.sha256, digest(join(root, path)));
    assert.equal(
      identity.files[path]?.blob,
      execFileSync("git", ["-C", root, "rev-parse", `HEAD:${path}`], { encoding: "utf8" }).trim(),
    );
  }
});

void test("identical non-stock recipes cannot qualify either role after both originals and raw are retained", (t) => {
  const f = fixture(t);
  const report = readJson(f.reportPath);
  const originalFlags = [...flags];
  assert.equal(Object.isFrozen(flags), true);
  assert.equal(Reflect.set(flags, "0", "foreign recipe"), false);
  assert.deepEqual(flags, originalFlags);
  for (const role of ["base", "head"]) {
    const path = join(f.evidence, "build", `${role}.json`);
    const receipt = readJson(path);
    assert.deepEqual(receipt.cargo.args, flags);
    receipt.cargo.args = ["build", "--release"];
    writeJson(path, receipt);
    report.sourceBuildReceipts[`${role}.json`] = { path, sha256: digest(path), contents: receipt };
  }
  writeJson(f.reportPath, report);
  const base = join(f.evidence, "build/base.json"),
    head = join(f.evidence, "build/head.json");
  assert.equal(verifyPrPerformanceBuildPair(base, head).qualified, true);
  assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, false);
  for (const role of ["base", "head"]) {
    assert(
      final.failures.some((failure: string) =>
        failure.includes(`${role}: Cargo recipe must match the stock producer`),
      ),
    );
    assert.deepEqual(readFileSync(join(f.custody, "elfs", `${role}-vize.elf`)), image);
    assert.deepEqual(
      readFileSync(join(f.custody, "raw/build", `${role}.json`)),
      readFileSync(join(f.evidence, "build", `${role}.json`)),
    );
  }
  assert.deepEqual(
    readFileSync(join(f.custody, "raw/measurements/report.json")),
    readFileSync(f.reportPath),
  );
  assert.equal(
    readFileSync(join(f.custody, "raw/measurements/raw/incomplete/stdout.txt"), "utf8"),
    "controlled partial raw\n",
  );
});

void test("hidden regular raw bytes stay in the complete retained ledger", (t) => {
  const f = fixture(t);
  const original = join(f.evidence, "measurements/.controlled-hidden/partial.txt");
  write(original, "controlled hidden raw bytes\n");
  retainPrPerformanceEvidence("finish", f.env);
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, true);
  const row = final.raw.find((entry: { original: string }) => entry.original === original);
  assert(row);
  assert.equal(row.retained, join(f.custody, "raw/measurements/.controlled-hidden/partial.txt"));
  assert.equal(row.sha256, digest(original));
  assert.deepEqual(readFileSync(row.retained), readFileSync(original));
});

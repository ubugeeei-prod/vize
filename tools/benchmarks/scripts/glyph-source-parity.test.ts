import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compareGlyphSource } from "./glyph-source-parity.ts";

function fixture(run: (context: ReturnType<typeof prepare>) => void) {
  const context = prepare();
  try {
    run(context);
  } finally {
    rmSync(context.workspace, { recursive: true, force: true });
  }
}

function prepare() {
  const workspace = mkdtempSync(join(tmpdir(), "glyph-parity-control-"));
  const sourceRoot = join(workspace, "source");
  mkdirSync(sourceRoot);
  writeFileSync(join(sourceRoot, "input.vue"), "<div> input </div>\n");
  writeFileSync(join(sourceRoot, "invalid.vue"), Buffer.from([0xff, 10]));
  for (const file of ["input.tsrx", "note.yaml", "note.yml", "note.md", "note.markdown"])
    writeFileSync(join(sourceRoot, file), "source bytes\n");
  const git = (args: string[]) => execFileSync("git", args, { cwd: sourceRoot, encoding: "utf8" });
  git(["init", "--quiet"]);
  git(["add", "."]);
  git([
    "-c",
    "user.name=Parity control",
    "-c",
    "user.email=parity@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  ]);
  const headSha = git(["rev-parse", "HEAD"]).trim();
  const binary = (name: string, mode = "match") => {
    const path = join(workspace, name);
    writeFileSync(
      path,
      `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
assert.deepEqual(process.argv.slice(2, 5), ["fmt", "--no-config", "--write"]);
assert.equal(process.env.RAYON_NUM_THREADS, "1");
const root = process.argv[5];
const mode = ${JSON.stringify(mode)};
if (mode === "crash") process.kill(process.pid, "SIGTERM");
for (const file of fs.readdirSync(root)) {
  const target = path.join(root, file);
  const bytes = fs.readFileSync(target);
  if (bytes.includes(255)) {
    process.stderr.write(Buffer.concat([Buffer.from(target + ": invalid "), Buffer.from([mode === "different-diagnostic" ? 129 : 128, 10])]));
    process.stderr.write(mode === "different-diagnostic-order" ? "detail two\\ndetail one\\n" : "detail one\\ndetail two\\n");
    process.exitCode = 2;
  } else {
    const output = Buffer.from([...bytes].filter(byte => byte !== 32));
    fs.writeFileSync(target, mode === "different-bytes" ? Buffer.concat([output, Buffer.from("x")]) : output);
    process.stdout.write(target + "\\n");
  }
}
`,
    );
    chmodSync(path, 0o755);
    return path;
  };
  const options = {
    sourceRoot,
    baseBinary: binary("base"),
    headBinary: binary("head"),
    baseSha: headSha,
    headSha,
    output: join(workspace, "report.json"),
  };
  return { workspace, options, binary };
}

void test("complete write parity retains invalid bytes, matching typed errors and immutable inputs", () =>
  fixture(({ options }) => {
    const report = compareGlyphSource(options);
    assert.equal(report.files, 7);
    assert.equal(report.changedFiles, 6);
    assert.equal(report.base.status, 2);
    assert.equal(report.head.status, 2);
    assert.equal(report.sourceUnchanged, true);
    assert.deepEqual(
      readFileSync(join(options.sourceRoot, "invalid.vue")),
      Buffer.from([0xff, 10]),
    );
    assert(Buffer.from(report.base.stderr.base64, "base64").includes(128));
  }));

void test("rewritten-file differences fail after the complete evidence is retained", () =>
  fixture(({ options, binary }) => {
    options.headBinary = binary("different", "different-bytes");
    assert.throws(() => compareGlyphSource(options), /every rewritten file/);
    const report = JSON.parse(readFileSync(options.output, "utf8"));
    assert.deepEqual(
      report.mismatches.map((row: { file: string }) => row.file),
      ["input.tsrx", "input.vue", "note.markdown", "note.md", "note.yaml", "note.yml"],
    );
    assert.equal(report.rows.length, 7);
  }));

void test("different invalid diagnostic bytes cannot collapse to matching Unicode replacement characters", () =>
  fixture(({ options, binary }) => {
    options.headBinary = binary("different", "different-diagnostic");
    assert.throws(() => compareGlyphSource(options), /complete stderr/);
    const report = JSON.parse(readFileSync(options.output, "utf8"));
    assert(Buffer.from(report.head.stderr.base64, "base64").includes(129));
    assert(Buffer.from(report.base.stderr.base64, "base64").includes(128));
  }));

void test("two signalled processes are never accepted as equal formatter refusals", () =>
  fixture(({ options, binary }) => {
    options.baseBinary = binary("crashed-base", "crash");
    options.headBinary = binary("crashed-head", "crash");
    assert.throws(() => compareGlyphSource(options), /signals are not matching formatter refusals/);
    const report = JSON.parse(readFileSync(options.output, "utf8"));
    assert.equal(report.base.signal, "SIGTERM");
    assert.equal(report.head.signal, "SIGTERM");
  }));

void test("multiline diagnostic ordering cannot disappear into a line multiset", () =>
  fixture(({ options, binary }) => {
    options.headBinary = binary("different", "different-diagnostic-order");
    assert.throws(() => compareGlyphSource(options), /complete stderr/);
    const report = JSON.parse(readFileSync(options.output, "utf8"));
    assert.notEqual(report.base.stderr.normalizedSha256, report.head.stderr.normalizedSha256);
    assert(Buffer.from(report.base.stderr.base64, "base64").includes("detail one\ndetail two\n"));
    assert(Buffer.from(report.head.stderr.base64, "base64").includes("detail two\ndetail one\n"));
  }));

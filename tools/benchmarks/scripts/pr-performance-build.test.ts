import "./pr-performance-image-elf.test.ts";
import "./pr-performance-controlled-builds.test.ts";
import { readToolingProgram } from "../../../tests/tooling/support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildPrPerformanceBinary,
  verifyPrPerformanceBuildPair,
  verifyPrPerformanceBuildReceipt,
} from "./pr-performance-build.ts";

function rawCargoControl(mode: "live" | "invalid-utf8"): void {
  const root = mkdtempSync(join(tmpdir(), "pr-performance-raw-"));
  try {
    const source = join(root, "source"), target = join(root, "target"), receipt = join(root, "build.json");
    mkdirSync(source);
    writeFileSync(join(source, "Cargo.toml"), "[profile.ci-opt]\nopt-level=3\n");
    for (const args of [["init", "--quiet"], ["add", "."], ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "raw fixture"]]) {
      const result = spawnSync("git", args, { cwd: source, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
    }
    const compiler = join(root, "cargo.cjs"), observed = join(root, "observed-live.json");
    writeFileSync(compiler, "#!" + process.execPath + "\n" + `
const fs = require('node:fs'), path = require('node:path');
fs.mkdirSync(path.join(process.env.CARGO_TARGET_DIR, 'ci-opt'), {recursive:true});
fs.writeFileSync(path.join(process.env.CARGO_TARGET_DIR, 'ci-opt', 'vize'), 'pending fixture bytes');
fs.writeSync(1, 'partial Cargo progress\\n'); fs.writeSync(2, 'live Cargo stderr\\n');
if (${JSON.stringify(mode)} === 'invalid-utf8') { fs.writeSync(1, Buffer.from([255])); process.exitCode=17; }
else {
  const receipt=${JSON.stringify(receipt)};
  const start=JSON.parse(fs.readFileSync(receipt+'.process-start.json', 'utf8'));
  fs.writeFileSync(${JSON.stringify(observed)}, JSON.stringify({start:start.state, stdout:fs.readFileSync(receipt+'.stdout.jsonl','utf8'), stderr:fs.readFileSync(receipt+'.stderr.txt','utf8')}));
  process.on('SIGTERM',()=>process.exit(0)); setInterval(()=>{},100);
}
`, { mode: 0o755 });
    const build = () => buildPrPerformanceBinary({ sourceRoot: source, targetDir: target, binary: join(root, "vize"), receipt, role: "pending", cargoExecutable: compiler, cargoTimeoutMs: 1500 });
    if (mode === "live") {
      assert.throws(build, /Cargo must complete without timeout/u);
      const live: unknown = JSON.parse(readFileSync(observed, "utf8"));
      assert.deepEqual(live, { start: "launching", stdout: "partial Cargo progress\n", stderr: "live Cargo stderr\n" });
      assert.match(readFileSync(receipt + ".process-outcome.json", "utf8"), /ETIMEDOUT/u);
    } else {
      assert.throws(build, TypeError);
      assert.equal(readFileSync(receipt + ".stdout.jsonl").at(-1), 255);
      assert.deepEqual(JSON.parse(readFileSync(receipt + ".process-outcome.json", "utf8")), { status: 17, signal: null, error: null });
    }
    assert(existsSync(receipt + ".process-start.json"));
    assert.equal(readFileSync(receipt + ".stderr.txt", "utf8"), "live Cargo stderr\n");
    assert.equal(readFileSync(join(receipt + ".binary", "vize"), "utf8"), "pending fixture bytes");
  } finally { rmSync(root, { recursive: true, force: true }); }
}

void test("Cargo output and launch receipt are readable while its producer is still alive", () => rawCargoControl("live"));
void test("invalid Cargo UTF-8 preserves raw status and produced binary before decoding", () => rawCargoControl("invalid-utf8"));

void test("fresh normal builds support Cargo's own output path and legitimate identical optimized code", () => {
  const root = mkdtempSync(join(tmpdir(), "pr-performance-custody-"));
  try {
    const source = join(root, "source");
    mkdirSync(join(source, "crates"), { recursive: true });
    const git = (...args: string[]) => {
      const r = spawnSync(
        "git",
        ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args],
        { cwd: source, encoding: "utf8" },
      );
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    git("init", "--quiet");
    writeFileSync(
      join(source, "Cargo.toml"),
      '[profile.release]\nstrip="symbols"\n[profile.ci-opt]\ninherits="release"\nlto="thin"\ncodegen-units=16\n',
    );
    writeFileSync(join(source, "Cargo.lock"), "fixture lock\n");
    const compiler = join(root, "cargo.cjs");
    const fake = (fresh: boolean, assertions = false) =>
      readToolingProgram("commands/pr-performance-build/emit-cargo-artifact.cjs.in", {
        NODE: process.execPath,
        ASSERTIONS: assertions,
        FRESH: fresh,
      });
    writeFileSync(compiler, fake(false), { mode: 0o755 });
    const commit = (body: string) => {
      writeFileSync(join(source, "crates", "code.rs"), body);
      git("add", ".");
      git("commit", "--quiet", "-m", "fixture source");
    };
    const build = (role: string, samePath = false, cargoTimeoutMs?: number) => {
      const targetDir = join(root, "target-" + role);
      return buildPrPerformanceBinary({
        sourceRoot: source,
        targetDir,
        binary: samePath ? join(targetDir, "ci-opt", "vize") : join(root, role + "-vize"),
        receipt: join(root, role + ".json"),
        role,
        cargoExecutable: compiler,
        cargoTimeoutMs,
      });
    };
    commit("pub fn value() {}\n");
    const base = build("base", true);
    assert.equal(base.binary, base.cargoArtifact.executable);
    assert.equal(readFileSync(base.binary, "utf8"), "same optimized bytes");
    assert.equal(base.cargo.args.includes("--features"), false);
    assert.equal(
      base.cargo.args.some((x: string) => x.includes("line-tables-only")),
      false,
    );
    assert.equal(base.cargo.args.includes('profile.ci-opt.lto="thin"'), true);
    assert.equal(base.cargo.args.includes("profile.ci-opt.codegen-units=16"), true);
    commit("// dead code and formatting may not affect optimized bytes\npub fn value() {}\n");
    const head = build("head");
    const pair = verifyPrPerformanceBuildPair(join(root, "base.json"), join(root, "head.json"));
    assert.equal(pair.qualified, true);
    assert.equal(pair.identicalBinary, true);
    assert.notEqual(base.sourceSha, head.sourceSha);
    assert.notEqual(base.targetDir, head.targetDir);
    verifyPrPerformanceBuildReceipt(join(root, "head.json"), {
      role: "head",
      sourceSha: head.sourceSha,
    });
    assert.throws(() => verifyPrPerformanceBuildReceipt(join(root, "head.json"), { role: "base" }));
    assert.throws(() => build("base", true), /fresh, unshared/u);
    writeFileSync(compiler, fake(false) + '\nprocess.stdout.write("invalid-json\\n");\n', {
      mode: 0o755,
    });
    assert.throws(() => build("invalid-json"), SyntaxError);
    assert.equal(
      readFileSync(join(root, "invalid-json.json.binary", "vize"), "utf8"),
      "same optimized bytes",
    );
    writeFileSync(compiler, fake(false) + "\nprocess.exitCode = 7;\n", { mode: 0o755 });
    assert.throws(() => build("exit-seven"), /build failed/u);
    assert.equal(
      readFileSync(join(root, "exit-seven.json.binary", "vize"), "utf8"),
      "same optimized bytes",
    );
    assert.equal(
      readFileSync(join(root, "exit-seven.json.process-outcome.json"), "utf8"),
      JSON.stringify({ status: 7, signal: null, error: null }) + "\n",
    );
    writeFileSync(
      compiler,
      fake(false) + "\nprocess.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 100);\n",
      { mode: 0o755 },
    );
    assert.throws(() => build("timeout-zero", false, 1500), /Cargo must complete without timeout/u);
    assert.equal(
      readFileSync(join(root, "timeout-zero.json.binary", "vize"), "utf8"),
      "same optimized bytes",
    );
    const timeoutOutcome = readFileSync(
      join(root, "timeout-zero.json.process-outcome.json"),
      "utf8",
    );
    assert.match(timeoutOutcome, /"status":0/u);
    assert.match(timeoutOutcome, /"signal":null/u);
    assert.match(timeoutOutcome, /ETIMEDOUT/u);
    writeFileSync(compiler, fake(true), { mode: 0o755 });
    assert.throws(() => build("stale"), /fresh target/u);
    writeFileSync(compiler, fake(false, true), { mode: 0o755 });
    assert.throws(() => build("debug-assertions"), /disable debug assertions/u);
    writeFileSync(head.binary, "replaced");
    assert.throws(() => verifyPrPerformanceBuildReceipt(join(root, "head.json")), /bytes changed/u);
    writeFileSync(join(source, "crates", "code.rs"), "dirty source\n");
    assert.throws(() => build("dirty"), /clean immutable/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

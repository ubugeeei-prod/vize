import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { test } from "node:test";
import { PIN, ROOT, HASH, ARGV, requireEvent } from "./state.mjs";
import { BUILD_ARGV, validateBuild, retainProducedImages, assertProducedImages } from "./build.mjs";
import { bytesAt, receipt, requireCleanIndex } from "./custody.mjs";
import { recordedCommand } from "./commands.mjs";
import { counterArgs, validateAnnotateVersion } from "../template_key_counters/contract.mjs";
const environment = () => ({
  GITHUB_EVENT_NAME: "workflow_dispatch",
  HEAD_SHA: PIN.source.sha,
  BASE_SHA: PIN.base.sha,
  DRIVER_SHA: "f".repeat(40),
  RUNNER_OS: "Linux",
  RUNNER_ARCH: "X64",
  RUSTUP_TOOLCHAIN: "1.100.0",
  CARGO_INCREMENTAL: "0",
  CARGO_BUILD_JOBS: "8",
  RAYON_NUM_THREADS: "1",
});
test("fresh source preflight binds immutable head/base, toolchain and actual native platform", () => {
  requireEvent(environment());
  for (const [key, bad] of Object.entries({
    GITHUB_EVENT_NAME: "pull_request",
    HEAD_SHA: PIN.base.sha,
    BASE_SHA: PIN.source.sha,
    DRIVER_SHA: "branch",
    RUNNER_OS: "macOS",
    RUNNER_ARCH: "ARM64",
    RUSTUP_TOOLCHAIN: "stable",
    CARGO_INCREMENTAL: "1",
    CARGO_BUILD_JOBS: "16",
    RAYON_NUM_THREADS: "8",
  }))
    assert.throws(() => requireEvent({ ...environment(), [key]: bad }));
});
const artifact = () => ({
  reason: "compiler-artifact",
  package_id: "path+file:///head/crates/vize_patina#0.474.0",
  manifest_path: "/head/crates/vize_patina/Cargo.toml",
  target: { name: "vize_patina", kind: ["lib"], src_path: "/head/crates/vize_patina/src/lib.rs" },
  profile: { test: true, opt_level: "3", debug_assertions: false, overflow_checks: false },
  features: [],
  fresh: false,
  executable: "/fresh/release/build/vize_patina/0123456789abcdef/out/vize_patina-0123456789abcdef",
  filenames: ["/fresh/release/build/vize_patina/0123456789abcdef/out/vize_patina-0123456789abcdef"],
});
const rustc =
  " Running `rustc --crate-name vize_patina crates/vize_patina/src/lib.rs --test -C opt-level=3 -C lto=fat -C codegen-units=1`\n";
const build = () => ({
  status: 0,
  signal: null,
  error: null,
  stdout: [artifact(), { reason: "build-finished", success: true }].map(JSON.stringify).join("\n"),
  stderr: rustc,
});
test("exact original release recipe admits one fresh source-bound actual Cargo executable", () => {
  const value = validateBuild(build(), "/head", "/fresh");
  assert.deepEqual(value.cargo_artifact, artifact());
  assert.deepEqual(BUILD_ARGV, [
    "test",
    "--locked",
    "--release",
    "-p",
    "vize_patina",
    "--lib",
    "--no-run",
    "--message-format=json",
    "--verbose",
    "--color",
    "never",
  ]);
  for (const mutate of [
    (r) => (r.fresh = true),
    (r) => r.features.push("alternate"),
    (r) => (r.target.kind = ["bin"]),
    (r) => (r.manifest_path = "/different/Cargo.toml"),
    (r) => (r.profile.opt_level = "0"),
    (r) => (r.profile.debug_assertions = true),
    (r) => (r.profile.overflow_checks = true),
    (r) => {
      r.executable = r.executable.replace("0123456789abcdef/out", "0000000000000000/out");
      r.filenames = [r.executable];
    },
    (r) => (r.filenames = ["/other/image"]),
  ]) {
    const unit = artifact();
    mutate(unit);
    const raw = build();
    raw.stdout = [unit, { reason: "build-finished", success: true }].map(JSON.stringify).join("\n");
    assert.throws(() => validateBuild(raw, "/head", "/fresh"));
  }
});
test("nonzero builds, malformed or duplicate Cargo receipts and changed codegen never get ELF credit", () => {
  for (const mutate of [
    (r) => (r.status = 1),
    (r) => (r.signal = "SIGTERM"),
    (r) => (r.error = "spawn failed"),
    (r) => (r.stdout += "\nnot-json"),
    (r) => (r.stdout += "\n" + JSON.stringify(artifact())),
    (r) => (r.stdout = r.stdout.replace('"success":true', '"success":false')),
    (r) => (r.stderr = r.stderr.replace("lto=fat", "lto=thin")),
    (r) => (r.stderr = r.stderr.replace("codegen-units=1", "codegen-units=16")),
    (r) => (r.stderr += r.stderr),
  ]) {
    const raw = build();
    mutate(raw);
    assert.throws(() => validateBuild(raw, "/head", "/fresh"));
  }
});
test("both fixed arms use the unchanged16-call guest argv and original whole-process counter options", () => {
  const args = counterArgs("/retained/patina-normal-release-lib-test.elf", "/counter/original");
  assert.deepEqual(args.slice(-ARGV.length), ARGV);
  assert(
    args.includes("--separate-threads=yes") &&
      args.includes("--separate-callers=2") &&
      args.includes("--collect-atstart=yes"),
  );
  assert(
    !args.some((value) => /toggle|zero|instr-atstart=no|cache-sim=yes|branch-sim=yes/u.test(value)),
  );
});
test("version255 is metadata-only while actual file-only commands preserve native failures and child PID", () => {
  validateAnnotateVersion(
    { status: 255, signal: null, error: null, stdout: "", stderr: "callgrind_annotate-3.22.0\n" },
    "valgrind-3.22.0\n",
  );
  assert.throws(() =>
    validateAnnotateVersion(
      { status: 7, signal: null, error: null, stdout: "", stderr: "callgrind_annotate-3.22.0\n" },
      "valgrind-3.22.0\n",
    ),
  );
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-command-")));
  try {
    for (const status of [0, 7]) {
      const actual = recordedCommand(
        root,
        `file-only-${status}`,
        process.execPath,
        [
          "-e",
          `require('node:fs').writeSync(1,Buffer.alloc(2*1024*1024+5,97));require('node:fs').writeSync(2,'rawstderr');process.exit(${status})`,
        ],
        { cwd: root, env: {}, timeout: 5000, readOutput: false },
      );
      assert.equal(actual.stdout, undefined);
      assert.equal(actual.stderr, undefined);
      assert.equal(actual.row.status, status);
      assert(Number.isSafeInteger(actual.row.child_pid) && actual.row.child_pid > 0);
      for (const key of ["stdout", "stderr"]) {
        const value = receipt(path.join(root, actual.row[key]));
        assert.equal(value.bytes, actual.row[`${key}_bytes`]);
        assert.equal(value.sha256, actual.row[`${key}_sha256`]);
      }
    }
    const journal = readFileSync(path.join(root, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(
      journal.map((row) => row.event),
      ["start", "end", "start", "end"],
    );
    assert.deepEqual(
      journal.filter((row) => row.event === "end").map((row) => row.status),
      [0, 7],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("hard termination preserves a durable unfinished start without inventing an end", async () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-kill-")));
  try {
    const module = new URL("commands.mjs", import.meta.url).href;
    const program = `import {recordedCommand} from ${JSON.stringify(module)};recordedCommand(${JSON.stringify(root)},'unfinished',process.execPath,['-e',"require('node:fs').writeSync(1,'began');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1500)"],{cwd:${JSON.stringify(root)},env:{},timeout:4000});`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", program], {
      stdio: "ignore",
    });
    const exited = new Promise((resolve) =>
      child.once("exit", (code, signal) => resolve({ code, signal })),
    );
    const deadline = Date.now() + 5000;
    while (
      !readFileSync(path.join(root, "commands.jsonl"), { flag: "a+" }).includes(
        Buffer.from('"event":"start"'),
      )
    ) {
      assert(Date.now() < deadline);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    child.kill("SIGKILL");
    const end = await exited;
    assert.equal(end.signal, "SIGKILL");
    const rows = readFileSync(path.join(root, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(
      rows.map((row) => row.event),
      ["start"],
    );
    // Allow only the unrelated synthetic child to close before cleaning its files.
    await new Promise((resolve) => setTimeout(resolve, 1700));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("physical file custody and streaming digests reject redirected files and preserve complete bytes", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-bytes-")));
  try {
    const bytes = Buffer.alloc(3 * 1024 * 1024 + 7, 98),
      full = path.join(root, "bytes");
    writeFileSync(full, bytes);
    assert.equal(receipt(full).sha256, HASH(bytes));
    assert.equal(receipt(full).bytes, bytes.length);
    assert(bytesAt(root, "bytes").equals(bytes));
    symlinkSync(full, path.join(root, "redirect"));
    assert.throws(() => bytesAt(root, "redirect"));
    assert.throws(() => bytesAt(root, "../outside"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("frozen observer files and capture registration stay outside every measured helper", () => {
  for (const [name, expected] of Object.entries(PIN.frozen_harness)) {
    const bytes = readFileSync(new URL(`../../../../${name}`, import.meta.url));
    assert.equal(bytes.length, expected.bytes);
    assert.equal(HASH(bytes), expected.sha256);
  }
  const capture = readFileSync(new URL("capture.rs", import.meta.url), "utf8");
  assert(
    !/Instant|elapsed|traffic::measure|individual_positive_memory|paired_positive_inputs|global_allocator|unsafe/u.test(
      capture,
    ),
  );

  assert.equal(ROOT, "crates/vize_patina/src/linter/tests/relief_parity/template_key");
});

test("staging a changed unlisted source cannot hide it behind the declared unstaged observer overlay", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-index-")));
  const git = (args) => {
    const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  try {
    git(["init", "-q"]);
    writeFileSync(path.join(root, "owner.rs"), "original observer owner\n");
    writeFileSync(path.join(root, "unlisted.rs"), "actual production source\n");
    git(["add", "."]);
    git([
      "-c",
      "user.name=ObserverControl",
      "-c",
      "user.email=observer@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-qm",
      "control",
    ]);
    requireCleanIndex(root);
    writeFileSync(path.join(root, "owner.rs"), "declared overlay\n");
    requireCleanIndex(root);
    writeFileSync(path.join(root, "unlisted.rs"), "hostile staged source\n");
    git(["add", "unlisted.rs"]);
    assert.equal(git(["diff", "--name-only"]), "owner.rs\n");
    assert.throws(() => requireCleanIndex(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("named bootstrap retains controller raw exits and merges the child manifest without hiding failure", () => {
  for (const [mode, status] of [
    ["build", 0],
    ["collect", 7],
  ]) {
    const root = realpathSync(
      mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-bootstrap-")),
    );
    try {
      const directory = path.join(
        root,
        "driver/tools/benchmarks/observers/template_key_source_counters",
      );
      mkdirSync(directory, { recursive: true });
      mkdirSync(path.join(root, "head"));
      const evidence = path.join(root, "template-key-source-counter");
      mkdirSync(evidence);
      writeFileSync(path.join(evidence, "manifest.json"), JSON.stringify({ phase: "prepared" }));
      for (const name of ["bootstrap.mjs", "commands.mjs"])
        copyFileSync(new URL(name, import.meta.url), path.join(directory, name));
      writeFileSync(
        path.join(directory, "run.mjs"),
        `import {writeFileSync} from 'node:fs';writeFileSync(${JSON.stringify(path.join(evidence, "manifest.json"))},JSON.stringify({phase:'synthetic-child-state'}));process.stdout.write('full controller stdout');process.stderr.write('full controller stderr');process.exit(${status});`,
      );
      const actual = spawnSync(process.execPath, [path.join(directory, "bootstrap.mjs"), mode], {
        encoding: "utf8",
        env: { ...process.env, GITHUB_WORKSPACE: root },
      });
      assert.equal(actual.status, status === 0 ? 0 : 1);
      const row = JSON.parse(readFileSync(path.join(evidence, "manifest.json"), "utf8"));
      assert.equal(row.phase, "synthetic-child-state");
      assert.equal(row.bootstrap_commands.length, 1);
      const raw = row.bootstrap_commands[0],
        label = mode === "build" ? "build-controller" : "counter-controller";
      assert.equal(raw.label, label);
      assert.equal(raw.status, status);
      assert.equal(raw.signal, null);
      assert.equal(raw.error, null);
      assert.equal(readFileSync(path.join(evidence, `${label}.exit`), "utf8"), `${status}\n`);
      assert.equal(readFileSync(path.join(evidence, raw.stdout), "utf8"), "full controller stdout");
      assert.equal(readFileSync(path.join(evidence, raw.stderr), "utf8"), "full controller stderr");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("owned produced image and raw metadata survive strict profile or feature refusal without guest credit", () => {
  const root = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-refused-image-")),
  );
  try {
    const head = path.join(root, "head"),
      target = path.join(root, "target"),
      out = path.join(root, "evidence");
    mkdirSync(out);
    const executable = path.join(target, "release/deps/vize_patina-0123456789abcdef");
    mkdirSync(path.dirname(executable), { recursive: true });
    const bytes = Buffer.from("synthetic owned image bytes, never executable");
    writeFileSync(executable, bytes);
    const unit = artifact();
    unit.package_id = `path+file://${head}/crates/vize_patina#0.474.0`;
    unit.manifest_path = `${head}/crates/vize_patina/Cargo.toml`;
    unit.target.src_path = `${head}/crates/vize_patina/src/lib.rs`;
    unit.executable = executable;
    unit.filenames = [executable];
    unit.features = ["refused-feature"];
    unit.profile.opt_level = "0";
    const raw = build();
    raw.stdout = [unit, { reason: "build-finished", success: true }].map(JSON.stringify).join("\n");
    const produced = retainProducedImages(raw, head, target, out);
    assert.equal(produced.images.length, 1);
    const image = produced.images[0];
    assert.equal(image.diagnostic_only, true);
    assert.equal(image.execution_eligible, false);
    assert.equal(image.retained.sha256, HASH(bytes));
    assert.equal(readFileSync(image.retained.file).equals(bytes), true);
    assert.deepEqual(JSON.parse(readFileSync(image.raw_metadata.file, "utf8")), unit);
    assertProducedImages(produced);
    assert.throws(() => validateBuild(raw, head, target));
    chmodSync(image.retained.file, 0o644);
    writeFileSync(image.retained.file, "mutated");
    assert.throws(() => assertProducedImages(produced));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("partial Cargo JSON can retain an owned image but redirected or foreign records never supply it", () => {
  const root = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "vize-source-counter-partial-image-")),
  );
  try {
    const head = path.join(root, "head"),
      target = path.join(root, "target"),
      out = path.join(root, "evidence");
    mkdirSync(out);
    const executable = path.join(target, "release/deps/vize_patina-0123456789abcdef");
    mkdirSync(path.dirname(executable), { recursive: true });
    writeFileSync(executable, "partial diagnostic image");
    const unit = artifact();
    unit.package_id = `path+file://${head}/crates/vize_patina#0.474.0`;
    unit.manifest_path = `${head}/crates/vize_patina/Cargo.toml`;
    unit.target.src_path = `${head}/crates/vize_patina/src/lib.rs`;
    unit.executable = executable;
    unit.filenames = [executable];
    const raw = build();
    raw.stdout = JSON.stringify(unit) + "\n{incomplete";
    const produced = retainProducedImages(raw, head, target, out);
    assert.equal(produced.images.length, 1);
    assert.equal(produced.parse_errors.length, 1);
    assert(produced.images[0].retained);
    assert.throws(() => validateBuild(raw, head, target));
    const foreign = structuredClone(unit);
    foreign.manifest_path = "/foreign/Cargo.toml";
    assert.equal(
      retainProducedImages({ stdout: JSON.stringify(foreign) }, head, target, out).images.length,
      0,
    );
    const redirected = structuredClone(unit);
    redirected.executable = path.join(root, "vize_patina-0123456789abcdef");
    writeFileSync(redirected.executable, "outside target");
    const refused = retainProducedImages({ stdout: JSON.stringify(redirected) }, head, target, out)
      .images[0];
    assert(refused.retention_error);
    assert.equal(refused.retained, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

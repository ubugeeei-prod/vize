import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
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
import { PIN, BUILD_ARGV, requireEnvironment, hash } from "./state.mjs";
import {
  validateBuild,
  retainCandidate,
  validateRuntime,
  executableAt,
  dependencySource,
  requireImageBinding,
  requireBuildCensus,
} from "./contract.mjs";
import {
  bytesAt,
  receipt,
  sourceFiles,
  physicalFiles,
  requireIndex,
  requireSourceBindings,
} from "./custody.mjs";
import { recordedCommand } from "./commands.mjs";
import { cargo, build, elf } from "./fixtures.mjs";

const temp = () =>
  realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-markup-build-only-control-")));
const env = () => ({
  GITHUB_EVENT_NAME: "workflow_dispatch",
  BASE_SHA: PIN.base.sha,
  HEAD_SHA: PIN.head.sha,
  DRIVER_SHA: "f".repeat(40),
  RUNNER_OS: "Linux",
  RUNNER_ARCH: "X64",
  RUSTUP_TOOLCHAIN: "1.100.0",
  CARGO_INCREMENTAL: "0",
  CARGO_BUILD_JOBS: "8",
  RAYON_NUM_THREADS: "1",
  GITHUB_RUN_ID: "1",
  GITHUB_RUN_ATTEMPT: "1",
});
test("source/platform/build environment is immutable and cannot enable instrumentation or alternate compiler flags", () => {
  requireEnvironment(env());
  for (const [key, value] of Object.entries({
    HEAD_SHA: PIN.base.sha,
    BASE_SHA: PIN.head.sha,
    DRIVER_SHA: "branch",
    GITHUB_EVENT_NAME: "pull_request",
    RUNNER_OS: "macOS",
    RUNNER_ARCH: "ARM64",
    RUSTUP_TOOLCHAIN: "stable",
    CARGO_INCREMENTAL: "1",
    CARGO_BUILD_JOBS: "16",
    RAYON_NUM_THREADS: "2",
    GITHUB_RUN_ATTEMPT: "0",
    RUSTFLAGS: "--cfg markup_reuse_instrumented",
    CARGO_PROFILE_CI_OPT_LTO: "fat",
    CARGO_TARGET_DIR: "/old",
    RUSTC_WRAPPER: "fake",
    CARGO_BUILD_RUSTFLAGS: "altered",
    CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER: "other",
  }))
    assert.throws(() => requireEnvironment({ ...env(), [key]: value }));
});
test("later manifests cannot substitute mixed source or trees while leaving the top-level pin unchanged", () => {
  const good = {
    driver: { sha: "f".repeat(40) },
    base: structuredClone(PIN.base),
    head: structuredClone(PIN.head),
  };
  requireSourceBindings(good, "f".repeat(40));
  for (const role of ["driver", "base", "head"]) {
    const changed = structuredClone(good);
    changed[role].sha = "e".repeat(40);
    assert.throws(() => requireSourceBindings(changed, "f".repeat(40)));
  }
  for (const role of ["base", "head"]) {
    const changed = structuredClone(good);
    changed[role].tree = "e".repeat(40);
    assert.throws(() => requireSourceBindings(changed, "f".repeat(40)));
  }
  assert.throws(() => (PIN.head.sha = "e".repeat(40)));
  assert.throws(() => PIN.smallvec.features.head.push("fake"));
});
test("both source roles require exact fresh normal example, owning library and SmallVec feature records", () => {
  for (const role of ["base", "head"])
    assert.deepEqual(
      validateBuild(build(cargo(role)), "/source", "/fresh", role).dependency.features,
      PIN.smallvec.features[role],
    );
  assert.deepEqual(BUILD_ARGV, [
    "rustc",
    "--locked",
    "--profile",
    "ci-opt",
    "-p",
    "vize_patina",
    "--example",
    "markup_reuse_observer",
    "--features",
    "retained-tsrx",
    "--message-format=json",
    "--verbose",
    "--color",
    "never",
    "--",
    "--check-cfg",
    "cfg(markup_reuse_instrumented)",
  ]);
});
test("malformed, duplicate, wrong-source/profile/executable/dependency receipts fail closed", () => {
  for (const mutate of [
    (r) => r.pop(),
    (r) => r.push(r[0]),
    (r) => r.push(r.at(-1)),
    (r) => (r[3].success = false),
    (r) => (r[0].fresh = true),
    (r) => (r[1].fresh = true),
    (r) => (r[2].fresh = true),
    (r) => (r[0].executable = "/outside/elf"),
    (r) => (r[0].filenames = ["/other"]),
    (r) => (r[0].manifest_path = "/wrong/Cargo.toml"),
    (r) => (r[0].target.src_path = "/wrong/main.rs"),
    (r) => (r[0].target.kind = ["bin"]),
    (r) => (r[0].features = []),
    (r) => (r[0].package_id = "path+file:///other#0.474.0"),
    (r) => (r[1].features = ["profiling"]),
    (r) => (r[1].profile.opt_level = "0"),
    (r) => (r[1].profile.debug_assertions = true),
    (r) => (r[1].target.src_path = "/wrong/lib.rs"),
    (r) => (r[2].package_id = PIN.smallvec.package_id.replace("1.16.3", "1.16.4")),
    (r) => (r[2].features = ["const_generics", "serde", "union"]),
    (r) => (r[2].features = ["serde"]),
    (r) => (r[2].profile.test = true),
    (r) => (r[2].target.kind = ["bin"]),
    (r) => r.splice(2, 1),
    (r) => r.splice(2, 0, r[2]),
    (r) => (r[2].target.src_path = "/wrong/lib.rs"),
  ]) {
    const rows = structuredClone(cargo());
    mutate(rows);
    assert.throws(() => validateBuild(build(rows), "/source", "/fresh", "base"));
  }
  const head = structuredClone(cargo("head"));
  head[2].features = ["serde", "union"];
  assert.throws(() => validateBuild(build(head), "/source", "/fresh", "head"));
  for (const change of [
    (r) => (r.status = 7),
    (r) => (r.signal = "SIGTERM"),
    (r) => (r.error = "failed"),
    (r) => (r.stdout += "\nnot-json"),
    (r) => (r.stderr += r.stderr),
    (r) => (r.stderr = r.stderr.replace("lto=thin", "lto=fat")),
    (r) =>
      (r.stderr = r.stderr.replace(
        "codegen-units=16",
        "codegen-units=16 --cfg markup_reuse_instrumented",
      )),
    (r) => (r.stderr = r.stderr.replace("codegen-units=16", "codegen-units=16 -C strip=symbols")),
  ]) {
    const raw = build();
    change(raw);
    assert.throws(() => validateBuild(raw, "/source", "/fresh", "base"));
  }
});

test("candidate image is retained before metadata refusal, with no execution, and mutations cannot receive runtime credit", () => {
  const root = temp();
  try {
    const target = path.join(root, "target"),
      out = path.join(root, "evidence"),
      file = executableAt(target);
    mkdirSync(path.dirname(file), { recursive: true });
    mkdirSync(out);
    writeFileSync(file, elf());
    const images = retainCandidate(target, out, "base");
    assert.equal(images.metadata_validated, false);
    assert.equal(images.original.sha256, hash(elf()));
    validateRuntime(images);
    assert.throws(() => validateBuild({ ...build(), status: 7 }, "/source", target, "base"));
    assert(existsSync(images.retained.file));
    assert(existsSync(images.copy.file));
    writeFileSync(file, Buffer.alloc(128));
    assert.throws(() => validateRuntime(images));
    writeFileSync(file, elf());
    rmSync(images.retained.file);
    symlinkSync(file, images.retained.file);
    assert.throws(() => validateRuntime(images));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("actual ELF class and machine cannot be replaced with a cross-only or malformed image", () => {
  for (const mutate of [
    (b) => (b[4] = 1),
    (b) => (b[5] = 2),
    (b) => b.writeUInt16LE(3, 18),
    (b) => (b[0] = 0),
  ]) {
    const root = temp();
    try {
      const target = path.join(root, "target"),
        out = path.join(root, "out"),
        file = executableAt(target);
      mkdirSync(path.dirname(file), { recursive: true });
      mkdirSync(out);
      const b = elf();
      mutate(b);
      writeFileSync(file, b);
      const retained = retainCandidate(target, out, "head");
      assert.throws(() => validateRuntime(retained));
      assert.equal(retained.metadata_validated, false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
test("retained file names, Cargo original path and source role cannot be swapped across valid images", () => {
  const good = {
    role: "head",
    source: PIN.head,
    images: {
      original: { file: executableAt("/fresh/head") },
      copy: { file: "/out/head-Cargo-executable-copy.elf" },
      retained: { file: "/out/head-normal.elf" },
    },
  };
  requireImageBinding(good, "head", "/fresh/head", "/out");
  for (const change of [
    (r) => (r.role = "base"),
    (r) => (r.source = PIN.base),
    (r) => (r.images.original.file = executableAt("/fresh/base")),
    (r) => (r.images.copy.file = "/out/base-Cargo-executable-copy.elf"),
    (r) => (r.images.retained.file = "/out/base-normal.elf"),
  ]) {
    const r = structuredClone(good);
    change(r);
    assert.throws(() => requireImageBinding(r, "head", "/fresh/head", "/out"));
  }
});
test("complete acquisition requires exactly two ordered single-build attempts and no extra or missing roles", () => {
  const good = {
    variants: Object.fromEntries(
      ["base", "head"].map((role) => [
        role,
        { metadata_validated: true, images: { metadata_validated: true } },
      ]),
    ),
    attempts: ["base", "head"].map((role) => ({ role, builds: 1, status: "validated" })),
    commands: ["base", "head"].map((role) => ({
      label: `build-${role}-normal`,
      status: 0,
      signal: null,
      error: null,
    })),
  };
  requireBuildCensus(good);
  for (const change of [
    (m) => m.attempts.pop(),
    (m) => m.attempts.reverse(),
    (m) => (m.attempts[0].builds = 2),
    (m) => (m.attempts[0].status = "starting"),
    (m) => m.commands.reverse(),
    (m) => m.commands.push(m.commands[0]),
    (m) => (m.commands[0].status = 1),
    (m) => (m.commands[0].signal = "SIGTERM"),
    (m) => (m.variants.extra = m.variants.base),
    (m) => delete m.variants.head,
    (m) => (m.variants.head.metadata_validated = false),
    (m) => (m.variants.head.images.metadata_validated = false),
  ]) {
    const m = structuredClone(good);
    change(m);
    assert.throws(() => requireBuildCensus(m));
  }
});
test("actual cached dependency physical bytes must reconcile with Cargo.lock and the complete checksum list", () => {
  const root = temp();
  try {
    const registry = path.join(root, "registry"),
      source = path.join(root, "source");
    mkdirSync(path.join(registry, "src"), { recursive: true });
    mkdirSync(source);
    writeFileSync(
      path.join(source, "Cargo.lock"),
      '[[package]]\nname = "smallvec"\nversion = "1.16.3"\nchecksum = "' + "1".repeat(64) + '"\n',
    );
    const data = {
      "Cargo.toml": "[package]\nname='smallvec'\n",
      "src/lib.rs": "// synthetic dependency source\n",
    };
    for (const [name, b] of Object.entries(data)) writeFileSync(path.join(registry, name), b);
    const checks = {
      package: "1".repeat(64),
      files: Object.fromEntries(Object.entries(data).map(([k, b]) => [k, hash(b)])),
    };
    const save = () =>
      writeFileSync(path.join(registry, ".cargo-checksum.json"), JSON.stringify(checks));
    save();
    const d = {
      package_id: PIN.smallvec.package_id,
      features: PIN.smallvec.features.base,
      manifest_path: path.join(registry, "Cargo.toml"),
      target: { src_path: path.join(registry, "src/lib.rs") },
    };
    assert.equal(dependencySource(source, d).files.length, 2);
    writeFileSync(d.target.src_path, "mutated");
    assert.throws(() => dependencySource(source, d));
    writeFileSync(d.target.src_path, data["src/lib.rs"]);
    checks.package = "2".repeat(64);
    save();
    assert.throws(() => dependencySource(source, d));
    checks.package = "1".repeat(64);
    save();
    delete checks.files["src/lib.rs"];
    save();
    assert.throws(() => dependencySource(source, d));
    checks.files["src/lib.rs"] = hash(data["src/lib.rs"]);
    checks.files["../source/Cargo.lock"] = hash(readFileSync(path.join(source, "Cargo.lock")));
    save();
    assert.throws(() => dependencySource(source, d));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("all four original Rust overlay files retain exact observed hashes and no helper/window edits", () => {
  assert.equal(PIN.harness.length, 4);
  for (const row of PIN.harness) {
    const b = readFileSync(new URL(`../../../../${row.file}`, import.meta.url));
    assert.equal(b.length, row.bytes);
    assert.equal(hash(b), row.sha256);
  }
  const source = readFileSync(new URL("run.mjs", import.meta.url), "utf8");
  assert(
    !/observer\(|parseReply|validateObservation|validateMemory|\.retained\.file\s*,\s*\["(?:list|capture|observe|memory)"/u.test(
      source,
    ),
  );
  assert(!BUILD_ARGV.includes("--cfg"));
});
test("physical all-Rust/Cargo custody catches altered, staged, flagged, missing and redirected source", () => {
  const root = temp();
  const git = (args) => {
    const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  try {
    git(["init", "-q"]);
    writeFileSync(path.join(root, "owner.rs"), "original\n");
    writeFileSync(path.join(root, "Cargo.toml"), "original\n");
    git(["add", "."]);
    git([
      "-c",
      "user.name=Control",
      "-c",
      "user.email=control@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-qm",
      "control",
    ]);
    const rows = sourceFiles(root, "head");
    assert.equal(rows.length, 2);
    physicalFiles(root, rows);
    requireIndex(root);
    writeFileSync(path.join(root, "owner.rs"), "mutated\n");
    assert.throws(() => physicalFiles(root, rows));
    git(["add", "owner.rs"]);
    assert.throws(() => requireIndex(root));
    git(["reset", "--hard", "HEAD"]);
    git(["update-index", "--assume-unchanged", "owner.rs"]);
    assert.throws(() => requireIndex(root));
    git(["update-index", "--no-assume-unchanged", "owner.rs"]);
    rmSync(path.join(root, "owner.rs"));
    assert.throws(() => physicalFiles(root, rows));
    symlinkSync(path.join(root, "Cargo.toml"), path.join(root, "owner.rs"));
    assert.throws(() => physicalFiles(root, rows));
    assert.throws(() => bytesAt(root, "../redirect"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("complete multichunk raw outputs retain actual PID/status/error while never hiding nonzero", () => {
  const root = temp();
  try {
    for (const code of [0, 7]) {
      const raw = recordedCommand(
        root,
        `raw-${code}`,
        process.execPath,
        [
          "-e",
          `process.stdout.write('x'.repeat(2*1024*1024+7));process.stderr.write('raw stderr');process.exit(${code})`,
        ],
        { cwd: root, env: process.env, timeout: 5000, readOutput: false },
      );
      assert.equal(raw.row.status, code);
      assert.equal(raw.row.signal, null);
      assert.equal(raw.row.error, null);
      assert(raw.row.child_pid > 0);
      assert.equal(raw.row.stdout_bytes, 2 * 1024 * 1024 + 7);
      assert.equal(raw.row.stdout_sha256, hash(Buffer.alloc(2 * 1024 * 1024 + 7, 120)));
      assert.equal(raw.stdout, undefined);
      assert.equal(receipt(path.join(root, raw.row.stderr)).sha256, raw.row.stderr_sha256);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("a hard-killed unrelated Node controller leaves its durable start and raw partial bytes without invented completion", async () => {
  const root = temp();
  try {
    const helper = new URL("commands.mjs", import.meta.url).href;
    const script = `import{recordedCommand}from ${JSON.stringify(helper)};recordedCommand(${JSON.stringify(root)},'partial',process.execPath,['-e',"process.stdout.write('started');setTimeout(()=>{},30000)"],{cwd:${JSON.stringify(root)},env:process.env,timeout:5000,readOutput:false});`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "ignore",
      detached: true,
    });
    for (let i = 0; i < 100; i++) {
      if (
        existsSync(path.join(root, "partial.stdout")) &&
        readFileSync(path.join(root, "partial.stdout"), "utf8") === "started"
      )
        break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(readFileSync(path.join(root, "partial.stdout"), "utf8"), "started");
    const closed = new Promise((r) => child.once("exit", r));
    process.kill(-child.pid, "SIGKILL");
    await closed;
    const journal = readFileSync(path.join(root, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(journal.length, 1);
    assert.equal(journal[0].event, "start");
    assert.equal(journal[0].label, "partial");
    assert.deepEqual(journal[0].args, [
      "-e",
      "process.stdout.write('started');setTimeout(()=>{},30000)",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("bootstrap merges fresh child state and actual raw failure; no old manifest can erase the failure", () => {
  for (const [mode, status] of [
    ["build", 0],
    ["inspect", 7],
  ]) {
    const root = temp();
    try {
      const owner = path.join(root, "driver/tools/benchmarks/observers/markup_reuse_build_only"),
        out = path.join(root, "markup-reuse-build-only");
      mkdirSync(owner, { recursive: true });
      mkdirSync(path.join(root, "head"));
      mkdirSync(out);
      writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ phase: "old" }));
      for (const name of ["bootstrap.mjs", "commands.mjs"])
        copyFileSync(new URL(name, import.meta.url), path.join(owner, name));
      writeFileSync(
        path.join(owner, "run.mjs"),
        `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(path.join(out, "manifest.json"))},JSON.stringify({phase:'fresh-child',protocol_complete:true}));process.stdout.write('full raw out');process.stderr.write('full raw err');process.exit(${status});`,
      );
      const r = spawnSync(process.execPath, [path.join(owner, "bootstrap.mjs"), mode], {
        env: { ...process.env, GITHUB_WORKSPACE: root },
      });
      assert.equal(r.status, status ? 1 : 0);
      const m = JSON.parse(readFileSync(path.join(out, "manifest.json"), "utf8"));
      assert.equal(m.phase, status ? "failed" : "fresh-child");
      assert.equal(m.protocol_complete, !status);
      assert.equal(m.bootstrap_commands.length, 1);
      assert.equal(m.bootstrap_commands[0].status, status);
      assert.equal(readFileSync(path.join(out, `${mode}-controller.exit`), "utf8"), `${status}\n`);
      assert.equal(
        readFileSync(path.join(out, m.bootstrap_commands[0].stdout), "utf8"),
        "full raw out",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

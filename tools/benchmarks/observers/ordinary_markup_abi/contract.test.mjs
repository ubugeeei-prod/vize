import assert from "node:assert/strict";
import {
  existsSync,
  readdirSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { test } from "node:test";
import { PIN, LEDGER, variants, buildArgs, environmentReceipt } from "./state.mjs";
import { parseCargo, validateBuild, validateElf, requireBuildSet } from "./build-contract.mjs";
import { fixture, build } from "./fixtures.mjs";
import {
  fileCensus,
  receipt,
  bytesAt,
  requireIndex,
  sourceIdentity,
  installOverlay,
  restoreLayout,
} from "./custody.mjs";
import { recordedCommand } from "./commands.mjs";
import { executeAndMerge } from "./bootstrap-support.mjs";
import { validateToolInventory } from "./multilib.mjs";
import { buildOne } from "./build.mjs";
import { validateReturned } from "./retention.mjs";
const temp = () => realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-ordinary-abi-control-")));
const run = (row) => validateBuild(row.variant, row.records, row.stderr, row.binding, row.bytes);
const reject = (change) => {
  const row = fixture(variants()[0]);
  change(row);
  assert.throws(() => run(row), change.toString());
};
test("exact12 actual-target/source/instrumentation build contracts and fixed guest ledger", () => {
  for (const group of [variants(true), variants()]) {
    const rows = group.map(build);
    requireBuildSet(rows, group);
    assert.throws(() => requireBuildSet(rows.slice(1), group));
    assert.throws(() => requireBuildSet([...rows].reverse(), group));
    assert.throws(() => requireBuildSet([rows[0], ...rows.slice(0, -1)], group));
  }
  assert.equal(LEDGER.total_fresh_builds, 12);
  assert.deepEqual(LEDGER.normal_Ir_pointer_bits, [64, 32]);
  assert.equal(LEDGER.normal_Ir_processes, 64);
  assert.equal(LEDGER.instrumented_processes, 64);
  assert.equal(LEDGER.total_guest_processes, 8 + 128 + 4 + 64 + 64);
  assert(variants().every((row) => buildArgs(row).includes("--locked")));
});
test("failed/truncated/duplicate Cargo completion, stale artifacts, feature/profile/source substitution fail closed", () => {
  for (const change of [
    (row) => row.records.pop(),
    (row) => row.records.push({ reason: "build-finished", success: true }),
    (row) => (row.records.at(-1).success = false),
    (row) => (row.records[0].fresh = true),
    (row) => (row.records[0].features = ["const_generics", "serde", "union"]),
    (row) => (row.records[0].package_id = row.records[0].package_id.replace("1.16.3", "1.16.4")),
    (row) => (row.records[0].profile.opt_level = "2"),
    (row) => (row.records[0].target.kind = ["example"]),
    (row) => (row.records[0].profile.test = true),
    (row) => row.records.push(row.records[0]),
    (row) => (row.records[1].features = ["retained-tsrx"]),
    (row) =>
      (row.records[1].package_id =
        "registry+https://github.com/rust-lang/crates.io-index#vize_patina@1.0.0"),
    (row) => (row.records[1].target.src_path = "/foreign/lib.rs"),
    (row) => (row.records[1].manifest_path = "/foreign/Cargo.toml"),
    (row) => (row.records[2].fresh = true),
    (row) => (row.records[2].profile.debuginfo = 2),
    (row) => (row.records[2].target.src_path = "/foreign/source.rs"),
    (row) => (row.binding.executable += "-wrong"),
    (row) => (row.binding.sha = PIN.head.sha),
    (row) => (row.binding.runtime = row.binding.executable),
    (row) => (row.binding.elf_sha256 = "a".repeat(64)),
    (row) => (row.variant.id = "head-native64-normal"),
    (row) => (row.stderr = row.stderr.replaceAll("lto=thin", "lto=fat")),
    (row) => (row.stderr = row.stderr.replaceAll("codegen-units=16", "codegen-units=1")),
    (row) => (row.stderr += "\n" + row.stderr.split("\n").at(-1)),
    (row) =>
      (row.stderr = row.stderr.replace(
        " --target ",
        " --cfg ordinary_markup_abi_instrumented --target ",
      )),
  ])
    reject(change);
  assert.throws(() => parseCargo('{"reason":"build-finished","success":false}\n'));
  assert.throws(() => parseCargo('{"reason":"build-finished","success":true}\ntruncated'));
});
test("actual ELF class/machine/load bytes and normal/instrumented custody cannot cross", () => {
  for (const arch of ["native64", "i68632"]) {
    const row = fixture(variants().find((row) => row.arch === arch));
    assert.equal(validateElf(row.bytes, arch).bits, arch === "native64" ? 64 : 32);
    assert.throws(() => validateElf(row.bytes, arch === "native64" ? "i68632" : "native64"));
    const changed = Buffer.from(row.bytes);
    changed[0] = 0;
    assert.throws(() => validateElf(changed, arch));
  }
  reject((row) => (row.bytes[row.bytes.length - 1] ^= 1));
  const row = fixture(variants().find((row) => row.mode === "instrumented"));
  row.stderr = row.stderr.replace(" --cfg ordinary_markup_abi_instrumented", "");
  assert.throws(() => run(row));
});
test("oneMiB streamed raw receipts retain multichunk stdout/stderr and nonzero exit without decoding", () => {
  const dir = temp();
  try {
    for (const status of [0, 7]) {
      const result = recordedCommand(
        dir,
        `raw-${status}`,
        process.execPath,
        [
          "-e",
          `process.stdout.write('x'.repeat(2*1024*1024+5));process.stderr.write('y'.repeat(1048581));process.exitCode=${status}`,
        ],
        { cwd: dir, env: process.env, timeout: 10000, readOutput: false },
      );
      assert.equal(result.stdout, undefined);
      assert.equal(result.row.status, status);
      assert.equal(result.row.stdout_bytes, 2 * 1024 * 1024 + 5);
      assert.equal(result.row.stderr_bytes, 1048581);
      assert.equal(result.row.stdout_sha256, receipt(path.join(dir, result.row.stdout)).sha256);
    }
    const journal = readFileSync(path.join(dir, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(
      journal.map((row) => row.event),
      ["start", "end", "start", "end"],
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("hard termination preserves a durable complete command start with exact cwd/argv and no fabricated end", async () => {
  const dir = temp();
  try {
    const helper = new URL("commands.mjs", import.meta.url).href;
    const code = `import{recordedCommand}from ${JSON.stringify(helper)};recordedCommand(${JSON.stringify(dir)},'pending',process.execPath,['-e','setTimeout(()=>{},500)'],{cwd:${JSON.stringify(dir)},env:process.env,timeout:1000,readOutput:false});`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: "ignore" });
    let row;
    for (let i = 0; i < 100; i++) {
      try {
        row = JSON.parse(readFileSync(path.join(dir, "commands.jsonl"), "utf8").trim());
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    assert(row);
    child.kill("SIGKILL");
    await new Promise((resolve) => child.once("exit", resolve));
    assert.equal(row.event, "start");
    assert.equal(row.cwd, dir);
    assert.deepEqual(row.args, ["-e", "setTimeout(()=>{},500)"]);
    assert.equal(
      readFileSync(path.join(dir, "commands.jsonl"), "utf8").trim().split("\n").length,
      1,
    );
    await new Promise((resolve) => setTimeout(resolve, 1100));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("fresh child manifest merge preserves failure and complete wrapper raw status", () => {
  const dir = temp();
  try {
    writeFileSync(
      path.join(dir, "manifest.json"),
      JSON.stringify({ status: "before", commands: [] }),
    );
    const script = `require('fs').writeFileSync('manifest.json',JSON.stringify({status:'child-failed',commands:[],child:true}));process.stdout.write('complete raw');process.exitCode=7`;
    assert.throws(() =>
      executeAndMerge(dir, "collect-controller", process.execPath, ["-e", script], {
        cwd: dir,
        env: process.env,
        timeout: 10000,
      }),
    );
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json")));
    assert.equal(manifest.status, "child-failed");
    assert.equal(manifest.child, true);
    assert.equal(manifest.bootstrap_commands[0].status, 7);
    assert.equal(readFileSync(path.join(dir, "collect-controller.exit"), "utf8"), "7\n");
    assert.equal(readFileSync(path.join(dir, "collect-controller.stdout"), "utf8"), "complete raw");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("literal hidden registry bodies survive returned artifact census; archives do not backfill omissions", () => {
  const dir = temp();
  try {
    for (const role of ["base", "head"]) {
      mkdirSync(path.join(dir, role + "-smallvec-source"));
      writeFileSync(path.join(dir, role + "-smallvec-source/.cargo_vcs_info.json"), '{"git":{}}\n');
      writeFileSync(path.join(dir, role + "-smallvec-source/.cargo-ok"), "ok");
    }
    writeFileSync(path.join(dir, "locked.crate"), "authentic archive is separate authority");
    writeFileSync(path.join(dir, "returned-census.json"), JSON.stringify(fileCensus(dir)));
    assert.equal(validateReturned(dir).physical_hidden_registry_members, true);
    const file = path.join(dir, "head-smallvec-source/.cargo-ok");
    rmSync(file);
    assert.throws(() => validateReturned(dir));
    writeFileSync(file, "changed");
    assert.throws(() => validateReturned(dir));
    rmSync(file);
    symlinkSync("../locked.crate", file);
    assert.throws(() => validateReturned(dir));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("physical sources/index flags and symlink redirection fail rather than disappear", () => {
  const dir = temp();
  try {
    const git = (args) => {
      const row = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
      assert.equal(row.status, 0, row.stderr);
      return row.stdout;
    };
    git(["init", "-q"]);
    git(["config", "user.email", "control@example.invalid"]);
    git(["config", "user.name", "Control"]);
    writeFileSync(path.join(dir, "owner.rs"), "original");
    git(["add", "owner.rs"]);
    git(["commit", "-qm", "fixture"]);
    requireIndex(dir);
    writeFileSync(path.join(dir, "owner.rs"), "staged replacement");
    git(["add", "owner.rs"]);
    assert.throws(() => requireIndex(dir));
    git(["reset", "--hard", "HEAD"]);
    git(["update-index", "--skip-worktree", "owner.rs"]);
    assert.throws(() => requireIndex(dir));
    symlinkSync("owner.rs", path.join(dir, "redirect.rs"));
    assert.throws(() => bytesAt(dir, "redirect.rs"));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("published environment receipt omits secret tokens while binding actual build/runtime inputs", () => {
  const row = environmentReceipt({
    PATH: "/bin",
    RUSTUP_TOOLCHAIN: "1.100.0",
    GITHUB_TOKEN: "secret",
    ACTIONS_RUNTIME_TOKEN: "private",
  });
  assert.equal(row.PATH, "/bin");
  assert.equal(row.RUSTUP_TOOLCHAIN, "1.100.0");
  assert(!JSON.stringify(row).includes("secret"));
  assert(!JSON.stringify(row).includes("private"));
});

test("declared private overlay restores exact source and rejects staged, hidden, physical and unlisted source drift", () => {
  const dir = temp();
  try {
    const git = (args) => {
      const row = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
      assert.equal(row.status, 0, row.stderr);
      return row.stdout.trim();
    };
    git(["init", "-q"]);
    git(["config", "user.email", "control@example.invalid"]);
    git(["config", "user.name", "Control"]);
    mkdirSync(path.dirname(path.join(dir, PIN.layout_owner)), { recursive: true });
    writeFileSync(path.join(dir, PIN.layout_owner), "// original actual owner fixture\n");
    writeFileSync(path.join(dir, "other.rs"), "// retained physical owner\n");
    git(["add", "."]);
    git(["commit", "-qm", "source fixture"]);
    const pin = { sha: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]) };
    const original = sourceIdentity(dir, pin);
    const owner = realpathSync(new URL(".", import.meta.url));
    installOverlay(owner, dir, "layout", "base");
    const fields = path.join(
      dir,
      "crates/vize_patina/src/markup/l2/surface_index/observer_layout/fields.rs",
    );
    const saved = readFileSync(fields);
    writeFileSync(fields, readFileSync(path.join(owner, "private_fields_head.rs")));
    assert.throws(() => sourceIdentity(dir, pin, "layout", false, "base"));
    writeFileSync(fields, saved);
    sourceIdentity(dir, pin, "layout", false, "base");
    writeFileSync(path.join(dir, "other.rs"), "// hidden staged change");
    git(["add", "other.rs"]);
    assert.throws(() => sourceIdentity(dir, pin, "layout", false, "base"));
    git(["reset", "HEAD", "other.rs"]);
    git(["checkout", "--", "other.rs"]);
    sourceIdentity(dir, pin, "layout", false, "base");
    restoreLayout(dir, "base");
    assert.deepEqual(sourceIdentity(dir, pin).files, original.files);
    writeFileSync(path.join(dir, ".unlisted.rs"), "// must not be ignored");
    assert.throws(() => sourceIdentity(dir, pin));
    rmSync(path.join(dir, ".unlisted.rs"));
    const file = path.join(dir, PIN.layout_owner);
    writeFileSync(file, "// physically changed");
    assert.throws(() => sourceIdentity(dir, pin));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("prospective actual32 tool preflight requires both arch plugins and does not execute a surrogate ELF", () => {
  const names = [
    "callgrind-amd64-linux",
    "callgrind-x86-linux",
    "vgpreload_core-amd64-linux.so",
    "vgpreload_core-x86-linux.so",
  ];
  const row = {
    row: { status: 0, signal: null, error: null },
    stderr: "",
    stdout: "/.\n" + names.map((name) => "/usr/libexec/valgrind/" + name).join("\n") + "\n",
  };
  assert.equal(validateToolInventory(row).length, 4);
  for (const changed of [
    { ...row, stdout: row.stdout.replace("/usr/libexec/valgrind/callgrind-x86-linux\n", "") },
    { ...row, stdout: row.stdout + "/another/callgrind-x86-linux\n" },
    { ...row, row: { ...row.row, status: 1 } },
    { ...row, stderr: "warning" },
  ])
    assert.throws(() => validateToolInventory(changed));
});

// Pure Cargo mock: no compiler or product is executed. All files are synthetic.
function mockRetention(variant, mutate, check) {
  const dir = temp(),
    out = path.join(dir, "out"),
    source = path.join(dir, "source"),
    temporary = path.join(dir, "temporary"),
    cargoHome = path.join(dir, "cargo-home");
  for (const folder of [out, path.join(out, "elf"), source, temporary, cargoHome])
    mkdirSync(folder, { recursive: true });
  const prior = Object.fromEntries(
    ["RUNNER_TEMP", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"].map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, {
    RUNNER_TEMP: temporary,
    GITHUB_RUN_ID: "900000001",
    GITHUB_RUN_ATTEMPT: "1",
  });
  const fake = fixture(variant),
    manifest = { cargo_home: cargoHome, builds: [], dependencies: {} };
  let commandCalls = 0,
    raw,
    error;
  const context = {
    paths: { [variant.role]: source },
    out,
    manifest,
    checkpoint() {},
    sources() {},
    command(label, exe, args, options) {
      assert.equal(exe, "cargo");
      commandCalls++;
      const target = options.env.CARGO_TARGET_DIR,
        records = structuredClone(fake.records);
      for (const row of records) {
        if (row.manifest_path?.startsWith(fake.binding.source_root)) {
          row.manifest_path = row.manifest_path.replace(fake.binding.source_root, source);
          row.package_id = row.package_id.replace(fake.binding.source_root, source);
          row.target.src_path = row.target.src_path.replace(fake.binding.source_root, source);
        }
      }
      const owning = records.find((row) => row.executable);
      const file = fake.binding.executable.replace(fake.binding.target_root, target);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, fake.bytes);
      owning.executable = file;
      const foreign = path.join(dir, "foreign-synthetic-file");
      writeFileSync(foreign, fake.bytes);
      const state = { records, owning, file, foreign, target, source, status: 0 };
      mutate(state);
      raw = records.map((row) => JSON.stringify(row)).join("\n") + "\n";
      writeFileSync(path.join(out, "mock.stdout"), raw);
      writeFileSync(path.join(out, "mock.stderr"), fake.stderr);
      return {
        row: {
          label,
          status: state.status,
          signal: null,
          error: null,
          stdout: "mock.stdout",
          stderr: "mock.stderr",
        },
        stdout: raw,
        stderr: fake.stderr,
      };
    },
  };
  try {
    try {
      buildOne(context, variant);
    } catch (caught) {
      error = caught;
    }
    assert(error, "mock refused output must not become a validated build");
    assert.equal(commandCalls, 1);
    check({ manifest, out, error, raw, bytes: fake.bytes });
  } finally {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true });
  }
}

test("pre-retention ownership rejects foreign, symlinked and wrong-source/kind images without copying their bytes", () => {
  for (const change of [
    (state) => (state.owning.executable = state.foreign),
    (state) => {
      rmSync(state.file);
      symlinkSync(state.foreign, state.file);
    },
    (state) => (state.owning.manifest_path = "/foreign/Cargo.toml"),
    (state) => (state.owning.target.src_path = "/foreign/source.rs"),
    (state) => (state.owning.target.kind = ["bin"]),
    (state) => (state.owning.target.crate_types = ["rlib"]),
    (state) =>
      (state.owning.package_id =
        "registry+https://github.com/rust-lang/crates.io-index#vize_patina@0.0.0"),
  ]) {
    mockRetention(variants()[0], change, ({ manifest, out, raw }) => {
      assert.equal(manifest.builds[0].partial_images.length, 0);
      assert.equal(manifest.builds[0].refused_images.length, 1);
      assert.deepEqual(readdirSync(path.join(out, "elf")), []);
      assert.equal(
        readFileSync(path.join(out, "mock.stdout"), "utf8"),
        raw,
        "suspect raw Cargo is retained unchanged",
      );
    });
  }
  mockRetention(
    variants()[0],
    (state) =>
      state.records.splice(state.records.length - 1, 0, {
        ...structuredClone(state.owning),
        executable: state.foreign,
      }),
    ({ manifest, out, bytes }) => {
      assert.equal(manifest.builds[0].refused_images.length, 1);
      assert.equal(
        manifest.builds[0].partial_images.length,
        1,
        "a foreign sibling cannot suppress genuine owned failure evidence",
      );
      assert(readFileSync(manifest.builds[0].partial_images[0].retained.file).equals(bytes));
      assert.equal(readdirSync(path.join(out, "elf")).length, 1);
    },
  );
});

test("genuinely owned profile/feature/terminal/native failures remain retained before later admission rejects them", () => {
  for (const variant of [variants()[0], variants()[2], variants(true)[0]])
    for (const [index, change] of [
      (state) => (state.owning.profile.opt_level = "2"),
      (state) => (state.owning.features = ["retained-tsrx"]),
      (state) => (state.records.at(-1).success = false),
      (state) => {
        state.status = 1;
        state.records.at(-1).success = false;
      },
    ].entries())
      mockRetention(variant, change, ({ manifest, out, bytes, error }) => {
        const partial = manifest.builds[0];
        assert.equal(partial.refused_images.length, 0);
        assert.equal(partial.partial_images.length, 1);
        assert.equal(partial.validated, false);
        assert(readFileSync(partial.partial_images[0].retained.file).equals(bytes));
        assert(existsSync(path.join(out, "mock.stdout")));
        assert.equal(error.code, "ERR_ASSERTION");
        const expected = [
          ["2", "3"],
          [["retained-tsrx"], []],
          [false, true],
          [1, 0],
        ][index];
        assert.deepEqual([error.actual, error.expected], expected);
      });
});

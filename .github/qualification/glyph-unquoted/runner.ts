import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  constants,
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateSupervision } from "./budget.ts";
import {
  array,
  callable,
  decode,
  fields,
  identities,
  integer,
  instructionDumpInventory,
  json,
  noAllocationRegression,
  packets,
  record,
  samePackets,
  sha,
  string,
  type Packet,
} from "./evidence.ts";
import {
  buildArgs,
  example,
  features,
  guest,
  ids,
  locks,
  orders,
  ownerFiles,
  parserSha256,
  patchSha256,
  protocol,
  sources,
  fixturePaths,
  overlays,
  originalFixtureHashes,
  retainedBenchMaximumBytes,
  type Role,
} from "./protocol.ts";

const here = dirname(fileURLToPath(import.meta.url));
export function childEnvironment(input: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const key of [
    "HOME",
    "PATH",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "CI",
    "CARGO_HOME",
    "RUSTUP_HOME",
    "RUSTUP_TOOLCHAIN",
    "RUSTC",
    "CARGO_BUILD_JOBS",
    "CARGO_INCREMENTAL",
    "CARGO_TARGET_DIR",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "SOURCE_DATE_EPOCH",
    "CC",
    "CXX",
    "CFLAGS",
    "CXXFLAGS",
    "CPPFLAGS",
    "LDFLAGS",
    "GIT_INDEX_FILE",
    "VIZE_INSTRUCTION_COUNTS",
    "MIMALLOC_RESERVE_OS_MEMORY",
    "MIMALLOC_PURGE_DELAY",
    "MIMALLOC_VERBOSE",
    "GLIBC_TUNABLES",
    "NATIVE_SCRIPT_BUDGET_CONTROLS_DIRECTORY",
    "NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS",
    "FORMATTER_CONTROLLER_CONTROL_DIRECTORY",
  ]) {
    const value = input[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
function providerLink(
  root: string,
  provider: string,
): { path: string; target: string; realTarget: string } {
  const path = join(root, "node_modules");
  assert.equal(
    lstatSync(path).isSymbolicLink(),
    true,
    "only the declared physical provider symlink is permitted",
  );
  assert.equal(readlinkSync(path), provider, "exact source-owned dependency provider target");
  const realTarget = realpathSync(path);
  assert.equal(realTarget, realpathSync(provider));
  return { path, target: provider, realTarget };
}
export function expectedOverlayStatus(): string {
  const tracked = overlays
    .filter(([from]) => from === "formatter_instructions.rs")
    .map(([, to]) => " M " + to);
  const untracked = [
    ...overlays
      .filter(([from]) => from !== "formatter_instructions.rs")
      .map(([, to]) => "?? " + to),
    "?? node_modules",
  ].sort();
  return [...tracked, ...untracked].join("\n");
}
function required(name: string): string {
  return string(process.env[name], name);
}
type Command = { directory: string; stdout: Buffer; stderr: Buffer };
function command(
  output: string,
  name: string,
  executable: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Command {
  assert.match(name, /^[a-z0-9-]+$/u);
  const directory = join(output, name);
  mkdirSync(directory);
  const deadline = Number(required("NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS")) * 1000;
  integer(deadline, "absolute deadline", true);
  const actualEnv = childEnvironment(env);
  assert.equal(actualEnv.HOME, process.env.HOME, "HOME is preserved");
  writeJson(join(directory, "invocation.json"), {
    executable,
    args,
    cwd,
    environment: actualEnv,
    deadline,
    parentPid: process.pid,
    startedAt: Date.now(),
  });
  const out = openSync(join(directory, "stdout.raw"), "wx"),
    err = openSync(join(directory, "stderr.raw"), "wx");
  let child: ReturnType<typeof spawnSync>;
  try {
    child = spawnSync(
      process.execPath,
      [join(here, "budget.ts"), directory, String(deadline), executable, ...args],
      { cwd, env: actualEnv, stdio: ["ignore", out, err] },
    );
  } finally {
    closeSync(out);
    closeSync(err);
  }
  writeJson(join(directory, "status.json"), {
    exitCode: child.status,
    signal: child.signal,
    spawnError: child.error?.message ?? null,
    pid: child.pid,
    finishedAt: Date.now(),
  });
  const stdout = readFileSync(join(directory, "stdout.raw")),
    stderr = readFileSync(join(directory, "stderr.raw"));
  writeJson(join(directory, "streams.json"), {
    stdoutBytes: stdout.length,
    stdoutSha256: sha(stdout),
    stderrBytes: stderr.length,
    stderrSha256: sha(stderr),
  });
  assert.equal(child.status, 0, `${name}: actual failure retained in ${directory}`);
  assert.equal(child.signal, null);
  assert.equal(child.error, undefined);
  validateSupervision(json(readFileSync(join(directory, "supervisor-status.json"))));
  const started = record(
    json(readFileSync(join(directory, "supervisor-started.json"))),
    "actual supervisor start",
  );
  assert.equal(started.pid, child.pid);
  assert.deepEqual(started.payload, { executable, argv: [...args] });
  writeJson(join(directory, "qualified-command.json"), {
    complete: true,
    rawStreamsClosedAfterOwnedGroupDrain: true,
  });
  return { directory, stdout, stderr };
}
function declaredExecutable(row: Record<string, unknown>, target: string): string {
  const executable = string(row.executable, "actual Cargo executable");
  assert.ok(isAbsolute(executable));
  assert.deepEqual(array(row.filenames, "actual Cargo filenames"), [executable]);
  const targetStat = lstatSync(target);
  assert.ok(targetStat.isDirectory() && !targetStat.isSymbolicLink());
  const inside = (directory: string, file: string) => {
    const path = relative(directory, file);
    return path !== "" && path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
  };
  assert.ok(
    inside(resolve(target), resolve(executable)),
    "Cargo output must belong to the fresh target lexically",
  );
  assert.ok(
    inside(realpathSync(target), realpathSync(executable)),
    "Cargo output must remain physically inside the fresh target",
  );
  const file = lstatSync(executable);
  assert.ok(
    file.isFile() &&
      !file.isSymbolicLink() &&
      file.size > 0 &&
      file.size <= retainedBenchMaximumBytes,
  );
  return executable;
}
export function inspectCargo(
  raw: Buffer,
  target: string,
  root: string,
  retained: string,
  expectedPackageId: string,
): { executable: string; artifacts: unknown[] } {
  let executable: string | null = null,
    finished = 0;
  const artifacts: unknown[] = [];
  const core = new Set<string>();
  for (const line of decode(raw).trimEnd().split("\n")) {
    const parsed: unknown = JSON.parse(line),
      row = record(parsed, "actual Cargo JSON");
    const reason = string(row.reason, "Cargo reason");
    if (reason === "compiler-artifact") {
      const item = record(row.target, "Cargo target"),
        profile = record(row.profile, "Cargo profile");
      const name = string(item.name, "target name"),
        kinds = array(item.kind, "target kind"),
        selected = array(row.features, "actual features");
      for (const value of [...kinds, ...selected]) string(value, "actual Cargo feature/kind");
      const packageId = string(row.package_id, "actual package identity");
      if (["vize_glyph", "davinci_harness"].includes(name) && kinds.includes("lib")) {
        assert.equal(row.fresh, false, `${name}: fresh independent target must compile`);
        assert.equal(profile.debug_assertions, false);
        assert.equal(profile.test, false);
        assert.equal(profile.opt_level, "3");
        if (name === "davinci_harness") assert.ok(selected.includes("instruction-counts"));
        else assert.deepEqual(selected, []);
        assert.ok(packageId.includes(root), `${name}: actual pinned source package required`);
        core.add(name);
      }
      if (name === example && kinds.length === 1 && kinds[0] === "bench") {
        assert.equal(executable, null, "one actual observer target");
        assert.equal(packageId, expectedPackageId);
        assert.equal(item.src_path, join(root, "crates/vize_glyph/benches", `${example}.rs`));
        assert.deepEqual(array(item.crate_types, "bench crate types"), ["bin"]);
        assert.equal(item.test, false);
        assert.deepEqual(selected, []);
        const generatedSources = overlays.map(([from, to]) => {
          const owned = join(root, to),
            expected = ownerFiles.find(([name]) => name === from);
          assert.ok(expected);
          assert.ok(lstatSync(owned).isFile() && !lstatSync(owned).isSymbolicLink());
          const physical = relative(realpathSync(root), realpathSync(owned));
          assert.ok(physical !== ".." && !physical.startsWith(".." + sep) && !isAbsolute(physical));
          const bytes = readFileSync(owned);
          assert.equal(sha(bytes), expected[1]);
          return { path: owned, bytes: bytes.length, sha256: sha(bytes) };
        });
        assert.equal(row.manifest_path, join(root, "crates/vize_glyph/Cargo.toml"));
        executable = declaredExecutable(row, target);
        // Retain the actual Cargo artifact before later profile/whole-build
        // validation can refuse it. This copy is evidence, never acceptance.
        const bytes = readFileSync(executable);
        copyFileSync(executable, retained, constants.COPYFILE_EXCL);
        chmodSync(retained, 0o755);
        assert.equal(sha(readFileSync(retained)), sha(bytes));
        writeJson(retained + ".cargo-retention.json", {
          beforeFullValidation: true,
          executable,
          retained,
          bytes: bytes.length,
          sha256: sha(bytes),
          cargoArtifact: row,
          generatedSources,
        });
        assert.equal(row.fresh, false);
        assert.equal(profile.debug_assertions, false);
        assert.equal(profile.opt_level, "3");
        assert.equal(profile.test, true);
      }
      artifacts.push(row);
    } else if (reason === "build-finished") {
      assert.equal(row.success, true);
      finished++;
    } else
      assert.ok(
        ["compiler-message", "build-script-executed"].includes(reason),
        `unexpected Cargo reason ${reason}`,
      );
  }
  assert.equal(finished, 1);
  assert.equal(core.size, 2);
  assert.notEqual(executable, null);
  if (executable === null) throw new Error("missing actual executable");
  return { executable, artifacts };
}
async function main(): Promise<void> {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.0");
  const home = required("HOME"),
    output = resolve(required("FORMATTER_OUTPUT")),
    driver = resolve(required("FORMATTER_DRIVER_ROOT"));
  assert.equal(output, resolve(required("RUNNER_TEMP"), "glyph-unquoted-observation"));
  assert.equal(existsSync(output), false);
  mkdirSync(output);
  const inherited = childEnvironment({
    ...process.env,
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    RUSTUP_TOOLCHAIN: "1.100.0",
    SOURCE_DATE_EPOCH: protocol.buildSourceDateEpoch,
    RUSTC_WRAPPER: "",
    RUSTC_WORKSPACE_WRAPPER: "",
  });
  writeJson(join(output, "protocol.json"), protocol);
  for (const [name, expected] of ownerFiles)
    assert.equal(sha(readFileSync(join(here, name))), expected, `frozen owner ${name}`);
  const parserPath = join(driver, "tools/benchmarks/scripts/instruction-counts-lib.mjs");
  assert.equal(sha(readFileSync(parserPath)), parserSha256);
  const module: unknown = await import(pathToFileURL(parserPath).href);
  const parseDump = callable(module, "parseCallgrind"),
    parseIdentities = callable(module, "parseIdentities"),
    validateAllocator = callable(module, "validateAllocatorSetup");
  const run = (
    name: string,
    executable: string,
    args: readonly string[],
    cwd = driver,
    env = inherited,
  ) => command(output, name, executable, args, cwd, env);
  const git = (name: string, args: readonly string[], cwd: string, env = inherited) =>
    decode(run(name, "git", args, cwd, env).stdout).trimEnd();
  assert.equal(git("driver-sha", ["rev-parse", "HEAD"], driver), required("FORMATTER_DRIVER_SHA"));
  assert.equal(git("driver-clean", ["status", "--porcelain=v1"], driver), "");
  writeJson(join(output, "driver-identity.json"), {
    sha: required("FORMATTER_DRIVER_SHA"),
    tree: git("driver-tree", ["rev-parse", "HEAD^{tree}"], driver),
    nodeExecutable: process.execPath,
    nodeSha256: sha(readFileSync(process.execPath)),
    nodeVersion: process.version,
    protocolSha256: sha(readFileSync(join(output, "protocol.json"))),
  });
  const driverSource = join(output, "driver-source");
  mkdirSync(driverSource);
  for (const name of [
    "formatter_instructions.rs",
    "protocol.ts",
    "evidence.ts",
    "evidence.test.ts",
    "runner.ts",
    "budget.ts",
    "budget-fixture.ts",
    "budget.test.ts",
    "controller.ts",
    "controller-fixture.ts",
    "controller.test.ts",
    "archive-hashes.ts",
  ])
    copyFileSync(join(here, name), join(driverSource, name));
  mkdirSync(join(driverSource, "fixtures"));
  for (const [from] of overlays)
    if (from.startsWith("fixtures/")) copyFileSync(join(here, from), join(driverSource, from));
  copyFileSync(parserPath, join(driverSource, "instruction-counts-lib.mjs"));
  const controls = join(output, "actual-linux-controls");
  const tests = (result: Command, count: number) => {
    const text = decode(result.stdout);
    for (const [label, expected] of [
      ["tests", count],
      ["pass", count],
      ["fail", 0],
      ["cancelled", 0],
      ["skipped", 0],
      ["todo", 0],
    ] as const)
      assert.match(text, new RegExp(`^# ${label} ${expected}$`, "m"));
  };
  tests(
    run(
      "linux-controls",
      process.execPath,
      ["--test", "--test-reporter=tap", join(here, "budget.test.ts")],
      driver,
      { ...inherited, NATIVE_SCRIPT_BUDGET_CONTROLS_DIRECTORY: controls },
    ),
    3,
  );
  tests(
    run(
      "whole-controller-control",
      process.execPath,
      ["--test", "--test-reporter=tap", join(here, "controller.test.ts")],
      driver,
      {
        ...inherited,
        FORMATTER_CONTROLLER_CONTROL_DIRECTORY: join(output, "actual-whole-controller-control"),
      },
    ),
    1,
  );
  tests(
    run("pure-controls", process.execPath, [
      "--test",
      "--test-reporter=tap",
      join(here, "evidence.test.ts"),
    ]),
    10,
  );
  const rustc = decode(
    run("rustc-path", "rustup", ["which", "--toolchain", "1.100.0", "rustc"]).stdout,
  ).trimEnd();
  const cargo = decode(
    run("cargo-path", "rustup", ["which", "--toolchain", "1.100.0", "cargo"]).stdout,
  ).trimEnd();
  assert.ok(rustc.startsWith("/") && cargo.startsWith("/"));
  const rustcVersion = decode(run("rustc-identity", rustc, ["-vV"]).stdout);
  assert.match(rustcVersion, /^rustc 1\.100\.0 /mu);
  assert.match(rustcVersion, /^host: x86_64-unknown-linux-gnu$/mu);
  assert.match(decode(run("cargo-identity", cargo, ["-vV"]).stdout), /^cargo 1\.100\.0 /mu);
  const toolHashes = {
    rustc: sha(readFileSync(rustc)),
    cargo: sha(readFileSync(cargo)),
    libc: sha(readFileSync("/lib/x86_64-linux-gnu/libc.so.6")),
  };
  writeJson(join(output, "actual-tools.json"), { rustc, cargo, toolHashes });
  run("valgrind-identity", "/usr/bin/valgrind", ["--version"]);
  run("cpu-affinity", "/usr/bin/taskset", ["-pc", String(process.pid)]);
  const observer = readFileSync(join(here, "formatter_instructions.rs"));
  const roots: Record<Role, string> = {
    base: resolve(required("FORMATTER_BASE_ROOT")),
    head: resolve(required("FORMATTER_HEAD_ROOT")),
  };
  mkdirSync(join(output, "bins"));
  mkdirSync(join(output, "targets"));
  const binaries: Partial<Record<Role, { path: string; sha256: string }>> = {};
  let referenceMetadata: string | null = null;
  for (const role of ["base", "head"] as const) {
    const root = roots[role],
      target = join(output, "targets", role),
      metadataTarget = join(output, `metadata-target-${role}`),
      env = { ...inherited, CARGO_TARGET_DIR: target, RUSTC: rustc };
    assert.equal(git(`source-${role}`, ["rev-parse", "HEAD"], root), sources[role].sha);
    assert.equal(git(`tree-${role}`, ["rev-parse", "HEAD^{tree}"], root), sources[role].tree);
    assert.equal(git(`clean-${role}`, ["status", "--porcelain=v1"], root), "");
    for (const [path, expected] of locks)
      assert.equal(sha(readFileSync(join(root, path))), expected);
    for (const path of ["package.json", "pnpm-lock.yaml"])
      assert.equal(
        sha(readFileSync(join(root, path))),
        sha(readFileSync(join(driver, path))),
        `one matching physical dependency provider: ${path}`,
      );
    const provider = join(driver, "node_modules");
    assert.ok(statSync(provider).isDirectory());
    assert.equal(existsSync(join(root, "node_modules")), false);
    symlinkSync(provider, join(root, "node_modules"), "dir");
    for (const [path, expected] of originalFixtureHashes)
      assert.equal(sha(readFileSync(join(root, path))), expected);
    for (const [from, to] of overlays) {
      const destination = join(root, to);
      if (from === "formatter_instructions.rs")
        assert.equal(
          sha(readFileSync(destination)),
          sha(readFileSync(join(driver, to))),
          "unchanged owning original bench before overlay",
        );
      else assert.equal(existsSync(destination), false);
      writeFileSync(destination, readFileSync(join(here, from)));
    }
    const overlayStatus = expectedOverlayStatus();
    writeJson(join(output, `provider-${role}-before.json`), providerLink(root, provider));
    assert.equal(
      git(`overlay-${role}`, ["status", "--porcelain=v1", "--untracked-files=all"], root),
      overlayStatus,
    );
    const metadata = run(
      `metadata-${role}`,
      cargo,
      ["metadata", "--locked", "--format-version", "1", "--features", features],
      root,
      { ...env, CARGO_TARGET_DIR: metadataTarget },
    );
    const parsed = record(json(metadata.stdout), "full actual metadata"),
      packages = array(parsed.packages, "complete packages"),
      resolveGraph = record(parsed.resolve, "complete resolution"),
      nodes = array(resolveGraph.nodes, "complete nodes");
    assert.ok(packages.length > 0 && nodes.length > 0);
    assert.equal(parsed.workspace_root, root);
    assert.equal(parsed.target_directory, metadataTarget);
    const canonical = decode(metadata.stdout)
      .replaceAll(root, "$SOURCE")
      .replaceAll(metadataTarget, "$TARGET");
    if (referenceMetadata === null) referenceMetadata = canonical;
    else
      assert.equal(
        canonical,
        referenceMetadata,
        "entire resolved graph equality, only source/target absolute prefixes normalized",
      );
    assert.equal(existsSync(target), false, "independent fresh target has never built");
    const build = run(`build-${role}`, cargo, buildArgs, root, env);
    const binary = join(output, "bins", role);
    const metadataGlyph = packages.filter(
      (p) =>
        record(p, "metadata package").manifest_path === join(root, "crates/vize_glyph/Cargo.toml"),
    );
    assert.equal(metadataGlyph.length, 1);
    const expectedPackageId = string(
      record(metadataGlyph[0], "owning metadata package").id,
      "owning package ID",
    );
    const receipt = inspectCargo(build.stdout, target, root, binary, expectedPackageId);
    const bytes = readFileSync(receipt.executable);
    assert.equal(bytes.subarray(0, 4).toString("hex"), "7f454c46");
    assert.equal(sha(readFileSync(binary)), sha(bytes));
    binaries[role] = { path: binary, sha256: sha(bytes) };
    writeJson(join(output, `build-${role}-receipt.json`), {
      source: sources[role],
      target,
      profile: "release",
      features,
      buildArgs,
      overlaySha256: sha(observer),
      metadataPackages: packages.length,
      metadataNodes: nodes.length,
      binary: { path: binary, bytes: bytes.length, sha256: sha(bytes) },
      artifacts: receipt.artifacts,
    });
    assert.equal(
      git(`post-${role}`, ["status", "--porcelain=v1", "--untracked-files=all"], root),
      overlayStatus,
    );
    writeJson(join(output, `provider-${role}-after.json`), providerLink(root, provider));
    for (const [path, expected] of locks)
      assert.equal(sha(readFileSync(join(root, path))), expected);
  }
  git("fetch-local-original", ["fetch", "--no-tags", roots.base, sources.base.sha], roots.head);
  const patch = run(
    "actual-patch",
    "git",
    [
      "diff",
      "--binary",
      "--full-index",
      "--no-ext-diff",
      "--no-renames",
      sources.base.sha,
      sources.head.sha,
    ],
    roots.head,
  ).stdout;
  assert.equal(sha(patch), patchSha256);
  const patchPath = join(output, "source.patch");
  writeFileSync(patchPath, patch, { flag: "wx" });
  const indexEnv = { ...inherited, GIT_INDEX_FILE: join(output, "inverse.index") };
  git("inverse-read", ["read-tree", sources.head.sha], roots.head, indexEnv);
  git("inverse-apply", ["apply", "--cached", "--reverse", patchPath], roots.head, indexEnv);
  assert.equal(git("inverse-tree", ["write-tree"], roots.head, indexEnv), sources.base.tree);
  const affinity = run("actual-cpu-list", "cat", ["/proc/self/status"]).stdout;
  const cpuMatch = /^Cpus_allowed_list:\s*(\d+)(?:[-,]|$)/mu.exec(decode(affinity));
  if (cpuMatch?.[1] === undefined) throw new Error("actual allowed CPU required");
  const cpu = cpuMatch[1];
  const guestRoot = join(output, "guest");
  mkdirSync(guestRoot);
  const executable = join(guestRoot, "observer");
  const observed: Record<Role, { allocations: Packet[][]; instructions: number[][] }> = {
    base: { allocations: [], instructions: [] },
    head: { allocations: [], instructions: [] },
  };
  for (const [round, order] of orders.entries())
    for (const role of order) {
      const binary = binaries[role];
      if (binary === undefined) throw new Error("missing actual binary");
      assert.equal(sha(readFileSync(binary.path)), binary.sha256);
      copyFileSync(binary.path, executable);
      chmodSync(executable, 0o755);
      assert.equal(sha(readFileSync(executable)), binary.sha256);
      const guestEnv = { HOME: home, ...guest };
      const native = run(
        `native-${round}-${role}`,
        "/usr/bin/taskset",
        ["-c", cpu, "./observer", "allocations"],
        guestRoot,
        guestEnv,
      );
      assert.equal(sha(readFileSync(executable)), binary.sha256);
      const nativePackets = packets(native.stdout, "allocations");
      observed[role].allocations.push(nativePackets);
      const prefix = join(output, `callgrind-${round}-${role}`);
      const measured = run(
        `instructions-${round}-${role}`,
        "/usr/bin/taskset",
        [
          "-c",
          cpu,
          "/usr/bin/valgrind",
          "--tool=callgrind",
          "--instr-atstart=no",
          "--cache-sim=no",
          "--branch-sim=no",
          "--combine-dumps=no",
          `--callgrind-out-file=${prefix}.%p`,
          "./observer",
        ],
        guestRoot,
        { ...guestEnv, VIZE_INSTRUCTION_COUNTS: "1" },
      );
      assert.equal(sha(readFileSync(executable)), binary.sha256);
      samePackets(nativePackets, packets(measured.stdout, "instructions"));
      validateAllocator(decode(measured.stderr));
      const registered = identities(parseIdentities(decode(measured.stderr)));
      assert.equal(registered.size, 6);
      for (const [index, id] of ids.entries()) {
        const identity = record(registered.get(id), "actual identity");
        fields(identity, ["bench_id", "fixture", "window"], "identity");
        assert.deepEqual(identity, {
          bench_id: id,
          fixture: fixturePaths[index],
          window: "stage-return",
        });
      }
      const dumps = readdirSync(output).filter((name) =>
        name.startsWith(`callgrind-${round}-${role}.`),
      );
      instructionDumpInventory(
        dumps.map((name) => ({ name, text: decode(readFileSync(join(output, name))) })),
        `callgrind-${round}-${role}`,
        decode(measured.stderr),
      );
      const values = new Map<string, number>();
      let zero = 0;
      for (const name of dumps) {
        const path = join(output, name),
          parsed: unknown = parseDump(decode(readFileSync(path)));
        if (parsed === null) {
          zero++;
          continue;
        }
        const row = record(parsed, "actual named dump");
        fields(row, ["bench_id", "instructions"], "named dump");
        const id = string(row.bench_id, "dump identity");
        assert.ok(ids.includes(id));
        assert.equal(values.has(id), false);
        values.set(id, integer(row.instructions, "actual positive Ir", true));
      }
      assert.equal(zero, 2);
      assert.equal(values.size, 6);
      const instructions = ids.map((id) => {
        const value = values.get(id);
        if (value === undefined) throw new Error("missing original window");
        return value;
      });
      observed[role].instructions.push(instructions);
      writeJson(join(output, `observed-${round}-${role}.json`), {
        role,
        source: sources[role],
        round,
        binarySha256: binary.sha256,
        actualGuestExecutableSha256: sha(readFileSync(executable)),
        cpu,
        nativePackets,
        instructions,
        dumpFiles: dumps,
        zeroTerminationDumps: zero,
      });
    }
  writeJson(join(output, "full-comparison-inputs.json"), observed);
  for (const role of ["base", "head"] as const) {
    assert.equal(observed[role].allocations.length, 3);
    assert.equal(observed[role].instructions.length, 3);
    const first = observed[role].allocations[0];
    if (first === undefined) throw new Error("missing first complete native packet set");
    for (const repeat of observed[role].allocations) samePackets(first, repeat);
    for (const repeat of observed[role].instructions)
      assert.deepEqual(
        repeat,
        observed[role].instructions[0],
        "all three actual instruction repeats must agree; no selected minimum",
      );
  }
  for (let round = 0; round < 3; round++) {
    const base = observed.base.allocations[round],
      head = observed.head.allocations[round],
      baseIr = observed.base.instructions[round],
      headIr = observed.head.instructions[round];
    if (base === undefined || head === undefined || baseIr === undefined || headIr === undefined)
      throw new Error("missing fixed paired repetition");
    noAllocationRegression(base, head);
    for (let index = 0; index < 6; index++) {
      const a = baseIr[index],
        b = headIr[index];
      if (a === undefined || b === undefined || b > a)
        throw new Error(`${ids[index]}: actual Ir regression ${a}/${b}`);
    }
  }
  for (const role of ["base", "head"] as const) {
    assert.equal(
      git(`final-${role}`, ["status", "--porcelain=v1", "--untracked-files=all"], roots[role]),
      expectedOverlayStatus(),
    );
    writeJson(
      join(output, `provider-${role}-final.json`),
      providerLink(roots[role], join(driver, "node_modules")),
    );
    for (const [path, expected] of locks)
      assert.equal(sha(readFileSync(join(roots[role], path))), expected);
  }
  assert.deepEqual(
    {
      rustc: sha(readFileSync(rustc)),
      cargo: sha(readFileSync(cargo)),
      libc: sha(readFileSync("/lib/x86_64-linux-gnu/libc.so.6")),
    },
    toolHashes,
  );
  assert.equal(git("final-driver-clean", ["status", "--porcelain=v1"], driver), "");
  writeJson(join(output, "comparison.json"), {
    pass: true,
    protocol,
    observed,
    caveat:
      "Existing public formatter six-case deterministic qualification only; original check+10.37% HOLD is separate and unchanged; no wall latency or complete Davinci migration credit",
  });
}
const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url) await main();

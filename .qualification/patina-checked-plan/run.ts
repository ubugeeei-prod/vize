import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { capture } from "./capture.ts";
import { retainFrame } from "./frames.ts";
import {
  assess,
  hash,
  instructionDumps,
  json,
  object,
  observations,
  requireAllocator,
  requireRustPass,
  save,
  selectBinary,
  text,
  type Sample,
} from "./evidence.ts";
import {
  BUILD_SOURCE_DATE_EPOCH,
  LIBC_DISPATCH,
} from "../../tools/benchmarks/scripts/instruction-counts-lib.mjs";

const driver = path.dirname(fileURLToPath(import.meta.url));
const root = fs.realpathSync(process.cwd());
const temp = fs.realpathSync(process.env.RUNNER_TEMP ?? "");
const evidence = path.join(temp, "patina-checked-plan-evidence");
fs.mkdirSync(evidence, { recursive: true });
const p = object(json(path.join(driver, "plan.json")));
assert.equal(p.repository, process.env.GITHUB_REPOSITORY);
assert.equal(p.workflowRef, process.env.GITHUB_WORKFLOW_REF);
assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(process.env.GITHUB_SHA, process.env.GITHUB_WORKFLOW_SHA);
assert.match(process.env.GITHUB_WORKFLOW_SHA ?? "", /^[a-f0-9]{40}$/);
for (const key of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
  assert.match(process.env[key] ?? "", /^[1-9][0-9]*$/);
assert.equal(process.version, "v24.14.0");
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
const deadline = Number(process.env.VIZE_CHECKED_PLAN_DEADLINE_MS),
  finalDeadline = deadline + 2 * 60_000;
assert(
  Number.isSafeInteger(deadline) && deadline > Date.now() && deadline <= Date.now() + 44 * 60_000,
);
const cancel = new AbortController();
process.once("SIGTERM", () => cancel.abort());
process.once("SIGINT", () => cancel.abort());
for (const key of Object.keys(process.env))
  assert(!/^CARGO_PROFILE_|^CARGO_ENCODED_RUSTFLAGS$/.test(key));
const criteria = object(p.criteria),
  sources = object(p.sources);
const strings = (value: unknown) => {
  assert(Array.isArray(value) && value.every((item): item is string => typeof item === "string"));
  return value;
};
const cases = strings(p.caseNames),
  order = strings(p.order),
  gated = strings(criteria.allocationFields);
assert.equal(cases.length, 14);
assert.equal(new Set(cases).size, 14);
assert.deepEqual(
  order,
  Array.from({ length: 3 }, () => ["base", "candidate", "candidate", "base"]).flat(),
);
assert.deepEqual(Object.keys(sources).sort(), ["base", "candidate"]);
assert.equal(object(sources.base).original, "5f4b7aa078c90d67894e89230e1e76d32e932817");
assert.equal(object(sources.candidate).original, "00e1f33dba3440631f4d2b4f41264d95a8d2d9af");
assert.equal(
  gated.join(","),
  "calls,reallocations,requestedBytes,liveDeltaBytes,peakBytesOverStart",
);
for (const key of ["payload", "control", "probePath", "parentPath", "probeSha256"])
  assert(typeof p[key] === "string");
const payload = String(p.payload),
  control = String(p.control);
const env: NodeJS.ProcessEnv = {
  ...process.env,
  RUSTUP_TOOLCHAIN: "1.100.0",
  CARGO_INCREMENTAL: "0",
  RUSTFLAGS: "-C target-cpu=x86-64",
  SOURCE_DATE_EPOCH: BUILD_SOURCE_DATE_EPOCH,
  VALGRIND_REQUESTS_VALGRIND_INCLUDE: "/usr/include",
};
const outcomes: { label: string; passed: boolean }[] = [];
let allDrained = true,
  sequence = 0;
async function call(
  label: string,
  argv: string[],
  cwd = root,
  environment = env,
  finalizing = false,
) {
  const key = `${String(sequence++).padStart(3, "0")}-${label}`;
  const result = await capture({
    evidence,
    label: key,
    argv,
    cwd,
    env: environment,
    deadline: finalizing ? finalDeadline : deadline,
    signal: finalizing ? undefined : cancel.signal,
  });
  console.log(`${key}: code=${result.code}, drained=${result.drained}, passed=${result.passed}`);
  outcomes.push({ label: key, passed: result.passed });
  allDrained &&= result.drained;
  assert(allDrained, "unresolved owned group blocks every later command/custody query");
  assert(result.passed, `command failed: ${key}; original raw/status retained`);
  return {
    stdout: path.join(evidence, key + ".stdout"),
    stderr: path.join(evidence, key + ".stderr"),
  };
}
async function git(cwd: string, label: string, args: string[], finalizing = false) {
  const result = await call(label, ["git", ...args], cwd, env, finalizing);
  return text(result.stdout).trim();
}
const roots = {
  base: fs.realpathSync(path.join(root, "base")),
  candidate: fs.realpathSync(path.join(root, "head")),
};
type Role = keyof typeof roots;
async function sourceIdentity(role: Role, phase: string, finalizing = false) {
  const cwd = roots[role],
    expected = object(sources[role]);
  assert.equal(
    await git(cwd, `${phase}-${role}-head`, ["rev-parse", "HEAD"], finalizing),
    expected.sha,
  );
  assert.equal(
    await git(cwd, `${phase}-${role}-tree`, ["rev-parse", "HEAD^{tree}"], finalizing),
    expected.tree,
  );
  assert.equal(
    await git(
      cwd,
      `${phase}-${role}-clean`,
      ["status", "--porcelain", "--untracked-files=no"],
      finalizing,
    ),
    "",
  );
  assert.equal(hash(path.join(cwd, String(p.probePath))), p.probeSha256);
  const paths = (
    await git(
      cwd,
      `${phase}-${role}-locks`,
      [
        "ls-files",
        "--",
        "Cargo.lock",
        ":(glob)**/Cargo.lock",
        "pnpm-lock.yaml",
        ":(glob)**/pnpm-lock.yaml",
        "rust-toolchain.toml",
        "Cargo.toml",
        ".cargo/config.toml",
      ],
      finalizing,
    )
  ).split("\n");
  const identity = {
    source: expected,
    probeSha256: p.probeSha256,
    files: Object.fromEntries(paths.map((file) => [file, hash(path.join(cwd, file))])),
  };
  if (phase === "before") {
    const archived = path.join(evidence, `source-${role}`);
    fs.mkdirSync(archived);
    for (const file of [String(p.parentPath), String(p.probePath)])
      fs.copyFileSync(path.join(cwd, file), path.join(archived, path.basename(file)));
  }
  save(path.join(evidence, `${phase}-${role}.json`), identity);
  return identity;
}
const headerFiles = strings(p.headerFiles);
const headers = () => Object.fromEntries(headerFiles.map((file) => [file, hash(file)]));
let initialHeaders: ReturnType<typeof headers> | undefined;
const identities: Partial<Record<Role, Awaited<ReturnType<typeof sourceIdentity>>>> = {};
const binaries: Partial<Record<Role, ReturnType<typeof selectBinary>>> = {};
const samples: Sample[] = [];
let failure: string | null = null,
  comparisonPassed = false;
try {
  assert.equal(
    await git(root, "driver-head", ["rev-parse", "HEAD"]),
    process.env.GITHUB_WORKFLOW_SHA,
  );
  save(path.join(evidence, "run-identity.json"), {
    repository: process.env.GITHUB_REPOSITORY,
    runId: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    workflowRef: process.env.GITHUB_WORKFLOW_REF,
    workflowSha: process.env.GITHUB_WORKFLOW_SHA,
    workDeadline: deadline,
    finalDeadline,
    sources,
  });
  const reuse = object(p.reuse);
  assert.equal(hash(path.join(driver, "capture.ts")), reuse.captureSha256);
  assert.equal(hash(path.join(driver, "capture.test.ts")), reuse.captureTestsSha256);
  assert.equal(
    hash(path.join(root, "tools/benchmarks/scripts/instruction-counts-lib.mjs")),
    reuse.callgrindParserSha256,
  );
  // FD/raw/status capture also covers installation. No product compiles yet.
  await call("install-update", ["sudo", "apt-get", "update", "-qq"]);
  await call("install-tools", [
    "sudo",
    "apt-get",
    "install",
    "-y",
    "--no-install-recommends",
    "valgrind",
    "libclang-dev",
    "clang",
  ]);
  const tools = await call("versions", ["rustc", "-Vv"]);
  assert.match(text(tools.stdout), /^rustc 1\.100\.0 /);
  await call("cargo-version", ["cargo", "-Vv"]);
  await call("valgrind-version", ["valgrind", "--version"]);
  await call("objdump-version", ["/usr/bin/objdump", "--version"]);
  await call("tool-packages", ["dpkg-query", "-W", "valgrind", "libc6", "libclang-dev"]);
  initialHeaders = headers();
  save(path.join(evidence, "headers-before.json"), initialHeaders);
  fs.mkdirSync(path.join(evidence, "headers"));
  for (const file of headerFiles)
    fs.copyFileSync(file, path.join(evidence, "headers", path.basename(file)));
  const cpp = await call("real-header-macros", [
    "cc",
    "-x",
    "c",
    "-E",
    "-dM",
    "-include",
    "valgrind/valgrind.h",
    "-include",
    "valgrind/callgrind.h",
    "-",
  ]);
  const macros = text(cpp.stdout);
  const major = /^#define __VALGRIND_MAJOR__\s+([0-9]+)$/m.exec(macros);
  assert(major && Number(major[1]) >= 3, "actual Valgrind headers required");
  for (const name of [
    "__VALGRIND_MAJOR__",
    "RUNNING_ON_VALGRIND",
    "CALLGRIND_START_INSTRUMENTATION",
    "CALLGRIND_DUMP_STATS_AT",
  ])
    assert(
      new RegExp(`^#define ${name}(?:\\(|\\s)`, "m").test(macros),
      `actual header macro absent: ${name}`,
    );
  for (const role of ["base", "candidate"] as const) {
    identities[role] = await sourceIdentity(role, "before");
    const spec = object(sources[role]);
    assert.deepEqual(
      (
        await git(roots[role], `${role}-overlay-diff`, [
          "diff",
          "--name-only",
          String(spec.original),
          "HEAD",
        ])
      ).split("\n"),
      [p.parentPath, p.probePath],
    );
    const previous = await call(
      `${role}-original-body`,
      ["git", "show", `${spec.original}:${p.parentPath}`],
      roots[role],
    );
    assert.equal(
      fs.readFileSync(path.join(roots[role], String(p.parentPath)), "utf8"),
      text(previous.stdout) +
        '\n#[cfg(all(test, feature = "micro-profiling"))]\nmod checked_plan_probe;\n',
    );
    const target = path.join(temp, `checked-plan-${role}-target`);
    assert(!fs.existsSync(target));
    assert.deepEqual(
      headers(),
      initialHeaders,
      "headers must precede and remain stable during BOTH fresh compiles",
    );
    const built = await call(
      `${role}-cargo`,
      [
        "cargo",
        "test",
        "--locked",
        "--profile",
        "ci-opt",
        "-p",
        "vize_maestro",
        "--lib",
        "--features",
        "micro-profiling,davinci_harness/instruction-counts",
        "--no-run",
        "--message-format=json",
      ],
      roots[role],
      { ...env, CARGO_TARGET_DIR: target },
    );
    assert.deepEqual(headers(), initialHeaders);
    binaries[role] = selectBinary(text(built.stdout), roots[role], target);
    save(path.join(evidence, `${role}-binary.json`), binaries[role]);
    await retainFrame(role, binaries[role], evidence, call);
  }
  assert.deepEqual(
    identities.base?.files,
    identities.candidate?.files,
    "same original lock/profile/toolchain inputs",
  );
  const guestDir = path.join(temp, "checked-plan-guest");
  fs.mkdirSync(guestDir);
  const guest = path.join(guestDir, "probe");
  const guestEnv: NodeJS.ProcessEnv = {
    PATH: "/usr/bin:/bin",
    LANG: "C",
    LC_ALL: "C",
    GLIBC_TUNABLES: LIBC_DISPATCH,
    RUST_TEST_THREADS: "1",
  };
  save(path.join(evidence, "build-environment.json"), {
    RUSTFLAGS: env.RUSTFLAGS,
    SOURCE_DATE_EPOCH: env.SOURCE_DATE_EPOCH,
    guestEnv,
    criteria,
  });
  async function execute(role: Role, name: string, instructions: boolean, label: string) {
    const binary = binaries[role]!;
    assert.equal(hash(binary.executable), binary.sha256);
    if (fs.existsSync(guest)) fs.unlinkSync(guest);
    fs.symlinkSync(binary.executable, guest);
    const dir = path.join(evidence, label);
    fs.mkdirSync(dir);
    const argv = [guest, "--exact", name, "--ignored", "--nocapture", "--test-threads=1"];
    const command = instructions
      ? [
          "valgrind",
          "--tool=callgrind",
          "--instr-atstart=no",
          "--cache-sim=no",
          "--branch-sim=no",
          `--callgrind-out-file=${dir}/callgrind`,
          "--error-exitcode=97",
          ...argv,
        ]
      : argv;
    const raw = await call(
      label,
      command,
      guestDir,
      instructions ? { ...guestEnv, VIZE_INSTRUCTION_COUNTS: "1" } : guestEnv,
    );
    const stdout = text(raw.stdout),
      stderr = text(raw.stderr);
    requireRustPass(stdout, name);
    requireAllocator(stderr);
    return { dir, stderr };
  }
  // Every actual product binary must prove real instrumentation BEFORE ANY payload.
  for (const role of ["base", "candidate"] as const) {
    for (const name of [control, payload]) {
      const raw = await call(
        `${role}-${name === control ? "control" : "payload"}-inventory`,
        [binaries[role]!.executable, "--list", "--ignored", "--exact", name],
        guestDir,
        guestEnv,
      );
      assert.deepEqual(
        text(raw.stdout)
          .split("\n")
          .filter((line) => line.endsWith(": test")),
        [`${name}: test`],
      );
    }
    await execute(role, control, false, `${role}-allocation-controls`);
    const observed = await execute(role, control, true, `${role}-instruction-controls`);
    instructionDumps(observed.dir, observed.stderr, [
      "versioned-lint-workspace-edit.instruction-positive",
    ]);
  }
  save(path.join(evidence, "controls-before-payload.json"), {
    bothActualBinaries: true,
    actualPositiveIr: true,
    headers: initialHeaders,
  });
  for (const mode of ["allocations", "instructions"])
    for (const [index, value] of order.entries()) {
      assert(value === "base" || value === "candidate");
      const role = value;
      const observed = await execute(
        role,
        payload,
        mode === "instructions",
        `${mode}-${index}-${role}`,
      );
      const rows = observations(observed.stderr, mode, cases);
      const counts =
        mode === "instructions"
          ? instructionDumps(
              observed.dir,
              observed.stderr,
              cases.map((name) => `versioned-lint-workspace-edit.${name}`),
            )
          : null;
      samples.push({ role, mode, rows, instructions: counts });
    }
  save(path.join(evidence, "all-observations.json"), samples);
  assess(samples, cases, gated);
  comparisonPassed = true;
} catch (error) {
  failure = String(error);
  console.error(failure);
} finally {
  try {
    assert(allDrained, "source/binary final custody requires confirmed owned group drain");
    for (const role of ["base", "candidate"] as const) {
      const after = await sourceIdentity(role, "after", true);
      if (identities[role]) assert.deepEqual(after, identities[role]);
      if (binaries[role]) assert.equal(hash(binaries[role]!.executable), binaries[role]!.sha256);
    }
    if (initialHeaders) {
      const after = headers();
      save(path.join(evidence, "headers-after.json"), after);
      assert.deepEqual(after, initialHeaders);
    }
  } catch (error) {
    failure ??= String(error);
  }
  fs.mkdirSync(path.join(evidence, "driver"), { recursive: true });
  for (const name of fs.readdirSync(driver))
    if (/\.(?:ts|json|pkl|md)$/.test(name))
      fs.copyFileSync(path.join(driver, name), path.join(evidence, "driver", name));
  save(path.join(evidence, "result.json"), {
    state: "unqualified",
    scope: "fixed private API instrumented System allocation/Ir only",
    comparisonPassed: comparisonPassed && !failure,
    failure,
    outcomes,
    sources,
    criteria,
    sampleCount: samples.length,
    latencyCredit: false,
    rssCredit: false,
    nativeAdoptionCredit: false,
    whole6876Credit: false,
  });
}
process.exitCode = failure || !comparisonPassed ? 1 : 0;

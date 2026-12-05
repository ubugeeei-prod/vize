import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { arch, platform, release, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

type Pins = {
  source: string;
  tree: string;
  parent: string;
  kernel: string;
  node: string;
  originalRun: number;
  originalJob: number;
  originalArtifact: number;
  originalArtifactSha256: string;
  owningSources: { path: string; blob: string; sha256: string }[];
};
type Result = {
  status: number | null;
  signal: NodeJS.Signals | null;
  pid: number | null;
  timedOut: boolean;
  error: string | null;
  stdout: string;
  stderr: string;
};
function requireExitKillSupport(help: string): void {
  assert.match(
    help,
    /^\s*--kill-on-exit(?:[ \t\r\n]|$)/m,
    "actual strace must advertise --kill-on-exit",
  );
}
if (process.argv[2] === "--self-test") {
  for (const help of [
    "  --kill-on-exit  kill tracees",
    "--kill-on-exit",
    "\t--kill-on-exit\r\n",
    "Usage:\n  --kill-on-exit\n",
  ])
    assert.doesNotThrow(() => requireExitKillSupport(help));
  for (const help of [
    "",
    "  --kill-on-exit-disabled  unsupported",
    "Note: --kill-on-exit is unavailable",
    "  --kill-on-exit=off",
  ])
    assert.throws(() => requireExitKillSupport(help), /must advertise/);
  process.stdout.write(
    JSON.stringify({
      controls: 8,
      passed: 8,
      fixtureLaunchAttempts: 0,
      performanceMeasurements: 0,
      qualificationCredit: 0,
    }) + "\n",
  );
  process.exit(0);
}
assert.equal(process.argv.length, 2, "unknown controller mode");
const self = realpathSync(fileURLToPath(import.meta.url));
const driver = resolve(dirname(self), "../../../..");
const source = realpathSync(process.env.PRODUCT_ROOT ?? "");
const output = resolve(process.env.EVIDENCE_ROOT ?? "");
const pins = JSON.parse(readFileSync(join(dirname(self), "pins.json"), "utf8")) as Pins;
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const blob = (bytes: Buffer) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex");
const save = (name: string, data: unknown) =>
  writeFileSync(join(output, name), JSON.stringify(data, null, 2) + "\n");
// Refuse reuse before writing any receipt. No existing observation can be replaced.
assert(process.env.EVIDENCE_ROOT && process.env.PRODUCT_ROOT && process.env.DRIVER_SHA);
assert(!existsSync(output), "existing evidence directory");
mkdirSync(output);
let commands = 0;
let fixtureLaunchAttempts = 0;
let phase = "authentication";
const errors: { message: string; stack?: string }[] = [];
const error = (value: unknown) =>
  value instanceof Error
    ? { message: value.message, stack: value.stack }
    : { message: String(value) };
const started = Date.now();
async function run(
  label: string,
  executable: string,
  argv: string[],
  cwd: string,
  deadlineMs = 15000,
): Promise<Result> {
  const stem = String(++commands).padStart(2, "0") + "-" + label;
  const stdout = join(output, stem + ".stdout");
  const stderr = join(output, stem + ".stderr");
  const stdoutFd = openSync(stdout, "wx");
  const stderrFd = openSync(stderr, "wx");
  save(stem + ".start.json", {
    executable,
    argv,
    cwd,
    deadlineMs,
    startedAt: new Date().toISOString(),
  });
  let result: Omit<Result, "stdout" | "stderr">;
  try {
    result = await new Promise((done) => {
      let timedOut = false;
      let failure: string | null = null;
      const child = spawn(executable, argv, {
        cwd,
        detached: true,
        stdio: ["ignore", stdoutFd, stderrFd],
      });
      const kill = (signal: NodeJS.Signals) => {
        if (!child.pid) return;
        try {
          process.kill(-child.pid, signal);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ESRCH") failure = String(e);
        }
      };
      let hard: NodeJS.Timeout | undefined;
      const timer = setTimeout(() => {
        timedOut = true;
        kill("SIGTERM");
        hard = setTimeout(() => kill("SIGKILL"), 5000);
      }, deadlineMs);
      child.once("error", (e) => {
        failure = String(e);
      });
      child.once("close", (status, signal) => {
        clearTimeout(timer);
        if (hard) clearTimeout(hard);
        done({ status, signal, pid: child.pid ?? null, timedOut, error: failure });
      });
    });
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  const out = readFileSync(stdout);
  const err = readFileSync(stderr);
  save(stem + ".end.json", {
    ...result,
    endedAt: new Date().toISOString(),
    stdoutBytes: out.length,
    stdoutSha256: sha256(out),
    stderrBytes: err.length,
    stderrSha256: sha256(err),
  });
  return { ...result, stdout, stderr };
}
function success(r: Result, label: string): Result {
  assert.equal(r.status, 0, label);
  assert.equal(r.signal, null, label);
  assert.equal(r.error, null, label);
  assert.equal(r.timedOut, false, label);
  return r;
}
async function git(root: string, label: string, argv: string[]) {
  const r = success(await run(label, "git", ["--no-replace-objects", ...argv], root), label);
  return readFileSync(r.stdout);
}
async function authenticateDriver(label: string) {
  assert.equal(self, join(driver, "tools/benchmarks/observers/kernel_prefix_syscalls/capture.ts"));
  const head = (await git(driver, label + "-driver-head", ["rev-parse", "HEAD"])).toString().trim();
  assert.equal(head, process.env.DRIVER_SHA);
  assert.equal(head, process.env.GITHUB_SHA);
  assert.equal(
    (await git(driver, label + "-driver-status", ["status", "--porcelain", "--untracked-files=no"]))
      .length,
    0,
  );
  const rows = [];
  for (const path of [
    ".github/workflows/shipped-profile-measure.yml",
    "tools/benchmarks/observers/kernel_prefix_syscalls/capture.ts",
    "tools/benchmarks/observers/kernel_prefix_syscalls/pins.json",
  ]) {
    const physical = join(driver, path);
    assert(lstatSync(physical).isFile());
    assert.equal(realpathSync(physical), physical);
    const bytes = readFileSync(physical);
    assert.deepEqual(bytes, await git(driver, label + "-driver-file", ["show", head + ":" + path]));
    rows.push({ path, bytes: bytes.length, sha256: sha256(bytes) });
  }
  save(label + "-driver.json", { head, rows });
}
async function authenticateSource(label: string) {
  const identity = (
    await git(source, label + "-source-head", ["show", "--no-patch", "--format=%H%n%T%n%P", "HEAD"])
  )
    .toString()
    .trim()
    .split("\n");
  assert.deepEqual(identity, [pins.source, pins.tree, pins.parent]);
  assert.equal(
    (await git(source, label + "-source-status", ["status", "--porcelain", "--untracked-files=no"]))
      .length,
    0,
  );
  const rows = [];
  for (const expected of pins.owningSources) {
    const path = join(source, expected.path);
    assert(lstatSync(path).isFile());
    assert.equal(realpathSync(path), path);
    const bytes = readFileSync(path);
    assert.equal(blob(bytes), expected.blob);
    assert.equal(sha256(bytes), expected.sha256);
    assert.deepEqual(
      bytes,
      await git(source, label + "-source-file", ["show", pins.source + ":" + expected.path]),
    );
    rows.push({ ...expected, bytes: bytes.length });
  }
  save(label + "-source.json", { identity, rows });
}
try {
  save("investigation.json", {
    pins,
    driverSha: process.env.DRIVER_SHA,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    purpose: "One functional syscall investigation, never qualification or favorable retry",
    originalFailureStatus: "HOLD",
    qualificationCredit: 0,
    performanceMeasurements: 0,
  });
  await authenticateDriver("before");
  await authenticateSource("before");
  assert.equal(platform(), "linux");
  assert.equal(arch(), "x64");
  assert.equal(release(), pins.kernel, "matching failed kernel required");
  assert.equal(process.version, pins.node);
  assert.equal(tmpdir(), "/tmp", "same authored fixture location required");
  for (const name of ["NODE_OPTIONS", "NODE_PATH", "LD_PRELOAD"]) assert(!process.env[name], name);
  save("runtime.json", {
    platform: platform(),
    arch: arch(),
    release: release(),
    version: process.version,
    execPath: process.execPath,
    executableSha256: sha256(readFileSync(process.execPath)),
    source,
    driver,
    temporaryDirectory: tmpdir(),
    runnerName: process.env.RUNNER_NAME,
    runnerOs: process.env.RUNNER_OS,
  });
  for (const [name, path] of [
    ["proc-version", "/proc/version"],
    ["process-limits", "/proc/self/limits"],
    ["mountinfo", "/proc/self/mountinfo"],
    ["mounts", "/proc/mounts"],
    ["protected-symlinks", "/proc/sys/fs/protected_symlinks"],
  ])
    writeFileSync(join(output, name + ".txt"), readFileSync(path));
  for (const [name, argv] of [
    ["uname", ["-a"]],
    ["findmnt", ["--json", "-T", "/tmp", "-o", "TARGET,SOURCE,FSTYPE,OPTIONS"]],
    ["stat", ["-f", "/tmp"]],
  ] as const)
    success(await run(name, name, [...argv], source), name);
  phase = "strace-setup";
  const probe = await run("strace-version-probe", "strace", ["--version"], source);
  if (probe.error?.includes("ENOENT")) {
    success(
      await run(
        "install-strace",
        "sudo",
        ["apt-get", "install", "--no-install-recommends", "--yes", "strace"],
        source,
        90000,
      ),
      "install strace",
    );
  } else success(probe, "strace probe");
  success(await run("strace-version", "strace", ["--version"], source), "strace version");
  success(
    await run(
      "strace-package",
      "dpkg-query",
      ["-W", "-f=${Package} ${Version} ${Architecture}\n", "strace"],
      source,
    ),
    "strace package",
  );
  const resolved = success(await run("strace-path", "which", ["strace"], source), "strace path");
  const strace = realpathSync(readFileSync(resolved.stdout, "utf8").trim());
  save("strace-image.json", { path: strace, sha256: sha256(readFileSync(strace)) });
  const help = success(await run("strace-help", strace, ["--help"], source), "strace help");
  requireExitKillSupport(readFileSync(help.stdout, "utf8"));
  phase = "single-traced-positive-fixture";
  fixtureLaunchAttempts += 1;
  const test = await run(
    "traced-positive-fixture",
    strace,
    [
      "-f",
      "--kill-on-exit",
      "-ttt",
      "-T",
      "-v",
      "-s",
      "4096",
      "-yy",
      "-e",
      "trace=statx,newfstatat,stat,lstat,readlink,readlinkat,openat,openat2,getdents64",
      "-o",
      join(output, "syscalls.log"),
      process.execPath,
      "--test",
      "--test-reporter=tap",
      "--test-name-pattern=^actual kernel prefix preserves full rejected finite-alias provenance and every whole Vue byte$",
      "tests/tooling/davinci-canonical-corpus-kernel-prefix.test.ts",
    ],
    source,
    120000,
  );
  save("test-result.json", { ...test, originalFailureStatus: "HOLD", qualificationCredit: 0 });
  success(test, "traced fixture; even success does not clear original failure");
  const stdout = readFileSync(test.stdout, "utf8");
  assert.match(stdout, /# pass 1(?:\r?\n|$)/);
  assert.match(stdout, /# fail 0(?:\r?\n|$)/);
  assert.match(stdout, /# skipped 3(?:\r?\n|$)/);
  phase = "diagnostic-observation-complete-original-hold";
} catch (e) {
  errors.push(error(e));
} finally {
  // All final checks run independently, even after a source or diagnostic failure.
  try {
    await authenticateSource("finally");
  } catch (e) {
    errors.push(error(e));
  }
  try {
    await authenticateDriver("finally");
  } catch (e) {
    errors.push(error(e));
  }
  save("receipt.json", {
    phase,
    commands,
    fixtureLaunchAttempts,
    errors,
    elapsedMs: Date.now() - started,
    originalFailureStatus: "HOLD",
    qualificationCredit: 0,
    performanceMeasurements: 0,
  });
}
if (errors.length) process.exitCode = 1;

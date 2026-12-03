/** Fixed diagnostic campaign. Test failures remain failures; no qualification or retries. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess, SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = "2fe98bc3ca14a337e94cf6afb12a21e17e688f31";
const test = "tests/tooling/davinci-canonical-corpus-native-walk.test.mjs";
const pattern = "^unchanged original Rust, physical bytes and independent logical Git walk agree at the actual kernel boundary$";
const out = "target/differential/canonical-native-walk-diagnostic";
const failureRoot = "target/differential/canonical-native-walk-failures";
const cases = ["untraced-01", "traced-01", "traced-02", "untraced-02", "traced-03", "untraced-03", "untraced-04", "traced-04"];
interface Image { bytes: number; sha256: string }
interface CommandReceipt {
  label: string; executable: string; args: readonly string[]; pid: number | null;
  status: number | null; signal: NodeJS.Signals | null; error: string | null;
  startedAt: number; timeout: number; deadline: number;
  timedOut: boolean; residualGroup: boolean; groupGone: boolean;
  stdout?: Image; stderr?: Image; finishedAt?: number;
}
interface DiagnosticResult { label: string; traced: boolean; process: CommandReceipt; namedTests: string[]; observations: string[] }
interface Campaign {
  schema: number; base: string; driver: string | undefined; source: string | undefined;
  cases: readonly string[]; started: number; deadline: number; jobMinutes: number; workMinutes: number; reserveMinutes: number;
  coldDefinition: string; traceScope: string; qualification: boolean; status: string; results: DiagnosticResult[];
  tree?: string; firstControllerError?: { message: string; stack: string | undefined };
}
const sha = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const save = (file: string, value: unknown): void => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const readText = (file: string): string => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
function noSuchProcess(error: unknown): boolean { return error instanceof Error && "code" in error && error.code === "ESRCH"; }
function record(value: unknown): asserts value is Record<string, unknown> { assert(value !== null && typeof value === "object" && !Array.isArray(value)); }
assert.equal(process.platform, "linux");
assert.equal(process.version, "v24.14.0");
fs.mkdirSync(out, { recursive: true });
assert(!fs.existsSync(path.join(out, "campaign.json")), "never overwrite a prior campaign");
const started = Number(process.env.VIZE_NATIVE_WALK_STARTED_MS);
const startedUptime = Number(process.env.VIZE_NATIVE_WALK_STARTED_UPTIME);
assert(Number.isSafeInteger(started) && started <= Date.now());
assert(Number.isFinite(startedUptime) && startedUptime > 0 && startedUptime <= os.uptime());
assert.equal(fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(), process.env.VIZE_NATIVE_WALK_BOOT_ID);
const deadline = started + 12 * 60_000;
const now = () => Math.max(Date.now(), started + (os.uptime() - startedUptime) * 1000);
const campaign: Campaign = { schema: 1, base, driver: process.env.GITHUB_SHA, source: process.env.VIZE_NATIVE_WALK_SOURCE_SHA, cases, started, deadline,
  jobMinutes: 20, workMinutes: 12, reserveMinutes: 8,
  coldDefinition: "independent new Node process and newly created fixture per case; OS caches are not flushed or claimed cold",
  traceScope: "syscall paths/results/process tree only; strace alone cannot establish an internal RCU restart or cache cause",
  qualification: false, status: "running", results: [] };
save(path.join(out, "campaign.json"), campaign);

async function run(label: string, executable: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env, cap = 90_000): Promise<CommandReceipt> {
  const directory = path.join(out, label);
  fs.mkdirSync(directory);
  const remaining = Math.floor(deadline - now());
  assert(remaining > 0, "fixed work deadline expired; no later cases may launch");
  const timeout = Math.min(cap, remaining);
  const stdout = fs.openSync(path.join(directory, "stdout.bin"), "wx");
  let stderr: number;
  try { stderr = fs.openSync(path.join(directory, "stderr.bin"), "wx"); }
  catch (error) { fs.closeSync(stdout); throw error; }
  const receipt: CommandReceipt = { label, executable, args, pid: null, status: null, signal: null, error: null,
    startedAt: now(), timeout, deadline, timedOut: false, residualGroup: false, groupGone: false };
  save(path.join(directory, "process.json"), receipt);
  let child: ChildProcess | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined, killTimer: ReturnType<typeof setTimeout> | undefined;
  let closed: Promise<void> | undefined;
  const alive = () => {
    if (!child?.pid) return false;
    try { process.kill(-child.pid, 0); return true; }
    catch (error) { if (noSuchProcess(error)) return false; throw error; }
  };
  const signal = (name: NodeJS.Signals): void => {
    if (!child?.pid) return;
    try { process.kill(-child.pid, name); }
    catch (error) { if (!noSuchProcess(error)) receipt.error ??= String(error); }
  };
  const stop = () => {
    receipt.timedOut = true;
    try { save(path.join(directory, "process.json"), receipt); }
    catch (error) { receipt.error ??= String(error); }
    signal("SIGTERM");
    killTimer ??= setTimeout(() => signal("SIGKILL"), 2000);
  };
  process.once("SIGTERM", stop);
  try {
    child = spawn(executable, args, { env, stdio: ["ignore", stdout, stderr], detached: true });
    receipt.pid = child.pid ?? null;
    const launched = child;
    closed = new Promise<void>((resolve) => launched.once("close", (status, receivedSignal) => {
      receipt.status = status; receipt.signal = receivedSignal; resolve();
    }));
    child.once("error", (error) => { receipt.error = String(error); });
    save(path.join(directory, "process.json"), receipt);
    timer = setTimeout(stop, timeout);
    await closed;
    receipt.residualGroup = alive();
    if (receipt.residualGroup) {
      receipt.error ??= "launcher closed with a residual owned process group";
      signal("SIGTERM");
    }
    const forceAt = now() + 2000, cleanupUntil = forceAt + 3000;
    while (alive() && now() < cleanupUntil) {
      if (now() >= forceAt) signal("SIGKILL");
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
    receipt.groupGone = !alive();
  } catch (error) {
    receipt.error ??= String(error);
    signal("SIGKILL");
  } finally {
    clearTimeout(timer); clearTimeout(killTimer); process.removeListener("SIGTERM", stop);
    if (child?.pid && alive()) {
      signal("SIGKILL");
      const until = now() + 3000;
      while (alive() && now() < until) await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
    receipt.groupGone = !alive();
    if (closed) {
      let wait: ReturnType<typeof setTimeout> | undefined;
      try { await Promise.race([closed, new Promise<void>((resolve) => { wait = setTimeout(resolve, 1000); })]); }
      finally { clearTimeout(wait); }
    }
    fs.closeSync(stdout); fs.closeSync(stderr);
    for (const name of ["stdout", "stderr"] as const) {
      const bytes = fs.readFileSync(path.join(directory, name + ".bin"));
      receipt[name] = { bytes: bytes.length, sha256: sha(bytes) };
    }
    receipt.finishedAt = now();
    save(path.join(directory, "process.json"), receipt);
  }
  return receipt;
}
function successful(row: CommandReceipt): void {
  assert.equal(row.status, 0); assert.equal(row.signal, null); assert.equal(row.error, null);
  assert.equal(row.timedOut, false); assert.equal(row.residualGroup, false); assert.equal(row.groupGone, true);
}

try {
  const identity = await run("git-identity", "git", ["rev-parse", "HEAD", "HEAD^{tree}"], process.env, 5000);
  successful(identity);
  const [head, tree] = readText(path.join(out, "git-identity/stdout.bin")).trim().split("\n");
  assert(head && tree);
  assert.equal(head, process.env.VIZE_NATIVE_WALK_SOURCE_SHA);
  campaign.tree = tree;
  const changed = spawnSync("git", ["diff", "--name-only", base, head], { encoding: "utf8", timeout: 5000 });
  assert.equal(changed.status, 0); assert.equal(changed.signal, null); assert.equal(changed.error, undefined);
  const allowed = [test, "tests/tooling/canonical-native-walk-failure-custody.test.ts", "tests/tooling/support/canonical-native-walk-failure.ts", "tests/tooling/support/canonical-native-walk-diagnostic.ts", ".qualification/native-walk/diagnostic-workflow.yml", ".qualification/native-walk/tsconfig.json", ".github/workflows/pr-rust-checks.yml", "tools/config/pkl/workflows/checks/pr-rust-checks.pkl"];
  assert.deepEqual(changed.stdout.trim().split("\n").sort(), allowed.sort());
  const critical = ["tests/tooling/fixtures/canonical_corpus_collector_original.rs", "tests/davinci_test_support/src/corpus.rs", ...["inventory.mjs", "native-walk.ts", "logical-walk.ts", "finite-walk.mjs", "recapture.ts"].map((name) => "tools/support/compat/github/canonical-corpus-" + name)];
  const sourceImages: { path: string; bytes: number; sha256: string }[] = [];
  for (const file of [...allowed, ...critical]) {
    const bytes = fs.readFileSync(file);
    const baseline: SpawnSyncReturns<Buffer> = spawnSync("git", ["show", `${head}:${file}`], { timeout: 5000 });
    assert.equal(baseline.status, 0); assert.equal(baseline.error, undefined);
    assert.deepEqual(bytes, baseline.stdout, "source image changed");
    const retained = path.join(out, "source", file);
    fs.mkdirSync(path.dirname(retained), { recursive: true });
    fs.writeFileSync(retained, bytes, { flag: "wx" });
    sourceImages.push({ path: file, bytes: bytes.length, sha256: sha(bytes) });
  }
  save(path.join(out, "source-images.json"), sourceImages);
  const clean = await run("git-clean-before", "git", ["status", "--porcelain=v1", "--untracked-files=all"], process.env, 5000);
  successful(clean); assert.equal(readText(path.join(out, "git-clean-before/stdout.bin")), "");
  for (const file of ["/proc/version", "/proc/self/mountinfo", "/proc/sys/kernel/random/boot_id"])
    fs.copyFileSync(file, path.join(out, path.basename(file) + ".raw"));
  for (const [label, command, args] of [["rustc-version", "rustc", ["-vV"]], ["strace-version", "strace", ["--version"]], ["uname", "uname", ["-a"]]] as const) {
    const result = await run(label, command, args, process.env, 5000);
    successful(result);
  }
  const controls = await run("custody-controls", process.execPath, ["--test", "--test-reporter=tap", "tests/tooling/canonical-native-walk-failure-custody.test.ts"]);
  successful(controls);
  const controlTap = readText(path.join(out, "custody-controls/stdout.bin"));
  for (const line of ["# tests 3", "# pass 3", "# fail 0", "# skipped 0"]) assert(controlTap.split(/\r?\n/u).includes(line));
  for (const label of cases) {
    const traced = label.startsWith("traced-");
    const fixtureTmp = path.resolve(out, "actual-fixtures", label);
    fs.mkdirSync(fixtureTmp, { recursive: true });
    assert.deepEqual(fs.readdirSync(fixtureTmp), [], "each control starts with its own empty fixture root");
    const args = ["--test", "--test-reporter=tap", `--test-name-pattern=${pattern}`, test];
    const trace = ["-ff", "-ttt", "-T", "-yy", "-s", "4096", "-e", "trace=%file,%process", "-o", path.resolve(out, label, "trace"), process.execPath, ...args];
    const result = await run(label, traced ? "strace" : process.execPath, traced ? trace : args,
      { ...process.env, TMPDIR: fixtureTmp, TMP: fixtureTmp, TEMP: fixtureTmp, VIZE_NATIVE_WALK_CASE: label, VIZE_NATIVE_WALK_DIAGNOSTIC_EVIDENCE: "1" });
    const tap = readText(path.join(out, label, "stdout.bin"));
    const observations = fs.existsSync(failureRoot) ? fs.readdirSync(failureRoot).filter((name) => {
      const identity = path.join(failureRoot, name, "identity.json");
      if (!fs.existsSync(identity)) return false;
      const value: unknown = JSON.parse(fs.readFileSync(identity, "utf8")); record(value);
      return value.case === label;
    }) : [];
    const named = tap.split(/\r?\n/u).filter((line) => /^(?:not )?ok [0-9]+ - unchanged original Rust, physical bytes and independent logical Git walk agree at the actual kernel boundary$/u.test(line));
    campaign.results.push({ label, traced, process: result, namedTests: named, observations });
    save(path.join(out, "campaign.json"), campaign);
    if (result.timedOut || !result.groupGone) throw new Error("bounded process cleanup failed; later cases cannot launch");
  }
  for (const image of sourceImages) assert.equal(sha(fs.readFileSync(image.path)), image.sha256, "source changed during diagnostic");
  const after = await run("git-clean-after", "git", ["status", "--porcelain=v1", "--untracked-files=all"], process.env, 5000);
  successful(after); assert.equal(readText(path.join(out, "git-clean-after/stdout.bin")), "");
  assert.equal(campaign.results.length, 8);
  assert(campaign.results.every((row) => row.process.status === 0 && row.process.signal === null && row.process.error === null && row.namedTests.length === 1 && row.namedTests[0]?.startsWith("ok ") && row.observations.length === 1), "diagnostic observed a failure; retain all fixed independent cases, never promote a later success");
  campaign.status = "all-fixed-diagnostic-cases-completed-without-test-failure; no qualification";
} catch (error) {
  campaign.status = "diagnostic-failure";
  campaign.firstControllerError = { message: String(error), stack: error instanceof Error ? error.stack : undefined };
  process.exitCode = 1;
} finally {
  save(path.join(out, "campaign.json"), campaign);
}

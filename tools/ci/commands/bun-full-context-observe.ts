// Private observation: preserve the real dev-before-production/full-package laws.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { configuredNodeLauncher } from "../../support/process-launcher.ts";

const root = process.cwd();
const output = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP!, "vize-bun-full-context-"));
const packageRoot = path.join(root, "npm/builder/unplugin");
const reports = path.join(root, "target/vize-tests/test-output/unplugin-vize");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const save = (file: string, value: unknown) =>
  fs.writeFileSync(path.join(output, file), JSON.stringify(value, null, 2) + "\n");
const lookup = (name: "bun" | "gdb") =>
  spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
const bun = lookup("bun"),
  gdb = lookup("gdb");
assert.ok(bun && gdb, "Actual Bun and a process-owned debugger are required");
const relativeTests = fs
  .readdirSync(path.join(packageRoot, "src"), { recursive: true })
  .map(String)
  .filter((file) => file.endsWith(".test.ts"));
const tests = [
  ...relativeTests.filter((file) => !file.includes(path.sep)).sort(),
  ...relativeTests.filter((file) => file.includes(path.sep)).sort(),
].map((file) => "src/" + file.replaceAll(path.sep, "/"));
assert.ok(tests.includes("src/bun-serve.test.ts") && tests.length > 5);
const providers = fs
  .readdirSync(path.join(root, "npm/native"))
  .filter((file) => file.endsWith(".node"))
  .map((file) => ({ file, sha256: sha(fs.readFileSync(path.join(root, "npm/native", file))) }));
save("authority.json", {
  source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  bun,
  bunVersion: spawnSync(bun, ["--version"], { encoding: "utf8" }).stdout.trim(),
  gdbVersion: spawnSync(gdb, ["--version"], { encoding: "utf8" }).stdout.split("\n")[0],
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  ambientRustMinStack: process.env.RUST_MIN_STACK ?? null,
  physicalNativeCandidates: providers,
  nativeCandidateMeaning:
    "physical source-build candidate; execution mappings require a stopped process",
  fullSuiteFiles: tests.map((file) => ({
    file,
    sha256: sha(fs.readFileSync(path.join(packageRoot, file))),
  })),
  sourceSuiteCommands: "tools/config/pkl/package-tasks/npm/builder/unplugin/tasks.pkl",
  kernelAndCoreSettingsChanged: false,
});
assert.equal(providers.length, 1, "one physical source-build candidate");
execFileSync("git", ["diff", "--exit-code", "HEAD", "--", "npm/builder/unplugin"], {
  stdio: "pipe",
});
const commandFile = path.join(output, "capture.gdb");
fs.writeFileSync(
  commandFile,
  `set pagination off
set confirm off
set print thread-events off
set print elements 32
handle SIGPIPE nostop noprint pass
python
import gdb
def retain_stop(event):
    if isinstance(event, gdb.SignalEvent):
        print("VIZE_DEBUGGER_STOP_SIGNAL=" + event.stop_signal)
        for command in ["info sharedlibrary", "info proc mappings", "thread apply all bt 80"]:
            try:
                gdb.execute(command)
            except gdb.error as error:
                print("VIZE_DEBUGGER_CAPTURE_ERROR=" + str(error))
gdb.events.stop.connect(retain_stop)
end
run
`,
);
const wrapper = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP!, "vize-bun-owned-debugger-"));
fs.writeFileSync(
  path.join(wrapper, "bun"),
  configuredNodeLauncher(new URL("./bun-full-context-debugger.cjs", import.meta.url), {
    bun,
    gdb,
    commands: commandFile,
  }),
  { mode: 0o755 },
);
type Row = {
  label: string;
  context: string;
  debugger: boolean;
  status: number | null;
  signal: string | null;
  error: string | null;
  stackOverflow: boolean;
  debuggerStopped: boolean;
  stdout: { bytes: number; sha256: string };
  stderr: { bytes: number; sha256: string };
  reports: { phase: string; bytes: number; sha256: string }[];
};
const observations: Row[] = [];
const deadline = Date.now() + 12 * 60_000;
function observe(label: string, full: boolean, debuggerEnabled: boolean) {
  assert.ok(Date.now() < deadline, "bounded total observation time");
  for (const phase of ["dev", "production"])
    fs.rmSync(path.join(reports, `bun-serve-${phase}-report/report.json`), { force: true });
  const selected = full ? tests : ["src/bun-serve.test.ts"];
  const command = [
    "/usr/bin/timeout",
    "--kill-after=5s",
    "180s",
    process.execPath,
    "--test",
    "--test-reporter=tap",
    ...selected,
  ];
  const environment = { ...process.env };
  if (debuggerEnabled) environment.PATH = wrapper + path.delimiter + environment.PATH;
  const result = spawnSync(command[0]!, command.slice(1), {
    cwd: packageRoot,
    env: environment,
    timeout: 190_000,
    maxBuffer: 32 * 1024 * 1024,
    killSignal: "SIGKILL",
  });
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(output, label + ".stdout.bin"), stdout);
  fs.writeFileSync(path.join(output, label + ".stderr.bin"), stderr);
  const combined = Buffer.concat([stdout, stderr]);
  const row: Row = {
    label,
    context: full ? "all original unplugin test files" : "original dev then production file",
    debugger: debuggerEnabled,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stackOverflow: combined.includes(Buffer.from("overflowed its stack")),
    debuggerStopped: combined.includes(Buffer.from("VIZE_DEBUGGER_STOP_SIGNAL=")),
    stdout: { bytes: stdout.length, sha256: sha(stdout) },
    stderr: { bytes: stderr.length, sha256: sha(stderr) },
    reports: [],
  };
  for (const phase of ["dev", "production"]) {
    const report = path.join(reports, `bun-serve-${phase}-report/report.json`);
    if (!fs.existsSync(report)) continue;
    const raw = fs.readFileSync(report);
    JSON.parse(raw.toString());
    fs.writeFileSync(path.join(output, label + "." + phase + ".json"), raw);
    row.reports.push({ phase, bytes: raw.length, sha256: sha(raw) });
  }
  if (
    row.status === 0 &&
    (row.reports.length !== 2 ||
      !stdout.includes(Buffer.from("Bun.serve production bundles carry no HMR records")) ||
      !stdout.includes(Buffer.from("dev server bundles an HTML entry")))
  )
    row.error = "A successful process did not retain both original Bun test reports and cases";
  observations.push(row);
  save("observations.json", observations);
  save(label + ".invocation.json", {
    command,
    cwd: packageRoot,
    rustMinStack: environment.RUST_MIN_STACK ?? null,
  });
  console.log(
    JSON.stringify({
      label,
      status: row.status,
      signal: row.signal,
      stackOverflow: row.stackOverflow,
      debuggerStopped: row.debuggerStopped,
    }),
    "reports",
    row.reports.length,
  );
}
try {
  for (let repeat = 0; repeat < 20; repeat++) observe(`ambient-pair-${repeat}`, false, false);
  for (let repeat = 0; repeat < 3; repeat++) observe(`ambient-full-${repeat}`, true, false);
  for (let repeat = 0; repeat < 3; repeat++) observe(`debugger-pair-${repeat}`, false, true);
  observe("debugger-full-0", true, true);
} finally {
  const productionHashes = observations.flatMap((row) =>
    row.reports.filter((report) => report.phase === "production").map((report) => report.sha256),
  );
  save("summary.json", {
    attempts: observations.length,
    ambientFailures: observations.filter((row) => !row.debugger && (row.status !== 0 || row.error))
      .length,
    debuggerFailures: observations.filter((row) => row.debugger && (row.status !== 0 || row.error))
      .length,
    overflows: observations.filter((row) => row.stackOverflow).length,
    stoppedDebuggerRuns: observations.filter((row) => row.debuggerStopped).length,
    wholeProductionReports: productionHashes.length,
    productionReportHashes: [...new Set(productionHashes)],
    stackEnvironmentChanged: false,
    kernelAndCoreSettingsChanged: false,
    qualificationCreditAdded: false,
  });
  fs.rmSync(wrapper, { recursive: true });
}
if (observations.some((row) => row.status !== 0 || row.error)) process.exitCode = 1;

import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { configuredNodeLauncher } from "../../support/process-launcher.ts";

const root = process.cwd();
const output = fs.mkdtempSync(
  path.join(process.env.RUNNER_TEMP!, "vize-bun-production-observation-"),
);
const packageRoot = path.join(root, "npm/builder/unplugin");
const report = path.join(
  root,
  "target/vize-tests/test-output/unplugin-vize/bun-serve-production-report/report.json",
);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const save = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
const lookup = (name: string) =>
  spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
const bun = lookup("bun");
const providerDirectory = path.join(root, "npm/native");
const providers = fs
  .readdirSync(providerDirectory)
  .filter((file) => file.endsWith(".node"))
  .map((file) => {
    const bytes = fs.readFileSync(path.join(providerDirectory, file));
    return { file, bytes: bytes.length, sha256: sha(bytes) };
  });
save("authority.json", {
  revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  nativeCandidates: providers,
  nativeCandidateMeaning: "physical source-build candidates; process mappings are not inferred",
  bun,
  bunVersion: spawnSync(bun, ["--version"], { encoding: "utf8" }).stdout.trim(),
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  ambientRustMinStack: process.env.RUST_MIN_STACK ?? null,
  observedCommand: "the unchanged production Bun.serve test with real HTTP/CSS assertions",
});
assert.ok(bun && providers.length > 0, "Actual Bun and source native candidates are required");
execFileSync(
  "git",
  [
    "diff",
    "--exit-code",
    "HEAD",
    "--",
    "npm/builder/unplugin",
    "tools/ci/commands/bun-production-observe.ts",
    "tools/ci/commands/bun-production-debugger.cjs",
    "tools/support/process-launcher.ts",
  ],
  { stdio: "pipe" },
);

type Observation = {
  label: string;
  rustMinStack: string | null;
  status: number | null;
  signal: NodeJS.Signals | null;
  processError: string | null;
  stackOverflow: boolean;
  stdout: { bytes: number; sha256: string };
  stderr: { bytes: number; sha256: string };
  reportSha256?: string;
  command: string[];
  cwd: string;
};
const observations: Observation[] = [];
const deadline = Date.now() + 8 * 60_000;

function observe(label: string, environment: NodeJS.ProcessEnv): void {
  assert.ok(Date.now() < deadline, "Bounded observation deadline");
  fs.rmSync(report, { force: true });
  const command = [
    "/usr/bin/timeout",
    "--kill-after=5s",
    "130s",
    process.execPath,
    "--test",
    "--test-name-pattern=^Bun\\.serve production bundles carry no HMR records$",
    "src/bun-serve.test.ts",
  ];
  const result = spawnSync(command[0]!, command.slice(1), {
    cwd: packageRoot,
    env: environment,
    timeout: 150_000,
    killSignal: "SIGKILL",
    maxBuffer: 32 * 1024 * 1024,
  });
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(output, label + ".stdout.bin"), stdout);
  fs.writeFileSync(path.join(output, label + ".stderr.bin"), stderr);
  const row: Observation = {
    label,
    rustMinStack: environment.RUST_MIN_STACK ?? null,
    status: result.status,
    signal: result.signal,
    processError: result.error?.message ?? null,
    stackOverflow: Buffer.concat([stdout, stderr]).includes(Buffer.from("overflowed its stack")),
    stdout: { bytes: stdout.length, sha256: sha(stdout) },
    stderr: { bytes: stderr.length, sha256: sha(stderr) },
    command,
    cwd: packageRoot,
  };
  if (result.status === 0) {
    const packet = fs.readFileSync(report);
    JSON.parse(packet.toString());
    fs.writeFileSync(path.join(output, label + ".report.json"), packet);
    row.reportSha256 = sha(packet);
  }
  observations.push(row);
  save("observations.json", observations);
  console.log(
    JSON.stringify({
      label,
      status: row.status,
      stackOverflow: row.stackOverflow,
      report: row.reportSha256,
    }),
  );
}

for (const stack of [null, "2097152", "4194304", "8388608", "16777216"]) {
  for (let repetition = 0; repetition < 3; repetition++) {
    const environment = { ...process.env };
    if (stack !== null) environment.RUST_MIN_STACK = stack;
    observe(`${stack ?? "ambient"}-${repetition}`, environment);
  }
}

const gdb = lookup("gdb");
if (gdb) {
  const wrapper = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP!, "vize-bun-debugger-"));
  try {
    fs.writeFileSync(
      path.join(wrapper, "bun"),
      configuredNodeLauncher(new URL("./bun-production-debugger.cjs", import.meta.url), {
        bun,
        gdb,
      }),
      { mode: 0o755 },
    );
    observe("debugger-ambient", {
      ...process.env,
      PATH: wrapper + path.delimiter + process.env.PATH,
    });
  } finally {
    fs.rmSync(wrapper, { recursive: true });
  }
} else
  save("debugger-unavailable.json", {
    reason: "gdb is unavailable; no kernel or core settings changed",
  });

const successful = observations.filter((row) => row.reportSha256);
const ambient = observations.filter((row) => row.label.startsWith("ambient-"));
save("summary.json", {
  observations: observations.length,
  ambientFailures: ambient.filter((row) => row.status !== 0).length,
  stackOverflows: observations.filter((row) => row.stackOverflow).length,
  successfulWholeReports: successful.length,
  successfulReportHashes: [...new Set(successful.map((row) => row.reportSha256))],
  compiledOutputEquality:
    successful.length > 1 && new Set(successful.map((row) => row.reportSha256)).size === 1,
  kernelAndCoreSettingsChanged: false,
  qualificationCreditAdded: false,
});
if (ambient.some((row) => row.status !== 0 || row.processError)) process.exitCode = 1;

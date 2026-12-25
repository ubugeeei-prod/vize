// Execute the existing suite with the exact Bun returned by setup-bun, bypassing task shims.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const packageRoot = path.join(root, "npm/builder/unplugin");
const expected = process.env.VIZE_BUN_HOST_VERSION;
assert.ok(expected, "VIZE_BUN_HOST_VERSION must name the pinned Bun");
const output = path.join(process.env.RUNNER_TEMP!, "vize-bun-host-" + expected);
assert.equal(fs.existsSync(output), false, "retain one fresh host packet");
fs.mkdirSync(output);
const save = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
const sha = (raw: Buffer) => createHash("sha256").update(raw).digest("hex");
const declared = process.env.VIZE_BUN_HOST_EXECUTABLE;
save("invocation.json", { expected, declared: declared ?? null, node: process.version });
assert.ok(declared && path.isAbsolute(declared), "setup-bun must supply an absolute executable");
const probe = spawnSync(
  declared,
  [
    "--eval",
    `
const fs = require("node:fs");
require("@vizejs/native");
const mappings = fs.readFileSync("/proc/self/maps", "utf8").split("\\n")
  .map(line => line.slice(line.indexOf("/"))).filter(file => file.endsWith(".node"));
console.log(JSON.stringify({version:Bun.version,revision:Bun.revision,
  executable:process.execPath, nativeMappings:[...new Set(mappings)]}));
`,
  ],
  { cwd: packageRoot, encoding: "utf8", timeout: 30_000 },
);
fs.writeFileSync(path.join(output, "probe.stdout"), probe.stdout ?? "");
fs.writeFileSync(path.join(output, "probe.stderr"), probe.stderr ?? "");
save("probe-process.json", {
  status: probe.status,
  signal: probe.signal,
  error: probe.error?.message ?? null,
});
assert.equal(probe.status, 0, probe.stderr);
const host = JSON.parse(probe.stdout) as {
  version: string;
  revision: string;
  executable: string;
  nativeMappings: string[];
};
assert.equal(host.version, expected);
const executable = fs.realpathSync(host.executable);
const nativeRoot = path.join(root, "npm/native");
const candidates = fs
  .readdirSync(nativeRoot)
  .filter((file) => file.startsWith("vize-vitrine.") && file.endsWith(".node"));
assert.equal(candidates.length, 1);
const native = fs.realpathSync(path.join(nativeRoot, candidates[0]!));
assert.ok(
  host.nativeMappings.some((file) => fs.realpathSync(file) === native),
  "Bun must load the source-built addon",
);
save("authority.json", {
  source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  sourceDiffSha256: sha(execFileSync("git", ["diff", "--binary", "HEAD"])),
  host,
  declared,
  executable,
  executableSha256: sha(fs.readFileSync(executable)),
  native,
  nativeSha256: sha(fs.readFileSync(native)),
  node: process.version,
  rustMinStack: process.env.RUST_MIN_STACK ?? null,
});
const tests = fs
  .readdirSync(path.join(packageRoot, "src"), { recursive: true })
  .map(String)
  .filter((file) => file.endsWith(".test.ts"));
const selected = [
  ...tests.filter((file) => !file.includes(path.sep)).sort(),
  ...tests.filter((file) => file.includes(path.sep)).sort(),
].map((file) => "src/" + file.replaceAll(path.sep, "/"));
assert.ok(selected.includes("src/bun-serve.test.ts"));
save(
  "test-inputs.json",
  selected.map((file) => ({ file, sha256: sha(fs.readFileSync(path.join(packageRoot, file))) })),
);
const reportPaths = ["dev", "production"].map((phase) => ({
  phase,
  file: path.join(
    root,
    "target/vize-tests/test-output/unplugin-vize",
    `bun-serve-${phase}-report/report.json`,
  ),
}));
for (const { phase, file } of reportPaths) {
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(output, "prior-" + phase + ".json"));
  fs.rmSync(file, { force: true });
}
const command = [
  process.execPath,
  path.join(nativeRoot, "scripts/test-preparation.mjs"),
  process.execPath,
  "--test",
  "--test-reporter=tap",
  ...selected,
];
const suite = spawn(command[0]!, command.slice(1), {
  cwd: packageRoot,
  env: { ...process.env, PATH: path.dirname(executable) + path.delimiter + process.env.PATH },
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});
const out: Buffer[] = [];
const err: Buffer[] = [];
let failure: Error | undefined;
function stopSuite(message: string) {
  if (failure) return;
  failure = new Error(message);
  if (suite.pid !== undefined) signalGroup(suite.pid, "SIGKILL");
}
for (const [stream, chunks] of [
  [suite.stdout, out],
  [suite.stderr, err],
] as const) {
  let bytes = 0;
  stream.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > 32 * 1024 * 1024) stopSuite("Bun host suite exceeded the output limit");
    else chunks.push(chunk);
  });
}

// The preparation wrapper and owner both block in spawnSync. Signal their whole group.
function signalGroup(pid: number, signal: "SIGKILL" | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
    throw error;
  }
}
const result = await new Promise<{
  status: number | null;
  signal: NodeJS.Signals | null;
  error: Error | undefined;
}>((resolve) => {
  const timer = setTimeout(() => stopSuite("Bun host suite timed out after 360 seconds"), 360_000);
  suite.once("error", (cause) => {
    failure = cause;
  });
  suite.once("close", (status, signal) => {
    clearTimeout(timer);
    resolve({ status: failure ? null : status, signal, error: failure });
  });
});
const stdout = Buffer.concat(out);
const stderr = Buffer.concat(err);
fs.writeFileSync(path.join(output, "suite.stdout"), stdout);
fs.writeFileSync(path.join(output, "suite.stderr"), stderr);
// Descendants can close their pipes before exiting. Never copy a potentially live report.
const deadline = Date.now() + 5_000;
let drained = true;
if (result.error && suite.pid !== undefined) {
  while (signalGroup(suite.pid, 0)) {
    if (Date.now() >= deadline) {
      drained = false;
      break;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
}
const reports = (drained ? reportPaths : []).flatMap(({ phase, file }) => {
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file);
  fs.writeFileSync(path.join(output, phase + ".json"), raw);
  return [{ phase, bytes: raw.length, sha256: sha(raw) }];
});
save("result.json", {
  command,
  cwd: packageRoot,
  status: result.status,
  signal: result.signal,
  error: result.error?.message ?? null,
  reports,
  stdout: { bytes: stdout.length, sha256: sha(stdout) },
  stderr: { bytes: stderr.length, sha256: sha(stderr) },
});
process.stdout.write(stdout);
process.stderr.write(stderr);
assert.equal(result.status, 0, "the original compatibility suite must pass on the pinned Bun host");
assert.equal(reports.length, 2, "both original real Bun.serve reports must be produced");
assert.match(stdout.toString(), /# fail 0\b/u);
assert.match(stdout.toString(), /Bun\.serve production bundles carry no HMR records/u);
assert.match(stdout.toString(), /dev server bundles an HTML entry/u);

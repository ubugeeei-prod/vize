/** Qualify actual entry/exit records before a product function census. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { platform, release } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const driver = fileURLToPath(import.meta.url);
const root = resolve(dirname(driver), "../../..");
assert(process.env.RUNNER_TEMP);
const out = join(process.env.RUNNER_TEMP, "xray-runtime-calibration");
mkdirSync(out);
const source = join(root, "tools/benchmarks/observers/xray-calibration.rs");
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const save = (file: string, value: unknown) =>
  writeFileSync(join(out, file), JSON.stringify(value, null, 2));
const timeFormat =
  '{"userSeconds":%U,"systemSeconds":%S,"maxRssKiB":%M,"minorFaults":%R,"majorFaults":%F,"voluntaryContextSwitches":%w,"involuntaryContextSwitches":%c}';

function run(label: string, argv: string[], env = process.env) {
  const usageFile = join(out, `${label}.rusage.json`);
  const started = process.hrtime.bigint();
  const result = spawnSync(
    "/usr/bin/timeout",
    [
      "--signal=TERM",
      "--kill-after=5s",
      "120s",
      "/usr/bin/time",
      "-f",
      timeFormat,
      "-o",
      usageFile,
      ...argv,
    ],
    { env: { ...env, LC_ALL: "C" }, timeout: 130_000, maxBuffer: 64 * 1024 * 1024 },
  );
  writeFileSync(join(out, `${label}.stdout`), result.stdout ?? Buffer.alloc(0));
  writeFileSync(join(out, `${label}.stderr`), result.stderr ?? Buffer.alloc(0));
  const processReceipt = {
    argv,
    status: result.status,
    signal: result.signal,
    wallNs: String(process.hrtime.bigint() - started),
  };
  save(`${label}.process.json`, processReceipt);
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${label}: ${result.stderr?.toString()}`);
  const usage: unknown = JSON.parse(readFileSync(usageFile, "utf8"));
  const receipt = { ...processReceipt, usage };
  save(`${label}.process.json`, receipt);
  return { stdout: result.stdout ?? Buffer.alloc(0), receipt };
}

assert.equal(run("source-clean", ["git", "status", "--porcelain"]).stdout.length, 0);
const clangResources = run("clang-resources", ["clang-18", "--print-resource-dir"])
  .stdout.toString()
  .trim();
const runtimeDirectory = join(clangResources, "lib/linux");
const runtimeArchives = readdirSync(runtimeDirectory)
  .filter((name) => /^libclang_rt\.xray.*\.a$/u.test(name))
  .sort()
  .map((name) => {
    const file = join(runtimeDirectory, name);
    return { name, sha256: sha(file), bytes: statSync(file).size };
  });
assert(runtimeArchives.some((file) => file.name.includes("xray-basic")));
const identity = {
  sourceSha: run("source", ["git", "rev-parse", "HEAD"]).stdout.toString().trim(),
  sourceFileSha256: sha(source),
  driverSha256: sha(driver),
  kernel: `${platform()} ${release()}`,
  node: process.version,
  runtimeArchives,
  rustc: run("rustc", ["rustc", "-Vv"]).stdout.toString(),
  clang: run("clang", ["clang-18", "--version"]).stdout.toString(),
  xrayTool: run("xray-version", ["llvm-xray-18", "--version"]).stdout.toString(),
  packages: run("runtime-packages", [
    "dpkg-query",
    "-W",
    "clang-18",
    "llvm-18",
    "libclang-rt-18-dev",
    "lld-18",
    "time",
    "coreutils",
  ]).stdout.toString(),
  cpuInfo: run("cpu", ["lscpu", "--json"]).stdout.toString(),
};
save("identity.json", identity);
const common = ["rustc", "--edition=2024", "-Copt-level=2", "-Cdebuginfo=1", source];
const plain = join(out, "plain");
const traced = join(out, "instrumented");
run("build-plain", [...common, "-o", plain]);
run(
  "build-instrumented",
  [
    ...common,
    "-Zinstrument-xray=always",
    "-Clinker=clang-18",
    "-Clink-arg=-fxray-instrument",
    "-Clink-arg=-fuse-ld=lld-18",
    "-o",
    traced,
  ],
  { ...process.env, RUSTC_BOOTSTRAP: "1" },
);
run("instrumentation-map", ["llvm-xray-18", "extract", "--symbolize", traced]);
const expected = '{"expectedCallsPerFunction":10000,"checksum":1550105000}\n';
const names = ["xray_census_leaf", "xray_census_parent"];
const rows: unknown[] = [];
const orders = [
  ["plain", "disabled", "enabled"],
  ["enabled", "disabled", "plain"],
  ["disabled", "plain", "enabled"],
];
for (const [round, order] of orders.entries()) {
  for (const mode of order) {
    const label = `r${round}-${mode}`;
    const directory = join(out, label);
    mkdirSync(directory);
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("XRAY_")) delete env[key];
    if (mode !== "plain") {
      env.XRAY_OPTIONS = `patch_premain=${mode === "enabled"} xray_mode=xray-basic xray_logfile_base=${directory}/trace.`;
      env.XRAY_BASIC_OPTIONS = "func_duration_threshold_us=0";
    }
    const result = run(label, [mode === "plain" ? plain : traced], env);
    assert.equal(result.stdout.toString(), expected, label);
    const counts = Object.fromEntries(names.map((name) => [name, {} as Record<string, number>]));
    const headers: unknown[] = [];
    const traceFiles = readdirSync(directory)
      .filter((name) => name.startsWith("trace."))
      .sort()
      .map((name) => join(directory, name));
    for (const [index, trace] of traceFiles.entries()) {
      if (statSync(trace).size === 32) {
        const header = readFileSync(trace);
        assert.equal(mode, "disabled");
        assert(header.subarray(0, 4).equals(Buffer.from([3, 0, 0, 0])));
        headers.push({ headerOnly: true, version: 3, type: 0, rawHex: header.toString("hex") });
        continue;
      }
      const decoded = run(`${label}-convert-${index}`, [
        "llvm-xray-18",
        "convert",
        "-f",
        "yaml",
        "--symbolize",
        `--instr_map=${traced}`,
        trace,
      ]);
      const packet = parseYaml(decoded.stdout.toString()) as {
        header: Record<string, unknown>;
        records?: Array<Record<string, unknown>>;
      };
      assert(packet.header && typeof packet.header === "object");
      headers.push(packet.header);
      for (const event of packet.records ?? []) {
        if (typeof event.function !== "string" || !Object.hasOwn(counts, event.function)) continue;
        assert.equal(typeof event.kind, "string");
        const counter = counts[event.function]!;
        const kind = event.kind as string;
        counter[kind] = (counter[kind] ?? 0) + 1;
      }
    }
    for (const name of names)
      assert.deepEqual(
        counts[name],
        mode === "enabled" ? { "function-enter": 10000, "function-exit": 10000 } : {},
        `${label}: ${name}`,
      );
    rows.push({
      round,
      mode,
      process: result.receipt,
      counts,
      headers,
      traceFiles: traceFiles.map((file) => ({
        name: relative(out, file),
        sha256: sha(file),
        bytes: statSync(file).size,
      })),
    });
    save("progress.json", rows);
  }
}
const report = {
  identity,
  plainImageSha256: sha(plain),
  instrumentedImageSha256: sha(traced),
  records: rows,
  conclusion:
    "known 10000 entry/exit counts match in all three enabled runs; controls preserve output and have no traced canary calls",
  scope:
    "Blacksmith runtime calibration only. No product function coverage or speedup claim. Prebuilt Rust stdlib and libc are not instrumented. Timing includes process startup; GNU time per-child rusage is retained, not a product performance ranking. LLVM trace cycle-frequency metadata is unqualified as a physical PMU measurement.",
};
save("receipt.json", report);
console.log(JSON.stringify({ conclusion: report.conclusion, receipt: join(out, "receipt.json") }));

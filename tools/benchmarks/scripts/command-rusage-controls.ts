/** Qualify Linux child accounting before using it for sub-10ms CLI processes. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sourcePerfEnvironment } from "./source-operation-perf-evidence.ts";

const root = resolve(import.meta.dirname, "../../..");
const out = join(process.env.RUNNER_TEMP!, "command-rusage-controls");
const json = (file: string, value: unknown) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const hash = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const binary = join(out, "command-rusage");
const source = join(root, "tools/benchmarks/observers/command-rusage.c");
const env = { ...process.env, LC_ALL: "C" };

function qualify() {
  const rows: unknown[] = [];
  function invoke(label: string, command: string[], expectedCode: number, stdout?: string) {
    const files = ["json", "stdout", "stderr"].map((extension) =>
      join(out, `${label}.${extension}`),
    );
    const result = spawnSync(binary, [...files, "--", ...command], {
      env,
      encoding: "utf8",
      timeout: 30000,
    });
    writeFileSync(join(out, `${label}-observer.stdout`), result.stdout ?? "");
    writeFileSync(join(out, `${label}-observer.stderr`), result.stderr ?? "");
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, expectedCode, result.stderr);
    const receipt = JSON.parse(readFileSync(files[0], "utf8"));
    assert.equal(receipt.schemaVersion, 1);
    assert.equal(receipt.exitCode, expectedCode);
    assert.equal(receipt.signal, expectedCode === 143 ? 15 : 0);
    for (const key of [
      "wallNs",
      "userCpuUs",
      "systemCpuUs",
      "maxRssKiB",
      "minorFaults",
      "majorFaults",
      "voluntarySwitches",
      "involuntarySwitches",
      "wallClockResolutionNs",
    ])
      assert.ok(Number.isSafeInteger(receipt[key]) && receipt[key] >= 0, `${label}/${key}`);
    assert.ok(receipt.wallNs > 0 && receipt.wallClockResolutionNs > 0);
    assert.equal(receipt.wallClock, "CLOCK_MONOTONIC_RAW");
    if (stdout !== undefined) assert.equal(readFileSync(files[1], "utf8"), stdout);
    if (expectedCode !== 127) assert.equal(readFileSync(files[2], "utf8"), "");
    const row = {
      label,
      command,
      ...receipt,
      files: files.map((file) => ({ file, sha256: hash(file) })),
    };
    rows.push(row);
    json(join(out, "samples.json"), rows);
    return { receipt, files, command };
  }
  for (let round = 0; round < 3; round++) {
    const cpu = invoke(`cpu-${round}`, [binary, "--control-cpu"], 0, "cpu-control-complete\n");
    const sleep = invoke(
      `sleep-${round}`,
      [binary, "--control-sleep"],
      0,
      "sleep-control-complete\n",
    );
    const memory = invoke(
      `memory-${round}`,
      [binary, "--control-memory"],
      0,
      "memory-control-14336\n",
    );
    const minimal = invoke(`true-${round}`, ["/bin/true"], 0, "");
    invoke(`missing-${round}`, [join(out, "no-such-executable")], 127, "");
    const cpuUs = cpu.receipt.userCpuUs + cpu.receipt.systemCpuUs;
    const sleepUs = sleep.receipt.userCpuUs + sleep.receipt.systemCpuUs;
    const minimalUs = minimal.receipt.userCpuUs + minimal.receipt.systemCpuUs;
    assert.ok(cpuUs >= 19000, "known 20ms thread-CPU control must consume CPU");
    assert.ok(sleep.receipt.wallNs >= 20000000, "known 20ms sleep must consume wall time");
    assert.ok(sleepUs < cpuUs / 2, "sleep must not be classified as 20ms CPU work");
    assert.ok(minimalUs > 0 && minimalUs < cpuUs, "short direct child CPU must not round to zero");
    assert.ok(memory.receipt.maxRssKiB >= 8192, "known touched 8MiB must appear in peak RSS");
    const before = minimal.files.map(hash);
    const collision = spawnSync(binary, [...minimal.files, "--", "/bin/false"], {
      env,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(collision.status, 125);
    assert.deepEqual(
      minimal.files.map(hash),
      before,
      "existing raw observations must never be overwritten",
    );
    json(join(out, `collision-${round}.json`), {
      status: collision.status,
      stderr: collision.stderr,
      retainedHashes: before,
    });
  }
  invoke("exit-seven", ["/bin/sh", "-c", "exit 7"], 7, "");
  invoke("signal-term", ["/bin/sh", "-c", "kill -TERM $$"], 143, "");
  json(join(out, "qualified.json"), {
    qualified: true,
    controls: rows.length,
    observerSHA256: hash(binary),
    sourceSHA256: hash(source),
    driverSHA256: hash(fileURLToPath(import.meta.url)),
    environment: sourcePerfEnvironment(),
    scope:
      "Linux wait4 microsecond CPU and child rusage; wall includes fork/exec/wait; peak RSS is not a simultaneous process-tree peak. No hardware PMU or product speed claim.",
  });
  console.log(
    `Qualified ${rows.length} actual child controls, plus three immutable-output refusals`,
  );
}

if (process.argv[2] === "on-core") qualify();
else {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "linux");
  assert.ok(!existsSync(out));
  mkdirSync(out);
  copyFileSync(source, join(out, "command-rusage.c"));
  copyFileSync(fileURLToPath(import.meta.url), join(out, "command-rusage-controls.ts"));
  const args = [
    "-std=c11",
    "-O2",
    "-g",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-fno-omit-frame-pointer",
    source,
    "-o",
    binary,
  ];
  const build = spawnSync("cc", args, { env, encoding: "utf8", timeout: 60000 });
  json(join(out, "build.json"), {
    args,
    status: build.status,
    stdout: build.stdout,
    stderr: build.stderr,
    error: build.error?.message,
  });
  assert.ifError(build.error);
  assert.equal(build.status, 0, build.stderr);
  const identity = [
    ["cc", ["--version"]],
    ["getconf", ["GNU_LIBC_VERSION"]],
    ["uname", ["-a"]],
  ] as const;
  json(
    join(out, "identity.json"),
    identity.map(([program, args]) => {
      const result = spawnSync(program, [...args], { env, encoding: "utf8" });
      return { program, args, status: result.status, stdout: result.stdout, stderr: result.stderr };
    }),
  );
  const allowed = readFileSync("/proc/self/status", "utf8").match(
    /^Cpus_allowed_list:\s*(.+)$/mu,
  )?.[1];
  const cpu = allowed?.split(/[,-]/u)[0];
  assert.match(cpu!, /^\d+$/);
  json(join(out, "affinity.json"), { allowed, selected: cpu });
  const run = spawnSync(
    "taskset",
    ["-c", cpu!, process.execPath, fileURLToPath(import.meta.url), "on-core"],
    { env, stdio: "inherit", timeout: 120000 },
  );
  assert.ifError(run.error);
  process.exitCode = run.status ?? 1;
}

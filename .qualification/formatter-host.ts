/** Linux host registration; invoked only by the future authorized measurement job. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { availableParallelism, arch, release, hostname } from "node:os";
import { join } from "node:path";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

export function parseCpuList(text: string): number[] {
  assert(/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/u.test(text), "invalid Linux CPU list");
  const cpus: number[] = [];
  for (const component of text.split(",")) {
    const bounds = component.split("-").map(Number);
    const first = bounds[0],
      last = bounds[1] ?? first;
    assert(first !== undefined && last !== undefined);
    assert(
      Number.isSafeInteger(first) &&
        Number.isSafeInteger(last) &&
        first >= 0 &&
        last <= 65535 &&
        last >= first,
    );
    for (let cpu = first; cpu <= last; cpu++) {
      assert(
        cpus.length === 0 || cpu > cpus[cpus.length - 1]!,
        "CPU list must be unique and sorted",
      );
      cpus.push(cpu);
    }
  }
  return cpus;
}

export function cpuAffinityFromStatus(status: string): number[] {
  const matches = [...status.matchAll(/^Cpus_allowed_list:\s*(\S+)\s*$/gmu)];
  assert.equal(matches.length, 1, "one actual Linux affinity record required");
  return parseCpuList(matches[0]![1]!);
}

export function validateHarnessTasks(
  tasks: readonly { tid: string; status: string }[],
  cpu: number,
) {
  assert(tasks.length > 0, "harness thread snapshot is empty");
  assert.equal(new Set(tasks.map((task) => task.tid)).size, tasks.length, "duplicate harness task");
  for (const task of tasks) {
    assert(/^\d+$/u.test(task.tid));
    assert.deepEqual(
      cpuAffinityFromStatus(task.status),
      [cpu],
      `harness task ${task.tid} escaped reserved CPU`,
    );
  }
}

function allHarnessTasks(cpu: number) {
  const before = readdirSync("/proc/self/task").sort();
  const tasks = before.map((tid) => ({
    tid,
    status: readFileSync(`/proc/self/task/${tid}/status`, "utf8"),
  }));
  validateHarnessTasks(tasks, cpu);
  assert.deepEqual(
    readdirSync("/proc/self/task").sort(),
    before,
    "thread set changed during affinity proof",
  );
  return tasks;
}

function optionalText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function configureFormatterHost(owner: string) {
  assert.equal(process.platform, "linux", "dedicated Linux measurement host required");
  assert(!existsSync(owner), "fresh host registration owner required");
  const statusBefore = readFileSync("/proc/self/status", "utf8");
  const allowed = cpuAffinityFromStatus(statusBefore);
  assert(allowed.length >= 3, "reserve one harness CPU and at least two CLI CPUs");
  for (const file of ["/usr/bin/taskset", "/usr/bin/time", "/usr/bin/timeout"])
    assert(existsSync(file), `required fixed supervisor missing: ${file}`);
  mkdirSync(owner, { recursive: true });
  const availableBeforePin = availableParallelism();
  const harnessCpu = allowed[0]!,
    cliCpus = allowed.slice(1);
  const affinityChange = execFileSync(
    "/usr/bin/taskset",
    ["--all-tasks", "--pid", "--cpu-list", String(harnessCpu), String(process.pid)],
    { encoding: "utf8" },
  );
  const statusAfter = readFileSync("/proc/self/status", "utf8");
  assert.deepEqual(cpuAffinityFromStatus(statusAfter), [harnessCpu]);
  const harnessTasks = allHarnessTasks(harnessCpu);
  writeFileSync(join(owner, "status-before.txt"), statusBefore);
  writeFileSync(join(owner, "status-after.txt"), statusAfter);
  writeFileSync(join(owner, "affinity-change.txt"), affinityChange);
  writeFileSync(join(owner, "cpuinfo.txt"), readFileSync("/proc/cpuinfo"));
  const registration = {
    bootId: readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
    hostname: hostname(),
    kernel: release(),
    architecture: arch(),
    node: process.version,
    allowedBeforePin: allowed,
    availableBeforePin,
    harnessCpu,
    cliCpus,
    singleThreadCpuList: String(cliCpus[0]),
    maximumCpuList: cliCpus.join(","),
    rayon: { single: "1", maximum: "unset, preserving the existing normal max-lane policy" },
    cgroupCpuMax: optionalText("/sys/fs/cgroup/cpu.max"),
    cgroupCpuSet: optionalText("/sys/fs/cgroup/cpuset.cpus.effective"),
    loadBefore: optionalText("/proc/loadavg"),
    topology: allowed.map((cpu) => ({
      cpu,
      package: optionalText(`/sys/devices/system/cpu/cpu${cpu}/topology/physical_package_id`),
      core: optionalText(`/sys/devices/system/cpu/cpu${cpu}/topology/core_id`),
      siblings: optionalText(`/sys/devices/system/cpu/cpu${cpu}/topology/thread_siblings_list`),
      governor: optionalText(`/sys/devices/system/cpu/cpu${cpu}/cpufreq/scaling_governor`),
    })),
    supervisors: ["/usr/bin/taskset", "/usr/bin/time", "/usr/bin/timeout"].map((path) => ({
      path,
      sha256: sha256(path),
    })),
    harnessTasks,
    inheritance:
      "all existing Node tasks are pinned and verified; future threads inherit a pinned parent mask",
    policy:
      "record settings without changing governors; direct CLI taskset may use only its fixed declared CPU set",
  };
  const manifest = join(owner, "host.json");
  writeJson(manifest, registration);
  return { ...registration, manifest, manifestSha256: sha256(manifest) };
}

/** Collection is a later Actions step/process; restore the same harness mask. */
export function restoreFormatterHost(host: ReturnType<typeof configureFormatterHost>) {
  assert.equal(process.platform, "linux");
  assert.equal(release(), host.kernel);
  assert.equal(readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(), host.bootId);
  assert.equal(hostname(), host.hostname);
  assert.equal(arch(), host.architecture);
  assert.equal(process.version, host.node);
  const allowed = cpuAffinityFromStatus(readFileSync("/proc/self/status", "utf8"));
  assert(
    allowed.join(",") === host.allowedBeforePin.join(",") ||
      allowed.join(",") === String(host.harnessCpu),
    "host affinity drifted between calibration and collection",
  );
  assert.deepEqual(host.cliCpus, host.allowedBeforePin.slice(1));
  assert.equal(optionalText("/sys/fs/cgroup/cpu.max"), host.cgroupCpuMax);
  assert.equal(optionalText("/sys/fs/cgroup/cpuset.cpus.effective"), host.cgroupCpuSet);
  execFileSync("/usr/bin/taskset", [
    "--all-tasks",
    "--pid",
    "--cpu-list",
    String(host.harnessCpu),
    String(process.pid),
  ]);
  assert.deepEqual(cpuAffinityFromStatus(readFileSync("/proc/self/status", "utf8")), [
    host.harnessCpu,
  ]);
  allHarnessTasks(host.harnessCpu);
  for (const supervisor of host.supervisors)
    assert.equal(sha256(supervisor.path), supervisor.sha256);
}

/** Observe during collection without repairing an escaped mask or changed host. */
export function verifyFormatterHost(host: ReturnType<typeof configureFormatterHost>) {
  assert.equal(process.platform, "linux");
  assert.equal(readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(), host.bootId);
  assert.equal(hostname(), host.hostname);
  assert.equal(release(), host.kernel);
  assert.equal(process.version, host.node);
  assert.equal(optionalText("/sys/fs/cgroup/cpu.max"), host.cgroupCpuMax);
  assert.equal(optionalText("/sys/fs/cgroup/cpuset.cpus.effective"), host.cgroupCpuSet);
  allHarnessTasks(host.harnessCpu);
  for (const supervisor of host.supervisors)
    assert.equal(sha256(supervisor.path), supervisor.sha256);
}

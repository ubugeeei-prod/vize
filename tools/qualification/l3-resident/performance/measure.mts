/** Same-host, fixed-path public requests. Build/import must finish before entry. */
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { PerformanceBudget, fileIdentity, parseCpuList, realExecutable, requireSuccessfulOutcome, runBounded, saveDurable } from "./runtime.mts";
import { array, equal, fields, hash, integer, parse, record, requireThat, string } from "./guards.mts";
import { evaluate, instructionDiagnostic, measurementSchedule, parseCallgrind, parseResponse, selfTest, type Observation } from "./schema.mts";
import { controllerIdentity, finishWithinBudget, freshOutput, observeInstrumentation } from "./custody.mts";
const BASE = "9b4af6523004ea4a5389fd1c1d91ee7dcd4005cb";
const CANDIDATE = "f43c571045e49c4bf96964a9eaaa60a5f77339b0";
const option = process.argv[2]?.startsWith("--") ? process.argv[2] : "full";
const tasks = measurementSchedule(option), instructionsOnly = option === "--instructions-only";
const [baseArg, candidateArg, toolsArg, outputArg] = process.argv.slice(instructionsOnly ? 3 : 2);
requireThat(process.argv.length === (instructionsOnly ? 7 : 6) && process.platform === "linux" && process.arch === "x64" && process.version === "v24.14.0", "usage on Linux x64 Node24.14.0: measure.mts [--instructions-only] <B-artifact> <C-artifact> <tools> <fresh-output>");
const base = realpathSync(string(baseArg)), candidate = realpathSync(string(candidateArg)), tools = realpathSync(string(toolsArg)), output = freshOutput(resolve(string(outputArg)), [base, candidate, tools]);
const controller = controllerIdentity(tools);
equal(controller.manifest.base, BASE, "frozen measured baseline"); equal(controller.manifest.candidate, CANDIDATE, "frozen measured candidate");
selfTest();
// The entire driver is capped independently from the enclosing job. Builds,
// package installation and metadata generation are prohibited after this point.
const budget = new PerformanceBudget(() => process.hrtime.bigint(), 900_000, 120_000);
const guest = join(output, "guest"); mkdirSync(guest); const executable = join(guest, "resident_static_ab");
const commonEnv: Record<string, string> = {
  PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC",
  GLIBC_TUNABLES: "glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2",
};
let serial = 0;
async function command(argv: string[], name: string, env: Record<string, string> = commonEnv) {
  const result = await runBounded({ argv, cwd: guest, env, prefix: join(output, `${String(serial++).padStart(3, "0")}-${name}`) }, budget);
  requireSuccessfulOutcome(result); return result;
}
const allowed = /^Cpus_allowed_list:\s*(.+)$/mu.exec(readFileSync("/proc/self/status", "utf8"));
const cpus = parseCpuList(string(allowed?.[1])); requireThat(cpus.length >= 2, "two actual allowed CPUs required");
const guestCpu = integer(cpus[0]), controllerCpu = integer(cpus[1]);
await command(["/usr/bin/taskset", "-apc", String(controllerCpu), String(process.pid)], "pin-all-controller-threads");
const threads = readdirSync("/proc/self/task").map(tid => {
  requireThat(/^[1-9][0-9]*$/u.test(tid), "actual controller TID");
  const status = readFileSync(`/proc/self/task/${tid}/status`, "utf8"), allowed = /^Cpus_allowed_list:\s*(.+)$/mu.exec(status);
  equal(parseCpuList(string(allowed?.[1])), [controllerCpu], "every actual controller thread isolated from guest CPU"); return { tid, allowed: allowed?.[1] };
});
const sourceBySide = { B: base, C: candidate }, images = new Map<string, { path: string; sha256: string; bytes: number }>();
const toolIdentities: Record<string, unknown>[] = [];
const github = { run_id: string(process.env.GITHUB_RUN_ID), run_attempt: string(process.env.GITHUB_RUN_ATTEMPT), workflow_sha: string(process.env.GITHUB_SHA) };
const instrumentation = await observeInstrumentation(async argv => (await command(argv, "instrumentation-owner")).stdout);
saveDurable(join(output, "instrumentation.json"), JSON.stringify(instrumentation));
for (const side of ["B", "C"]) {
  requireThat(side === "B" || side === "C", "closed side");
  const folder = sourceBySide[side], complete = record(parse(readFileSync(join(folder, "complete.json"), "utf8")));
  requireThat(!existsSync(join(folder, "driver-deadline-refusal.json")), "no late build deadline refusal may be imported");
  const deadline = record(parse(readFileSync(join(folder, "driver-deadline.json"), "utf8")));
  fields(deadline, ["aggregate_ms", "remaining_ms_after_retention", "within"], "final build deadline receipt");
  equal(deadline.aggregate_ms, 4_500_000, "actual build aggregate cap"); equal(deadline.within, true, "build completed within its final deadline");
  requireThat(integer(deadline.remaining_ms_after_retention, "actual final build remaining milliseconds", 1) <= 4_500_000, "bounded actual final build remainder");
  fields(complete, ["schema", "side", "head", "images", "commands", "performance_measurements", "github"], "build completion");
  equal(complete.schema, "vize.resident-build-complete.v1", "build completion schema"); equal(complete.side, side, "actual side");
  equal(complete.head, side === "B" ? BASE : CANDIDATE, "built exact source"); equal(complete.performance_measurements, 0, "build stage measured nothing");
  equal(complete.github, github, "same run and current attempt build transport");
  integer(complete.commands, "retained build command count", 1);
  const source = record(parse(readFileSync(join(folder, "source.json"), "utf8")));
  equal(source.head, complete.head, "source receipt binding"); equal(source.github, github, "source transport identity"); equal(source.adapters, controller.manifest.adapters, "identical complete adapter sources");
  equal(source.controller_manifest, controller.identity, "current physical controller matches both build owners");
  equal(source.instrumentation, instrumentation, "same actual build/measurement headers, package and Valgrind owner");
  const tools = record(source.identities); toolIdentities.push(tools);
  const builtImages = array(complete.images); equal(builtImages.length, 2, "both normal and instruction image receipts");
  for (const flavor of ["normal", "instruction"]) {
    const image = record(parse(readFileSync(join(folder, `${flavor}.image.json`), "utf8")));
    equal(builtImages.filter(value => record(value).flavor === flavor), [image], "complete actual image binding");
    equal(image.side, side, "image side"); equal(image.profile, "release", "shipping profile"); equal(image.target, "x86_64-unknown-linux-gnu", "ELF target");
    const expected = record(image.retained), sourceImage = join(folder, `${side}-${flavor}.elf`), stat = lstatSync(sourceImage);
    requireThat(stat.isFile() && !stat.isSymbolicLink() && realpathSync(sourceImage) === sourceImage, "actual imported regular ELF required");
    const identity = fileIdentity(sourceImage); equal(identity.bytes, expected.bytes, "imported ELF full size"); equal(identity.sha256, hash(expected.sha256), "imported ELF full hash");
    equal(expected.mode, 0o755, "original executable permissions"); chmodSync(sourceImage, 0o755);
    const elf = realExecutable(sourceImage); requireThat(elf.header_hex.startsWith("7f454c46020101"), "authenticated Linux ELF64 required");
    const metadata = fileIdentity(join(folder, `${flavor}.metadata.json`)); equal(metadata, { bytes: record(image.metadata).bytes, sha256: record(image.metadata).sha256 }, "imported full metadata bytes");
    images.set(`${side}-${flavor}`, { path: sourceImage, ...identity });
  }
}
const bTools = toolIdentities[0], cTools = toolIdentities[1]; requireThat(bTools !== undefined && cTools !== undefined, "both actual build tool identities");
for (const tool of ["node", "rustc", "cargo"]) equal(record(bTools[tool]).sha256, record(cTools[tool]).sha256, `same actual ${tool} across both build hosts`);
equal(realExecutable(realpathSync(process.execPath)).sha256, record(bTools.node).sha256, "actual measurement Node matches both build owners");
const host = {
  uname: (await command(["/usr/bin/uname", "-a"], "uname")).stdout,
  cpu: (await command(["/usr/bin/lscpu", "--json"], "cpu")).stdout,
  affinity_before: allowed?.[1], guestCpu, controllerCpu, controller_threads: threads,
  node: realExecutable(realpathSync(process.execPath)),
  valgrind: realExecutable(realpathSync("/usr/bin/valgrind")),
  valgrind_version: (await command(["/usr/bin/valgrind", "--version"], "valgrind-version")).stdout,
  libc: realExecutable(realpathSync("/lib/x86_64-linux-gnu/libc.so.6")),
  libc_version: (await command(["/usr/bin/ldd", "--version"], "libc-version")).stdout,
  build_tool_identities: toolIdentities, github,
};
requireThat(/^valgrind-\d+\.\d+\.\d+\n$/u.test(host.valgrind_version), "actual Valgrind version required");
equal(host.valgrind, instrumentation.executable, "host Valgrind binary is the build-time instrumentation owner");
equal(host.valgrind_version, instrumentation.version, "host Valgrind version is the build-time instrumentation version");
const packageFiles = (await command(["/usr/bin/dpkg-query", "-L", "valgrind"], "valgrind-package-files")).stdout.split("\n");
const workers = packageFiles.filter(file => file.endsWith("/callgrind-amd64-linux")); equal(workers.length, 1, "one actual Callgrind worker");
const worker = realExecutable(realpathSync(string(workers[0]))); requireThat(worker.header_hex.startsWith("7f454c46020101"), "real Callgrind worker ELF");
saveDurable(join(output, "host.json"), JSON.stringify({ ...host, callgrind_worker: worker, commonEnv, images: Object.fromEntries(images) }));
saveDurable(join(output, "schedule.json"), JSON.stringify(tasks));
const observations: Observation[] = [];
for (const task of tasks) {
  const image = images.get(`${task.side}-${task.mode === "instruction" ? "instruction" : "normal"}`); requireThat(image !== undefined, "exact scheduled image");
  copyFileSync(image.path, executable); chmodSync(executable, 0o755);
  equal(fileIdentity(executable), { bytes: image.bytes, sha256: image.sha256 }, "same fixed-path guest actual image before request");
  const prefix = join(output, task.id); const env = { ...commonEnv };
  let argv = ["/usr/bin/taskset", "-c", String(guestCpu), executable, task.mode];
  if (task.mode === "instruction") {
    env.VIZE_INSTRUCTION_COUNTS = "1";
    argv = ["/usr/bin/taskset", "-c", String(guestCpu), "/usr/bin/valgrind", "--tool=callgrind", "--instr-atstart=no", "--cache-sim=no", "--branch-sim=no", `--callgrind-out-file=${prefix}.callgrind`, executable, "instruction"];
  }
  const outcome = await runBounded({ argv, env, cwd: guest, prefix }, budget); requireSuccessfulOutcome(outcome);
  equal(fileIdentity(executable), { bytes: image.bytes, sha256: image.sha256 }, "fixed-path guest actual image after request");
  parseResponse(outcome.stdout, task.mode);
  const dumped = readdirSync(output).filter(file => file.startsWith(task.id + ".callgrind"));
  let ir: Record<string, number> | undefined;
  if (task.mode === "instruction") {
    const texts = dumped.sort().map(file => {
      const path = join(output, file), stat = lstatSync(path); requireThat(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 64 * 1024 * 1024, "bounded actual regular Callgrind dump");
      const bytes = readFileSync(path), text = bytes.toString("utf8"); requireThat(Buffer.from(text).equals(bytes), "fatal UTF8 Callgrind input"); return text;
    });
    ir = parseCallgrind(texts, outcome.stderr);
    saveDurable(prefix + ".Ir.json", JSON.stringify(ir));
  } else equal(dumped, [], "no instrumented work during native process");
  const observation: Observation = ir === undefined ? { task_id: task.id, stdout: outcome.stdout } : { task_id: task.id, stdout: outcome.stdout, ir };
  observations.push(observation);
  saveDurable(prefix + ".binding.json", JSON.stringify({ task, image, guest: realExecutable(executable), host: fileIdentity(join(output, "host.json")), dumps: dumped.map(file => ({ path: file, ...fileIdentity(join(output, file)) })) }));
}
equal(await observeInstrumentation(async argv => (await command(argv, "instrumentation-owner-after")).stdout), instrumentation, "instrumentation owner unchanged after requests");
if (instructionsOnly) {
  const result = instructionDiagnostic(observations);
  saveDurable(join(output, "instruction-diagnostic.json"), JSON.stringify(result));
  equal(controllerIdentity(tools).identity, controller.identity, "controller unchanged after diagnostic retention");
  console.log(JSON.stringify({ status: result.status, acceptance: result.acceptance, wall_processes: result.wall_processes, allocation_processes: result.allocation_processes, instruction_processes: result.instruction_processes, rows: result.rows.map(row => ({ id: row.id, Ir_B: row.Ir_B, Ir_C: row.Ir_C, repeated_B_equal: row.repeated_B_equal, repeated_C_equal: row.repeated_C_equal })) }));
  finishWithinBudget(budget, output);
} else {
equal(observations.length, 136, "complete fixed schedule");
const result = evaluate(observations);
saveDurable(join(output, "result.json"), JSON.stringify(result));
equal(controllerIdentity(tools).identity, controller.identity, "controller unchanged after measurements and final retention");
console.log(JSON.stringify({ status: result.status, holds: result.holds, rows: result.rows.map(row => ({ id: row.id, wall_upper_order25: row.wall_upper_order25, aa_lower_order6: row.aa_lower_order6, aa_upper_order26: row.aa_upper_order26, allocation_B: row.allocation_B, allocation_C: row.allocation_C, Ir_B: row.Ir_B, Ir_C: row.Ir_C })), statistics: result.statistics }));
finishWithinBudget(budget, output);
requireThat(result.status === "pass", "resident performance acceptance HELD; all raw measurements retained, no automatic retry");
}

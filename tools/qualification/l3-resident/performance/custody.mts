/** Finite physical controller and disposable-output boundaries. */
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { array, equal, fields, parse, record, requireThat, string } from "./guards.mts";
import { PerformanceBudget, fileIdentity, realExecutable, saveDurable } from "./runtime.mts";
import { WALL_BATCH } from "./schema.mts";
const PREFIX = "tools/qualification/l3-resident/performance/";
export function parseValgrindPackage(text: string) {
  const match = /^(valgrind(?::amd64)?)\t([0-9][A-Za-z0-9.+:~_-]*)\tamd64\n$/u.exec(text);
  requireThat(match !== null, "one actual amd64 Valgrind package/version required");
  return { name: string(match[1]), version: string(match[2]), architecture: "amd64" };
}
/** Observe before compilation and outside every guest measurement window. */
export async function observeInstrumentation(command: (argv: string[]) => Promise<string>) {
  const owner = parseValgrindPackage(await command(["/usr/bin/dpkg-query", "--show", "--showformat=${binary:Package}\t${Version}\t${Architecture}\n", "valgrind"]));
  const headers: { path: string; bytes: number; sha256: string; package_owner: string }[] = [];
  for (const path of ["/usr/include/valgrind/valgrind.h", "/usr/include/valgrind/callgrind.h"]) {
    requireThat(realpathSync(path) === path, "actual canonical Valgrind build header required");
    const identity = fileIdentity(path);
    requireThat(identity.bytes > 0, "nonempty actual Valgrind build header required");
    const packageOwner = await command(["/usr/bin/dpkg-query", "-S", path]);
    equal(packageOwner, `${owner.name}: ${path}\n`, "actual Valgrind header package owner");
    headers.push({ path, ...identity, package_owner: packageOwner });
  }
  const executable = realExecutable(realpathSync("/usr/bin/valgrind"));
  const version = await command([executable.path, "--version"]);
  requireThat(/^valgrind-\d+\.\d+\.\d+\n$/u.test(version), "actual Valgrind binary version required");
  return { schema: "vize.resident-build-instrumentation.v1", package: owner, headers, executable, version };
}
export function freshOutput(value: string, owners: readonly string[]): string {
  requireThat(isAbsolute(value), "absolute output required");
  const output = resolve(value), parent = dirname(output);
  requireThat(realpathSync(parent) === parent && lstatSync(parent).isDirectory() && !lstatSync(parent).isSymbolicLink(), "existing canonical output parent required before mutation");
  requireThat(!existsSync(output), "fresh disposable output required");
  for (const owner of owners) {
    const root = realpathSync(owner);
    requireThat(output !== root && !output.startsWith(root + "/") && !root.startsWith(output + "/"), "output must be separate from every immutable owner");
  }
  mkdirSync(output); return output;
}
export function controllerIdentity(root: string) {
  const manifestPath = join(root, PREFIX + "manifest.json");
  const manifest = record(parse(readFileSync(manifestPath, "utf8")));
  fields(manifest, ["schema", "base", "candidate", "adapters", "files", "schedule", "wall_batch", "budget"], "controller manifest");
  equal(manifest.schema, "vize.resident-controller.v1", "controller manifest schema");
  equal(manifest.schedule, { cells: 14, BC_pairs: 31, AA_pairs: 31, allocation_repeats_per_side: 3, instruction_repeats_per_side: 3, processes: 136 }, "fixed complete schedule");
  equal(manifest.wall_batch, WALL_BATCH, "fixed source-derived wall batch totals; no internal counter authority");
  equal(manifest.budget, { build_aggregate_ms: 4_500_000, build_command_ms: 2_100_000, measurement_aggregate_ms: 900_000, measurement_command_ms: 120_000, raw_stream_bytes: 67_108_864, decoded_stream_bytes: 16_777_216, cleanup_ms: 2_000 }, "fixed narrowed controller budgets");
  const files = array(manifest.files).map(value => record(value));
  equal(files.map(file => file.path).sort(), ["build.mts", "measure.mts", "runtime.mts", "schema.mts", "guards.mts", "custody.mts", "runtime.test.mts"].map(file => PREFIX + file).sort(), "complete controller code closure");
  for (const file of files) equal(fileIdentity(join(root, string(file.path))), { bytes: file.bytes, sha256: file.sha256 }, "physical immutable controller bytes");
  return { manifest, identity: fileIdentity(manifestPath) };
}
export function finishWithinBudget(budget: PerformanceBudget, output: string): void {
  const remaining = budget.remaining();
  saveDurable(join(output, "driver-deadline.json"), JSON.stringify({ aggregate_ms: budget.aggregateMs, remaining_ms_after_retention: remaining, within: remaining > 0 }));
  // The last command is not the driver boundary: include synchronous final
  // parsing, full image/dump hashing, output persistence and this receipt.
  if (budget.remaining() <= 0) {
    saveDurable(join(output, "driver-deadline-refusal.json"), JSON.stringify({ remaining_ms: budget.remaining(), acceptance: "hold" }));
    throw new Error("driver aggregate deadline exceeded after final retention; all raw work retained");
  }
}

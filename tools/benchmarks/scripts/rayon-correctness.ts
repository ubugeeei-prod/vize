/** Private diagnostic: scheduler correctness only; no performance qualification. */
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { auditDependencies } from "./imported-props-lock.ts";

const [outInput] = process.argv.slice(2);
assert(outInput);
const out = path.resolve(outInput);
assert(!fs.existsSync(out));
fs.mkdirSync(out, { recursive: true });
const root = process.cwd();
const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8" }).trim();
assert.equal(git("diff", "--name-only", "HEAD"), "");
const source = git("rev-parse", "HEAD");
assert.equal(source, process.env.IMPORTED_PROPS_HEAD_SHA);
const baseline = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: path.join(root, "baseline"),
  encoding: "utf8",
}).trim();
assert.equal(baseline, process.env.IMPORTED_PROPS_BASE_SHA);
const target = path.join(path.dirname(out), "rayon-correctness-target");
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
interface Command {
  name: string;
  program: string;
  args: string[];
  status: number | null;
}
interface Counts {
  passed: number;
  failed: number;
  ignored: number;
  measured: number;
  filtered: number;
}
const receipt: {
  schema: string;
  status: string;
  source: string;
  tree: string;
  baseline: string;
  compiler: string;
  platform: string;
  arch: string;
  availableParallelism: number;
  dependencies: ReturnType<typeof auditDependencies>;
  commands: Command[];
  executable?: { path: string; sha256: string };
  inventory?: string[];
  runs: { harnessThreads: number; counts: Counts }[];
} = {
  schema: "vize.rayonCorrectness.v1",
  status: "attempt",
  source,
  tree: git("rev-parse", "HEAD^{tree}"),
  baseline,
  compiler: execFileSync("rustc", ["-Vv"], { encoding: "utf8" }),
  platform: process.platform,
  arch: process.arch,
  availableParallelism: os.availableParallelism(),
  dependencies: auditDependencies(path.join(root, "baseline"), root),
  commands: [],
  runs: [],
};
assert(receipt.compiler.startsWith("rustc 1.100.0 "));
assert.equal(receipt.dependencies.mode, "rayon-source");
const retain = () =>
  fs.writeFileSync(path.join(out, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
retain();

function run(name: string, program: string, args: string[]): string {
  const command: Command = { name, program, args, status: null };
  receipt.commands.push(command);
  retain();
  const result = spawnSync(program, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 << 20,
    timeout: 180_000,
    env: { ...process.env, CARGO_TARGET_DIR: target },
  });
  command.status = result.status;
  fs.writeFileSync(path.join(out, `${name}.stdout.log`), result.stdout ?? "");
  fs.writeFileSync(path.join(out, `${name}.stderr.log`), result.stderr ?? "");
  retain();
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${name}: ${result.stderr?.slice(-3000)}`);
  return result.stdout;
}

try {
  run("lock-controls", process.execPath, [
    "--test",
    "tools/benchmarks/scripts/imported-props-lock.test.ts",
  ]);
  const messages = run("build", "cargo", [
    "test",
    "--locked",
    "--manifest-path",
    "upstream/forks/rayon-core-quiescent/Cargo.toml",
    "--lib",
    "--no-run",
    "--message-format=json",
  ]);
  const executables = messages
    .trim()
    .split("\n")
    .flatMap((line) => {
      const message = JSON.parse(line) as {
        reason: string;
        target?: { name: string };
        executable?: string | null;
      };
      return message.reason === "compiler-artifact" &&
        message.target?.name === "rayon_core" &&
        message.executable
        ? [message.executable]
        : [];
    });
  assert.equal(executables.length, 1);
  const executable = executables.at(0);
  assert(executable);
  receipt.executable = { path: executable, sha256: hash(fs.readFileSync(executable)) };
  const listing = run("list", executable, ["--list", "--format=terse"]);
  const inventory = [...listing.matchAll(/^(.+): test$/gmu)]
    .map((match) => {
      const name = match.at(1);
      assert(name);
      return name;
    })
    .sort();
  assert(inventory.length > 0);
  assert.equal(new Set(inventory).size, inventory.length);
  assert.deepEqual(
    inventory.filter((name) => name.startsWith("sleep::quiescent_tests::")),
    [
      "an_active_producer_keeps_the_existing_search_budget",
      "an_injection_after_the_hint_forces_a_new_search",
      "external_injections_nested_joins_broadcast_and_shutdown_complete",
      "injection_at_the_final_check_wakes_the_registered_sleeper",
      "quiescent_workers_announce_before_sleeping",
      "the_final_injected_queue_guard_is_still_authoritative",
    ]
      .map((name) => `sleep::quiescent_tests::${name}`)
      .sort(),
  );
  receipt.inventory = inventory;
  retain();
  for (const harnessThreads of [16, 1]) {
    const output = run(`tests-${harnessThreads}`, executable, [
      `--test-threads=${harnessThreads}`,
      "--nocapture",
    ]);
    const summary = output.match(
      /test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out/u,
    );
    assert(summary);
    const values = summary.slice(1).map(Number);
    const counts: Counts = {
      passed: values.at(0) ?? -1,
      failed: values.at(1) ?? -1,
      ignored: values.at(2) ?? -1,
      measured: values.at(3) ?? -1,
      filtered: values.at(4) ?? -1,
    };
    assert.deepEqual(counts, {
      passed: inventory.length,
      failed: 0,
      ignored: 0,
      measured: 0,
      filtered: 0,
    });
    receipt.runs.push({ harnessThreads, counts });
    retain();
  }
  receipt.status = "passed";
} catch (error) {
  receipt.status = "failed";
  throw error;
} finally {
  retain();
}

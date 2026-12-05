import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { processResourceStat } from "./process-resource-stat.ts";

const stat = "42 (name with ) and spaces) Z 1 2 3 4 5 6 7 8 9 10 31 7 53 11 20 0 1 0 1234 0\n";
void test("original proc fields distinguish own and waited-child CPU despite comm parentheses", () => {
  const value = processResourceStat(stat, 100);
  assert.equal(value.pid, 42);
  assert.equal(value.ownCpuMs, 380);
  assert.equal(value.waitedChildCpuMs, 640);
  assert.equal(value.startTicks, 1234);
  assert.equal(value.resolutionMs, 10);
  assert.throws(() => processResourceStat(stat.replace(") Z ", ") R "), 100));
  assert.throws(() => processResourceStat(stat.replace("31 7", "-31 7"), 100));
  assert.throws(() => processResourceStat(stat.replace("0 1 0 1234", "0 2 0 1234"), 100));
  assert.throws(() => processResourceStat(stat, 0));
  assert.throws(() => processResourceStat("42 (truncated) Z 1 2", 100));
});

void test(
  "Linux supervisor preserves exit/stdout and accounts for own threads plus waited child",
  {
    skip: process.platform !== "linux",
  },
  () => {
    const retained = process.env.VIZE_PROCESS_CONTROL_OUT;
    const root = retained ?? mkdtempSync(join(tmpdir(), "vize-proc-control-"));
    if (retained) mkdirSync(root);
    try {
      const binary = join(root, "supervisor"),
        control = join(root, "control");
      for (const [source, out] of [
        ["process-resource-supervisor.rs", binary],
        ["process-resource-control.rs", control],
      ]) {
        const compile = spawnSync(
          "rustc",
          [
            "--edition=2024",
            "-C",
            "opt-level=3",
            fileURLToPath(new URL("../observers/" + source, import.meta.url)),
            "-o",
            out,
          ],
          { encoding: "utf8" },
        );
        assert.equal(compile.status, 0, compile.stderr);
      }
      const output = join(root, "profile");
      const run = spawnSync(binary, [output, control], { encoding: "utf8", timeout: 30000 });
      assert.ifError(run.error);
      assert.equal(run.signal, null);
      assert.equal(run.status, 13, run.stderr);
      assert.deepEqual(JSON.parse(run.stdout), { control: true });
      const clock = spawnSync("getconf", ["CLK_TCK"], { encoding: "utf8" });
      assert.equal(clock.status, 0);
      const value = processResourceStat(
        readFileSync(join(output, "final-proc-stat.txt"), "utf8"),
        Number(clock.stdout.trim()),
      );
      const meta = JSON.parse(readFileSync(join(output, "supervisor.json"), "utf8"));
      assert.equal(value.pid, meta.pid);
      assert.equal(meta.exitCode, 13);
      assert.ok(value.ownCpuMs > 0 && value.waitedChildCpuMs > 0);
      assert.equal(spawnSync(binary, [output, control]).status, 125, "never replace a profile");
    } finally {
      if (!retained) rmSync(root, { recursive: true, force: true });
    }
  },
);

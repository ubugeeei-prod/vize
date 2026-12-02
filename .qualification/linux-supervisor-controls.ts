/** Explicit Linux-only preflight. No normal CLI, builds, lottery or B data. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  observationEnvironment,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import {
  configureFormatterHost,
  restoreFormatterHost,
  verifyFormatterHost,
} from "./formatter-host.ts";
import { runFormatterInvocation } from "./formatter-invocation.ts";
import { object } from "./native-cache/cache-campaign-schema.ts";

assert.equal(process.platform, "linux");
assert(process.env.FORMATTER_CONTROL_OUTPUT, "explicit retained synthetic-control owner required");
const owner = resolve(process.env.FORMATTER_CONTROL_OUTPUT);
assert(!existsSync(owner), "synthetic control evidence must not be overwritten");
mkdirSync(owner, { recursive: true });
try {
  const host = configureFormatterHost(join(owner, "host"));
  for (const lane of ["1t", "max"] as const) {
    const cpus = lane === "1t" ? [host.cliCpus[0]!] : host.cliCpus;
    const rawDir = join(owner, lane);
    const run = runFormatterInvocation({
      executable: "/usr/bin/taskset",
      args: [
        "--cpu-list",
        cpus.join(","),
        process.execPath,
        fileURLToPath(new URL("./formatter-linux-fixture.ts", import.meta.url)),
      ],
      cwd: owner,
      env: observationEnvironment(lane === "1t" ? 1 : "max"),
      rawDir,
      timeoutMs: 10000,
      memory: true,
    });
    assert.equal(run.receipt.status, 0);
    assert.equal(run.receipt.error, null);
    assert.equal(run.receipt.signal, null);
    assert(run.receipt.maxRssBytes !== null && run.receipt.maxRssBytes > 0);
    assert.equal(run.stderr.length, 0);
    assert(readFileSync(join(rawDir, "stdout.bin")).equals(run.stdout));
    assert.equal(existsSync(run.receipt.cache.root), false);
    const decoded: unknown = JSON.parse(run.stdout.toString("utf8"));
    object(decoded, "actual child affinity record required");
    assert.equal(decoded.home, process.env.HOME ?? null);
    assert(Array.isArray(decoded.tasks) && decoded.tasks.length > 0);
    for (const task of decoded.tasks) {
      object(task, "actual task record required");
      assert.deepEqual(task.cpus, cpus);
    }
  }
  restoreFormatterHost(host);
  verifyFormatterHost(host);
  writeJson(join(owner, "control-result.json"), {
    passed: true,
    scope: "synthetic Linux supervisor, affinity, raw transport and RSS controls only",
    noNormalCliOrProductQualification: true,
  });
  process.stdout.write(
    "Linux Node/all-task affinity, direct child masks, GNU time RSS, raw transport and cleanup controls passed; no normal CLI or performance qualification\n",
  );
} catch (error) {
  writeJson(join(owner, "control-result.json"), {
    passed: false,
    scope: "synthetic Linux controls only; partial raw evidence retained",
    error: error instanceof Error ? error.stack : String(error),
  });
  throw error;
}

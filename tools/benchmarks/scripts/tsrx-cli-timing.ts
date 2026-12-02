/** Unchanged paired CLI timing and cache witnesses, separated for the source-length budget. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BenchmarkLane } from "./compare-pr-lanes.ts";
import { runObservation, sha256, writeJson } from "./pr-performance-observation-evidence.ts";
const json = (text: string): unknown => JSON.parse(text);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown): Record<string, unknown> => {
  assert.ok(record(value));
  return value;
};
const stringField = (value: Record<string, unknown>, name: string): string => {
  const field = value[name];
  assert.ok(typeof field === "string", name);
  return field;
};
export function cacheState(directory: string) {
  const files: { path: string; bytes: number; sha256: string; key: string | null }[] = [];
  if (!existsSync(directory)) return files;
  const walk = (cwd: string) => {
    for (const entry of readdirSync(cwd, { withFileTypes: true })) {
      const path = join(cwd, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith(".tsbuildinfo")) {
        const key = entry.name.endsWith(".receipt.tsbuildinfo")
          ? stringField(object(json(readFileSync(path, "utf8"))), "key")
          : null;
        files.push({
          path: path.slice(directory.length + 1),
          bytes: statSync(path).size,
          sha256: sha256(path),
          key,
        });
      }
    }
  };
  walk(directory);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
type Observed = ReturnType<typeof runObservation> & {
  cache: { before: ReturnType<typeof cacheState>; after: ReturnType<typeof cacheState> };
};
type Invoke = (
  side: string,
  args: string[],
  cwd: string,
  threads: number | "max",
  id: string,
  memory?: boolean,
  warmRoot?: string,
) => Observed;
export function measureCliLanes(
  tasks: (BenchmarkLane & { cwd: string })[],
  work: string,
  out: string,
  invoke: Invoke,
) {
  const median = (values: number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const lanes: Record<string, { pairedMedian: number; [key: string]: unknown }> = {};
  for (const task of tasks) {
    const threads = task.threads ?? 1,
      block = task.id === "no-props" || task.id === "tsrx" ? 40 : 5;
    const check = task.id.startsWith("check");
    for (const mode of check ? ["fresh", "warm"] : ["fresh"]) {
      for (const control of check ? ["ab", "aa", "hh"] : ["ab", "aa"]) {
        const id =
          task.id + (mode === "warm" ? "-warm" : "") + (control !== "ab" ? `-${control}` : "");
        const expectedStatus: Record<string, number> = {};
        const call = (
          label: string,
          phase: string,
          pair: number,
          iteration: number,
          memory = false,
        ) => {
          const side = control === "aa" ? "base" : control === "hh" ? "head" : label;
          const run = invoke(
            side,
            task.args,
            task.cwd,
            threads,
            `${id}/${phase}-${pair}-${label}-${iteration}`,
            memory,
            mode === "warm" ? join(work, "warm", id, label) : undefined,
          );
          assert.ok(
            run.receipt.status === 0 || (task.allowNonZeroExit && run.receipt.status === 1),
            run.stderr,
          );
          if (phase === "warmup") expectedStatus[label] = run.receipt.status!;
          else assert.equal(run.receipt.status, expectedStatus[label]);
          if (mode === "warm" && phase !== "warmup") {
            const keys = (files: ReturnType<typeof cacheState>) =>
              files.filter((file) => file.key !== null).map((file) => [file.path, file.key]);
            assert.ok(
              run.cache.before.some((file) => file.key === null),
              "warm build info must already exist",
            );
            assert.ok(keys(run.cache.before).length > 0, "warm receipt must already exist");
            assert.deepEqual(
              keys(run.cache.after),
              keys(run.cache.before),
              "warm receipt key changed",
            );
          }
          return run.receipt;
        };
        call("base", "warmup", 0, 0);
        call("head", "warmup", 0, 0);
        if (mode === "warm") {
          call("base", "warmup", 0, 1);
          call("head", "warmup", 0, 1);
        }
        assert.equal(expectedStatus.base, expectedStatus.head);
        const pairs = [];
        for (let pair = 0; pair < 9; pair++) {
          const order = pair % 2 ? ["head", "base"] : ["base", "head"];
          const values: Record<
            string,
            { wallMs: number; runs: ReturnType<typeof runObservation>["receipt"][] }
          > = {};
          for (const side of order) {
            const runs = Array.from({ length: block }, (_, iteration) =>
              call(side, "timing", pair, iteration),
            );
            values[side] = { wallMs: runs.reduce((sum, run) => sum + run.wallMs!, 0), runs };
          }
          pairs.push({ order, ...values, ratio: values.head.wallMs / values.base.wallMs });
        }
        const memory = [];
        for (let pair = 0; pair < 3; pair++) {
          const order = pair % 2 ? ["head", "base"] : ["base", "head"],
            values: Record<string, ReturnType<typeof runObservation>["receipt"]> = {};
          for (const side of order) values[side] = call(side, "memory", pair, 0, true);
          memory.push({ order, ...values });
        }
        lanes[id] = {
          label: task.label,
          threads,
          args: task.args,
          cwd: task.cwd,
          block,
          mode,
          control,
          pairedMedian: median(pairs.map((pair) => pair.ratio)),
          pairs,
          memory,
        };
        writeJson(join(out, "partial-lanes.json"), lanes);
      }
    }
  }
  return lanes;
}

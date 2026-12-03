/** Balanced direct CLI pairs with fresh and independently primed cache ownership. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BenchmarkLane } from "./compare-pr-lanes.ts";
import type { ObservationCache } from "./pr-performance-invocation-cache.ts";
import { withRetainedObservationCache } from "./tsrx-observation/cache-lifecycle.ts";
import { writeJson } from "./pr-performance-observation-evidence.ts";
import { runCliInvocation } from "./tsrx-cli-invocation.ts";
import { requireNativeCache, type nativeCache } from "./tsrx-cli-native-cache.ts";
type Observed = ReturnType<typeof runCliInvocation>;
export type CliInvoke = (
  side: string,
  args: string[],
  cwd: string,
  threads: number | "max",
  id: string,
  memory?: boolean,
  cache?: ObservationCache,
) => Observed;
type Task = BenchmarkLane & { cwd: string };
export function measureCliLanes(
  tasks: Task[],
  out: string,
  invoke: CliInvoke,
  probe: (side: string, task: Task, id: string) => unknown,
) {
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b),
      middle = sorted.length / 2;
    return sorted.length % 2
      ? sorted[Math.floor(middle)]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2;
  };
  const lanes: Record<string, { pairedMedian: number; [key: string]: unknown }> = {};
  for (const task of tasks) {
    const threads = task.threads ?? 1,
      block = task.id === "no-props" || task.id === "tsrx" ? 40 : 5;
    const check = task.id.startsWith("check");
    for (const mode of check ? ["fresh", "warm"] : ["fresh"])
      for (const control of ["ab", "aa", "hh"]) {
        const id =
          task.id + (mode === "warm" ? "-warm" : "") + (control !== "ab" ? `-${control}` : "");
        const role = (label: string) =>
          control === "aa" ? "base" : control === "hh" ? "head" : label;
        const execute = (caches?: { base: ObservationCache; head: ObservationCache }) => {
          const admissions: (() => void)[] = [];
          const expectedStatus: Record<string, number> = {};
          const call = (
            label: "base" | "head",
            phase: string,
            pair: number,
            iteration: number,
            memory = false,
          ) => {
            const run = invoke(
              role(label),
              task.args,
              task.cwd,
              threads,
              `${id}/${phase}-${pair}-${label}-${iteration}`,
              memory,
              caches?.[label],
            );
            assert(
              run.receipt.status === 0 || (task.allowNonZeroExit && run.receipt.status === 1),
              run.stderr,
            );
            if (phase === "warmup") expectedStatus[label] = run.receipt.status!;
            else assert.equal(run.receipt.status, expectedStatus[label]);
            if (check) {
              requireNativeCache(run.cache.after);
              assert.equal(run.receipt.status, 1, "quiet check must retain 700-error status");
              if (mode === "warm" && !(phase === "warmup" && iteration === 0)) {
                requireNativeCache(run.cache.before);
                const keys = (files: ReturnType<typeof nativeCache>) =>
                  files
                    .filter((file) => file.key !== null)
                    .map((file) => [file.root, file.path, file.key]);
                assert.deepEqual(
                  keys(run.cache.after),
                  keys(run.cache.before),
                  "primed receipt key changed",
                );
              }
            }
            admissions.push(run.admit);
            return run.receipt;
          };
          if (check)
            for (const label of ["base", "head"] as const)
              probe(role(label), task, `${id}/full-before-${label}`);
          for (let prime = 0; prime < (mode === "warm" ? 2 : 1); prime++)
            for (const label of ["base", "head"] as const) call(label, "warmup", 0, prime);
          assert.equal(expectedStatus.base, expectedStatus.head);
          const pairs = [];
          for (let pair = 0; pair < 10; pair++) {
            const order: ("base" | "head")[] = pair % 2 ? ["head", "base"] : ["base", "head"];
            const values: Record<string, { wallMs: number; runs: Observed["receipt"][] }> = {};
            for (const label of order) {
              const runs = Array.from({ length: block }, (_, iteration) =>
                call(label, "timing", pair, iteration),
              );
              values[label] = { wallMs: runs.reduce((sum, run) => sum + run.wallMs, 0), runs };
            }
            pairs.push({ order, ...values, ratio: values.head.wallMs / values.base.wallMs });
            writeJson(join(out, "partial-current-case.json"), { id, mode, control, pairs });
          }
          const memory = [];
          for (let pair = 0; pair < 4; pair++) {
            const order: ("base" | "head")[] = pair % 2 ? ["head", "base"] : ["base", "head"],
              values: Record<string, Observed["receipt"]> = {};
            for (const label of order) values[label] = call(label, "memory", pair, 0, true);
            memory.push({ order, ...values });
          }
          if (check)
            for (const label of ["head", "base"] as const)
              probe(role(label), task, `${id}/full-after-${label}`);
          lanes[id] = {
            label: task.label,
            threads,
            args: task.args,
            cwd: task.cwd,
            block,
            mode,
            control,
            quietTimings: check,
            fullPacketProbeCount: check ? 4 : 0,
            pairedMedian: median(pairs.map((pair) => pair.ratio)),
            pairs,
            memory,
          };
          writeJson(join(out, "partial-lanes.json"), lanes);
          for (const admit of admissions) admit();
        };
        if (mode === "fresh") execute();
        else {
          const owned: string[] = [];
          withRetainedObservationCache(
            task.cwd,
            join(out, "cache-owners", id, "base"),
            (base, admitBase) =>
              withRetainedObservationCache(
                task.cwd,
                join(out, "cache-owners", id, "head"),
                (head, admitHead) => {
                  owned.push(base.root, head.root);
                  assert.notEqual(base.root, head.root);
                  writeJson(join(out, `${id}-owners.json`), {
                    mode: "independent arm roots; two quiet primes per arm",
                    base,
                    head,
                    roles: [role("base"), role("head")],
                    home: "preserved",
                  });
                  execute({ base, head });
                  admitHead();
                  admitBase();
                },
              ),
          );
          assert(
            owned.every((root) => !existsSync(root)),
            "primed owner cleanup failed",
          );
          writeJson(join(out, `${id}-cleanup.json`), { roots: owned, removed: true });
        }
      }
  }
  return lanes;
}

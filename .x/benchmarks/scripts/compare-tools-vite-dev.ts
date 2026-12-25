/**
 * Vite dev-server rows for the tool comparison benchmark.
 *
 * Every measured run starts one fresh dev server per compiler, in a process of
 * its own and on a freshly written project (`vite-dev-project.ts`), and
 * `vite-dev-bench.ts` reports each step of that server. Each step becomes its
 * own surface ranked against `@vitejs/plugin-vue`, so every step is published
 * with both sides, including the steps where Vize is slower.
 *
 * Kept out of `compare-tools.mjs`, which is past the per-file line budget.
 */

import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { CompilerKind, DevRun, MeasuredSurface } from "./benchmark-types.ts";
import { createSurface } from "./compare-tools-report.mjs";
import {
  VITE_DEV_BARREL_MODULES,
  VITE_DEV_COMPONENTS,
  writeViteDevProject,
} from "./vite-dev-project.ts";

const BASELINE = { id: "vite-plugin-vue", label: "@vitejs/plugin-vue", compiler: "vue" } as const;
const VIZE = { id: "vize-vite-plugin", label: "@vizejs/vite-plugin", compiler: "vize" } as const;

/** Each published step, in the order the README lists them. */
export const VITE_DEV_STEPS: ReadonlyArray<{
  id: string;
  label: string;
  pick: (run: DevRun) => number;
}> = [
  { id: "vite-dev-start", label: "Vite dev: server start", pick: (r) => r.startMs },
  {
    id: "vite-dev-load-client",
    label: "Vite dev: first load, client",
    pick: (r) => r.firstLoad.clientMs,
  },
  { id: "vite-dev-load-ssr", label: "Vite dev: first load, ssr", pick: (r) => r.firstLoad.ssrMs },
  {
    id: "vite-dev-edit-hook",
    label: "Vite dev: component edit, hot-update hooks",
    pick: (r) => r.componentEdit.hookMs,
  },
  {
    id: "vite-dev-edit",
    label: "Vite dev: component edit served, client + ssr",
    pick: (r) => r.componentEdit.servedMs,
  },
  {
    id: "vite-dev-type-edit-hook",
    label: "Vite dev: shared type edit, hot-update hooks",
    pick: (r) => r.typeEdit.hookMs,
  },
  {
    id: "vite-dev-type-edit",
    label: "Vite dev: shared type edit served, client + ssr",
    pick: (r) => r.typeEdit.servedMs,
  },
];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Number(
    (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2).toFixed(3),
  );
}

/**
 * A run that did not see its edits, or whose one-component edit is not served,
 * measured nothing worth publishing; fail the lane instead of ranking it.
 * Every requested client and SSR output must carry the shared type edit.
 */
export function assertViteDevRun(
  run: DevRun,
  label: string,
  source: "current" | "portable-vize" = "current",
): void {
  // The fixture imports Item0 without a query. Older public Vize releases
  // exposed a virtual URL for that import before preserving authored IDs.
  const expected = "/src/components/Item0.vue";
  const url = run.firstLoad.componentUrl;
  if (url !== expected && !(source === "portable-vize" && url === `${expected}?vue&vize`)) {
    throw new Error(`vite-dev: ${label} unexpected component URL: ${url}`);
  }
  for (const [name, step] of [
    ["component edit", run.componentEdit],
    ["type edit", run.typeEdit],
  ] as const) {
    if (!step.sawChange || !step.sawRestore) {
      throw new Error(`vite-dev: ${label} ${name}: the watcher did not report the edit`);
    }
  }
  if (run.componentEdit.clientCarrying !== 1 || run.componentEdit.ssrCarrying !== 1) {
    throw new Error(`vite-dev: ${label} served a stale component after its edit`);
  }
  if (
    run.typeEdit.outputs <= 0 ||
    run.typeEdit.clientCarrying !== run.typeEdit.outputs ||
    run.typeEdit.ssrCarrying !== run.typeEdit.outputs
  ) {
    throw new Error(
      `vite-dev: ${label} served a stale shared type after its edit: ${JSON.stringify(run.typeEdit)}`,
    );
  }
  for (const step of VITE_DEV_STEPS) {
    const value = step.pick(run);
    if (!Number.isFinite(value) || value < 0 || (value === 0 && !step.id.endsWith("-hook"))) {
      throw new Error(`vite-dev: ${label} ${step.id} is not a duration: ${value}`);
    }
  }
}

/** Shape measured runs into surfaces, without measuring anything. */
export function buildViteDevSurfaces(
  runsByVariant: Record<string, DevRun[]>,
  components = VITE_DEV_COMPONENTS,
): MeasuredSurface[] {
  const variants = [BASELINE, VIZE];
  return VITE_DEV_STEPS.map((step) => {
    const surface: MeasuredSurface = {
      id: step.id,
      label: step.label,
      files: components,
      bytes: 0,
      variants: variants.map((variant) => {
        const runs = runsByVariant[variant.id].map((run) => step.pick(run));
        return {
          id: variant.id,
          label: variant.label,
          medianMs: median(runs),
          runs,
          throughput: "n/a",
          ...(step.id === "vite-dev-start" ? { devRuns: runsByVariant[variant.id] } : {}),
        };
      }),
      baselineId: BASELINE.id,
      vizeSingleId: null,
      vizeMaxId: VIZE.id,
    };
    if (step.id === "vite-dev-type-edit") {
      // The fewest outputs carrying the edit over every measured run.
      surface.outputsCarryingEdit = Object.fromEntries(
        variants.map((variant) => {
          const runs = runsByVariant[variant.id];
          return [
            variant.id,
            {
              client: Math.min(...runs.map((run) => run.typeEdit.clientCarrying)),
              ssr: Math.min(...runs.map((run) => run.typeEdit.ssrCarrying)),
              outputs: runs[0].typeEdit.outputs,
            },
          ];
        }),
      );
    }
    return createSurface(surface) as MeasuredSurface;
  });
}

/**
 * plugin-vue needs TypeScript to resolve an imported props type, as a user's
 * project provides it. Use the TypeScript the benchmark package's vue-tsc is
 * peered with, so the version is the lockfile's rather than a hoisting accident.
 */
export function resolveBenchTypeScript() {
  const require = createRequire(import.meta.url);
  return createRequire(require.resolve("vue-tsc/package.json")).resolve("typescript");
}

function runServer(
  benchDir: string,
  projectDir: string,
  env: Record<string, string>,
  components: number,
): DevRun {
  const child = spawnSync(
    process.execPath,
    [join(benchDir, "vite-dev-bench.ts"), String(components)],
    {
      cwd: projectDir,
      encoding: "utf8",
      env: { ...process.env, NODE_ENV: "development", ...env },
      maxBuffer: 16 * 1024 * 1024,
      timeout: 10 * 60 * 1000,
    },
  );
  if (child.status !== 0) {
    throw new Error(
      `vite-dev: the dev server run failed (${child.status ?? child.signal}): ${child.stderr}`,
    );
  }
  const line = child.stdout.trim().split("\n").at(-1);
  if (!line) throw new Error("vite-dev: worker produced no result");
  return JSON.parse(line) as DevRun;
}

/**
 * Measure every dev-server step for both compilers. Warmup runs are measured
 * and discarded; measured runs alternate which compiler goes first.
 */
export function measureViteDevSurfaces(
  rootDir: string,
  options: { runs: number; warmups: number },
): MeasuredSurface[] {
  const benchDir = join(rootDir, "tools", "benchmarks", "scripts");
  const vizePluginPath = join(rootDir, "npm", "builder", "vite", "dist", "index.mjs");
  if (!existsSync(vizePluginPath)) {
    throw new Error(
      `Vite plugin build not found: ${vizePluginPath}. Run vp run --workspace-root build:vite-plugin first.`,
    );
  }
  // The project lives below the benchmark package so `vue`, `vite` and
  // `@vitejs/plugin-vue` resolve from its pinned dependencies.
  const workRoot = join(benchDir, "__vite_dev__");
  const env = {
    VITE_DEV_BENCH_VITE: import.meta.resolve("vite"),
    VITE_DEV_BENCH_TYPESCRIPT: resolveBenchTypeScript(),
  };
  const components = VITE_DEV_COMPONENTS;
  rmSync(workRoot, { recursive: true, force: true });
  const runsByVariant: Record<string, DevRun[]> = { [BASELINE.id]: [], [VIZE.id]: [] };
  const measure = (
    variant: { compiler: CompilerKind; label: string },
    iteration: number,
    phase: string,
  ) => {
    const projectDir = join(workRoot, `${variant.compiler}-${phase}-${iteration}`);
    writeViteDevProject(projectDir, {
      compiler: variant.compiler,
      vizePluginUrl: pathToFileURL(vizePluginPath).href,
      components,
      barrelModules: VITE_DEV_BARREL_MODULES,
    });
    const run = runServer(benchDir, projectDir, env, components);
    rmSync(projectDir, { recursive: true, force: true });
    assertViteDevRun(run, variant.label);
    return run;
  };
  for (let i = 0; i < options.warmups; i++) {
    for (const variant of [BASELINE, VIZE]) measure(variant, i, "warmup");
  }
  for (let i = 0; i < options.runs; i++) {
    const ordered = i % 2 === 0 ? [BASELINE, VIZE] : [VIZE, BASELINE];
    for (const variant of ordered) runsByVariant[variant.id].push(measure(variant, i, "run"));
  }
  rmSync(workRoot, { recursive: true, force: true });
  return buildViteDevSurfaces(runsByVariant, components);
}

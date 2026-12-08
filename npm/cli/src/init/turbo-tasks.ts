/**
 * The Turborepo task entries `vize init` merges into the root `turbo.json`.
 *
 * This module is the single source for the task shapes and the environment
 * variable lists: the planner writes them, the Turborepo guide's tables are
 * checked against them, and the end-to-end test runs a real `turbo` on them.
 * It has no imports so documentation tooling can load it directly.
 */

/** Script names `vize init` adds to a package and the matching Turbo tasks. */
export type VizeTurboTask = "vize:check" | "vize:lint" | "vize:fmt" | "vize:fmt:fix";

/**
 * Turbo task that exists only to connect workspace dependencies.
 *
 * No package defines a `transit` script, so the node does no work. A task that
 * depends on it is still rehashed when a dependency package's sources change,
 * which is what `vize check` and type-aware `vize lint` need: they read sibling
 * workspace sources, yet they can run in parallel across packages.
 */
export const TURBO_TRANSIT_TASK = "transit";

/** Since Turborepo 2.5: `$TURBO_ROOT$` globs and `turbo.jsonc`. */
export const TURBO_ROOT_INPUTS_SINCE = "2.5.0";

export interface TurboEnvironmentVariable {
  readonly name: string;
  /** Tasks whose results depend on the variable. */
  readonly tasks: readonly VizeTurboTask[];
  readonly reason: string;
}

const TYPE_AWARE: readonly VizeTurboTask[] = ["vize:check", "vize:lint"];
const NATIVE: readonly VizeTurboTask[] = ["vize:check", "vize:lint", "vize:fmt"];

/**
 * Variables that change what a Vize task reports. They go into the task's
 * `env`, so a different value is a different cache entry.
 */
export const TURBO_HASHED_ENV: readonly TurboEnvironmentVariable[] = [
  { name: "CORSA_PATH", tasks: TYPE_AWARE, reason: "selects the native TypeScript checker" },
  { name: "CORSA_EXECUTABLE", tasks: TYPE_AWARE, reason: "selects the native TypeScript checker" },
  { name: "TSGO_PATH", tasks: TYPE_AWARE, reason: "selects the native TypeScript checker" },
  { name: "TSGO_EXECUTABLE", tasks: TYPE_AWARE, reason: "selects the native TypeScript checker" },
  { name: "TSRS_PATH", tasks: TYPE_AWARE, reason: "selects the tsrs checker" },
  { name: "TSRS_EXECUTABLE", tasks: TYPE_AWARE, reason: "selects the tsrs checker" },
  { name: "VIZE_CHECKERS", tasks: TYPE_AWARE, reason: "chooses which checkers run" },
  {
    name: "VIZE_CHECK_SHARE_DECLARATIONS",
    tasks: ["vize:check"],
    reason: "changes how declarations are shared between programs",
  },
  {
    name: "VIZE_RUNTIME_NODE_MODULES",
    tasks: TYPE_AWARE,
    reason: "where Vue and Vite runtime types resolve from",
  },
  { name: "VIZE_VUE_PACKAGE", tasks: TYPE_AWARE, reason: "Vue package used for runtime types" },
  {
    name: "VIZE_VUE_NAMESPACE_PACKAGE",
    tasks: TYPE_AWARE,
    reason: "Vue namespace package used for runtime types",
  },
  {
    name: "VIZE_VUE_RUNTIME_DOM_PACKAGE",
    tasks: TYPE_AWARE,
    reason: "runtime-dom package used for runtime types",
  },
  { name: "VIZE_VITE_PACKAGE", tasks: TYPE_AWARE, reason: "Vite package used for runtime types" },
  { name: "NODE_PATH", tasks: NATIVE, reason: "module resolution for Vite config evaluation" },
  { name: "NAPI_RS_FORCE_WASI", tasks: NATIVE, reason: "runs the WASI build instead of native" },
  {
    name: "NAPI_RS_NATIVE_LIBRARY_PATH",
    tasks: NATIVE,
    reason: "loads a specific native binding",
  },
  {
    name: "VIZE_ALLOW_NATIVE_VERSION_MISMATCH",
    tasks: NATIVE,
    reason: "accepts a native binding from another release",
  },
];

/**
 * Variables Vize reads that never change its results: cache locations, thread
 * counts and notices. They go into `passThroughEnv` so Turbo's strict
 * environment mode still hands them to the task without keying the cache on
 * them. Variables Turbo always passes (`HOME`, `TMPDIR`, `LOCALAPPDATA`,
 * `NO_COLOR`, `FORCE_COLOR`, `NODE_OPTIONS`, `PATH`, ...) are not repeated.
 */
export const TURBO_PASS_THROUGH_ENV: readonly TurboEnvironmentVariable[] = [
  { name: "VIZE_CANON_CACHE_ROOT", tasks: TYPE_AWARE, reason: "checker cache location" },
  { name: "XDG_CACHE_HOME", tasks: NATIVE, reason: "cache location" },
  { name: "VIZE_CONFIG_CACHE", tasks: NATIVE, reason: "`0` disables the config cache" },
  { name: "RAYON_NUM_THREADS", tasks: NATIVE, reason: "worker thread count" },
  { name: "GOGC", tasks: TYPE_AWARE, reason: "native checker garbage collection tuning" },
  { name: "GOMEMLIMIT", tasks: TYPE_AWARE, reason: "native checker memory limit" },
  {
    name: "VIZE_SILENCE_CORSA_FALLBACK",
    tasks: TYPE_AWARE,
    reason: "silences the checker fallback notice",
  },
];

/** A Turbo 2.x task definition, restricted to the keys `vize init` writes. */
export interface TurboTaskDefinition {
  readonly dependsOn?: readonly string[];
  readonly inputs?: readonly string[];
  readonly outputs?: readonly string[];
  readonly cache?: boolean;
  readonly env?: readonly string[];
  readonly passThroughEnv?: readonly string[];
}

export interface TurboTaskOptions {
  /** The package's `vize:fmt` script writes files instead of checking them. */
  readonly fmtWrites?: boolean;
  /** Add `$TURBO_ROOT$/tsconfig*.json`; needs Turborepo 2.5 or later. */
  readonly rootInputs?: boolean;
}

/**
 * Task entries keyed by task name, in the order they are written.
 *
 * Every cached task declares `outputs: []`. The only files Vize writes while
 * checking are `.vize/` sessions and `node_modules/.vize` caches, which hold
 * absolute paths and mtimes: restoring them on another machine or checkout
 * would be wrong, so they are never Turbo outputs and `.vize/` is excluded from
 * the inputs.
 */
export function turboTaskDefinitions(
  options: TurboTaskOptions = {},
): Readonly<Record<string, TurboTaskDefinition>> {
  const typeAwareInputs = ["$TURBO_DEFAULT$", "!.vize/**"];
  if (options.rootInputs !== false) {
    typeAwareInputs.push("$TURBO_ROOT$/tsconfig*.json");
  }
  const typeAware = (task: VizeTurboTask): TurboTaskDefinition => ({
    dependsOn: [TURBO_TRANSIT_TASK],
    inputs: typeAwareInputs,
    outputs: [],
    env: envFor(TURBO_HASHED_ENV, task),
    passThroughEnv: envFor(TURBO_PASS_THROUGH_ENV, task),
  });
  const fmt: TurboTaskDefinition = options.fmtWrites
    ? { cache: false }
    : {
        inputs: ["$TURBO_DEFAULT$", "!.vize/**"],
        outputs: [],
        env: envFor(TURBO_HASHED_ENV, "vize:fmt"),
        passThroughEnv: envFor(TURBO_PASS_THROUGH_ENV, "vize:fmt"),
      };
  return {
    // The transit hash is what carries a dependency's sources into its
    // dependents' hashes, so it must skip `.vize/` as well: otherwise every
    // Vize run in a dependency would invalidate the whole graph above it.
    [TURBO_TRANSIT_TASK]: {
      dependsOn: [`^${TURBO_TRANSIT_TASK}`],
      inputs: ["$TURBO_DEFAULT$", "!.vize/**"],
    },
    "vize:check": typeAware("vize:check"),
    "vize:lint": typeAware("vize:lint"),
    "vize:fmt": fmt,
    "vize:fmt:fix": { cache: false },
  };
}

function envFor(
  variables: readonly TurboEnvironmentVariable[],
  task: VizeTurboTask,
): readonly string[] {
  return variables.filter((variable) => variable.tasks.includes(task)).map(({ name }) => name);
}

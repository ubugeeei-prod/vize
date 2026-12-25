import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/**
 * The entries this plugin pins for a bare `vue` import in a build, in order;
 * see `resolveVueBundlerEntryWithNode` in `resolve.ts`.
 */
const PINNED_VUE_ENTRIES = [
  "dist/vue.runtime.esm-bundler.js",
  "dist/vue.esm-bundler.js",
  "index.mjs",
];

/** What a Vite environment's resolver needs to say about a bare `vue` import. */
export interface HostVueRuntimeEnvironment {
  name?: string;
  config: {
    command?: string;
    consumer?: string;
    isProduction?: boolean;
    resolve?: { conditions?: readonly string[]; preserveSymlinks?: boolean };
  };
}

/**
 * The SFC importers of one build environment whose bare `vue` import the host
 * resolver answers with the very file this plugin would pin, or `null` when
 * the plugin has to keep resolving it.
 *
 * Answering that import from the plugin costs a production build about a
 * second per thousand SFCs, although the file is the same: the host's own
 * resolution is the fast path. The plugin's answer is the importer's `vue`
 * package (a Node lookup walking up from the SFC, then from the root) with the
 * first entry of {@link PINNED_VUE_ENTRIES}, made real when pnpm links it. The
 * host walks up from the same SFC and picks the entry from the package's
 * `exports` under the environment's conditions. Both agree when:
 *
 * - the environment builds for the browser: server environments keep their
 *   `vue` external, and the dev server defers to its optimized dependencies;
 * - symlinks resolve to real paths, as Node's lookup always does;
 * - `vue` resolves from the root by a Node lookup. Otherwise only the plugin's
 *   pnpm hoist fallback can find it, and the host would fail;
 * - the SFC lies under the root, so its lookup reaches the same `node_modules`
 *   the root's does before any fallback base;
 * - the root's `vue` exports the pinned entry under these conditions.
 */
export function hostResolvedVueImporters(
  root: string,
  environment: HostVueRuntimeEnvironment,
): RegExp | null {
  const { config } = environment;
  if (!root || config.command !== "build" || config.consumer !== "client") return null;
  if (config.resolve?.preserveSymlinks) return null;

  let packageJsonPath: string;
  try {
    packageJsonPath = createRequire(path.join(root, "__vize_probe__.js")).resolve(
      "vue/package.json",
    );
  } catch {
    return null;
  }
  const packageRoot = path.dirname(packageJsonPath);
  const pinned = PINNED_VUE_ENTRIES.find((entry) => fs.existsSync(path.join(packageRoot, entry)));
  if (!pinned) return null;

  let packageJson: { exports?: unknown };
  try {
    packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as { exports?: unknown };
  } catch {
    return null;
  }
  const conditions = new Set(["import", "default"]);
  for (const condition of config.resolve?.conditions ?? []) {
    conditions.add(
      condition === "development|production"
        ? config.isProduction
          ? "production"
          : "development"
        : condition,
    );
  }
  const exported = rootExportTarget(packageJson.exports, conditions);
  if (!exported || path.join(packageRoot, exported) !== path.join(packageRoot, pinned)) {
    return null;
  }

  const roots = new Set([root]);
  try {
    roots.add(fs.realpathSync(root));
  } catch {}
  return sfcImporterUnder([...roots]);
}

/** The target `exports` gives the package root under `conditions`, if it is a plain path. */
function rootExportTarget(exports: unknown, conditions: ReadonlySet<string>): string | null {
  if (typeof exports === "string") return exports;
  if (!isPlainObject(exports)) return null;
  const keys = Object.keys(exports);
  const subpaths = keys.some((key) => key.startsWith("."));
  return conditionalTarget(subpaths ? exports["."] : exports, conditions);
}

function conditionalTarget(value: unknown, conditions: ReadonlySet<string>): string | null {
  if (typeof value === "string") return value;
  if (!isPlainObject(value)) return null;
  for (const [condition, target] of Object.entries(value)) {
    if (conditions.has(condition)) return conditionalTarget(target, conditions);
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A compiled SFC under one of `roots`, named by its file path (either
 * separator), with any query but the SSR one; not a virtual module.
 */
function sfcImporterUnder(roots: readonly string[]): RegExp {
  const prefixes = roots.map((root) =>
    root
      .replace(/[\\/]+$/u, "")
      .split(/[\\/]/u)
      .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
      .join("[\\\\/]"),
  );
  return new RegExp(
    `^(?:${prefixes.join("|")})[\\\\/][^\\0?]*\\.vue(?:\\?(?![^#]*vize-ssr)|$)`,
    "u",
  );
}

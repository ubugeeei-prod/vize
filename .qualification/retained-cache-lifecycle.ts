/** Validation-owned lifecycle: admitted snapshots may clean up; failures keep the original root. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { object, sha } from "./cache-campaign-schema.ts";
import type { ObservationCache } from "../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";

type State = "pending" | "retained" | "removed" | "preserved";
function ledger(
  owner: string,
  cache: ObservationCache,
  kind: "fresh" | "persistent",
  state: State,
  error: unknown = null,
): void {
  const directory = join(owner, "cache-lifecycle");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, `${sha(cache.root)}.json`),
    JSON.stringify(
      {
        schema: 1,
        policy: "failure-aware-supported-roots-v2",
        root: cache.root,
        cwdPhysical: cache.cwdPhysical,
        env: cache.env,
        kind,
        state,
        error: error instanceof Error ? error.message : error,
      },
      null,
      2,
    ) + "\n",
  );
}
function outside(parent: string, child: string): boolean {
  const distance = relative(parent, child);
  return isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`);
}
export function registerPersistentCache(owner: string, cache: ObservationCache): void {
  ledger(owner, cache, "persistent", "pending");
}
export function finishPersistentCache(
  owner: string,
  cache: ObservationCache,
  error?: unknown,
): void {
  ledger(owner, cache, "persistent", error === undefined ? "retained" : "preserved", error ?? null);
}
export function withRetainedObservationCache<T>(
  cwd: string,
  owner: string,
  run: (cache: ObservationCache) => T,
): T {
  const cwdPhysical = realpathSync(cwd),
    parent = realpathSync(tmpdir());
  assert(
    outside(cwdPhysical, parent),
    "observation cache parent must be physically outside the invocation cwd",
  );
  const root = mkdtempSync(join(parent, "vize-observer-cache-")),
    temporary = join(root, "tmp");
  const env = {
    VIZE_CANON_CACHE_ROOT: join(root, "canon"),
    XDG_CACHE_HOME: join(root, "xdg"),
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
  };
  const cache: ObservationCache = { root, cwdPhysical, env };
  // The root becomes discoverable before any native work or potentially failing witness read.
  ledger(owner, cache, "fresh", "pending");
  try {
    for (const directory of new Set(Object.values(env))) mkdirSync(directory);
    const result = run(cache);
    assert(
      !(result && typeof result === "object" && "then" in result),
      "synchronous cache admission required",
    );
    ledger(owner, cache, "fresh", "retained");
    rmSync(root, { recursive: true, force: true });
    ledger(owner, cache, "fresh", "removed");
    return result;
  } catch (error: unknown) {
    // No finally cleanup: even a failed ledger update must leave uncopied files in place.
    try {
      ledger(owner, cache, "fresh", "preserved", error);
    } catch {
      /* Original root stays present. */
    }
    throw error;
  }
}

/** Store complete failed roots independently of normal cache exclusions. Never delete them here. */
export function archivePreservedCaches(evidence: string): void {
  const roots: string[] = [];
  function walk(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (
        !entry.isDirectory() ||
        entry.isSymbolicLink() ||
        ["retained", "cache", "node_modules", "correctness-input"].includes(entry.name)
      )
        continue;
      const path = join(directory, entry.name);
      if (entry.name === "cache-lifecycle") {
        for (const file of readdirSync(path)) {
          const value: unknown = JSON.parse(readFileSync(join(path, file), "utf8"));
          object(value, "cache lifecycle record");
          assert.equal(value.schema, 1);
          assert.equal(value.policy, "failure-aware-supported-roots-v2");
          assert(typeof value.root === "string" && typeof value.cwdPhysical === "string");
          assert.equal(file, `${sha(value.root)}.json`, "unowned lifecycle identity");
          if (value.kind === "fresh")
            assert(
              basename(value.root).startsWith("vize-observer-cache-"),
              "fresh root was not allocated by this lifecycle",
            );
          else {
            assert.equal(value.kind, "persistent");
            const scope = join(realpathSync(dirname(path)), "cache");
            const distance = relative(scope, value.root);
            assert(
              distance &&
                !isAbsolute(distance) &&
                distance !== ".." &&
                !distance.startsWith(`..${sep}`),
              "persistent root escaped its owner",
            );
          }
          if (value.state !== "removed" && value.state !== "retained" && existsSync(value.root)) {
            const physical = realpathSync(value.root);
            assert.equal(physical, value.root);
            assert(outside(value.cwdPhysical, physical));
            roots.push(physical);
          }
        }
      } else walk(path);
    }
  }
  walk(evidence);
  const output = join(evidence, "preserved-cache-roots");
  mkdirSync(output, { recursive: true });
  const snapshots = [...new Set(roots)].map((root) => {
    const path = join(output, `${sha(root)}.tgz`);
    assert(!existsSync(path), "do not overwrite a failed-root archive");
    const result = spawnSync("tar", ["-czf", path, "-C", root, "."], { encoding: "utf8" });
    const bytes = existsSync(path) ? readFileSync(path) : null;
    const record = {
      root,
      archive: path,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      stderr: result.stderr,
      bytes: bytes?.length ?? null,
      sha256: bytes === null ? null : sha(bytes),
    };
    writeFileSync(`${path}.json`, JSON.stringify(record, null, 2) + "\n");
    return record;
  });
  writeFileSync(join(output, "index.json"), JSON.stringify(snapshots, null, 2) + "\n");
  assert(
    snapshots.every((value) => value.status === 0 && value.signal === null && value.error === null),
    "failed-root archive incomplete; original roots remain preserved",
  );
}

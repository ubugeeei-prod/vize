/** Explicit owner admission; failed cache roots stay physical and discoverable. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { ObservationCache } from "../pr-performance-invocation-cache.ts";
import { fatalUtf8, object } from "../tsrx-cli-schema.ts";

const policy = "tsrx-explicit-admission-supported-roots-v1";
const prefix = "vize-observer-cache-";
const digest = (root: string) => createHash("sha256").update(root).digest("hex");
const outside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`);
};
function supported(root: string) {
  const temporary = join(root, "tmp");
  return {
    VIZE_CANON_CACHE_ROOT: join(root, "canon"),
    XDG_CACHE_HOME: join(root, "xdg"),
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
  };
}
export interface RetainedCacheOwner {
  cache: ObservationCache;
  /** Caller certifies all raw retention and intended semantic admission passed. */
  admit(): void;
  preserve(error?: unknown): void;
}
export function beginRetainedObservationCache(cwd: string, owner: string): RetainedCacheOwner {
  const cwdPhysical = fs.realpathSync(cwd),
    parent = fs.realpathSync(tmpdir());
  assert(outside(cwdPhysical, parent), "cache parent must be physically outside invocation cwd");
  const directory = join(owner, "cache-lifecycle");
  fs.mkdirSync(directory, { recursive: true });
  const ownerPhysical = fs.realpathSync(owner);
  const root = join(parent, prefix + randomUUID());
  const env = Object.freeze(supported(root));
  const cache: ObservationCache = Object.freeze({ root, cwdPhysical, env });
  const path = join(directory, digest(root) + ".json");
  let finished = false,
    failed = false;
  const identity = { schema: 1, policy, root, parent, ownerPhysical, cwdPhysical, env };
  const ledger = (state: "pending" | "admitted" | "preserved", error: unknown = null) => {
    const temporary = path + ".tmp-" + randomUUID();
    fs.writeFileSync(
      temporary,
      JSON.stringify(
        {
          ...identity,
          state,
          error: error instanceof Error ? error.message : error == null ? null : String(error),
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
    fs.renameSync(temporary, path);
  };
  // Register the planned physical root before allocating it. Initial ledger
  // failure creates no orphaned cache; directory/setup failures remain listed.
  ledger("pending");
  const preserve = (error?: unknown) => {
    assert(!finished, "cache already admitted/removed");
    failed = true;
    ledger("preserved", error);
  };
  try {
    fs.mkdirSync(root);
    for (const path of new Set(Object.values(env))) fs.mkdirSync(path);
  } catch (error: unknown) {
    try {
      preserve(error);
    } catch {
      /* Pending registration still discovers the root. */
    }
    throw error;
  }
  return {
    cache,
    preserve,
    admit() {
      assert(!finished && !failed, "failed/already admitted cache cannot be removed");
      try {
        const bytes = fs.readFileSync(path);
        fs.writeFileSync(path + ".admission.bin", bytes, { flag: "wx" });
        const current: unknown = JSON.parse(fatalUtf8(bytes));
        object(current, "original pending cache ledger required");
        for (const [key, value] of Object.entries(identity)) assert.deepEqual(current[key], value);
        assert.equal(current.state, "pending", "only the original pending owner may admit");
        assert.equal(fs.realpathSync(root), root, "physical cache root changed");
        for (const path of new Set(Object.values(env)))
          assert.equal(fs.realpathSync(path), path, "physical supported root changed");
        ledger("admitted");
        fs.rmSync(root, { recursive: true, force: true });
        finished = true;
        // No fallible post-removal receipt: admitted record +physical absence
        // proves cleanup, while any still-present root remains discoverable.
      } catch (error: unknown) {
        try {
          preserve(error);
        } catch (ledgerError: unknown) {
          throw new AggregateError(
            [error, ledgerError],
            `cache admission failed; preserved root ${root}`,
          );
        }
        throw error;
      }
    },
  };
}

export function withRetainedObservationCache<T>(
  cwd: string,
  owner: string,
  run: (cache: ObservationCache, admit: () => void) => T,
): T {
  const lease = beginRetainedObservationCache(cwd, owner);
  let requested = false;
  try {
    const result = run(lease.cache, () => {
      requested = true;
    });
    assert(
      !(result && typeof result === "object" && "then" in result),
      "synchronous cache admission required",
    );
    assert(requested, "explicit complete cache admission required");
    lease.admit();
    return result;
  } catch (error: unknown) {
    try {
      lease.preserve(error);
    } catch {
      /* Original pending/admitted ledger remains. */
    }
    throw error;
  }
}

export class CacheLedgerError extends AggregateError {
  readonly roots: string[];
  constructor(errors: unknown[], roots: string[]) {
    super(errors, "cache ledger discovery incomplete; validated sibling roots remain available");
    this.roots = roots;
  }
}
/** No archiving or deletion here. Every returned root passed physical/owner checks. */
export function listPreservedCacheRoots(evidence: string): string[] {
  if (!fs.existsSync(evidence)) return [];
  const roots: string[] = [],
    errors: unknown[] = [];
  const attempt = (run: () => void) => {
    try {
      run();
    } catch (error: unknown) {
      errors.push(error);
    }
  };
  const walk = (directory: string): void => {
    let names: string[] = [];
    attempt(() => {
      names = fs.readdirSync(directory).sort();
    });
    for (const name of names)
      attempt(() => {
        const path = join(directory, name),
          info = fs.lstatSync(path);
        if (info.isSymbolicLink()) return;
        if (info.isDirectory()) {
          walk(path);
          return;
        }
        if (!info.isFile() || basename(directory) !== "cache-lifecycle" || !name.endsWith(".json"))
          return;
        const row: unknown = JSON.parse(fatalUtf8(fs.readFileSync(path)));
        object(row, "cache lifecycle ledger required");
        assert.equal(row.schema, 1);
        assert.equal(row.policy, policy);
        assert(
          typeof row.root === "string" &&
            typeof row.parent === "string" &&
            typeof row.cwdPhysical === "string" &&
            typeof row.ownerPhysical === "string",
        );
        assert.equal(name, digest(row.root) + ".json");
        assert.equal(row.ownerPhysical, fs.realpathSync(dirname(directory)));
        assert.equal(row.parent, fs.realpathSync(row.parent));
        assert.equal(dirname(row.root), row.parent);
        assert.match(
          basename(row.root),
          /^vize-observer-cache-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
        );
        assert.equal(row.cwdPhysical, fs.realpathSync(row.cwdPhysical));
        assert(outside(row.cwdPhysical, row.root));
        assert.deepEqual(row.env, supported(row.root));
        assert(["pending", "admitted", "preserved"].includes(String(row.state)));
        if (fs.existsSync(row.root)) {
          assert.equal(fs.realpathSync(row.root), row.root);
          roots.push(row.root);
        }
      });
  };
  walk(evidence);
  const validated = [...new Set(roots)].sort();
  if (errors.length) throw new CacheLedgerError(errors, validated);
  return validated;
}

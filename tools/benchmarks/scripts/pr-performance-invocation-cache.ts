/** Disposable supported cache roots for each observer child process. */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const OBSERVATION_CACHE_POLICY = {
  id: "per-invocation-supported-roots-v1",
  scope: "version probes, correctness witnesses, warmups, timing and RSS invocations",
  roots: ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR", "TMP", "TEMP"],
  initialState: "new empty roots for every invocation; no side/lane reuse",
  home: "preserved",
  lifecycle: "created before timing; removed after raw receipts are captured",
  limits: "OS page cache and caches outside these supported roots are not excluded",
} as const;

export type ObservationCache = {
  root: string;
  env: {
    VIZE_CANON_CACHE_ROOT: string;
    XDG_CACHE_HOME: string;
    TMPDIR: string;
    TMP: string;
    TEMP: string;
  };
};

export function withObservationCache<T>(run: (cache: ObservationCache) => T): T {
  const root = mkdtempSync(join(tmpdir(), "vize-observer-cache-"));
  const temporary = join(root, "tmp");
  const env = {
    VIZE_CANON_CACHE_ROOT: join(root, "canon"),
    XDG_CACHE_HOME: join(root, "xdg"),
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
  };
  try {
    for (const directory of new Set(Object.values(env))) mkdirSync(directory);
    return run({ root, env });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

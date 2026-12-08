/** Where a custody record reads the bytes of a source it reviewed. */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";

const repository = new URL("../../../../", import.meta.url);

/**
 * The source a custody record reviewed, under `root`. A source that has since
 * moved on is read from its frozen copy under `tests/_fixtures/byte-custody`:
 * at the same relative path, or — when that path would not fit a Windows
 * checkout — under `by-path/` named by the SHA-256 of the relative path.
 */
export function reviewedSource(path: string, root: URL = repository): URL {
  const frozen = new URL(`tests/_fixtures/byte-custody/${path}`, root);
  if (existsSync(frozen)) return frozen;
  const digest = createHash("sha256").update(path).digest("hex");
  const hashed = new URL(`tests/_fixtures/byte-custody/by-path/${digest}.txt`, root);
  return existsSync(hashed) ? hashed : new URL(path, root);
}

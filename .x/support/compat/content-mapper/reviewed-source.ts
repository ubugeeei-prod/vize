/** Where a custody record reads the bytes of a source it reviewed. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { recordedOriginal, roleFolderPath } from "../../role-move-source.ts";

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
  return existsSync(hashed) ? hashed : recordedSource(path, root);
}

/**
 * The source a record names, under `root`: its original while the live file is
 * the one the move into the role folders left, or else the live file, at its own
 * place or the one that move gave it. A source that has left is read from its
 * frozen copy under `tests/_fixtures/byte-custody-history`.
 */
export function recordedSource(path: string, root: URL = repository): URL {
  const moved = new URL(roleFolderPath(path), root);
  const original = existsSync(moved) ? recordedOriginal(path, () => readFileSync(moved)) : null;
  if (original !== null) return new URL(original, repository);
  const live = new URL(path, root);
  if (existsSync(live)) return live;
  if (existsSync(moved)) return moved;
  const frozen = new URL(`tests/_fixtures/byte-custody-history/${path}.txt`, root);
  return existsSync(frozen) ? frozen : live;
}

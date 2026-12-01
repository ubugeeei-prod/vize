import fs from "node:fs";
import path from "node:path";

/**
 * The wrapper keeps its transport copies under a per-user root in TMPDIR and
 * leaves that root behind, so a later run can reap entries of killed runs.
 * Custody snapshots accept exactly that root, directly under the child's
 * TMPDIR, while it is an empty real directory; any entry left inside it, or
 * any other name, owner suffix or file type, still changes the snapshot.
 */
export function ownedScratchRootName(uid = process.getuid?.()): string {
  return uid === undefined ? "vize-oxlint" : `vize-oxlint-${uid}`;
}

export function isEmptyOwnedScratchRoot(temporary: string | undefined, file: string): boolean {
  if (
    temporary === undefined ||
    path.dirname(file) !== temporary ||
    path.basename(file) !== ownedScratchRootName()
  )
    return false;
  const stat = fs.lstatSync(file);
  return stat.isDirectory() && !stat.isSymbolicLink() && fs.readdirSync(file).length === 0;
}

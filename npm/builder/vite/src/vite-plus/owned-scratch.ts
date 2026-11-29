import { createHash } from "node:crypto";
import { lstat, mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * A private directory for one task's generated configs, named
 * `.vize-vp-<host>-<pid>-<random>`. A task killed before it could remove its
 * directory leaves it to this user's next task on the same host.
 */
export async function createOwnedScratch(base = os.tmpdir()): Promise<string> {
  const host = createHash("sha256").update(os.hostname()).digest("hex").slice(0, 8);
  const stem = `.vize-vp-${host}-`;
  await reapAbandoned(base, stem);
  return mkdtemp(path.join(base, `${stem}${process.pid}-`));
}

/** Best effort: another task may reap the same entry, or a scanner may hold it open. */
async function reapAbandoned(base: string, stem: string): Promise<void> {
  for (const entry of await readdir(base).catch(() => [])) {
    if (!entry.startsWith(stem)) continue;
    const pid = Number(entry.slice(stem.length).split("-")[0]);
    if (!Number.isSafeInteger(pid) || pid <= 0 || isAlive(pid)) continue;
    const directory = path.join(base, entry);
    const stat = await lstat(directory).catch(() => undefined);
    const user = process.getuid?.();
    if (!stat?.isDirectory() || (user !== undefined && stat.uid !== user)) continue;
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

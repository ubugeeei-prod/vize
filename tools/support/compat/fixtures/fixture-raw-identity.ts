import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  type Stats,
} from "node:fs";
import path from "node:path";
import { git } from "./fixture-git.ts";

/**
 * A pinned blob can predate its text/eol attributes: status then reports a
 * modification even when checkout preserved every authored byte. Only accept
 * literal tracked-file identity; never renormalize, ignore or repair inputs.
 */
export function hasExactTrackedBytes(directory: string, head: string, status: string): boolean {
  try {
    if (!status.endsWith("\0")) return false;
    const rows = status.slice(0, -1).split("\0");
    if (!rows.length || rows.length > 4096 || rows.some((row) => !row.startsWith(" M ")))
      return false;
    const files = rows.map((row) => row.slice(3));
    if (new Set(files).size !== files.length || files.some((file) => file.includes("\ufffd")))
      return false;
    const canonical = realpathSync(directory);
    const mode = git(directory, ["config", "--bool", "--get", "core.filemode"]);
    if (mode.status !== 0 || !["true", "false"].includes(mode.stdout.trim())) return false;
    let total = 0;
    const observed = new Map<string, Stats>();
    for (let start = 0; start < files.length; start += 32) {
      const batch = files.slice(start, start + 32);
      const tree = git(directory, [
        "--literal-pathspecs",
        "ls-tree",
        "-r",
        "-z",
        head,
        "--",
        ...batch,
      ]);
      if (tree.error || tree.signal || tree.status !== 0 || !tree.stdout.endsWith("\0"))
        return false;
      const entries = tree.stdout.slice(0, -1).split("\0");
      if (entries.length !== batch.length) return false;
      const expected = new Map<string, { mode: string; oid: string }>();
      for (const entry of entries) {
        const tab = entry.indexOf("\t");
        const fields = entry.slice(0, tab).split(" ");
        const file = entry.slice(tab + 1);
        if (
          tab < 0 ||
          fields.length !== 3 ||
          !["100644", "100755"].includes(fields[0]!) ||
          fields[1] !== "blob" ||
          !/^[0-9a-f]{40}$/u.test(fields[2]!) ||
          !batch.includes(file)
        )
          return false;
        expected.set(file, { mode: fields[0]!, oid: fields[2]! });
      }
      if (expected.size !== batch.length) return false;
      for (const file of batch) {
        const resolved = path.resolve(directory, file),
          relative = path.relative(directory, resolved);
        if (
          !relative ||
          relative === ".." ||
          relative.startsWith(".." + path.sep) ||
          path.isAbsolute(relative)
        )
          return false;
        if (realpathSync(resolved) !== path.join(canonical, relative)) return false;
        const before = lstatSync(resolved);
        if (!before.isFile() || before.size > 16 * 1024 * 1024) return false;
        total += before.size;
        if (total > 128 * 1024 * 1024) return false;
        const blob = expected.get(file)!;
        if (
          mode.stdout.trim() === "true" &&
          Boolean(before.mode & 0o100) !== (blob.mode === "100755")
        )
          return false;
        const fd = openSync(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        try {
          const opened = fstatSync(fd);
          if (
            !opened.isFile() ||
            opened.ino !== before.ino ||
            opened.dev !== before.dev ||
            opened.size !== before.size
          )
            return false;
          const buffer = Buffer.allocUnsafe(before.size + 1);
          let bytes = 0,
            read = 0;
          while (
            bytes < buffer.length &&
            (read = readSync(fd, buffer, bytes, buffer.length - bytes, null)) > 0
          )
            bytes += read;
          if (bytes !== before.size) return false;
          const after = fstatSync(fd);
          if (
            after.size !== opened.size ||
            after.mtimeMs !== opened.mtimeMs ||
            after.ctimeMs !== opened.ctimeMs
          )
            return false;
          const oid = createHash("sha1")
            .update("blob " + bytes + "\0")
            .update(buffer.subarray(0, bytes))
            .digest("hex");
          if (oid !== blob.oid || realpathSync(resolved) !== path.join(canonical, relative))
            return false;
          observed.set(resolved, after);
        } finally {
          closeSync(fd);
        }
      }
    }
    for (const [resolved, seen] of observed) {
      const now = lstatSync(resolved);
      if (
        !now.isFile() ||
        now.ino !== seen.ino ||
        now.dev !== seen.dev ||
        now.size !== seen.size ||
        now.mtimeMs !== seen.mtimeMs ||
        now.ctimeMs !== seen.ctimeMs
      )
        return false;
    }
    const endHead = git(directory, ["rev-parse", "HEAD"]);
    const endStatus = git(directory, ["status", "--porcelain=v1", "--untracked-files=all", "-z"]);
    return (
      endHead.status === 0 &&
      endHead.stdout.trim() === head &&
      endStatus.status === 0 &&
      endStatus.stdout === status
    );
  } catch {
    return false;
  }
}

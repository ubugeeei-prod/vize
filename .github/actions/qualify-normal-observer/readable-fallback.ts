/** Readable prefixes are recovery evidence only; a fallback never repairs strict archive qualification. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export interface FallbackAttempt {
  path: string;
  operation: string;
  outcome: "started" | "retained" | "refused";
  bytes?: number;
  error?: string;
  entries?: number;
}
export interface FallbackFile {
  source: string;
  path: string;
  destination: string;
  bytes: number;
  sha256: string;
  complete: boolean;
  fsynced: boolean;
  sourceMetadataStable: boolean;
}
export interface ReadableFallback {
  schema: "vize.normal-readable-fallback.v1";
  base: string;
  destination: string;
  roots: string[];
  deadlineMs: number;
  startedAtMs: number;
  finishedAtMs: number;
  attempts: FallbackAttempt[];
  files: FallbackFile[];
  deadlineExhausted: boolean;
  complete: false;
  partial: true;
  qualification: false;
  originalRootsPreserved: true;
}
const inside = (root: string, file: string): boolean => {
  const relative = path.relative(root, file);
  return (
    relative === "" ||
    (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
  );
};
const errorText = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);
function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

/** Only supplied descendants of a physical base are read; fresh copies keep their original relative paths. */
export function retainReadableFallback(
  roots: string[],
  base: string,
  destination: string,
  deadlineMs: number,
): ReadableFallback {
  const result: ReadableFallback = {
    schema: "vize.normal-readable-fallback.v1",
    base,
    destination,
    roots: [...roots],
    deadlineMs,
    startedAtMs: Date.now(),
    finishedAtMs: 0,
    attempts: [],
    files: [],
    deadlineExhausted: false,
    complete: false,
    partial: true,
    qualification: false,
    originalRootsPreserved: true,
  };
  const attempt = (row: FallbackAttempt): void => {
    result.attempts.push(row);
  };
  const refused = (file: string, operation: string, error: unknown): void => {
    attempt({ path: file, operation, outcome: "refused", error: errorText(error) });
  };
  const available = (file: string): boolean => {
    if (Number.isSafeInteger(deadlineMs) && Date.now() < deadlineMs) return true;
    result.deadlineExhausted = true;
    refused(file, "deadline", "absolute readable-fallback deadline exhausted or invalid");
    return false;
  };
  const requireTime = (file: string): void => {
    requireValue(available(file), "no additional traversal or byte chunks after deadline");
  };
  const finish = (): ReadableFallback => {
    if (!Number.isSafeInteger(deadlineMs) || Date.now() >= deadlineMs) available(destination);
    result.finishedAtMs = Date.now();
    return result;
  };
  const physicalParents = (file: string): void => {
    requireValue(inside(base, file), "path must remain below the physical base");
    const parts = path.relative(base, path.dirname(file)).split(path.sep).filter(Boolean);
    let current = base;
    for (const part of parts) {
      current = path.join(current, part);
      requireTime(current);
      attempt({ path: current, operation: "parent", outcome: "started" });
      const stat = fs.lstatSync(current);
      requireValue(
        stat.isDirectory() && !stat.isSymbolicLink(),
        "never follow a source/destination parent symlink",
      );
    }
  };
  const directory = (file: string): void => {
    requireValue(
      inside(destination, file),
      "destination directory must remain in the fresh copy tree",
    );
    const parts = path.relative(destination, file).split(path.sep).filter(Boolean);
    let current = destination;
    for (const part of parts) {
      current = path.join(current, part);
      requireTime(current);
      physicalParents(current);
      try {
        const stat = fs.lstatSync(current);
        requireValue(
          stat.isDirectory() && !stat.isSymbolicLink(),
          "physical destination directory required",
        );
      } catch (error: unknown) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
        attempt({ path: current, operation: "mkdir", outcome: "started" });
        fs.mkdirSync(current, { mode: 0o700 });
      }
    }
  };
  const copyFile = (file: string, relative: string, before: fs.Stats): void => {
    const target = path.join(destination, relative),
      hash = createHash("sha256");
    let input: number | null = null,
      output: number | null = null,
      bytes = 0;
    let eof = false,
      synced = false,
      stable = false,
      closed = true;
    try {
      requireTime(file);
      physicalParents(file);
      attempt({ path: file, operation: "read-open", outcome: "started" });
      input = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      const opened = fs.fstatSync(input);
      requireValue(
        opened.isFile() && opened.dev === before.dev && opened.ino === before.ino,
        "source leaf changed before its no-follow open",
      );
      directory(path.dirname(target));
      requireTime(target);
      physicalParents(target);
      attempt({ path: target, operation: "wx-open", outcome: "started" });
      output = fs.openSync(target, "wx", 0o600);
      const buffer = Buffer.alloc(64 * 1024);
      while (true) {
        requireTime(file);
        attempt({ path: file, operation: "read", outcome: "started" });
        const read = fs.readSync(input, buffer, 0, buffer.length, null);
        attempt({ path: file, operation: "read", outcome: "retained", bytes: read });
        if (read === 0) {
          eof = true;
          break;
        }
        let offset = 0;
        while (offset < read) {
          requireTime(target);
          attempt({ path: target, operation: "write", outcome: "started" });
          const written = fs.writeSync(output, buffer, offset, read - offset);
          requireValue(written > 0, "destination made no write progress");
          hash.update(buffer.subarray(offset, offset + written));
          bytes += written;
          offset += written;
          attempt({ path: target, operation: "write", outcome: "retained", bytes: written });
        }
      }
      requireTime(file);
      const after = fs.fstatSync(input),
        current = fs.lstatSync(file);
      stable =
        after.dev === before.dev &&
        after.ino === before.ino &&
        after.size === before.size &&
        after.mtimeMs === before.mtimeMs &&
        after.ctimeMs === before.ctimeMs &&
        current.isFile() &&
        !current.isSymbolicLink() &&
        current.dev === before.dev &&
        current.ino === before.ino &&
        current.size === before.size &&
        current.mtimeMs === before.mtimeMs &&
        current.ctimeMs === before.ctimeMs;
      requireValue(stable && bytes === before.size, "source metadata changed during readable copy");
    } catch (error: unknown) {
      refused(file, "copy", error);
    } finally {
      // Deadline stops new byte chunks; already-open copies still receive fsync/close cleanup.
      if (output !== null) {
        try {
          fs.fsyncSync(output);
          synced = true;
          requireValue(
            fs.fstatSync(output).size === bytes,
            "retained output size differs from hashed written bytes",
          );
          attempt({ path: target, operation: "fsync", outcome: "retained", bytes });
        } catch (error: unknown) {
          synced = false;
          refused(target, "fsync", error);
        }
        try {
          fs.closeSync(output);
        } catch (error: unknown) {
          closed = false;
          refused(target, "close", error);
        }
      }
      if (input !== null)
        try {
          fs.closeSync(input);
        } catch (error: unknown) {
          closed = false;
          refused(file, "close", error);
        }
    }
    if (output !== null) {
      const complete = eof && synced && stable && closed && available(file);
      const row: FallbackFile = {
        source: file,
        path: relative,
        destination: target,
        bytes,
        sha256: hash.digest("hex"),
        complete,
        fsynced: synced,
        sourceMetadataStable: stable,
      };
      result.files.push(row);
      attempt({
        path: target,
        operation: "copy",
        outcome: complete ? "retained" : "refused",
        bytes,
      });
    }
  };
  const visit = (file: string, root: string): void => {
    attempt({ path: file, operation: "visit", outcome: "started" });
    try {
      requireTime(file);
      requireValue(inside(root, file), "never widen beyond a supplied root");
      physicalParents(file);
      const stat = fs.lstatSync(file),
        relative = path.relative(base, file);
      if (stat.isSymbolicLink()) {
        refused(file, "symlink", "symlink not followed or copied");
        return;
      }
      if (stat.isFile()) {
        copyFile(file, relative, stat);
        return;
      }
      requireValue(stat.isDirectory(), "unsupported physical readable-fallback member");
      directory(path.join(destination, relative));
      requireTime(file);
      attempt({ path: file, operation: "discover", outcome: "started" });
      const entries = fs.readdirSync(file).sort();
      attempt({ path: file, operation: "discover", outcome: "retained", entries: entries.length });
      for (const [index, entry] of entries.entries()) {
        if (!available(file)) {
          attempt({
            path: file,
            operation: "discover",
            outcome: "refused",
            entries: entries.length - index,
            error: "remaining discovered entries not visited after deadline",
          });
          break;
        }
        visit(path.join(file, entry), root);
      }
    } catch (error: unknown) {
      refused(file, "visit/discover", error);
    }
  };
  const valid: string[] = [];
  for (const root of roots) {
    try {
      requireValue(
        path.isAbsolute(root) && path.resolve(root) === root && root !== base && inside(base, root),
        "fixed root must be an exact descendant of base",
      );
      valid.push(root);
    } catch (error: unknown) {
      refused(root, "root", error);
    }
  }
  try {
    requireTime(destination);
    requireValue(
      path.isAbsolute(base) && path.resolve(base) === base && fs.realpathSync(base) === base,
      "physical absolute base required",
    );
    requireValue(fs.lstatSync(base).isDirectory(), "physical base directory required");
    requireValue(
      path.isAbsolute(destination) &&
        path.resolve(destination) === destination &&
        destination !== base &&
        inside(base, destination),
      "fresh destination must remain below base",
    );
    requireValue(
      valid.every((root) => !inside(root, destination) && !inside(destination, root)),
      "copy destination must be disjoint from every supplied source root",
    );
    physicalParents(destination);
    requireValue(!fs.existsSync(destination), "fresh readable-fallback destination required");
    fs.mkdirSync(destination, { mode: 0o700 });
  } catch (error: unknown) {
    refused(destination, "setup", error);
    for (const root of valid)
      refused(root, "root", "destination/setup unavailable; source not traversed");
    return finish();
  }
  for (const root of valid) {
    attempt({ path: root, operation: "root", outcome: "started" });
    visit(root, root);
  }
  return finish();
}

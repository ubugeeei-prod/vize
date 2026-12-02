import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EVIDENCE, save, sha } from "./common.ts";
import { lifetime } from "./deadline.ts";

const KEYS = ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR", "TMP", "TEMP"] as const;
const detail = (error: unknown) =>
  error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { name: typeof error, message: String(error) };
export async function ownedCache<T>(
  cwd: string,
  lane: string,
  run: () => Promise<T>,
  controls: { afterCopy?: (source: string, destination: string) => void } = {},
): Promise<T> {
  const physical = fs.realpathSync(cwd);
  const parent = fs.realpathSync(os.tmpdir());
  const relative = path.relative(physical, parent);
  assert.ok(
    relative !== "" &&
      (path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)),
    "physical cache parent outside source cwd",
  );
  const root = fs.mkdtempSync(path.join(parent, "vize-root-correctness-cache-"));
  const roots = {
    VIZE_CANON_CACHE_ROOT: path.join(root, "canon"),
    XDG_CACHE_HOME: path.join(root, "xdg"),
    TMPDIR: path.join(root, "tmp"),
    TMP: path.join(root, "tmp"),
    TEMP: path.join(root, "tmp"),
  };
  const prior = new Map(KEYS.map((key) => [key, process.env[key]]));
  const home = process.env.HOME;
  for (const directory of new Set(Object.values(roots))) {
    fs.mkdirSync(directory);
    assert.deepEqual(fs.readdirSync(directory), []);
  }
  const directory = path.join(EVIDENCE, "cache-owners", lane);
  save(path.join(directory, "before.json"), {
    physical,
    root,
    roots,
    emptyBefore: true,
    homePreserved: true,
    scope:
      "one LSP session including its unchanged launch version probe, or one original test process",
    performanceQualification: false,
  });
  for (const key of KEYS) process.env[key] = roots[key];
  let outcome: { ok: true; value: T } | { ok: false; error: unknown };
  try {
    assert.equal(process.env.HOME, home);
    outcome = { ok: true, value: await run() };
  } catch (error) {
    outcome = { ok: false, error };
  }
  const captureErrors: unknown[] = [];
  const cleanupErrors: unknown[] = [];
  let terminated: string | null = null;
  if (process.env.VIZE_ROOT_BUDGET_PATH) {
    const owner = lifetime();
    await owner.settled();
    terminated = owner.reason;
  }
  for (const key of KEYS) {
    const value = prior.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const files: Array<Record<string, unknown>> = [];
  function retain(current: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs
        .readdirSync(current, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name, "en"));
    } catch (error) {
      captureErrors.push(error);
      files.push({
        path: path.relative(root, current),
        state: "directory-unreadable",
        error: detail(error),
      });
      return;
    }
    for (const entry of entries) {
      const file = path.join(current, entry.name);
      const relative = path.relative(root, file);
      if (entry.isDirectory()) {
        retain(file);
        continue;
      }
      let bytes: Buffer | undefined;
      try {
        if (entry.isSymbolicLink()) {
          files.push({ path: relative, state: "symlink-recorded", symlink: fs.readlinkSync(file) });
          continue;
        }
        assert.ok(entry.isFile(), `unsupported cache member ${relative}`);
        const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        try {
          const before = fs.fstatSync(fd);
          assert.ok(before.isFile());
          bytes = fs.readFileSync(fd);
          const after = fs.fstatSync(fd);
          assert.equal(bytes.length, before.size);
          assert.equal(after.size, before.size);
          assert.equal(after.ino, before.ino);
          assert.equal(after.dev, before.dev);
          assert.equal(after.mtimeMs, before.mtimeMs);
          assert.equal(after.ctimeMs, before.ctimeMs);
        } finally {
          fs.closeSync(fd);
        }
        const destination = path.join(directory, "actual-files", relative);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, bytes);
        controls.afterCopy?.(file, destination);
        assert.equal(
          sha(fs.readFileSync(destination)),
          sha(bytes),
          "cache copy must verify before owner deletion",
        );
        files.push({
          path: relative,
          state: "copied-verified",
          bytes: bytes.length,
          sha256: sha(bytes),
        });
      } catch (error) {
        captureErrors.push(error);
        const row: Record<string, unknown> = {
          path: relative,
          state: "capture-failed",
          error: detail(error),
        };
        // A hierarchy/copy failure must not discard bytes already read. Keep a
        // flat verified quarantine copy while preserving the actual owner root.
        if (bytes)
          try {
            const digest = sha(bytes);
            const fallback = path.join(directory, "quarantine", `${files.length}-${digest}.bin`);
            fs.mkdirSync(path.dirname(fallback), { recursive: true });
            fs.writeFileSync(fallback, bytes);
            assert.equal(sha(fs.readFileSync(fallback)), digest);
            row.quarantine = path.relative(directory, fallback);
            row.sha256 = digest;
            row.bytes = bytes.length;
          } catch (fallbackError) {
            captureErrors.push(fallbackError);
            row.quarantineError = detail(fallbackError);
          }
        files.push(row);
      }
    }
  }
  retain(root);
  let completeReceipt = false;
  try {
    save(path.join(directory, "after.json"), {
      root,
      files,
      originalRunError: outcome.ok ? null : detail(outcome.error),
      captureErrors: captureErrors.map(detail),
      terminated,
    });
    completeReceipt = true;
  } catch (error) {
    captureErrors.push(error);
  }
  // Capture all members and persist a verified inventory first. Any run,
  // capture or termination failure keeps the real root for further recovery.
  const mayDelete =
    outcome.ok && captureErrors.length === 0 && completeReceipt && terminated === null;
  if (mayDelete)
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch (error) {
      cleanupErrors.push(error);
    }
  const terminal = {
    root,
    removed: !fs.existsSync(root),
    preserved: fs.existsSync(root),
    completeReceipt,
    originalRunError: outcome.ok ? null : detail(outcome.error),
    captureErrors: captureErrors.map(detail),
    cleanupErrors: cleanupErrors.map(detail),
    terminated,
    filesAttempted: files.length,
    files,
    homePreserved: process.env.HOME === home,
  };
  try {
    save(path.join(directory, "cleanup.json"), terminal);
  } catch (error) {
    cleanupErrors.push(error);
    try {
      save(path.join(EVIDENCE, `cache-recovery-${path.basename(root)}.json`), {
        ...terminal,
        cleanupErrors: cleanupErrors.map(detail),
        files,
      });
    } catch (secondary) {
      cleanupErrors.push(secondary);
    }
  }
  if (captureErrors.length || cleanupErrors.length || terminated !== null)
    throw new AggregateError(
      [
        ...(!outcome.ok ? [outcome.error] : []),
        ...captureErrors,
        ...cleanupErrors,
        ...(terminated !== null ? [new Error(terminated)] : []),
      ],
      "cache owner retained after incomplete outcome",
      { cause: outcome.ok ? undefined : outcome.error },
    );
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}

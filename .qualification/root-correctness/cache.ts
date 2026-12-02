import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EVIDENCE, save, sha } from "./common.ts";

const KEYS = ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR", "TMP", "TEMP"] as const;
export async function ownedCache<T>(cwd: string, lane: string, run: () => Promise<T>): Promise<T> {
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
  try {
    assert.equal(process.env.HOME, home);
    return await run();
  } finally {
    for (const key of KEYS) {
      const value = prior.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const files: Array<{ path: string; bytes: number; sha256?: string; symlink?: string }> = [];
    function retain(current: string): void {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const file = path.join(current, entry.name);
        const relative = path.relative(root, file);
        if (entry.isDirectory()) retain(file);
        else if (entry.isFile()) {
          const bytes = fs.readFileSync(file);
          const destination = path.join(directory, "actual-files", relative);
          fs.mkdirSync(path.dirname(destination), { recursive: true });
          fs.writeFileSync(destination, bytes);
          files.push({ path: relative, bytes: bytes.length, sha256: sha(bytes) });
        } else if (entry.isSymbolicLink())
          files.push({ path: relative, bytes: 0, symlink: fs.readlinkSync(file) });
        else files.push({ path: relative, bytes: fs.lstatSync(file).size });
      }
    }
    try {
      retain(root);
      save(path.join(directory, "after.json"), { root, files });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      save(path.join(directory, "cleanup.json"), {
        root,
        removed: !fs.existsSync(root),
        homePreserved: process.env.HOME === home,
      });
    }
  }
}

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import {
  recordedOriginal,
  recordedPath,
  roleFolderPath,
} from "../../../../.x/support/role-move-source.ts";

// The contract names every source as before the packages moved into folders
// named after their roles. The checkout is read at both places, and a source
// still as the move left it counts with its bytes from before the move.
export const withRoleFolders = (names) => [
  ...new Set(names.flatMap((name) => [name, roleFolderPath(name)])),
];
export function readCheckoutSource(repoRoot, revision, name) {
  const show = (file) =>
    execFileSync("git", ["show", `${revision}:${file}`], {
      cwd: repoRoot,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  let bytes;
  try {
    bytes = show(roleFolderPath(name));
  } catch {
    return { bytes: show(name), moved: false };
  }
  const original = recordedOriginal(name, () => bytes);
  if (original === null) return { bytes, moved: false };
  return {
    bytes: fs.readFileSync(new URL(`../../../../${original}`, import.meta.url)),
    moved: true,
  };
}
export function readCheckoutTree(repoRoot, revision, paths) {
  return readGitTree(repoRoot, revision, withRoleFolders(paths)).map((entry) => {
    const name = recordedPath(entry.path);
    if (name === entry.path) return entry;
    const { bytes, moved } = readCheckoutSource(repoRoot, revision, name);
    if (!moved) return { ...entry, path: name };
    const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes);
    return { ...entry, path: name, oid: blob.digest("hex") };
  });
}

export function readGitTree(repoRoot, revision, paths, recursive = true) {
  return execFileSync(
    "git",
    ["ls-tree", ...(recursive ? ["-r"] : []), "-z", revision, "--", ...paths],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  )
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf("\t");
      assert.ok(tab > 0);
      const [mode, type, oid] = line.slice(0, tab).split(" ");
      return { path: line.slice(tab + 1), mode, type, oid };
    });
}

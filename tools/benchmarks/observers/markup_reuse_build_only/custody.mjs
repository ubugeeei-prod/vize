import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
} from "node:fs";
import path from "node:path";
import { PIN, OWNER, ROLES, hash } from "./state.mjs";

export function git(root, args) {
  const r = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.ifError(r.error);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
export function bytesAt(root, relative) {
  assert.equal(realpathSync(root), root);
  const file = path.join(root, relative);
  assert(file.startsWith(root + path.sep));
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file);
  return readFileSync(file);
}
export function receipt(file) {
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file);
  const fd = openSync(file, "r"),
    buffer = Buffer.alloc(1024 * 1024),
    digest = createHash("sha256");
  let bytes = 0;
  try {
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      if (!n) break;
      digest.update(buffer.subarray(0, n));
      bytes += n;
    }
  } finally {
    closeSync(fd);
  }
  return { file, bytes, sha256: digest.digest("hex") };
}
export function sourceFiles(root, role) {
  const entries = git(root, ["ls-tree", "-r", "-z", "HEAD"]).split("\0").filter(Boolean);
  return entries
    .map((line) => {
      const match = line.match(/^(\d+) (blob|commit) ([a-f0-9]{40})\t(.+)$/su);
      assert(match, "known Git object type");
      return { mode: match[1], type: match[2], blob: match[3], file: match[4] };
    })
    .filter(
      ({ file }) =>
        file.endsWith(".rs") ||
        /(?:^|\/)Cargo\.(?:toml|lock)$/u.test(file) ||
        file.startsWith(".cargo/") ||
        (role === "driver" &&
          (file.startsWith(OWNER + "/") ||
            file.startsWith("tools/benchmarks/observers/markup_reuse/") ||
            [
              ".github/workflows/pr-performance-observation.yml",
              "tools/config/pkl/workflows/checks/pr-performance-observation.pkl",
              "tests/tooling/pr-performance-observation.test.ts",
            ].includes(file))),
    );
}
export function physicalFiles(root, files) {
  assert.equal(git(root, ["rev-parse", "--show-object-format"]).trim(), "sha1");
  return files.map((row) => {
    assert.equal(row.type, "blob");
    assert(["100644", "100755"].includes(row.mode), `ordinary source required: ${row.file}`);
    const bytes = bytesAt(root, row.file);
    const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    assert.equal(blob, row.blob, `physical source differs from immutable Git blob: ${row.file}`);
    return { ...row, bytes: bytes.length, sha256: hash(bytes) };
  });
}
export function requireIndex(root) {
  assert.equal(git(root, ["diff", "--cached", "--name-only"]), "", "no staged source changes");
  for (const row of git(root, ["ls-files", "-v", "-z"]).split("\0").filter(Boolean))
    assert.equal(row[0], "H");
}
function identity(root, pin, clean) {
  assert.equal(realpathSync(root), root);
  assert.equal(git(root, ["rev-parse", "HEAD"]).trim(), pin.sha);
  const tree = git(root, ["rev-parse", "HEAD^{tree}"]).trim();
  if (pin.tree) assert.equal(tree, pin.tree);
  requireIndex(root);
  if (clean) assert.equal(git(root, ["status", "--porcelain", "--untracked-files=normal"]), "");
  return { sha: pin.sha, tree };
}
export function sources(paths, driverSha) {
  const before = {};
  for (const role of ["driver", ...ROLES])
    before[role] = {
      ...identity(paths[role], role === "driver" ? { sha: driverSha } : PIN[role], true),
      files: physicalFiles(paths[role], sourceFiles(paths[role], role)),
    };
  git(paths.head, ["merge-base", "--is-ancestor", PIN.base.sha, PIN.head.sha]);
  for (const row of PIN.harness) {
    const bytes = bytesAt(paths.driver, row.file);
    assert.equal(bytes.length, row.bytes);
    assert.equal(hash(bytes), row.sha256);
  }
  return before;
}
export function overlay(paths, role) {
  const installed = [];
  for (const row of PIN.harness) {
    const file = path.join(paths[role], row.destination);
    assert(!existsSync(file), "never replace source examples");
    mkdirSync(path.dirname(file), { recursive: true });
    copyFileSync(path.join(paths.driver, row.file), file, 1);
    installed.push({ ...receipt(file), file: row.destination });
  }
  return installed;
}
export function requireSourceBindings(before, driverSha) {
  assert.equal(before.driver.sha, driverSha);
  for (const role of ROLES) {
    assert.equal(before[role].sha, PIN[role].sha);
    assert.equal(before[role].tree, PIN[role].tree);
  }
}
export function guardSources(paths, before, installed, driverSha) {
  requireSourceBindings(before, driverSha);
  for (const role of ["driver", ...ROLES]) {
    const pin = role === "driver" ? { sha: driverSha, tree: before.driver.tree } : PIN[role];
    assert.deepEqual(identity(paths[role], pin, role === "driver"), {
      sha: before[role].sha,
      tree: before[role].tree,
    });
    assert.deepEqual(physicalFiles(paths[role], before[role].files), before[role].files);
    if (role === "driver") continue;
    assert.equal(git(paths[role], ["diff", "--name-only"]), "");
    const expected = installed[role] ?? [];
    const actual = git(paths[role], ["ls-files", "--others", "--exclude-standard"])
      .trim()
      .split("\n")
      .filter(Boolean)
      .sort();
    assert.deepEqual(actual, expected.map((r) => r.file).sort());
    for (const row of expected)
      assert.deepEqual({ ...receipt(path.join(paths[role], row.file)), file: row.file }, row);
  }
}

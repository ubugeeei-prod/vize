import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { sha, plainFile } from "./common.mjs";

function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "buffer", timeout: 60_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}
function parentsArePhysical(root, relative) {
  const parts = relative.split("/");
  for (let i = 1; i < parts.length; i++) {
    const item = path.join(root, ...parts.slice(0, i));
    const type = fs.lstatSync(item);
    assert(type.isDirectory() && !type.isSymbolicLink(), "redirected tracked parent: " + item);
  }
}
const blob = (bytes) => createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
export function trackedReceipt(root, expectedSha, allowedNested = null) {
  assert.equal(fs.realpathSync(root), root);
  assert.equal(git(root, ["rev-parse", "--show-toplevel"]).toString().trim(), root);
  assert.equal(git(root, ["rev-parse", "HEAD"]).toString().trim(), expectedSha);
  const tree = git(root, ["rev-parse", "HEAD^{tree}"]).toString().trim();
  const entries = git(root, ["ls-tree", "-rz", "--full-tree", "HEAD"]).toString("utf8").split("\0").filter(Boolean);
  const rows = [];
  for (const line of entries) {
    const match = /^(\d{6}) (blob|commit) ([a-f0-9]{40})\t(.+)$/u.exec(line);
    assert(match);
    const [, mode, kind, expected, relative] = match;
    assert(!path.isAbsolute(relative) && !relative.split("/").includes(".."));
    const file = path.join(root, relative);
    parentsArePhysical(root, relative);
    if (kind === "commit") {
      if (!fs.existsSync(file)) {
        rows.push({ relative, mode, kind, expected, state: "unpopulated-gitlink" });
        continue;
      }
      const type = fs.lstatSync(file);
      assert(type.isDirectory() && !type.isSymbolicLink());
      if (!fs.existsSync(path.join(file, ".git"))) {
        assert.equal(fs.readdirSync(file).length, 0);
        rows.push({ relative, mode, kind, expected, state: "unpopulated-gitlink" });
        continue;
      }
      assert.equal(git(file, ["rev-parse", "HEAD"]).toString().trim(), expected);
      assert.equal(git(file, ["status", "--porcelain", "--untracked-files=all"]).length, 0);
      rows.push({ relative, mode, kind, expected, state: "populated-gitlink" });
      continue;
    }
    const type = fs.lstatSync(file);
    let bytes;
    if (mode === "120000") {
      assert(type.isSymbolicLink());
      bytes = fs.readlinkSync(file, { encoding: "buffer" });
    } else {
      assert(["100644", "100755"].includes(mode));
      assert(type.isFile() && !type.isSymbolicLink());
      assert.equal(Boolean(type.mode & 0o111), mode === "100755");
      bytes = fs.readFileSync(file);
    }
    assert.equal(blob(bytes), expected, "physical tracked bytes differ: " + relative);
    rows.push({ relative, mode, kind, expected, bytes: bytes.length, sha256: sha(bytes) });
  }
  const status = git(root, ["status", "--porcelain=v1", "--untracked-files=normal"]).toString("utf8");
  const permitted = allowedNested ? "?? " + allowedNested + "/\n" : "";
  assert(status === "" || (permitted && status === permitted), "unexpected source worktree state");
  return { source: expectedSha, tree, root, entries: rows.length, physical: sha(Buffer.from(JSON.stringify(rows))), status };
}
export function imageReceipt(file) {
  assert.equal(fs.realpathSync(file), file);
  const type = fs.lstatSync(file);
  assert(type.isFile() && !type.isSymbolicLink());
  const bytes = fs.readFileSync(file);
  return { path: file, bytes: bytes.length, sha256: sha(bytes), executable: Boolean(type.mode & 0o111) };
}
export function directoryReceipt(root) {
  assert.equal(fs.realpathSync(root), root);
  const entries = [];
  function visit(relative) {
    for (const name of fs.readdirSync(path.join(root, relative)).sort()) {
      const item = path.join(relative, name);
      const file = path.join(root, item);
      const type = fs.lstatSync(file);
      if (type.isDirectory() && !type.isSymbolicLink()) visit(item);
      else if (type.isSymbolicLink()) {
        const target = fs.readlinkSync(file);
        const resolved = fs.realpathSync(file);
        assert(resolved === root || resolved.startsWith(root + path.sep), "dependency link escapes common graph");
        entries.push({ path: item, kind: "link", target });
      } else {
        assert(type.isFile(), "unsupported dependency entry");
        const bytes = plainFile(root, item);
        entries.push({ path: item, kind: "file", bytes: bytes.length, sha256: sha(bytes) });
      }
    }
  }
  visit("");
  return { root, entries, sha256: sha(Buffer.from(JSON.stringify(entries))) };
}
export function allFinally(checks) {
  const rows = [];
  for (const [name, check] of checks) {
    try { rows.push({ name, state: "verified", receipt: check() }); }
    catch (error) { rows.push({ name, state: "failed", error: String(error.stack ?? error) }); }
  }
  return rows;
}
export function workspaceChecks(root, expected = []) {
  return expected.map((row) => ["workspace-" + row.relative, () =>
    assert.equal(sha(plainFile(root, row.relative)), row.sha256)]);
}

/** Explicit full materialization plus byte proof; never runs Cargo or product code. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const target = "/tmp/vize-project-model-20261203";
const evidence = "/tmp/vize-project-discovery-safe-evidence/owned-source-compaction-6a-2";
function object(v: unknown): asserts v is Record<string, unknown> { assert(v !== null && typeof v === "object" && !Array.isArray(v)); }
function physicalTree(directory: string): unknown[] { return fs.readdirSync(directory).sort().map((name) => { const file = path.join(directory, name), stat = fs.lstatSync(file); if (stat.isDirectory()) return { path: name, kind: "directory", entries: physicalTree(file) }; assert(stat.isFile() || stat.isSymbolicLink()); const bytes = stat.isSymbolicLink() ? fs.readlinkSync(file, { encoding: "buffer" }) : fs.readFileSync(file); return { path: name, kind: stat.isSymbolicLink() ? "symlink" : "file", mode: stat.mode, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }; }); }
const original: unknown = JSON.parse(fs.readFileSync(path.join(evidence, "before.json"), "utf8"));
object(original); assert.equal(original.target, target); assert(Array.isArray(original.rows) && Array.isArray(original.gitlinks));
const git = (...args: string[]) => execFileSync("git", ["-C", target, ...args], { maxBuffer: 8 * 1024 * 1024 });
assert.equal(git("rev-parse", "HEAD").toString().trim(), original.head);
assert.equal(git("rev-parse", "HEAD^{tree}").toString().trim(), original.tree);
assert.equal(git("status", "--porcelain=v1", "--untracked-files=all").length, 0);
git("sparse-checkout", "disable");
for (const row of original.rows) {
  object(row); assert(typeof row.path === "string");
  const file = path.join(target, row.path), stat = fs.lstatSync(file);
  assert.equal(stat.isSymbolicLink(), row.mode === "120000");
  const bytes = stat.isSymbolicLink() ? fs.readlinkSync(file, { encoding: "buffer" }) : fs.readFileSync(file);
  assert.equal(bytes.length, row.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), row.sha256);
  if (!stat.isSymbolicLink()) assert.equal(Boolean(stat.mode & 0o111), row.mode === "100755");
}
for (const link of original.gitlinks) { object(link); assert(typeof link.path === "string"); const directory = path.join(target, link.path); if (!fs.existsSync(directory)) { assert.deepEqual(link.physical, []); fs.mkdirSync(directory, { recursive: true }); } assert.deepEqual(physicalTree(directory), link.physical); }
assert.equal(git("status", "--porcelain=v1", "--untracked-files=all").length, 0);
fs.writeFileSync(path.join(evidence, "metadata-readiness.json"), JSON.stringify({ metadataReady: true, fullOriginalByteProofCompleted: true, originalFiles: original.rows.length, source: original.head, tree: original.tree, productExecution: false, cargoMetadata: false }, null, 2) + "\n");
console.log(JSON.stringify({ restored: original.rows.length, metadataReady: true, productExecution: false }));

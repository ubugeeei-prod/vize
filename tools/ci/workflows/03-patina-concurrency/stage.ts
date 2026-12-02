// Keep measurement tooling outside the exact authored-source checkout.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.cwd();
const folder = "tools/ci/workflows/03-patina-concurrency";
const home = path.dirname(fileURLToPath(import.meta.url));
assert.equal(home, path.join(root, folder));
const target = process.argv[2]!;
assert.ok(path.isAbsolute(target) && !fs.existsSync(target));
fs.mkdirSync(target);
for (const file of [
  "package.json",
  folder,
  "npm/native/scripts",
  "npm/native/package.json",
  "npm/ui/scripts/source-quality/lint-sfc.ts",
  "npm/ui/scripts/source-quality/lint-sfc.test.ts",
]) {
  fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
  fs.cpSync(path.join(root, file), path.join(target, file), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
}
const files: { file: string; sha256: string; bytes: number }[] = [];
function walk(directory: string) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(filename);
    else {
      assert.ok(entry.isFile(), "stage only regular files");
      const bytes = fs.readFileSync(filename);
      files.push({
        file: path.relative(target, filename),
        sha256: createHash("sha256").update(bytes).digest("hex"),
        bytes: bytes.length,
      });
    }
  }
}
walk(target);
files.sort((a, b) => a.file.localeCompare(b.file));
const manifest = {
  schema: "vize.patina.tools.v1",
  orchestrationSource: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  orchestrationTree: execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim(),
  orchestrationDiff: createHash("sha256")
    .update(execFileSync("git", ["diff", "--binary", "HEAD"]))
    .digest("hex"),
  files,
};
fs.writeFileSync(
  path.join(target, folder, "tool-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  { flag: "wx" },
);
console.log(JSON.stringify(manifest));

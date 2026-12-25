// Reproduce the source-only import of an Oxc formatter crate from exact official Git objects.
// Usage: node tools/support/dependencies/upstream-oxc-formatter.ts OXC_CLONE [CRATE]
// CRATE is `oxc_formatter` (default) or `oxc_formatter_core`.
import { spawnSync } from "node:child_process";
import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";

const revision = "fc702c1fa9f0412d06ec6908b58cd395b826cf7f";
const source = process.argv[2];
if (!source) throw new Error("Supply the verified OXC source clone");
const crate = process.argv[3] ?? "oxc_formatter";
if (crate !== "oxc_formatter" && crate !== "oxc_formatter_core")
  throw new Error(`Unsupported Oxc formatter crate: ${crate}`);
const target = path.resolve(`upstream/forks/${crate}`);
if (existsSync(target)) throw new Error("Refusing to overwrite existing vendor source");
function git(...args: string[]): Buffer {
  const result = spawnSync("git", ["-C", source, ...args], { maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result.stdout;
}
const entries = git(
  "ls-tree",
  "-rz",
  revision,
  "--",
  `crates/${crate}/src`,
  `crates/${crate}/Cargo.toml`,
  "LICENSE",
)
  .toString()
  .split("\0")
  .filter(Boolean);
let bytes = 0;
for (const entry of entries) {
  const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
  if (!match) throw new Error(`Unsupported source object: ${entry}`);
  const [, , oid, upstreamPath] = match;
  const relative =
    upstreamPath === "LICENSE" ? "LICENSE" : upstreamPath.slice(`crates/${crate}/`.length);
  const file = path.join(target, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  const content = git("cat-file", "blob", oid);
  writeFileSync(file, content);
  bytes += content.length;
}
console.log(`Copied ${entries.length} official blobs (${bytes} bytes) from ${revision}`);

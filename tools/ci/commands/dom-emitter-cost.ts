// Private investigation only. Original benchmark inputs/windows are not edited.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const output = path.resolve("target/differential/dom-emitter-cost");
fs.mkdirSync(output, { recursive: true });
const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const run = (program: string, args: string[]) => {
  const result = spawnSync(program, args, { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
const save = (name: string, data: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(data, null, 2) + "\n");
const original = "134ac677fcea64a12a40a26cb1c4a19df18b8c7e";
assert.equal(
  hash("davinci/vize_l1_to_l2/benches/davinci_storage.rs"),
  "236dbd43edab5841064abdae95dda97d7123b84addfcab207625ab0d9b810a50",
);
assert.equal(
  hash("crates/vize_patina/benches/davinci_markup.rs"),
  "6de42fc9028151ff90f6d7ca462f9cbf3fce24ccab16c8ea4a8a3c1f728a8d1d",
);
const inputs = [
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  ".cargo/config.toml",
  "davinci/vize_l1_to_l2/benches/davinci_storage.rs",
  "crates/vize_patina/benches/davinci_markup.rs",
  "davinci/vize_l4/src/targets/dom/artifact/buf.rs",
  "davinci/vize_l4/src/targets/dom/artifact/buf/helper_order.rs",
  "davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs",
  "davinci/vize_l4/src/targets/dom/artifact/js_comment.rs",
];
save("source.json", {
  schema: "vize.dom-emitter-cost-source",
  version: 1,
  source: run("git", ["rev-parse", "HEAD"]).trim(),
  tree: run("git", ["rev-parse", "HEAD^{tree}"]).trim(),
  original,
  files: Object.fromEntries(inputs.map((file) => [file, hash(file)])),
  rustc: run("rustc", ["--version", "--verbose"]),
  cargo: run("cargo", ["--version"]),
  platform: process.platform,
  arch: process.arch,
  environment: Object.fromEntries(
    ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "SOURCE_DATE_EPOCH"].map((name) => [
      name,
      process.env[name] ?? null,
    ]),
  ),
});
// Snapshot existing executables before asking Cargo for the selected artifact.
const binaries = new Map<string, string>();
const walk = (directory: string) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (
      entry.isFile() &&
      /^davinci_storage-[a-f0-9]+$/u.test(entry.name) &&
      fs.statSync(file).mode & 0o111
    )
      binaries.set(fs.realpathSync(file), hash(file));
  }
};
walk("target/release");
assert(binaries.size > 0, "original allocation benchmark executable required");
const fd = fs.openSync(path.join(output, "functional.log"), "w");
const args = ["test", "--locked", "--profile", "ci", "-p", "vize_l4", "-p", "vize_l1_to_l2"];
const result = spawnSync("cargo", args, { stdio: ["ignore", fd, fd] });
fs.closeSync(fd);
save("functional.json", {
  command: ["cargo", ...args],
  status: result.status,
  signal: result.signal,
  error: result.error?.message ?? null,
});
const records = run("cargo", [
  "bench",
  "--locked",
  "-p",
  "vize_l1_to_l2",
  "--bench",
  "davinci_storage",
  "--no-run",
  "--message-format=json",
])
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const artifacts = records.filter(
  (row) =>
    row.reason === "compiler-artifact" && row.target.name === "davinci_storage" && row.executable,
);
assert.equal(artifacts.length, 1);
const executable = fs.realpathSync(artifacts[0].executable);
assert.equal(
  hash(executable),
  binaries.get(executable),
  "metadata lookup replaced the original measured ELF",
);
const nm = run("nm", ["--defined-only", "-S", "-C", executable]);
const symbols = nm.split("\n").flatMap((line) => {
  const m = /^([0-9a-f]+) ([0-9a-f]+) ([tT]) (.+)$/u.exec(line);
  return m && m[4]!.includes("vize_l4::targets::dom::artifact::")
    ? [{ address: parseInt(m[1]!, 16), size: parseInt(m[2]!, 16), name: m[4]! }]
    : [];
});
assert(symbols.length > 0, "actual emitter symbols required");
const frames = run("readelf", ["--debug-dump=frames-interp", executable])
  .split(/(?=^[0-9a-f]+ .*\b(?:FDE|CIE)\b)/mu)
  .filter((block) => {
    const range = /\bFDE\b.*pc=([0-9a-f]+)\.\.([0-9a-f]+)/u.exec(block);
    return (
      range &&
      symbols.some(
        (symbol) =>
          symbol.address >= parseInt(range[1]!, 16) && symbol.address < parseInt(range[2]!, 16),
      )
    );
  });
assert(frames.length > 0, "actual emitter unwind frames required");
fs.writeFileSync(path.join(output, "emitter-frames.txt"), frames.join("\n"));
const selected = new Set(symbols.map((symbol) => symbol.address));
let remaining = 0;
const prologues = run("objdump", ["-d", "-C", executable])
  .split("\n")
  .filter((line) => {
    const label = /^([0-9a-f]+) <.*>:/u.exec(line);
    if (label) remaining = selected.has(parseInt(label[1]!, 16)) ? 32 : 0;
    if (remaining > 0) {
      remaining -= 1;
      return true;
    }
    return false;
  });
fs.writeFileSync(path.join(output, "emitter-prologues.txt"), prologues.join("\n") + "\n");
assert.equal(hash(executable), binaries.get(executable));
save("layout.json", {
  executable,
  sha256: hash(executable),
  originalMeasuredElfUnchanged: true,
  symbols,
  frameBlocks: frames.length,
  versions: Object.fromEntries(
    ["nm", "readelf", "objdump"].map((tool) => [tool, run(tool, ["--version"]).split("\n")[0]]),
  ),
  scope:
    "Actual optimized allocation-benchmark ELF. Raw unwind rules and prologues retained; no automatic CFA or stack-neutrality verdict.",
});
assert.ifError(result.error);
assert.equal(result.status, 0, "original package test suite failed; retain functional.log");
console.log(
  JSON.stringify({
    executable,
    symbols: symbols.length,
    frameBlocks: frames.length,
    originalPackagesPassed: true,
  }),
);

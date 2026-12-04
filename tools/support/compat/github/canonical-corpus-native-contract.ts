import assert from "node:assert/strict";

export function collectorHarness(bytes: Uint8Array): { body: string; harness: Buffer } {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const bodies = source.match(
    /pub fn collect_vue_files\(root: &Path, out: &mut Vec<PathBuf>\) \{[\s\S]*?\n\}\n/g,
  );
  assert.equal(bodies?.length, 1, "Missing unique original Rust collector body");
  const body = bodies[0];
  const names = ["fail_corpus_io", "corpus_entry_path", "collect_vue_edges"];
  const helpers = names.flatMap((name) => {
    const matches = source.match(new RegExp(`^fn ${name}\\([\\s\\S]*?\\n\\}\\n`, "gm")) ?? [];
    assert(matches.length <= 1, `Missing unique original Rust helper ${name}`);
    return matches;
  });
  const program = [...helpers, body].join("\n");
  for (const name of names)
    assert(
      !new RegExp(`\\b${name}\\(`).test(program) ||
        helpers.some((helper) => helper.startsWith(`fn ${name}(`)),
      `Missing unique original Rust helper ${name}`,
    );
  const prefix = helpers.length ? `${helpers.join("\n")}\n` : "";
  const harness = `use std::{fs, io::{self, Write}, path::{Path, PathBuf}};\n${prefix}${body}\nfn main() {
    let root = std::env::args_os().nth(1).expect("corpus root");
    let root = Path::new(&root);
    let mut files = Vec::new();
    collect_vue_files(root, &mut files);
    let mut output = io::stdout().lock();
    for file in files {
        let path = file.strip_prefix(root).unwrap().to_str().expect("UTF8 corpus path");
        output.write_all(path.as_bytes()).unwrap();
        output.write_all(&[0]).unwrap();
    }
}\n`;
  return { body, harness: Buffer.from(harness) };
}

export function parseNativeVector(vector: Uint8Array): string[] {
  assert(vector.length > 0 && vector.at(-1) === 0, "Incomplete original Rust path vector");
  const paths = new TextDecoder("utf-8", { fatal: true }).decode(vector).slice(0, -1).split("\0");
  assert(
    paths.every(
      (path) =>
        path &&
        !path.startsWith("/") &&
        !path.split("/").some((part) => ["", ".", ".."].includes(part)),
    ),
    "Foreign native corpus path",
  );
  assert.equal(new Set(paths).size, paths.length, "Duplicate original Rust logical path");
  return paths;
}

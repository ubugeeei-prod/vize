import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { PIN, hash, ELF, INPUT, requireBytes } from "./contract.mjs";
export const ROOT = "crates/vize_patina/src/linter/tests/relief_parity/template_key";
export const HEAD_FILES = Object.freeze([
  "Cargo.toml",
  "Cargo.lock",
  ".cargo/config.toml",
  "crates/vize_patina/Cargo.toml",
  "crates/vize_patina/src/rules/vue/no_template_key.rs",
  "crates/vize_patina/src/markup/element/queries.rs",
  "crates/vize_patina/src/markup/lint_headers.rs",
  "crates/vize_patina/src/markup/batch.rs",
  "crates/vize_patina/src/markup/rule.rs",
  "crates/vize_patina/src/markup/l2.rs",
  "crates/vize_patina/src/markup/l2/headers.rs",
  "crates/vize_patina/src/markup/l2/surface.rs",
  "crates/vize_patina/src/context/callback_order.rs",
  "crates/vize_patina/src/linter/engine/template.rs",
  "crates/vize_patina/src/linter/engine/sfc/facade.rs",
  `${ROOT}.rs`,
]);
export const HARNESS_FILES = Object.freeze([
  `${ROOT}/profile.rs`,
  `${ROOT}/profile/traffic.rs`,
  `${ROOT}/profile/normal.rs`,
]);
export const DRIVER_FILES = Object.freeze([
  ".github/workflows/pr-performance-observation.yml",
  "tools/config/pkl/workflows/checks/pr-performance-observation.pkl",
  "tools/benchmarks/scripts/template-key-owned-profile-contract.mjs",
  ...HARNESS_FILES,
  ...[
    "bindings.json",
    "contract.mjs",
    "commands.mjs",
    "custody.mjs",
    "extract.py",
    "run.mjs",
    "contract.test.mjs",
    "file-only.test.mjs",
    "PROTOCOL.md",
  ].map((file) => `tools/benchmarks/observers/template_key_counters/${file}`),
]);
export function bytesAt(root, file) {
  assert.equal(realpathSync(root), root);
  const target = path.join(root, file);
  assert(target.startsWith(`${root}/`));
  assert(lstatSync(target).isFile() && !lstatSync(target).isSymbolicLink());
  assert.equal(realpathSync(target), target, "redirected physical file");
  return readFileSync(target);
}
function git(root, args) {
  const r = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
export function physical(root, file) {
  const bytes = bytesAt(root, file),
    blob = git(root, ["rev-parse", `HEAD:${file}`]).trim();
  assert.equal(git(root, ["hash-object", "--no-filters", path.join(root, file)]).trim(), blob);
  return { file, blob, bytes: bytes.length, sha256: hash(bytes) };
}
export function identity(root, sha, tree) {
  assert.match(sha, /^[a-f0-9]{40}$/u);
  assert.equal(realpathSync(root), root);
  assert.equal(git(root, ["rev-parse", "HEAD"]).trim(), sha);
  const observed = git(root, ["rev-parse", "HEAD^{tree}"]).trim();
  if (tree) assert.equal(observed, tree);
  assert.equal(git(root, ["status", "--porcelain", "--untracked-files=normal"]), "");
  return { commit: sha, tree: observed };
}
export function hook(root) {
  const source = bytesAt(root, "crates/vize_patina/src/rules/vue/no_template_key.rs").toString(
      "utf8",
    ),
    start = source.indexOf("    fn enter_element<'a>(&self, ctx: &mut LintContext"),
    end = source.indexOf("\n    }\n}", start);
  assert(start >= 0 && end > start);
  return source.slice(start, end + 6);
}
export function sources(paths, driverSha) {
  const result = {};
  for (const [role, pin, files] of [
    ["driver", { sha: driverSha }, DRIVER_FILES],
    ["head", PIN.source, HEAD_FILES],
    ["base", PIN.base, ["crates/vize_patina/src/rules/vue/no_template_key.rs"]],
    [
      "producer",
      PIN.producer,
      [
        ...HARNESS_FILES,
        "tools/benchmarks/scripts/template-key-owned-profile.mjs",
        "tools/benchmarks/scripts/template-key-owned-profile-contract.mjs",
      ],
    ],
  ])
    result[role] = {
      ...identity(paths[role], pin.sha, pin.tree),
      files: files.map((file) => physical(paths[role], file)),
    };
  assert.equal(hook(paths.head), hook(paths.base));
  assert.equal(hash(hook(paths.head)), PIN.hook_sha256);
  return result;
}
export function bindProducer(manifest, custody, paths) {
  for (const row of manifest.source_files) {
    const actual = custody.head.files.find((file) => file.file === row.file);
    assert(actual);
    for (const key of ["file", "blob", "sha256"]) assert.equal(actual[key], row[key]);
  }
  assert.deepEqual(
    manifest.harness,
    custody.producer.files
      .filter((row) => HARNESS_FILES.includes(row.file))
      .map(({ bytes, ...row }) => row),
  );
  assert.deepEqual(manifest.overlay.harness, manifest.harness);
  assert.equal(manifest.overlay.owner, `${ROOT}.rs`);
  assert.equal(manifest.overlay.footer, "\n#[cfg(test)]\nmod profile;\n");
  const original = bytesAt(paths.head, `${ROOT}.rs`);
  assert.equal(hash(original), manifest.overlay.original_sha256);
  assert.equal(
    hash(Buffer.concat([original, Buffer.from(manifest.overlay.footer)])),
    manifest.overlay.overlaid_sha256,
  );
}
export function artifactBindings(root) {
  const result = {};
  for (const file of Object.keys(PIN.entries)) {
    const bytes = bytesAt(root, file);
    requireBytes(file, bytes);
    result[file] = { bytes: bytes.length, sha256: hash(bytes) };
  }
  const elf = bytesAt(root, ELF);
  assert.deepEqual([...elf.subarray(0, 6)], [127, 69, 76, 70, 2, 1]);
  assert.equal(elf.readUInt16LE(18), 62);
  return result;
}
export function runtimeBindings(root) {
  return Object.fromEntries(
    [
      ELF,
      INPUT,
      "normal/single-template-2048.original.packet",
      "normal/single-template-2048.selected.packet",
    ].map((file) => {
      const bytes = bytesAt(root, file);
      requireBytes(file, bytes);
      return [file, { bytes: bytes.length, sha256: hash(bytes) }];
    }),
  );
}

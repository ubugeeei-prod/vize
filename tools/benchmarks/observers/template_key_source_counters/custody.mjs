import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { PIN, ROOT, OWNER, PROFILE_FOOTER, CAPTURE_FOOTER, HASH } from "./state.mjs";
export const HARNESS = Object.freeze([
  `${ROOT}/profile.rs`,
  `${ROOT}/profile/traffic.rs`,
  `${ROOT}/profile/normal.rs`,
]);
export const HEAD_FILES = Object.freeze([
  "Cargo.toml",
  "Cargo.lock",
  ".cargo/config.toml",
  "crates/vize_patina/Cargo.toml",
  "crates/vize_patina/src/rules/vue/no_template_key.rs",
  "crates/vize_patina/src/markup/element/queries.rs",
  "crates/vize_patina/src/markup/lint_headers.rs",
  "crates/vize_patina/src/markup/lint_headers/template_key_tests.rs",
  "crates/vize_patina/src/markup/batch.rs",
  "crates/vize_patina/src/markup/rule.rs",
  "crates/vize_patina/src/markup/l2.rs",
  "crates/vize_patina/src/markup/l2/headers.rs",
  "crates/vize_patina/src/markup/l2/surface.rs",
  "crates/vize_patina/src/markup/l2/surface_index.rs",
  "crates/vize_patina/src/markup/l2/surface_index/header_tests.rs",
  "crates/vize_patina/src/markup/lint_headers/shared_tests.rs",
  "crates/vize_patina/src/markup/batch/tests.rs",
  "crates/vize_patina/src/markup/batch/tests/ordered_headers.rs",
  "crates/vize_patina/src/markup/rule/tests.rs",
  "crates/vize_patina/src/context/template_directives.rs",
  "crates/vize_patina/src/linter/engine/sfc/facade/tests.rs",
  "crates/vize_patina/src/linter/engine/sfc/facade/tests/ordered_headers.rs",
  "crates/vize_patina/src/context/callback_order.rs",
  "crates/vize_patina/src/linter/engine/template.rs",
  "crates/vize_patina/src/linter/engine/sfc/facade.rs",
  OWNER,
]);
export const DRIVER_FILES = Object.freeze([
  ".github/workflows/pr-performance-observation.yml",
  "tools/config/pkl/workflows/checks/pr-performance-observation.pkl",
  "tests/tooling/pr-performance-observation.test.ts",
  "tools/benchmarks/scripts/template-key-owned-profile-contract.mjs",
  "tools/benchmarks/observers/template_key_counters/contract.mjs",
  "tools/benchmarks/observers/template_key_counters/bindings.json",
  ...HARNESS,
  ...[
    "bootstrap.mjs",
    "bindings.json",
    "state.mjs",
    "commands.mjs",
    "custody.mjs",
    "build.mjs",
    "run.mjs",
    "graphs.mjs",
    "contract.test.mjs",
    "graph-contract.test.mjs",
    "capture.rs",
    "capture-bindings.json",
    "capture-contract.mjs",
    "capture-contract.test.mjs",
    "PROTOCOL.txt",
  ].map((name) => `tools/benchmarks/observers/template_key_source_counters/${name}`),
]);
export function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
export function bytesAt(root, file) {
  assert.equal(realpathSync(root), root);
  const full = path.join(root, file);
  assert(full.startsWith(root + path.sep));
  assert(lstatSync(full).isFile() && !lstatSync(full).isSymbolicLink());
  assert.equal(realpathSync(full), full);
  return readFileSync(full);
}
export function receipt(file) {
  const descriptor = openSync(file, "r"),
    chunk = Buffer.alloc(1024 * 1024);
  const digest = createHash("sha256");
  let bytes = 0;
  try {
    for (;;) {
      const count = readSync(descriptor, chunk, 0, chunk.length, null);
      if (count === 0) break;
      digest.update(chunk.subarray(0, count));
      bytes += count;
    }
  } finally {
    closeSync(descriptor);
  }
  return { file, bytes, sha256: digest.digest("hex") };
}
export function physical(root, file) {
  const bytes = bytesAt(root, file),
    blob = git(root, ["rev-parse", `HEAD:${file}`]).trim();
  assert.equal(git(root, ["hash-object", "--no-filters", path.join(root, file)]).trim(), blob);
  return { file, blob, bytes: bytes.length, sha256: HASH(bytes) };
}
export function requireCleanIndex(root) {
  assert.equal(
    git(root, ["diff", "--cached", "--name-only"]),
    "",
    "no staged source outside declared observer overlay",
  );
}
function identity(root, sha, tree, clean = true) {
  assert.equal(realpathSync(root), root);
  assert.match(sha, /^[a-f0-9]{40}$/u);
  assert.equal(git(root, ["rev-parse", "HEAD"]).trim(), sha);
  const actual = git(root, ["rev-parse", "HEAD^{tree}"]).trim();
  if (tree) assert.equal(actual, tree);
  requireCleanIndex(root);
  // Git status cannot conceal mutations with assume-unchanged/skip-worktree flags.
  for (const entry of git(root, ["ls-files", "-v", "-z"]).split("\0").filter(Boolean))
    assert.equal(entry[0], "H");
  if (clean) assert.equal(git(root, ["status", "--porcelain", "--untracked-files=normal"]), "");
  return { commit: sha, tree: actual };
}
export function hook(root) {
  const text = bytesAt(root, "crates/vize_patina/src/rules/vue/no_template_key.rs").toString(
    "utf8",
  );
  const start = text.indexOf("    fn enter_element<'a>(&self, ctx: &mut LintContext"),
    end = text.indexOf("\n    }\n}", start);
  assert(start >= 0 && end > start);
  return text.slice(start, end + 6);
}
export function sources(paths, driverSha) {
  const result = {};
  for (const [role, pin, files] of [
    ["driver", { sha: driverSha }, DRIVER_FILES],
    ["head", PIN.source, HEAD_FILES],
    ["base", PIN.base, ["crates/vize_patina/src/rules/vue/no_template_key.rs"]],
  ])
    result[role] = {
      ...identity(paths[role], pin.sha, pin.tree),
      files: files.map((file) => physical(paths[role], file)),
    };
  for (const row of result.driver.files.filter((row) => HARNESS.includes(row.file))) {
    assert.equal(row.bytes, PIN.frozen_harness[row.file].bytes);
    assert.equal(row.sha256, PIN.frozen_harness[row.file].sha256);
  }
  assert.equal(hook(paths.head), hook(paths.base));
  assert.equal(HASH(hook(paths.head)), PIN.hook_sha256);
  return result;
}
export function installOverlay(paths, before) {
  const owner = bytesAt(paths.head, OWNER);
  assert(!owner.toString("utf8").includes("mod profile;"));
  const files = {};
  files[OWNER] = Buffer.concat([owner, Buffer.from(PROFILE_FOOTER)]);
  files[`${ROOT}/profile.rs`] = Buffer.concat([
    bytesAt(paths.driver, `${ROOT}/profile.rs`),
    Buffer.from(CAPTURE_FOOTER),
  ]);
  files[`${ROOT}/profile/normal.rs`] = bytesAt(paths.driver, `${ROOT}/profile/normal.rs`);
  assert.equal(HASH(files[`${ROOT}/profile/normal.rs`]), PIN.normal_adapter_sha256);
  files[`${ROOT}/profile/traffic.rs`] = files[`${ROOT}/profile/normal.rs`];
  files[`${ROOT}/profile/capture.rs`] = bytesAt(
    paths.driver,
    "tools/benchmarks/observers/template_key_source_counters/capture.rs",
  );
  for (const [file, bytes] of Object.entries(files)) {
    const full = path.join(paths.head, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, bytes, { flag: file === OWNER ? "w" : "wx" });
  }
  const overlay = {
    owner: OWNER,
    owner_original_sha256: HASH(owner),
    profile_footer: PROFILE_FOOTER,
    frozen_profile_sha256: HASH(bytesAt(paths.driver, `${ROOT}/profile.rs`)),
    capture_footer: CAPTURE_FOOTER,
    observer_only_added_test: "profile::capture::complete_positive_packets",
    files: Object.entries(files).map(([file, bytes]) => ({
      file,
      bytes: bytes.length,
      sha256: HASH(bytes),
    })),
  };
  assertOverlay(paths, before, overlay);
  return overlay;
}
export function assertOverlay(paths, before, overlay) {
  for (const role of ["driver", "base"]) {
    assert.deepEqual(identity(paths[role], before[role].commit, before[role].tree), {
      commit: before[role].commit,
      tree: before[role].tree,
    });
    assert.deepEqual(
      before[role].files.map((row) => physical(paths[role], row.file)),
      before[role].files,
    );
  }
  assert.deepEqual(identity(paths.head, PIN.source.sha, PIN.source.tree, false), {
    commit: PIN.source.sha,
    tree: PIN.source.tree,
  });
  assert.deepEqual(git(paths.head, ["diff", "--name-only"]).trim().split("\n"), [OWNER]);
  assert.deepEqual(
    git(paths.head, ["ls-files", "--others", "--exclude-standard"]).trim().split("\n").sort(),
    overlay.files
      .filter((row) => row.file !== OWNER)
      .map((row) => row.file)
      .sort(),
  );
  for (const row of before.head.files.filter((row) => row.file !== OWNER))
    assert.deepEqual(physical(paths.head, row.file), row);
  for (const row of overlay.files) {
    const bytes = bytesAt(paths.head, row.file);
    assert.equal(bytes.length, row.bytes);
    assert.equal(HASH(bytes), row.sha256);
  }
  assert.equal(HASH(hook(paths.head)), PIN.hook_sha256);
  assert.equal(hook(paths.head), hook(paths.base));
}

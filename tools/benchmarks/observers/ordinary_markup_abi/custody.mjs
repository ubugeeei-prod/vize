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
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { PIN, OWNER, ROLES, hash } from "./state.mjs";
export function git(root, args) {
  const row = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.ifError(row.error);
  assert.equal(row.signal, null);
  assert.equal(row.status, 0, row.stderr);
  return row.stdout;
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
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      digest.update(buffer.subarray(0, count));
      bytes += count;
    }
  } finally {
    closeSync(fd);
  }
  return { file, bytes, sha256: digest.digest("hex") };
}
export function requireIndex(root) {
  assert.equal(git(root, ["diff", "--cached", "--name-only"]), "");
  for (const row of git(root, ["ls-files", "-v", "-z"]).split("\0").filter(Boolean))
    assert.equal(row[0], "H");
}
export function sourceFiles(root, driver) {
  return git(root, ["ls-tree", "-r", "-z", "HEAD"])
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const row = line.match(/^(\d+) (blob|commit) ([a-f0-9]{40})\t(.+)$/su);
      assert(row);
      return { mode: row[1], type: row[2], blob: row[3], file: row[4] };
    })
    .filter(
      ({ file }) =>
        file.endsWith(".rs") ||
        /(?:^|\/)Cargo\.(?:toml|lock)$/u.test(file) ||
        file.startsWith(".cargo/") ||
        (driver &&
          (file.startsWith(OWNER + "/") ||
            [
              ".github/workflows/pr-performance-observation.yml",
              "tools/config/pkl/workflows/checks/pr-performance-observation.pkl",
              "tests/tooling/pr-performance-observation.test.ts",
            ].includes(file))),
    );
}
function expectedOwner(root, row, stage) {
  const raw = bytesAt(root, row.file);
  if (stage === "layout" && row.file === PIN.layout_owner) {
    const suffix = Buffer.from(PIN.layout_suffix);
    assert(raw.subarray(-suffix.length).equals(suffix));
    return raw.subarray(0, -suffix.length);
  }
  return raw;
}
export function sourceIdentity(root, pin, stage = "clean", driver = false, role = null) {
  if (role !== null && [PIN.base.sha, PIN.head.sha].includes(pin.sha))
    assert.equal(pin.sha, PIN[role].sha);
  assert.equal(realpathSync(root), root);
  assert.equal(git(root, ["rev-parse", "HEAD"]).trim(), pin.sha);
  const tree = git(root, ["rev-parse", "HEAD^{tree}"]).trim();
  if (pin.tree) assert.equal(tree, pin.tree);
  requireIndex(root);
  assert.equal(git(root, ["rev-parse", "--show-object-format"]).trim(), "sha1");
  const files = sourceFiles(root, driver).map((row) => {
    assert.equal(row.type, "blob");
    assert(["100644", "100755"].includes(row.mode));
    const original = expectedOwner(root, row, stage),
      actual = bytesAt(root, row.file);
    const blob = createHash("sha1")
      .update(`blob ${original.length}\0`)
      .update(original)
      .digest("hex");
    assert.equal(blob, row.blob, row.file);
    return {
      ...row,
      bytes: original.length,
      sha256: hash(original),
      physical_bytes: actual.length,
      physical_sha256: hash(actual),
    };
  });
  const expected =
    stage === "clean"
      ? []
      : overlayRows(stage, role)
          .map((row) => row.destination)
          .sort();
  assert.deepEqual(
    git(root, ["ls-files", "--others"]).trim().split("\n").filter(Boolean).sort(),
    expected,
  );
  assert.deepEqual(
    git(root, ["diff", "--name-only"]).trim().split("\n").filter(Boolean),
    stage === "layout" ? [PIN.layout_owner] : [],
  );
  if (stage !== "clean")
    for (const row of overlayRows(stage, role)) {
      const raw = bytesAt(root, row.destination);
      assert.equal(raw.length, PIN.overlays[row.source].bytes);
      assert.equal(hash(raw), PIN.overlays[row.source].sha256);
    }
  return { root, sha: pin.sha, tree, stage, files };
}
export function overlayRows(stage, role) {
  assert(ROLES.includes(role));
  if (stage === "layout")
    return [
      {
        source: "private_layout.rs",
        destination: "crates/vize_patina/src/markup/l2/surface_index/observer_layout.rs",
      },
      {
        source: "cases.rs",
        destination: "crates/vize_patina/src/markup/l2/surface_index/observer_layout/cases.rs",
      },
      {
        source: `private_fields_${role}.rs`,
        destination: "crates/vize_patina/src/markup/l2/surface_index/observer_layout/fields.rs",
      },
    ];
  assert.equal(stage, "examples");
  return [
    "main.rs",
    "cases.rs",
    "queries.rs",
    "metadata.rs",
    "policy.rs",
    "sink.rs",
    "traffic.rs",
  ].map((source) => ({
    source,
    destination: `crates/vize_patina/examples/ordinary_markup_abi_observer/${source}`,
  }));
}
export function installOverlay(driverOwner, root, stage, role) {
  for (const row of overlayRows(stage, role)) {
    const dest = path.join(root, row.destination);
    assert(!existsSync(dest));
    const raw = bytesAt(driverOwner, row.source);
    assert.equal(hash(raw), PIN.overlays[row.source].sha256);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(path.join(driverOwner, row.source), dest, 1);
  }
  if (stage === "layout") {
    const owner = path.join(root, PIN.layout_owner);
    const original = bytesAt(root, PIN.layout_owner);
    writeFileSync(owner, Buffer.concat([original, Buffer.from(PIN.layout_suffix)]));
  }
}
export function restoreLayout(root, role) {
  const owner = path.join(root, PIN.layout_owner);
  const original = Buffer.from(git(root, ["show", `HEAD:${PIN.layout_owner}`]));
  const physical = bytesAt(root, PIN.layout_owner);
  assert(physical.equals(Buffer.concat([original, Buffer.from(PIN.layout_suffix)])));
  for (const row of overlayRows("layout", role)) {
    const file = path.join(root, row.destination);
    const raw = bytesAt(root, row.destination);
    assert.equal(hash(raw), PIN.overlays[row.source].sha256);
    rmSync(file);
  }
  writeFileSync(owner, original);
}
export function snapshotSources(paths, driverSha, stages = {}) {
  return Object.fromEntries(
    ["driver", ...ROLES].map((role) => [
      role,
      sourceIdentity(
        paths[role],
        role === "driver" ? { sha: driverSha } : PIN[role],
        stages[role] ?? "clean",
        role === "driver",
        role === "driver" ? null : role,
      ),
    ]),
  );
}
export function guardSnapshots(paths, before, driverSha, stages) {
  const now = snapshotSources(paths, driverSha, stages);
  for (const role of ["driver", ...ROLES]) {
    assert.equal(now[role].sha, before[role].sha);
    assert.equal(now[role].tree, before[role].tree);
    assert.deepEqual(
      now[role].files.map(
        ({ physical_bytes: _physical_bytes, physical_sha256: _physical_sha256, ...row }) => row,
      ),
      before[role].files.map(
        ({ physical_bytes: _physical_bytes, physical_sha256: _physical_sha256, ...row }) => row,
      ),
    );
  }
  return now;
}
export function assertNoAmbientCargo(root, cargoHome) {
  for (let at = path.dirname(root); ; at = path.dirname(at)) {
    for (const name of ["config", "config.toml"])
      assert(!existsSync(path.join(at, ".cargo", name)));
    if (path.dirname(at) === at) break;
  }
  for (const name of ["config", "config.toml"]) assert(!existsSync(path.join(cargoHome, name)));
}
export function fileCensus(root) {
  assert.equal(realpathSync(root), root);
  const rows = [];
  function walk(relative) {
    for (const name of readdirSync(path.join(root, relative)).sort()) {
      const file = path.posix.join(relative, name),
        full = path.join(root, file),
        stat = lstatSync(full);
      assert(!stat.isSymbolicLink());
      if (stat.isDirectory()) walk(file);
      else {
        assert(stat.isFile());
        rows.push({ ...receipt(full), file });
      }
    }
  }
  walk("");
  return rows;
}

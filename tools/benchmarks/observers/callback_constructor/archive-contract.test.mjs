import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PIN, hash } from "./state.mjs";
import { preflight } from "./preflight.mjs";
const reviewed = JSON.parse(readFileSync(new URL("reviewed-head.json", import.meta.url), "utf8"));
import { parseCrate, compareRegistry, archiveArgs, requireDownload } from "./archive.mjs";

const prefix = "smallvec-1.16.3/";
const sourceRows = () => [
  { file: "Cargo.toml", body: Buffer.from("[package]\nname='smallvec'\n") },
  { file: "src/lib.rs", body: Buffer.from("// synthetic source\n") },
];
function tar(rows = sourceRows(), tail = Buffer.alloc(1024)) {
  const chunks = [];
  for (const row of rows) {
    const header = Buffer.alloc(512);
    header.write(row.name ?? prefix + row.file);
    header.write("0000644\0", 100, "ascii");
    header.write((row.size ?? row.body.length).toString(8).padStart(11, "0") + "\0", 124, "ascii");
    header[156] = (row.type ?? "0").charCodeAt(0);
    header.write("ustar  \0", 257, "ascii");
    if (row.link) header.write(row.link, 157, "ascii");
    header.fill(32, 148, 156);
    const sum = header.reduce((n, b) => n + b, 0);
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
    chunks.push(header, row.body, Buffer.alloc((512 - (row.body.length % 512)) % 512));
  }
  return Buffer.concat([...chunks, tail]);
}
const parsed = (rows) => {
  const bytes = gzipSync(tar(rows));
  return parseCrate(bytes, hash(bytes));
};
const temporary = () =>
  realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-crate-authority-control-")));
function fixture(rows = sourceRows()) {
  const root = temporary(),
    registry = path.join(root, "registry"),
    retained = path.join(root, "retained"),
    archive = parsed(rows);
  for (const row of archive.files) {
    const f = path.join(registry, row.file);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, row.content);
  }
  return { root, registry, retained, archive };
}
test("locked gzip/TAR body requires canonical complete regular files and no private checksum marker", () => {
  const f = fixture();
  try {
    const first = compareRegistry(f.registry, f.archive, f.retained, true);
    assert.equal(first.files.length, 2);
    assert.deepEqual(first.metadata, []);
    assert.deepEqual(compareRegistry(f.registry, f.archive, f.retained, false), first);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
test("transport hash is checked before decompression and malformed gzip or truncated TAR never receives source credit", () => {
  const good = gzipSync(tar());
  assert.throws(() => parseCrate(good, "f".repeat(64)));
  for (const bytes of [
    Buffer.from("not gzip"),
    good.subarray(0, -3),
    gzipSync(tar().subarray(0, -1)),
    gzipSync(tar(sourceRows(), Buffer.alloc(512))),
  ])
    assert.throws(() => parseCrate(bytes, hash(bytes)));
});
test("duplicate extra-root absolute traversal backslash and missing essential files fail closed", () => {
  const a = sourceRows();
  for (const rows of [
    [...a, a[0]],
    [{ ...a[0], name: "other-1.16.3/Cargo.toml" }, a[1]],
    [{ ...a[0], name: "/smallvec-1.16.3/Cargo.toml" }, a[1]],
    [{ ...a[0], name: prefix + "../Cargo.toml" }, a[1]],
    [{ ...a[0], name: prefix + "src//Cargo.toml" }, a[1]],
    [{ ...a[0], name: prefix + "src\\Cargo.toml" }, a[1]],
    [a[0]],
    [],
  ]) {
    const bytes = gzipSync(tar(rows));
    assert.throws(() => parseCrate(bytes, hash(bytes)));
  }
});
test("link/device/directory/PAX records bad header checksums padding and hidden trailing bodies are rejected", () => {
  for (const type of ["1", "2", "3", "4", "5", "6", "x", "g", "L"]) {
    const rows = sourceRows();
    rows[0] = { ...rows[0], type };
    assert.throws(() => parsed(rows));
  }
  const linked = sourceRows();
  linked[0] = { ...linked[0], link: "elsewhere" };
  assert.throws(() => parsed(linked));
  const badChecksum = tar();
  badChecksum[0] ^= 1;
  const padding = tar();
  padding[512 + sourceRows()[0].body.length] = 1;
  const trailing = Buffer.concat([tar(), Buffer.alloc(512, 1)]);
  for (const body of [badChecksum, padding, trailing]) {
    const bytes = gzipSync(body);
    assert.throws(() => parseCrate(bytes, hash(bytes)));
  }
  const oversized = sourceRows();
  oversized[0] = { ...oversized[0], size: 999999 };
  assert.throws(() => parsed(oversized));
});
test("all actual source bodies are compared and first retained bytes cannot be overwritten by a changed cache", () => {
  const f = fixture();
  try {
    compareRegistry(f.registry, f.archive, f.retained, true);
    const copy = path.join(f.retained, "src/lib.rs"),
      before = readFileSync(copy);
    writeFileSync(path.join(f.registry, "src/lib.rs"), "changed source");
    assert.throws(() => compareRegistry(f.registry, f.archive, f.retained, false));
    assert(readFileSync(copy).equals(before));
    assert.throws(() => compareRegistry(f.registry, f.archive, f.retained, true));
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
test("missing source unaccounted file/directory and source/retained symlinks cannot hide a changed input", () => {
  for (const kind of ["missing", "extra", "directory", "source-link", "retained-link"]) {
    const f = fixture();
    try {
      compareRegistry(f.registry, f.archive, f.retained, true);
      const source = path.join(f.registry, "src/lib.rs"),
        copy = path.join(f.retained, "src/lib.rs");
      if (kind === "missing") rmSync(source);
      if (kind === "extra") writeFileSync(path.join(f.registry, "src/extra.rs"), "unaccounted");
      if (kind === "directory") mkdirSync(path.join(f.registry, "unaccounted"));
      if (kind === "source-link") {
        rmSync(source);
        symlinkSync(copy, source);
      }
      if (kind === "retained-link") {
        rmSync(copy);
        symlinkSync(source, copy);
      }
      assert.throws(() => compareRegistry(f.registry, f.archive, f.retained, false));
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  }
});
test("optional Cargo metadata is never authority and any present contradictory checksum claim is rejected", () => {
  for (const kind of ["ok", "valid-checksum", "wrong-package", "wrong-file", "unknown-file"]) {
    const f = fixture();
    try {
      if (kind === "ok") writeFileSync(path.join(f.registry, ".cargo-ok"), "opaque marker");
      else {
        const data = {
          package: f.archive.sha256,
          files: Object.fromEntries(f.archive.files.map((r) => [r.file, r.sha256])),
        };
        if (kind === "wrong-package") data.package = "f".repeat(64);
        if (kind === "wrong-file") data.files["src/lib.rs"] = "f".repeat(64);
        if (kind === "unknown-file") data.files["../escape"] = "f".repeat(64);
        writeFileSync(path.join(f.registry, ".cargo-checksum.json"), JSON.stringify(data));
      }
      if (["wrong-package", "wrong-file", "unknown-file"].includes(kind))
        assert.throws(() => compareRegistry(f.registry, f.archive, f.retained, true));
      else {
        const result = compareRegistry(f.registry, f.archive, f.retained, true);
        assert.equal(result.metadata.length, 1);
        assert.equal(result.metadata[0].authority, false);
      }
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  }
});
test("one fixed no-retry public read binds raw curl status PID argv and terminal HTTP success", () => {
  const out = "/out",
    row = {
      executable: "/usr/bin/curl",
      args: archiveArgs(out),
      status: 0,
      signal: null,
      error: null,
      child_pid: 17,
    };
  requireDownload(row, out, "HTTP/1.1 200 Connection established\r\n\r\nHTTP/2 200\r\n");
  for (const change of [
    (r) => (r.status = 7),
    (r) => (r.signal = "SIGTERM"),
    (r) => (r.error = "network"),
    (r) => (r.child_pid = 0),
    (r) => (r.executable = "/other/curl"),
    (r) => (r.args[r.args.length - 1] = "https://elsewhere"),
    (r) => (r.args[r.args.indexOf("--retry") + 1] = "1"),
  ]) {
    const r = structuredClone(row);
    change(r);
    assert.throws(() => requireDownload(r, out, "HTTP/2 200\r\n"));
  }
  for (const headers of ["", "HTTP/2 302\r\n", "HTTP/2 200\r\nHTTP/2 403\r\n"])
    assert.throws(() => requireDownload(row, out, headers));
});
test("current-main source pin refuses historical70/f308/A24 and retains exact locked transport", () => {
  assert.equal(reviewed.sha, "0ebf469c2b60b21de88f2de485ef4fa493b3bb0f");
  assert.equal(
    PIN.smallvec.archive.sha256,
    "5b3dc8af474f516a851ff4bd12db780f948b9250ad37211e4eec0bccea54e01b",
  );
  assert.equal(PIN.smallvec.archive.bytes, 34825);
  const env = {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    BASE_SHA: "e162e62f19841610572650d6ef321c13e7b26bbd",
    HEAD_SHA: reviewed.sha,
    DRIVER_SHA: "f".repeat(40),
    RUNNER_OS: "Linux",
    RUNNER_ARCH: "X64",
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    RAYON_NUM_THREADS: "1",
    CALLBACK_CONSTRUCTOR_PROFILE: "true",
    MARKUP_REUSE_PROFILE: "false",
    GITHUB_RUN_ID: "1",
    GITHUB_RUN_ATTEMPT: "1",
  };
  preflight(env, reviewed);
  assert.throws(() =>
    preflight({ ...env, HEAD_SHA: "a24f15c905db2b4d9728ced6c98f1636cf112ccd" }, reviewed),
  );
  for (const changed of [
    { BASE_SHA: "70d043ca33307ce285157ed39a3f9ddc9bd62e4f" },
    { HEAD_SHA: "f30849c9080e12db33eee64cb31302762f75a231" },
    {
      BASE_SHA: "70d043ca33307ce285157ed39a3f9ddc9bd62e4f",
      HEAD_SHA: "f30849c9080e12db33eee64cb31302762f75a231",
    },
  ])
    assert.throws(() => preflight({ ...env, ...changed }, reviewed));
});

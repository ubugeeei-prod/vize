import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { PIN, hash } from "./state.mjs";
import { bytesAt, receipt } from "./custody.mjs";

const PREFIX = "smallvec-1.16.3/";
const OPTIONAL = [".cargo-ok", ".cargo-checksum.json"];
export function archiveArgs(out) {
  return [
    "--fail",
    "--silent",
    "--show-error",
    "--proto",
    "=https",
    "--retry",
    "0",
    "--max-time",
    "120",
    "--output",
    path.join(out, "smallvec-1.16.3.crate"),
    "--dump-header",
    path.join(out, "smallvec-archive.headers"),
    PIN.smallvec.archive.url,
  ];
}
export function requireDownload(row, out, headers) {
  assert.equal(row.executable, "/usr/bin/curl");
  assert.deepEqual(row.args, archiveArgs(out));
  assert.equal(row.error, null);
  assert.equal(row.signal, null);
  assert.equal(row.status, 0);
  assert(Number.isSafeInteger(row.child_pid) && row.child_pid > 0);
  const http = [...headers.matchAll(/^HTTP\/(?:1\.[01]|2|3) ([0-9]{3})/gmu)];
  assert(http.length > 0);
  assert.equal(http.at(-1)[1], "200");
}
function text(bytes) {
  const zero = bytes.indexOf(0);
  const value = zero < 0 ? bytes : bytes.subarray(0, zero);
  if (zero >= 0) assert(bytes.subarray(zero).every((b) => b === 0));
  assert(value.every((b) => b >= 32 && b < 127));
  return value.toString("ascii");
}
function octal(bytes) {
  const value = bytes
    .toString("ascii")
    .replace(/[\0 ]+$/u, "")
    .trim();
  assert.match(value, /^[0-7]+$/u);
  const number = Number.parseInt(value, 8);
  assert(Number.isSafeInteger(number) && number >= 0);
  return number;
}
export function lockChecksum(source) {
  const lock = bytesAt(source, "Cargo.lock").toString("utf8");
  const rows = lock.split("[[package]]").filter((s) => /^name = "smallvec"$/mu.test(s));
  assert.equal(rows.length, 1);
  assert(/^version = "1\.16\.3"$/mu.test(rows[0]));
  assert(/^source = "registry\+https:\/\/github.com\/rust-lang\/crates.io-index"$/mu.test(rows[0]));
  const match = rows[0].match(/^checksum = "([a-f0-9]{64})"$/mu);
  assert(match);
  assert.equal(match[1], PIN.smallvec.archive.sha256);
  return match[1];
}
// This pure parser also supports synthetic controls; production authority below
// always supplies the immutable lock/PIN checksum, never a caller override.
export function parseCrate(bytes, checksum) {
  assert.match(checksum, /^[a-f0-9]{64}$/u);
  assert.equal(hash(bytes), checksum, "locked transport bytes before decompression");
  const tar = gunzipSync(bytes);
  assert.equal(tar.length % 512, 0);
  const files = [],
    names = new Set();
  let offset = 0,
    complete = false;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) {
      assert(tar.length - offset >= 1024 && tar.subarray(offset).every((b) => b === 0));
      complete = true;
      break;
    }
    const expected = octal(header.subarray(148, 156));
    let actual = 0;
    for (let i = 0; i < 512; i++) actual += i >= 148 && i < 156 ? 32 : header[i];
    assert.equal(actual, expected, "TAR header checksum");
    const magic = header.subarray(257, 265);
    const gnu = magic.equals(Buffer.from("ustar  \0"));
    assert(gnu || magic.equals(Buffer.from("ustar\0" + "00")));
    const prefix = gnu ? "" : text(header.subarray(345, 500));
    if (gnu) assert(header.subarray(345, 500).every((b) => b === 0));
    const name = (prefix ? prefix + "/" : "") + text(header.subarray(0, 100));
    assert(name.startsWith(PREFIX));
    const file = name.slice(PREFIX.length);
    assert(file && path.posix.normalize(file) === file && !path.posix.isAbsolute(file));
    assert(file.split("/").every((part) => part && part !== "." && part !== ".."));
    assert(!file.includes("\\") && !names.has(file));
    assert(header[156] === 0 || header[156] === 48, "ordinary source files only");
    assert(
      header.subarray(157, 257).every((b) => b === 0),
      "no link association",
    );
    const size = octal(header.subarray(124, 136));
    const start = offset + 512,
      end = start + size,
      padded = start + Math.ceil(size / 512) * 512;
    assert(end >= start && padded <= tar.length);
    assert(tar.subarray(end, padded).every((b) => b === 0));
    const content = tar.subarray(start, end);
    files.push({
      file,
      mode: octal(header.subarray(100, 108)),
      bytes: size,
      sha256: hash(content),
      content,
    });
    names.add(file);
    offset = padded;
  }
  assert(complete && files.length > 0);
  for (const required of ["Cargo.toml", "src/lib.rs"]) assert(names.has(required));
  return {
    sha256: checksum,
    bytes: bytes.length,
    files: files.sort((a, b) => a.file.localeCompare(b.file)),
  };
}
export function authority(source, file) {
  const checksum = lockChecksum(source),
    raw = receipt(file);
  assert.equal(raw.bytes, PIN.smallvec.archive.bytes);
  assert.equal(raw.sha256, checksum);
  return {
    transport: raw,
    parsed: parseCrate(bytesAt(path.dirname(file), path.basename(file)), checksum),
  };
}
function inventory(root) {
  assert.equal(realpathSync(root), root);
  const files = [],
    directories = [];
  function walk(relative) {
    const full = relative ? path.join(root, relative) : root;
    for (const name of readdirSync(full).sort()) {
      const file = path.posix.join(relative, name),
        stat = lstatSync(path.join(root, file));
      assert(!stat.isSymbolicLink());
      if (stat.isDirectory()) {
        directories.push(file);
        walk(file);
      } else {
        assert(stat.isFile());
        bytesAt(root, file);
        files.push(file);
      }
    }
  }
  walk("");
  return { files, directories };
}
// Compare every archived body, retain actual physical source bytes once, and
// recheck the same retained bytes on all later guards without overwriting them.
export function compareRegistry(root, parsed, retained, capture) {
  assert.equal(typeof capture, "boolean");
  const current = inventory(root),
    expected = parsed.files.map((r) => r.file);
  const extra = current.files.filter((file) => !expected.includes(file));
  assert(extra.every((file) => OPTIONAL.includes(file)));
  assert.deepEqual(
    current.files.filter((file) => !OPTIONAL.includes(file)).sort(),
    expected.filter((file) => !OPTIONAL.includes(file)).sort(),
  );
  const dirs = new Set();
  for (const file of expected) {
    let parent = path.posix.dirname(file);
    while (parent !== ".") {
      dirs.add(parent);
      parent = path.posix.dirname(parent);
    }
  }
  assert.deepEqual(current.directories.sort(), [...dirs].sort());
  if (capture) {
    assert(!existsSync(retained));
    mkdirSync(retained, { recursive: true });
  }
  assert.equal(realpathSync(retained), retained);
  const observed = [];
  for (const row of parsed.files) {
    const bytes = bytesAt(root, row.file),
      copy = path.join(retained, row.file);
    if (capture) {
      mkdirSync(path.dirname(copy), { recursive: true });
      writeFileSync(copy, bytes, { flag: "wx" });
    }
    observed.push({ row, bytes, copy });
  }
  const files = [];
  for (const { row, bytes, copy } of observed) {
    assert.equal(bytes.length, row.bytes);
    assert.equal(hash(bytes), row.sha256, `actual registry source differs: ${row.file}`);
    assert(bytesAt(retained, row.file).equals(bytes));
    files.push({
      file: row.file,
      source: receipt(path.join(root, row.file)),
      retained: receipt(copy),
      archive_sha256: row.sha256,
    });
  }
  const metadata = [];
  for (const file of extra) {
    const bytes = bytesAt(root, file),
      copy = path.join(retained, file);
    if (capture) writeFileSync(copy, bytes, { flag: "wx" });
    assert(bytesAt(retained, file).equals(bytes));
    if (file === ".cargo-checksum.json") {
      const row = JSON.parse(bytes.toString("utf8"));
      assert.equal(row.package, parsed.sha256);
      assert(row.files && typeof row.files === "object" && !Array.isArray(row.files));
      for (const [name, digest] of Object.entries(row.files))
        assert.equal(parsed.files.find((r) => r.file === name)?.sha256, digest);
    }
    metadata.push({
      file,
      source: receipt(path.join(root, file)),
      retained: receipt(copy),
      authority: false,
    });
  }
  assert.deepEqual(inventory(retained), current);
  return { root, files, metadata };
}
export function dependencySource(source, dependency, file, out, role, capture = false) {
  assert(["base", "head"].includes(role));
  assert.equal(dependency.package_id, PIN.smallvec.package_id);
  assert.deepEqual(dependency.features, PIN.smallvec.features[role]);
  const archive = authority(source, file),
    root = path.dirname(dependency.manifest_path);
  assert.equal(dependency.target.src_path, path.join(root, "src/lib.rs"));
  const snapshot = compareRegistry(
    root,
    archive.parsed,
    path.join(out, `${role}-smallvec-source`),
    capture,
  );
  return {
    package_id: dependency.package_id,
    features: dependency.features,
    archive: archive.transport,
    ...snapshot,
  };
}

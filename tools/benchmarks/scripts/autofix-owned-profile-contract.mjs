import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

// This observer qualifies one immutable campaign, independently of its driver.
export const HEAD = "b5c4baa5b835c3aa6b7c7217cbbf2f1e4346c0c2";
export const BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f";
export const SOURCE_LOCK_SHA256 = Object.freeze({
  base: "4a14a7573c5feff07aaf0fbb289be93f0c7b25b997762e90bdbc39fa88fac947",
  head: "9e55515bd57adefa23e1aa76e32eef28385ec11e45d45a63797151cb1c3bdf3c",
});
export function validateSourceLock(side, identity) {
  assert(Object.hasOwn(SOURCE_LOCK_SHA256, side), "unknown source role");
  assert.equal(identity.file, "Cargo.lock");
  assert.match(identity.blob, /^[a-f0-9]{40}$/u, "lock must retain its actual Git blob");
  assert.equal(identity.sha256, SOURCE_LOCK_SHA256[side], `${side} exact Cargo.lock changed`);
}
export const HARNESS = "crates/vize/src/commands/lint/tests/edit_selection/profile.rs";
export const HARNESS_BLOB = "7f3045af93d74393042f38ab2edbd1922bc67a52";
export const BASELINE_HARNESS_BLOB = "e27eaa8ae81475a44918ae12c8608a62a78dbfac";
export const LARGE_HARNESS = "crates/vize/src/commands/lint/tests/edit_selection/profile/large.rs";
export const LARGE_HARNESS_BLOB = "2892e32ca1b9280b18ad3400ccc1622c959547ee";
export const MEDIUM_HARNESS =
  "crates/vize/src/commands/lint/tests/edit_selection/profile/medium.rs";
export const MEDIUM_HARNESS_BLOB = "9ffd3fbf1fa8f2073e70f547c179ff322f003402";
export const TEST = "commands::lint::tests::edit_selection::profile::paired_fix_batches";
export const LABELS = ["empty", "no-fix", "invalid", "one", "two", "16 reversed", "128 reversed"];
export const LARGE_TEST =
  "commands::lint::tests::edit_selection::profile::large::paired_fix_batches_large_source";
export const LARGE_LABELS = ["128KiB one", "128KiB two", "1MiB one", "1MiB two"];
export const MEDIUM_TEST =
  "commands::lint::tests::edit_selection::profile::medium::paired_fix_batches_medium_source";
export const MEDIUM_LABELS = ["24B 3", "24B 4", "512B 8", "512B 9"];
export const EMISSION_HARNESS =
  "crates/vize/src/commands/lint/tests/edit_selection/emission_profile.rs";
export const EMISSION_HARNESS_BLOB = "c50c31e02d0226cc51c0d33b3a6d2f6327f7de7f";
export const EMISSION_TEST =
  "commands::lint::tests::edit_selection::emission_profile::paired_edit_emission_controls";
export const EMISSION_LABELS = [
  "dense 512B byte",
  "dense 1MiB long",
  "Unicode 3",
  "empty insertions 128",
];

// Cargo -vv preserves its JSON records but also prints package-prefixed build
// script stdout. Retain each such line and bind it to an actually completed
// build script; arbitrary non-JSON output must never disappear from parsing.
export function parseBuildOutput(stdout) {
  const records = [];
  const verbose = [];
  const version = "[0-9]+\\.[0-9]+\\.[0-9]+(?:-[A-Za-z0-9.-]+)?(?:\\+[A-Za-z0-9.-]+)?";
  const prefix = new RegExp(`^\\[([A-Za-z0-9_-]+) (${version})\\] (.*)$`, "u");
  const named = new RegExp(`^([A-Za-z0-9_-]+)@(${version})$`, "u");
  for (const [index, line] of stdout.split(/\r?\n/u).entries()) {
    if (!line) continue;
    if (line.startsWith("{")) {
      const record = JSON.parse(line);
      assert(record && typeof record.reason === "string", "not a Cargo JSON record");
      records.push(record);
    } else {
      const match = prefix.exec(line);
      assert(match, "unexpected non-JSON Cargo output");
      verbose.push({ line: index + 1, text: line, package: match[1], version: match[2] });
    }
  }
  const completed = new Map();
  for (const record of records.filter((entry) => entry.reason === "build-script-executed")) {
    assert.equal(typeof record.package_id, "string");
    const hash = record.package_id.lastIndexOf("#");
    assert(hash > 0, "unrecognized Cargo build-script package identity");
    const fragment = record.package_id.slice(hash + 1);
    let identity = named.exec(fragment)?.slice(1);
    if (!identity && record.package_id.startsWith("path+file://")) {
      const location = new URL(record.package_id.slice("path+".length));
      const name = decodeURIComponent(location.pathname.split("/").at(-1));
      identity = named.exec(`${name}@${fragment}`)?.slice(1);
    }
    assert(identity, "unrecognized Cargo build-script name/version");
    const key = identity.join(" ");
    assert(
      !completed.has(key) || completed.get(key) === record.package_id,
      "ambiguous Cargo build-script name/version",
    );
    completed.set(key, record.package_id);
  }
  for (const entry of verbose) {
    entry.package_id = completed.get(`${entry.package} ${entry.version}`);
    assert(entry.package_id, "verbose output has no completed owning build script");
  }
  return { records, verbose };
}

function positive(value) {
  const number = Number(value);
  assert(Number.isSafeInteger(number) && number > 0, `invalid nanoseconds: ${value}`);
  return number;
}

export function validateOutput(stdout, stderr, test = TEST, labels = LABELS) {
  assert.match(stdout, new RegExp(`^test ${test} \\.\\.\\. ok$`, "m"));
  assert.match(
    stdout,
    /^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in .+$/m,
  );
  assert.equal((stdout.match(/^test .+ \.\.\. /gm) ?? []).length, 1);
  const rows = new Map(labels.map((label) => [label, []]));
  const summaries = new Map();
  const order = [];
  for (const line of stderr.split(/\r?\n/u).filter(Boolean)) {
    const sample =
      /^sample (.+) pair=(\d+) first=(original|selected) iterations=(\d+) original_ns=(\d+) selected_ns=(\d+) selected_over_original=(\d+\.\d{6})$/u.exec(
        line,
      );
    if (sample) {
      const [, label, pair, first, iterations, old, selected, printedRatio] = sample;
      assert(rows.has(label), `unknown case: ${label}`);
      const samples = rows.get(label);
      assert.equal(pair, String(samples.length), `pair sequence: ${label}`);
      assert.equal(first, samples.length % 2 ? "selected" : "original");
      assert.equal(iterations, "256");
      assert(samples.length < 31, `extra sample: ${label}`);
      const original_ns = positive(old);
      const selected_ns = positive(selected);
      const ratio = selected_ns / original_ns;
      assert(Math.abs(Number(printedRatio) - ratio) <= 0.000000500001, "sample ratio mismatch");
      samples.push({ pair: Number(pair), first, iterations: 256, original_ns, selected_ns, ratio });
      order.push(`sample:${label}`);
      continue;
    }
    const summary =
      /^(.+): original_p50_ns=(\d+) selected_p50_ns=(\d+) original_p95_ns=(\d+) selected_p95_ns=(\d+) median_ratio=(\d+\.\d{3})$/u.exec(
        line,
      );
    assert(summary, `unexpected measurement output: ${line}`);
    const [, label, a50, b50, a95, b95, ratio] = summary;
    assert(rows.has(label) && !summaries.has(label), `unknown or duplicate summary: ${label}`);
    summaries.set(label, [
      positive(a50),
      positive(b50),
      positive(a95),
      positive(b95),
      Number(ratio),
    ]);
    order.push(`summary:${label}`);
  }
  assert.deepEqual(
    order,
    labels.flatMap((label) => [...Array(31).fill(`sample:${label}`), `summary:${label}`]),
  );
  const cases = labels.map((label) => {
    const samples = rows.get(label);
    const old = samples.map((row) => row.original_ns).sort((a, b) => a - b);
    const selected = samples.map((row) => row.selected_ns).sort((a, b) => a - b);
    const ratios = samples.map((row) => row.ratio).sort((a, b) => a - b);
    const printed = summaries.get(label);
    assert.deepEqual(
      printed.slice(0, 4),
      [old[15], selected[15], old[29], selected[29]],
      `summary quantiles: ${label}`,
    );
    assert(Math.abs(printed[4] - ratios[15]) <= 0.000500000001, `summary ratio: ${label}`);
    return {
      label,
      samples,
      original_p50_ns: old[15],
      selected_p50_ns: selected[15],
      original_p95_ns: old[29],
      selected_p95_ns: selected[29],
      median_ratio: ratios[15],
    };
  });
  return { schema: 1, pairs: 31, iterations: 256, sample_count: labels.length * 31, cases };
}

export function selectExecutable(records, sourceRoot, targetRoot) {
  const artifacts = records.filter(
    (record) =>
      record.reason === "compiler-artifact" &&
      record.target?.name === "vize" &&
      record.target.kind?.includes("lib") &&
      record.profile?.test === true,
  );
  assert.equal(artifacts.length, 1, "expected exactly one vize library test artifact");
  const artifact = artifacts[0];
  assert.equal(artifact.manifest_path, `${sourceRoot}/crates/vize/Cargo.toml`);
  assert.equal(artifact.target.src_path, `${sourceRoot}/crates/vize/src/lib.rs`);
  assert.equal(artifact.profile.opt_level, "3");
  assert.equal(artifact.profile.debug_assertions, false);
  assert.equal(artifact.profile.overflow_checks, false);
  assert.equal(typeof artifact.executable, "string");
  assert(
    artifact.executable.startsWith(`${targetRoot}/release/`),
    "test artifact outside fresh release target",
  );
  assert(!artifact.executable.includes("/../"), "artifact path traversal");
  const releasePath = artifact.executable.slice(`${targetRoot}/release/`.length);
  assert(
    /^deps\/vize-[a-f0-9]{16}$/u.test(releasePath) ||
      /^build\/vize\/([a-f0-9]{16})\/out\/vize-\1$/u.test(releasePath),
    "unknown release library test layout",
  );
  assert.deepEqual(artifact.filenames, [artifact.executable]);
  return artifact;
}

export function releaseTestCommand(buildStderr) {
  const commands = stripVTControlCharacters(buildStderr)
    .split(/\r?\n/u)
    .filter(
      (line) =>
        /^\s+Running `/u.test(line) &&
        /--crate-name vize /u.test(line) &&
        /--test(?:\s|`)/u.test(line),
    );
  assert.equal(commands.length, 1, "expected one actual vize library test rustc invocation");
  const command = commands[0];
  assert.match(command, /crates\/vize\/src\/lib\.rs /u);
  for (const option of [
    / -C opt-level=3(?:\s|`)/u,
    / -C lto(?:=fat)?(?:\s|`)/u,
    / -C codegen-units=1(?:\s|`)/u,
  ])
    assert.match(command, option, "actual rustc release recipe mismatch");
  assert.doesNotMatch(command, / -C (?:debug-assertions|overflow-checks)=(?:yes|on|true)(?:\s|`)/u);
  return command;
}

export function validateBuildEnvironment(environment) {
  const overridden = Object.entries(environment).filter(
    ([name, value]) =>
      value &&
      (/^CARGO_PROFILE_/u.test(name) ||
        /^RUSTC/u.test(name) ||
        /^CARGO_TARGET_.+_(RUSTFLAGS|RUSTDOCFLAGS|LINKER|RUNNER)$/u.test(name) ||
        (/^CARGO_BUILD_/u.test(name) && name !== "CARGO_BUILD_JOBS") ||
        ["RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS"].includes(name)),
  );
  assert.deepEqual(overridden, [], "release recipe overridden by environment");
}

export function validateHostCargoConfig(text, wild) {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const expected = ["gnu", "musl"].flatMap((libc) => [
    `[target.x86_64-unknown-linux-${libc}]`,
    'linker = "clang"',
    `rustflags = ["-Clink-arg=--ld-path=${wild}"]`,
  ]);
  assert.deepEqual(lines, expected, "host Cargo config differs from the pinned Wild action recipe");
}

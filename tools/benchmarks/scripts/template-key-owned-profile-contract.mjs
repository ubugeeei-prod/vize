import assert from "node:assert/strict";

export const HEAD = "c8113d8f2652aa35e810b0feee78d05eef7d68ab";
export const BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f";
export const ROOT = "crates/vize_patina/src/linter/tests/relief_parity/template_key";
export const TEST = "linter::tests::relief_parity::template_key::profile::";
export const LABELS = ["single", "default"].flatMap((scope) =>
  ["template", "sfc"].flatMap((lane) => [1, 128, 2048].map((rows) => `${scope}-${lane}-${rows}`)),
);
export const HOOK_SHA256 = "8e3c8aa489efca162bc6d85362d79779e98b8a29a432a5789d96770f6f2c4331";

const positive = (value) => {
  assert(Number.isSafeInteger(value) && value > 0, `invalid positive integer: ${value}`);
  return value;
};
const keys = (value, expected) =>
  assert.deepEqual(
    Object.keys(value).sort(),
    expected.split(" ").sort(),
    "unexpected observation fields",
  );

export function requireTest(stdout, suffix) {
  assert(stdout.includes(`test ${TEST}${suffix} ... ok`), "the exact ignored test did not pass");
  assert.match(
    stdout,
    /^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in .+$/mu,
  );
  assert.equal((stdout.match(/^test .+ \.\.\. /gmu) ?? []).length, 1);
}

export function observations(stderr) {
  return stderr
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => {
      assert(line.startsWith("observation "), `unexpected observer output: ${line}`);
      return JSON.parse(line.slice("observation ".length));
    });
}

export function validatePairs(stdout, stderr, instrumented = true) {
  requireTest(stdout, "paired_positive_inputs");
  const raw = observations(stderr);
  let at = 0;
  const cases = LABELS.map((label) => {
    const rows = Number(label.split("-").at(-1));
    const allocations = {};
    for (const arm of instrumented ? ["original", "selected"] : []) {
      const value = raw[at++];
      assert(value && typeof value === "object");
      keys(value, "kind label arm rows source_bytes calls requested_bytes peak_bytes_over_start");
      assert.equal(value?.kind, "allocation");
      assert.equal(value.label, label);
      assert.equal(value.arm, arm);
      assert.equal(value.rows, rows);
      for (const field of ["source_bytes", "calls", "requested_bytes", "peak_bytes_over_start"])
        positive(value[field]);
      allocations[arm] = value;
    }
    if (instrumented)
      assert.equal(allocations.original.source_bytes, allocations.selected.source_bytes);
    const samples = Array.from({ length: 31 }, (_, pair) => {
      const value = raw[at++];
      assert(value && typeof value === "object");
      keys(value, "kind label pair first iterations original_ns selected_ns");
      assert.equal(value?.kind, "sample");
      assert.equal(value.label, label);
      assert.equal(value.pair, pair);
      assert.equal(value.first, pair % 2 ? "selected" : "original");
      assert.equal(value.iterations, rows === 1 ? 64 : rows === 128 ? 4 : 1);
      positive(value.original_ns);
      positive(value.selected_ns);
      return value;
    });
    const quantile = (field, index) =>
      samples.map((sample) => sample[field] / sample.iterations).sort((a, b) => a - b)[index];
    const ratios = samples
      .map((sample) => sample.selected_ns / sample.original_ns)
      .sort((a, b) => a - b);
    return {
      label,
      rows,
      allocations,
      samples,
      original_p50_ns: quantile("original_ns", 15),
      selected_p50_ns: quantile("selected_ns", 15),
      original_p95_ns: quantile("original_ns", 29),
      selected_p95_ns: quantile("selected_ns", 29),
      median_ratio: ratios[15],
    };
  });
  assert.equal(at, raw.length, "extra observer data");
  return {
    schema: 1,
    pairs: 31,
    sample_count: 372,
    allocation_count: instrumented ? 24 : 0,
    scope: `${instrumented ? "instrumented mimalloc" : "normal System allocator"} same-ELF whole-input single-rule/default-registry operations; not canonical CLI timing`,
    cases,
  };
}

export function peakRss(text) {
  const exits = [...text.matchAll(/^\s*Exit status: (.+)$/gmu)];
  assert.deepEqual(
    exits.map((row) => row[1]),
    ["0"],
    "missing, failed or duplicate measured exit status",
  );
  const entries = [...text.matchAll(/^\s*Maximum resident set size \(kbytes\): (\d+)$/gmu)];
  assert.equal(entries.length, 1, "missing or duplicate kernel peak RSS");
  return positive(Number(entries[0][1])) * 1024;
}

export function validateBuildEnvironment(environment) {
  const forbidden = Object.entries(environment).filter(
    ([name, value]) =>
      value &&
      (/^CARGO_PROFILE_|^RUSTC/u.test(name) ||
        /^CARGO_TARGET_.+_(RUSTFLAGS|RUSTDOCFLAGS|LINKER|RUNNER)$/u.test(name) ||
        (name.startsWith("CARGO_BUILD_") && name !== "CARGO_BUILD_JOBS") ||
        ["RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS"].includes(name)),
  );
  assert.deepEqual(forbidden, [], "release recipe overridden");
}

export function validateHostCargoConfig(text, wild) {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  assert.deepEqual(
    lines,
    ["gnu", "musl"].flatMap((libc) => [
      `[target.x86_64-unknown-linux-${libc}]`,
      'linker = "clang"',
      `rustflags = ["-Clink-arg=--ld-path=${wild}"]`,
    ]),
    "unexpected host Cargo recipe",
  );
}

export function releaseTestLayout(executable, target, crateName) {
  assert.match(crateName, /^[a-z][a-z0-9_]*$/u);
  assert.equal(typeof executable, "string");
  assert(executable.startsWith(`${target}/release/`), "artifact outside the release target");
  const suffix = executable.slice(`${target}/release/`.length);
  assert(
    new RegExp(`^deps/${crateName}-[a-f0-9]{16}$`, "u").test(suffix) ||
      new RegExp(`^build/${crateName}/([a-f0-9]{16})/out/${crateName}-\\1$`, "u").test(suffix),
    "unknown release library test layout",
  );
}

export function selectExecutable(records, source, target) {
  const entries = records.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      row.target?.name === "vize_patina" &&
      row.target.kind?.includes("lib") &&
      row.profile?.test === true,
  );
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.equal(entry.package_id, `path+file://${source}/crates/vize_patina#0.474.0`);
  assert.equal(entry.manifest_path, `${source}/crates/vize_patina/Cargo.toml`);
  assert.deepEqual(entry.target.kind, ["lib"]);
  assert.equal(entry.target.src_path, `${source}/crates/vize_patina/src/lib.rs`);
  assert.equal(entry.profile.opt_level, "3");
  assert.equal(entry.profile.debug_assertions, false);
  assert.equal(entry.profile.overflow_checks, false);
  assert.equal(entry.fresh, false);
  releaseTestLayout(entry.executable, target, "vize_patina");
  assert.deepEqual(entry.filenames, [entry.executable]);
  return entry;
}

export function releaseTestCommand(stderr) {
  const commands = stderr
    .split(/\r?\n/u)
    .filter(
      (line) =>
        /^\s+Running `/u.test(line) &&
        /--crate-name vize_patina /u.test(line) &&
        /--test(?:\s|`)/u.test(line),
    );
  assert.equal(commands.length, 1);
  const command = commands[0];
  assert.match(command, /crates\/vize_patina\/src\/lib\.rs /u);
  for (const [name, expected] of [
    ["opt-level", "3"],
    ["lto", "fat"],
    ["codegen-units", "1"],
  ]) {
    const matches = [
      ...command.matchAll(new RegExp(` -C ${name}(?:=([^\\s\x60]+))?(?=\\s|\x60)`, "gu")),
    ];
    assert.equal(matches.length, 1);
    assert.equal(matches[0][1] ?? "fat", expected);
  }
  assert.doesNotMatch(command, / -C (?:debug-assertions|overflow-checks)=(?:yes|true|on)(?:\s|`)/u);
  return command;
}

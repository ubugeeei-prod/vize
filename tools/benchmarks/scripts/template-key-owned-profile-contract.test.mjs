import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  LABELS,
  TEST,
  observations,
  peakRss,
  releaseTestLayout,
  releaseTestCommand,
  requireTest,
  selectExecutable,
  validateBuildEnvironment,
  validateHostCargoConfig,
  validatePairs,
} from "./template-key-owned-profile-contract.mjs";

const stdout = (suffix) =>
  `\nrunning 1 test\ntest ${TEST}${suffix} ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 1.00s\n`;
const raw = () =>
  LABELS.flatMap((label) => {
    const rows = Number(label.split("-").at(-1));
    return [
      ...["original", "selected"].map((arm) => ({
        kind: "allocation",
        label,
        arm,
        rows,
        source_bytes: 500 * rows,
        calls: 20,
        requested_bytes: 1000,
        peak_bytes_over_start: 700,
      })),
      ...Array.from({ length: 31 }, (_, pair) => ({
        kind: "sample",
        label,
        pair,
        first: pair % 2 ? "selected" : "original",
        iterations: rows === 1 ? 64 : rows === 128 ? 4 : 1,
        original_ns: 1000 + pair,
        selected_ns: 900 + pair,
      })),
    ];
  });
const encode = (rows) => rows.map((row) => `observation ${JSON.stringify(row)}`).join("\n");
const paired = (rows) => validatePairs(stdout("paired_positive_inputs"), encode(rows));

test("all 372 pairs and 24 allocation windows are retained without filtering", () => {
  const rows = raw(),
    report = paired(rows);
  assert.equal(report.sample_count, 372);
  assert.equal(report.allocation_count, 24);
  assert.equal(report.cases.length, 12);
  assert.deepEqual(
    report.cases.flatMap((row) => Object.values(row.allocations).concat(row.samples)),
    rows,
  );
  assert.equal(report.cases[0].original_p50_ns, 1015 / 64);
  assert.equal(report.cases[0].original_p95_ns, 1029 / 64);
});

test("normal allocator data has all 372 pairs and no invented allocation windows", () => {
  const normal = raw().filter((row) => row.kind === "sample");
  const report = validatePairs(stdout("paired_positive_inputs"), encode(normal), false);
  assert.equal(report.sample_count, 372);
  assert.equal(report.allocation_count, 0);
  assert(report.cases.every((row) => Object.keys(row.allocations).length === 0));
  assert.throws(() => paired(normal));
  assert.throws(() => validatePairs(stdout("paired_positive_inputs"), encode(raw()), false));
});

test("exact named ignored test must actually execute once and pass", () => {
  requireTest(stdout("paired_positive_inputs"), "paired_positive_inputs");
  for (const invalid of [
    "",
    stdout("other"),
    stdout("paired_positive_inputs").replace("... ok", "... ignored"),
    stdout("paired_positive_inputs").replace("1 passed", "0 passed"),
    stdout("paired_positive_inputs") + `test ${TEST}other ... ok\n`,
  ]) {
    assert.throws(() => requireTest(invalid, "paired_positive_inputs"));
  }
});

test("missing, extra, duplicated, reordered or unknown observations fail closed", () => {
  const mutations = [
    (rows) => rows.pop(),
    (rows) => rows.push(rows[0]),
    (rows) => {
      rows[3] = rows[2];
    },
    (rows) => rows.reverse(),
    (rows) => {
      rows[0].label = "other";
    },
    (rows) => {
      rows[0].arm = "selected";
    },
    (rows) => {
      rows[0].rows = 128;
    },
    (rows) => {
      rows[1].source_bytes++;
    },
    (rows) => {
      rows[2].iterations = 1;
    },
    (rows) => {
      rows[2].first = "selected";
    },
    (rows) => {
      rows[2].median = 10;
    },
  ];
  for (const mutate of mutations) {
    const rows = raw();
    mutate(rows);
    assert.throws(() => paired(rows));
  }
  assert.throws(() => observations("unrecognized native stderr"));
});

test("timings and allocation metrics require positive safe integers", () => {
  for (const value of [0, -1, null, "3", 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    for (const [index, field] of [
      [0, "calls"],
      [0, "requested_bytes"],
      [0, "peak_bytes_over_start"],
      [0, "source_bytes"],
      [2, "original_ns"],
      [2, "selected_ns"],
    ]) {
      const rows = raw();
      rows[index][field] = value;
      assert.throws(() => paired(rows));
    }
  }
});

test("process peak RSS requires one successful measured exit and one nonzero kernel value", () => {
  const valid = "\tMaximum resident set size (kbytes): 1024\n\tExit status: 0\n";
  assert.equal(peakRss(valid), 1048576);
  for (const invalid of [
    "",
    valid.replace("1024", "0"),
    valid.replace("status: 0", "status: 1"),
    valid + "\tExit status: 1\n",
    valid + valid,
    valid.replace("1024", "unknown"),
  ])
    assert.throws(() => peakRss(invalid));
});

test("all build recipe overrides are rejected while declared jobs remain allowed", () => {
  validateBuildEnvironment({ CARGO_BUILD_JOBS: "8", RUSTUP_TOOLCHAIN: "1.100.0" });
  for (const name of [
    "RUSTFLAGS",
    "RUSTDOCFLAGS",
    "RUSTC",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "RUSTC_UNKNOWN",
    "CARGO_ENCODED_RUSTFLAGS",
    "CARGO_PROFILE_RELEASE_LTO",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER",
    "CARGO_BUILD_RUSTC",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_RUSTFLAGS",
  ])
    assert.throws(() => validateBuildEnvironment({ [name]: "override" }));
});

const wild = "/runner/wild-install/wild";
const hostConfig = ["gnu", "musl"]
  .flatMap((libc) => [
    `[target.x86_64-unknown-linux-${libc}]`,
    'linker = "clang"',
    `rustflags = ["-Clink-arg=--ld-path=${wild}"]`,
  ])
  .join("\n");
test("host Cargo config admits only the pinned Wild setup recipe", () => {
  validateHostCargoConfig(`# generated\n${hostConfig}\n`, wild);
  for (const invalid of [
    "",
    hostConfig.replace("clang", "wrapper"),
    hostConfig + "\n[profile.release]\nlto=false",
    hostConfig + '\n[build]\nrustflags=["--cfg=alternate"]',
    hostConfig.replace(wild, "/other/wild"),
  ])
    assert.throws(() => validateHostCargoConfig(invalid, wild));
});

const artifact = () => ({
  reason: "compiler-artifact",
  package_id: "path+file:///head/crates/vize_patina#0.474.0",
  manifest_path: "/head/crates/vize_patina/Cargo.toml",
  target: { name: "vize_patina", kind: ["lib"], src_path: "/head/crates/vize_patina/src/lib.rs" },
  profile: { test: true, opt_level: "3", debug_assertions: false, overflow_checks: false },
  fresh: false,
  executable: "/fresh/release/deps/vize_patina-0123456789abcdef",
  filenames: ["/fresh/release/deps/vize_patina-0123456789abcdef"],
});

test("the unchanged real Cargo 1.100 receipt proves the strict hashed layout", () => {
  // Exact CLI libtest record from run 47354375072 / job 145114883720.
  // Only the following adaptation is synthetic; Patina's actual record is
  // retained by its own campaign before any observation can be accepted.
  const actual = JSON.parse(
    readFileSync(
      new URL("./fixtures/template-key-known-cargo-artifact.json", import.meta.url),
      "utf8",
    ),
  );
  const source = "/home/runner/_work/vize/vize/head";
  const target = "/home/runner/_work/_temp/autofix-owned-profile-47354375072-1";
  releaseTestLayout(actual.executable, target, "vize");
  const executable = actual.executable
    .replaceAll("/vize/69", "/vize_patina/69")
    .replace("/out/vize-", "/out/vize_patina-");
  const patina = {
    ...actual,
    package_id: actual.package_id.replace("/crates/vize#", "/crates/vize_patina#"),
    manifest_path: `${source}/crates/vize_patina/Cargo.toml`,
    target: {
      ...actual.target,
      name: "vize_patina",
      src_path: `${source}/crates/vize_patina/src/lib.rs`,
    },
    executable,
    filenames: [executable],
  };
  assert.equal(selectExecutable([patina], source, target), patina);
  for (const changed of [
    executable.replace("/release/", "/debug/"),
    executable.replace("/release/", "/release-extra/"),
    executable.replace("/out/vize_patina-69ba9349817de613", "/out/vize_patina-0000000000000000"),
    executable.replace("/build/vize_patina/", "/build/vize/"),
    `${target}/release/../outside/vize_patina-69ba9349817de613`,
  ])
    assert.throws(() =>
      selectExecutable([{ ...patina, executable: changed, filenames: [changed] }], source, target),
    );
  assert.throws(() =>
    selectExecutable([{ ...patina, manifest_path: actual.manifest_path }], source, target),
  );
  assert.throws(() =>
    selectExecutable([{ ...patina, filenames: [actual.executable] }], source, target),
  );
  assert.throws(() => selectExecutable([{ ...patina, target: actual.target }], source, target));
  assert.throws(() =>
    selectExecutable([{ ...patina, package_id: actual.package_id }], source, target),
  );
});
test("executable must be the one fresh release test artifact from the exact source", () => {
  assert.equal(selectExecutable([artifact()], "/head", "/fresh").executable, artifact().executable);
  assert.throws(() => selectExecutable([artifact(), artifact()], "/head", "/fresh"));
  for (const mutate of [
    (row) => {
      row.fresh = true;
    },
    (row) => {
      row.profile.opt_level = "0";
    },
    (row) => {
      row.profile.debug_assertions = true;
    },
    (row) => {
      row.profile.overflow_checks = true;
    },
    (row) => {
      row.target.src_path = "/other/src/lib.rs";
    },
    (row) => {
      row.executable = "/old/release/deps/vize_patina-abc";
    },
    (row) => {
      row.executable = "/fresh/release/deps/../other";
    },
  ]) {
    const row = artifact();
    mutate(row);
    assert.throws(() => selectExecutable([row], "/head", "/fresh"));
  }
});

const command =
  "     Running `rustc --crate-name vize_patina --edition=2024 crates/vize_patina/src/lib.rs -C opt-level=3 -C lto=fat -C codegen-units=1 --test -C debuginfo=2`";
test("actual rustc test command must retain opt3, fat LTO and one codegen unit", () => {
  assert.equal(releaseTestCommand(command), command);
  for (const invalid of [
    "",
    command + "\n" + command,
    command.replace("opt-level=3", "opt-level=0"),
    command.replace("lto=fat", "lto=thin"),
    command.replace("codegen-units=1", "codegen-units=16"),
    command.replace(" --test ", " --crate-type lib "),
    command.replace("`", " -C opt-level=0`"),
    command.replace(" -C debuginfo=2", " -C debug-assertions=yes"),
    command.replace(" -C debuginfo=2", " -C overflow-checks=true"),
  ])
    assert.throws(() => releaseTestCommand(invalid));
});

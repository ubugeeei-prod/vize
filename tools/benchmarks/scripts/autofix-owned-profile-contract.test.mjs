import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  LABELS,
  LARGE_LABELS,
  LARGE_TEST,
  MEDIUM_LABELS,
  MEDIUM_TEST,
  EMISSION_LABELS,
  EMISSION_TEST,
  TEST,
  releaseTestCommand,
  parseBuildOutput,
  selectExecutable,
  validateBuildEnvironment,
  validateHostCargoConfig,
  validateSourceLock,
  SOURCE_LOCK_SHA256,
  validateOutput,
} from "./autofix-owned-profile-contract.mjs";

test("each immutable source role requires its exact independently pinned Cargo lock", () => {
  const identity = (side) => ({
    file: "Cargo.lock",
    blob: "a".repeat(40),
    sha256: SOURCE_LOCK_SHA256[side],
  });
  for (const side of ["base", "head"]) {
    assert.doesNotThrow(() => validateSourceLock(side, identity(side)));
    const foreign = side === "base" ? "head" : "base";
    assert.throws(() => validateSourceLock(side, identity(foreign)));
    assert.throws(() => validateSourceLock(side, { ...identity(side), sha256: "0".repeat(64) }));
    assert.throws(() => validateSourceLock(side, { ...identity(side), file: "other.lock" }));
    assert.throws(() => validateSourceLock(side, { ...identity(side), blob: "not-a-Git-blob" }));
  }
  assert.throws(() => validateSourceLock("other", identity("base")));
});

test("retain verbose build stdout only with its completed Cargo package identity", () => {
  const serde = {
    reason: "build-script-executed",
    package_id: "registry+https://github.com/rust-lang/crates.io-index#serde@1.0.229",
  };
  const vize = {
    reason: "build-script-executed",
    package_id: "path+file:///controlled/head/crates/vize#0.474.0",
  };
  const finished = { reason: "build-finished", success: true };
  const parsed = parseBuildOutput(
    [
      "[serde 1.0.229] cargo:rerun-if-changed=build.rs",
      JSON.stringify(serde),
      "[vize 0.474.0] cargo:rerun-if-changed=build.rs",
      JSON.stringify(vize),
      JSON.stringify(finished),
      "",
    ].join("\n"),
  );
  assert.deepEqual(parsed.records, [serde, vize, finished]);
  assert.deepEqual(
    parsed.verbose.map(({ line, package_id }) => ({ line, package_id })),
    [
      { line: 1, package_id: serde.package_id },
      { line: 3, package_id: vize.package_id },
    ],
  );
});

test("arbitrary build output and malformed JSON cannot silently disappear", () => {
  for (const line of ["unexpected output", "[serde] missing version", "{broken", "{}", "[]"])
    assert.throws(() => parseBuildOutput(line));
});

test("verbose package lines require the same completed name and version", () => {
  const completed = JSON.stringify({
    reason: "build-script-executed",
    package_id: "registry+https://github.com/rust-lang/crates.io-index#serde@1.0.229",
  });
  for (const line of ["[serde 1.0.230] cargo:changed", "[foreign 1.0.229] cargo:changed"])
    assert.throws(() => parseBuildOutput(`${line}\n${completed}\n`));
  assert.throws(() => parseBuildOutput("[serde 1.0.229] cargo:changed\n"));
});

test("ambiguous or unsupported build-script identities refuse", () => {
  for (const ids of [
    ["unknown"],
    ["path+file:///controlled/foreign#bad-version"],
    ["registry+https://first#serde@1.0.229", "registry+https://second#serde@1.0.229"],
  ])
    assert.throws(() =>
      parseBuildOutput(
        ids
          .map((package_id) => JSON.stringify({ reason: "build-script-executed", package_id }))
          .join("\n"),
      ),
    );
});

const stdout = `\nrunning 1 test\ntest ${TEST} ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 123 filtered out; finished in 0.01s\n`;
function fixture(labels = LABELS) {
  return (
    labels
      .map((label) =>
        [
          ...Array.from(
            { length: 31 },
            (_, pair) =>
              `sample ${label} pair=${pair} first=${pair % 2 ? "selected" : "original"} iterations=256 original_ns=${100 + pair} selected_ns=${200 + pair * 2} selected_over_original=2.000000`,
          ),
          `${label}: original_p50_ns=115 selected_p50_ns=230 original_p95_ns=129 selected_p95_ns=258 median_ratio=2.000`,
        ].join("\n"),
      )
      .join("\n") + "\n"
  );
}

test("all 217 raw observations remain in the report; p95 uses index 29", () => {
  const report = validateOutput(stdout, fixture());
  assert.equal(
    report.cases.reduce((sum, entry) => sum + entry.samples.length, 0),
    217,
  );
  assert.equal(report.cases[0].selected_p95_ns, 258);
});

test("the separate large-source contract requires all four fixed cases and 124 raw samples", () => {
  const largeStdout = stdout.replace(TEST, LARGE_TEST);
  const largeStderr = fixture(LARGE_LABELS);
  const report = validateOutput(largeStdout, largeStderr, LARGE_TEST, LARGE_LABELS);
  assert.equal(report.sample_count, 124);
  assert.deepEqual(
    report.cases.map(({ label }) => label),
    LARGE_LABELS,
  );
  assert.throws(() => validateOutput(stdout, largeStderr, LARGE_TEST, LARGE_LABELS));
  assert.throws(() =>
    validateOutput(
      largeStdout,
      largeStderr.replace(/^sample 1MiB two pair=30 .+\n/mu, ""),
      LARGE_TEST,
      LARGE_LABELS,
    ),
  );
  assert.throws(() => validateOutput(largeStdout, largeStderr));
});

test("the separate medium-source contract retains all 124 spill-boundary pairs", () => {
  const mediumStdout = stdout.replace(TEST, MEDIUM_TEST);
  const mediumStderr = fixture(MEDIUM_LABELS);
  const report = validateOutput(mediumStdout, mediumStderr, MEDIUM_TEST, MEDIUM_LABELS);
  assert.equal(report.sample_count, 124);
  assert.deepEqual(
    report.cases.map(({ label }) => label),
    MEDIUM_LABELS,
  );
  assert.throws(() => validateOutput(mediumStdout, mediumStderr, LARGE_TEST, LARGE_LABELS));
  assert.throws(() =>
    validateOutput(
      mediumStdout,
      mediumStderr.replace(/^sample 512B 9 pair=30 .+\n/mu, ""),
      MEDIUM_TEST,
      MEDIUM_LABELS,
    ),
  );
});

for (const [label, mutate] of [
  ["missing pair", (text) => text.replace(/^sample empty pair=4 .+\n/mu, "")],
  ["duplicate pair", (text) => text.replace("pair=4 ", "pair=3 ")],
  ["wrong order", (text) => text.replace("pair=1 first=selected", "pair=1 first=original")],
  ["different batch size", (text) => text.replace("iterations=256", "iterations=257")],
  ["zero timer", (text) => text.replace("original_ns=100", "original_ns=0")],
  ["unsafe timer", (text) => text.replace("original_ns=100", "original_ns=9007199254740992")],
  [
    "forged ratio",
    (text) => text.replace("selected_over_original=2.000000", "selected_over_original=1.000000"),
  ],
  [
    "nonfinite ratio",
    (text) => text.replace("selected_over_original=2.000000", "selected_over_original=NaN"),
  ],
  ["wrong p95", (text) => text.replace("selected_p95_ns=258", "selected_p95_ns=260")],
  ["wrong median", (text) => text.replace("median_ratio=2.000", "median_ratio=1.000")],
  ["old control schema", (text) => `${text}control empty median_ratio=1.000\n`],
  [
    "missing case",
    (text) =>
      text
        .split("\n")
        .filter((line) => !line.includes("128 reversed"))
        .join("\n"),
  ],
  [
    "extra summary",
    (text) =>
      `${text}empty: original_p50_ns=115 selected_p50_ns=230 original_p95_ns=129 selected_p95_ns=258 median_ratio=2.000\n`,
  ],
])
  test(`reject ${label}`, () => assert.throws(() => validateOutput(stdout, mutate(fixture()))));

test("reject zero tests and additional tests", () => {
  assert.throws(() => validateOutput(stdout.replace("1 passed", "0 passed"), fixture()));
  assert.throws(() => validateOutput(`${stdout}test unrelated ... ok\n`, fixture()));
});

const artifact = {
  reason: "compiler-artifact",
  manifest_path: "/head/crates/vize/Cargo.toml",
  target: { name: "vize", kind: ["lib"], src_path: "/head/crates/vize/src/lib.rs" },
  profile: { test: true, opt_level: "3", debug_assertions: false, overflow_checks: false },
  executable: "/fresh/release/deps/vize-0123456789abcdef",
  filenames: ["/fresh/release/deps/vize-0123456789abcdef"],
};
test("bind the executable to exactly one optimized source library artifact", () => {
  assert.equal(selectExecutable([artifact], "/head", "/fresh"), artifact);
  for (const records of [
    [],
    [artifact, artifact],
    [{ ...artifact, executable: "/other/release/deps/vize-abc" }],
    [{ ...artifact, profile: { ...artifact.profile, opt_level: "0" } }],
    [{ ...artifact, target: { ...artifact.target, src_path: "/driver/crates/vize/src/lib.rs" } }],
  ]) {
    assert.throws(() => selectExecutable(records, "/head", "/fresh"));
  }
});

test("accept the real Cargo 1.100 release artifact and reject escapes or another build hash", () => {
  // Exact compiler-artifact record from run 47354375072 / job 145114883720.
  const actual = JSON.parse(
    readFileSync(
      new URL("./fixtures/autofix-owned-profile-cargo-artifact.json", import.meta.url),
      "utf8",
    ),
  );
  const source = "/home/runner/_work/vize/vize/head";
  const target = "/home/runner/_work/_temp/autofix-owned-profile-47354375072-1";
  assert.equal(selectExecutable([actual], source, target), actual);
  for (const executable of [
    actual.executable.replace("/release/", "/debug/"),
    actual.executable.replace("/out/vize-69ba9349817de613", "/out/vize-0000000000000000"),
    `${target}/release/../outside/vize-69ba9349817de613`,
    actual.executable.replace("/release/", "/release-extra/"),
  ]) {
    assert.throws(() =>
      selectExecutable([{ ...actual, executable, filenames: [executable] }], source, target),
    );
  }
});

test("require the real rustc invocation to use fat LTO and one codegen unit", () => {
  const command =
    "     Running `rustc --crate-name vize --edition=2024 crates/vize/src/lib.rs --test -C opt-level=3 -C lto=fat -C codegen-units=1`";
  assert.equal(releaseTestCommand(command), command);
  assert.equal(
    releaseTestCommand(command.replace("Running", "\u001b[1m\u001b[92mRunning\u001b[0m")),
    command,
  );
  assert.equal(
    releaseTestCommand(command.replace("lto=fat", "lto")),
    command.replace("lto=fat", "lto"),
  );
  for (const invalid of [
    "",
    `${command}\n${command}`,
    command.replace("lto=fat", "lto=thin"),
    command.replace("codegen-units=1", "codegen-units=16"),
    command.replace("opt-level=3", "opt-level=0"),
  ])
    assert.throws(() => releaseTestCommand(invalid));
});

test("reject inherited compiler, target, and profile environment overrides", () => {
  validateBuildEnvironment({
    CARGO_BUILD_JOBS: "8",
    CARGO_INCREMENTAL: "0",
    RUSTUP_TOOLCHAIN: "1.100.0",
  });
  for (const name of [
    "RUSTFLAGS",
    "RUSTC_WRAPPER",
    "RUSTC_UNKNOWN",
    "CARGO_PROFILE_RELEASE_OPT_LEVEL",
    "CARGO_BUILD_TARGET",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
  ])
    assert.throws(() => validateBuildEnvironment({ [name]: "override" }));
});

test("host Cargo config must contain only the pinned Wild action recipe", () => {
  const config = ["gnu", "musl"]
    .map(
      (libc) =>
        `# Added by wild GitHub Action\n[target.x86_64-unknown-linux-${libc}]\nlinker = "clang"\nrustflags = ["-Clink-arg=--ld-path=/tmp/wild-install/wild"]\n`,
    )
    .join("\n");
  validateHostCargoConfig(config, "/tmp/wild-install/wild");
  for (const invalid of [
    config.replace('linker = "clang"', 'linker = "gcc"'),
    `${config}\n[profile.release]\nlto = false\n`,
    config.replace('wild"]', 'wild", "--cfg=qualified"]'),
    "",
  ])
    assert.throws(() => validateHostCargoConfig(invalid, "/tmp/wild-install/wild"));
});

test("separate emission countercases retain all 124 pairs and the original four cases", () => {
  const emissionStdout = stdout.replace(TEST, EMISSION_TEST);
  const emissionStderr = fixture(EMISSION_LABELS);
  const report = validateOutput(emissionStdout, emissionStderr, EMISSION_TEST, EMISSION_LABELS);
  assert.equal(report.sample_count, 124);
  assert.deepEqual(
    report.cases.map(({ label }) => label),
    EMISSION_LABELS,
  );
  assert.throws(() => validateOutput(stdout, emissionStderr, EMISSION_TEST, EMISSION_LABELS));
  for (const label of EMISSION_LABELS) {
    assert.throws(() =>
      validateOutput(
        emissionStdout,
        emissionStderr
          .split("\n")
          .filter((line) => !line.includes(label))
          .join("\n"),
        EMISSION_TEST,
        EMISSION_LABELS,
      ),
    );
    assert.throws(() =>
      validateOutput(
        emissionStdout,
        emissionStderr.replace(`sample ${label} pair=30 `, `sample ${label} pair=29 `),
        EMISSION_TEST,
        EMISSION_LABELS,
      ),
    );
  }
});

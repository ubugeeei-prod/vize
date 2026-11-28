import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

const sourceFiles = [
  "Cargo.toml",
  "Cargo.lock",
  ".cargo/config.toml",
  "crates/vize_patina/src/linter/engine.rs",
  "crates/vize_patina/src/linter/engine/rule_sets.rs",
  "crates/vize_patina/src/markup/batch.rs",
  "crates/vize_patina/src/markup/rule.rs",
  "crates/vize_patina/src/rules/vue/configured/restricted_static_attribute.rs",
  "crates/vize_patina/src/rules/vue/configured/max_template_depth.rs",
  "crates/vize_patina/src/rules/vue/configured/restricted_html.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/mixed_document_phase.rs",
  "tests/_fixtures/differential/linter/mixed-document-phase-13015/Mixed.jsx.txt",
  "crates/vize_patina/src/linter/tests/relief_parity/configured_headers/original.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/configured_headers/original/rule.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/configured_headers/original/template_walk.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/original_elements/original/max_depth.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/original_elements/original.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/original_elements/original/restricted_html.rs",
  "crates/vize_patina/src/linter/tests/relief_parity/original_elements/original/template_walk.rs",
] as const;

function text(command: string, args: string[]) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 60_000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trim();
}

function write(file: string, value: unknown) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
}

const out = join(
  process.env.RUNNER_TEMP!,
  `patina-document-phase-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
);
assert.ok(!existsSync(out), "refuse to overwrite native evidence");
mkdirSync(out, { recursive: true });
try {
  assert.equal(process.platform, "linux");
  assert.equal(os.availableParallelism(), 16);
  assert.equal(process.env.CARGO_BUILD_JOBS, "8");
  assert.equal(process.env.CARGO_INCREMENTAL, "0");
  assert.equal(process.env.RAYON_NUM_THREADS, "1");
  assert.equal(text("git", ["status", "--porcelain", "--untracked-files=all"]), "");
  const source = text("git", ["rev-parse", "HEAD"]);
  assert.match(source, /^[a-f0-9]{40}$/u);
  assert.equal(source, process.env.SOURCE_SHA);
  const compiler = text("rustc", ["-vV"]);
  assert.match(compiler, /^rustc 1\.100\.0\b/u);
  for (const key of [
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
  ])
    assert.ok(!process.env[key], `unreviewed compiler override: ${key}`);
  for (const key of Object.keys(process.env))
    assert.ok(!key.startsWith("CARGO_PROFILE_"), `unreviewed profile override: ${key}`);
  const files = Object.fromEntries(
    sourceFiles.map((file) => [
      file,
      createHash("sha256").update(readFileSync(file)).digest("hex"),
    ]),
  );
  const target = join(
    process.env.RUNNER_TEMP!,
    `patina-document-target-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
  );
  assert.ok(!existsSync(target), "refuse stale compilation target");
  write(join(out, "source.json"), {
    source,
    compiler,
    cargo: text("cargo", ["-V"]),
    node: process.version,
    files,
    target,
    cargo_build_jobs: 8,
    rayon_threads: 1,
    profile: "unchanged workspace test profile; default features",
    performance_credit: false,
  });
  const args = [
    "test",
    "--locked",
    "--verbose",
    "-p",
    "vize_patina",
    "--lib",
    "mixed_document_phase",
    "--",
    "--nocapture",
  ];
  const stdout = openSync(join(out, "cargo.stdout"), "wx"),
    stderr = openSync(join(out, "cargo.stderr"), "wx");
  let result;
  try {
    result = spawnSync("cargo", args, {
      env: { ...process.env, CARGO_TARGET_DIR: target },
      stdio: ["ignore", stdout, stderr],
      timeout: 6_900_000,
    });
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  write(join(out, "command.json"), {
    command: "cargo",
    args,
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
    timeout_ms: 6_900_000,
  });
  const postSourceStatus = text("git", ["status", "--porcelain", "--untracked-files=all"]);
  const marker = "patina-mixed-document-packet ";
  const packets = readFileSync(join(out, "cargo.stdout"), "utf8")
    .split("\n")
    .flatMap((line) => {
      const start = line.indexOf(marker);
      return start < 0 ? [] : [JSON.parse(line.slice(start + marker.length))];
    });
  write(join(out, "packets.json"), packets);
  const mismatches = packets.filter(
    (packet) => packet.actual_complete_packet !== packet.frozen_original_complete_packet,
  );
  const witnesses =
    packets.length === 60 &&
    packets.every(
      (packet) =>
        packet.schema === "vize.patina.mixed-document-packet.v1" &&
        packet.original_warning_count >= 2 &&
        packet.original_error_count === 3 &&
        Array.isArray(packet.original_error_rules) &&
        packet.original_error_rules.length === 3 &&
        packet.original_error_rules.every((rule: unknown) => rule === "vue/valid-v-on") &&
        Array.isArray(packet.original_parser_rules) &&
        packet.original_parser_rules.length === 0,
    );
  write(join(out, "summary.json"), {
    schema: "vize.patina.mixed-document-audit.v1",
    source,
    packets: packets.length,
    complete_packet_mismatches: mismatches.length,
    command_succeeded: result.status === 0 && result.signal === null && !result.error,
    actual_order_mismatch_observed: witnesses && mismatches.length > 0,
    original_warning_error_witnesses_valid: witnesses,
    post_source_status: postSourceStatus,
    ordered_packet_parity_qualified: result.status === 0 && witnesses && mismatches.length === 0,
    performance_accepted: false,
    default_native_credit: false,
    issue_completion_credit: false,
  });
  assert.equal(packets.length, 60, "native compiler/test did not retain every actual packet");
  assert.equal(postSourceStatus, "", "native test changed its source tree");
  assert.equal(
    witnesses,
    true,
    "actual original warnings/errors did not come from the specified owners",
  );
  for (const packet of packets) assert.equal(packet.schema, "vize.patina.mixed-document-packet.v1");
  assert.equal(
    result.status,
    0,
    `native packet audit failed; retain ${out}/cargo.stderr and all original packets`,
  );
  assert.equal(result.signal, null);
  assert.equal(result.error, undefined);
  assert.equal(mismatches.length, 0, "full authored warning/error packet order changed");
} catch (error) {
  write(join(out, "failure.json"), {
    error: error instanceof Error ? error.stack : String(error),
    performance_accepted: false,
    issue_completion_credit: false,
  });
  process.exitCode = 1;
}

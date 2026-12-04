import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  requireTest,
  observations,
  selectExecutable,
  releaseTestCommand,
} from "../../scripts/template-key-owned-profile-contract.mjs";
export const PIN = JSON.parse(readFileSync(new URL("bindings.json", import.meta.url), "utf8"));
export const TEST =
  "linter::tests::relief_parity::template_key::profile::individual_positive_memory";
export const ARMS = Object.freeze(["original", "selected"]);
export const INPUT = "normal/single-template-2048.vue";
export const ELF = "patina-normal-release-lib-test.elf";
export const ARGV = Object.freeze([
  TEST,
  "--exact",
  "--ignored",
  "--nocapture",
  "--test-threads=1",
]);
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function requireBytes(name, bytes) {
  assert(Buffer.isBuffer(bytes));
  const expected = PIN.entries[name];
  assert(expected, `unbound artifact entry ${name}`);
  assert.equal(bytes.length, expected.bytes);
  assert.equal(hash(bytes), expected.sha256);
}
export function validateArchive(bytes) {
  assert.equal(bytes.length, PIN.zip_bytes);
  assert.equal(hash(bytes), PIN.zip_sha256);
}
export function validateArtifact(metadata) {
  assert.equal(metadata.id, PIN.artifact_id);
  assert.equal(metadata.name, PIN.artifact_name);
  assert.equal(metadata.expired, false);
  assert.equal(metadata.size_in_bytes, PIN.zip_bytes);
  assert.equal(metadata.digest, `sha256:${PIN.zip_sha256}`);
  assert.equal(metadata.workflow_run.id, PIN.run_id);
  assert.equal(metadata.workflow_run.head_sha, PIN.producer.sha);
}
export function validateManifest(value, files) {
  assert.equal(value.source_head, PIN.source.sha);
  assert.equal(value.source_base, PIN.base.sha);
  for (const [role, pin] of [
    ["driver", PIN.producer],
    ["head", PIN.source],
    ["base", PIN.base],
  ])
    assert.deepEqual(value.sources[role], { commit: pin.sha, tree: pin.tree });
  const variant = value.variants.normal;
  assert.deepEqual(variant.cargo_artifact.features, []);
  assert.equal(variant.elf.retained, ELF);
  assert.equal(variant.elf.bytes, PIN.entries[ELF].bytes);
  assert.equal(variant.elf.sha256, PIN.entries[ELF].sha256);
  assert.equal(
    variant.adapter,
    "crates/vize_patina/src/linter/tests/relief_parity/template_key/profile/normal.rs",
  );
  assert.equal(
    variant.adapter_sha256,
    "701b796dc0c48ff529ccb0b00cb7de135a2b957ffe2a2e7046ec8b12b263cd9d",
  );
  const records = files["build-normal.stdout"]
    .toString("utf8")
    .trim()
    .split(/\r?\n/u)
    .map(JSON.parse);
  const source = variant.cargo_artifact.manifest_path.replace(
    /\/crates\/vize_patina\/Cargo.toml$/u,
    "",
  );
  const target = variant.cargo_artifact.executable.split("/release/")[0];
  assert.deepEqual(selectExecutable(records, source, target), variant.cargo_artifact);
  assert.equal(
    releaseTestCommand(files["build-normal.stderr"].toString("utf8")),
    variant.rustc_command,
  );
  assert.deepEqual(
    records.filter((row) => row.reason === "build-finished"),
    [{ reason: "build-finished", success: true }],
  );
  assert.deepEqual(
    files["normal/single-template-2048.original.packet"],
    files["normal/single-template-2048.selected.packet"],
  );
  assert.deepEqual(
    variant.inputs.find((row) => row.label === "single-template-2048"),
    {
      label: "single-template-2048",
      source_bytes: PIN.entries[INPUT].bytes,
      source_sha256: PIN.entries[INPUT].sha256,
      complete_packet_bytes: PIN.entries["normal/single-template-2048.original.packet"].bytes,
      complete_packet_sha256: PIN.entries["normal/single-template-2048.original.packet"].sha256,
    },
  );
}
export function runtimeEnv(env, arm, input) {
  assert(ARMS.includes(arm));
  for (const name of [
    "VALGRIND_OPTS",
    "VALGRIND_LIB",
    "CALLGRIND_OPTS",
    "LD_PRELOAD",
    "LD_LIBRARY_PATH",
    "LD_AUDIT",
    "RUST_TEST_THREADS",
    "RUST_TEST_NOCAPTURE",
  ])
    assert(!env[name], `unreviewed runtime override ${name}`);
  const result = Object.fromEntries(
    Object.entries(env).filter(([name]) =>
      /^(HOME|USER|LOGNAME|SHELL|PATH|LANG|LC_[A-Z_]+|TZ|TMPDIR|TMP|TEMP|CARGO_HOME|CARGO_INCREMENTAL|CARGO_BUILD_JOBS|CARGO_TERM_COLOR|CARGO_TARGET_DIR|RUSTUP_TOOLCHAIN|RUSTUP_HOME|RAYON_NUM_THREADS)$/u.test(
        name,
      ),
    ),
  );
  delete result.TEMPLATE_KEY_EVIDENCE;
  return {
    ...result,
    RAYON_NUM_THREADS: "1",
    TEMPLATE_KEY_INPUT: input,
    TEMPLATE_KEY_SCOPE: "single",
    TEMPLATE_KEY_LANE: "template",
    TEMPLATE_KEY_ARM: arm,
  };
}
export function counterArgs(elf, directory) {
  return [
    "--tool=callgrind",
    "--cache-sim=no",
    "--branch-sim=no",
    "--instr-atstart=yes",
    "--collect-atstart=yes",
    "--dump-instr=yes",
    "--dump-line=yes",
    "--collect-jumps=yes",
    "--separate-callers=2",
    "--separate-threads=yes",
    "--error-exitcode=97",
    `--callgrind-out-file=${directory}/callgrind.out.%p`,
    `--log-file=${directory}/valgrind.log.%p`,
    elf,
    ...ARGV,
  ];
}
export function validateNative(raw, arm) {
  assert.equal(raw.status, 0);
  assert.equal(raw.signal, null);
  assert.equal(raw.error, null);
  requireTest(raw.stdout, "individual_positive_memory");
  assert.deepEqual(observations(raw.stderr), [
    {
      kind: "memory",
      scope: "single",
      arm,
      lane: "template",
      rows: 2048,
      iterations: 16,
      source_bytes: PIN.entries[INPUT].bytes,
    },
  ]);
}
export function graphHeader(text) {
  const lines = text.split(/\r?\n/u),
    one = (key) => {
      const rows = lines.filter((line) => line.startsWith(`${key}:`));
      assert.equal(rows.length, 1, `${key} must occur once`);
      return rows[0].slice(key.length + 1).trim();
    };
  assert.equal(one("events"), "Ir");
  const summary = one("summary");
  assert.match(summary, /^\d+$/u);
  const cmd = one("cmd"),
    argv = cmd.split(/\s+/u);
  assert(argv[0].endsWith(`/${ELF}`), "graph is from a different native ELF");
  assert.deepEqual(argv.slice(1), ARGV, "graph is from a different test invocation");
  const pid = one("pid"),
    thread = one("thread"),
    part = one("part");
  for (const field of [pid, thread, part]) assert.match(field, /^\d+$/u);
  return { pid, thread, part, events: ["Ir"], Ir: summary, command: cmd };
}
export function validateAttemptSet(attempts) {
  assert.deepEqual(
    attempts.map((row) => row.arm),
    ARMS,
  );
  assert.equal(attempts.length, 2);
  for (const row of attempts) assert.equal(row.invocations, 1);
}
export function validateGraphs(rows) {
  assert(rows.length > 0, "no retained graph");
  const keys = new Set();
  let total = 0n;
  for (const row of rows) {
    assert(!row.error, "invalid retained graph");
    assert(row.header);
    const key = [row.header.pid, row.header.thread, row.header.part].join(":");
    assert(!keys.has(key), "duplicate graph scope");
    keys.add(key);
    assert.deepEqual(row.header.events, ["Ir"]);
    assert.match(row.header.Ir, /^\d+$/u);
    total += BigInt(row.header.Ir);
  }
  assert(total > 0n, "no positive instruction count");
  return total.toString();
}

// Ubuntu's observed --version metadata probe exits 255 despite its exact
// version banner. This exception cannot validate a native or annotation run.
export function validateAnnotateVersion(raw, valgrindStdout) {
  assert.equal(raw.error, null);
  assert.equal(raw.signal, null);
  assert(raw.status === 0 || raw.status === 255, "unexpected annotate version exit");
  const version = /^valgrind-(\d+\.\d+\.\d+)\n$/u.exec(valgrindStdout)?.[1];
  assert(version, "missing exact recorded Valgrind version");
  assert.equal(raw.stdout, "");
  assert.equal(raw.stderr, `callgrind_annotate-${version}\n`);
  return {
    purpose: "metadata-only",
    version,
    observed_exit_status: raw.status,
    native_execution: false,
  };
}

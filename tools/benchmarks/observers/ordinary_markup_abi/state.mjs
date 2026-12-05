import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
export const PIN = freeze(
  JSON.parse(readFileSync(new URL("bindings.json", import.meta.url), "utf8")),
);
export const OWNER = "tools/benchmarks/observers/ordinary_markup_abi";
export const EXAMPLE = "ordinary_markup_abi_observer";
export const ROLES = Object.freeze(["base", "head"]);
export const ARCHES = Object.freeze(["native64", "i68632"]);
export const MODES = Object.freeze(["normal", "instrumented"]);
export const TARGETS = freeze({
  native64: { triple: "x86_64-unknown-linux-gnu", bits: 64, machine: 62 },
  i68632: { triple: "i686-unknown-linux-gnu", bits: 32, machine: 3 },
});
export const LAYOUT_TEST = "markup::l2::surface_index::observer_layout::complete_index_and_layout";
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
export function keys(value, list) {
  assert(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), list.split(" ").sort());
}
export function integer(value, min = 0) {
  assert(Number.isSafeInteger(value) && value >= min);
  return value;
}
export function variants(layout = false) {
  return ROLES.flatMap((role) =>
    ARCHES.flatMap((arch) =>
      (layout ? ["layout"] : MODES).map((mode) => ({
        id: `${role}-${arch}-${mode}`,
        role,
        arch,
        mode,
        layout,
      })),
    ),
  );
}
export function buildArgs(variant) {
  const common = [
    "--locked",
    "--profile",
    "ci-opt",
    "--target",
    TARGETS[variant.arch].triple,
    "-p",
    "vize_patina",
  ];
  return variant.layout
    ? [
        "test",
        ...common,
        "--lib",
        "--no-run",
        "--message-format=json",
        "--verbose",
        "--color",
        "never",
      ]
    : [
        "rustc",
        ...common,
        "--example",
        EXAMPLE,
        "--message-format=json",
        "--verbose",
        "--color",
        "never",
        "--",
        "--check-cfg",
        "cfg(ordinary_markup_abi_instrumented)",
        ...(variant.mode === "instrumented" ? ["--cfg", "ordinary_markup_abi_instrumented"] : []),
      ];
}
export function requireEnvironment(env) {
  for (const [key, value] of Object.entries({
    GITHUB_EVENT_NAME: "workflow_dispatch",
    BASE_SHA: PIN.base.sha,
    HEAD_SHA: PIN.head.sha,
    RUNNER_OS: "Linux",
    RUNNER_ARCH: "X64",
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    ORDINARY_MARKUP_ABI: "true",
    TEMPLATE_KEY_SOURCE_COUNTERS: "false",
  }))
    assert.equal(env[key], value, key);
  for (const key of ["DRIVER_SHA"]) assert.match(env[key] ?? "", /^[a-f0-9]{40}$/u);
  for (const key of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
    assert.match(env[key] ?? "", /^[1-9][0-9]*$/u);
  const forbidden = Object.entries(env)
    .filter(
      ([key, value]) =>
        value &&
        (/^CARGO_PROFILE_|^RUSTC/u.test(key) ||
          /^CARGO_TARGET_.+_(RUSTFLAGS|RUSTDOCFLAGS|LINKER|RUNNER)$/u.test(key) ||
          (key.startsWith("CARGO_BUILD_") && key !== "CARGO_BUILD_JOBS") ||
          [
            "RUSTFLAGS",
            "RUSTDOCFLAGS",
            "CARGO_ENCODED_RUSTFLAGS",
            "CARGO_TARGET_DIR",
            "LLVM_PROFILE_FILE",
          ].includes(key)),
    )
    .map(([key]) => key);
  assert.deepEqual(forbidden, []);
}

export const LEDGER = freeze({
  public_builds: 8,
  private_builds: 4,
  total_fresh_builds: 12,
  public_list_processes: 8,
  public_capture_processes: 128,
  private_capture_processes: 4,
  instrumented_processes: 64,
  instrumented_windows: 128,
  instrumented_complete_calls: 1024,
  normal_Ir_pointer_bits: [64, 32],
  normal_Ir_processes: 64,
  normal_Ir_complete_calls: 1024,
  calls_per_counter_process: 16,
  cold_calls: 1,
  warm_calls: 15,
  latency_processes: 0,
  rss_processes: 0,
  stock_processes: 0,
  total_guest_processes: 268,
});

export function environmentReceipt(env) {
  const names = [
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TZ",
    "RUSTUP_TOOLCHAIN",
    "RUSTUP_HOME",
    "CARGO_HOME",
    "CARGO_INCREMENTAL",
    "CARGO_BUILD_JOBS",
    "RAYON_NUM_THREADS",
    "GOMAXPROCS",
    "LD_LIBRARY_PATH",
    "LD_PRELOAD",
    "MALLOC_ARENA_MAX",
    "GLIBC_TUNABLES",
    "GITHUB_WORKSPACE",
    "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT",
    "GITHUB_EVENT_NAME",
    "DRIVER_SHA",
    "BASE_SHA",
    "HEAD_SHA",
    "RUNNER_TEMP",
    "RUNNER_OS",
    "RUNNER_ARCH",
  ];
  return Object.fromEntries(names.map((key) => [key, env[key] ?? null]));
}

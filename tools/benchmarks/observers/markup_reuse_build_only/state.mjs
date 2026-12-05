import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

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
export const OWNER = "tools/benchmarks/observers/markup_reuse_build_only";
export const EXAMPLE = "markup_reuse_observer";
export const ROLES = Object.freeze(["base", "head"]);
export const BUILD_ARGV = Object.freeze([
  "rustc",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize_patina",
  "--example",
  EXAMPLE,
  "--features",
  "retained-tsrx",
  "--message-format=json",
  "--verbose",
  "--color",
  "never",
  "--",
  "--check-cfg",
  "cfg(markup_reuse_instrumented)",
]);
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function requireEnvironment(env) {
  for (const [name, value] of Object.entries({
    GITHUB_EVENT_NAME: "workflow_dispatch",
    BASE_SHA: PIN.base.sha,
    HEAD_SHA: PIN.head.sha,
    RUNNER_OS: "Linux",
    RUNNER_ARCH: "X64",
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    RAYON_NUM_THREADS: "1",
  }))
    assert.equal(env[name], value, `unexpected ${name}`);
  assert.match(env.DRIVER_SHA, /^[a-f0-9]{40}$/u);
  for (const name of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
    assert.match(env[name], /^[1-9][0-9]*$/u);
  const forbidden = Object.entries(env)
    .filter(
      ([name, value]) =>
        value &&
        (/^CARGO_PROFILE_|^RUSTC/u.test(name) ||
          /^CARGO_TARGET_.+_(RUSTFLAGS|RUSTDOCFLAGS|LINKER|RUNNER)$/u.test(name) ||
          (name.startsWith("CARGO_BUILD_") && name !== "CARGO_BUILD_JOBS") ||
          ["RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_TARGET_DIR"].includes(
            name,
          )),
    )
    .map(([name]) => name);
  assert.deepEqual(forbidden, [], "no alternate compiler/profile/target recipe");
}

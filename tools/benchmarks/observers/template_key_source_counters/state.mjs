import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
export const PIN = Object.freeze(
  JSON.parse(readFileSync(new URL("bindings.json", import.meta.url), "utf8")),
);
export const ROOT = "crates/vize_patina/src/linter/tests/relief_parity/template_key";
export const OWNER = `${ROOT}.rs`;
export const ELF = "patina-normal-release-lib-test.elf";
export const INPUT = "normal/single-template-2048.vue";
export const ARMS = Object.freeze(["original", "selected"]);
export const PROFILE_FOOTER = "\n#[cfg(test)]\nmod profile;\n";
export const CAPTURE_FOOTER = "\nmod capture;\n";
export const HASH = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const TEST =
  "linter::tests::relief_parity::template_key::profile::individual_positive_memory";
export const ARGV = Object.freeze([
  TEST,
  "--exact",
  "--ignored",
  "--nocapture",
  "--test-threads=1",
]);
export function requireEvent(env) {
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.HEAD_SHA, PIN.source.sha);
  assert.equal(env.BASE_SHA, PIN.base.sha);
  assert.match(env.DRIVER_SHA, /^[a-f0-9]{40}$/u);
  assert.equal(env.RUNNER_OS, "Linux");
  assert.equal(env.RUNNER_ARCH, "X64");
  assert.equal(env.RUSTUP_TOOLCHAIN, "1.100.0");
  assert.equal(env.CARGO_INCREMENTAL, "0");
  assert.equal(env.CARGO_BUILD_JOBS, "8");
  assert.equal(env.RAYON_NUM_THREADS, "1");
}

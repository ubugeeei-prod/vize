import assert from "node:assert/strict";
import { SOURCE_BASE } from "./contract.mjs";
export function preflight(env, reviewed) {
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.CALLBACK_CONSTRUCTOR_PROFILE, "true");
  assert.equal(env.MARKUP_REUSE_PROFILE, "false", "optional observers cannot share a campaign");
  assert.equal(env.BASE_SHA, SOURCE_BASE);
  assert.match(reviewed.sha ?? "", /^[a-f0-9]{40}$/u, "pin reviewed combined source before dispatch");
  assert.match(reviewed.tree ?? "", /^[a-f0-9]{40}$/u);
  assert.equal(env.HEAD_SHA, reviewed.sha); assert.notEqual(reviewed.sha, SOURCE_BASE);
  assert.match(env.DRIVER_SHA ?? "", /^[a-f0-9]{40}$/u);
  assert.equal(env.RUSTUP_TOOLCHAIN, "1.100.0"); assert.equal(env.CARGO_INCREMENTAL, "0"); assert.equal(env.CARGO_BUILD_JOBS, "8");
  const forbidden = Object.entries(env).filter(([key, value]) => value && (/^CARGO_PROFILE_|^RUSTC/u.test(key) || /^CARGO_TARGET_.+_(RUSTFLAGS|RUSTDOCFLAGS|LINKER|RUNNER)$/u.test(key) || (key.startsWith("CARGO_BUILD_") && key !== "CARGO_BUILD_JOBS") || ["RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS"].includes(key))).map(([key]) => key);
  assert.deepEqual(forbidden, [], "unreviewed compiler recipe override");
}

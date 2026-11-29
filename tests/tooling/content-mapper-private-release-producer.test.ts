import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  main,
  privateBuildEnvironment,
} from "../../tools/benchmarks/scripts/content-mapper-private-release-producer.ts";
import { PRIVATE_RELEASE_RECIPE } from "../../tools/benchmarks/scripts/content-mapper-release-provider.ts";

test("private release builds replace inherited profile, wrapper, binding and credential overrides", () => {
  const before = process.env;
  process.env = {
    ...before,
    CARGO_PROFILE_RELEASE_OPT_LEVEL: "0",
    CARGO_PROFILE_RELEASE_LTO: "off",
    RUSTFLAGS: "-C opt-level=0",
    CARGO_ENCODED_RUSTFLAGS: "bad",
    RUSTC_WRAPPER: "foreign",
    RUSTC: "foreign-direct",
    CARGO_BUILD_RUSTC: "foreign-cargo",
    CARGO_BUILD_RUSTC_WRAPPER: "foreign-cargo-wrapper",
    CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER: "foreign-cargo-workspace-wrapper",
    VIZE_PREFER_WORKSPACE_BINDING: "1",
    GITHUB_TOKEN: "private",
  };
  try {
    const actual = privateBuildEnvironment();
    for (const [key, value] of Object.entries(PRIVATE_RELEASE_RECIPE.profileEnvironment))
      assert.equal(actual[key], value);
    for (const key of [
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "RUSTC_WRAPPER",
      "RUSTC",
      "CARGO_BUILD_RUSTC",
      "CARGO_BUILD_RUSTC_WRAPPER",
      "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
      "VIZE_PREFER_WORKSPACE_BINDING",
      "GITHUB_TOKEN",
    ])
      assert.equal(actual[key], undefined, key);
    assert.equal(actual.RUSTUP_TOOLCHAIN, "1.100.0");
  } finally {
    process.env = before;
  }
});

test("unknown producer inputs refuse before any build and invalidate an earlier completion receipt", async (t) => {
  const output = mkdtempSync(join(tmpdir(), "private-release-input-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  writeFileSync(join(output, "complete.json"), '{"old":true}');
  writeFileSync(join(output, "raw.stdout"), "preserve");
  await assert.rejects(main(["--out", output, "--unreviewed-option"]), /Unknown option/u);
  assert.equal(existsSync(join(output, "complete.json")), false);
  assert.equal(readFileSync(join(output, "raw.stdout"), "utf8"), "preserve");
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  main,
  privateBuildEnvironment,
  retainDiagnosticNativeBuild,
} from "../../tools/benchmarks/scripts/content-mapper-private-release-producer.ts";
import { PRIVATE_RELEASE_RECIPE } from "../../tools/benchmarks/scripts/content-mapper-release-provider.ts";
import { hash } from "../../tools/benchmarks/scripts/content-mapper-provider-custody.ts";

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

test("raw compilation artifacts survive a later failure without authorizing a product", (t) => {
  const root = mkdtempSync(join(tmpdir(), "private-release-diagnostic-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source"),
    output = join(root, "output"),
    native = join(source, "npm/native");
  mkdirSync(native, { recursive: true });
  mkdirSync(output);
  const filename = "vize-vitrine.linux-x64-gnu.node",
    image = Buffer.from("fixture bytes, never a native provider");
  writeFileSync(join(native, filename), image);
  writeFileSync(join(native, "index.js"), "raw generated binding");
  writeFileSync(join(native, "index.d.ts"), "raw generated declarations");
  const receipt = JSON.stringify({ nodeFile: filename, bytes: image.length, sha256: hash(image) });
  writeFileSync(join(output, "release-build.json"), receipt);
  assert.throws(() => {
    retainDiagnosticNativeBuild(source, output);
    throw new Error("later identity failure");
  }, /later identity failure/u);
  const diagnostic = join(output, "diagnostic-native-build");
  assert.deepEqual(readFileSync(join(diagnostic, filename)), image);
  assert.equal(readFileSync(join(diagnostic, "release-build.json"), "utf8"), receipt);
  assert.equal(readFileSync(join(diagnostic, "index.js"), "utf8"), "raw generated binding");
  assert.equal(readFileSync(join(diagnostic, "index.d.ts"), "utf8"), "raw generated declarations");
  assert.equal(JSON.parse(readFileSync(join(diagnostic, "scope.json"), "utf8")).qualified, false);
  assert.equal(existsSync(join(output, "complete.json")), false);
  assert.equal(existsSync(join(output, "producer-native.json")), false);
});

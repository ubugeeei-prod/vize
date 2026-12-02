import { compilerIdentity } from "./cargo-artifacts.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { sha, base, head, sides } from "./types.ts";
const frozen = {
  "tools/benchmarks/scripts/pr-performance-observation-evidence.ts":
    "6425b85ef4d79af2b30d6798ca74ff2aea7f5bf835924b95dd297e876833e0cb",
  "tools/benchmarks/scripts/pr-performance-invocation-cache.ts":
    "6b3e9fb300ca007ce2cfdea501882f067129f1e7c495db8e06fe4d3fe9a3a3c9",
};
for (const [file, hash] of Object.entries(frozen)) assert.equal(sha(readFileSync(file)), hash);
const locks = {
  "Cargo.lock": "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
};
const recipeFiles = [
  ".github/actions/build-release-cli/scripts/build-cli.sh",
  ".github/actions/build-release-cli/action.yml",
  ".github/actions/setup-cargo-zigbuild/action.yml",
  ".github/actions/setup-cargo-zigbuild/scripts/install-cargo-zigbuild-0-24-1.sh",
  "tools/support/github/glibc-floor.ts",
  "tools/ci/commands/github/verify-glibc-symbols.ts",
  "Cargo.toml",
  "crates/vize/Cargo.toml",
  "crates/vize/build.rs",
  ".cargo/config.toml",
  "rust-toolchain.toml",
];
const recipes: Record<string, Record<string, string>> = {};
for (const side of sides) {
  for (const [file, hash] of Object.entries(locks))
    assert.equal(sha(readFileSync(`${side}/${file}`)), hash, `${side} ${file}`);
  assert.equal(existsSync(`${side}/target/x86_64-unknown-linux-gnu/release`), false);
  recipes[side] = Object.fromEntries(
    recipeFiles.map((file) => [file, sha(readFileSync(`${side}/${file}`))]),
  );
}
assert.deepEqual(recipes.base, recipes.head);
assert.equal(process.env.VIZE_RELEASE_VERSION, "0.474.0");
for (const key of [
  "RUSTFLAGS",
  "CARGO_ENCODED_RUSTFLAGS",
  "RUSTC",
  "RUSTC_WRAPPER",
  "RUSTC_WORKSPACE_WRAPPER",
  "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
])
  assert.equal(process.env[key], undefined, `unexpected ${key}`);
writeFileSync(
  "evidence/shipping-build-plan.json",
  JSON.stringify(
    {
      base,
      head,
      observer: { source: "392b2e363fc3cbf3b3b5b45990d91963b9d6fc75", files: frozen },
      locks,
      recipes,
      profile: "unmodified release fat-LTO 1CGU normal allocator; default features",
      target: "x86_64-unknown-linux-gnu.2.17",
      version: process.env.VIZE_RELEASE_VERSION,
      zig: execFileSync("zig", ["version"], { encoding: "utf8" }).trim(),
      cargoZigbuild: execFileSync("cargo-zigbuild", ["--version"], { encoding: "utf8" }).trim(),
      compiler: compilerIdentity(),
      rustc: execFileSync("rustc", ["--version", "--verbose"], { encoding: "utf8" }),
      command: [
        "cargo",
        "zigbuild",
        "--locked",
        "--release",
        "-p",
        "vize",
        "--target",
        "x86_64-unknown-linux-gnu.2.17",
        "--message-format=json",
      ],
      differenceFromShippingScript:
        "JSON Cargo diagnostic transport only; graph/profile/source/lock/target identical",
      targetStartedEmpty: { base: true, head: true },
      priorAttempts: [
        {
          run: 46953042604,
          result:
            "16 diagnostic kernels completed; first initial shipping baseline returned established original no-input status2, rejected by generic0/1 observer guard; full raw outcome and actual normal binaries retained",
          diagnosticTimedObservations: 864,
          shippingMeasuredTriplets: 0,
          candidateShippingInvocations: 0,
          fullCliInvocations: 0,
          artifact: 15657008244,
          artifactSha256: "c1b0a2c41af334378d2cfe29936a8733548897c5f8debb5e2108212ab3d1de72",
        },
        {
          run: 46939774739,
          result:
            "failed before tests/builds/timing: observer cargo zigbuild --version unsupported; cancelled request after terminal",
          timingSamples: 0,
          artifact: 15638041367,
        },
        {
          run: 46925840090,
          result: "failed observer product/host serde artifact ambiguity",
          timingSamples: 0,
        },
        {
          run: 46926357868,
          result: "duplicate cancelled before measurement; partial13test receipts retained",
          timingSamples: 0,
        },
      ],
      performancePolicy:
        "No percentage allowance. A/A reports uncertainty only; no median subtraction. Every functional mismatch holds. Candidate slowing or unresolved uncertainty holds for root review; no equivalence claimed merely from nonsignificance.",
    },
    null,
    2,
  ) + "\n",
);

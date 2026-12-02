/** Pure Cargo JSON schema controls. No Cargo/Rust/product process is launched. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { cargoArtifacts, PACKAGE_ALIAS } from "./cargo.mts";
import { parseManifest } from "./manifest.mts";
import type { Build } from "./manifest.mts";
import { parse, record, sha256 } from "./guards.mts";

const source = "5452bc76eb980a1c5ac56c2b1bd1979f071b3a1e";
const build: Build = { id: "D-C-instruction", packet: "D", side: "C", instrumented: true, manifest_path: "Cargo.candidate.toml", lock_path: "Cargo.candidate.lock", package: "vize_l3_production_profile", target_name: "probe", features: ["direct", "candidate-api", "davinci_harness/instruction-counts"], artifact_features: ["candidate-api", "direct"], feature_graph: {}, target_dir: "/tmp/l3-owner-build/targets/D-C-instruction", expected_source: source,
  metadata_source: { path: "synthetic.json", sha256: sha256("synthetic"), roots: { source: "/synthetic/source", package: "/synthetic/package", cargo_home: "/synthetic/cargo", metadata_target: "/synthetic/target" }, preparation_only: true, receipt_files: [] } };
const status = { code: 0, signal: null, error: null };
function stream(env: unknown): string {
  const executable = `${build.target_dir}/x86_64-unknown-linux-gnu/release/probe`;
  return [
    { reason: "build-script-executed", package_id: "registry+https://github.com/rust-lang/crates.io-index#gungraun-common@0.1.0", linked_libs: [], linked_paths: [], cfgs: [], env, out_dir: `${build.target_dir}/synthetic-build-script` },
    { reason: "compiler-artifact", package_id: `path+file://${PACKAGE_ALIAS}#vize_l3_production_profile@0.0.0`, manifest_path: `${PACKAGE_ALIAS}/Cargo.toml`,
      target: { kind: ["bin"], crate_types: ["bin"], name: "probe", src_path: `${PACKAGE_ALIAS}/src/main.rs`, edition: "2024", doc: true, doctest: false, test: true },
      profile: { opt_level: "3", debuginfo: 0, debug_assertions: false, overflow_checks: false, test: false }, features: ["candidate-api", "direct"], filenames: [executable], executable, fresh: false },
    { reason: "build-finished", success: true },
  ].map((value) => JSON.stringify(value)).join("\n") + "\n";
}
test("Cargo build-script empty ABI VALUE is a valid string", () => assert.equal(cargoArtifacts(stream([["__GUNGRAUN_COMMON_TARGET_ABI", ""]]), status, build).features.length, 2));
test("ordinary nonempty build-script VALUE remains valid", () => assert.equal(cargoArtifacts(stream([["EXAMPLE", "value"]]), status, build).src_path, `${PACKAGE_ALIAS}/src/main.rs`));
test("empty build-script KEY remains invalid", () => assert.throws(() => cargoArtifacts(stream([["", "value"]]), status, build), /env key/));
test("wrong env tuple arity or nonarray remains invalid", () => { for (const value of [[["KEY"]], [["KEY", "value", "extra"]], [{ key: "KEY", value: "value" }]]) assert.throws(() => cargoArtifacts(stream(value), status, build), /env pair/); });
test("nonstring build-script values are never coerced", () => { for (const value of [null, 0, false, [], {}]) assert.throws(() => cargoArtifacts(stream([["KEY", value]]), status, build), /env value/); });

// Explicit optional external raw evidence: absent fixtures grant no actual-run credit.
// When provided, missing/changed evidence is a failure rather than a skipped control.
const actualRoot = process.env.VIZE_L3_ACTUAL_CARGO_EVIDENCE;
test("exact authenticated46993239821 D-C instruction262-row stream parses without alteration", { skip: actualRoot === undefined ? "external authenticated Cargo artifact not provided" : false }, () => {
  if (actualRoot === undefined) throw new Error("explicit external fixture root required");
  const raw = readFileSync(join(actualRoot, "raw/D-C-instruction-build.stdout")), completion = record(parse(readFileSync(join(actualRoot, "raw/D-C-instruction-build.completion.json"), "utf8")));
  assert.equal(sha256(raw), "59bef0568822c402ffc55edc61839942f8b14f85758d878188d915eab4eb5f51");
  assert.equal(record(completion.stdout).sha256, sha256(raw)); assert.deepEqual(completion.status, status);
  assert.equal(raw.toString("utf8").trimEnd().split("\n").length, 262);
  const manifest = parseManifest(parse(readFileSync(join(actualRoot, "manifest.json"), "utf8"))), actualBuild = manifest.builds.find((value) => value.id === "D-C-instruction"); assert.ok(actualBuild);
  assert.deepEqual(cargoArtifacts(raw.toString("utf8"), completion.status, actualBuild), {
    executable: "/tmp/l3-owner-build/targets/D-C-instruction/x86_64-unknown-linux-gnu/release/probe", src_path: "/tmp/l3-owner-build/package/src/main.rs", package_id: "path+file:///tmp/l3-owner-build/package#vize_l3_production_profile@0.0.0",
    filenames: ["/tmp/l3-owner-build/targets/D-C-instruction/x86_64-unknown-linux-gnu/release/probe"], features: ["candidate-api", "direct"], manifest_path: "/tmp/l3-owner-build/package/Cargo.toml",
  });
});

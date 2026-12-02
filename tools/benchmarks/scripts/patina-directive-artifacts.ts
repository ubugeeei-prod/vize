/** Separate the Criterion driver from the normal libraries whose code it measures. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { array, cargoArtifacts, executableArtifact, object, sha256, string } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

export interface DirectiveArtifactEvidence {
  manifestSha256: string;
  bench: JsonObject;
  patina: JsonObject;
  harness: JsonObject;
}

export function directiveArtifacts(stdout: string, source: string, manifest: string, instructionCounts: boolean) {
  assert.match(manifest, /\[\[bench\]\]\s*name = "davinci_markup"\s*harness = false(?:\s|$)/u, "the frozen Criterion driver must retain harness=false");
  const rows = stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(JSON.parse(line))).filter((row) => row.reason === "compiler-artifact");
  const selected = (name: string, packageDirectory: string, relativeSource: string, kind: string, test: boolean, features: string[]): JsonObject => {
    const matches = rows.filter((row) => object(row.target).name === name);
    assert.equal(matches.length, 1, `require exactly one ${name} compiler artifact`);
    const row = matches[0]; assert(row);
    const target = object(row.target), profile = object(row.profile);
    assert(string(row.package_id).startsWith("path+" + pathToFileURL(join(source, packageDirectory)).href + "#"), `foreign package for ${name}`);
    assert.equal(row.manifest_path, join(source, packageDirectory, "Cargo.toml"));
    assert.equal(target.src_path, join(source, relativeSource));
    assert.deepEqual(target.kind, [kind]);
    assert.deepEqual(target.crate_types, [kind === "bench" ? "bin" : "lib"]);
    assert.equal(profile.test, test);
    assert.equal(profile.opt_level, "3");
    assert.equal(profile.debug_assertions, false);
    assert.equal(profile.overflow_checks, false);
    assert.deepEqual(array(row.features).map(string), features);
    assert.equal(row.fresh, false, `the independently clean ${name} build was not executed`);
    if (kind === "lib") assert.equal(row.executable, null);
    else assert.equal(target.test, false, "the custom benchmark must not become a libtest target");
    return row;
  };
  const patina = selected("vize_patina", "crates/vize_patina", "crates/vize_patina/src/lib.rs", "lib", false, []);
  const harness = selected("davinci_harness", "tools/benchmarks/crates/davinci_harness", "tools/benchmarks/crates/davinci_harness/src/lib.rs", "lib", false, instructionCounts ? ["instruction-counts"] : []);
  const bench = selected("davinci_markup", "crates/vize_patina", "crates/vize_patina/benches/davinci_markup.rs", "bench", true, []);
  const artifact = executableArtifact(cargoArtifacts(stdout), "davinci_markup");
  const evidence: DirectiveArtifactEvidence = { manifestSha256: sha256(manifest), bench, patina, harness };
  return { artifact, evidence, harnessFeatures: array(harness.features).map(string) };
}

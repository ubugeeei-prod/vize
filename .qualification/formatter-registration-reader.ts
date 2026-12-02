/** Read the trusted preparation artifact; preserve original receipts on relocation. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { sha256 } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { object } from "./native-cache/cache-campaign-schema.ts";
import { SOURCES, KNOWN_FROZEN_HASHES } from "./registration/prepare-registration.ts";
import { assertFormatterGlobalWrapper } from "./formatter-runtime-schema.ts";
import {
  assertFormatterFileEvidence,
  assertPreparedFormatterArtifact,
} from "./formatter-host-state-schema.ts";
import { globalRegistrationBytes } from "./stats-family16/statistics.ts";

export function readGlobalRegistration(
  directory: string,
  driverRoot: string,
  expectedDriverSource: string,
) {
  assert.match(expectedDriverSource, /^[a-f0-9]{40}$/u);
  const registrationFile = join(directory, "registration.json");
  const registrationBytes = readFileSync(registrationFile);
  const decoded: unknown = JSON.parse(registrationBytes.toString("utf8"));
  assertFormatterGlobalWrapper(decoded);
  const registration = decoded.registration;
  assert(registrationBytes.equals(Buffer.from(globalRegistrationBytes(registration))));
  assert.equal(registration.analysisModuleSha256, KNOWN_FROZEN_HASHES.familyModule);
  assert.equal(sha256(join(directory, "manifest.json")), registration.freezeManifestSha256);
  assert.equal(
    readFileSync(join(directory, "SHA256SUMS"), "utf8"),
    `${registration.freezeManifestSha256}  manifest.json\n${sha256(registrationFile)}  registration.json\n`,
  );
  const manifest: unknown = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
  object(manifest, "preparation manifest required");
  assert.equal(manifest.schema, "vize.formatter-registration-preparation");
  assert.equal(manifest.version, 1);
  object(manifest.pipeline, "source pipeline required");
  assert.deepEqual(manifest.pipeline.sources, SOURCES);
  object(manifest.pipeline.driver, "exact driver inspection required");
  assert.equal(manifest.pipeline.driver.sourceSha, expectedDriverSource);
  for (const variant of registration.variants) {
    assert.equal(variant.binding.driverSourceSha, expectedDriverSource);
    assert.equal(variant.binding.baselineSourceSha, SOURCES.base.sha);
    assert.equal(variant.binding.candidateSourceSha, SOURCES[variant.variant].sha);
  }
  const git = (args: string[]) =>
    execFileSync("git", args, { cwd: driverRoot, encoding: "utf8" }).trim();
  assert.equal(git(["rev-parse", "HEAD"]), expectedDriverSource);
  assert.equal(git(["rev-parse", "HEAD^{tree}"]), manifest.pipeline.driver.treeSha);
  assert.equal(git(["status", "--porcelain", "--untracked-files=all"]), "");
  object(manifest.frozenFiles, "frozen executed file bindings required");
  object(manifest.frozenFiles.observationHelper, "known helper binding required");
  const helperPath = manifest.frozenFiles.observationHelper.path;
  const suffix = `${sep}tools${sep}benchmarks${sep}scripts${sep}pr-performance-observation-evidence.ts`;
  assert(typeof helperPath === "string" && helperPath.endsWith(suffix));
  const originalRoot = helperPath.slice(0, -suffix.length);
  object(manifest.correctnessAndWorkloadProtocol, "frozen correctness/workload protocol required");
  object(
    manifest.correctnessAndWorkloadProtocol.additionalExecutedFiles,
    "all executed controller dependencies required",
  );
  const bindings = [
    ...Object.entries(manifest.frozenFiles),
    ...Object.entries(manifest.correctnessAndWorkloadProtocol.additionalExecutedFiles).map(
      ([name, binding]) => [`additional:${name}`, binding] as const,
    ),
  ];
  const relocated: { role: string; original: string; actual: string; sha256: string }[] = [];
  for (const [role, unknownBinding] of bindings) {
    object(unknownBinding, "file binding required");
    assert(typeof unknownBinding.path === "string" && typeof unknownBinding.sha256 === "string");
    const local = relative(originalRoot, unknownBinding.path);
    assert(local && !isAbsolute(local) && local !== ".." && !local.startsWith(`..${sep}`));
    const actual = resolve(driverRoot, local);
    assert.equal(sha256(actual), unknownBinding.sha256, `executed ${role} code changed`);
    const known = KNOWN_FROZEN_HASHES[role as keyof typeof KNOWN_FROZEN_HASHES];
    if (known) assert.equal(unknownBinding.sha256, known);
    relocated.push({ role, original: unknownBinding.path, actual, sha256: unknownBinding.sha256 });
  }
  return { registration, manifest, registrationSha256: sha256(registrationFile), relocated };
}

export function verifyRelocatedFormatterArtifact(
  manifest: Record<string, unknown>,
  variant: "base" | "F4" | "F5",
  owner: string,
) {
  assert(Array.isArray(manifest.artifacts));
  assert.equal(manifest.artifacts.length, 3, "all three prepared artifacts required");
  const seen = new Set<string>();
  let artifact: Record<string, unknown> | undefined;
  for (const raw of manifest.artifacts) {
    const row: unknown = raw;
    object(row, "artifact binding required");
    assert(row.variant === "base" || row.variant === "F4" || row.variant === "F5");
    assert(!seen.has(row.variant), "duplicate prepared artifact variant");
    seen.add(row.variant);
    assertPreparedFormatterArtifact(row, row.variant);
    if (row.variant === variant) artifact = row;
  }
  assert(artifact, "prepared artifact missing");
  assert(typeof artifact.owner === "string");
  assertFormatterFileEvidence(artifact.payload, join(artifact.owner, "payload.json"));
  assert.equal(sha256(join(owner, "payload.json")), artifact.payload.sha256);
  assert.equal(statSync(join(owner, "payload.json")).size, artifact.payload.bytes);
  object(artifact.files, "original executable/receipt/log hashes required");
  assert.deepEqual(Object.keys(artifact.files).sort(), [
    "build.json",
    "build.json.stderr.txt",
    "build.json.stdout.jsonl",
    "vize",
  ]);
  for (const [name, binding] of Object.entries(artifact.files)) {
    assertFormatterFileEvidence(binding, join(artifact.owner, name));
    assert.equal(sha256(join(owner, name)), binding.sha256);
    assert.equal(statSync(join(owner, name)).size, binding.bytes);
  }
  assertFormatterFileEvidence(artifact.files.vize, join(artifact.owner, "vize"));
  return {
    path: join(owner, "vize"),
    sha256: artifact.files.vize.sha256,
    bytes: artifact.files.vize.bytes,
    originalArtifact: artifact,
  };
}

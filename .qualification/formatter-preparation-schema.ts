/** Complete preparation JSON boundary, before relocation, copying or host effects.
 * Validates the original objects in place; never rewrites keys or evidence bytes.
 * Actual files, clean driver checkout and upload custody remain reader duties. */
import assert from "node:assert/strict";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  assertFormatterFileEvidence,
  assertPreparedFormatterArtifact,
} from "./formatter-host-state-schema.ts";
import { assertFormatterGlobalRegistration } from "./formatter-runtime-schema.ts";
import { encoded, exactKeys, object, sha } from "./native-cache/cache-campaign-schema.ts";
import { KNOWN_FROZEN_HASHES, SOURCES, SOURCE_LOCKS } from "./registration/prepare-registration.ts";
import { POLICY, sha256, type GlobalRegistration } from "./stats-family16/statistics.ts";

export const FORMATTER_FROZEN_ROLE_PATHS = {
  familyModule: ".qualification/stats-family16/statistics.ts",
  generator: "tools/benchmarks/scripts/generate.mjs",
  observationHelper: "tools/benchmarks/scripts/pr-performance-observation-evidence.ts",
  cacheHelper: "tools/benchmarks/scripts/pr-performance-invocation-cache.ts",
  nativeArtifactVerifier: ".qualification/verify-normal-artifact.ts",
  transport: ".qualification/formatter-invocation.ts",
  protocol: ".qualification/formatter-triplet-preregistration.md",
  formatterBuilder: ".qualification/build-formatter-artifact.ts",
  collector: ".qualification/formatter-collection.ts",
  registrationHelper: ".qualification/registration/prepare-registration.ts",
  orchestration: ".github/workflows/pr-performance-observation.yml",
  inputPreparation: ".qualification/formatter-inputs.ts",
  measurementController: ".qualification/formatter-driver.ts",
} as const;
export const FORMATTER_EXTRA_FILE_PATHS = {
  "formatter-host.ts": ".qualification/formatter-host.ts",
  "formatter-calibration.ts": ".qualification/formatter-calibration.ts",
  "formatter-campaign-collect.ts": ".qualification/formatter-campaign-collect.ts",
  "formatter-registration-reader.ts": ".qualification/formatter-registration-reader.ts",
  "formatter-packet.ts": ".qualification/formatter-packet.ts",
  "formatter-input-contract.ts": ".qualification/formatter-input-contract.ts",
  "formatter-runtime-schema.ts": ".qualification/formatter-runtime-schema.ts",
  "formatter-host-state-schema.ts": ".qualification/formatter-host-state-schema.ts",
  "stats-family16/protocol-guards.ts": ".qualification/stats-family16/protocol-guards.ts",
  "native-cache/cache-campaign-schema.ts": ".qualification/native-cache/cache-campaign-schema.ts",
  "formatter-physical-roots.ts": ".qualification/formatter-physical-roots.ts",
  "formatter-plan-binding.ts": ".qualification/formatter-plan-binding.ts",
  "formatter-preparation-schema.ts": ".qualification/formatter-preparation-schema.ts",
} as const;
const PURPOSE =
  "prospective family16 registration only; not a correctness/performance qualification verdict";
const CUSTODY =
  "caller uploads this artifact with trusted custody before either B; host calibration plans freeze separately before own B";
const ASSUMPTION_SCOPE =
  "prospectively accepted conditional assumptions, not empirical proof; all registered diagnostics may add HOLD";
const REGISTRATION_HELPER_SHA = "40c0308e73c78b618ade4e9a04b0cb73c1597fac1583829cf56fd401a7c27a39";
const PROTOCOL_GUARD_SHA = "124bea9d804c57b96b5d2c74a4dc79c2be117b4349116fc4c3ad623920d0c44e";
type FileEvidence = { path: string; bytes: number; sha256: string };
export type FormatterPreparationWorkloads = Record<
  "c2" | "optional-observer",
  { definitionSha256: string; configContextSha256: string; sfcCount: 1000 }
>;
export type FormatterPreparationManifest = {
  schema: "vize.formatter-registration-preparation";
  version: 1;
  purpose: typeof PURPOSE;
  policy: typeof POLICY;
  pipeline: {
    driver: { sourceSha: string; treeSha: string; clean: true };
    sources: typeof SOURCES;
  };
  sourceLocks: typeof SOURCE_LOCKS;
  frozenFiles: Record<keyof typeof FORMATTER_FROZEN_ROLE_PATHS, FileEvidence>;
  artifacts: Record<string, unknown>[];
  correctnessAndWorkloadProtocol: {
    correctnessProtocolSha256: string;
    workloads: FormatterPreparationWorkloads;
    inputManifestSha256: string;
    providerInventorySha256: string;
    assumptions: {
      noCarryoverAccepted: true;
      cltAndNoDominantStratumAccepted: true;
      scope: typeof ASSUMPTION_SCOPE;
    };
    additionalExecutedFiles: Record<keyof typeof FORMATTER_EXTRA_FILE_PATHS, FileEvidence>;
  };
  workloadGeneratorSha256: string;
  custody: typeof CUSTODY;
};

function fields(
  value: unknown,
  names: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  object(value, `${label} must be an object`);
  exactKeys(value, [...names], `${label} has missing/unknown fields`);
}
function hash(value: unknown, label: string): asserts value is string {
  assert(typeof value === "string" && /^[a-f0-9]{64}$/u.test(value), label);
}
function source(value: unknown, label: string): asserts value is string {
  assert(typeof value === "string" && /^[a-f0-9]{40}$/u.test(value), label);
}
function absolute(value: unknown, label: string): asserts value is string {
  assert(
    typeof value === "string" &&
      !value.includes("\0") &&
      isAbsolute(value) &&
      value === resolve(value),
    label,
  );
}

export function assertFormatterPreparationManifest(
  value: unknown,
  registration: GlobalRegistration,
  expectedDriverSource: string,
): asserts value is FormatterPreparationManifest {
  assertFormatterGlobalRegistration(registration);
  source(expectedDriverSource, "exact driver source required");
  fields(
    value,
    [
      "schema",
      "version",
      "purpose",
      "policy",
      "pipeline",
      "sourceLocks",
      "frozenFiles",
      "artifacts",
      "correctnessAndWorkloadProtocol",
      "workloadGeneratorSha256",
      "custody",
    ],
    "preparation manifest",
  );
  assert.equal(value.schema, "vize.formatter-registration-preparation");
  assert.equal(value.version, 1);
  assert.equal(value.purpose, PURPOSE);
  assert.deepEqual(value.policy, POLICY, "complete frozen family16 policy changed");
  assert.equal(value.custody, CUSTODY);
  assert.equal(value.workloadGeneratorSha256, KNOWN_FROZEN_HASHES.generator);
  assert.deepEqual(value.sourceLocks, SOURCE_LOCKS, "four source locks changed");
  fields(value.pipeline, ["driver", "sources"], "source pipeline");
  assert.deepEqual(value.pipeline.sources, SOURCES, "exact source/tree pipeline changed");
  fields(value.pipeline.driver, ["sourceSha", "treeSha", "clean"], "driver inspection");
  source(value.pipeline.driver.sourceSha, "invalid driver source");
  source(value.pipeline.driver.treeSha, "invalid driver tree");
  assert.equal(value.pipeline.driver.sourceSha, expectedDriverSource);
  assert.equal(value.pipeline.driver.clean, true);

  fields(value.frozenFiles, Object.keys(FORMATTER_FROZEN_ROLE_PATHS), "frozen roles");
  object(value.frozenFiles.observationHelper, "observation helper binding must be an object");
  const helperPath = value.frozenFiles.observationHelper.path;
  absolute(helperPath, "observation helper must have a normalized absolute path");
  const originalRoot = dirname(dirname(dirname(dirname(helperPath))));
  assert.equal(helperPath, join(originalRoot, FORMATTER_FROZEN_ROLE_PATHS.observationHelper));
  for (const [role, local] of Object.entries(FORMATTER_FROZEN_ROLE_PATHS)) {
    const binding: unknown = value.frozenFiles[role];
    assertFormatterFileEvidence(binding, join(originalRoot, local));
    assert(binding.bytes > 0, `empty executed source ${role}`);
  }
  for (const role of [
    "familyModule",
    "generator",
    "observationHelper",
    "cacheHelper",
    "nativeArtifactVerifier",
  ] as const) {
    const binding: unknown = value.frozenFiles[role];
    assertFormatterFileEvidence(binding, join(originalRoot, FORMATTER_FROZEN_ROLE_PATHS[role]));
    assert.equal(binding.sha256, KNOWN_FROZEN_HASHES[role], `known frozen ${role} hash changed`);
  }
  const module = value.frozenFiles.familyModule;
  assertFormatterFileEvidence(module, join(originalRoot, FORMATTER_FROZEN_ROLE_PATHS.familyModule));
  assert.equal(module.sha256, registration.analysisModuleSha256);
  const helper = value.frozenFiles.registrationHelper;
  assertFormatterFileEvidence(
    helper,
    join(originalRoot, FORMATTER_FROZEN_ROLE_PATHS.registrationHelper),
  );
  assert.equal(helper.sha256, REGISTRATION_HELPER_SHA);

  assert(Array.isArray(value.artifacts), "three prepared artifacts must be an array");
  assert.equal(value.artifacts.length, 3, "all three prepared artifacts required");
  const owners: string[] = [],
    sourceRoots: string[] = [];
  for (const [index, variant] of (["base", "F4", "F5"] as const).entries()) {
    const artifact: unknown = value.artifacts[index];
    assertPreparedFormatterArtifact(artifact, variant);
    absolute(artifact.owner, "normalized artifact owner required");
    absolute(artifact.sourceRoot, "normalized source root required");
    owners.push(artifact.owner);
    sourceRoots.push(artifact.sourceRoot);
    object(artifact.files, "prepared executable files required");
    assertFormatterFileEvidence(artifact.files.vize, join(artifact.owner, "vize"));
    for (const registered of registration.variants) {
      assert.equal(registered.binding.driverSourceSha, expectedDriverSource);
      assert.equal(registered.binding.baselineSourceSha, SOURCES.base.sha);
      assert.equal(registered.binding.candidateSourceSha, SOURCES[registered.variant].sha);
      if (variant === "base")
        assert.equal(artifact.files.vize.sha256, registered.binding.baselineExecutableSha256);
      else if (registered.variant === variant)
        assert.equal(artifact.files.vize.sha256, registered.binding.candidateExecutableSha256);
    }
    if (index > 0) {
      object(value.artifacts[0], "prepared baseline artifact required");
      assert.deepEqual(
        artifact.recipe,
        value.artifacts[0].recipe,
        "artifact compiler recipes differ",
      );
    }
  }
  assert.equal(new Set(owners).size, 3, "distinct artifact owners required");
  assert.equal(new Set(sourceRoots).size, 3, "distinct source roots required");

  const correctness = value.correctnessAndWorkloadProtocol;
  fields(
    correctness,
    [
      "correctnessProtocolSha256",
      "workloads",
      "inputManifestSha256",
      "providerInventorySha256",
      "assumptions",
      "additionalExecutedFiles",
    ],
    "correctness/workload protocol",
  );
  hash(correctness.correctnessProtocolSha256, "invalid correctness protocol hash");
  const protocol = value.frozenFiles.protocol;
  assertFormatterFileEvidence(protocol, join(originalRoot, FORMATTER_FROZEN_ROLE_PATHS.protocol));
  assert.equal(
    correctness.correctnessProtocolSha256,
    protocol.sha256,
    "protocol file/hash mismatch",
  );
  hash(correctness.inputManifestSha256, "invalid input manifest hash");
  hash(correctness.providerInventorySha256, "invalid complete provider inventory hash");
  fields(correctness.workloads, ["c2", "optional-observer"], "registered workloads");
  for (const workload of ["c2", "optional-observer"] as const) {
    const row: unknown = correctness.workloads[workload];
    fields(row, ["definitionSha256", "configContextSha256", "sfcCount"], "registered workload");
    hash(row.definitionSha256, "invalid workload definition hash");
    hash(row.configContextSha256, "invalid config context hash");
    assert.equal(row.sfcCount, 1000);
    const definition = { args: ["fmt", "*.vue", "--check"], count: 1000, context: workload };
    assert.equal(
      row.definitionSha256,
      sha(encoded(definition)),
      "unchanged workload definition hash required",
    );
  }
  fields(
    correctness.assumptions,
    ["noCarryoverAccepted", "cltAndNoDominantStratumAccepted", "scope"],
    "prospective assumptions",
  );
  assert.equal(correctness.assumptions.noCarryoverAccepted, true);
  assert.equal(correctness.assumptions.cltAndNoDominantStratumAccepted, true);
  assert.equal(correctness.assumptions.scope, ASSUMPTION_SCOPE);
  fields(
    correctness.additionalExecutedFiles,
    Object.keys(FORMATTER_EXTRA_FILE_PATHS),
    "additional executed files",
  );
  for (const [name, local] of Object.entries(FORMATTER_EXTRA_FILE_PATHS)) {
    const binding: unknown = correctness.additionalExecutedFiles[name];
    assertFormatterFileEvidence(binding, join(originalRoot, local));
    assert(binding.bytes > 0, `empty additional executed source ${name}`);
  }
  const guard = correctness.additionalExecutedFiles["stats-family16/protocol-guards.ts"];
  assertFormatterFileEvidence(
    guard,
    join(originalRoot, FORMATTER_EXTRA_FILE_PATHS["stats-family16/protocol-guards.ts"]),
  );
  assert.equal(guard.sha256, PROTOCOL_GUARD_SHA);
  assert.equal(
    sha256(JSON.stringify(value, null, 2) + "\n"),
    registration.freezeManifestSha256,
    "preparation manifest bytes differ from global registration",
  );
}

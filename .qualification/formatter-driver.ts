/** Qualification-only orchestration. Dispatch requires the reviewed protocol hash. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { realpathSync } from "node:fs";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { freezeFormatterVariant, type CalibrationOptions } from "./formatter-calibration.ts";
import { collectFormatterVariant } from "./formatter-campaign-collect.ts";
import { prepareFormatterInputs, type InputManifest } from "./formatter-inputs.ts";
import { readGlobalRegistration } from "./formatter-registration-reader.ts";
import { object } from "./native-cache/cache-campaign-schema.ts";
import {
  prepareRegistration,
  makeOsSeedSource,
  type FrozenFiles,
  type FreezeInput,
} from "./registration/prepare-registration.ts";
import * as family16 from "./stats-family16/statistics.ts";
import { assessProtocolGuards } from "./stats-family16/protocol-guards.ts";

function required(name: string) {
  const value = process.env[name];
  assert(value, `missing ${name}`);
  return value;
}
const repoFile = (root: string, file: string) => ({
  path: join(root, file),
  sha256: sha256(join(root, file)),
});

export async function formatterDriver(mode: string) {
  const workspace = resolve(required("GITHUB_WORKSPACE"));
  const driver = join(workspace, "driver"),
    driverSource = required("QUALIFICATION_DRIVER_SHA");
  assert.match(driverSource, /^[a-f0-9]{40}$/u);
  const approvedProtocol = required("APPROVED_PROTOCOL_SHA");
  assert.match(approvedProtocol, /^[a-f0-9]{64}$/u);
  const protocol = ".qualification/formatter-triplet-preregistration.md";
  assert.equal(sha256(join(driver, protocol)), approvedProtocol, "unreviewed protocol");
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: driver, encoding: "utf8" }).trim(),
    driverSource,
  );
  if (mode === "verify-protocol") return;
  const inputArtifact = join(workspace, "input-artifact"),
    globalDirectory = join(workspace, "registration");
  if (mode === "prepare-inputs") {
    const require = createRequire(join(driver, "tests", "package.json"));
    const vue = dirname(realpathSync(require.resolve("vue/package.json")));
    await prepareFormatterInputs(inputArtifact, vue);
    return;
  }
  if (mode === "register") {
    const inputManifestFile = join(inputArtifact, "manifest.json");
    const inputRaw: unknown = JSON.parse(readFileSync(inputManifestFile, "utf8"));
    object(inputRaw, "input artifact required");
    assert.equal(inputRaw.schema, "vize.formatter-inputs");
    const input = inputRaw as unknown as InputManifest;
    const frozenFiles: FrozenFiles = {
      familyModule: repoFile(driver, ".qualification/stats-family16/statistics.ts"),
      generator: repoFile(driver, "tools/benchmarks/scripts/generate.mjs"),
      observationHelper: repoFile(
        driver,
        "tools/benchmarks/scripts/pr-performance-observation-evidence.ts",
      ),
      cacheHelper: repoFile(driver, "tools/benchmarks/scripts/pr-performance-invocation-cache.ts"),
      nativeArtifactVerifier: repoFile(driver, ".qualification/verify-normal-artifact.ts"),
      transport: repoFile(driver, ".qualification/formatter-invocation.ts"),
      protocol: repoFile(driver, protocol),
      formatterBuilder: repoFile(driver, ".qualification/build-formatter-artifact.ts"),
      collector: repoFile(driver, ".qualification/formatter-collection.ts"),
      registrationHelper: repoFile(driver, ".qualification/registration/prepare-registration.ts"),
      orchestration: repoFile(driver, ".github/workflows/pr-performance-observation.yml"),
      inputPreparation: repoFile(driver, ".qualification/formatter-inputs.ts"),
      measurementController: repoFile(driver, ".qualification/formatter-driver.ts"),
    };
    const freezeManifest: FreezeInput & Record<string, unknown> = {
      correctnessProtocolSha256: approvedProtocol,
      workloads: {
        c2: {
          definitionSha256: input.corpora.c2.definitionSha256,
          configContextSha256: input.corpora.c2.configContextSha256,
          sfcCount: 1000,
        },
        "optional-observer": {
          definitionSha256: input.corpora["optional-observer"].definitionSha256,
          configContextSha256: input.corpora["optional-observer"].configContextSha256,
          sfcCount: 1000,
        },
      },
      inputManifestSha256: sha256(inputManifestFile),
      providerInventorySha256: input.vue.inventory.sha256,
      assumptions: {
        noCarryoverAccepted: true,
        cltAndNoDominantStratumAccepted: true,
        scope:
          "prospectively accepted conditional assumptions, not empirical proof; all registered diagnostics may add HOLD",
      },
      additionalExecutedFiles: Object.fromEntries(
        [
          "formatter-host.ts",
          "formatter-calibration.ts",
          "formatter-campaign-collect.ts",
          "formatter-registration-reader.ts",
          "formatter-packet.ts",
          "stats-family16/protocol-guards.ts",
          "native-cache/cache-campaign-schema.ts",
        ].map((name) => [name, repoFile(driver, `.qualification/${name}`)]),
      ),
    };
    const prepared = await prepareRegistration(
      {
        driverRoot: driver,
        driverSourceSha: driverSource,
        sourceRoots: {
          base: join(workspace, "sources", "base"),
          F4: join(workspace, "sources", "F4"),
          F5: join(workspace, "sources", "F5"),
        },
        artifactOwners: {
          base: join(workspace, "binaries", "base"),
          F4: join(workspace, "binaries", "F4"),
          F5: join(workspace, "binaries", "F5"),
        },
        frozenFiles,
        freezeManifest,
        outputDirectory: globalDirectory,
        neitherCandidateHasStarted: true,
      },
      { drawSeed: makeOsSeedSource() },
    );
    process.stdout.write(`Immutable pre-B global registration ${prepared.registrationSha256}\n`);
    return;
  }
  if (mode === "freeze" || mode === "collect") {
    const variant = required("FORMATTER_VARIANT");
    assert(variant === "F4" || variant === "F5");
    const options: CalibrationOptions = {
      variant,
      globalDirectory,
      driverRoot: driver,
      driverSource,
      baseArtifact: join(workspace, "binaries", "base"),
      candidateArtifact: join(workspace, "binaries", "head"),
      inputArtifact,
      output: join(workspace, `formatter-${variant}`),
    };
    if (mode === "freeze") await freezeFormatterVariant(options);
    else
      await collectFormatterVariant({
        ...options,
        immutablePlanDirectory: join(workspace, "immutable-plan"),
        globalArtifactId: required("GLOBAL_ARTIFACT_ID"),
        planArtifactId: required("PLAN_ARTIFACT_ID"),
      });
    return;
  }
  if (mode === "analyze") {
    const global = readGlobalRegistration(globalDirectory, driver, driverSource);
    const plans: family16.VariantPlan[] = [],
      cohorts: family16.Cohort[] = [],
      rawArtifacts: unknown[] = [];
    for (const variant of ["F4", "F5"] as const) {
      const owner = join(workspace, `cohort-${variant}`);
      const planRaw: unknown = JSON.parse(readFileSync(join(owner, "variant-plan.json"), "utf8"));
      object(planRaw, "variant plan required");
      object(planRaw.plan, "plan required");
      assert.deepEqual(planRaw.policy, family16.POLICY);
      const plan = planRaw.plan as unknown as family16.VariantPlan;
      family16.validateVariantPlan(plan);
      assert.equal(
        readFileSync(join(owner, "variant-plan.json"), "utf8"),
        family16.variantPlanBytes(plan),
      );
      assert.equal(plan.variant, variant);
      plans.push(plan);
      const cohortRaw: unknown = JSON.parse(readFileSync(join(owner, "cohort.json"), "utf8"));
      object(cohortRaw, "complete cohort required");
      assert.equal(cohortRaw.variant, variant);
      cohorts.push(cohortRaw as unknown as family16.Cohort);
      const rawReceipt: unknown = JSON.parse(
        readFileSync(join(owner, "raw-artifact-receipt.json"), "utf8"),
      );
      object(rawReceipt, "complete raw archive binding required");
      assert.equal(rawReceipt.variant, variant);
      assert.equal(rawReceipt.driverSource, driverSource);
      assert.equal(rawReceipt.runId, required("GITHUB_RUN_ID"));
      assert.equal(rawReceipt.attempt, required("GITHUB_RUN_ATTEMPT"));
      assert(typeof rawReceipt.artifactId === "string" && /^\d+$/u.test(rawReceipt.artifactId));
      assert(
        typeof rawReceipt.archiveSha256 === "string" &&
          /^[a-f0-9]{64}$/u.test(rawReceipt.archiveSha256),
      );
      rawArtifacts.push(rawReceipt);
    }
    const family = family16.createFamilyPlan(global.registration, plans);
    const primaryAssessment = family16.analyzeFamily(family, cohorts);
    const guarded = assessProtocolGuards({ family, cohorts, primaryAssessment }, family16);
    const out = join(workspace, "formatter-assessment");
    mkdirSync(out);
    writeJson(join(out, "primary-assessment.json"), primaryAssessment);
    writeJson(join(out, "protocol-guards.json"), guarded);
    await family16.archiveFamilyPlan(join(out, "family-reconciliation.json"), family);
    writeJson(join(out, "decision.json"), {
      overallStatus: guarded.overallStatus,
      globalRegistrationSha256: global.registrationSha256,
      scope:
        "approximate host-period arithmetic means; no universal/tail/equivalence/whole-Davinci completion claim",
      primarySha256: sha256(join(out, "primary-assessment.json")),
      guardsSha256: sha256(join(out, "protocol-guards.json")),
      rawArtifacts,
      unresolvedSeparateReadinessEvidence: [
        "fresh110deterministic exact-source rows at609/F4/F5",
        "complete supported-superset source/CLI parity",
        "ordinary final-source CI",
        "product/main/Davinci completion gates",
      ],
    });
    if (guarded.overallStatus !== "SUPPORTED_APPROXIMATELY") process.exitCode = 1;
    return;
  }
  if (mode === "cohort-index") {
    const variant = required("FORMATTER_VARIANT");
    assert(variant === "F4" || variant === "F5");
    const artifactId = required("RAW_ARTIFACT_ID");
    assert.match(artifactId, /^\d+$/u);
    const owner = join(workspace, `formatter-${variant}`),
      target = join(workspace, `cohort-${variant}`);
    mkdirSync(target);
    copyFileSync(join(owner, "variant-plan.json"), join(target, "variant-plan.json"));
    copyFileSync(join(owner, "collection", "cohort.json"), join(target, "cohort.json"));
    copyFileSync(
      join(owner, "collection", "cohort-metadata.json"),
      join(target, "cohort-metadata.json"),
    );
    const archive = join(workspace, `formatter-${variant}-raw.tgz`);
    writeJson(join(target, "raw-artifact-receipt.json"), {
      variant,
      driverSource,
      runId: required("GITHUB_RUN_ID"),
      attempt: required("GITHUB_RUN_ATTEMPT"),
      artifactId,
      archiveSha256: sha256(archive),
      archiveBytes: statSync(archive).size,
      artifactDigest: required("RAW_ARTIFACT_DIGEST"),
      interpretation: "complete raw archive binding; original cohort/plan bytes copied unchanged",
    });
    return;
  }
  throw new Error(`unknown formatter qualification mode: ${mode}`);
}

if (import.meta.main) {
  const mode = process.argv[2] ?? "missing";
  try {
    await formatterDriver(mode);
  } catch (error: unknown) {
    const owner = join(
      resolve(process.env.GITHUB_WORKSPACE ?? process.cwd()),
      "formatter-assessment",
    );
    mkdirSync(owner, { recursive: true });
    writeJson(join(owner, `HOLD-${mode}.json`), {
      overallStatus: "HOLD",
      phase: mode,
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : String(error),
      interpretation:
        "failed/incomplete protocol; preserve every existing raw artifact, no automatic retry or qualification fallback",
    });
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

/** Fixed registered collection only, after both preparation and own-plan upload. */
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import {
  observationEnvironment,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import type { CalibrationOptions } from "./formatter-calibration.ts";
import { collectRole } from "./formatter-collection.ts";
import { restoreFormatterHost, verifyFormatterHost } from "./formatter-host.ts";
import { runFormatterInvocation } from "./formatter-invocation.ts";
import { formatterPacket } from "./formatter-packet.ts";
import {
  formatterCorpusInventory,
  formatterVueInventory,
  copyFormatterInputDirectory,
} from "./formatter-inputs.ts";
import { assertPhysicalFormatterDirectory } from "./formatter-physical-roots.ts";
import { withFormatterRegisteredPlan } from "./formatter-plan-binding.ts";
import { assertFormatterPlanWrapper } from "./formatter-runtime-schema.ts";
import { assertFrozenFormatterState } from "./formatter-host-state-schema.ts";
import {
  readGlobalRegistration,
  verifyRelocatedFormatterArtifact,
} from "./formatter-registration-reader.ts";
import { object, strings } from "./native-cache/cache-campaign-schema.ts";
import { variantPlanBytes, type Custody, type Observation } from "./stats-family16/statistics.ts";

export async function collectFormatterVariant(
  options: CalibrationOptions & {
    immutablePlanDirectory: string;
    globalArtifactId: string;
    planArtifactId: string;
  },
) {
  for (const id of [options.globalArtifactId, options.planArtifactId]) assert.match(id, /^\d+$/u);
  const global = readGlobalRegistration(
    options.globalDirectory,
    options.driverRoot,
    options.driverSource,
  );
  const frozen = options.immutablePlanDirectory;
  for (const name of ["variant-plan.json", "host-plan-manifest.json", "freeze-receipt.json"])
    assert(
      readFileSync(join(frozen, name)).equals(readFileSync(join(options.output, name))),
      "in-place calibration plan differs from its immutable uploaded artifact",
    );
  const wrapped: unknown = JSON.parse(readFileSync(join(frozen, "variant-plan.json"), "utf8"));
  assertFormatterPlanWrapper(wrapped);
  const plan = wrapped.plan;
  assert.equal(plan.variant, options.variant);
  assert.equal(plan.globalRegistrationSha256, global.registrationSha256);
  assert.equal(readFileSync(join(frozen, "variant-plan.json"), "utf8"), variantPlanBytes(plan));
  return await withFormatterRegisteredPlan(plan, global.registration, async () => {
    assertPhysicalFormatterDirectory(options.output);
    assert.equal(sha256(join(frozen, "host-plan-manifest.json")), plan.hostManifestSha256);
    const unknownState: unknown = JSON.parse(
      readFileSync(join(frozen, "host-plan-manifest.json"), "utf8"),
    );
    assertFrozenFormatterState(unknownState);
    const state = unknownState;
    assert.equal(state.variant, options.variant);
    assert.equal(state.globalRegistrationSha256, global.registrationSha256);
    const registered = global.registration.variants.find(
      (value) => value.variant === options.variant,
    );
    assert(registered);
    assert.deepEqual(plan.binding, registered.binding);
    const baseline = verifyRelocatedFormatterArtifact(
      global.manifest,
      "base",
      options.baseArtifact,
    );
    const candidate = verifyRelocatedFormatterArtifact(
      global.manifest,
      options.variant,
      options.candidateArtifact,
    );
    assert.equal(baseline.sha256, plan.binding.baselineExecutableSha256);
    assert.equal(candidate.sha256, plan.binding.candidateExecutableSha256);
    object(global.manifest.correctnessAndWorkloadProtocol, "registered methodology required");
    assert.equal(
      state.inputManifestSha256,
      global.manifest.correctnessAndWorkloadProtocol.inputManifestSha256,
    );
    assert.deepEqual(
      state.baseline,
      baseline,
      "frozen baseline differs from verified relocated artifact",
    );
    assert.deepEqual(
      state.candidate,
      candidate,
      "frozen candidate differs from verified relocated artifact",
    );
    for (const cell of plan.cells) {
      const reference: unknown = state.references[`${cell.workload}/${cell.lane}`];
      object(reference, "validated calibration reference required");
      assert.equal(
        cell.repetitions,
        reference.repetitions,
        "schedule changed frozen calibration repetitions",
      );
      assert.equal(cell.expectedExitCode, 1);
    }
    object(
      global.manifest.correctnessAndWorkloadProtocol.assumptions,
      "prospectively accepted approximate assumptions required",
    );
    assert.equal(
      global.manifest.correctnessAndWorkloadProtocol.assumptions.noCarryoverAccepted,
      true,
    );
    assert.equal(
      global.manifest.correctnessAndWorkloadProtocol.assumptions.cltAndNoDominantStratumAccepted,
      true,
    );
    restoreFormatterHost(state.host);
    const jobStart = Number(process.env.FORMATTER_JOB_START_SECONDS);
    assert(Number.isSafeInteger(jobStart) && jobStart > 0, "actual job-start clock required");
    const setupElapsedMs = Date.now() - jobStart * 1000;
    assert(
      setupElapsedMs >= 0 && setupElapsedMs <= 8 * 60_000,
      "fixed8minute setup/freeze cap exceeded; HOLD before B",
    );
    const collectionDeadlineMs = performance.now() + 70 * 60_000;
    const collection = join(options.output, "collection");
    assert(!existsSync(collection), "no collection retry or overwrite");
    mkdirSync(collection);
    const providerBefore = formatterVueInventory(state.inputs.provider, options.output);
    assert.equal(providerBefore.sha256, state.inputs.manifest.vue.inventory.sha256);
    assert.equal(
      providerBefore.sha256,
      global.manifest.correctnessAndWorkloadProtocol.providerInventorySha256,
    );
    writeJson(join(collection, "provider-before-B.json"), providerBefore);
    const correctness: unknown[] = [];
    for (const cell of plan.cells) {
      const key = `${cell.workload}/${cell.lane}`,
        reference: unknown = state.references[key];
      object(reference, "frozen baseline reference required");
      strings(reference.changed, "changed file identities required");
      object(reference.baselineWrite, "baseline write result required");
      object(reference.baselineWrite.inventory, "complete baseline output inventory required");
      const context = state.inputs.contexts[cell.workload];
      assert(context);
      assert.equal(
        formatterCorpusInventory(context.input, options.output).sha256,
        context.inventory.sha256,
      );
      const env = observationEnvironment(cell.lane === "1t" ? 1 : "max");
      const cpuList =
        cell.lane === "1t" ? state.host.singleThreadCpuList : state.host.maximumCpuList;
      for (const role of ["A2", "B"] as const) {
        assert(
          performance.now() < collectionDeadlineMs,
          "fixed collection deadline; incomplete is HOLD",
        );
        const owner = join(collection, "write-witnesses", cell.workload, cell.lane, role);
        const input = join(owner, "input");
        copyFormatterInputDirectory({
          source: context.input,
          sourceOwner: options.output,
          destination: input,
          destinationOwner: options.output,
          kind: "corpus",
        });
        const binary = role === "B" ? candidate : baseline;
        assert(
          performance.now() < collectionDeadlineMs,
          "fixed deadline after witness setup; incomplete cohort is HOLD",
        );
        const run = runFormatterInvocation({
          executable: "/usr/bin/taskset",
          args: ["--cpu-list", cpuList, binary.path, "fmt", "*.vue", "--write"],
          cwd: input,
          env,
          rawDir: join(owner, "raw"),
          timeoutMs: 120000,
          deadlineMs: collectionDeadlineMs,
        });
        const output = formatterCorpusInventory(input, options.output);
        assert.deepEqual(
          output.files,
          reference.baselineWrite.inventory.files,
          "complete A1/A2/B write outputs differ",
        );
        assert.deepEqual(output.links, []);
        const packet = formatterPacket({
          stdout: run.stdout,
          stderr: run.stderr,
          status: run.receipt.status,
          signal: run.receipt.signal,
          error: run.receipt.error,
          files: context.inventory.sfcFiles,
          changed: reference.changed,
          mode: "write",
          ordered: cell.lane === "1t",
        });
        correctness.push({ cell, role, receipt: run.receipt, output, packet });
      }
    }
    writeJson(join(collection, "correctness.json"), correctness);
    const observations: Observation[] = [];
    const journal = join(collection, "observations.jsonl");
    let stratumMarker = "";
    for (const slot of plan.slots) {
      const cell = plan.cells.find(
        (value) => value.workload === slot.workload && value.lane === slot.lane,
      );
      assert(cell);
      const context = state.inputs.contexts[slot.workload];
      assert(context);
      const reference: unknown = state.references[`${slot.workload}/${slot.lane}`];
      object(reference, "reference required");
      strings(reference.changed, "complete changed paths required");
      const cpuList =
        slot.lane === "1t" ? state.host.singleThreadCpuList : state.host.maximumCpuList;
      const env = observationEnvironment(slot.lane === "1t" ? 1 : "max");
      const marker = `${slot.workload}/${slot.lane}/${slot.stratum}`;
      if (marker !== stratumMarker) {
        assert(
          performance.now() < collectionDeadlineMs,
          "fixed collection deadline; incomplete is HOLD",
        );
        verifyFormatterHost(state.host);
        assert(
          performance.now() < collectionDeadlineMs,
          "fixed deadline after host verification; incomplete cohort is HOLD",
        );
        const warm = runFormatterInvocation({
          executable: "/usr/bin/taskset",
          args: ["--cpu-list", cpuList, baseline.path, "fmt", "*.vue", "--check"],
          cwd: context.input,
          env,
          rawDir: join(
            collection,
            "stratum-warmup",
            slot.workload,
            slot.lane,
            String(slot.stratum),
          ),
          timeoutMs: 120000,
          deadlineMs: collectionDeadlineMs,
        });
        formatterPacket({
          stdout: warm.stdout,
          stderr: warm.stderr,
          status: warm.receipt.status,
          signal: warm.receipt.signal,
          error: warm.receipt.error,
          files: context.inventory.sfcFiles,
          changed: reference.changed,
          mode: "check",
          ordered: slot.lane === "1t",
        });
        stratumMarker = marker;
        process.stdout.write(`Registered stratum ${options.variant} ${marker}\n`);
      }
      const binary = slot.role === "B" ? candidate : baseline;
      const observation = collectRole(slot, {
        inputOwner: options.output,
        binary: binary.path,
        binarySha256: binary.sha256,
        cwd: context.input,
        corpusSha256: context.inventory.sha256,
        files: context.inventory.sfcFiles,
        changed: reference.changed,
        env,
        cpuList,
        repetitions: cell.repetitions,
        collectionDeadlineMs,
        out: join(
          collection,
          "roles",
          slot.workload,
          slot.lane,
          String(slot.stratum),
          String(slot.block),
          String(slot.position),
        ),
      });
      observations.push(observation);
      appendFileSync(journal, JSON.stringify(observation) + "\n");
    }
    assert.equal(observations.length, plan.slots.length);
    verifyFormatterHost(state.host);
    const providerAfter = formatterVueInventory(state.inputs.provider, options.output);
    assert.equal(providerAfter.sha256, providerBefore.sha256);
    writeJson(join(collection, "provider-after.json"), providerAfter);
    for (const context of Object.values(state.inputs.contexts))
      assert.equal(
        formatterCorpusInventory(context.input, options.output).sha256,
        context.inventory.sha256,
      );
    assert.equal(sha256(baseline.path), baseline.sha256);
    assert.equal(sha256(candidate.path), candidate.sha256);
    readGlobalRegistration(options.globalDirectory, options.driverRoot, options.driverSource);
    const custody: Custody = {
      globalRegistrationSha256: global.registrationSha256,
      variantPlanSha256: sha256(join(frozen, "variant-plan.json")),
      globalRegistrationArchivedBeforeEitherB: true,
      sourceDriverAndArtifactsVerified: true,
      completeRawEvidence: true,
      completeCorrectness: true,
      allFilesUnchanged: true,
      executableHashesVerifiedBeforeAndAfter: true,
      sourceProfileWorkloadsAffinityAndRootsVerified: true,
      noCompilationInsideMeasurement: true,
      scheduleArchivedBeforeB: true,
      noCarryoverAssumptionAccepted: true,
      cltAndNoDominantStratumAssumptionsAccepted: true,
    };
    writeJson(join(collection, "cohort.json"), {
      variant: options.variant,
      observations,
      custody,
    });
    writeJson(join(collection, "cohort-metadata.json"), {
      deadlinePolicy: {
        setupElapsedMs,
        setupCapMs: 8 * 60_000,
        noNewInvocationAfterMs: 70 * 60_000,
        maximumInvocationMs: 120000,
        collectStepCapMinutes: 73,
        jobCapMinutes: 90,
        reservedArchiveMinutes: 9,
      },
      artifactCustody: {
        globalArtifactId: options.globalArtifactId,
        planArtifactId: options.planArtifactId,
      },
      interpretation:
        "complete registered raw collection; combined family analysis and protocol guards still required",
      correctnessScope:
        "registered1000-SFC write/CLI packet only; fresh110rows, supported-superset parity and ordinaryCI are separate unresolved readiness gates",
    });
    return { variant: options.variant, observations, custody };
  });
}

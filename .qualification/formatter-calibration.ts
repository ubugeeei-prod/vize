/** A-only calibration and host-plan freeze; never invokes a candidate executable. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  observationEnvironment,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { configureFormatterHost, verifyFormatterHost } from "./formatter-host.ts";
import {
  formatterCorpusInventory,
  formatterVueInventory,
  materializeFormatterInputs,
  validateFormatterInputArtifact,
  copyFormatterInputDirectory,
} from "./formatter-inputs.ts";
import { createPhysicalFormatterDirectory } from "./formatter-physical-roots.ts";
import { runFormatterInvocation } from "./formatter-invocation.ts";
import { formatterPacket } from "./formatter-packet.ts";
import {
  readGlobalRegistration,
  verifyRelocatedFormatterArtifact,
} from "./formatter-registration-reader.ts";
import { object } from "./native-cache/cache-campaign-schema.ts";
import {
  archiveVariantPlan,
  createVariantPlan,
  type Variant,
  type Cell,
} from "./stats-family16/statistics.ts";

export type CalibrationOptions = {
  variant: Variant;
  globalDirectory: string;
  driverRoot: string;
  driverSource: string;
  baseArtifact: string;
  candidateArtifact: string;
  inputArtifact: string;
  output: string;
};

export async function freezeFormatterVariant(options: CalibrationOptions) {
  const global = readGlobalRegistration(
    options.globalDirectory,
    options.driverRoot,
    options.driverSource,
  );
  const baseline = verifyRelocatedFormatterArtifact(global.manifest, "base", options.baseArtifact);
  const candidate = verifyRelocatedFormatterArtifact(
    global.manifest,
    options.variant,
    options.candidateArtifact,
  );
  const registered = global.registration.variants.find(
    (entry) => entry.variant === options.variant,
  );
  assert(registered);
  assert.equal(baseline.sha256, registered.binding.baselineExecutableSha256);
  assert.equal(candidate.sha256, registered.binding.candidateExecutableSha256);
  assert(!existsSync(options.output), "fresh calibration owner required");
  object(global.manifest.correctnessAndWorkloadProtocol, "frozen workloads required");
  const inputManifestSha256 = global.manifest.correctnessAndWorkloadProtocol.inputManifestSha256;
  assert(typeof inputManifestSha256 === "string" && /^[0-9a-f]{64}$/u.test(inputManifestSha256));
  const expectedInputs = {
    workloads: global.manifest.correctnessAndWorkloadProtocol.workloads,
    providerInventorySha256: global.manifest.correctnessAndWorkloadProtocol.providerInventorySha256,
  };
  validateFormatterInputArtifact(options.inputArtifact, inputManifestSha256, expectedInputs);
  createPhysicalFormatterDirectory(options.output);
  const inputs = materializeFormatterInputs(
    options.inputArtifact,
    join(options.output, "inputs"),
    inputManifestSha256,
    expectedInputs,
  );
  object(
    global.manifest.correctnessAndWorkloadProtocol.workloads,
    "registered workload definitions required",
  );
  object(global.manifest.frozenFiles, "frozen code required");
  object(global.manifest.frozenFiles.protocol, "frozen protocol code required");
  assert.equal(
    global.manifest.correctnessAndWorkloadProtocol.correctnessProtocolSha256,
    global.manifest.frozenFiles.protocol.sha256,
  );
  for (const workload of ["c2", "optional-observer"] as const) {
    const expected: unknown = global.manifest.correctnessAndWorkloadProtocol.workloads[workload];
    object(expected, "registered original workload required");
    assert.equal(expected.sfcCount, 1000);
    assert.equal(expected.definitionSha256, inputs.manifest.corpora[workload].definitionSha256);
    assert.equal(
      expected.configContextSha256,
      inputs.manifest.corpora[workload].configContextSha256,
    );
  }
  const host = configureFormatterHost(join(options.output, "host"));
  const references: Record<string, unknown> = {};
  const cells: Cell[] = [];
  for (const workload of ["c2", "optional-observer"] as const) {
    for (const lane of ["1t", "max"] as const) {
      const context = inputs.contexts[workload];
      assert(context);
      const env = observationEnvironment(lane === "1t" ? 1 : "max");
      const cpuList = lane === "1t" ? host.singleThreadCpuList : host.maximumCpuList;
      const key = `${workload}/${lane}`,
        owner = join(options.output, "calibration", workload, lane);
      const witness = join(owner, "baseline-write");
      copyFormatterInputDirectory({
        source: context.input,
        sourceOwner: options.output,
        destination: witness,
        destinationOwner: options.output,
        kind: "corpus",
      });
      const write = runFormatterInvocation({
        executable: "/usr/bin/taskset",
        args: ["--cpu-list", cpuList, baseline.path, "fmt", "*.vue", "--write"],
        cwd: witness,
        env,
        rawDir: join(owner, "write-raw"),
        timeoutMs: 120000,
      });
      const output = formatterCorpusInventory(witness, options.output);
      assert.deepEqual(output.links, []);
      assert.deepEqual(
        output.files.map((file) => file.path),
        context.inventory.files.map((file) => file.path),
      );
      const before = new Map(context.inventory.files.map((file) => [file.path, file]));
      const changed = output.files
        .filter((file) => file.sha256 !== before.get(file.path)?.sha256)
        .map((file) => file.path);
      assert(changed.length > 0 && changed.every((file) => file.endsWith(".vue")));
      const writePacket = formatterPacket({
        stdout: write.stdout,
        stderr: write.stderr,
        status: write.receipt.status,
        signal: write.receipt.signal,
        error: write.receipt.error,
        files: context.inventory.sfcFiles,
        changed,
        mode: "write",
        ordered: lane === "1t",
      });
      const calibration: number[] = [];
      const receipts: unknown[] = [];
      for (const phase of ["warmup", "calibration"] as const) {
        for (let sample = 0; sample < 3; sample++) {
          const run = runFormatterInvocation({
            executable: "/usr/bin/taskset",
            args: ["--cpu-list", cpuList, baseline.path, "fmt", "*.vue", "--check"],
            cwd: context.input,
            env,
            rawDir: join(owner, `${phase}-${sample}`),
            timeoutMs: 120000,
          });
          formatterPacket({
            stdout: run.stdout,
            stderr: run.stderr,
            status: run.receipt.status,
            signal: run.receipt.signal,
            error: run.receipt.error,
            files: context.inventory.sfcFiles,
            changed,
            mode: "check",
            ordered: lane === "1t",
          });
          assert(run.receipt.wallMs > 0 && Number.isFinite(run.receipt.wallMs));
          receipts.push({ phase, sample, receipt: run.receipt });
          if (phase === "calibration") calibration.push(run.receipt.wallMs);
        }
      }
      const median = [...calibration].sort((a, b) => a - b)[1];
      assert(median !== undefined);
      const repetitions = Math.min(128, Math.max(1, Math.ceil(2000 / median)));
      assert(
        repetitions * median >= 2000,
        "fixed repetition cap cannot reach calibration target; HOLD before B",
      );
      assert.equal(
        formatterCorpusInventory(context.input, options.output).sha256,
        context.inventory.sha256,
      );
      assert.equal(sha256(baseline.path), baseline.sha256);
      cells.push({ workload, lane, repetitions, expectedExitCode: 1 });
      references[key] = {
        baselineWrite: { inventory: output, receipt: write.receipt, packet: writePacket },
        changed,
        baselineCalibration: calibration,
        medianMs: median,
        repetitions,
        targetMs: 2000,
        receipts,
      };
    }
  }
  assert.equal(
    sha256(candidate.path),
    candidate.sha256,
    "candidate bytes changed without being invoked",
  );
  verifyFormatterHost(host);
  assert.equal(
    formatterVueInventory(inputs.provider, options.output).sha256,
    inputs.manifest.vue.inventory.sha256,
  );
  const manifest = join(options.output, "host-plan-manifest.json");
  const state = {
    variant: options.variant,
    globalRegistrationSha256: global.registrationSha256,
    inputManifestSha256,
    host,
    inputs,
    baseline,
    candidate,
    references,
    interpretation:
      "A-only host calibration/plan; zero candidate invocations; not correctness/performance qualification",
  };
  writeJson(manifest, state);
  const plan = createVariantPlan(global.registration, options.variant, {
    hostManifestSha256: sha256(manifest),
    cells,
  });
  const variantPlanSha256 = await archiveVariantPlan(
    join(options.output, "variant-plan.json"),
    plan,
    true,
  );
  writeJson(join(options.output, "freeze-receipt.json"), {
    variant: options.variant,
    globalRegistrationSha256: global.registrationSha256,
    hostManifestSha256: sha256(manifest),
    variantPlanSha256,
    candidateInvocations: 0,
    next: "upload this exact plan/host manifest as an immutable Actions artifact before collection may invoke B",
  });
  return { plan, variantPlanSha256, state };
}

export type FrozenFormatterState = Awaited<ReturnType<typeof freezeFormatterVariant>>["state"];

/** One bounded artifact-only pass. Never starts a compiler, product or lottery. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  archivePath,
  digest,
  authenticateZip,
  consumeZipMember,
  type FileDigest,
} from "./archive.ts";
import {
  parseAuditContract,
  auditManagedStorageBytes,
  type AuditArtifactName,
} from "./contract.ts";
import { AuditTransportError, downloadArtifactOnce, fetchAuditMetadata } from "./transport.ts";
import { authenticateRunAndArtifacts } from "./contract.ts";
import { createDurableMetadataSink, METADATA_JOURNAL_ALLOWANCE_BYTES } from "./metadata-sink.ts";
import {
  originalJson,
  readBundle,
  validateGlobalBundle,
  validateInputBundle,
  type Bundle,
} from "./bundles.ts";
import { auditNormalArchive } from "./native.ts";
import { auditRaw } from "./raw.ts";
import { assertPublishedIndependent, recomputeIndependentFamily } from "./independent-family.ts";
import {
  assertFormatterCohort,
  assertFormatterPlanWrapper,
  assertFormatterRawArtifactReceipt,
} from "../formatter-runtime-schema.ts";
import {
  assertFrozenFormatterState,
  assertPreparedFormatterArtifact,
} from "../formatter-host-state-schema.ts";
import { object, natural, exactKeys } from "../native-cache/cache-campaign-schema.ts";
import {
  POLICY,
  variantPlanBytes,
  type Cohort,
  type VariantPlan,
} from "../stats-family16/statistics.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
function required(name: string): string {
  const value = process.env[name];
  assert(value, `missing ${name}`);
  return value;
}
export function auditRequest() {
  const bytes = readFileSync(join(root, ".qualification/formatter-audit/artifacts.json"));
  const approved = required("APPROVED_AUDIT_CONTRACT_SHA");
  assert.match(approved, /^[a-f0-9]{64}$/u);
  assert.equal(digest(bytes), approved, "unreviewed audit contract");
  const contract = parseAuditContract(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  );
  const source = required("AUDIT_CONTROLLER_SHA");
  assert.match(source, /^[a-f0-9]{40}$/u);
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    source,
  );
  const start = Number(required("AUDIT_JOB_START_SECONDS"));
  assert(Number.isSafeInteger(start) && start > 0);
  const deadlineMs = start * 1000 + contract.limits.workMinutes * 60_000;
  assert(
    Date.now() >= start * 1000 && Date.now() < deadlineMs,
    "original first-step audit deadline already reached",
  );
  return { contract, deadlineMs, source, approved };
}
export async function runRetainedAudit() {
  const request = auditRequest(),
    { contract, deadlineMs } = request;
  const campaignRoot = join(required("GITHUB_WORKSPACE"), "campaign");
  assert(lstatSync(campaignRoot).isDirectory() && !lstatSync(campaignRoot).isSymbolicLink());
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: campaignRoot, encoding: "utf8" }).trim(),
    contract.run.headSha,
  );
  assert.equal(
    execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: campaignRoot,
      encoding: "utf8",
    }).trim(),
    "",
  );
  const out = realpathSync(required("AUDIT_OUTPUT")),
    temporary = realpathSync(required("RUNNER_TEMP"));
  assert(lstatSync(out).isDirectory() && !lstatSync(out).isSymbolicLink());
  const managed = join(temporary, `formatter-retained-audit-${process.pid}`);
  assert(!existsSync(managed));
  const disk = statfsSync(temporary),
    requiredBytes = auditManagedStorageBytes(contract);
  assert(
    disk.bavail * disk.bsize >= requiredBytes + 256 * 1024 * 1024,
    "managed audit storage plus archive reserve unavailable",
  );
  mkdirSync(managed);
  const write = (name: string, value: unknown) =>
    writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const phase = (label: string) => {
    assert(Date.now() < deadlineMs, "original audit deadline reached");
    appendFileSync(
      join(out, "progress.jsonl"),
      JSON.stringify({ at: new Date().toISOString(), phase: label }) + "\n",
    );
    console.log(label);
  };
  const token = required("GH_TOKEN");
  // Reserve all three bounded durable journals before any metadata HTTP/write.
  let retainedBytes = METADATA_JOURNAL_ALLOWANCE_BYTES;
  assert(retainedBytes < contract.limits.protocolAllowanceBytes);
  const metadataOwner = join(out, "official-metadata");
  mkdirSync(metadataOwner);
  const metadataSink = createDurableMetadataSink(metadataOwner, deadlineMs);
  let metadata: Awaited<ReturnType<typeof fetchAuditMetadata>>;
  try {
    metadata = await fetchAuditMetadata(contract, token, deadlineMs, fetch, metadataSink);
  } catch (error: unknown) {
    if (error instanceof AuditTransportError) {
      write("metadata-transport-failure.json", {
        receipt: error.receipt,
        earlierReceipts: error.metadata?.receipts ?? [],
        durableBodies: metadataSink.states(),
      });
    }
    throw error;
  }
  const durable = metadataSink.states();
  assert.equal(durable.length, 3);
  for (const body of durable) {
    assert(
      body.complete &&
        body.actualFileVerified &&
        body.rawEOF &&
        body.rawClosed &&
        body.rawFsynced &&
        body.finalReceiptWritten &&
        !body.rawWriteFailed &&
        !body.rawCloseFailed &&
        !body.journalFailed,
      "official metadata must already be durable before authority validation",
    );
    const original = metadata.raw[body.label];
    assert.equal(body.bytes, original.length);
    assert.equal(body.sha256, digest(original));
  }
  write("metadata-durable-state.json", durable);
  write("metadata-transport.json", metadata.receipts);
  const evidence = authenticateRunAndArtifacts(metadata.fetched, contract);
  write("audit-source-and-storage.json", {
    source: request.source,
    contractSha256: request.approved,
    campaign: contract.run,
    sources: contract.sources,
    firstDeadlineMs: deadlineMs,
    archiveReserveMinutes: 5,
    managedMaximumBytes: requiredBytes,
    maximumOfficialZipBytes: contract.limits.maximumZipBytes,
    oneNativeImageBudgetBytes: contract.limits.oneNativeElfBytes,
    actualBinaryExtractionBytes: 0,
    protocolAllowanceBytes: contract.limits.protocolAllowanceBytes,
    metadataJournalAllowanceBytes: METADATA_JOURNAL_ALLOWANCE_BYTES,
    originalRawAuthority:
      "unchanged official source artifacts retained90days; no Mac bulk transfer",
    currentMainQualification: false,
  });
  retainedBytes += Object.values(metadata.raw).reduce((n, bytes) => n + bytes.length, 0);
  assert(retainedBytes <= contract.limits.protocolAllowanceBytes);
  async function download(name: AuditArtifactName) {
    phase(`authenticate ${name}`);
    const binding = contract.artifacts.find((a) => a.name === name);
    assert(binding);
    const path = join(managed, `${binding.id}.zip`);
    assert(!existsSync(path));
    try {
      const receipt = await downloadArtifactOnce(binding, path, token, deadlineMs);
      write(`${name}-transport.json`, receipt);
    } catch (error: unknown) {
      if (error instanceof AuditTransportError)
        write(`${name}-transport-failure.json`, error.receipt);
      throw error;
    }
    const entries = await authenticateZip(path, binding, deadlineMs);
    return { binding, path, entries };
  }
  async function small(
    name: AuditArtifactName,
    retain: (name: string) => boolean = () => true,
  ): Promise<Bundle> {
    const artifact = await download(name);
    const bundle = await readBundle({
      zip: artifact.path,
      entries: artifact.entries,
      retain,
      deadlineMs,
      maximumRetainedBytes: contract.limits.protocolAllowanceBytes - retainedBytes,
    });
    retainedBytes += bundle.bytesRetained;
    assert(retainedBytes <= contract.limits.protocolAllowanceBytes);
    const folder = join(out, name);
    mkdirSync(folder);
    for (const [file, bytes] of bundle.data) {
      archivePath(file);
      const destination = join(folder, file);
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, bytes, { flag: "wx", mode: 0o600 });
    }
    write(`${name}-whole-files.json`, {
      archive: artifact.binding,
      files: Object.fromEntries(bundle.images),
      completeZipCRC: true,
    });
    rmSync(artifact.path);
    return bundle;
  }
  const globalBundle = await small("formatter-global-registration"),
    global = validateGlobalBundle(globalBundle, campaignRoot);
  let maximumNative = 0;
  for (const variant of ["base", "F4", "F5"] as const) {
    const prepared = global.manifest.artifacts.find((row) => row.variant === variant);
    assert(prepared);
    assertPreparedFormatterArtifact(prepared, variant);
    object(prepared.files, "native files");
    object(prepared.files.vize, "normal native image");
    natural(prepared.files.vize.bytes, "normal native size");
    maximumNative = Math.max(maximumNative, prepared.files.vize.bytes);
  }
  assert.equal(
    maximumNative,
    contract.limits.oneNativeElfBytes,
    "one-image budget does not bind actual three normal sources",
  );
  for (const variant of ["base", "F4", "F5"] as const) {
    const prepared = global.manifest.artifacts.find((row) => row.variant === variant);
    assert(prepared);
    const artifact = await download(`formatter-normal-${variant}`);
    const report = await auditNormalArchive({
      zip: artifact.path,
      entries: artifact.entries,
      prepared,
      variant,
      deadlineMs,
      maximumNativeBytes: maximumNative,
    });
    write(`native-${variant}.json`, report);
    rmSync(artifact.path);
  }
  const input = await small("formatter-inputs", (name) => name === "manifest.json");
  const validatedInput = validateInputBundle(
    input,
    global.manifest.correctnessAndWorkloadProtocol.inputManifestSha256,
    global.manifest.correctnessAndWorkloadProtocol.providerInventorySha256,
  );
  write("complete-original-inputs.json", {
    files: validatedInput.files,
    originalManifestSha256: digest(input.data.get("manifest.json")!),
  });
  const plans: VariantPlan[] = [],
    cohorts: Cohort[] = [],
    rawResults: unknown[] = [],
    rawReceipts: unknown[] = [];
  const assessment = await small("formatter-family16-assessment");
  await small("formatter-linux-synthetic-controls");
  for (const variant of ["F4", "F5"] as const) {
    phase(`freeze bindings ${variant}`);
    const own = await small(`formatter-preB-plan-${variant}`);
    assert.deepEqual([...own.images.keys()].sort(), [
      "freeze-receipt.json",
      "host-plan-manifest.json",
      "variant-plan.json",
    ]);
    const wrapped = originalJson(own, "variant-plan.json");
    assertFormatterPlanWrapper(wrapped);
    const plan = wrapped.plan;
    assert.equal(plan.variant, variant);
    assert.equal(own.data.get("variant-plan.json")!.toString("utf8"), variantPlanBytes(plan));
    const registered = global.registration.variants.find((v) => v.variant === variant);
    assert(registered);
    assert.deepEqual(plan.binding, registered.binding);
    assert.equal(plan.scheduleSeed, registered.scheduleSeed);
    assert.equal(plan.analysisSeed, registered.analysisSeed);
    assert.equal(plan.globalRegistrationSha256, global.registrationSha256);
    assert.equal(plan.freezeManifestSha256, global.registration.freezeManifestSha256);
    assert.equal(plan.analysisModuleSha256, global.registration.analysisModuleSha256);
    const state = originalJson(own, "host-plan-manifest.json");
    assertFrozenFormatterState(state);
    assert.equal(digest(own.data.get("host-plan-manifest.json")!), plan.hostManifestSha256);
    assert.equal(state.globalRegistrationSha256, global.registrationSha256);
    assert.equal(state.variant, variant);
    assert.equal(state.inputManifestSha256, digest(input.data.get("manifest.json")!));
    assert.equal(state.baseline.sha256, plan.binding.baselineExecutableSha256);
    assert.equal(state.candidate.sha256, plan.binding.candidateExecutableSha256);
    for (const [kind, artifact] of [
      ["base", state.baseline],
      [variant, state.candidate],
    ] as const)
      assert.deepEqual(
        artifact.originalArtifact,
        global.manifest.artifacts.find((a) => a.variant === kind),
      );
    const freeze = originalJson(own, "freeze-receipt.json");
    object(freeze, "original freeze receipt");
    exactKeys(
      freeze,
      [
        "variant",
        "globalRegistrationSha256",
        "hostManifestSha256",
        "variantPlanSha256",
        "candidateInvocations",
        "next",
      ],
      "original freeze keys",
    );
    assert.equal(freeze.variant, variant);
    assert.equal(freeze.candidateInvocations, 0);
    assert.equal(freeze.globalRegistrationSha256, global.registrationSha256);
    assert.equal(freeze.variantPlanSha256, digest(own.data.get("variant-plan.json")!));
    assert.equal(freeze.hostManifestSha256, plan.hostManifestSha256);
    assert.equal(
      freeze.next,
      "upload this exact plan/host manifest as an immutable Actions artifact before collection may invoke B",
    );
    plans.push(plan);
    let cohort: Cohort | null = null,
      rawReceipt: unknown = null,
      cohortMetadataImage: FileDigest | null = null;
    if (contract.artifacts.some((a) => a.name === `formatter-cohort-${variant}`)) {
      const bundle = await small(`formatter-cohort-${variant}`);
      assert.deepEqual([...bundle.images.keys()].sort(), [
        "cohort-metadata.json",
        "cohort.json",
        "raw-artifact-receipt.json",
        "variant-plan.json",
      ]);
      assert(bundle.data.get("variant-plan.json")!.equals(own.data.get("variant-plan.json")!));
      const value = originalJson(bundle, "cohort.json");
      assertFormatterCohort(value, plan);
      cohort = value;
      cohorts.push(value);
      const collectionMetadata = originalJson(bundle, "cohort-metadata.json");
      object(collectionMetadata, "whole collection metadata");
      exactKeys(
        collectionMetadata,
        ["deadlinePolicy", "artifactCustody", "interpretation", "correctnessScope"],
        "collection metadata keys",
      );
      object(collectionMetadata.deadlinePolicy, "fixed original deadline policy");
      const { setupElapsedMs, ...policy } = collectionMetadata.deadlinePolicy;
      assert(
        typeof setupElapsedMs === "number" &&
          Number.isFinite(setupElapsedMs) &&
          setupElapsedMs >= 0 &&
          setupElapsedMs <= 480000,
      );
      assert.deepEqual(policy, {
        setupCapMs: 480000,
        noNewInvocationAfterMs: 4200000,
        maximumInvocationMs: 120000,
        collectStepCapMinutes: 73,
        jobCapMinutes: 90,
        reservedArchiveMinutes: 9,
      });
      assert.deepEqual(collectionMetadata.artifactCustody, {
        globalArtifactId: String(
          contract.artifacts.find((a) => a.name === "formatter-global-registration")!.id,
        ),
        planArtifactId: String(
          contract.artifacts.find((a) => a.name === `formatter-preB-plan-${variant}`)!.id,
        ),
      });
      assert.equal(
        collectionMetadata.interpretation,
        "complete registered raw collection; combined family analysis and protocol guards still required",
      );
      assert.equal(
        collectionMetadata.correctnessScope,
        "registered1000-SFC write/CLI packet only; fresh110rows, supported-superset parity and ordinaryCI are separate unresolved readiness gates",
      );
      cohortMetadataImage = bundle.images.get("cohort-metadata.json") ?? null;
      assert(cohortMetadataImage);
      rawReceipt = originalJson(bundle, "raw-artifact-receipt.json");
      assertFormatterRawArtifactReceipt(rawReceipt, {
        variant,
        driverSource: contract.run.headSha,
        runId: String(contract.run.id),
        attempt: String(contract.run.attempt),
      });
      rawReceipts.push(rawReceipt);
    }
    const artifact = await download(`formatter-raw-${variant}`),
      tarName = `formatter-${variant}-raw.tgz`,
      packageName = `formatter-${variant}-package.stderr`;
    assert.deepEqual(artifact.entries.map((e) => e.name).sort(), [packageName, tarName].sort());
    const tar = artifact.entries.find((e) => e.name === tarName),
      packaging = artifact.entries.find((e) => e.name === packageName);
    assert(tar && packaging);
    const packageImage = await consumeZipMember(artifact.path, packaging, deadlineMs, true);
    assert.equal(packageImage.image.bytes, 0, "original archive packaging had diagnostics");
    if (rawReceipt !== null) {
      assertFormatterRawArtifactReceipt(rawReceipt, {
        variant,
        driverSource: contract.run.headSha,
        runId: String(contract.run.id),
        attempt: String(contract.run.attempt),
      });
      assert.equal(rawReceipt.artifactId, String(artifact.binding.id));
      assert.equal(rawReceipt.artifactDigest, `sha256:${artifact.binding.sha256}`);
    }
    const calls = plan.cells.reduce((n, c) => n + 432 * c.repetitions, 1860);
    const frozenFiles = new Map<string, FileDigest>();
    for (const name of ["variant-plan.json", "host-plan-manifest.json", "freeze-receipt.json"]) {
      const image = own.images.get(name);
      assert(image);
      frozenFiles.set(`formatter-${variant}/${name}`, image);
    }
    if (cohortMetadataImage !== null)
      frozenFiles.set(`formatter-${variant}/collection/cohort-metadata.json`, cohortMetadataImage);
    let report: Awaited<ReturnType<typeof auditRaw>>;
    try {
      report = await auditRaw({
        zip: artifact.path,
        entry: tar,
        plan,
        state,
        cohort,
        frozenFiles,
        limits: {
          deadlineMs,
          maxMembers: 9 * calls + 20_000,
          expandedBytes: 32 * 1024 * 1024 * 1024,
        },
      });
    } catch (error: unknown) {
      const failed = {
        status: "HOLD",
        archive: artifact.binding,
        scope:
          "raw member/domain scan failed; complete official ZIP digest remains authenticated, inner audit may be partial; no statistics",
        message: error instanceof Error ? error.message : String(error),
        completeInnerAudit: false,
      };
      write(`whole-raw-${variant}.json`, failed);
      rawResults.push(failed);
      rmSync(artifact.path);
      continue;
    }
    if (report.firstBStartedAt !== null) {
      const list = evidence.artifactList.artifacts;
      assert(Array.isArray(list));
      for (const name of ["formatter-global-registration", `formatter-preB-plan-${variant}`]) {
        const original: unknown = list.find((row) => {
          object(row, "original artifact metadata");
          return row.name === name;
        });
        object(original, "pre-B upload metadata");
        assert(
          typeof original.created_at === "string" &&
            Number.isFinite(Date.parse(original.created_at)),
        );
        assert(
          Date.parse(original.created_at) <= Date.parse(report.firstBStartedAt),
          "trusted plan upload does not predate first actual B invocation",
        );
      }
    }
    if (rawReceipt !== null) {
      assertFormatterRawArtifactReceipt(rawReceipt, {
        variant,
        driverSource: contract.run.headSha,
        runId: String(contract.run.id),
        attempt: String(contract.run.attempt),
      });
      assert.equal(report.compressed.bytes, rawReceipt.archiveBytes);
      assert.equal(report.compressed.sha256, rawReceipt.archiveSha256);
    }
    write(`whole-raw-${variant}.json`, { archive: artifact.binding, ...report });
    rawResults.push(report);
    rmSync(artifact.path);
  }
  if (
    cohorts.length !== 2 ||
    rawResults.some((r) => {
      object(r, "raw report");
      return r.status !== "PASS";
    })
  ) {
    write("independent-decision.json", {
      status: "HOLD",
      scope: "original campaign incomplete or raw custody failed; no subset statistics performed",
      campaign: contract.run,
      currentMainQualification: false,
      performanceInference: false,
    });
    return false;
  }
  phase("independent complete16-family recomputation");
  const family = {
    schema: global.registration.schema,
    registration: global.registration,
    variants: plans,
  };
  const independent = recomputeIndependentFamily(family, cohorts);
  const decision = originalJson(assessment, "decision.json");
  object(decision, "original final decision");
  assert.equal(decision.primarySha256, assessment.images.get("primary-assessment.json")?.sha256);
  assert.equal(decision.guardsSha256, assessment.images.get("protocol-guards.json")?.sha256);
  assert.deepEqual(decision.rawArtifacts, rawReceipts);
  assert.deepEqual(originalJson(assessment, "family-reconciliation.json"), {
    policy: POLICY,
    family,
  });
  assertPublishedIndependent(
    independent,
    originalJson(assessment, "primary-assessment.json"),
    originalJson(assessment, "protocol-guards.json"),
    decision,
  );
  write("independent-family.json", independent);
  write("independent-decision.json", {
    status: independent.overallStatus,
    scope:
      "authenticated original609-source host-period approximate protocol only; separate current-main/counter/corpus/CI/history gates remain owed",
    campaign: contract.run,
    currentMainQualification: false,
    performanceInference: true,
  });
  phase("complete audited fixed source family");
  return true;
}
if (import.meta.main) {
  try {
    if (!(await runRetainedAudit())) process.exitCode = 1;
  } catch (error: unknown) {
    const out = process.env.AUDIT_OUTPUT;
    if (out && existsSync(out))
      writeFileSync(
        join(out, "HOLD-audit.json"),
        JSON.stringify(
          {
            status: "HOLD",
            errorType: error instanceof Error ? error.name : "unknown",
            message:
              error instanceof AuditTransportError
                ? "artifact transport failed; safe receipt retained, no retry"
                : error instanceof Error
                  ? error.message
                  : String(error),
            performanceQualified: false,
          },
          null,
          2,
        ) + "\n",
        { flag: "wx", mode: 0o600 },
      );
    process.exitCode = 1;
  }
}

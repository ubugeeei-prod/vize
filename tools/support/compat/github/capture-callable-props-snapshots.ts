/** Closed 43-output observations. Every drift/failed/partial owner stays FAIL; qualified is always false. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callablePropsOwners } from "./capture-callable-props-owners.ts";
import { callablePropsOutputs } from "./capture-callable-props-outputs.ts";
import {
  callablePropsPins,
  callablePropsCompanions,
  callableRuntimeSource,
} from "./capture-callable-props-pins.ts";
import {
  captureDeadline,
  captureOwnedCommand,
  decodeSavedStdout,
} from "./capture-callable-props-process.ts";
import {
  executedOne,
  finalizeOwnerObservations,
  observeSnapshot,
  retainFile,
  retainMaestro,
  retainUnitCaptures,
  retainUnitRaw,
  stagePending,
  unitCaptureFiles,
  validateEcosystemPacket,
  validateListenerPacket,
} from "./capture-callable-props-packets.ts";
import type { SnapshotObservation } from "./capture-callable-props-packets.ts";
import {
  decodeUtf8,
  fileIdentity,
  initializeOutput,
  readBounded,
  requireThat,
  save,
  selectBinary,
  sourceBoundary,
  unitCaptureDirectory,
} from "./capture-callable-props-source.ts";
import type { BinaryId } from "./capture-callable-props-source.ts";
import type { CallableOwner } from "./capture-callable-props-owners.ts";
import { saveFinalDeadlineStatus } from "./capture-callable-props-final-status.ts";

import {
  afterCaptureBoundaries,
  captureFailure,
  ownerCaptureBoundary,
} from "./capture-callable-props-boundaries.ts";
export type CallableCohort = CallableOwner["cohort"];
export function closedOwners(cohort: string) {
  requireThat(
    ["typechecker", "language-server", "ecosystem-products"].includes(cohort),
    "unknown-observation-cohort",
  );
  requireThat(
    callablePropsOwners.length === 35 && callablePropsOutputs.length === 43,
    "closed-plan-cardinality",
  );
  requireThat(new Set(callablePropsOwners.map((owner) => owner.id)).size === 35, "duplicate-owner");
  requireThat(
    new Set(callablePropsOutputs.map((output) => output.path)).size === 43,
    "duplicate-output",
  );
  requireThat(
    callablePropsOutputs.every((output) =>
      callablePropsOwners.some((owner) => owner.id === output.owner),
    ),
    "unowned-output",
  );
  return callablePropsOwners.filter((owner) => owner.cohort === cohort);
}
function pendingNames(root: string): string[] {
  const directories = [
    ...new Set(
      callablePropsOutputs
        .filter((row) => row.kind !== "ecosystem")
        .map((row) => path.dirname(row.path)),
    ),
  ];
  return directories
    .flatMap((directory) =>
      fs
        .readdirSync(path.join(root, directory))
        .filter((name) => name.endsWith(".snap.new"))
        .map((name) => path.join(directory, name)),
    )
    .sort();
}
const pin = (file: string) => {
  const source = callablePropsPins.find((row) => row.path === file);
  requireThat(source, "missing-capture-source-pin");
  return source.sha256;
};
function commandEnvironment(root: string, output: string, cohort: string) {
  return {
    ...process.env,
    COHORT: cohort,
    NEXTEST_PROFILE: "full",
    INSTA_UPDATE: "new",
    INSTA_FORCE_PASS: "1",
    VIZE_GOLDEN_CAPTURE: path.join(output, "hooks", "golden"),
    VIZE_LOOSE_LISTENER_PACKET_DIR: path.join(output, "hooks", "listener"),
    VIZE_TEMPLATE_EMIT_TS40_CAPTURE: path.join(output, "hooks", "maestro"),
    GITHUB_WORKSPACE: root,
  };
}
export async function captureCallableProps(
  rootArgument: string,
  evidenceArgument: string,
  cohort: string,
  expectedSource = process.env.GITHUB_SHA,
) {
  const started = Date.now();
  const deadline = captureDeadline(Number(process.env.VIZE_CALLABLE_PROPS_DEADLINE_MS));
  const owners = closedOwners(cohort);
  requireThat(
    process.env.VIZE_ORIGINAL_COHORT_OUTCOME === "failure",
    "original-cohort-must-remain-failed",
  );
  requireThat(process.env.NEXTEST_PROFILE === "full", "full-runtime-envelope-required");
  requireThat(expectedSource && process.env.RUNNER_TEMP, "source-and-runner-temp-required");
  const eventSha = process.env.GITHUB_SHA;
  requireThat(eventSha && /^[a-f0-9]{40}$/u.test(eventSha), "event-sha-required");
  for (const name of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
    requireThat(/^[0-9]+$/u.test(process.env[name] ?? ""), "run-identity-required");
  const root = fs.realpathSync(rootArgument),
    evidence = fs.realpathSync(evidenceArgument);
  requireThat(deadline.remainingMs() > 1_000, "insufficient-output-preparation-budget");
  const output = initializeOutput(root, evidence, process.env.RUNNER_TEMP, cohort);
  const failures: string[] = [],
    observations: unknown[] = [],
    commands: unknown[] = [];
  let before: ReturnType<typeof sourceBoundary> | null = null,
    after: ReturnType<typeof sourceBoundary> | null = null;
  let metadataIdentity: ReturnType<typeof fileIdentity> | null = null;
  let nodeIdentity: ReturnType<typeof fileIdentity> | null = null;
  let finalBoundaries: ReturnType<typeof afterCaptureBoundaries> | null = null;
  let stableGroups = true;
  const selected = new Map<string, ReturnType<typeof selectBinary>>();
  let provider: { path: string; identity: ReturnType<typeof fileIdentity> } | null = null;
  try {
    nodeIdentity = fileIdentity(fs.realpathSync(process.execPath));
    before = sourceBoundary(root, expectedSource);
    save(path.join(output, "source-before.json"), before);
    const metadataPath = path.join(evidence, "cargo.jsonl");
    const retainedMetadata = path.join(output, "cargo.jsonl");
    metadataIdentity = retainFile(metadataPath, retainedMetadata);
    const metadata = decodeUtf8(readBounded(retainedMetadata));
    const profile =
      cohort === "ecosystem-products"
        ? (process.env.VIZE_CALLABLE_PROPS_CLI_PROFILE ?? "ci")
        : "ci";
    for (const id of new Set(owners.map((owner) => owner.binary))) {
      const binary = selectBinary(metadata, root, id as BinaryId, profile);
      selected.set(id, binary);
      if (id !== "cli") {
        stableGroups = false;
        const list = await captureOwnedCommand({
          command: binary.binary,
          args: ["--list", "--format", "terse"],
          seconds: 30,
          cwd: root,
          directory: path.join(output, "inventory", id),
          env: process.env,
          deadline,
        });
        commands.push(list.receipt);
        stableGroups = list.receipt.groupState === "absent";
        requireThat(list.receipt.status === 0, "cannot-list-existing-test-binary");
        const entries = decodeSavedStdout(list).split("\n");
        for (const owner of owners.filter((row) => row.binary === id))
          requireThat(
            entries.filter((line) => line === `${owner.filter}: test`).length === 1,
            "missing-or-duplicate-exact-owner",
          );
      }
    }
    if (cohort === "ecosystem-products") {
      requireThat(
        process.env.CORSA_BIN &&
          /^[a-f0-9]{64}$/u.test(process.env.VIZE_CALLABLE_PROPS_CORSA_SHA256 ?? ""),
        "explicit-corsa-custody-required",
      );
      const providerPath = fs.realpathSync(process.env.CORSA_BIN);
      provider = { path: providerPath, identity: fileIdentity(providerPath) };
      requireThat(
        provider.identity.sha256 === process.env.VIZE_CALLABLE_PROPS_CORSA_SHA256,
        "corsa-provider-changed",
      );
    }
    for (const owner of owners) {
      requireThat(deadline.remainingMs() > 8_000, "insufficient-remaining-capture-budget");
      const binary = selected.get(owner.binary)!;
      const ownerOutput = path.join(output, "owners", owner.id);
      fs.mkdirSync(ownerOutput, { recursive: true });
      const targets = callablePropsOutputs.filter((row) => row.owner === owner.id);
      const priorPending = pendingNames(root);
      const staged = stagePending(
        root,
        ownerOutput,
        targets.filter((row) => row.kind !== "ecosystem").map((row) => row.path),
      );
      if (staged.length) failures.push(`${owner.id}:preexisting-pending-snapshot`);
      save(path.join(ownerOutput, "preexisting.json"), staged);
      const unitDirectory = unitCaptureDirectory(root, eventSha);
      const beforeUnits = unitCaptureFiles(unitDirectory);
      const env = commandEnvironment(root, ownerOutput, cohort);
      const node = owner.binary === "cli";
      let command = binary.binary,
        args: string[] = [owner.filter, "--exact", "--nocapture", "--test-threads=1"];
      if (node) {
        command = process.execPath;
        args = [
          "--test",
          "--test-reporter=tap",
          "--test-name-pattern=vize check does not crash and snapshot matches",
          owner.source,
        ];
        Object.assign(env, {
          VIZE_BIN: binary.binary,
          CORSA_BIN: provider!.path,
          UPDATE_SNAPSHOTS: "0",
        });
        const actual = path.join(root, targets[0]!.path + ".actual");
        if (fs.existsSync(actual)) {
          retainFile(actual, path.join(ownerOutput, "preexisting.snap.actual"));
          fs.unlinkSync(actual);
          failures.push(`${owner.id}:preexisting-node-actual`);
        }
      }
      stableGroups = false;
      const run = await captureOwnedCommand({
        command,
        args,
        seconds: node ? 330 : 180,
        cwd: root,
        directory: path.join(ownerOutput, "command"),
        env,
        deadline,
      });
      commands.push(run.receipt);
      stableGroups = run.receipt.groupState === "absent";
      let ownerExecuted = false,
        ownerPassed = false,
        rawUnitCode: string | undefined;
      const ownerFailures: string[] = [];
      if (run.receipt.groupState === "absent") {
        for (const target of targets) {
          const actual = path.join(root, target.path + (node ? ".actual" : ".new"));
          if (fs.existsSync(actual)) {
            try {
              retainFile(
                actual,
                path.join(ownerOutput, "raw-output", target.path + (node ? ".actual" : ".new")),
              );
            } catch (error) {
              ownerFailures.push(captureFailure(error));
            }
          }
        }
        if (owner.filter.includes("loose_is_listener_")) {
          try {
            retainUnitRaw(
              unitDirectory,
              beforeUnits,
              path.join(ownerOutput, "raw-unit-projections"),
            );
          } catch (error) {
            ownerFailures.push(captureFailure(error));
          }
        }
      } else ownerFailures.push("owner-group-not-confirmed-absent");
      try {
        const stdout = decodeSavedStdout(run);
        ownerExecuted = executedOne(owner, stdout);
        ownerPassed = ownerExecuted && run.receipt.status === 0;
        if (!ownerExecuted) ownerFailures.push("owner-not-completely-executed");
        if (!ownerPassed) ownerFailures.push("owner-failed");
        if (owner.filter.includes("loose_is_listener_")) {
          const codes = retainUnitCaptures({
            directory: unitDirectory,
            before: beforeUnits,
            destination: path.join(ownerOutput, "unit-projections"),
            expectedCount: owner.filter.includes("projection_keeps_all") ? 1 : 2,
            productSource: expectedSource,
            eventSha,
            binarySha256: binary.identity.sha256,
            unitSha256: owner.sourceSha256,
            captureSha256: pin(
              "crates/vize_canon/src/virtual_ts/loose_is_listener_tests/current_capture.rs",
            ),
          });
          if (owner.filter.includes("projection_keeps_all")) {
            rawUnitCode = codes[0]!;
            requireThat(
              decodeUtf8(
                readBounded(path.join(ownerOutput, "hooks", "golden", "loose-targets.ts")),
              ) === rawUnitCode,
              "unit-golden-disagrees",
            );
          }
        }
        if (targets.some((row) => row.kind === "listener-json"))
          validateListenerPacket(
            path.join(ownerOutput, "hooks", "listener", "listener-packets.json"),
          );
        if (owner.binary === "davinci_ts40_projection")
          save(path.join(ownerOutput, "maestro-raw-identities.json"), retainMaestro(ownerOutput));
      } catch (error) {
        ownerFailures.push(captureFailure(error));
      }
      try {
        requireThat(stableGroups, "owner-group-not-confirmed-absent");
        ownerCaptureBoundary(root, expectedSource, before, binary, provider);
      } catch (error) {
        ownerFailures.push(captureFailure(error));
      }
      const candidateCompleteOwner = ownerPassed && ownerFailures.length === 0;
      const ownerObservations: SnapshotObservation[] = [];
      for (const target of targets) {
        let observation: SnapshotObservation;
        try {
          requireThat(run.receipt.groupState === "absent", "owner-group-not-confirmed-absent");
          if (node) {
            const actual = path.join(root, target.path + ".actual");
            if (fs.existsSync(actual)) {
              const retained = path.join(ownerOutput, "observations", path.basename(actual));
              const identity = retainFile(actual, retained);
              validateEcosystemPacket(retained);
              observation = {
                path: target.path,
                origin: "actual-normal-cli-owner",
                identity,
                observed: true,
                drift: true,
              };
            } else
              observation = {
                path: target.path,
                origin: candidateCompleteOwner
                  ? "reference-matched-by-complete-owner"
                  : "unobserved-reference",
                identity: candidateCompleteOwner
                  ? { bytes: target.bytes, sha256: target.sha256 }
                  : null,
                observed: candidateCompleteOwner,
                drift: false,
              };
          } else
            observation = observeSnapshot(
              root,
              ownerOutput,
              target,
              candidateCompleteOwner,
              rawUnitCode,
            );
        } catch (error) {
          ownerFailures.push(captureFailure(error));
          observation = {
            path: target.path,
            origin: "invalid-or-unconfirmed-output",
            identity: null,
            observed: false,
            drift: true,
          };
        }
        if (!observation.observed) ownerFailures.push("unobserved-output");
        if (observation.drift) ownerFailures.push("new-snapshot-or-output-drift");
        ownerObservations.push(observation);
      }
      const expectedPending = new Set(targets.map((row) => row.path + ".new"));
      const foreign = pendingNames(root).filter(
        (file) => !priorPending.includes(file) && !expectedPending.has(file),
      );
      if (foreign.length) ownerFailures.push("unplanned-new-snapshot");
      const finalized = finalizeOwnerObservations(ownerObservations, ownerPassed, ownerFailures);
      if (
        finalized.observations.some((row) => !row.observed) &&
        !ownerFailures.includes("unobserved-output")
      )
        ownerFailures.push("unobserved-output");
      save(path.join(ownerOutput, "owner.json"), {
        owner,
        ownerExecuted,
        ownerPassed,
        completeOwner: finalized.completeOwner,
        status: run.receipt.status,
        failures: ownerFailures,
        foreignPending: foreign,
        qualified: false,
      });
      observations.push(...finalized.observations);
      failures.push(...ownerFailures.map((reason) => `${owner.id}:${reason}`));
      requireThat(run.receipt.groupState === "absent", "owner-group-not-confirmed-absent");
      requireThat(run.receipt.interrupted === null, "capture-interrupted");
      ownerCaptureBoundary(root, expectedSource, before, binary, provider);
    }
  } catch (error) {
    failures.push(captureFailure(error));
  } finally {
    finalBoundaries = afterCaptureBoundaries({
      root,
      evidence,
      source: expectedSource,
      before,
      metadata: metadataIdentity,
      node: nodeIdentity,
      selected,
      provider,
      stableGroups:
        stableGroups &&
        commands.every((command) => (command as { groupState?: string }).groupState === "absent"),
    });
    after = finalBoundaries.after;
    failures.push(...finalBoundaries.failures);
    try {
      save(path.join(output, "after-boundaries.json"), finalBoundaries);
    } catch (error) {
      failures.push(captureFailure(error));
    }
    if (deadline && deadline.remainingMs() <= 1_000)
      failures.push("insufficient-final-receipt-budget");
  }
  const receipt = {
    schema: "vize.callablePropsClosedCapture.v1",
    runtimeSource: callableRuntimeSource,
    source: expectedSource,
    eventSha,
    workflowFileSha: process.env.GITHUB_WORKFLOW_SHA ?? null,
    cohort,
    ownerCount: owners.length,
    targetOutputCount: callablePropsOutputs.filter((row) =>
      owners.some((owner) => owner.id === row.owner),
    ).length,
    planOwnerCount: 35,
    planOutputCount: 43,
    before,
    after,
    metadataIdentity,
    binaries: Object.fromEntries(selected),
    node: nodeIdentity,
    finalBoundaries,
    callerDeadlineEpochMs: deadline?.epochMs ?? null,
    nodePacketScope:
      cohort === "ecosystem-products"
        ? "complete owning normalized snapshot; original CLI programs omitted by stringifyDiagnosticSnapshot; no full-CLI/API credit"
        : null,
    provider,
    commands,
    observations,
    failures,
    qualified: false,
    mode: "artifact-only",
    originalCohortOutcome: "failure",
    originalCohortStatusPreserved: true,
    formalCompanions: callablePropsCompanions,
    elapsedMs: Date.now() - started,
  };
  save(path.join(output, "receipt.json"), receipt);
  if (deadline && deadline.remainingMs() <= 0)
    failures.push("capture-deadline-exceeded-after-receipt");
  saveFinalDeadlineStatus(output, deadline, failures);
  return receipt;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [evidence, cohort] = process.argv.slice(2);
  if (!evidence || !cohort) throw new Error("require-evidence-and-closed-cohort");
  captureCallableProps(process.cwd(), path.resolve(evidence), cohort)
    .then((receipt) => {
      console.log(
        JSON.stringify({
          cohort,
          owners: receipt.ownerCount,
          outputs: receipt.observations.length,
          failures: receipt.failures.length,
          qualified: false,
        }),
      );
      if (receipt.failures.length) process.exitCode = 1;
    })
    .catch(() => {
      console.error("Closed callable-props capture refused; no qualification granted.");
      process.exitCode = 1;
    });
}

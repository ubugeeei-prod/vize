import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { driver, identity, json, save } from "./plan.ts";
import {
  admitted,
  allDrained,
  call,
  cancel,
  cohortRoot,
  env,
  evidence,
  finalDeadline,
  firstStep,
  lane,
  p,
  root,
} from "./controller.ts";

function retainTree(source: string, destination: string) {
  if (!fs.existsSync(source)) return;
  assert(fs.lstatSync(source).isDirectory(), "exclusive raw tree required");
  fs.mkdirSync(destination, { recursive: true });
  for (const item of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, item.name),
      to = path.join(destination, item.name);
    if (item.isDirectory()) retainTree(from, to);
    else {
      assert(item.isFile(), "raw symlink or unknown writer refused");
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
      assert.deepEqual(identity(from), identity(to));
    }
  }
}
export function pending(): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
      if (["node_modules", "target", ".git"].includes(entry.name)) continue;
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.snap\.(?:new|actual)$/.test(entry.name)) found.push(file);
    }
  };
  for (const folder of ["crates/vize_canon", "crates/vize_maestro", "tests/snapshots"])
    walk(folder);
  return found.sort();
}
export function retainPending(destination: string, files = pending()) {
  for (const file of files) {
    const actual = identity(path.join(root, file));
    const to = path.join(destination, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, file), to, fs.constants.COPYFILE_EXCL);
    assert.deepEqual(actual, identity(to));
    assert.deepEqual(actual, identity(path.join(root, file)));
  }
  return files;
}
export async function finalize() {
  const terminal = path.join(evidence, "finalization.json");
  if (fs.existsSync(terminal)) {
    if ((json(terminal) as { failures: string[] }).failures.length) process.exitCode = 1;
    return;
  }
  const failures: string[] = [];
  if (!admitted) failures.push("source-only-refusal-no-payload-or-custody-launched");
  else if (!allDrained) failures.push("custody-unavailable-active-or-unknown-group");
  else {
    try {
      const result = await call(
        "after",
        [process.execPath, path.join(driver, "verify.ts"), "after", evidence],
        env,
        true,
      );
      if (!result.passed) failures.push("source-binary-provider-finalization-failed");
    } catch (error) {
      failures.push(String(error));
    }
    if (allDrained && Date.now() < finalDeadline) {
      try {
        const pendingFiles = retainPending(path.join(evidence, "final-pending"));
        if (lane === "sdk7" && pendingFiles.length)
          failures.push("SDK-pending-snapshots-remain-failed");
        const unitRoot = path.join(
          root,
          "target/nextest/full/canon-unit-projections",
          `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${process.env.GITHUB_SHA}`,
        );
        retainTree(unitRoot, path.join(evidence, "final-unit-projections"));
      } catch (error) {
        failures.push(String(error));
      }
    } else failures.push("pending-retention-unavailable");
  }
  for (const name of [
    "source-admission.json",
    "source-before.json",
    "source-after.json",
    "binary-custody.json",
  ])
    if (!fs.existsSync(path.join(evidence, name)))
      save(path.join(evidence, name), {
        available: false,
        incomplete: true,
        observed: false,
        failures,
        reason: "unavailable receipt is not substituted with a favorable boundary",
        qualified: false,
      });
  save(terminal, {
    attempted: true,
    drained: allDrained,
    globalAborted: cancel.signal.aborted,
    firstStepEpochMs: firstStep,
    finalEndpointMs: finalDeadline,
    settledAtMs: Date.now(),
    failures,
    qualified: false,
  });
  if (failures.length) process.exitCode = 1;
}
export function assessRetainedObservations() {
  const file = path.join(evidence, "observation-inventory.json");
  if (lane !== "main43" || fs.existsSync(file)) return;
  assert(
    allDrained && !cancel.signal.aborted && Date.now() < finalDeadline,
    "no complete assessment after global abort/unknown group/final endpoint",
  );
  const final = json(path.join(evidence, "finalization.json")) as { failures: string[] };
  assert.equal(final.failures.length, 0, "final custody required for observation assessment");
  const custody = json(path.join(evidence, "binary-custody.json")) as {
    observed: boolean;
    unchanged: boolean;
    completeInventory: boolean;
  };
  assert(custody.observed && custody.unchanged && custody.completeInventory);
  const originals = json(path.join(evidence, "all-original-cohorts.json")) as {
    genuineFailure: boolean;
  }[];
  assert.equal(originals.length, 3);
  assert(originals.every((x) => x.genuineFailure));
  const rows: unknown[] = [],
    counts: unknown[] = [];
  let observed = 0;
  for (const cohort of p.cohorts) {
    const receipt = json(path.join(cohortRoot(cohort.id), "observer-return.json")) as {
      source: string;
      cohort: string;
      ownerCount: number;
      observations: { path: string; observed: boolean; identity: unknown }[];
      failures: string[];
    };
    assert.equal(receipt.source, p.productSource.sha);
    assert.equal(receipt.cohort, cohort.id);
    assert.equal(receipt.ownerCount, cohort.expectedOwners);
    assert.deepEqual(
      receipt.observations.map((x) => x.path).sort(),
      cohort.outputs.map((x) => x.path).sort(),
    );
    observed += receipt.observations.filter((x) => x.observed && x.identity !== null).length;
    rows.push(...receipt.observations);
    counts.push({
      cohort: cohort.id,
      owners: receipt.ownerCount,
      outputs: receipt.observations.length,
      failures: receipt.failures,
    });
  }
  save(file, {
    plannedOwners: 35,
    plannedOutputs: 43,
    observedRawOutputs: observed,
    all43RawOutputsObserved: observed === 43,
    cohorts: counts,
    rows,
    observationAcceptance: false,
    qualified: false,
    snapshotAccepted: false,
    note: "Observed bytes and all failure lists require independent full packet/closure review; counts grant no acceptance or program credit.",
  });
}

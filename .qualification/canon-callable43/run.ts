import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { capture } from "../canon-fixed-native/capture.ts";
import { driver, executionAdmission, identity, json, loadPlan, save, text, type Binary, type Cohort, type Owner } from "./plan.ts";
import { assertionWitness, controlsPassed, nodeOutcome, rustOutcome, selectSdk } from "./inventory.ts";

const p = loadPlan(), root = fs.realpathSync(process.cwd());
const [mode] = process.argv.slice(2), lane = process.env.VIZE_CALLABLE43_LANE;
assert(lane === "main43" || lane === "sdk7");
assert(mode === "donor" || mode === "preflight" || mode === "run" || mode === "finalize");
const evidence = path.join(process.env.RUNNER_TEMP ?? "", "canon-callable43-evidence", lane);
assert(path.isAbsolute(evidence)); fs.mkdirSync(evidence, { recursive: true });
const firstStep = Number(process.env.VIZE_FIXED_NATIVE_FIRST_STEP_MS);
const deadline = Number(process.env.VIZE_FIXED_NATIVE_DEADLINE_MS), finalDeadline = deadline + 120000;
assert(Number.isSafeInteger(firstStep) && firstStep <= Date.now());
assert.equal(deadline, firstStep + 17 * 60000);
const corsa = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
const env: NodeJS.ProcessEnv = { ...process.env, VIZE_TEST_REQUIRE_TSGO: "1", INSTA_UPDATE: "new", INSTA_FORCE_PASS: "0", NEXTEST_PROFILE: "full", CORSA_PATH: corsa, GITHUB_WORKSPACE: root };
for (const key of ["VIZE_TEST_DISABLE_TSGO", "CARGO_MANIFEST_DIR", "UPDATE_SNAPSHOTS", "VIZE_ORIGINAL_COHORT_OUTCOME", "VIZE_BIN", "CORSA_BIN",
  "VIZE_GOLDEN_CAPTURE", "VIZE_LOOSE_LISTENER_PACKET_DIR", "VIZE_TEMPLATE_EMIT_TS40_CAPTURE",
  "VIZE_CALLABLE_PROPS_DEADLINE_MS", "VIZE_CALLABLE_PROPS_CLI_PROFILE", "VIZE_CALLABLE_PROPS_CORSA_SHA256"])
  delete env[key];
const cancel = new AbortController();
process.once("SIGTERM", () => cancel.abort()); process.once("SIGINT", () => cancel.abort());
const journal = path.join(evidence, "group-drain-state.json");
let allDrained = fs.existsSync(journal) ? (json(journal) as { drained: boolean }).drained : true;
const outcomes: { label: string; passed: boolean; code: number | null; drained: boolean }[] = [];
const keys = ["COHORT", "NEXTEST_PROFILE", "CARGO_MANIFEST_DIR", "GITHUB_WORKSPACE", "GITHUB_SHA", "GITHUB_WORKFLOW_SHA", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "INSTA_UPDATE", "INSTA_FORCE_PASS", "UPDATE_SNAPSHOTS", "VIZE_TEST_REQUIRE_TSGO", "VIZE_TEST_DISABLE_TSGO", "CORSA_PATH", "VIZE_BIN", "CORSA_BIN", "VIZE_GOLDEN_CAPTURE", "VIZE_LOOSE_LISTENER_PACKET_DIR", "VIZE_TEMPLATE_EMIT_TS40_CAPTURE", "VIZE_ORIGINAL_COHORT_OUTCOME", "VIZE_CALLABLE_PROPS_DEADLINE_MS", "VIZE_CALLABLE_PROPS_CLI_PROFILE", "VIZE_CALLABLE_PROPS_CORSA_SHA256"];
const context = (label: string, argv: string[], phaseEnv: NodeJS.ProcessEnv) => ({
  label, argv, repositoryRoot: root, commandCwd: root,
  crateManifestRoot: phaseEnv.CARGO_MANIFEST_DIR ?? (phaseEnv.COHORT === "ecosystem-products" ? path.join(root, "crates/vize") : null),
  fixtureRoots: [...new Set([...p.sourceCustody.runtimeInputPins.filter(x => x.path.startsWith("tests/_fixtures/")).map(x => path.join(root, path.dirname(x.path))),
    ...(phaseEnv.COHORT === "ecosystem-products" ? [path.join(root, "tests/_fixtures/_projects/ecosystem-products")] : [])])],
  firstStepEpochMs: firstStep, workEndpointMs: deadline, finalEndpointMs: finalDeadline,
  environment: Object.fromEntries(keys.map(key => [key, phaseEnv[key] ?? null])),
  outerKernel: "cb0 byte-exact; post-exit64MiB refusal,2s naturaldrain grace,no fsync/initial-survivor claim",
});
async function call(label: string, argv: string[], phaseEnv = env, finalizing = false) {
  assert(allDrained, "unknown owned group prevents further commands");
  if (!finalizing) assert(!cancel.signal.aborted, "global abort prevents payload admission");
  save(path.join(evidence, `${label}.context-before.json`), context(label, argv, phaseEnv));
  fs.writeFileSync(journal, JSON.stringify({ drained: false, label }) + "\n");
  allDrained = false;
  const result = await capture({ evidence, label, argv, cwd: root, env: phaseEnv,
    deadline: finalizing ? finalDeadline : deadline, signal: finalizing ? undefined : cancel.signal });
  allDrained = result.drained;
  fs.writeFileSync(journal, JSON.stringify({ drained: allDrained, label }) + "\n");
  outcomes.push({ label, passed: result.passed, code: result.code, drained: result.drained });
  save(path.join(evidence, `${label}.context-after.json`), { ...context(label, argv, phaseEnv), raw: result,
    available: result.drained, globalAborted: cancel.signal.aborted });
  console.log(`${label}: ${JSON.stringify(result)}`);
  assert(allDrained, "unknown owned group blocks decoding/custody/assessment");
  return result;
}
function completed(label: string, result: Awaited<ReturnType<typeof call>>, allowed: number[]) {
  assert(!cancel.signal.aborted, "global abort cannot authorize continuation");
  assert(result.drained && result.exitSignal === null && allowed.includes(result.code!));
  assert.equal(text(path.join(evidence, `${label}.status`)), `${result.code}\n`);
  const exit = json(path.join(evidence, `${label}.exit.json`)) as { spawnError: unknown; deadlineFired: boolean };
  const group = json(path.join(evidence, `${label}.group.json`)) as { neededCleanup: boolean; drained: boolean };
  assert.equal(exit.spawnError, null); assert.equal(exit.deadlineFired, false);
  assert.equal(group.neededCleanup, false); assert.equal(group.drained, true);
  for (const suffix of ["stdout", "stderr"]) assert(fs.statSync(path.join(evidence, `${label}.${suffix}`)).size <= 64 * 1024 * 1024);
  // Nonzero stays capture.passed=false; completion only permits retained continuation.
}
const cohortRoot = (id: string) => path.join(evidence, "cohorts", id);
const selected: Record<string, Binary> = {};
const metadata: Record<string, ReturnType<typeof identity>> = {};
let admitted = false;
function sealBuild(label: string, cargo: string) {
  metadata[cargo] = identity(cargo);
  for (const suffix of ["stdout", "stderr", "status", "exit.json", "group.json"])
    metadata[path.join(evidence, `${label}.${suffix}`)] = identity(path.join(evidence, `${label}.${suffix}`));
  assert.deepEqual(metadata[cargo], metadata[path.join(evidence, `${label}.stdout`)]);
}
function retainTree(source: string, destination: string) {
  if (!fs.existsSync(source)) return;
  assert(fs.lstatSync(source).isDirectory(), "exclusive raw tree required");
  fs.mkdirSync(destination, { recursive: true });
  for (const item of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, item.name), to = path.join(destination, item.name);
    if (item.isDirectory()) retainTree(from, to);
    else {
      assert(item.isFile(), "raw symlink or unknown writer refused");
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
      assert.deepEqual(identity(from), identity(to));
    }
  }
}
function pending(): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
      if (["node_modules", "target", ".git"].includes(entry.name)) continue;
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.snap\.(?:new|actual)$/.test(entry.name)) found.push(file);
    }
  };
  for (const folder of ["crates/vize_canon", "crates/vize_maestro", "tests/snapshots"]) walk(folder);
  return found.sort();
}
function retainPending(destination: string, files = pending()) {
  for (const file of files) {
    const actual = identity(path.join(root, file));
    const to = path.join(destination, file); fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, file), to, fs.constants.COPYFILE_EXCL);
    assert.deepEqual(actual, identity(to)); assert.deepEqual(actual, identity(path.join(root, file)));
  }
  return files;
}
async function finalize() {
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
      const result = await call("after", [process.execPath, path.join(driver, "verify.ts"), "after", evidence], env, true);
      if (!result.passed) failures.push("source-binary-provider-finalization-failed");
    } catch (error) { failures.push(String(error)); }
    if (allDrained && Date.now() < finalDeadline) {
      try {
        const pendingFiles = retainPending(path.join(evidence, "final-pending"));
        if (lane === "sdk7" && pendingFiles.length) failures.push("SDK-pending-snapshots-remain-failed");
        const unitRoot = path.join(root, "target/nextest/full/canon-unit-projections",
          `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${process.env.GITHUB_SHA}`);
        retainTree(unitRoot, path.join(evidence, "final-unit-projections"));
      }
      catch (error) { failures.push(String(error)); }
    } else failures.push("pending-retention-unavailable");
  }
  for (const name of ["source-admission.json", "source-before.json", "source-after.json", "binary-custody.json"])
    if (!fs.existsSync(path.join(evidence, name))) save(path.join(evidence, name), {
      available: false, incomplete: true, observed: false, failures,
      reason: "unavailable receipt is not substituted with a favorable boundary", qualified: false,
    });
  save(terminal, { attempted: true, drained: allDrained, globalAborted: cancel.signal.aborted,
    firstStepEpochMs: firstStep, finalEndpointMs: finalDeadline, settledAtMs: Date.now(), failures, qualified: false });
  if (failures.length) process.exitCode = 1;
}
function assessRetainedObservations() {
  const file = path.join(evidence, "observation-inventory.json");
  if (lane !== "main43" || fs.existsSync(file)) return;
  assert(allDrained && !cancel.signal.aborted && Date.now() < finalDeadline,
    "no complete assessment after global abort/unknown group/final endpoint");
  const final = json(path.join(evidence, "finalization.json")) as { failures: string[] };
  assert.equal(final.failures.length, 0, "final custody required for observation assessment");
  const custody = json(path.join(evidence, "binary-custody.json")) as { observed: boolean; unchanged: boolean; completeInventory: boolean };
  assert(custody.observed && custody.unchanged && custody.completeInventory);
  const originals = json(path.join(evidence, "all-original-cohorts.json")) as { genuineFailure: boolean }[];
  assert.equal(originals.length, 3); assert(originals.every(x => x.genuineFailure));
  const rows: unknown[] = [], counts: unknown[] = [];
  let observed = 0;
  for (const cohort of p.cohorts) {
    const receipt = json(path.join(cohortRoot(cohort.id), "observer-return.json")) as {
      source: string; cohort: string; ownerCount: number;
      observations: { path: string; observed: boolean; identity: unknown }[];
      failures: string[];
    };
    assert.equal(receipt.source, p.productSource.sha); assert.equal(receipt.cohort, cohort.id);
    assert.equal(receipt.ownerCount, cohort.expectedOwners);
    assert.deepEqual(receipt.observations.map(x => x.path).sort(), cohort.outputs.map(x => x.path).sort());
    observed += receipt.observations.filter(x => x.observed && x.identity !== null).length;
    rows.push(...receipt.observations); counts.push({ cohort: cohort.id, owners: receipt.ownerCount, outputs: receipt.observations.length, failures: receipt.failures });
  }
  save(file, { plannedOwners: 35, plannedOutputs: 43, observedRawOutputs: observed,
    all43RawOutputsObserved: observed === 43, cohorts: counts, rows,
    observationAcceptance: false, qualified: false, snapshotAccepted: false,
    note: "Observed bytes and all failure lists require independent full packet/closure review; counts grant no acceptance or program credit." });
}
interface ProductSource {
  sourceBoundary(root: string, sha: string): unknown;
  selectBinary(raw: string, root: string, id: string, profile: string): Binary;
  unitCaptureDirectory(root: string, eventSha: string): string;
}
interface ProductPackets {
  executedOne(owner: Owner, stdout: string): boolean;
  unitCaptureFiles(directory: string): string[];
  retainUnitRaw(directory: string, before: string[], destination: string): string[];
}
let failure: string | null = null;
try {
  executionAdmission(p);
  if (lane === "sdk7") {
    const sdk = p.sdkSeparatePlan as typeof p.sdkSeparatePlan & { reviewed: boolean; executionAllowed: boolean };
    assert(sdk.reviewed === true && sdk.executionAllowed === true, "SDK source-only refusal");
  }
  admitted = true;
  if (mode === "finalize") await finalize();
  else if (mode === "donor") {
    const result = await call("controls-donor", [process.execPath, "--test", path.join(driver, "../canon-fixed-native/capture.test.ts")]);
    assert(result.passed);
    controlsPassed(text(path.join(evidence, "controls-donor.stdout")), 4, p.controls.donorControls);
    save(path.join(evidence, "donor-controls.json"), { passed: 4, skipped: 0, beforeProductCheckout: true });
  } else if (mode === "preflight") {
    assert.deepEqual(json(path.join(evidence, "donor-controls.json")), { passed: 4, skipped: 0, beforeProductCheckout: true });
    assert(await call("admission", [process.execPath, path.join(driver, "verify.ts"), "admission", evidence]).then(r => r.passed));
    for (const [label, argv, count, names] of [
      ["controls-product", [process.execPath, ...p.controls.productArgv.slice(1)], 25, p.controls.linuxCollectorControls],
    ] as const) {
      const result = await call(label, [...argv]); assert(result.passed);
      controlsPassed(text(path.join(evidence, `${label}.stdout`)), count, [...names]);
    }
    const prior = retainPending(path.join(evidence, "preexisting-pending"));
    assert.equal(prior.length, 0, "fresh product checkout required before Cargo");
    save(path.join(evidence, "preflight.json"), { donorPassed: 4, productPassed: 25, skipped: 0, beforeCargo: true, qualified: false });
  } else {
    assert.deepEqual(json(path.join(evidence, "preflight.json")), { donorPassed: 4, productPassed: 25, skipped: 0, beforeCargo: true, qualified: false });
    for (const [label, argv] of [
      ["rustc", ["rustc", "-Vv"]], ["cargo", ["cargo", "-Vv"]],
      ["nextest", ["cargo", "nextest", "--version"]], ["corsa", [corsa, "--version"]],
    ] as const) assert((await call(label, [...argv])).passed);
    assert((await call("before", [process.execPath, path.join(driver, "verify.ts"), "before", evidence])).passed);
    const source = await import(pathToFileURL(path.join(root, "tools/support/compat/github/capture-callable-props-source.ts")).href) as ProductSource;
    const packets = await import(pathToFileURL(path.join(root, "tools/support/compat/github/capture-callable-props-packets.ts")).href) as ProductPackets;
    const before = source.sourceBoundary(root, p.productSource.sha), provider = identity(corsa);
    const boundary = (id: string) => {
      assert.deepEqual(source.sourceBoundary(root, p.productSource.sha), before);
      assert.deepEqual(identity(corsa), provider);
      const rows = Object.fromEntries(Object.entries(selected).filter(([key]) => key.startsWith(id + "/")));
      for (const row of Object.values(rows)) assert.deepEqual(identity(row.binary), row.identity);
      return { source: p.productSource, provider, binaries: rows };
    };
    if (lane === "main43") {
      for (const cohort of p.cohorts) {
        const out = cohortRoot(cohort.id); fs.mkdirSync(out, { recursive: true });
        const build = await call(cohort.build.label, cohort.build.argv); assert(build.passed);
        const cargo = path.join(out, "cargo.jsonl");
        fs.copyFileSync(path.join(evidence, `${cohort.build.label}.stdout`), cargo, fs.constants.COPYFILE_EXCL);
        sealBuild(cohort.build.label, cargo);
        for (const spec of cohort.binaries) {
          const binary = source.selectBinary(text(cargo), root, spec.id, "ci");
          selected[`${cohort.id}/${spec.id}`] = binary;
          if (spec.test) {
            const label = `list-${spec.id}`, listed = await call(label, [binary.binary, "--list", "--format", "terse"]); assert(listed.passed);
            const lines = text(path.join(evidence, `${label}.stdout`)).split("\n");
            for (const owner of cohort.owners.filter(o => o.binary === spec.id))
              assert.equal(lines.filter(line => line === `${owner.filter}: test`).length, 1);
          }
        }
      }
      save(path.join(evidence, "selected.json"), selected); save(path.join(evidence, "metadata-before.json"), metadata);
      const sealed: { cohort: string; outcome: string; genuineFailure: boolean; completedOwners: number; atMs: number }[] = [];
      for (const cohort of p.cohorts) {
        const out = cohortRoot(cohort.id);
        save(path.join(out, "normal-before.json"), boundary(cohort.id));
        const results: { owner: string; outcome: string; status: number | null }[] = [];
        for (const owner of cohort.owners) {
          const binary = selected[`${cohort.id}/${owner.binary}`]!;
          const ownerRoot = path.join(out, "normal", owner.id), hooks = path.join(ownerRoot, "hooks");
          fs.mkdirSync(ownerRoot, { recursive: true });
          const normalEnv = { ...env, COHORT: cohort.id,
            VIZE_GOLDEN_CAPTURE: path.join(hooks, "golden"), VIZE_LOOSE_LISTENER_PACKET_DIR: path.join(hooks, "listener"),
            VIZE_TEMPLATE_EMIT_TS40_CAPTURE: path.join(hooks, "maestro") };
          if (owner.binary === "cli") Object.assign(normalEnv, { VIZE_BIN: binary.binary, CORSA_BIN: corsa, UPDATE_SNAPSHOTS: "0" });
          else Object.assign(normalEnv, { CARGO_MANIFEST_DIR: path.join(root, "crates", cohort.binaries[0]!.package) });
          const unitDir = source.unitCaptureDirectory(root, process.env.GITHUB_SHA!), unitsBefore = packets.unitCaptureFiles(unitDir);
          const label = `normal-${owner.id}`;
          const argv = owner.binary === "cli" ? [process.execPath, ...cohort.normal.nodeArgv!.slice(1)] : [binary.binary, owner.filter, "--exact", "--nocapture", "--test-threads=1"];
          const result = await call(label, argv, normalEnv);
          completed(label, result, [0, cohort.normal.allowedCompletedFailureStatus]);
          retainPending(path.join(ownerRoot, "raw-pending"), cohort.outputs.filter(x => x.owner === owner.id).flatMap(x => [x.path + ".new", x.path + ".actual"]).filter(file => fs.existsSync(path.join(root, file))));
          if (owner.filter.includes("loose_is_listener_")) packets.retainUnitRaw(unitDir, unitsBefore, path.join(ownerRoot, "raw-unit-projections"));
          const stdout = text(path.join(evidence, `${label}.stdout`));
          assert(packets.executedOne(owner, stdout));
          const outcome = owner.binary === "cli" ? nodeOutcome(stdout, result.code) : rustOutcome(stdout, owner.filter, result.code);
          if (outcome === "FAIL") assert(assertionWitness(stdout, text(path.join(evidence, `${label}.stderr`)), owner.binary === "cli"),
            "completed assertion witness required; infrastructure failure cannot admit an observer");
          results.push({ owner: owner.id, outcome, status: result.code });
          save(path.join(ownerRoot, "normal.json"), { owner, binary, commandCwd: root, outcome, status: result.code, capturePassed: result.passed, continuationOnly: outcome === "FAIL", qualified: false });
        }
        const genuineFailure = results.length === cohort.expectedOwners && results.some(r => r.outcome === "FAIL");
        const receipt = { cohort: cohort.id, outcome: genuineFailure ? "FAIL" : "PASS", genuineFailure, completedOwners: results.length, atMs: Date.now() };
        save(path.join(out, "normal-after.json"), boundary(cohort.id));
        save(path.join(out, "original-cohort.json"), { ...receipt, results, qualified: false }); sealed.push(receipt);
      }
      save(path.join(evidence, "all-original-cohorts.json"), sealed);
      const expectedPending = new Set(p.sourceCustody.formalOutputs.flatMap(x => [x.path + ".new", x.path + ".actual"]));
      const foreignPending = pending().filter(file => !expectedPending.has(file));
      retainPending(path.join(evidence, "unplanned-normal-pending"), foreignPending);
      save(path.join(evidence, "original-pending-closure.json"), { foreignPending, admitted: foreignPending.length === 0 });
      assert.equal(foreignPending.length, 0, "unplanned normal outputs retain FAIL and hold every observer");
      assert.equal(sealed.length, 3); assert(sealed.every(r => r.genuineFailure && r.outcome === "FAIL"), "all-three genuine FAIL gate holds every observer");
      assert(!cancel.signal.aborted);
      for (const cohort of p.cohorts) {
        const out = cohortRoot(cohort.id), observerEnv: NodeJS.ProcessEnv = { ...env, COHORT: cohort.id, VIZE_ORIGINAL_COHORT_OUTCOME: "failure", VIZE_CALLABLE_PROPS_DEADLINE_MS: String(deadline) };
        if (cohort.id === "ecosystem-products") Object.assign(observerEnv, { VIZE_BIN: selected[`${cohort.id}/cli`]!.binary, CORSA_BIN: corsa, VIZE_CALLABLE_PROPS_CLI_PROFILE: "ci", VIZE_CALLABLE_PROPS_CORSA_SHA256: provider.sha256 });
        else observerEnv.CARGO_MANIFEST_DIR = path.join(root, "crates", cohort.binaries[0]!.package);
        save(path.join(out, "observer-before.json"), { ...boundary(cohort.id), sealedOriginals: sealed, outerForcePass: "0", innerForcePassAuthority: "source-owned commandEnvironment only" });
        const label = `observe-${cohort.id}`, result = await call(label, [process.execPath, path.join(driver, "observe.ts"), out, cohort.id], observerEnv);
        completed(label, result, [0, 1]);
        save(path.join(out, "observer-after.json"), boundary(cohort.id));
        save(path.join(out, "observer-phase.json"), { rawStatus: result.code, capturePassed: result.passed, originalOutcome: "FAIL", continuationOnly: result.code === 1, qualified: false });
      }
    } else {
      const sdk = p.sdkSeparatePlan, out = cohortRoot("sdk7"); fs.mkdirSync(out, { recursive: true });
      const build = await call(sdk.build.label, sdk.build.argv); assert(build.passed);
      const cargo = path.join(out, "cargo.jsonl"); fs.copyFileSync(path.join(evidence, `${sdk.build.label}.stdout`), cargo, fs.constants.COPYFILE_EXCL);
      sealBuild(sdk.build.label, cargo);
      const binary = selectSdk(text(cargo), root, { ...sdk.target, id: "sdk7", target: sdk.target.name }); selected["sdk7/sdk7"] = binary;
      save(path.join(evidence, "selected.json"), selected); save(path.join(evidence, "metadata-before.json"), metadata);
      const listed = await call("list-sdk7", [binary.binary, "--list", "--format", "terse"]); assert(listed.passed);
      const lines = text(path.join(evidence, "list-sdk7.stdout")).split("\n");
      for (const owner of sdk.owners) assert.equal(lines.filter(line => line === `${owner.filter}: test`).length, 1);
      const results: { filter: string; outcome: string; golden: string }[] = [];
      for (const [i, owner] of sdk.owners.entries()) {
        const golden = path.join(out, `owner-${i}`, "golden"); assert(!fs.existsSync(golden));
        const sdkEnv = { ...env, CARGO_MANIFEST_DIR: path.join(root, "crates/vize_canon"), VIZE_GOLDEN_CAPTURE: golden };
        const label = `sdk-${i}`, result = await call(label, [binary.binary, owner.filter, "--exact", "--nocapture", "--test-threads=1"], sdkEnv);
        completed(label, result, [0, 101]);
        const outcome = rustOutcome(text(path.join(evidence, `${label}.stdout`)), owner.filter, result.code);
        results.push({ filter: owner.filter, outcome, golden });
        save(path.join(out, `owner-${i}`, "normal.json"), { owner, binary, outcome, status: result.code,
          capturePassed: result.passed, forcePass: "0", qualified: false });
      }
      const constants: Record<string, unknown> = {};
      for (const name of sdk.compiledConstants) {
        const copies = sdk.constantProducers.map(filter => {
          const row = results.find(r => r.filter === filter)!; assert(row);
          const file = path.join(row.golden, name); return { file, identity: identity(file) };
        });
        assert.equal(copies.length, 2); assert.deepEqual(fs.readFileSync(copies[0]!.file), fs.readFileSync(copies[1]!.file)); constants[name] = copies;
      }
      save(path.join(out, "sdk-seven.json"), { results, constants, logicalConstants: 2, retainedCopies: 4, allPassed: results.every(r => r.outcome === "PASS"), qualified: false });
      assert(results.every(r => r.outcome === "PASS"), "all seven exact SDK owners must pass");
    }
  }
} catch (error) { failure = String(error); process.exitCode = 1; }
finally {
  if (mode === "run" || mode === "finalize") {
    if (allDrained && Object.keys(selected).length && !fs.existsSync(path.join(evidence, "selected.json")))
      save(path.join(evidence, "selected.json"), selected);
    if (allDrained && Object.keys(metadata).length && !fs.existsSync(path.join(evidence, "metadata-before.json")))
      save(path.join(evidence, "metadata-before.json"), metadata);
    try { await finalize(); } catch (error) { failure ??= String(error); process.exitCode = 1; }
    if (mode === "run" && lane === "main43")
      try { assessRetainedObservations(); } catch (error) { failure ??= String(error); process.exitCode = 1; }
  }
  const terminal = path.join(evidence, `driver-${mode}.json`);
  if (!fs.existsSync(terminal)) save(terminal, { state: "unqualified", lane, failure, outcomes, source: p.productSource,
    globalAborted: cancel.signal.aborted, allDrained, originalFailuresPreserved: true, qualified: false,
    snapshotAccepted: false, nativeAdoptionCredit: false, performanceCredit: false, fullCliApiProgramCredit: false });
}
// The original normal and observer failures remain red even with a complete observation archive.
if (mode === "run" && lane === "main43") process.exitCode = 1;

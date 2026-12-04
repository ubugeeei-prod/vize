import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { capture } from "../canon-fixed-native/capture.ts";
import { identity, json, loadPlan, save, text, type Binary } from "./plan.ts";

const p = loadPlan(),
  root = fs.realpathSync(process.cwd());
const [mode] = process.argv.slice(2),
  lane = process.env.VIZE_CALLABLE43_LANE;
assert(lane === "main43" || lane === "sdk7");
assert(mode === "donor" || mode === "preflight" || mode === "run" || mode === "finalize");
const evidence = path.join(process.env.RUNNER_TEMP ?? "", "canon-callable43-evidence", lane);
assert(path.isAbsolute(evidence));
fs.mkdirSync(evidence, { recursive: true });
const firstStep = Number(process.env.VIZE_FIXED_NATIVE_FIRST_STEP_MS);
const deadline = Number(process.env.VIZE_FIXED_NATIVE_DEADLINE_MS),
  finalDeadline = deadline + 120000;
assert(Number.isSafeInteger(firstStep) && firstStep <= Date.now());
assert.equal(deadline, firstStep + 17 * 60000);
const corsa = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  VIZE_TEST_REQUIRE_TSGO: "1",
  INSTA_UPDATE: "new",
  INSTA_FORCE_PASS: "0",
  NEXTEST_PROFILE: "full",
  CORSA_PATH: corsa,
  GITHUB_WORKSPACE: root,
};
for (const key of [
  "VIZE_TEST_DISABLE_TSGO",
  "CARGO_MANIFEST_DIR",
  "UPDATE_SNAPSHOTS",
  "VIZE_ORIGINAL_COHORT_OUTCOME",
  "VIZE_BIN",
  "CORSA_BIN",
  "VIZE_GOLDEN_CAPTURE",
  "VIZE_LOOSE_LISTENER_PACKET_DIR",
  "VIZE_TEMPLATE_EMIT_TS40_CAPTURE",
  "VIZE_CALLABLE_PROPS_DEADLINE_MS",
  "VIZE_CALLABLE_PROPS_CLI_PROFILE",
  "VIZE_CALLABLE_PROPS_CORSA_SHA256",
])
  delete env[key];
const cancel = new AbortController();
process.once("SIGTERM", () => cancel.abort());
process.once("SIGINT", () => cancel.abort());
const journal = path.join(evidence, "group-drain-state.json");
let allDrained = fs.existsSync(journal) ? (json(journal) as { drained: boolean }).drained : true;
const outcomes: { label: string; passed: boolean; code: number | null; drained: boolean }[] = [];
const keys = [
  "COHORT",
  "NEXTEST_PROFILE",
  "CARGO_MANIFEST_DIR",
  "GITHUB_WORKSPACE",
  "GITHUB_SHA",
  "GITHUB_WORKFLOW_SHA",
  "GITHUB_RUN_ID",
  "GITHUB_RUN_ATTEMPT",
  "INSTA_UPDATE",
  "INSTA_FORCE_PASS",
  "UPDATE_SNAPSHOTS",
  "VIZE_TEST_REQUIRE_TSGO",
  "VIZE_TEST_DISABLE_TSGO",
  "CORSA_PATH",
  "VIZE_BIN",
  "CORSA_BIN",
  "VIZE_GOLDEN_CAPTURE",
  "VIZE_LOOSE_LISTENER_PACKET_DIR",
  "VIZE_TEMPLATE_EMIT_TS40_CAPTURE",
  "VIZE_ORIGINAL_COHORT_OUTCOME",
  "VIZE_CALLABLE_PROPS_DEADLINE_MS",
  "VIZE_CALLABLE_PROPS_CLI_PROFILE",
  "VIZE_CALLABLE_PROPS_CORSA_SHA256",
];
const context = (label: string, argv: string[], phaseEnv: NodeJS.ProcessEnv) => ({
  label,
  argv,
  repositoryRoot: root,
  commandCwd: root,
  crateManifestRoot:
    phaseEnv.CARGO_MANIFEST_DIR ??
    (phaseEnv.COHORT === "ecosystem-products" ? path.join(root, "crates/vize") : null),
  fixtureRoots: [
    ...new Set([
      ...p.sourceCustody.runtimeInputPins
        .filter((x) => x.path.startsWith("tests/_fixtures/"))
        .map((x) => path.join(root, path.dirname(x.path))),
      ...(phaseEnv.COHORT === "ecosystem-products"
        ? [path.join(root, "tests/_fixtures/_projects/ecosystem-products")]
        : []),
    ]),
  ],
  firstStepEpochMs: firstStep,
  workEndpointMs: deadline,
  finalEndpointMs: finalDeadline,
  environment: Object.fromEntries(keys.map((key) => [key, phaseEnv[key] ?? null])),
  outerKernel:
    "cb0 byte-exact; post-exit64MiB refusal,2s naturaldrain grace,no fsync/initial-survivor claim",
});
async function call(label: string, argv: string[], phaseEnv = env, finalizing = false) {
  assert(allDrained, "unknown owned group prevents further commands");
  if (!finalizing) assert(!cancel.signal.aborted, "global abort prevents payload admission");
  save(path.join(evidence, `${label}.context-before.json`), context(label, argv, phaseEnv));
  fs.writeFileSync(journal, JSON.stringify({ drained: false, label }) + "\n");
  allDrained = false;
  const result = await capture({
    evidence,
    label,
    argv,
    cwd: root,
    env: phaseEnv,
    deadline: finalizing ? finalDeadline : deadline,
    signal: finalizing ? undefined : cancel.signal,
  });
  allDrained = result.drained;
  fs.writeFileSync(journal, JSON.stringify({ drained: allDrained, label }) + "\n");
  outcomes.push({ label, passed: result.passed, code: result.code, drained: result.drained });
  save(path.join(evidence, `${label}.context-after.json`), {
    ...context(label, argv, phaseEnv),
    raw: result,
    available: result.drained,
    globalAborted: cancel.signal.aborted,
  });
  console.log(`${label}: ${JSON.stringify(result)}`);
  assert(allDrained, "unknown owned group blocks decoding/custody/assessment");
  return result;
}
function completed(label: string, result: Awaited<ReturnType<typeof call>>, allowed: number[]) {
  assert(!cancel.signal.aborted, "global abort cannot authorize continuation");
  assert(result.drained && result.exitSignal === null && allowed.includes(result.code!));
  assert.equal(text(path.join(evidence, `${label}.status`)), `${result.code}\n`);
  const exit = json(path.join(evidence, `${label}.exit.json`)) as {
    spawnError: unknown;
    deadlineFired: boolean;
  };
  const group = json(path.join(evidence, `${label}.group.json`)) as {
    neededCleanup: boolean;
    drained: boolean;
  };
  assert.equal(exit.spawnError, null);
  assert.equal(exit.deadlineFired, false);
  assert.equal(group.neededCleanup, false);
  assert.equal(group.drained, true);
  for (const suffix of ["stdout", "stderr"])
    assert(fs.statSync(path.join(evidence, `${label}.${suffix}`)).size <= 64 * 1024 * 1024);
  // Nonzero stays capture.passed=false; completion only permits retained continuation.
}
const cohortRoot = (id: string) => path.join(evidence, "cohorts", id);
const selected: Record<string, Binary> = {};
const metadata: Record<string, ReturnType<typeof identity>> = {};
let admitted = false;
function sealBuild(label: string, cargo: string) {
  metadata[cargo] = identity(cargo);
  for (const suffix of ["stdout", "stderr", "status", "exit.json", "group.json"])
    metadata[path.join(evidence, `${label}.${suffix}`)] = identity(
      path.join(evidence, `${label}.${suffix}`),
    );
  assert.deepEqual(metadata[cargo], metadata[path.join(evidence, `${label}.stdout`)]);
}

export function admit() {
  admitted = true;
}
export {
  admitted,
  allDrained,
  call,
  cancel,
  cohortRoot,
  completed,
  corsa,
  deadline,
  env,
  evidence,
  finalDeadline,
  firstStep,
  lane,
  metadata,
  mode,
  outcomes,
  p,
  root,
  sealBuild,
  selected,
};

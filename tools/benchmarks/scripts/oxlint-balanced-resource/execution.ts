import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { designManifest, PAIRS, schedule, SPEC } from "./design.ts";
import type { Variant } from "./design.ts";
import {
  assertFileIdentity,
  frozenSource,
  nativeCounters,
  normalizedReport,
  parseDarwinTime,
  sha256,
} from "./invariants.ts";
import type { Cohort, Plan, ProcessPacket } from "./model.ts";
import { assertEnvironment, helper, invocationIdentity, tracked } from "./prepare.ts";
import { installed } from "./providers.ts";
import type { Observation } from "./statistics.ts";
import { commandFor, configFor } from "./packets.ts";
import { verifyPreflight } from "./preflight.ts";

const json = (filename: string, value: unknown): void =>
  writeFileSync(filename, JSON.stringify(value, null, 2) + "\n");
export function loadPlan(filename: string): Plan {
  const value = JSON.parse(readFileSync(filename, "utf8")) as Plan;
  assert.equal(value.schema, "vize.oxlint.balanced-resource-execution.v1");
  assert.equal(value.designSha256, designManifest().sha256);
  assert.equal(path.resolve(filename), path.join(value.out, "plan.json"));
  assert.equal(value.driver, path.resolve(helper, "../../../.."));
  assert.equal(value.driverSha, process.env.DRIVER_SHA);
  assert.deepEqual(
    value.workflow,
    invocationIdentity(),
    "an earlier run/attempt cannot supply this cohort",
  );
  for (const variant of ["A", "B"] as const) {
    assert.equal(value.sources[variant], path.join(path.dirname(value.driver), variant));
    assert.equal(value.packages[variant], path.join(value.sources[variant], "npm/linter/oxlint"));
  }
  assert.equal(value.preload, path.join(helper, "preload.cts"));
  assert.equal(value.corpus, path.join(value.out, "corpus"));
  assert.equal(
    value.expectedNativeFilenames,
    path.join(value.out, "expected-native-filenames.json"),
  );
  assert.equal(value.image, path.join(value.out, "native-source-image", SPEC.native.binaryName));
  assert.ok(
    value.authorities.some(
      (entry) =>
        entry.path === value.image &&
        entry.bytes === SPEC.native.binaryBytes &&
        entry.sha256 === SPEC.native.binarySha256,
    ),
  );
  return value;
}
function planHash(plan: Plan): string {
  return sha256(readFileSync(path.join(plan.out, "plan.json")));
}
export function assertAuthority(plan: Plan): void {
  assertEnvironment();
  for (const [source, expected] of [
    [plan.sources.A, SPEC.base],
    [plan.sources.B, SPEC.head],
    [plan.driver, plan.driverSha],
  ] as const) {
    const result = spawnSync("/usr/bin/git", ["rev-parse", "HEAD"], {
      cwd: source,
      encoding: "utf8",
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), expected, "source/driver revision changed");
  }
  for (const identity of plan.authorities) assertFileIdentity(identity);
  for (const variant of ["A", "B"] as const)
    assert.deepEqual(
      tracked(plan.sources[variant], path.join(plan.out, "build-provider/node_modules")),
      JSON.parse(readFileSync(plan.sourceManifests[variant], "utf8")) as unknown,
    );
  assert.deepEqual(
    tracked(plan.driver, path.join(plan.out, "build-provider/node_modules")),
    JSON.parse(readFileSync(plan.driverManifest, "utf8")) as unknown,
  );
  const expected: unknown = JSON.parse(readFileSync(plan.providerManifest, "utf8"));
  const actual = [
    ...installed(path.join(plan.out, "build-provider")),
    ...installed(path.join(plan.out, "host-provider")),
  ];
  assert.deepEqual(actual, expected, "physical provider bytes or membership changed");
  const files = readdirSync(path.join(plan.corpus, "jsx-1000")).sort();
  const names = Array.from({ length: SPEC.input.files }, (_, index) => `${index}.jsx`).sort();
  assert.deepEqual(files, names);
  const source = frozenSource();
  for (const name of names)
    assert.equal(readFileSync(path.join(plan.corpus, "jsx-1000", name), "utf8"), source);
  assert.equal(readFileSync(path.join(plan.corpus, "expected-source.txt"), "utf8"), source);
  assert.deepEqual(
    JSON.parse(readFileSync(plan.expectedNativeFilenames, "utf8")) as unknown,
    Array.from({ length: SPEC.input.files }, (_, index) =>
      path.join(plan.corpus, "jsx-1000", `${index}.jsx`),
    ),
  );
  assert.deepEqual(
    readdirSync(plan.corpus)
      .filter((name) => name !== ".oxlintrc.json")
      .sort(),
    [".git", ".gitignore", "expected-source.txt", "jsx-1000", "node_modules"],
  );
  assert.deepEqual(readdirSync(path.join(plan.corpus, ".git")), []);
  assert.equal(readFileSync(path.join(plan.corpus, ".gitignore"), "utf8"), "node_modules/\n");
  assert.equal(readlinkSync(path.join(plan.corpus, "node_modules/oxlint/bin/oxlint")), plan.engine);
  appendFileSync(
    path.join(plan.out, "authority-checks.jsonl"),
    JSON.stringify({ time: new Date().toISOString(), planSha256: planHash(plan), passed: true }) +
      "\n",
  );
}
interface ChildPacket {
  status: number | null;
  signal: string | null;
  error: string | null;
  stdout: string;
  stderr: string;
}
async function child(
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeout: number,
): Promise<ChildPacket> {
  return new Promise((resolve) => {
    const processChild = spawn(command, args, {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      error: string | null = null;
    const stop = (reason: string): void => {
      error ??= reason;
      if (processChild.pid) {
        try {
          process.kill(-processChild.pid, "SIGKILL");
        } catch (failure) {
          if (!(failure instanceof Error && "code" in failure && failure.code === "ESRCH"))
            error += `; group kill failed: ${String(failure)}`;
        }
      }
    };
    const timer = setTimeout(
      () => stop("fixed process timeout; complete process group killed"),
      timeout,
    );
    processChild.stdout.setEncoding("utf8");
    processChild.stderr.setEncoding("utf8");
    processChild.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (Buffer.byteLength(stdout) > 8 * 1024 * 1024) stop("stdout packet exceeds fixed limit");
    });
    processChild.stderr.on("data", (chunk: string) => {
      stderr += chunk;
      if (Buffer.byteLength(stderr) > 8 * 1024 * 1024) stop("stderr packet exceeds fixed limit");
    });
    processChild.on("error", (failure) => {
      error = String(failure);
    });
    processChild.on("close", (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, error, stdout, stderr });
    });
  });
}
function environment(
  plan: Plan,
  variant: Variant,
  counters?: string,
  guard = false,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    LC_ALL: "C",
    LANG: "C",
    NODE_OPTIONS: `--require=${plan.preload}`,
    VIZE_BALANCED_IMAGE: plan.image,
    VIZE_BALANCED_RECEIPT: plan.receipt,
    VIZE_BALANCED_NATIVE_WRAPPER: path.join(plan.sources[variant], "npm/native/index.js"),
    ...(counters ? { VIZE_BALANCED_COUNTERS: counters } : {}),
    ...(guard
      ? { VIZE_BALANCED_PREFLIGHT_SOURCE: path.join(plan.corpus, "expected-source.txt") }
      : {}),
    ...(guard ? { VIZE_BALANCED_PREFLIGHT_FILENAMES: plan.expectedNativeFilenames } : {}),
    ...(guard && counters
      ? {
          VIZE_BALANCED_PREFLIGHT_IDENTITIES: counters.replace(/-native\.jsonl$/, "-binding.jsonl"),
        }
      : {}),
  };
}
async function run(
  plan: Plan,
  id: string,
  variant: Variant,
  phase: ProcessPacket["phase"],
  observation: Omit<Observation, "cpuSeconds" | "wallSeconds" | "maxRssBytes"> | null = null,
  timeout: number = SPEC.processTimeoutMs,
  predecessorVariant: Variant | null = null,
): Promise<ProcessPacket> {
  const config = configFor(plan, variant);
  writeFileSync(path.join(plan.corpus, ".oxlintrc.json"), config);
  const counters = path.join(plan.out, "processes", `${id}-native.jsonl`);
  assert.ok(!existsSync(counters));
  const measured = phase !== "preflight";
  const [executable, ...command] = commandFor(plan, variant, phase);
  assert.ok(executable);
  const result = await child(
    executable,
    command,
    plan.corpus,
    environment(plan, variant, counters, !measured),
    timeout,
  );
  const nativeRaw = existsSync(counters) ? readFileSync(counters, "utf8") : "";
  const raw: ProcessPacket = {
    id,
    variant,
    phase,
    predecessorVariant,
    command: [executable, ...command],
    cwd: plan.corpus,
    config,
    ...result,
    nativeRaw,
    resources: null,
    observation: null,
  };
  const filename = path.join(plan.out, "processes", `${id}.json`);
  // Always retain the full failed packet before parsing/acceptance.
  json(filename, raw);
  assert.equal(result.error, null, `${id}: child failed; raw retained`);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${id}: nonzero status; raw retained`);
  normalizedReport(result.stdout);
  nativeCounters(nativeRaw);
  const resources = measured ? parseDarwinTime(result.stderr) : null;
  if (!measured) assert.equal(result.stderr, "");
  const accepted: ProcessPacket = {
    ...raw,
    resources,
    observation:
      observation && resources
        ? {
            ...observation,
            cpuSeconds: resources.cpuSeconds,
            wallSeconds: resources.wallSeconds,
            maxRssBytes: resources.maxRssBytes,
          }
        : null,
  };
  json(filename, accepted);
  return accepted;
}
export async function preflight(plan: Plan): Promise<void> {
  assertAuthority(plan);
  mkdirSync(path.join(plan.out, "processes"));
  const functional = await child(
    process.execPath,
    ["--test", path.join(plan.packages.B, "src/tsrx-transport.test.ts")],
    plan.sources.B,
    {
      ...environment(plan, "B"),
      VIZE_OXLINT_TEST_ENTRYPOINT: plan.engine,
      VIZE_OXLINT_TSRX_CAPTURE: path.join(plan.out, "functional-packets.json"),
    },
    300000,
  );
  json(path.join(plan.out, "functional-process.json"), functional);
  assert.equal(functional.error, null);
  assert.equal(
    functional.status,
    0,
    "candidate complete functional/refusal suite failed before timers",
  );
  const records = [];
  for (const variant of ["A", "B"] as const)
    records.push(await run(plan, `preflight-${variant}`, variant, "preflight"));
  assert.deepEqual(normalizedReport(records[0]!.stdout), normalizedReport(records[1]!.stdout));
  assertAuthority(plan);
  json(path.join(plan.out, "preflight.json"), {
    schema: "vize.oxlint.balanced-preflight.v1",
    planSha256: planHash(plan),
    designSha256: plan.designSha256,
    fullNativeInputGuard: true,
    expectedNativeFilenamesSha256: sha256(readFileSync(plan.expectedNativeFilenames)),
    functionalProcessSha256: sha256(readFileSync(path.join(plan.out, "functional-process.json"))),
    functionalPacketsSha256: sha256(readFileSync(path.join(plan.out, "functional-packets.json"))),
    report: normalizedReport(records[0]!.stdout),
    recordIds: records.map((record) => record.id),
    records: Object.fromEntries(
      (["A", "B"] as const).map((variant) => [
        variant,
        {
          packet: sha256(
            readFileSync(path.join(plan.out, "processes", `preflight-${variant}.json`)),
          ),
          counter: sha256(
            readFileSync(path.join(plan.out, "processes", `preflight-${variant}-native.jsonl`)),
          ),
          binding: sha256(
            readFileSync(path.join(plan.out, "processes", `preflight-${variant}-binding.jsonl`)),
          ),
        },
      ]),
    ),
    passed: true,
  });
  verifyPreflight(plan);
}
export async function measure(plan: Plan): Promise<void> {
  const preflightValue = verifyPreflight(plan);
  assertAuthority(plan);
  const filename = path.join(plan.out, "cohort.json");
  assert.ok(!existsSync(filename), "a cohort is never rerun in place");
  const cohort: Cohort = {
    schema: "vize.oxlint.balanced-resource-cohort.v1",
    designSha256: plan.designSha256,
    planSha256: planHash(plan),
    preflightSha256: sha256(readFileSync(path.join(plan.out, "preflight.json"))),
    records: [],
    completed: false,
    failure: null,
  };
  const save = (): void => json(filename, cohort);
  save();
  const deadline = Date.now() + SPEC.measurementBudgetMs;
  const collect = async (
    id: string,
    variant: Variant,
    phase: ProcessPacket["phase"],
    observation: Omit<Observation, "cpuSeconds" | "wallSeconds" | "maxRssBytes"> | null,
  ): Promise<void> => {
    assert.ok(Date.now() < deadline, "fixed cohort safety cap exceeded; partial data is HOLD");
    const packet = await run(
      plan,
      id,
      variant,
      phase,
      observation,
      Math.min(SPEC.processTimeoutMs, deadline - Date.now()),
      cohort.records.at(-1)?.variant ?? null,
    );
    assert.deepEqual(
      normalizedReport(packet.stdout),
      preflightValue.report,
      "complete report changed during the fixed cohort",
    );
    cohort.records.push(packet);
    save();
  };
  try {
    for (const [index, variant] of SPEC.warmups.entries())
      await collect(`warmup-${index}`, variant, "warmup", null);
    for (const block of schedule()) {
      for (const [pairPosition, condition] of block.conditions.entries()) {
        for (const [position, variant] of PAIRS[condition].entries()) {
          assert.ok(position === 0 || position === 1);
          await collect(
            `c${block.cycle}-r${block.row}-p${pairPosition}-s${position}`,
            variant,
            "measured",
            {
              cycle: block.cycle,
              row: block.row,
              pairPosition,
              processPosition: position,
              condition,
              variant,
            },
          );
        }
      }
    }
    assert.equal(cohort.records.length, 264);
    assertAuthority(plan);
    cohort.completed = true;
  } catch (failure) {
    cohort.failure = String(failure);
    throw failure;
  } finally {
    save();
  }
}

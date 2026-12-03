/** Fixed first-step work/capture/archive/upload windows; no observer control enters a payload. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const actionRoot = path.dirname(fileURLToPath(import.meta.url));
export const digest = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");
export function durableJson(file: string, value: unknown): void {
  const descriptor = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeFileSync(descriptor, JSON.stringify(value, null, 2) + "\n");
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
}
export function plain(file: string): Buffer {
  const stat = fs.lstatSync(file);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), "physical observer file required");
  return fs.readFileSync(file);
}
export function object(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
const env = (name: string): string => {
  const value = process.env[name];
  assert.ok(value, `missing ${name}`);
  return value;
};
export function fixedRoots(): {
  budget: string;
  build: string;
  preflight: string;
  policy: string;
  upload: string;
} {
  const temp = fs.realpathSync(env("RUNNER_TEMP")),
    profile = env("BENCH_PROFILE");
  assert.ok(profile === "ci-opt" || profile === "release");
  return {
    budget: path.join(temp, "safe-functional-observer-budget"),
    build: path.join(temp, "safe-functional-build-evidence"),
    preflight: path.join(temp, `safe-functional-preflight-${profile}`),
    policy: path.join(temp, "safe-functional-build-config-policy.json"),
    upload: path.join(temp, "safe-functional-upload"),
  };
}
export interface ObserverBudget {
  schema: 1;
  startedAtMs: number;
  workDeadlineMs: number;
  captureDeadlineMs: number;
  archiveDeadlineMs: number;
  uploadDeadlineMs: number;
  run: string;
  attempt: string;
  profile: string;
  driverSha: string;
  actionRef: string;
  actionRepository: string;
  ownerFiles: Record<string, string>;
  node: { version: string; executable: string; sha256: string };
  roots: ReturnType<typeof fixedRoots>;
}
export const componentEvidenceRoot = (budget: ObserverBudget): string =>
  path.join(budget.roots.build, "workflow-steps", "controls", "physical-controls");
function ownerFiles(): Record<string, string> {
  return Object.fromEntries(
    fs
      .readdirSync(actionRoot)
      .sort()
      .map((file) => [file, digest(plain(path.join(actionRoot, file)))]),
  );
}
export function initializeBudget(): ObserverBudget {
  const startedAtMs = Date.now(),
    roots = fixedRoots();
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "linux");
  assert.match(process.version, /^v24\./u);
  assert.equal(env("GITHUB_ACTION_REPOSITORY"), "ubugeeei-prod/vize");
  const actionRef = env("GITHUB_ACTION_REF");
  assert.match(actionRef, /^[a-f0-9]{40}$/u);
  assert.match(env("NORMAL_QUALIFICATION_DRIVER_SHA"), /^[a-f0-9]{40}$/u);
  for (const root of [roots.budget, roots.build, roots.preflight, roots.policy, roots.upload])
    assert.ok(!fs.existsSync(root), "fresh fixed observer paths required");
  fs.mkdirSync(roots.budget);
  fs.mkdirSync(roots.build);
  const budget: ObserverBudget = {
    schema: 1,
    startedAtMs,
    workDeadlineMs: startedAtMs + 47 * 60000,
    captureDeadlineMs: startedAtMs + 49 * 60000,
    archiveDeadlineMs: startedAtMs + 52 * 60000,
    uploadDeadlineMs: startedAtMs + 57 * 60000,
    run: env("GITHUB_RUN_ID"),
    attempt: env("GITHUB_RUN_ATTEMPT"),
    profile: env("BENCH_PROFILE"),
    driverSha: env("NORMAL_QUALIFICATION_DRIVER_SHA"),
    actionRef,
    actionRepository: env("GITHUB_ACTION_REPOSITORY"),
    ownerFiles: ownerFiles(),
    node: {
      version: process.version,
      executable: process.execPath,
      sha256: digest(plain(process.execPath)),
    },
    roots,
  };
  durableJson(path.join(roots.budget, "budget.json"), budget);
  durableJson(path.join(roots.budget, "creation-ledger.json"), {
    build: { path: roots.build, created: true },
    preflight: { path: roots.preflight, created: false },
    policy: { path: roots.policy, created: false },
  });
  durableJson(path.join(roots.budget, "allocation.json"), {
    firstActionMaximumMs: 120000,
    workMs: 47 * 60000,
    finalCaptureMs: 120000,
    archiveMs: 180000,
    uploadMs: 300000,
    hardJobMarginMs: 60000,
    hardJobMs: 3600000,
    scope:
      "first executed action; infrastructure before action execution has no payload qualification",
  });
  fs.appendFileSync(
    env("GITHUB_ENV"),
    [
      `NORMAL_QUALIFICATION_BUDGET_FILE=${path.join(roots.budget, "budget.json")}`,
      `NORMAL_QUALIFICATION_NODE_EXECUTABLE=${process.execPath}`,
      `EVIDENCE_ROOT=${roots.build}`,
      `EVIDENCE=${roots.build}`,
      `BUILD_CONFIG_POLICY=${roots.policy}`,
      "",
    ].join("\n"),
  );
  return budget;
}
export function readBudget(expectedRef: string): ObserverBudget {
  const roots = fixedRoots(),
    raw = object(
      JSON.parse(plain(path.join(roots.budget, "budget.json")).toString("utf8")) as unknown,
    );
  assert.equal(raw.schema, 1);
  assert.equal(raw.run, env("GITHUB_RUN_ID"));
  assert.equal(raw.attempt, env("GITHUB_RUN_ATTEMPT"));
  assert.equal(raw.profile, env("BENCH_PROFILE"));
  assert.equal(raw.actionRef, expectedRef);
  assert.equal(raw.actionRepository, "ubugeeei-prod/vize");
  assert.match(env("NORMAL_QUALIFICATION_DRIVER_SHA"), /^[a-f0-9]{40}$/u);
  assert.equal(raw.driverSha, env("NORMAL_QUALIFICATION_DRIVER_SHA"));
  const node = object(raw.node);
  assert.ok(typeof node.version === "string" && /^v24\./u.test(node.version));
  assert.ok(typeof node.executable === "string" && path.isAbsolute(node.executable));
  assert.ok(typeof node.sha256 === "string" && /^[a-f0-9]{64}$/u.test(node.sha256));
  assert.deepEqual(raw.roots, roots);
  assert.deepEqual(raw.ownerFiles, ownerFiles());
  const start = raw.startedAtMs;
  assert.ok(
    typeof start === "number" && Number.isSafeInteger(start) && start > 0 && start <= Date.now(),
  );
  for (const [field, minutes] of [
    ["workDeadlineMs", 47],
    ["captureDeadlineMs", 49],
    ["archiveDeadlineMs", 52],
    ["uploadDeadlineMs", 57],
  ] as const)
    assert.equal(raw[field], start + minutes * 60000);
  return raw as unknown as ObserverBudget;
}
export function markCreated(expectedRef: string, label: "preflight" | "policy"): void {
  const budget = readBudget(expectedRef),
    file = path.join(budget.roots.budget, "creation-ledger.json");
  const ledger = object(JSON.parse(plain(file).toString("utf8")) as unknown),
    row = object(ledger[label]);
  assert.deepEqual(Object.keys(ledger).sort(), ["build", "policy", "preflight"]);
  for (const name of ["build", "preflight", "policy"] as const) {
    const entry = object(ledger[name]);
    assert.equal(entry.path, budget.roots[name]);
    assert.equal(typeof entry.created, "boolean");
  }
  assert.equal(row.path, budget.roots[label]);
  assert.equal(row.created, false);
  const stat = fs.lstatSync(budget.roots[label]);
  assert.ok(!stat.isSymbolicLink() && (label === "policy" ? stat.isFile() : stat.isDirectory()));
  row.created = true;
  const next = file + ".next";
  durableJson(next, ledger);
  fs.renameSync(next, file);
}
export function payloadEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(environment).filter(([key]) => !key.startsWith("NORMAL_QUALIFICATION_")),
  );
}

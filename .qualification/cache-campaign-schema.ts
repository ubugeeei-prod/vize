import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type Lane = "check-1" | "check-max" | "check-1-advisory";
export type Mode = "fresh" | "primed";
export type Role = "base" | "head";
export type CaseName = "candidate" | "base-control" | "head-control";
export type Side = 0 | 1;
export type Phase = "prime" | "timing" | "rss" | "probe";
export type RelocatedRole = "base" | "base-copy";

export interface CampaignPlan {
  schema: 1;
  id: string;
  baseSource: string;
  headSource: string;
  originalObservation: { run: number; reportSha256: string; retainCandidate: true };
  corpus: {
    generator: string;
    generatorSha256: string;
    sfcCount: number;
    sfcInventorySha256: string;
    packetSha256: string;
    fileCount: number;
    errorCount: number;
    warningCount: number;
    completeOriginalInventorySha256: string;
  };
  runtime: {
    vueVersion: string;
    vuePackageJsonSha256: string;
    corsaSha256: string;
    corsaVersion: string;
  };
  lanes: Lane[];
  modes: Mode[];
  cases: Record<CaseName, [Role, Role]>;
  pairs: number;
  primeRunsPerSide: number;
  rssRunsPerSide: number;
  timeoutSeconds: number;
  schedule: string;
  cachePolicy: { fresh: string; primed: string; home: "preserved"; osPageCache: string };
  sameBytesRelocatedProbe: RelocatedRole[];
  interpretation: string;
  advisoryMatching: {
    preregistration: string;
    preregistrationSha256: string;
    status: "prepared-not-dispatched";
    timedFormat: "default";
    authentication: "same-cache-format-only-json";
    originalInvocation: string;
    originalInvocationSha256: string;
    originalStdout: string;
    originalStdoutSha256: string;
    summaryFormatterSource: string;
    summaryFormatterSha256: string;
    summaryGrammar: "check-text-duration-debug-v1";
  };
  threadEnvironment: {
    "check-1": { RAYON_NUM_THREADS: "1"; GOMAXPROCS: "1"; servers: 1 };
    "check-max": { RAYON_NUM_THREADS: null; GOMAXPROCS: "8"; servers: "default" };
    "check-1-advisory": { RAYON_NUM_THREADS: "1"; GOMAXPROCS: "8"; servers: 1 };
  };
}

export function object(
  value: unknown,
  description: string,
): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), description);
}

export function exactKeys(
  value: Record<string, unknown>,
  keys: string[],
  description: string,
): void {
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), description);
}

export function natural(value: unknown, description: string): asserts value is number {
  assert(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, description);
}

export function strings(value: unknown, description: string): asserts value is string[] {
  assert(
    Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string"),
    description,
  );
}

export function jsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((entry: unknown) => jsonValue(entry));
  return typeof value === "object" && Object.values(value).every(jsonValue);
}

/** The same sorted-key UTF-8 representation used to freeze the original packet. */
export function encoded(value: unknown): Buffer {
  assert(jsonValue(value), "canonical evidence must be finite JSON");
  const sorted = (entry: JsonValue): JsonValue => {
    if (Array.isArray(entry)) return entry.map(sorted);
    if (entry !== null && typeof entry === "object") {
      return Object.fromEntries(
        Object.keys(entry)
          .sort()
          .map((key) => [key, sorted(entry[key]!)]),
      );
    }
    return entry;
  };
  return Buffer.from(JSON.stringify(sorted(value)), "utf8");
}

export function sha(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Validate the complete frozen schema without an untyped JSON assertion. */
export function parseCampaignPlan(value: unknown): CampaignPlan {
  object(value, "campaign plan must be an object");
  exactKeys(
    value,
    [
      "schema",
      "id",
      "baseSource",
      "headSource",
      "originalObservation",
      "corpus",
      "runtime",
      "lanes",
      "modes",
      "cases",
      "pairs",
      "primeRunsPerSide",
      "rssRunsPerSide",
      "timeoutSeconds",
      "schedule",
      "cachePolicy",
      "sameBytesRelocatedProbe",
      "interpretation",
      "threadEnvironment",
      "advisoryMatching",
    ],
    "unknown campaign plan fields",
  );
  assert.equal(value.schema, 1);
  for (const key of ["id", "baseSource", "headSource", "schedule", "interpretation"])
    assert(typeof value[key] === "string" && value[key].length > 0, `missing ${key}`);
  for (const key of ["baseSource", "headSource"])
    assert(/^[a-f0-9]{40}$/u.test(String(value[key])), `invalid ${key}`);
  for (const key of ["pairs", "primeRunsPerSide", "rssRunsPerSide", "timeoutSeconds"])
    natural(value[key], `invalid ${key}`);
  assert(
    typeof value.pairs === "number" && value.pairs > 0 && value.pairs % 2 === 0,
    "balanced pairs required",
  );
  assert.equal(value.primeRunsPerSide, 2, "each side must be separately primed twice");
  assert(typeof value.timeoutSeconds === "number" && value.timeoutSeconds > 0);
  object(value.originalObservation, "missing original observation");
  exactKeys(
    value.originalObservation,
    ["run", "reportSha256", "retainCandidate"],
    "unknown original observation fields",
  );
  natural(value.originalObservation.run, "invalid original run");
  assert.equal(value.originalObservation.retainCandidate, true);
  assert(
    typeof value.originalObservation.reportSha256 === "string" &&
      /^[a-f0-9]{64}$/u.test(value.originalObservation.reportSha256),
  );
  object(value.corpus, "missing corpus pins");
  exactKeys(
    value.corpus,
    [
      "generator",
      "generatorSha256",
      "sfcCount",
      "sfcInventorySha256",
      "packetSha256",
      "fileCount",
      "errorCount",
      "warningCount",
      "completeOriginalInventorySha256",
    ],
    "unknown corpus fields",
  );
  assert(typeof value.corpus.generator === "string" && value.corpus.generator.length > 0);
  for (const key of ["sfcCount", "fileCount", "errorCount", "warningCount"])
    natural(value.corpus[key], `invalid corpus ${key}`);
  for (const key of [
    "generatorSha256",
    "sfcInventorySha256",
    "packetSha256",
    "completeOriginalInventorySha256",
  ])
    assert(
      typeof value.corpus[key] === "string" && /^[a-f0-9]{64}$/u.test(value.corpus[key]),
      `invalid corpus ${key}`,
    );
  object(value.runtime, "missing runtime pins");
  exactKeys(
    value.runtime,
    ["vueVersion", "vuePackageJsonSha256", "corsaSha256", "corsaVersion"],
    "unknown runtime fields",
  );
  for (const key of ["vueVersion", "corsaVersion"])
    assert(
      typeof value.runtime[key] === "string" && value.runtime[key].length > 0,
      `invalid ${key}`,
    );
  for (const key of ["vuePackageJsonSha256", "corsaSha256"])
    assert(
      typeof value.runtime[key] === "string" && /^[a-f0-9]{64}$/u.test(value.runtime[key]),
      `invalid ${key}`,
    );
  strings(value.lanes, "invalid lanes");
  strings(value.modes, "invalid modes");
  assert(
    value.lanes.length > 0 &&
      new Set(value.lanes).size === value.lanes.length &&
      value.lanes.every(
        (lane) => lane === "check-1" || lane === "check-max" || lane === "check-1-advisory",
      ),
  );
  assert.deepEqual(value.modes, ["fresh", "primed"]);
  object(value.cases, "missing same-binary controls");
  assert.deepEqual(value.cases, {
    candidate: ["base", "head"],
    "base-control": ["base", "base"],
    "head-control": ["head", "head"],
  });
  object(value.cachePolicy, "missing cache policy");
  exactKeys(
    value.cachePolicy,
    ["fresh", "primed", "home", "osPageCache"],
    "unknown cache policy fields",
  );
  assert.equal(value.cachePolicy.home, "preserved");
  for (const key of ["fresh", "primed", "osPageCache"])
    assert(typeof value.cachePolicy[key] === "string" && value.cachePolicy[key].length > 0);
  assert.deepEqual(value.sameBytesRelocatedProbe, ["base", "base-copy", "base-copy", "base"]);
  object(value.advisoryMatching, "missing advisory preregistration");
  exactKeys(
    value.advisoryMatching,
    [
      "preregistration",
      "preregistrationSha256",
      "status",
      "timedFormat",
      "authentication",
      "originalInvocation",
      "originalInvocationSha256",
      "originalStdout",
      "originalStdoutSha256",
      "summaryFormatterSource",
      "summaryFormatterSha256",
      "summaryGrammar",
    ],
    "unknown advisory protocol fields",
  );
  assert.equal(
    value.advisoryMatching.preregistration,
    ".qualification/advisory-matching-preregistration.json",
  );
  assert(
    typeof value.advisoryMatching.preregistrationSha256 === "string" &&
      /^[a-f0-9]{64}$/u.test(value.advisoryMatching.preregistrationSha256),
  );
  assert.equal(value.advisoryMatching.status, "prepared-not-dispatched");
  assert.equal(value.advisoryMatching.timedFormat, "default");
  assert.equal(value.advisoryMatching.authentication, "same-cache-format-only-json");
  assert.equal(
    value.advisoryMatching.originalInvocation,
    ".qualification/original-advisory-invocation.json",
  );
  assert.equal(
    value.advisoryMatching.originalStdout,
    ".qualification/original-advisory-stdout.txt",
  );
  for (const key of ["originalInvocationSha256", "originalStdoutSha256", "summaryFormatterSha256"])
    assert(
      typeof value.advisoryMatching[key] === "string" &&
        /^[a-f0-9]{64}$/u.test(value.advisoryMatching[key]),
    );
  assert.equal(
    value.advisoryMatching.summaryFormatterSource,
    "crates/vize/src/commands/check/runner/output.rs",
  );
  assert.equal(value.advisoryMatching.summaryGrammar, "check-text-duration-debug-v1");
  assert.deepEqual(value.threadEnvironment, {
    "check-1": { RAYON_NUM_THREADS: "1", GOMAXPROCS: "1", servers: 1 },
    "check-max": { RAYON_NUM_THREADS: null, GOMAXPROCS: "8", servers: "default" },
    "check-1-advisory": { RAYON_NUM_THREADS: "1", GOMAXPROCS: "8", servers: 1 },
  });
  // Every nested field and literal has been checked above.
  return value as unknown as CampaignPlan;
}

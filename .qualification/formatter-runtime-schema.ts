/** Validate original unknown JSON in place before any typed use or side effect. */
import assert from "node:assert/strict";
import { isAbsolute, posix } from "node:path";
import {
  FORMATTER_GENERATOR_SHA,
  FORMATTER_SFC_INVENTORY_SHA,
  FORMATTER_VUE_PACKAGE_SHA,
  type InputManifest,
  type Inventory,
} from "./formatter-input-contract.ts";
import { encoded, exactKeys, object, sha } from "./native-cache/cache-campaign-schema.ts";
import { KNOWN_FROZEN_HASHES, SOURCES } from "./registration/prepare-registration.ts";
import {
  POLICY,
  globalRegistrationBytes,
  validateGlobalRegistration,
  validateVariantPlan,
  variantPlanBytes,
  type Cell,
  type Cohort,
  type Custody,
  type GlobalRegistration,
  type Observation,
  type Slot,
  type SourceBinding,
  type VariantPlan,
  type VariantRegistration,
  type Variant,
} from "./stats-family16/statistics.ts";

const WORKLOADS = ["c2", "optional-observer"] as const;
const LANES = ["1t", "max"] as const;
const VARIANTS = ["F4", "F5"] as const;
const ROLES = ["A1", "A2", "B"] as const;
const SLOT_KEYS = ["workload", "lane", "stratum", "block", "position", "role"] as const;
const CUSTODY_FLAGS = [
  "globalRegistrationArchivedBeforeEitherB",
  "sourceDriverAndArtifactsVerified",
  "completeRawEvidence",
  "completeCorrectness",
  "allFilesUnchanged",
  "executableHashesVerifiedBeforeAndAfter",
  "sourceProfileWorkloadsAffinityAndRootsVerified",
  "noCompilationInsideMeasurement",
  "scheduleArchivedBeforeB",
  "noCarryoverAssumptionAccepted",
  "cltAndNoDominantStratumAssumptionsAccepted",
];

function fields(
  value: unknown,
  names: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  object(value, `${label} must be an object`);
  exactKeys(value, [...names], `${label} has missing/unknown fields`);
}
function text(value: unknown, label: string): asserts value is string {
  assert(typeof value === "string" && value.length > 0 && !value.includes("\0"), label);
}
function hash(value: unknown, label: string): asserts value is string {
  assert(typeof value === "string" && /^[a-f0-9]{64}$/u.test(value), label);
}
function source(value: unknown, label: string): asserts value is string {
  assert(typeof value === "string" && /^[a-f0-9]{40}$/u.test(value), label);
}
function integer(
  value: unknown,
  minimum: number,
  maximum: number,
  label: string,
): asserts value is number {
  assert(
    typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= minimum &&
      value <= maximum,
    label,
  );
}
function positive(value: unknown, label: string): asserts value is number {
  assert(
    typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0 &&
      value <= Number.MAX_SAFE_INTEGER,
    label,
  );
}
function choices<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): asserts value is T {
  assert(typeof value === "string" && allowed.some((candidate) => candidate === value), label);
}
function array(value: unknown, label: string): asserts value is unknown[] {
  assert(Array.isArray(value), label);
}
function absolute(value: unknown, label: string): asserts value is string {
  text(value, label);
  assert(isAbsolute(value), label);
}
function filePath(value: unknown): asserts value is string {
  text(value, "inventory path must be a string");
  assert(
    !isAbsolute(value) &&
      value === posix.normalize(value) &&
      value !== "." &&
      !value.startsWith("../") &&
      !/[\\\r\n]/u.test(value),
    "inventory path escapes or changes its byte boundary",
  );
}

/** Digest checks intentionally preserve the producer's original object/key order. */
export function assertFormatterInventory(
  value: unknown,
  kind: "corpus" | "provider",
): asserts value is Inventory {
  fields(value, ["root", "files", "links", "bytes", "sfcFiles", "sha256"], `${kind} inventory`);
  absolute(value.root, "inventory root must be absolute");
  array(value.files, "inventory files must be an array");
  array(value.links, "inventory links must be an array");
  assert.equal(value.links.length, 0, "this physical input contract permits no links");
  assert(value.files.length > 0, "inventory must not be empty");
  const names: string[] = [],
    vue: string[] = [];
  let bytes = 0;
  for (const file of value.files) {
    fields(file, ["path", "bytes", "sha256"], "inventory file");
    filePath(file.path);
    integer(file.bytes, 0, Number.MAX_SAFE_INTEGER, "invalid inventory byte count");
    hash(file.sha256, "invalid inventory file digest");
    names.push(file.path);
    if (file.path.endsWith(".vue")) vue.push(file.path);
    bytes += file.bytes;
    assert(Number.isSafeInteger(bytes), "inventory total byte count overflow");
  }
  assert.equal(new Set(names).size, names.length, "duplicate inventory file");
  const walkOrder = (a: string, b: string) => {
    const left = a.split("/"),
      right = b.split("/");
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      if (left[i] !== right[i]) return left[i]! < right[i]! ? -1 : 1;
    }
    return left.length - right.length;
  };
  assert.deepEqual(
    names,
    [...names].sort(walkOrder),
    "inventory file order differs from the producer",
  );
  const present = new Set(names);
  for (const name of names) {
    const parts = name.split("/");
    for (let i = 1; i < parts.length; i++)
      assert(
        !present.has(parts.slice(0, i).join("/")),
        "inventory file is also a parent directory",
      );
  }
  integer(value.bytes, 0, Number.MAX_SAFE_INTEGER, "invalid inventory total");
  assert.equal(value.bytes, bytes, "inventory total does not match every file");
  array(value.sfcFiles, "inventory Vue paths required");
  assert.deepEqual(value.sfcFiles, vue, "inventory Vue paths are incomplete or reordered");
  hash(value.sha256, "invalid inventory digest");
  assert.equal(
    value.sha256,
    kind === "corpus"
      ? sha(JSON.stringify({ files: value.files, links: value.links }))
      : sha(encoded(value.files)),
    "complete inventory digest changed",
  );
}

export function assertFormatterInputManifest(value: unknown): asserts value is InputManifest {
  fields(value, ["schema", "version", "generatorSha256", "vue", "corpora"], "input manifest");
  assert.equal(value.schema, "vize.formatter-inputs");
  assert.equal(value.version, 1);
  assert.equal(value.generatorSha256, FORMATTER_GENERATOR_SHA);
  fields(value.vue, ["originalRoot", "packageJsonSha256", "version", "inventory"], "Vue provider");
  absolute(value.vue.originalRoot, "provider root must be absolute");
  assert.equal(value.vue.packageJsonSha256, FORMATTER_VUE_PACKAGE_SHA);
  assert.equal(value.vue.version, "3.6.0-beta.10");
  assertFormatterInventory(value.vue.inventory, "provider");
  assert.equal(value.vue.inventory.root, value.vue.originalRoot);
  const packageFile = value.vue.inventory.files.find((file) => file.path === "package.json");
  assert(
    packageFile && packageFile.bytes > 0 && packageFile.sha256 === FORMATTER_VUE_PACKAGE_SHA,
    "provider inventory must bind the exact pinned package metadata",
  );
  fields(value.corpora, [...WORKLOADS], "input contexts");
  const roots: string[] = [];
  for (const workload of WORKLOADS) {
    const context: unknown = value.corpora[workload];
    fields(
      context,
      ["inventory", "definition", "definitionSha256", "configContextSha256"],
      "input context",
    );
    assertFormatterInventory(context.inventory, "corpus");
    roots.push(context.inventory.root);
    assert.equal(context.inventory.files.length, 1005);
    assert.deepEqual(
      context.inventory.sfcFiles,
      Array.from({ length: 1000 }, (_, i) => `Component${String(i).padStart(4, "0")}.vue`),
    );
    const sfcs = context.inventory.files.filter((file) => file.path.endsWith(".vue"));
    const config = context.inventory.files.filter((file) => !file.path.endsWith(".vue"));
    assert.equal(
      sha(encoded(sfcs)),
      FORMATTER_SFC_INVENTORY_SHA,
      "original 1000-SFC bytes changed",
    );
    assert.deepEqual(
      config.map((file) => file.path),
      ["eslint.config.mjs", "index.html", "main.ts", "tsconfig.json", "vite.config.mjs"],
    );
    fields(context.definition, ["args", "count", "context"], "workload definition");
    assert.deepEqual(context.definition.args, ["fmt", "*.vue", "--check"], "normal argv changed");
    assert.equal(context.definition.count, 1000);
    assert.equal(context.definition.context, workload);
    hash(context.definitionSha256, "invalid workload definition digest");
    assert.equal(context.definitionSha256, sha(encoded(context.definition)));
    hash(context.configContextSha256, "invalid config context digest");
    assert.equal(context.configContextSha256, sha(encoded(config)));
  }
  assert.notEqual(roots[0], roots[1], "independent context owners required");
}

/** Every compiler option and include value is fixed by the unchanged generator. */
export function assertFormatterTsconfig(
  value: unknown,
  provider: string,
): asserts value is {
  compilerOptions: {
    target: "ESNext";
    module: "ESNext";
    moduleResolution: "bundler";
    strict: true;
    jsx: "preserve";
    noEmit: true;
    skipLibCheck: true;
    paths: { vue: string[] };
  };
  include: string[];
} {
  text(provider, "declared Vue provider required");
  assert.deepEqual(
    value,
    {
      compilerOptions: {
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "bundler",
        strict: true,
        jsx: "preserve",
        noEmit: true,
        skipLibCheck: true,
        paths: { vue: [provider] },
      },
      include: ["./*.vue"],
    },
    "complete frozen tsconfig options changed",
  );
}

function assertBinding(value: unknown): asserts value is SourceBinding {
  fields(
    value,
    [
      "baselineSourceSha",
      "candidateSourceSha",
      "driverSourceSha",
      "baselineExecutableSha256",
      "candidateExecutableSha256",
    ],
    "source binding",
  );
  source(value.baselineSourceSha, "invalid baseline source");
  source(value.candidateSourceSha, "invalid candidate source");
  source(value.driverSourceSha, "invalid driver source");
  hash(value.baselineExecutableSha256, "invalid baseline executable digest");
  hash(value.candidateExecutableSha256, "invalid candidate executable digest");
  assert.equal(value.baselineSourceSha, SOURCES.base.sha);
  assert.notEqual(value.baselineSourceSha, value.candidateSourceSha);
}
function assertRegisteredVariant(value: unknown): asserts value is VariantRegistration {
  fields(value, ["variant", "scheduleSeed", "analysisSeed", "binding"], "registered variant");
  choices(value.variant, VARIANTS, "invalid registered variant");
  hash(value.scheduleSeed, "invalid schedule seed");
  hash(value.analysisSeed, "invalid analysis seed");
  assertBinding(value.binding);
  assert.equal(value.binding.candidateSourceSha, SOURCES[value.variant].sha);
}
function assertGlobalShape(value: unknown): asserts value is GlobalRegistration {
  fields(
    value,
    ["schema", "freezeManifestSha256", "analysisModuleSha256", "variants"],
    "global registration",
  );
  assert.equal(value.schema, POLICY.schema);
  hash(value.freezeManifestSha256, "invalid frozen manifest digest");
  assert.equal(value.analysisModuleSha256, KNOWN_FROZEN_HASHES.familyModule);
  array(value.variants, "registered variants must be an array");
  assert.equal(value.variants.length, 2);
  for (const variant of value.variants) assertRegisteredVariant(variant);
}
export function assertFormatterGlobalRegistration(
  value: unknown,
): asserts value is GlobalRegistration {
  assertGlobalShape(value);
  validateGlobalRegistration(value);
}
function assertCell(value: unknown): asserts value is Cell {
  fields(value, ["workload", "lane", "repetitions", "expectedExitCode"], "plan cell");
  choices(value.workload, WORKLOADS, "invalid cell workload");
  choices(value.lane, LANES, "invalid cell lane");
  integer(value.repetitions, 1, 128, "invalid fixed repetitions");
  assert.equal(value.expectedExitCode, 1, "registered formatter check must exit1");
}
function assertSlotFields(value: Record<string, unknown>) {
  choices(value.workload, WORKLOADS, "invalid slot workload");
  choices(value.lane, LANES, "invalid slot lane");
  integer(value.stratum, 0, POLICY.strata - 1, "invalid slot stratum");
  integer(value.block, 0, POLICY.blocks - 1, "invalid slot block");
  integer(value.position, 0, 2, "invalid slot position");
  choices(value.role, ROLES, "invalid slot role");
}
function assertSlot(value: unknown): asserts value is Slot {
  fields(value, SLOT_KEYS, "plan slot");
  assertSlotFields(value);
}
function assertPlanShape(value: unknown): asserts value is VariantPlan {
  fields(
    value,
    [
      "schema",
      "variant",
      "globalRegistrationSha256",
      "scheduleSeed",
      "analysisSeed",
      "binding",
      "freezeManifestSha256",
      "analysisModuleSha256",
      "hostManifestSha256",
      "cells",
      "slots",
    ],
    "variant plan",
  );
  assert.equal(value.schema, POLICY.schema);
  choices(value.variant, VARIANTS, "invalid plan variant");
  for (const key of [
    "globalRegistrationSha256",
    "scheduleSeed",
    "analysisSeed",
    "freezeManifestSha256",
    "hostManifestSha256",
  ])
    hash(value[key], `invalid plan ${key}`);
  assert.equal(value.analysisModuleSha256, KNOWN_FROZEN_HASHES.familyModule);
  assertBinding(value.binding);
  assert.equal(value.binding.candidateSourceSha, SOURCES[value.variant].sha);
  array(value.cells, "plan cells must be an array");
  assert.equal(value.cells.length, 4);
  for (const cell of value.cells) assertCell(cell);
  array(value.slots, "plan slots must be an array");
  assert.equal(value.slots.length, 4 * POLICY.strata * POLICY.blocks * 3);
  for (const slot of value.slots) assertSlot(slot);
}
export function assertFormatterVariantPlan(value: unknown): asserts value is VariantPlan {
  assertPlanShape(value);
  validateVariantPlan(value);
}
function assertObservation(value: unknown, plan: VariantPlan): asserts value is Observation {
  fields(
    value,
    [
      ...SLOT_KEYS,
      "latencyDurationsMs",
      "latencyExitCodes",
      "peakRssBytes",
      "rssExitCode",
      "complete",
      "evidenceSha256",
    ],
    "cohort observation",
  );
  assertSlotFields(value);
  const cell = plan.cells.find(
    (cell) => cell.workload === value.workload && cell.lane === value.lane,
  );
  assert(cell, "observation outside registered cells");
  array(value.latencyDurationsMs, "latency samples must be an array");
  array(value.latencyExitCodes, "latency verdicts must be an array");
  assert.equal(value.latencyDurationsMs.length, cell.repetitions);
  assert.equal(value.latencyExitCodes.length, cell.repetitions);
  for (const duration of value.latencyDurationsMs)
    positive(duration, "invalid constituent latency");
  for (const status of value.latencyExitCodes) assert.equal(status, cell.expectedExitCode);
  integer(value.peakRssBytes, 1, Number.MAX_SAFE_INTEGER, "invalid peak RSS");
  assert.equal(value.rssExitCode, cell.expectedExitCode);
  assert.equal(value.complete, true);
  hash(value.evidenceSha256, "invalid complete raw evidence digest");
}
function assertCustody(value: unknown, plan: VariantPlan): asserts value is Custody {
  fields(
    value,
    ["globalRegistrationSha256", "variantPlanSha256", ...CUSTODY_FLAGS],
    "cohort custody",
  );
  assert.equal(value.globalRegistrationSha256, plan.globalRegistrationSha256);
  assert.equal(value.variantPlanSha256, sha(variantPlanBytes(plan)));
  for (const flag of CUSTODY_FLAGS) assert.equal(value[flag], true, `missing ${flag} custody`);
}
export function assertFormatterCohort(value: unknown, plan: VariantPlan): asserts value is Cohort {
  assertFormatterVariantPlan(plan);
  fields(value, ["variant", "observations", "custody"], "complete cohort");
  assert.equal(value.variant, plan.variant);
  assertCustody(value.custody, plan);
  array(value.observations, "cohort observations must be an array");
  assert.equal(value.observations.length, plan.slots.length);
  for (let i = 0; i < value.observations.length; i++) {
    const observation: unknown = value.observations[i];
    assertObservation(observation, plan);
    const slot = plan.slots[i]!;
    for (const name of SLOT_KEYS)
      assert.equal(
        observation[name],
        slot[name],
        "missing/duplicate/reordered registered observation",
      );
  }
}

/** Full outer wrappers are checked before invoking the typed frozen validators. */
export function assertFormatterGlobalWrapper(
  value: unknown,
): asserts value is { policy: typeof POLICY; registration: GlobalRegistration } {
  fields(value, ["policy", "registration"], "global registration wrapper");
  assert.deepEqual(value.policy, POLICY);
  assertFormatterGlobalRegistration(value.registration);
  // Exercise the unchanged canonical serializer only after complete shape validation.
  globalRegistrationBytes(value.registration);
}
export function assertFormatterPlanWrapper(
  value: unknown,
): asserts value is { policy: typeof POLICY; plan: VariantPlan } {
  fields(value, ["policy", "plan"], "variant plan wrapper");
  assert.deepEqual(value.policy, POLICY);
  assertFormatterVariantPlan(value.plan);
}

export function assertFormatterRawArtifactReceipt(
  value: unknown,
  expected: { variant: Variant; driverSource: string; runId: string; attempt: string },
): asserts value is {
  variant: Variant;
  driverSource: string;
  runId: string;
  attempt: string;
  artifactId: string;
  archiveSha256: string;
  archiveBytes: number;
  artifactDigest: string;
  interpretation: string;
} {
  fields(
    value,
    [
      "variant",
      "driverSource",
      "runId",
      "attempt",
      "artifactId",
      "archiveSha256",
      "archiveBytes",
      "artifactDigest",
      "interpretation",
    ],
    "raw artifact receipt",
  );
  choices(value.variant, VARIANTS, "invalid raw artifact variant");
  source(value.driverSource, "invalid raw artifact driver");
  for (const name of ["runId", "attempt", "artifactId"])
    assert(
      typeof value[name] === "string" && /^[1-9]\d*$/u.test(value[name]),
      `invalid raw artifact ${name}`,
    );
  hash(value.archiveSha256, "invalid complete raw archive digest");
  integer(value.archiveBytes, 1, Number.MAX_SAFE_INTEGER, "invalid complete raw archive size");
  assert(
    typeof value.artifactDigest === "string" &&
      /^(?:sha256:)?[a-f0-9]{64}$/u.test(value.artifactDigest),
    "invalid immutable Actions artifact digest",
  );
  assert.equal(
    value.interpretation,
    "complete raw archive binding; original cohort/plan bytes copied unchanged",
  );
  for (const name of ["variant", "driverSource", "runId", "attempt"] as const)
    assert.equal(value[name], expected[name], `raw archive ${name} does not match this run`);
}

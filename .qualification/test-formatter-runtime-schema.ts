/** In-memory unknown-input faults only; no CLI, filesystem mutation or lottery. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  FORMATTER_GENERATOR_SHA,
  FORMATTER_VUE_PACKAGE_SHA,
  type InputManifest,
  type Inventory,
} from "./formatter-input-contract.ts";
import {
  assertFormatterCohort,
  assertFormatterGlobalWrapper,
  assertFormatterInputManifest,
  assertFormatterInventory,
  assertFormatterPlanWrapper,
  assertFormatterTsconfig,
  assertFormatterRawArtifactReceipt,
} from "./formatter-runtime-schema.ts";
import { encoded, object, sha } from "./native-cache/cache-campaign-schema.ts";
import { KNOWN_FROZEN_HASHES, SOURCES } from "./registration/prepare-registration.ts";
import { materializeFormatterInputs } from "./formatter-inputs.ts";
import {
  createGlobalRegistration,
  createVariantPlan,
  globalRegistrationBytes,
  variantPlanBytes,
  type Cohort,
  type VariantPlan,
} from "./stats-family16/statistics.ts";

function inputFixture(): InputManifest {
  const original: unknown = JSON.parse(
    readFileSync(new URL("./native-cache/original-corpus.json", import.meta.url), "utf8"),
  );
  assertFormatterInventory(original, "corpus");
  const files = [{ path: "package.json", bytes: 100, sha256: FORMATTER_VUE_PACKAGE_SHA }];
  const provider: Inventory = {
    root: "/synthetic/provider/vue",
    files,
    links: [],
    bytes: 100,
    sfcFiles: [],
    sha256: sha(encoded(files)),
  };
  const context = (name: "c2" | "optional-observer") => {
    const inventory = { ...structuredClone(original), root: `/synthetic/${name}` };
    const definition = { args: ["fmt", "*.vue", "--check"], count: 1000 as const, context: name };
    return {
      inventory,
      definition,
      definitionSha256: sha(encoded(definition)),
      configContextSha256: sha(
        encoded(inventory.files.filter((file) => !file.path.endsWith(".vue"))),
      ),
    };
  };
  return {
    schema: "vize.formatter-inputs",
    version: 1,
    generatorSha256: FORMATTER_GENERATOR_SHA,
    vue: {
      originalRoot: provider.root,
      packageJsonSha256: FORMATTER_VUE_PACKAGE_SHA,
      version: "3.6.0-beta.10",
      inventory: provider,
    },
    corpora: { c2: context("c2"), "optional-observer": context("optional-observer") },
  };
}
function registrationFixture() {
  return createGlobalRegistration({
    freezeManifestSha256: "5".repeat(64),
    analysisModuleSha256: KNOWN_FROZEN_HASHES.familyModule,
    variants: (["F4", "F5"] as const).map((variant, i) => ({
      variant,
      scheduleSeed: String(i * 2 + 1).repeat(64),
      analysisSeed: String(i * 2 + 2).repeat(64),
      binding: {
        baselineSourceSha: SOURCES.base.sha,
        candidateSourceSha: SOURCES[variant].sha,
        driverSourceSha: "a".repeat(40),
        baselineExecutableSha256: "b".repeat(64),
        candidateExecutableSha256: (variant === "F4" ? "c" : "d").repeat(64),
      },
    })),
  });
}
function planFixture() {
  const registration = registrationFixture();
  return createVariantPlan(registration, "F4", {
    hostManifestSha256: "e".repeat(64),
    cells: (["c2", "optional-observer"] as const).flatMap((workload) =>
      (["1t", "max"] as const).map((lane) => ({
        workload,
        lane,
        repetitions: 2,
        expectedExitCode: 1,
      })),
    ),
  });
}
function cohortFixture(plan: VariantPlan): Cohort {
  return {
    variant: plan.variant,
    observations: plan.slots.map((slot, i) => ({
      ...slot,
      latencyDurationsMs: [10 + (i % 3), 11],
      latencyExitCodes: [1, 1],
      peakRssBytes: 64000 + i,
      rssExitCode: 1,
      complete: true,
      evidenceSha256: "f".repeat(64),
    })),
    custody: {
      globalRegistrationSha256: plan.globalRegistrationSha256,
      variantPlanSha256: sha(variantPlanBytes(plan)),
      globalRegistrationArchivedBeforeEitherB: true,
      sourceDriverAndArtifactsVerified: true,
      completeRawEvidence: true,
      completeCorrectness: true,
      allFilesUnchanged: true,
      executableHashesVerifiedBeforeAndAfter: true,
      sourceProfileWorkloadsAffinityAndRootsVerified: true,
      noCompilationInsideMeasurement: true,
      scheduleArchivedBeforeB: true,
      noCarryoverAssumptionAccepted: true,
      cltAndNoDominantStratumAssumptionsAccepted: true,
    },
  };
}
function change(value: unknown, path: readonly (string | number)[], replacement: unknown) {
  assert(path.length > 0);
  const [key, ...rest] = path;
  if (Array.isArray(value)) {
    assert(typeof key === "number");
    if (rest.length) change(value[key], rest, replacement);
    else value[key] = replacement;
  } else {
    object(value, "fault fixture path must be an object");
    assert(typeof key === "string");
    if (rest.length) change(value[key], rest, replacement);
    else value[key] = replacement;
  }
}

test("complete input guards preserve every original field, object and serialized byte", () => {
  const value: unknown = inputFixture(),
    before = JSON.stringify(value);
  object(value, "fixture required");
  const originalCorpora = value.corpora;
  assertFormatterInputManifest(value);
  assert.equal(value.corpora, originalCorpora);
  assert.equal(JSON.stringify(value), before);
});

test("input guard rejects nested types, paths, duplicates, counts, hashes and changed argv", () => {
  const faults: [readonly (string | number)[], unknown][] = [
    [["unknown"], true],
    [["version"], "1"],
    [["vue", "version"], "3.5.0"],
    [["vue", "inventory", "files", 0, "unknown"], true],
    [["vue", "inventory", "files", 0, "sha256"], 7],
    [["vue", "inventory", "sha256"], "0".repeat(64)],
    [["corpora", "c2", "inventory", "files", 0, "path"], "../escape.vue"],
    [["corpora", "c2", "inventory", "files", 0, "bytes"], -1],
    [["corpora", "c2", "inventory", "files", 0, "sha256"], "0".repeat(64)],
    [["corpora", "c2", "inventory", "bytes"], 1],
    [["corpora", "c2", "inventory", "sfcFiles"], []],
    [["corpora", "c2", "inventory", "links"], [{ path: "a", target: "/escape" }]],
    [["corpora", "c2", "definition", "count"], 999],
    [["corpora", "c2", "definition", "context"], "optional-observer"],
    [
      ["corpora", "c2", "definition", "args"],
      ["fmt", "*.vue", "--write"],
    ],
    [["corpora", "c2", "definitionSha256"], "0".repeat(64)],
    [["corpora", "optional-observer", "configContextSha256"], "0".repeat(64)],
  ];
  for (const [path, replacement] of faults) {
    const value: unknown = inputFixture();
    change(value, path, replacement);
    assert.throws(
      () => assertFormatterInputManifest(value),
      { name: "AssertionError" },
      JSON.stringify(path),
    );
  }
});

test("a correctly hashed but malformed external manifest is rejected before input copies", () => {
  const owner = mkdtempSync(join(tmpdir(), "vize-formatter-schema-control-"));
  try {
    const artifact = join(owner, "artifact"),
      destination = join(owner, "input-copy");
    mkdirSync(artifact);
    const reference = inputFixture();
    const bad: unknown = structuredClone(reference);
    change(bad, ["corpora", "c2", "definition", "args"], ["fmt", "elsewhere", "--write"]);
    const bytes = JSON.stringify(bad, null, 2) + "\n";
    writeFileSync(join(artifact, "manifest.json"), bytes);
    assert.throws(
      () =>
        materializeFormatterInputs(artifact, destination, sha(bytes), {
          providerInventorySha256: reference.vue.inventory.sha256,
          workloads: {
            c2: {
              definitionSha256: reference.corpora.c2.definitionSha256,
              configContextSha256: reference.corpora.c2.configContextSha256,
              sfcCount: 1000,
            },
            "optional-observer": {
              definitionSha256: reference.corpora["optional-observer"].definitionSha256,
              configContextSha256: reference.corpora["optional-observer"].configContextSha256,
              sfcCount: 1000,
            },
          },
        }),
      /normal argv changed/u,
    );
    assert.equal(existsSync(destination), false);
  } finally {
    rmSync(owner, { recursive: true, force: true });
  }
});

test("both actual digest conventions and directory-walk ordering are guarded without rewriting", () => {
  const files = [
    { path: "dist/a.js", bytes: 1, sha256: "1".repeat(64) },
    { path: "dist-tags.json", bytes: 2, sha256: "2".repeat(64) },
  ];
  const provider: Inventory = {
    root: "/synthetic/provider",
    files,
    links: [],
    bytes: 3,
    sfcFiles: [],
    sha256: sha(encoded(files)),
  };
  const before = JSON.stringify(provider);
  assertFormatterInventory(provider, "provider");
  assert.equal(JSON.stringify(provider), before);
  assert.throws(() => assertFormatterInventory(provider, "corpus"));
  const corpus = { ...provider, sha256: sha(JSON.stringify({ files, links: [] })) };
  assertFormatterInventory(corpus, "corpus");
  assert.throws(() => assertFormatterInventory(corpus, "provider"));
});

test("every original tsconfig option/include is guarded, with only the declared provider value variable", () => {
  const value: unknown = {
    compilerOptions: {
      target: "ESNext",
      module: "ESNext",
      moduleResolution: "bundler",
      strict: true,
      jsx: "preserve",
      noEmit: true,
      skipLibCheck: true,
      paths: { vue: ["/pinned/vue"] },
    },
    include: ["./*.vue"],
  };
  assertFormatterTsconfig(value, "/pinned/vue");
  for (const [path, replacement] of [
    [["compilerOptions", "strict"], false],
    [["compilerOptions", "paths", "other"], ["./escape"]],
    [["compilerOptions", "noEmit"], "true"],
    [["include"], ["./**/*"]],
  ] satisfies [readonly (string | number)[], unknown][]) {
    const bad: unknown = structuredClone(value);
    change(bad, path, replacement);
    assert.throws(() => assertFormatterTsconfig(bad, "/pinned/vue"));
  }
});

test("full registration/plan guards preserve frozen canonical bytes and all insertion order", () => {
  const registration = registrationFixture();
  const raw: unknown = JSON.parse(globalRegistrationBytes(registration));
  assertFormatterGlobalWrapper(raw);
  assert.equal(globalRegistrationBytes(raw.registration), globalRegistrationBytes(registration));
  const plan = planFixture();
  const wrapped: unknown = JSON.parse(variantPlanBytes(plan));
  assertFormatterPlanWrapper(wrapped);
  assert.equal(variantPlanBytes(wrapped.plan), variantPlanBytes(plan));
});

test("unknown registration/plan faults reject before typed frozen validators can assume shape", () => {
  const registration: unknown = JSON.parse(globalRegistrationBytes(registrationFixture()));
  for (const [path, replacement] of [
    [["registration", "variants"], null],
    [["registration", "variants", 0, "binding"], []],
    [["registration", "variants", 0, "binding", "driverSourceSha"], 7],
    [["registration", "variants", 0, "unknown"], true],
    [["policy", "margin"], 1],
  ] satisfies [readonly (string | number)[], unknown][]) {
    const bad: unknown = structuredClone(registration);
    change(bad, path, replacement);
    assert.throws(() => assertFormatterGlobalWrapper(bad), { name: "AssertionError" });
  }
  const wrapped: unknown = JSON.parse(variantPlanBytes(planFixture()));
  for (const [path, replacement] of [
    [["plan", "cells"], null],
    [["plan", "slots"], "not-array"],
    [["plan", "cells", 0, "repetitions"], "2"],
    [["plan", "cells", 0, "expectedExitCode"], 0],
    [["plan", "slots", 0, "position"], "0"],
    [["plan", "slots", 0, "role"], null],
    [["plan", "slots", 0, "block"], 7],
    [["plan", "slots", 0, "unknown"], true],
    [["plan", "binding", "candidateSourceSha"], SOURCES.F5.sha],
    [["plan", "hostManifestSha256"], false],
  ] satisfies [readonly (string | number)[], unknown][]) {
    const bad: unknown = structuredClone(wrapped);
    change(bad, path, replacement);
    assert.throws(() => assertFormatterPlanWrapper(bad), { name: "AssertionError" });
  }
});

test("complete cohort guard preserves every scheduled row and constituent in original order", () => {
  const plan = planFixture(),
    value: unknown = cohortFixture(plan),
    before = JSON.stringify(value);
  assertFormatterCohort(value, plan);
  assert.equal(value.observations.length, 1728);
  assert.equal(JSON.stringify(value), before);
});

test("cohort nested statuses, complete counts, finite costs, evidence and custody cannot be skipped", () => {
  const plan = planFixture();
  const faults: [readonly (string | number)[], unknown][] = [
    [["unknown"], true],
    [["observations"], {}],
    [["observations", 0], null],
    [["observations", 0, "role"], "unknown"],
    [["observations", 0, "latencyDurationsMs"], [1]],
    [
      ["observations", 0, "latencyDurationsMs"],
      [1, Number.NaN],
    ],
    [
      ["observations", 0, "latencyDurationsMs"],
      [1, Number.POSITIVE_INFINITY],
    ],
    [
      ["observations", 0, "latencyExitCodes"],
      [1, "1"],
    ],
    [["observations", 0, "rssExitCode"], 0],
    [["observations", 0, "peakRssBytes"], 1.5],
    [["observations", 0, "complete"], "true"],
    [["observations", 0, "evidenceSha256"], 7],
    [["observations", 0, "unknown"], true],
    [["custody", "completeRawEvidence"], false],
    [["custody", "completeCorrectness"], "true"],
    [["custody", "variantPlanSha256"], "0".repeat(64)],
    [["custody", "unknown"], true],
  ];
  for (const [path, replacement] of faults) {
    const value: unknown = cohortFixture(plan);
    change(value, path, replacement);
    assert.throws(
      () => assertFormatterCohort(value, plan),
      { name: "AssertionError" },
      JSON.stringify(path),
    );
  }
  const duplicate = cohortFixture(plan);
  const reordered: unknown = {
    ...duplicate,
    observations: [
      duplicate.observations[1],
      duplicate.observations[0],
      ...duplicate.observations.slice(2),
    ],
  };
  assert.throws(() => assertFormatterCohort(reordered, plan), /reordered/u);
  assert.throws(() =>
    assertFormatterCohort({ ...duplicate, observations: duplicate.observations.slice(1) }, plan),
  );
});

test("complete raw artifact binding requires exact run, hashes, size and original receipt fields", () => {
  const expected = {
    variant: "F4" as const,
    driverSource: "a".repeat(40),
    runId: "12345",
    attempt: "1",
  };
  const receipt = {
    ...expected,
    artifactId: "6789",
    archiveSha256: "b".repeat(64),
    archiveBytes: 100,
    artifactDigest: "c".repeat(64),
    interpretation: "complete raw archive binding; original cohort/plan bytes copied unchanged",
  };
  assertFormatterRawArtifactReceipt(receipt, expected);
  for (const [key, value] of Object.entries({
    unknown: true,
    archiveBytes: -1,
    artifactDigest: "not-a-digest",
    driverSource: "d".repeat(40),
    runId: "54321",
    attempt: 1,
    artifactId: 6789,
  }))
    assert.throws(() => assertFormatterRawArtifactReceipt({ ...receipt, [key]: value }, expected));
});

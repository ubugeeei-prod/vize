/** Pure fixture JSON and a temporary write marker. No product/host/build/lottery. */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertFormatterPreparationManifest,
  FORMATTER_EXTRA_FILE_PATHS,
  FORMATTER_FROZEN_ROLE_PATHS,
} from "./formatter-preparation-schema.ts";
import { encoded, object, sha } from "./native-cache/cache-campaign-schema.ts";
import {
  BUILD_ARGS,
  KNOWN_FROZEN_HASHES,
  SOURCES,
  SOURCE_LOCKS,
} from "./registration/prepare-registration.ts";
import {
  createGlobalRegistration,
  globalRegistrationBytes,
  POLICY,
  type GlobalRegistration,
} from "./stats-family16/statistics.ts";

const DRIVER = "a".repeat(40);
const ROOT = "/synthetic/preparation/driver";
const HELPER_SHA = "40c0308e73c78b618ade4e9a04b0cb73c1597fac1583829cf56fd401a7c27a39";
const GUARD_SHA = "124bea9d804c57b96b5d2c74a4dc79c2be117b4349116fc4c3ad623920d0c44e";
const COMPILER_ENV = [
  "RUSTC",
  "RUSTC_WRAPPER",
  "RUSTC_WORKSPACE_WRAPPER",
  "RUSTFLAGS",
  "CARGO_ENCODED_RUSTFLAGS",
  "CARGO_BUILD_TARGET",
  "CARGO_BUILD_BUILD_DIR",
  "CARGO_PROFILE_CI_OPT_LTO",
  "CARGO_PROFILE_CI_OPT_CODEGEN_UNITS",
  "CARGO_PROFILE_CI_OPT_STRIP",
  "CARGO_PROFILE_CI_OPT_DEBUG",
  "CARGO_PROFILE_CI_OPT_OPT_LEVEL",
];
const binaryHash = (variant: string) => sha(`synthetic-normal-${variant}`);
const manifestBytes = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
function registered(manifest: unknown): GlobalRegistration {
  return createGlobalRegistration({
    freezeManifestSha256: sha(manifestBytes(manifest)),
    analysisModuleSha256: KNOWN_FROZEN_HASHES.familyModule,
    variants: (["F4", "F5"] as const).map((variant, index) => ({
      variant,
      scheduleSeed: String(index * 2 + 1).repeat(64),
      analysisSeed: String(index * 2 + 2).repeat(64),
      binding: {
        baselineSourceSha: SOURCES.base.sha,
        candidateSourceSha: SOURCES[variant].sha,
        driverSourceSha: DRIVER,
        baselineExecutableSha256: binaryHash("base"),
        candidateExecutableSha256: binaryHash(variant),
      },
    })),
  });
}
function roleHash(role: string) {
  switch (role) {
    case "familyModule":
      return KNOWN_FROZEN_HASHES.familyModule;
    case "generator":
      return KNOWN_FROZEN_HASHES.generator;
    case "observationHelper":
      return KNOWN_FROZEN_HASHES.observationHelper;
    case "cacheHelper":
      return KNOWN_FROZEN_HASHES.cacheHelper;
    case "nativeArtifactVerifier":
      return KNOWN_FROZEN_HASHES.nativeArtifactVerifier;
    case "registrationHelper":
      return HELPER_SHA;
    default:
      return sha(role);
  }
}
function artifact(variant: "base" | "F4" | "F5") {
  const owner = `/synthetic/preparation/binaries/${variant}`;
  const file = (name: string) => ({
    path: join(owner, name),
    bytes: 10,
    sha256: name === "vize" ? binaryHash(variant) : sha(`${variant}/${name}`),
  });
  return {
    variant,
    owner,
    source: { ...SOURCES[variant] },
    sourceRoot: `/synthetic/preparation/sources/${variant}`,
    actualSourceInspection: {
      sourceSha: SOURCES[variant].sha,
      treeSha: SOURCES[variant].tree,
      clean: true,
      sourceLocks: { ...SOURCE_LOCKS },
      manifests: {
        "Cargo.toml": "8".repeat(64),
        "Cargo.lock": SOURCE_LOCKS["Cargo.lock"],
        ".cargo/config.toml": null,
        ".cargo/config": null,
      },
    },
    payload: file("payload.json"),
    files: Object.fromEntries(
      ["vize", "build.json", "build.json.stdout.jsonl", "build.json.stderr.txt"].map((name) => [
        name,
        file(name),
      ]),
    ),
    recipe: {
      cargo: { executable: "cargo", args: [...BUILD_ARGS], version: "cargo 1.100.0 (synthetic)" },
      rustc: "rustc 1.100.0 (synthetic)",
      profile: {
        name: "ci-opt",
        source: "synthetic ci-opt profile",
        artifact: {
          opt_level: "3",
          debuginfo: 0,
          debug_assertions: false,
          overflow_checks: false,
          test: false,
        },
      },
      features: ["default", "glyph", "maestro"],
      compilerEnvironment: Object.fromEntries(COMPILER_ENV.map((name) => [name, null])),
    },
    sourceLocks: { ...SOURCE_LOCKS },
  };
}
function fixture() {
  const frozenFiles = Object.fromEntries(
    Object.entries(FORMATTER_FROZEN_ROLE_PATHS).map(([role, local]) => [
      role,
      {
        path: join(ROOT, local),
        bytes: 10,
        sha256: roleHash(role),
      },
    ]),
  );
  const manifest = {
    schema: "vize.formatter-registration-preparation",
    version: 1,
    purpose:
      "prospective family16 registration only; not a correctness/performance qualification verdict",
    policy: { ...POLICY },
    pipeline: {
      driver: { sourceSha: DRIVER, treeSha: "f".repeat(40), clean: true },
      sources: structuredClone(SOURCES),
    },
    sourceLocks: { ...SOURCE_LOCKS },
    frozenFiles,
    artifacts: (["base", "F4", "F5"] as const).map(artifact),
    correctnessAndWorkloadProtocol: {
      correctnessProtocolSha256: roleHash("protocol"),
      workloads: Object.fromEntries(
        (["c2", "optional-observer"] as const).map((workload) => [
          workload,
          {
            definitionSha256: sha(
              encoded({ args: ["fmt", "*.vue", "--check"], count: 1000, context: workload }),
            ),
            configContextSha256: sha(`synthetic-config-${workload}`),
            sfcCount: 1000,
          },
        ]),
      ),
      inputManifestSha256: sha("synthetic-input-manifest"),
      providerInventorySha256: sha("synthetic-complete-provider"),
      assumptions: {
        noCarryoverAccepted: true,
        cltAndNoDominantStratumAccepted: true,
        scope:
          "prospectively accepted conditional assumptions, not empirical proof; all registered diagnostics may add HOLD",
      },
      additionalExecutedFiles: Object.fromEntries(
        Object.entries(FORMATTER_EXTRA_FILE_PATHS).map(([name, local]) => [
          name,
          {
            path: join(ROOT, local),
            bytes: 10,
            sha256: name === "stats-family16/protocol-guards.ts" ? GUARD_SHA : sha(name),
          },
        ]),
      ),
    },
    workloadGeneratorSha256: KNOWN_FROZEN_HASHES.generator,
    custody:
      "caller uploads this artifact with trusted custody before either B; host calibration plans freeze separately before own B",
  };
  return { manifest, registration: registered(manifest) };
}
function replace(
  root: unknown,
  path: readonly (string | number)[],
  value: unknown,
  remove = false,
) {
  let current = root;
  for (const key of path.slice(0, -1)) {
    if (typeof key === "number") {
      assert(Array.isArray(current));
      current = current[key];
    } else {
      object(current, "fixture path object required");
      current = current[key];
    }
  }
  const last = path.at(-1);
  assert(typeof last === "string", "fixture leaf must be an object key");
  object(current, "fixture leaf parent required");
  if (remove) delete current[last];
  else current[last] = value;
}

test("complete preparation manifest preserves original objects, key order and canonical bytes", () => {
  const { manifest, registration } = fixture();
  const before = manifestBytes(manifest),
    registrationBefore = globalRegistrationBytes(registration);
  const raw: unknown = manifest;
  assertFormatterPreparationManifest(raw, registration, DRIVER);
  assert.equal(raw, manifest);
  assert.equal(raw.correctnessAndWorkloadProtocol, manifest.correctnessAndWorkloadProtocol);
  assert.equal(
    raw.correctnessAndWorkloadProtocol.workloads,
    manifest.correctnessAndWorkloadProtocol.workloads,
  );
  assert.equal(typeof raw.correctnessAndWorkloadProtocol.providerInventorySha256, "string");
  assert.equal(raw.correctnessAndWorkloadProtocol.workloads.c2.sfcCount, 1000);
  assert.equal(manifestBytes(raw), before);
  assert.equal(globalRegistrationBytes(registration), registrationBefore);
});

test("correctly hash-bound null/malformed workloads and every missing frozen role prevent marker writes", () => {
  const cases: { label: string; mutate: (value: unknown) => void }[] = [
    {
      label: "null workloads",
      mutate: (value) => replace(value, ["correctnessAndWorkloadProtocol", "workloads"], null),
    },
    {
      label: "null context",
      mutate: (value) =>
        replace(value, ["correctnessAndWorkloadProtocol", "workloads", "c2"], null),
    },
    {
      label: "wrong count type",
      mutate: (value) =>
        replace(value, ["correctnessAndWorkloadProtocol", "workloads", "c2", "sfcCount"], "1000"),
    },
    {
      label: "missing workload",
      mutate: (value) =>
        replace(
          value,
          ["correctnessAndWorkloadProtocol", "workloads", "optional-observer"],
          null,
          true,
        ),
    },
    ...Object.keys(FORMATTER_FROZEN_ROLE_PATHS).map((role) => ({
      label: `missing ${role}`,
      mutate: (value: unknown) => replace(value, ["frozenFiles", role], null, true),
    })),
  ];
  const directory = mkdtempSync(join(tmpdir(), "vize-preparation-boundary-"));
  let writes = 0;
  // This mirrors the reader-to-preflight boundary: guard must return before the
  // first effect. Rehashing each bad manifest proves outer SHA alone is no guard.
  const guardedWrite = (manifest: unknown, registration: GlobalRegistration) => {
    assertFormatterPreparationManifest(manifest, registration, DRIVER);
    writes++;
    writeFileSync(join(directory, "marker"), "synthetic-copy-marker");
  };
  try {
    const good = fixture();
    guardedWrite(good.manifest, good.registration);
    assert.equal(writes, 1, "positive control must write the marker");
    rmSync(join(directory, "marker"));
    writes = 0;
    for (const entry of cases) {
      const { manifest } = fixture();
      entry.mutate(manifest);
      const registration = registered(manifest);
      assert.equal(registration.freezeManifestSha256, sha(manifestBytes(manifest)));
      assert.throws(() => guardedWrite(manifest, registration), entry.label);
      assert.equal(writes, 0, entry.label);
      assert.deepEqual(readdirSync(directory), [], `${entry.label}: zero marker bytes`);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("all extra dependencies are required and unknown fields or coercible evidence are rejected", () => {
  const faults: { path: (string | number)[]; value?: unknown; remove?: boolean }[] = [
    ...Object.keys(FORMATTER_EXTRA_FILE_PATHS).map((name) => ({
      path: ["correctnessAndWorkloadProtocol", "additionalExecutedFiles", name],
      remove: true,
    })),
    { path: ["surprise"], value: true },
    { path: ["policy", "margin"], value: "0" },
    { path: ["pipeline", "driver", "clean"], value: 1 },
    { path: ["pipeline", "driver", "sourceLocks"], value: SOURCE_LOCKS },
    { path: ["sourceLocks", "Cargo.lock"], value: "0".repeat(64) },
    { path: ["frozenFiles", "transport", "bytes"], value: "10" },
    { path: ["frozenFiles", "protocol", "path"], value: "/foreign/protocol.md" },
    { path: ["frozenFiles", "generator", "sha256"], value: "0".repeat(64) },
    { path: ["frozenFiles", "registrationHelper", "sha256"], value: "0".repeat(64) },
    { path: ["correctnessAndWorkloadProtocol", "providerInventorySha256"], value: 7 },
    { path: ["correctnessAndWorkloadProtocol", "inputManifestSha256"], value: "ABC" },
    {
      path: ["correctnessAndWorkloadProtocol", "workloads", "c2", "configContextSha256"],
      value: "A".repeat(64),
    },
    {
      path: ["correctnessAndWorkloadProtocol", "workloads", "optional-observer", "extra"],
      value: true,
    },
    {
      path: ["correctnessAndWorkloadProtocol", "assumptions", "noCarryoverAccepted"],
      value: false,
    },
    { path: ["correctnessAndWorkloadProtocol", "assumptions", "scope"], value: "proved" },
    {
      path: [
        "correctnessAndWorkloadProtocol",
        "additionalExecutedFiles",
        "formatter-packet.ts",
        "bytes",
      ],
      value: 0,
    },
    {
      path: [
        "correctnessAndWorkloadProtocol",
        "additionalExecutedFiles",
        "stats-family16/protocol-guards.ts",
        "sha256",
      ],
      value: "0".repeat(64),
    },
    { path: ["workloadGeneratorSha256"], value: "0".repeat(64) },
  ];
  for (const fault of faults) {
    const { manifest } = fixture();
    replace(manifest, fault.path, fault.value, fault.remove);
    assert.throws(
      () => assertFormatterPreparationManifest(manifest, registered(manifest), DRIVER),
      fault.path.join("/"),
    );
  }
});

test("canonical definition digests reject validly hashed changed argv/count/context and protocol mismatches", () => {
  for (const definition of [
    { args: ["fmt", "*.vue", "--write"], count: 1000, context: "c2" },
    { args: ["fmt", "*.vue", "--check"], count: 999, context: "c2" },
    { args: ["fmt", "*.vue", "--check"], count: 1000, context: "optional-observer" },
  ]) {
    const { manifest } = fixture();
    replace(
      manifest,
      ["correctnessAndWorkloadProtocol", "workloads", "c2", "definitionSha256"],
      sha(encoded(definition)),
    );
    assert.throws(
      () => assertFormatterPreparationManifest(manifest, registered(manifest), DRIVER),
      /unchanged workload definition/,
    );
  }
  const { manifest } = fixture();
  replace(
    manifest,
    ["correctnessAndWorkloadProtocol", "correctnessProtocolSha256"],
    "0".repeat(64),
  );
  assert.throws(
    () => assertFormatterPreparationManifest(manifest, registered(manifest), DRIVER),
    /protocol file\/hash mismatch/,
  );
});

test("actual artifact guards and crossbindings reject source/binary/recipe/driver/global swaps", () => {
  const faults: { path: (string | number)[]; value: unknown }[] = [
    { path: ["artifacts", 1, "source", "sha"], value: SOURCES.F5.sha },
    { path: ["artifacts", 2, "files", "vize", "sha256"], value: binaryHash("F4") },
    { path: ["artifacts", 0, "files", "vize", "sha256"], value: "0".repeat(64) },
    { path: ["artifacts", 1, "recipe", "compilerEnvironment", "RUSTFLAGS"], value: "--different" },
    { path: ["artifacts", 1, "sourceLocks", "Cargo.lock"], value: "0".repeat(64) },
    { path: ["artifacts", 1, "payload", "bytes"], value: "10" },
    { path: ["pipeline", "driver", "sourceSha"], value: "e".repeat(40) },
  ];
  for (const fault of faults) {
    const { manifest } = fixture();
    replace(manifest, fault.path, fault.value);
    assert.throws(
      () => assertFormatterPreparationManifest(manifest, registered(manifest), DRIVER),
      fault.path.join("/"),
    );
  }
  const { manifest, registration } = fixture();
  const wrongDriver = structuredClone(registration);
  wrongDriver.variants[0]!.binding.driverSourceSha = "e".repeat(40);
  assert.throws(() => assertFormatterPreparationManifest(manifest, wrongDriver, DRIVER));
  const wrongHash = structuredClone(registration);
  wrongHash.freezeManifestSha256 = "0".repeat(64);
  assert.throws(
    () => assertFormatterPreparationManifest(manifest, wrongHash, DRIVER),
    /manifest bytes differ/,
  );
  assert.throws(() => assertFormatterPreparationManifest(manifest, registration, "not-a-source"));
  assert.throws(() => assertFormatterPreparationManifest(null, registration, DRIVER));
});

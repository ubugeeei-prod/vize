/** Complete unknown boundary for the pre-B host state. Pure validation only:
 * retain original objects/key order; no host/CLI/seed/filesystem operation. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { FrozenFormatterState } from "./formatter-calibration.ts";
import type { Inventory } from "./formatter-input-contract.ts";
import type { runFormatterInvocation } from "./formatter-invocation.ts";
import { formatterPacket } from "./formatter-packet.ts";
import { cpuAffinityFromStatus } from "./formatter-host.ts";
import {
  assertFormatterInputManifest,
  assertFormatterInventory,
} from "./formatter-runtime-schema.ts";
import { SOURCES, SOURCE_LOCKS, BUILD_ARGS } from "./registration/prepare-registration.ts";

type RecordValue = Record<string, unknown>;
type Receipt = ReturnType<typeof runFormatterInvocation>["receipt"];
type Host = FrozenFormatterState["host"];
type Artifact = FrozenFormatterState["baseline"];
type Lane = "1t" | "max";
type Packet = ReturnType<typeof formatterPacket>;
const ROOT_FIELDS = [
  "variant",
  "globalRegistrationSha256",
  "inputManifestSha256",
  "host",
  "inputs",
  "baseline",
  "candidate",
  "references",
  "interpretation",
];
const ROOTS = ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR", "TMP", "TEMP"] as const;
const SUPERVISORS = ["/usr/bin/taskset", "/usr/bin/time", "/usr/bin/timeout"];
const MANIFEST_FILES = ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ".cargo/config"];
const PAYLOAD_FILES = ["vize", "build.json", "build.json.stdout.jsonl", "build.json.stderr.txt"];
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

function object(value: unknown, label: string): asserts value is RecordValue {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label}: object required`,
  );
  assert(
    Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null,
    `${label}: plain object required`,
  );
}
function keys(value: object, expected: readonly string[], label: string) {
  assert.deepEqual(
    Object.keys(value).sort(),
    [...expected].sort(),
    `${label}: missing/unknown fields`,
  );
}
function array(value: unknown, label: string): asserts value is unknown[] {
  assert(Array.isArray(value), `${label}: array required`);
  for (let i = 0; i < value.length; i++) assert(Object.hasOwn(value, i), `${label}: sparse array`);
}
function text(value: unknown, label: string): asserts value is string {
  assert(
    typeof value === "string" && value.length > 0 && !value.includes("\0"),
    `${label}: nonempty NUL-free text required`,
  );
}
function path(value: unknown, label: string): asserts value is string {
  text(value, label);
  assert(
    isAbsolute(value) && resolve(value) === value,
    `${label}: canonical absolute path required`,
  );
}
function hash(value: unknown, label: string): asserts value is string {
  assert(typeof value === "string" && /^[0-9a-f]{64}$/u.test(value), `${label}: SHA256 required`);
}
function natural(value: unknown, label: string): asserts value is number {
  assert(
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
    `${label}: safe natural required`,
  );
}
function positive(value: unknown, label: string): asserts value is number {
  assert(
    typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0 &&
      value <= Number.MAX_SAFE_INTEGER,
    `${label}: bounded positive finite number required`,
  );
}
function strings(value: unknown, label: string): asserts value is string[] {
  array(value, label);
  for (const entry of value) text(entry, label);
}
function nullableText(value: unknown, label: string): asserts value is string | null {
  if (value !== null) text(value, label);
}
const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function jsonDigest(value: unknown) {
  return digest(JSON.stringify(value, null, 2) + "\n");
}
function cpuArray(value: unknown, label: string): asserts value is number[] {
  array(value, label);
  assert(value.length > 0, `${label}: empty CPU set`);
  let last = -1;
  for (const cpu of value) {
    natural(cpu, label);
    assert(cpu > last && cpu <= 65535, `${label}: CPUs must be unique, sorted, bounded`);
    last = cpu;
  }
}
function outside(root: string, directory: string, label: string) {
  const distance = relative(directory, root);
  assert(
    isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`),
    `${label}: cache is not outside physical cwd`,
  );
}
function assertHost(value: unknown): asserts value is Host {
  object(value, "host");
  keys(
    value,
    [
      "bootId",
      "hostname",
      "kernel",
      "architecture",
      "node",
      "allowedBeforePin",
      "availableBeforePin",
      "harnessCpu",
      "cliCpus",
      "singleThreadCpuList",
      "maximumCpuList",
      "rayon",
      "cgroupCpuMax",
      "cgroupCpuSet",
      "loadBefore",
      "topology",
      "supervisors",
      "harnessTasks",
      "inheritance",
      "policy",
      "manifest",
      "manifestSha256",
    ],
    "host",
  );
  assert(
    typeof value.bootId === "string" &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value.bootId),
    "host boot UUID required",
  );
  for (const name of ["hostname", "kernel", "architecture", "node"])
    text(value[name], `host.${name}`);
  text(value.architecture, "host.architecture");
  text(value.node, "host.node");
  assert(
    [
      "arm",
      "arm64",
      "ia32",
      "loong64",
      "mips",
      "mipsel",
      "ppc",
      "ppc64",
      "riscv64",
      "s390",
      "s390x",
      "x64",
    ].includes(value.architecture),
    "unknown Node architecture",
  );
  assert(/^v\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/u.test(value.node), "invalid Node version");
  cpuArray(value.allowedBeforePin, "allowed CPUs");
  assert(value.allowedBeforePin.length >= 3);
  const allowedBeforePin = value.allowedBeforePin;
  cpuArray(value.cliCpus, "CLI CPUs");
  natural(value.harnessCpu, "harness CPU");
  assert.equal(value.harnessCpu, value.allowedBeforePin[0]);
  assert.deepEqual(value.cliCpus, value.allowedBeforePin.slice(1));
  natural(value.availableBeforePin, "available parallelism");
  assert(value.availableBeforePin > 0 && value.availableBeforePin <= value.allowedBeforePin.length);
  assert.equal(value.singleThreadCpuList, String(value.cliCpus[0]));
  assert.equal(value.maximumCpuList, value.cliCpus.join(","));
  object(value.rayon, "Rayon");
  keys(value.rayon, ["single", "maximum"], "Rayon");
  assert.equal(value.rayon.single, "1");
  assert.equal(value.rayon.maximum, "unset, preserving the existing normal max-lane policy");
  for (const name of ["cgroupCpuMax", "cgroupCpuSet", "loadBefore"])
    nullableText(value[name], `host.${name}`);
  array(value.topology, "topology");
  assert.equal(value.topology.length, value.allowedBeforePin.length);
  value.topology.forEach((row, index) => {
    object(row, "topology row");
    keys(row, ["cpu", "package", "core", "siblings", "governor"], "topology row");
    assert.equal(row.cpu, allowedBeforePin[index]);
    for (const name of ["package", "core", "siblings", "governor"])
      nullableText(row[name], `topology.${name}`);
  });
  array(value.supervisors, "supervisors");
  assert.equal(value.supervisors.length, 3);
  value.supervisors.forEach((row, i) => {
    object(row, "supervisor");
    keys(row, ["path", "sha256"], "supervisor");
    assert.equal(row.path, SUPERVISORS[i]);
    hash(row.sha256, "supervisor hash");
  });
  array(value.harnessTasks, "harness tasks");
  assert(value.harnessTasks.length > 0);
  const tids = new Set<string>();
  for (const row of value.harnessTasks) {
    object(row, "harness task");
    keys(row, ["tid", "status"], "harness task");
    text(row.tid, "TID");
    assert(
      /^[1-9]\d*$/u.test(row.tid) && Number.isSafeInteger(Number(row.tid)) && !tids.has(row.tid),
    );
    tids.add(row.tid);
    text(row.status, "task status");
    assert.deepEqual(cpuAffinityFromStatus(row.status), [value.harnessCpu]);
  }
  assert.equal(
    value.inheritance,
    "all existing Node tasks are pinned and verified; future threads inherit a pinned parent mask",
  );
  assert.equal(
    value.policy,
    "record settings without changing governors; direct CLI taskset may use only its fixed declared CPU set",
  );
  path(value.manifest, "host manifest");
  assert.equal(dirname(value.manifest).split(sep).at(-1), "host");
  assert.equal(value.manifest.split(sep).at(-1), "host.json");
  hash(value.manifestSha256, "host manifest hash");
  const serialized = Object.fromEntries(
    Object.entries(value).filter(([name]) => name !== "manifest" && name !== "manifestSha256"),
  );
  assert.equal(jsonDigest(serialized), value.manifestSha256, "host manifest content hash mismatch");
}

export function assertFormatterFileEvidence(
  value: unknown,
  expectedPath: string,
): asserts value is { path: string; bytes: number; sha256: string } {
  object(value, "file evidence");
  keys(value, ["path", "bytes", "sha256"], "file evidence");
  path(value.path, "evidence path");
  assert.equal(value.path, expectedPath);
  natural(value.bytes, "file bytes");
  hash(value.sha256, "file hash");
}
function assertArtifact(value: unknown, variant: "base" | "F4" | "F5"): asserts value is Artifact {
  object(value, "verified artifact");
  keys(value, ["path", "sha256", "bytes", "originalArtifact"], "verified artifact");
  path(value.path, "relocated binary");
  assert.equal(value.path.split(sep).at(-1), "vize");
  hash(value.sha256, "binary hash");
  natural(value.bytes, "binary bytes");
  assert(value.bytes > 0);
  assertPreparedFormatterArtifact(value.originalArtifact, variant);
  const artifact = value.originalArtifact;
  path(artifact.owner, "original artifact owner");
  object(artifact.files, "original artifact files");
  assertFormatterFileEvidence(artifact.files.vize, join(artifact.owner, "vize"));
  assert.equal(value.sha256, artifact.files.vize.sha256);
  assert.equal(value.bytes, artifact.files.vize.bytes);
}

/** Complete prepared-manifest artifact shape, without resolving/rewriting files.
 * Keep this record-level assertion portable across the relocation reader. */
export function assertPreparedFormatterArtifact(
  artifact: unknown,
  variant: "base" | "F4" | "F5",
): asserts artifact is Record<string, unknown> {
  object(artifact, "original artifact");
  keys(
    artifact,
    [
      "variant",
      "owner",
      "source",
      "sourceRoot",
      "actualSourceInspection",
      "payload",
      "files",
      "recipe",
      "sourceLocks",
    ],
    "original artifact",
  );
  assert.equal(artifact.variant, variant);
  assert.deepEqual(artifact.source, SOURCES[variant]);
  path(artifact.owner, "original artifact owner");
  path(artifact.sourceRoot, "original source root");
  assert.deepEqual(artifact.sourceLocks, SOURCE_LOCKS);
  const inspection = artifact.actualSourceInspection;
  object(inspection, "source inspection");
  keys(
    inspection,
    ["sourceSha", "treeSha", "clean", "sourceLocks", "manifests"],
    "source inspection",
  );
  assert.equal(inspection.sourceSha, SOURCES[variant].sha);
  assert.equal(inspection.treeSha, SOURCES[variant].tree);
  assert.equal(inspection.clean, true);
  assert.deepEqual(inspection.sourceLocks, SOURCE_LOCKS);
  object(inspection.manifests, "source manifests");
  keys(inspection.manifests, MANIFEST_FILES, "source manifests");
  for (const name of MANIFEST_FILES)
    if (inspection.manifests[name] !== null)
      hash(inspection.manifests[name], `source manifest ${name}`);
  hash(inspection.manifests["Cargo.toml"], "Cargo.toml hash");
  assert.equal(inspection.manifests["Cargo.lock"], SOURCE_LOCKS["Cargo.lock"]);
  const payload = artifact.payload;
  assertFormatterFileEvidence(payload, join(artifact.owner, "payload.json"));
  assert(payload.bytes > 0, "prepared payload must not be empty");
  object(artifact.files, "original artifact files");
  keys(artifact.files, PAYLOAD_FILES, "original artifact files");
  for (const name of PAYLOAD_FILES) {
    const file = artifact.files[name];
    assertFormatterFileEvidence(file, join(artifact.owner, name));
    if (name === "vize" || name === "build.json")
      assert(file.bytes > 0, "normal artifact must not be empty");
  }
  const recipe = artifact.recipe;
  object(recipe, "compiler recipe");
  keys(recipe, ["cargo", "rustc", "profile", "features", "compilerEnvironment"], "compiler recipe");
  object(recipe.cargo, "Cargo recipe");
  keys(recipe.cargo, ["executable", "args", "version"], "Cargo recipe");
  assert.equal(recipe.cargo.executable, "cargo");
  assert.deepEqual(recipe.cargo.args, [...BUILD_ARGS]);
  text(recipe.cargo.version, "Cargo version");
  assert(recipe.cargo.version.startsWith("cargo 1.100.0 "));
  text(recipe.rustc, "rustc");
  assert(recipe.rustc.startsWith("rustc 1.100.0 "));
  object(recipe.profile, "profile");
  keys(recipe.profile, ["name", "source", "artifact"], "profile");
  assert.equal(recipe.profile.name, "ci-opt");
  text(recipe.profile.source, "profile source");
  object(recipe.profile.artifact, "Cargo profile");
  keys(
    recipe.profile.artifact,
    ["opt_level", "debuginfo", "debug_assertions", "overflow_checks", "test"],
    "Cargo profile",
  );
  assert.equal(recipe.profile.artifact.opt_level, "3");
  assert.equal(recipe.profile.artifact.debuginfo, 0);
  assert.equal(recipe.profile.artifact.debug_assertions, false);
  assert.equal(recipe.profile.artifact.overflow_checks, false);
  assert.equal(recipe.profile.artifact.test, false);
  strings(recipe.features, "features");
  assert.equal(new Set(recipe.features).size, recipe.features.length);
  assert.deepEqual(
    [...recipe.features].sort(),
    ["default", "glyph", "maestro"],
    "unknown normal CLI feature",
  );
  object(recipe.compilerEnvironment, "compiler environment");
  keys(recipe.compilerEnvironment, COMPILER_ENV, "compiler environment");
  for (const item of Object.values(recipe.compilerEnvironment))
    assert(
      item === null || (typeof item === "string" && !item.includes("\0")),
      "compiler env must be text or null",
    );
}

function tsconfigBytes(provider: string, newline: boolean) {
  const config = {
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
  };
  return JSON.stringify(config, null, 2) + (newline ? "\n" : "");
}
function assertInputs(
  value: unknown,
  owner: string,
): asserts value is FrozenFormatterState["inputs"] {
  object(value, "materialized inputs");
  keys(value, ["manifest", "provider", "contexts"], "materialized inputs");
  assertFormatterInputManifest(value.manifest);
  const manifest = value.manifest;
  path(value.provider, "current provider");
  assert.equal(value.provider, join(owner, "inputs", "provider", "vue"));
  object(value.contexts, "materialized contexts");
  keys(value.contexts, ["c2", "optional-observer"], "materialized contexts");
  for (const workload of ["c2", "optional-observer"] as const) {
    const context: unknown = value.contexts[workload];
    object(context, "materialized context");
    keys(context, ["input", "inventory"], "materialized context");
    path(context.input, "current input");
    assert.equal(context.input, join(owner, "inputs", workload));
    assertFormatterInventory(context.inventory, "corpus");
    assert.equal(context.inventory.root, context.input);
    assert.equal(context.inventory.files.length, 1005);
    assert.equal(context.inventory.sfcFiles.length, 1000);
    assert.deepEqual(context.inventory.links, []);
    const original: Inventory = manifest.corpora[workload].inventory;
    assert.deepEqual(
      context.inventory.files.map((f) => f.path),
      original.files.map((f) => f.path),
    );
    const provider = workload === "c2" ? "../node_modules/vue" : value.provider;
    const config = tsconfigBytes(provider, workload === "optional-observer");
    const originalConfig = tsconfigBytes(
      workload === "c2" ? "../node_modules/vue" : manifest.vue.originalRoot,
      workload === "optional-observer",
    );
    for (let i = 0; i < original.files.length; i++) {
      const before: Inventory["files"][number] = original.files[i]!,
        after: Inventory["files"][number] = context.inventory.files[i]!;
      if (before.path === "tsconfig.json") {
        assert.equal(before.sha256, digest(originalConfig), "original compiler options changed");
        assert.equal(before.bytes, Buffer.byteLength(originalConfig));
        assert.equal(after.sha256, digest(config));
        assert.equal(after.bytes, Buffer.byteLength(config));
      } else assert.deepEqual(after, before, "input changed beyond pinned provider relocation");
    }
  }
}

type ReceiptContext = {
  binary: string;
  cpuList: string;
  lane: Lane;
  cwd: string;
  rawDir: string;
  mode: "check" | "write";
  roots: Set<string>;
  environments: string[];
};
function assertReceipt(value: unknown, context: ReceiptContext): asserts value is Receipt {
  object(value, "invocation receipt");
  keys(
    value,
    [
      "startedAt",
      "finishedAt",
      "command",
      "supervisor",
      "status",
      "signal",
      "error",
      "wallMs",
      "maxRssBytes",
      "rawDir",
      "streamEncoding",
      "cache",
    ],
    "invocation receipt",
  );
  for (const name of ["startedAt", "finishedAt"]) {
    text(value[name], name);
    const milliseconds = Date.parse(value[name]);
    assert(Number.isFinite(milliseconds), `${name}: invalid timestamp`);
    assert.equal(new Date(milliseconds).toISOString(), value[name]);
  }
  text(value.startedAt, "startedAt");
  text(value.finishedAt, "finishedAt");
  assert(Date.parse(value.finishedAt) >= Date.parse(value.startedAt));
  positive(value.wallMs, "wall duration");
  assert.equal(value.status, context.mode === "write" ? 0 : 1);
  assert.equal(value.signal, null);
  assert.equal(value.error, null);
  assert.equal(value.maxRssBytes, null);
  assert.equal(value.rawDir, context.rawDir);
  assert.equal(value.streamEncoding, "raw bytes; never decode before retention");
  object(value.command, "command");
  keys(value.command, ["executable", "args", "cwd", "env"], "command");
  assert.equal(value.command.executable, "/usr/bin/taskset");
  const args = [
    "--cpu-list",
    context.cpuList,
    context.binary,
    "fmt",
    "*.vue",
    context.mode === "write" ? "--write" : "--check",
  ];
  assert.deepEqual(value.command.args, args);
  assert.equal(value.command.cwd, context.cwd);
  object(value.supervisor, "supervisor receipt");
  keys(
    value.supervisor,
    ["executable", "args", "timeoutMs", "processGroupTimeout", "noNewInvocationAfterMonotonicMs"],
    "supervisor receipt",
  );
  assert.equal(value.supervisor.executable, "/usr/bin/timeout");
  assert.deepEqual(value.supervisor.args, [
    "--signal=TERM",
    "--kill-after=2s",
    "120s",
    "/usr/bin/taskset",
    ...args,
  ]);
  assert.equal(value.supervisor.timeoutMs, 120000);
  assert.equal(value.supervisor.processGroupTimeout, true);
  assert.equal(value.supervisor.noNewInvocationAfterMonotonicMs, null);
  object(value.cache, "cache");
  keys(value.cache, ["policy", "root", "cwdPhysical", "roots", "emptyBefore"], "cache");
  assert.equal(value.cache.policy, "per-invocation-supported-roots-v1");
  assert.equal(value.cache.emptyBefore, true);
  path(value.cache.root, "cache root");
  path(value.cache.cwdPhysical, "physical cwd");
  outside(value.cache.root, value.cache.cwdPhysical, "cache");
  assert(!context.roots.has(value.cache.root), "calibration reused a cache root");
  context.roots.add(value.cache.root);
  object(value.cache.roots, "supported roots");
  keys(value.cache.roots, ROOTS, "supported roots");
  const expectedRoots = {
    VIZE_CANON_CACHE_ROOT: join(value.cache.root, "canon"),
    XDG_CACHE_HOME: join(value.cache.root, "xdg"),
    TMPDIR: join(value.cache.root, "tmp"),
    TMP: join(value.cache.root, "tmp"),
    TEMP: join(value.cache.root, "tmp"),
  };
  assert.deepEqual(value.cache.roots, expectedRoots);
  object(value.command.env, "command env");
  const envNames = [
    "NO_COLOR",
    "VIZE_BENCH",
    "LC_ALL",
    "LANG",
    "PATH",
    "HOME",
    "GOMAXPROCS",
    "RAYON_NUM_THREADS",
    ...ROOTS,
  ];
  for (const [name, item] of Object.entries(value.command.env)) {
    assert(envNames.includes(name), "unknown command env");
    text(item, `env.${name}`);
  }
  for (const [name, expected] of Object.entries({
    NO_COLOR: "1",
    VIZE_BENCH: "1",
    LC_ALL: "C",
    LANG: "C",
    ...expectedRoots,
  }))
    assert.equal(value.command.env[name], expected);
  if (context.lane === "1t") assert.equal(value.command.env.RAYON_NUM_THREADS, "1");
  else assert(!Object.hasOwn(value.command.env, "RAYON_NUM_THREADS"));
  const normalized = Object.fromEntries(
    Object.entries(value.command.env)
      .filter(
        ([name]) => name !== "RAYON_NUM_THREADS" && !(ROOTS as readonly string[]).includes(name),
      )
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const fingerprint = JSON.stringify(normalized);
  if (context.environments.length)
    assert.equal(fingerprint, context.environments[0], "calibration env changed");
  else context.environments.push(fingerprint);
}
function assertPacket(
  value: unknown,
  files: readonly string[],
  changed: readonly string[],
  ordered: boolean,
): asserts value is Packet {
  object(value, "formatter packet");
  keys(
    value,
    ["interpretation", "prefix", "records", "suffix", "changedFiles"],
    "formatter packet",
  );
  for (const name of ["interpretation", "prefix", "suffix"]) text(value[name], `packet.${name}`);
  strings(value.records, "packet records");
  strings(value.changedFiles, "packet changed files");
  text(value.prefix, "packet.prefix");
  text(value.suffix, "packet.suffix");
  const stderr = Buffer.from(value.prefix + value.records.join("\n") + "\n" + value.suffix);
  assert.deepEqual(
    value,
    formatterPacket({
      stdout: Buffer.alloc(0),
      stderr,
      status: 0,
      signal: null,
      error: null,
      files,
      changed,
      mode: "write",
      ordered,
    }),
  );
}

/** Full structural/semantic guard. External filesystem/global/plan checks remain
 * mandatory at the caller; a valid structure is not a qualification verdict. */
export function assertFrozenFormatterState(value: unknown): asserts value is FrozenFormatterState {
  object(value, "frozen formatter state");
  keys(value, ROOT_FIELDS, "frozen formatter state");
  assert(value.variant === "F4" || value.variant === "F5");
  hash(value.globalRegistrationSha256, "global registration hash");
  hash(value.inputManifestSha256, "input manifest hash");
  assertHost(value.host);
  const owner = dirname(dirname(value.host.manifest));
  assertInputs(value.inputs, owner);
  const inputs: FrozenFormatterState["inputs"] = value.inputs;
  assert.equal(
    jsonDigest(value.inputs.manifest),
    value.inputManifestSha256,
    "embedded original input manifest hash mismatch",
  );
  assertArtifact(value.baseline, "base");
  assertArtifact(value.candidate, value.variant);
  const baseline = value.baseline;
  assert.deepEqual(
    value.baseline.originalArtifact.recipe,
    value.candidate.originalArtifact.recipe,
    "normal recipe differs",
  );
  object(value.references, "references");
  keys(
    value.references,
    ["c2/1t", "c2/max", "optional-observer/1t", "optional-observer/max"],
    "references",
  );
  const roots = new Set<string>(),
    environments: string[] = [];
  for (const workload of ["c2", "optional-observer"] as const)
    for (const lane of ["1t", "max"] as const) {
      const reference: unknown = value.references[`${workload}/${lane}`];
      object(reference, "reference");
      keys(
        reference,
        [
          "baselineWrite",
          "changed",
          "baselineCalibration",
          "medianMs",
          "repetitions",
          "targetMs",
          "receipts",
        ],
        "reference",
      );
      const input: { input: string; inventory: Inventory } | undefined = inputs.contexts[workload];
      assert(input);
      const base = join(owner, "calibration", workload, lane);
      const cpuList = lane === "1t" ? value.host.singleThreadCpuList : value.host.maximumCpuList;
      object(reference.baselineWrite, "baseline write");
      keys(reference.baselineWrite, ["inventory", "receipt", "packet"], "baseline write");
      assertFormatterInventory(reference.baselineWrite.inventory, "corpus");
      const output: Inventory = reference.baselineWrite.inventory;
      assert.equal(output.root, join(base, "baseline-write"));
      assert.deepEqual(output.links, []);
      assert.deepEqual(
        output.files.map((f) => f.path),
        input.inventory.files.map((f) => f.path),
      );
      strings(reference.changed, "changed files");
      assert(reference.changed.length > 0);
      assert.equal(new Set(reference.changed).size, reference.changed.length);
      const before = new Map(input.inventory.files.map((f) => [f.path, f]));
      const changed = output.files
        .filter((f) => f.sha256 !== before.get(f.path)?.sha256)
        .map((f) => f.path);
      assert.deepEqual(reference.changed, changed);
      assert(
        changed.every((p) => input.inventory.sfcFiles.includes(p)),
        "non-SFC witness mutation",
      );
      for (const file of output.files)
        if (!changed.includes(file.path))
          assert.deepEqual(file, before.get(file.path), "unchanged witness metadata differs");
      assertReceipt(reference.baselineWrite.receipt, {
        binary: baseline.path,
        cpuList,
        lane,
        cwd: output.root,
        rawDir: join(base, "write-raw"),
        mode: "write",
        roots,
        environments,
      });
      assertPacket(
        reference.baselineWrite.packet,
        input.inventory.sfcFiles,
        changed,
        lane === "1t",
      );
      array(reference.receipts, "calibration receipts");
      assert.equal(reference.receipts.length, 6);
      const actual: number[] = [];
      reference.receipts.forEach((entry, i) => {
        object(entry, "calibration sample");
        keys(entry, ["phase", "sample", "receipt"], "calibration sample");
        const phase = i < 3 ? "warmup" : "calibration",
          sample = i % 3;
        assert.equal(entry.phase, phase);
        assert.equal(entry.sample, sample);
        assertReceipt(entry.receipt, {
          binary: baseline.path,
          cpuList,
          lane,
          cwd: input.input,
          rawDir: join(base, `${phase}-${sample}`),
          mode: "check",
          roots,
          environments,
        });
        if (phase === "calibration") actual.push(entry.receipt.wallMs);
      });
      array(reference.baselineCalibration, "calibration durations");
      assert.equal(reference.baselineCalibration.length, 3);
      for (const item of reference.baselineCalibration) positive(item, "calibration duration");
      assert.deepEqual(reference.baselineCalibration, actual);
      positive(reference.medianMs, "calibration median");
      assert.equal(reference.medianMs, [...actual].sort((a, b) => a - b)[1]);
      natural(reference.repetitions, "repetition count");
      assert.equal(reference.targetMs, 2000);
      assert.equal(
        reference.repetitions,
        Math.min(128, Math.max(1, Math.ceil(2000 / reference.medianMs))),
      );
      assert(
        reference.repetitions * reference.medianMs >= 2000,
        "duration cap cannot meet fixed target",
      );
    }
  assert.equal(roots.size, 28, "complete fresh baseline receipts required");
  assert.equal(
    value.interpretation,
    "A-only host calibration/plan; zero candidate invocations; not correctness/performance qualification",
  );
}

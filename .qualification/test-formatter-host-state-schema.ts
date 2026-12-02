/** Pure unknown-state faults. No host/CLI/cache creation, build, or lottery. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  assertFrozenFormatterState,
  assertPreparedFormatterArtifact,
  assertFormatterFileEvidence,
} from "./formatter-host-state-schema.ts";
import { assertFormatterInventory } from "./formatter-runtime-schema.ts";
import { FORMATTER_GENERATOR_SHA, FORMATTER_VUE_PACKAGE_SHA } from "./formatter-input-contract.ts";
import type { InputManifest, Inventory } from "./formatter-input-contract.ts";
import { encoded, object } from "./native-cache/cache-campaign-schema.ts";
import { formatterPacket } from "./formatter-packet.ts";
import { BUILD_ARGS, SOURCES, SOURCE_LOCKS } from "./registration/prepare-registration.ts";

const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const jsonHash = (value: unknown) => digest(JSON.stringify(value, null, 2) + "\n");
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
function inventory(root: string, files: Inventory["files"], provider = false): Inventory {
  const links: Inventory["links"] = [];
  return {
    root,
    files,
    links,
    bytes: files.reduce((sum, f) => sum + f.bytes, 0),
    sfcFiles: files.filter((f) => f.path.endsWith(".vue")).map((f) => f.path),
    sha256: digest(provider ? encoded(files) : JSON.stringify({ files, links })),
  };
}
function config(provider: string, newline: boolean) {
  return (
    JSON.stringify(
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
      null,
      2,
    ) + (newline ? "\n" : "")
  );
}
function configFiles(files: Inventory["files"], provider: string, newline: boolean) {
  const bytes = config(provider, newline);
  return files.map((f) =>
    f.path === "tsconfig.json"
      ? { ...f, bytes: Buffer.byteLength(bytes), sha256: digest(bytes) }
      : { ...f },
  );
}
function fixture() {
  const original: unknown = JSON.parse(
    readFileSync(new URL("./native-cache/original-corpus.json", import.meta.url), "utf8"),
  );
  assertFormatterInventory(original, "corpus");
  const owner = "/synthetic/formatter-F4",
    originalProvider = "/synthetic/preparation/node_modules/vue";
  const provider = inventory(
    originalProvider,
    [
      { path: "dist/vue.d.ts", bytes: 7, sha256: "1".repeat(64) },
      { path: "package.json", bytes: 100, sha256: FORMATTER_VUE_PACKAGE_SHA },
    ],
    true,
  );
  const context = (workload: "c2" | "optional-observer") => {
    const input = inventory(
      `/synthetic/preparation/input-artifact/${workload}`,
      configFiles(
        original.files,
        workload === "c2" ? "../node_modules/vue" : originalProvider,
        workload === "optional-observer",
      ),
    );
    const definition = {
      args: ["fmt", "*.vue", "--check"],
      count: 1000 as const,
      context: workload,
    };
    return {
      inventory: input,
      definition,
      definitionSha256: digest(encoded(definition)),
      configContextSha256: digest(encoded(input.files.filter((f) => !f.path.endsWith(".vue")))),
    };
  };
  const manifest: InputManifest = {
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
  const providerPath = join(owner, "inputs", "provider", "vue");
  const contexts = Object.fromEntries(
    (["c2", "optional-observer"] as const).map((workload) => {
      const input = join(owner, "inputs", workload);
      return [
        workload,
        {
          input,
          inventory: inventory(
            input,
            configFiles(
              manifest.corpora[workload].inventory.files,
              workload === "c2" ? "../node_modules/vue" : providerPath,
              workload === "optional-observer",
            ),
          ),
        },
      ];
    }),
  );
  const registration = {
    bootId: "00000000-0000-0000-0000-000000000001",
    hostname: "synthetic-runner",
    kernel: "synthetic-kernel",
    architecture: "x64",
    node: "v24.14.0",
    allowedBeforePin: [0, 1, 2, 3],
    availableBeforePin: 4,
    harnessCpu: 0,
    cliCpus: [1, 2, 3],
    singleThreadCpuList: "1",
    maximumCpuList: "1,2,3",
    rayon: { single: "1", maximum: "unset, preserving the existing normal max-lane policy" },
    cgroupCpuMax: "max 100000\n",
    cgroupCpuSet: "0-3\n",
    loadBefore: "0.00 0.00 0.00 1/1 1\n",
    topology: [0, 1, 2, 3].map((cpu) => ({
      cpu,
      package: "0\n",
      core: `${cpu}\n`,
      siblings: `${cpu}\n`,
      governor: "performance\n",
    })),
    supervisors: ["/usr/bin/taskset", "/usr/bin/time", "/usr/bin/timeout"].map((path) => ({
      path,
      sha256: digest(path),
    })),
    harnessTasks: ["101", "102"].map((tid) => ({
      tid,
      status: "Name:\tnode\nCpus_allowed_list:\t0\n",
    })),
    inheritance:
      "all existing Node tasks are pinned and verified; future threads inherit a pinned parent mask",
    policy:
      "record settings without changing governors; direct CLI taskset may use only its fixed declared CPU set",
  };
  const host = {
    ...registration,
    manifest: join(owner, "host", "host.json"),
    manifestSha256: jsonHash(registration),
  };
  function artifact(variant: "base" | "F4") {
    const originalOwner = `/synthetic/preparation/binaries/${variant}`,
      bytes = 10,
      binarySha256 = digest(`synthetic-${variant}`);
    const file = (name: string) => ({
      path: join(originalOwner, name),
      bytes,
      sha256: name === "vize" ? binarySha256 : digest(name),
    });
    const recipe = {
      cargo: { executable: "cargo", args: [...BUILD_ARGS], version: "cargo 1.100.0 (synthetic)" },
      rustc: "rustc 1.100.0 (synthetic)\nbinary: rustc",
      profile: {
        name: "ci-opt",
        source: "synthetic original release/ci-opt profile",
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
    };
    return {
      path: `/synthetic/binaries/${variant === "base" ? "base" : "head"}/vize`,
      sha256: binarySha256,
      bytes,
      originalArtifact: {
        variant,
        owner: originalOwner,
        source: { ...SOURCES[variant] },
        sourceRoot: `/synthetic/preparation/sources/${variant}`,
        actualSourceInspection: {
          sourceSha: SOURCES[variant].sha,
          treeSha: SOURCES[variant].tree,
          clean: true,
          sourceLocks: { ...SOURCE_LOCKS },
          manifests: {
            "Cargo.toml": "2".repeat(64),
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
        recipe,
        sourceLocks: { ...SOURCE_LOCKS },
      },
    };
  }
  const baseline = artifact("base"),
    candidate = artifact("F4");
  let sequence = 0;
  function receipt(
    cwd: string,
    rawDir: string,
    lane: "1t" | "max",
    mode: "check" | "write",
    wallMs: number,
  ) {
    sequence++;
    const root = `/synthetic/caches/vize-observer-cache-${sequence}`;
    const roots = {
      VIZE_CANON_CACHE_ROOT: join(root, "canon"),
      XDG_CACHE_HOME: join(root, "xdg"),
      TMPDIR: join(root, "tmp"),
      TMP: join(root, "tmp"),
      TEMP: join(root, "tmp"),
    };
    const env = {
      NO_COLOR: "1",
      VIZE_BENCH: "1",
      LC_ALL: "C",
      LANG: "C",
      PATH: "/bin",
      HOME: "/synthetic/home",
      ...roots,
      ...(lane === "1t" ? { RAYON_NUM_THREADS: "1" } : {}),
    };
    const args = [
      "--cpu-list",
      lane === "1t" ? "1" : "1,2,3",
      baseline.path,
      "fmt",
      "*.vue",
      mode === "write" ? "--write" : "--check",
    ];
    return {
      startedAt: "2026-12-03T00:00:00.000Z",
      finishedAt: "2026-12-03T00:00:01.000Z",
      command: { executable: "/usr/bin/taskset", args, cwd, env },
      supervisor: {
        executable: "/usr/bin/timeout",
        args: ["--signal=TERM", "--kill-after=2s", "120s", "/usr/bin/taskset", ...args],
        timeoutMs: 120000,
        processGroupTimeout: true,
        noNewInvocationAfterMonotonicMs: null,
      },
      status: mode === "write" ? 0 : 1,
      signal: null,
      error: null,
      wallMs,
      maxRssBytes: null,
      rawDir,
      streamEncoding: "raw bytes; never decode before retention",
      cache: {
        policy: "per-invocation-supported-roots-v1",
        root,
        cwdPhysical: cwd,
        roots,
        emptyBefore: true,
      },
    };
  }
  const references: Record<string, unknown> = {};
  for (const workload of ["c2", "optional-observer"] as const)
    for (const lane of ["1t", "max"] as const) {
      const input = contexts[workload];
      assert(input);
      const base = join(owner, "calibration", workload, lane),
        witness = join(base, "baseline-write");
      const files = input.inventory.files.map((f) =>
        f.path.endsWith(".vue")
          ? { ...f, sha256: digest(`synthetically formatted:${f.path}`) }
          : { ...f },
      );
      const output = inventory(witness, files),
        changed = input.inventory.sfcFiles;
      const stderr = `Found 1000 file(s)\n${changed.map((p) => `Reformatted: ${p}\n`).join("")}\nFormatted 1000 file(s)\n  1000 file(s) reformatted\n`;
      const packet = formatterPacket({
        stdout: Buffer.alloc(0),
        stderr: Buffer.from(stderr),
        status: 0,
        signal: null,
        error: null,
        files: changed,
        changed,
        mode: "write",
        ordered: lane === "1t",
      });
      const baselineWrite = {
        inventory: output,
        receipt: receipt(witness, join(base, "write-raw"), lane, "write", 100),
        packet,
      };
      const receipts = Array.from({ length: 6 }, (_, i) => {
        const phase = i < 3 ? "warmup" : "calibration",
          sample = i % 3;
        return {
          phase,
          sample,
          receipt: receipt(
            input.input,
            join(base, `${phase}-${sample}`),
            lane,
            "check",
            i < 3 ? 50 : [100, 110, 90][sample]!,
          ),
        };
      });
      references[`${workload}/${lane}`] = {
        baselineWrite,
        changed,
        baselineCalibration: [100, 110, 90],
        medianMs: 100,
        repetitions: 20,
        targetMs: 2000,
        receipts,
      };
    }
  return {
    variant: "F4",
    globalRegistrationSha256: "3".repeat(64),
    inputManifestSha256: jsonHash(manifest),
    host,
    inputs: { manifest, provider: providerPath, contexts },
    baseline,
    candidate,
    references,
    interpretation:
      "A-only host calibration/plan; zero candidate invocations; not correctness/performance qualification",
  };
}
function change(value: unknown, parts: readonly (string | number)[], replacement: unknown) {
  const first = parts[0];
  assert(first !== undefined);
  if (Array.isArray(value)) {
    assert(typeof first === "number");
    if (parts.length === 1) value[first] = replacement;
    else change(value[first], parts.slice(1), replacement);
  } else {
    object(value, "fixture object required");
    assert(typeof first === "string");
    if (parts.length === 1) value[first] = replacement;
    else change(value[first], parts.slice(1), replacement);
  }
}
function refreshHostHash(value: ReturnType<typeof fixture>) {
  const content = Object.fromEntries(
    Object.entries(value.host).filter(([k]) => k !== "manifest" && k !== "manifestSha256"),
  );
  value.host.manifestSha256 = jsonHash(content);
}

test("complete host state validates in place and preserves nested object identity and exact JSON bytes", () => {
  const value: unknown = fixture(),
    before = JSON.stringify(value);
  object(value, "fixture required");
  const host = value.host,
    references = value.references;
  assertFrozenFormatterState(value);
  assert.equal(value.host, host);
  assert.equal(value.references, references);
  assert.equal(JSON.stringify(value), before);
});
test("every host affinity/topology/supervisor/source/recipe/receipt/calibration/packet boundary rejects malformed unknown", () => {
  const faults: [readonly (string | number)[], unknown][] = [
    [["unknown"], true],
    [["variant"], "F6"],
    [
      ["host", "cliCpus"],
      [0, 1, 2],
    ],
    [
      ["host", "allowedBeforePin"],
      [0, 2, 1],
    ],
    [["host", "harnessTasks", 1, "status"], "Cpus_allowed_list: 0-3\n"],
    [["host", "topology", 0, "cpu"], 7],
    [["host", "supervisors", 1, "path"], "/tmp/time"],
    [["host", "availableBeforePin"], 99],
    [["host", "manifestSha256"], "f".repeat(64)],
    [["inputs", "provider"], "/wrong/provider"],
    [["inputs", "contexts", "optional-observer", "input"], "/wrong/cwd"],
    [["inputs", "contexts", "c2", "inventory", "files", 0, "bytes"], -1],
    [["baseline", "bytes"], 0],
    [["baseline", "originalArtifact", "source", "sha"], SOURCES.F4.sha],
    [["candidate", "originalArtifact", "sourceLocks", "editors/zed/Cargo.lock"], "f".repeat(64)],
    [["candidate", "originalArtifact", "recipe", "profile", "artifact", "overflow_checks"], true],
    [["candidate", "originalArtifact", "recipe", "compilerEnvironment", "unknown"], null],
    [["references", "c2/1t", "medianMs"], 90],
    [["references", "c2/1t", "repetitions"], 19],
    [
      ["references", "c2/1t", "baselineCalibration"],
      [90, 100, 110],
    ],
    [["references", "c2/1t", "receipts", 3, "sample"], 1],
    [
      ["references", "c2/1t", "receipts", 3, "receipt", "command", "args"],
      ["--cpu-list", "1", "/bad/cli", "fmt", "*.vue", "--check"],
    ],
    [["references", "c2/1t", "receipts", 3, "receipt", "command", "env", "RAYON_NUM_THREADS"], "2"],
    [
      ["references", "c2/max", "receipts", 3, "receipt", "command", "env", "RAYON_NUM_THREADS"],
      "1",
    ],
    [["references", "c2/1t", "receipts", 3, "receipt", "command", "env", "HOME"], "/wrong/home"],
    [["references", "c2/1t", "receipts", 3, "receipt", "status"], 137],
    [["references", "c2/1t", "receipts", 3, "receipt", "startedAt"], "invalid-time"],
    [["references", "c2/1t", "receipts", 3, "receipt", "supervisor", "timeoutMs"], 1],
    [["references", "c2/1t", "receipts", 3, "receipt", "cache", "emptyBefore"], false],
    [["references", "c2/1t", "receipts", 3, "receipt", "cache", "roots", "TMPDIR"], "/wrong/tmp"],
    [["references", "c2/1t", "baselineWrite", "packet", "records", 0], "Reformatted: outside.vue"],
    [["references", "c2/1t", "baselineWrite", "receipt", "status"], 1],
    [["references", "c2/1t", "changed"], ["outside.vue"]],
  ];
  for (const [parts, replacement] of faults) {
    const value = fixture();
    change(value, parts, replacement);
    if (parts[0] === "host" && parts[1] !== "manifestSha256") refreshHostHash(value);
    assert.throws(
      () => assertFrozenFormatterState(value),
      { name: "AssertionError" },
      JSON.stringify(parts),
    );
  }
});
test("correctly rehashed semantic input mutation and inconsistent provider relocation are still refused", () => {
  const value = fixture();
  const c2 = value.inputs.contexts.c2;
  assert(c2);
  const file = c2.inventory.files.find((f) => f.path === "main.ts");
  assert(file);
  file.sha256 = "f".repeat(64);
  c2.inventory.sha256 = digest(
    JSON.stringify({ files: c2.inventory.files, links: c2.inventory.links }),
  );
  assert.throws(() => assertFrozenFormatterState(value), /input changed beyond/);
  const observer = fixture(),
    context = observer.inputs.contexts["optional-observer"];
  assert(context);
  const conf = context.inventory.files.find((f) => f.path === "tsconfig.json");
  assert(conf);
  conf.sha256 = digest(config("/wrong/provider", true));
  context.inventory.sha256 = digest(
    JSON.stringify({ files: context.inventory.files, links: context.inventory.links }),
  );
  assert.throws(() => assertFrozenFormatterState(observer));
  const changedOriginal = fixture();
  const original = changedOriginal.inputs.manifest.corpora.c2.inventory;
  const originalConfig = original.files.find((f) => f.path === "tsconfig.json");
  assert(originalConfig);
  originalConfig.sha256 = "f".repeat(64);
  original.sha256 = digest(JSON.stringify({ files: original.files, links: original.links }));
  changedOriginal.inputs.manifest.corpora.c2.configContextSha256 = digest(
    encoded(original.files.filter((f) => !f.path.endsWith(".vue"))),
  );
  changedOriginal.inputManifestSha256 = jsonHash(changedOriginal.inputs.manifest);
  assert.throws(() => assertFrozenFormatterState(changedOriginal), /original compiler options/);
});
test("sparse arrays and missing reference fields fail without schema casts or object rewriting", () => {
  const value = fixture();
  delete value.host.topology[1];
  assert.throws(() => assertFrozenFormatterState(value));
  const missing = fixture();
  delete missing.references["optional-observer/max"];
  assert.throws(() => assertFrozenFormatterState(missing));
  assert.throws(() => assertFrozenFormatterState(null));
});

test("prepared artifact and file-evidence exports preserve valid records and reject coercible metadata", () => {
  const artifact: unknown = fixture().baseline.originalArtifact;
  const before = JSON.stringify(artifact);
  assertPreparedFormatterArtifact(artifact, "base");
  assert.equal(JSON.stringify(artifact), before);
  object(artifact.files, "artifact files required");
  const file = artifact.files.vize;
  assertFormatterFileEvidence(file, "/synthetic/preparation/binaries/base/vize");
  assert.equal(typeof file.bytes, "number");
  assert.equal(typeof file.sha256, "string");
  for (const replacement of ["10", false, -1, NaN, Infinity]) {
    assert.throws(() => assertFormatterFileEvidence({ ...file, bytes: replacement }, file.path));
  }
  assert.throws(() => assertFormatterFileEvidence({ ...file, sha256: 42 }, file.path));
  assert.throws(() => assertFormatterFileEvidence({ ...file, extra: true }, file.path));
  const invalid = fixture().baseline.originalArtifact;
  change(invalid, ["files", "vize", "bytes"], 0);
  assert.throws(() => assertPreparedFormatterArtifact(invalid, "base"), /must not be empty/);
  const feature = fixture().baseline.originalArtifact;
  change(feature, ["recipe", "features"], ["default", "glyph", "maestro", "unknown"]);
  assert.throws(
    () => assertPreparedFormatterArtifact(feature, "base"),
    /unknown normal CLI feature/,
  );
});

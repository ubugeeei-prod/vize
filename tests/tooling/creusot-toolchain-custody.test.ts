import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { captureMetadata } from "../../tools/ci/commands/creusot-metadata-capture.ts";
import {
  closureDigest,
  digest,
  parseManifest,
  parseContext,
  parseProofShell,
  evaluateProofShell,
  validateProofShell,
  verifyShellSerializer,
  requirePrerequisite,
  ROOT_DRV,
  ROOT_OUT,
  storeClosure,
  validateSourceRecipe,
  FLAKE_SHA,
  LOCK_SHA,
  type Command,
  type Context,
  type Manifest,
} from "../../tools/ci/commands/creusot-toolchain-custody.ts";

const SOURCE = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const helper = fileURLToPath(
  new URL("../../tools/ci/commands/creusot-toolchain-custody.ts", import.meta.url),
);
const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const context: Context = {
  source: SOURCE,
  sourceTree: execFileSync("git", ["rev-parse", `${SOURCE}^{tree}`], { encoding: "utf8" }).trim(),
  repository: "ubugeeei-prod/vize",
  event: "workflow_dispatch",
  ref: "refs/heads/fix/pin-project-lite-yanked-release-20261203",
  workflowRef:
    "ubugeeei-prod/vize/.github/workflows/07-proofs-creusot.yml@refs/heads/fix/pin-project-lite-yanked-release-20261203",
  workflowSha: SOURCE,
  runId: "46960423599",
  runAttempt: "1",
};
const recipeSha = digest(
  JSON.stringify({
    flakeSha256: FLAKE_SHA,
    lockSha256: LOCK_SHA,
    rootDerivation: ROOT_DRV,
    toolchainRoot: ROOT_OUT,
  }),
);
const closure = [
  { path: ROOT_OUT, narHash: `sha256:${"0".repeat(52)}` },
  ...Array.from({ length: 12 }, (_, index) => ({
    path: `/nix/store/${"1".repeat(32)}-inert-fixture-${index}`,
    narHash: `sha256:${"0".repeat(52)}`,
  })),
].sort((a, b) => a.path.localeCompare(b.path));
const proofShell = {
  drvPath: `/nix/store/${"2".repeat(32)}-nix-shell.drv`,
  nativeBuildInputs: [{ drvPath: ROOT_DRV, outputPath: ROOT_OUT }],
};
const manifest: Manifest = {
  schema: "vize.creusot.toolchain-prerequisite",
  version: 4,
  role: "build-only",
  proofReplayed: false,
  context,
  rootDerivation: ROOT_DRV,
  toolchainRoot: ROOT_OUT,
  sourceRecipeSha256: recipeSha,
  closureSha256: closureDigest(closure),
  closure,
  proofShell,
};

function record(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function clone(): Record<string, unknown> {
  return record(structuredClone(manifest));
}
function setContext(row: Record<string, unknown>, field: string, value: unknown): void {
  row.context = { ...record(row.context), [field]: value };
}
function rows(row: Record<string, unknown>): unknown[] {
  assert(Array.isArray(row.closure));
  return row.closure;
}
type Mutation = [string, (row: Record<string, unknown>) => void];
const mutations: Mutation[] = [
  [
    "role",
    (row) => {
      row.role = "proof-success";
    },
  ],
  [
    "replay-claim",
    (row) => {
      row.proofReplayed = true;
    },
  ],
  [
    "boolean-version",
    (row) => {
      row.version = true;
    },
  ],
  [
    "extra-field",
    (row) => {
      row.ready = true;
    },
  ],
  ["other-run", (row) => setContext(row, "runId", "1")],
  ["other-attempt", (row) => setContext(row, "runAttempt", "2")],
  ["other-source", (row) => setContext(row, "source", "0".repeat(40))],
  ["other-tree", (row) => setContext(row, "sourceTree", "0".repeat(40))],
  ["other-workflow-sha", (row) => setContext(row, "workflowSha", "0".repeat(40))],
  [
    "other-root-drv",
    (row) => {
      row.rootDerivation = `/nix/store/${"0".repeat(32)}-foreign.drv`;
    },
  ],
  [
    "other-root-output",
    (row) => {
      row.toolchainRoot = `/nix/store/${"0".repeat(32)}-foreign`;
    },
  ],
  [
    "wrong-source-recipe",
    (row) => {
      row.sourceRecipeSha256 = "0".repeat(64);
    },
  ],
  [
    "missing-closure",
    (row) => {
      row.closure = [];
    },
  ],
  [
    "duplicate-path",
    (row) => {
      rows(row).push(rows(row)[0]);
    },
  ],
  [
    "wrong-nar",
    (row) => {
      rows(row)[0] = { ...record(rows(row)[0]), narHash: `sha512:${"0".repeat(52)}` };
    },
  ],
  [
    "malformed-path",
    (row) => {
      rows(row)[0] = { ...record(rows(row)[0]), path: "/tmp/foreign" };
    },
  ],
  [
    "extra-path-field",
    (row) => {
      rows(row)[0] = { ...record(rows(row)[0]), ignored: true };
    },
  ],
  [
    "unsorted-paths",
    (row) => {
      rows(row).reverse();
    },
  ],
];
for (const [name, field, value] of [
  ["other-repository", "repository", "foreign/project"],
  ["other-event", "event", "push"],
  ["other-ref", "ref", "refs/heads/foreign"],
  ["other-workflow-ref", "workflowRef", "foreign/workflow@refs/heads/main"],
  ["missing-run", "runId", null],
  ["newline-in-source", "source", `${SOURCE}\n`],
] as const)
  mutations.push([name, (row) => setContext(row, field, value)]);
void test("inert complete metadata positive grants no built-output or proof credit", () => {
  assert.deepEqual(parseManifest(manifest, context, recipeSha, closure), manifest);
});
for (const [name, mutate] of mutations)
  void test(`rejects ${name}`, () => {
    const changed = clone();
    mutate(changed);
    assert.throws(() => parseManifest(changed, context, recipeSha, closure));
  });

// Sparse real Git checkout authenticates source without running any build or Nix.
const temp = realpathSync(mkdtempSync(join(tmpdir(), "vize-toolchain-custody-")));
after(() => rmSync(temp, { recursive: true, force: true }));
const source = join(temp, "source");
execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", repo, source]);
execFileSync("git", ["sparse-checkout", "init", "--cone"], { cwd: source });
execFileSync("git", ["sparse-checkout", "set", "tools/nix/creusot"], { cwd: source });
execFileSync("git", ["checkout", "--quiet", "--detach", SOURCE], { cwd: source });
const artifact = join(temp, "creusot-toolchain-custody");
mkdirSync(artifact);
const bin = join(temp, "bin");
mkdirSync(bin);
const marker = join(temp, "unexpected-nix");
for (const tool of ["nix", "nix-store", "nix-hash"]) {
  const path = join(bin, tool);
  writeFileSync(path, `#!/bin/sh\n: > '${marker}'\nexit 77\n`);
  chmodSync(path, 0o755);
}
function runController(expectedSha: string, job = "prove") {
  return spawnSync(process.execPath, [helper], {
    cwd: source,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      TOOLCHAIN_OPERATION: "verify",
      RUNNER_TEMP: temp,
      GITHUB_SHA: context.source,
      GITHUB_REPOSITORY: context.repository,
      GITHUB_EVENT_NAME: context.event,
      GITHUB_REF: context.ref,
      GITHUB_JOB: job,
      GITHUB_WORKFLOW_REF: context.workflowRef,
      GITHUB_WORKFLOW_SHA: context.workflowSha,
      GITHUB_RUN_ID: context.runId,
      GITHUB_RUN_ATTEMPT: context.runAttempt,
      EXPECTED_TOOLCHAIN_MANIFEST_SHA256: expectedSha,
    },
  });
}
void test("valid CLI metadata reaches only an inert Nix trap, never a build", () => {
  const body = JSON.stringify(manifest);
  writeFileSync(join(artifact, "toolchain.json"), body);
  const result = runController(digest(body));
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(marker), true);
  assert.match(result.stderr, /metadata command failed/);
  rmSync(marker);
});
for (const [name, mutate] of mutations)
  void test(`${name} rejects in CLI before Nix`, () => {
    const changed = clone();
    mutate(changed);
    const body = JSON.stringify(changed);
    writeFileSync(join(artifact, "toolchain.json"), body);
    const result = runController(digest(body));
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0, result.stderr);
    assert.equal(existsSync(marker), false, `Nix ran before ${name} was rejected`);
    assert.match(result.stderr, /AssertionError/, "failure must be schema authentication");
  });
void test("protected payload digest rejects replacement before Nix", () => {
  writeFileSync(join(artifact, "toolchain.json"), JSON.stringify(manifest));
  assert.notEqual(runController("0".repeat(64)).status, 0);
  assert.equal(existsSync(marker), false);
});
void test("missing or symlinked payload rejects before Nix", () => {
  const body = JSON.stringify(manifest),
    file = join(artifact, "toolchain.json");
  rmSync(file);
  assert.notEqual(runController(digest(body)).status, 0);
  const target = join(temp, "foreign.json");
  writeFileSync(target, body);
  symlinkSync(target, file);
  assert.notEqual(runController(digest(body)).status, 0);
  assert.equal(existsSync(marker), false);
  rmSync(file);
  writeFileSync(file, body);
});
void test("a foreign job never acquires the proof consumer role", () => {
  const body = JSON.stringify(manifest);
  writeFileSync(join(artifact, "toolchain.json"), body);
  assert.notEqual(runController(digest(body), "foreign-job").status, 0);
  assert.equal(existsSync(marker), false);
});
const physicalCommand =
  (calls: string[]): Command =>
  (args) => {
    if (args.slice(0, 3).join(" ") === "nix-store --query --requisites")
      return closure.map((row) => row.path).join("\n");
    if (args.slice(0, 3).join(" ") === "nix-store --query --hash")
      return `sha256:${"0".repeat(52)}`;
    if (args.slice(0, 4).join(" ") === "nix-hash --type sha256 --base32") {
      const path = args[4];
      assert(path);
      calls.push(path);
      return "0".repeat(52);
    }
    throw new Error(`unexpected command ${args.join(" ")}`);
  };
void test("every declared runtime path is physically hashed", () => {
  const calls: string[] = [];
  assert.deepEqual(storeClosure(physicalCommand(calls)), closure);
  assert.deepEqual(
    calls.sort(),
    closure.map((row) => row.path),
  );
});
void test("registered hash cannot hide changed physical NAR bytes", () => {
  const normal = physicalCommand([]);
  assert.throws(
    () => storeClosure((args) => (args[0] === "nix-hash" ? "1".repeat(52) : normal(args))),
    /physical runtime NAR differs/,
  );
});
for (const value of [
  null,
  [],
  1,
  "bad",
  { ...manifest, context: [] },
  { ...manifest, context: { ...context, extra: true } },
  { ...manifest, closure: [null] },
  { ...manifest, closureSha256: "bad" },
])
  void test(`unknown schema rejects ${JSON.stringify(value)?.slice(0, 90)}`, () => {
    assert.throws(() => parseManifest(value, context, recipeSha));
  });
void test("actual pinned source recipe rejects changed compiler/solver or wrapper bytes", () => {
  const flake = execFileSync("git", ["show", `${SOURCE}:tools/nix/creusot/flake.nix`]);
  const lock = execFileSync("git", ["show", `${SOURCE}:tools/nix/creusot/flake.lock`]);
  assert.equal(validateSourceRecipe(flake, lock), recipeSha);
  assert.throws(() => validateSourceRecipe(Buffer.from("foreign"), lock));
  assert.throws(() => validateSourceRecipe(flake, Buffer.from("foreign")));
});
void test("one native TypeScript controller is used by both actual production jobs", () => {
  const workflow = readFileSync(join(repo, ".github/workflows/07-proofs-creusot.yml"), "utf8");
  assert.equal(
    (workflow.match(/node tools\/ci\/commands\/creusot-toolchain-custody.ts/g) ?? []).length,
    4,
  );
  assert(!workflow.includes("PYCUSTODY"));
  assert(workflow.includes("node-version: 24.14.0"));
  assert.equal(dirname(helper), join(repo, "tools/ci/commands"));
});

for (const [event, ref, repository] of [
  ["pull_request", "refs/pull/14322/merge", "ubugeeei-prod/vize"],
  ["pull_request", "refs/pull/7/merge", "fork-owner/vize"],
  ["push", "refs/heads/main", "ubugeeei-prod/vize"],
  ["workflow_dispatch", "refs/tags/v1.0.0", "ubugeeei-prod/vize"],
])
  void test(`actual ${event} ${repository} context remains supported`, () => {
    const changed = {
      ...context,
      event,
      ref,
      repository,
      workflowRef: `${repository}/.github/workflows/07-proofs-creusot.yml@${ref}`,
    };
    assert.deepEqual(parseContext(changed), changed);
  });
void test("a missing last runtime path never inherits producer completeness", () => {
  assert.throws(() => parseManifest(manifest, context, recipeSha, closure.slice(0, -1)));
});

for (const result of ["failure", "cancelled", "skipped", "", null, undefined])
  void test(`required proof context rejects prerequisite ${String(result)}`, () => {
    assert.throws(() => requirePrerequisite(result, "0".repeat(64)));
  });
void test("successful prerequisite still requires its protected manifest digest", () => {
  for (const digest of [undefined, "", "bad", `${"0".repeat(64)}\n`])
    assert.throws(() => requirePrerequisite("success", digest));
  requirePrerequisite("success", "0".repeat(64));
});

void test("actual shell metadata binds only the complete free-toolchain input", () => {
  assert.deepEqual(parseProofShell(proofShell), proofShell);
  const calls: string[][] = [];
  const actual = evaluateProofShell((args) => {
    calls.push([...args]);
    return JSON.stringify(proofShell);
  });
  assert.deepEqual(actual, proofShell);
  assert(calls[0]?.includes("path:./tools/nix/creusot#devShells.x86_64-linux.default"));
});
for (const value of [
  null,
  [],
  {},
  { ...proofShell, nativeBuildInputs: [] },
  { ...proofShell, nativeBuildInputs: ["function", "x86_64-linux"] },
  {
    ...proofShell,
    nativeBuildInputs: [...proofShell.nativeBuildInputs, ...proofShell.nativeBuildInputs],
  },
  { ...proofShell, nativeBuildInputs: [{ drvPath: ROOT_DRV, outputPath: "foreign" }] },
  { ...proofShell, ignored: true },
])
  void test("malformed or unbound proof shell fails", () => {
    assert.throws(() => parseProofShell(value));
  });
void test("shell validation uses the original nix-develop target before any proof", () => {
  let calls = 0;
  validateProofShell((args, options) => {
    calls++;
    assert.deepEqual(args, [
      "nix",
      "develop",
      "path:../../../tools/nix/creusot",
      "--command",
      "true",
    ]);
    assert.equal(options?.cwd, join(repo, "tests/formal/creusot"));
    return "";
  });
  assert.equal(calls, 1);
  assert.throws(() =>
    validateProofShell(() => {
      throw new Error("invalid actual shell");
    }),
  );
});
void test("actual command raw bytes and status precede failed decoding or assertions", () => {
  const directory = join(temp, "raw-control");
  mkdirSync(directory);
  assert.throws(() =>
    captureMetadata(
      [
        process.execPath,
        "-e",
        "process.stdout.write(Buffer.from([255]));process.stderr.write('raw-error');process.exit(7)",
      ],
      directory,
    ),
  );
  const file = readdirSync(directory).find((name) => name.endsWith(".status.json"));
  assert(file);
  const status: unknown = JSON.parse(readFileSync(join(directory, file), "utf8"));
  const row = record(status);
  assert.equal(row.exitCode, 7);
  assert.equal(row.signal, null);
  assert(typeof row.stdout === "string" && typeof row.stderr === "string");
  assert.deepEqual(readFileSync(row.stdout), Buffer.from([255]));
  assert.equal(readFileSync(row.stderr, "utf8"), "raw-error");
});

void test("serializer controls require the exact two known Nix output shapes", () => {
  let calls = 0;
  verifyShellSerializer((args) => {
    calls++;
    assert.deepEqual(args.slice(0, 4), ["nix", "eval", "--json", "--expr"]);
    assert(args[4]?.includes(calls === 1 ? "outputPath = dep.outPath" : "outPath = dep.outPath"));
    return JSON.stringify(
      calls === 1 ? proofShell : { ...proofShell, nativeBuildInputs: [ROOT_OUT] },
    );
  });
  assert.equal(calls, 2);
});
for (const failure of ["process", "invalid-json", "unexpected-success"])
  void test(`serializer controls do not mistake ${failure} for the expected refusal`, () => {
    let calls = 0;
    assert.throws(() =>
      verifyShellSerializer(() => {
        if (++calls === 1) return JSON.stringify(proofShell);
        if (failure === "process") throw new Error("Nix command failed");
        if (failure === "invalid-json") return "{";
        return JSON.stringify(proofShell);
      }),
    );
    assert.equal(calls, 2);
  });
void test("successful malformed JSON still retains raw bytes before parsing", () => {
  const directory = join(temp, "json-control");
  mkdirSync(directory);
  const bytes = captureMetadata(
    [process.execPath, "-e", "process.stdout.write('{');process.stderr.write('warning')"],
    directory,
  );
  assert.throws(() => JSON.parse(bytes.toString("utf8")));
  const file = readdirSync(directory).find((name) => name.endsWith(".status.json"));
  assert(file);
  const row = record(JSON.parse(readFileSync(join(directory, file), "utf8")));
  assert.equal(row.exitCode, 0);
  assert.equal(row.signal, null);
  assert.equal(row.error, null);
  assert(typeof row.stdout === "string" && typeof row.stderr === "string");
  assert.equal(readFileSync(row.stdout, "utf8"), "{");
  assert.equal(readFileSync(row.stderr, "utf8"), "warning");
});

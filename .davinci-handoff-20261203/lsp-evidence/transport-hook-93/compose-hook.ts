/** Causal source child of held a95. No product/Node-action/Cargo execution. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url)),
  repository = "/tmp/vize-davinci-lsp-20261202";
const base = "a95ba15433179195eda7cffe67012011c7212158",
  productionBase = "84748875ab04d3cf114faa33335ebf8f6f8e4150",
  ref = "refs/heads/test/lsp-private-buffer-spawn-clock-20261203";
const env = { ...process.env, GIT_INDEX_FILE: join(root, "composition.index") };
const git = (args: string[], input?: Uint8Array): Buffer =>
  execFileSync("git", args, {
    cwd: repository,
    env,
    timeout: 10000,
    maxBuffer: 16 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
  });
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const replace = (source: string, from: string, to: string): string => {
  assert.equal(source.split(from).length, 2);
  return source.replace(from, to);
};
const original = git(["show", `${base}:tests/tooling/support/lsp/session-process.ts`]);
assert.equal(sha(original), "4e5612081dee0ccc715533f514c632268235cb2301df06c450e40d7bbb473a6a");
assert.deepEqual(Buffer.from(original.toString("utf8")), original);
let processSource = original.toString("utf8");
processSource = replace(
  processSource,
  'import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";',
  'import {\n  spawn,\n  type ChildProcessWithoutNullStreams,\n  type SpawnOptionsWithoutStdio,\n} from "node:child_process";',
);
processSource = replace(
  processSource,
  '  baseline?.beforeSpawn();\n  beforeObservedLspSpawn(observation);\n  const child = spawn(command, args, {\n    cwd: repoRoot,\n    env: published ? process.env : sourceLspRuntimeEnvironment(repoRoot),\n    stdio: ["pipe", "pipe", "pipe"],\n  });\n  attachLspObservation(child, observation);',
  '  baseline?.beforeSpawn();\n  const options: SpawnOptionsWithoutStdio = {\n    cwd: repoRoot,\n    env: published ? process.env : sourceLspRuntimeEnvironment(repoRoot),\n    stdio: ["pipe", "pipe", "pipe"],\n  };\n  beforeObservedLspSpawn(observation);\n  const spawnIntentNs = observation ? process.hrtime.bigint() : undefined;\n  const child = spawn(command, args, options);\n  attachLspObservation(child, observation, spawnIntentNs);',
);
const helper = readFileSync(join(root, "session-observation.ts"));
const test = Buffer.from(
  replace(
    readFileSync(join(root, "session-observation.test.ts"), "utf8"),
    'from "./session-observation.ts";',
    'from "./support/lsp/session-observation.ts";',
  ),
);
const files = [
  { path: "tests/tooling/support/lsp/session-process.ts", bytes: Buffer.from(processSource) },
  { path: "tests/tooling/support/lsp/session-observation.ts", bytes: helper },
  { path: "tests/tooling/lsp-session-observation.test.ts", bytes: test },
];
git(["read-tree", base]);
for (const file of files) {
  const blob = git(["hash-object", "-w", "--stdin"], file.bytes).toString().trim();
  git(["update-index", "--cacheinfo", "100644", blob, file.path]);
}
const tree = git(["write-tree"]).toString().trim(),
  baseTree = git(["rev-parse", `${base}^{tree}`])
    .toString()
    .trim();
assert.deepEqual(
  git(["diff", "--cached", "--name-only", base]).toString().trim().split("\n").sort(),
  files.map((file) => file.path).sort(),
);
const patch = git(["diff", "--cached", "--full-index", "--binary", base]),
  inverse = git(["diff", "--cached", "--full-index", "--binary", "-R", base]);
const source = git(
  ["commit-tree", tree, "-p", base],
  Buffer.from("test(lsp): isolate observation buffers and spawn clocks\n"),
)
  .toString()
  .trim();
git(["update-ref", ref, source, "0000000000000000000000000000000000000000"]);
git(["apply", "--cached", "-"], inverse);
assert.equal(git(["write-tree"]).toString().trim(), baseTree);
const wholePatch = git(["diff", "--full-index", "--binary", productionBase, source]);
assert.deepEqual(
  git(["diff", "--name-only", productionBase, source]).toString().trim().split("\n").sort(),
  files.map((file) => file.path).sort(),
);
for (const [name, bytes] of [
  ["delta.patch", patch],
  ["inverse.patch", inverse],
  ["whole-production-base.patch", wholePatch],
] as const)
  writeFileSync(join(root, name), bytes, { flag: "wx" });
const proof = {
  schema: "vize.lsp-passive-transport-hook-source.v2",
  state: "SOURCE_ONLY_UNPUBLISHED_UNBUILT",
  base,
  baseTree,
  productionBase,
  source,
  tree,
  ref,
  files: files.map((file) => ({
    path: file.path,
    bytes: file.bytes.length,
    sha256: sha(file.bytes),
    parentSha256: sha(git(["show", `${base}:${file.path}`])),
  })),
  patchSha256: sha(patch),
  inverseSha256: sha(inverse),
  wholeProductionBasePatchSha256: sha(wholePatch),
  inverseRestoresEntireParentTree: baseTree,
  heldA95Unchanged: true,
  fixes: [
    "Every exposed Buffer has a fresh exact-size ArrayBuffer, including whole-backing mutation isolation",
    "Provider/env/options preflight and observer callback happen before separately recorded spawnIntentNs; Node spawn receives only evaluated identifiers after clock",
  ],
  clock:
    "spawned.spawnIntentNs→closed.ns is Node-before-spawn-invocation→actualstdio-close, not kernel-exclusive lifetime; beforeSpawn callback has separate prehook ns and is excluded from spawnIntentNs",
  clientClock:
    "attempted original frame dispatch before logger/capture/originalwrite, not syscall or write-completion clock",
  rustOrCompilerConfigOrLockChanges: false,
  runtimeOverlayNotApplied: true,
  fullSourceIntegrationTypecheckPending: true,
  runtimeFdAdapterImplemented: false,
  hostedProof: false,
  rootGO: false,
  performanceQualified: false,
};
writeFileSync(join(root, "source-proof.json"), JSON.stringify(proof, null, 2) + "\n", {
  flag: "wx",
});
process.stdout.write(JSON.stringify(proof) + "\n");

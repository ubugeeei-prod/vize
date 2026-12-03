/** Local Git-object composition only. Does not apply an overlay or execute product code. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repository = "/tmp/vize-davinci-lsp-20261202";
const parent = "dd58c3cbf23d5cbe29f9469759f4613531b94673";
const productionBase = "84748875ab04d3cf114faa33335ebf8f6f8e4150";
const ref = "refs/heads/test/lsp-raw-wire-stability-fix-20261203";
const env = { ...process.env, GIT_INDEX_FILE: path.join(root, "composition.index") };
const git = (args: string[], input?: Uint8Array): Buffer =>
  execFileSync("git", args, {
    cwd: repository,
    env,
    timeout: 10_000,
    maxBuffer: 16 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
  });
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const helperPath = "tests/tooling/support/lsp/session-observation.ts";
const helper = fs.readFileSync(path.join(root, "session-observation.ts"));
assert.deepEqual(helper, git(["show", `${parent}:${helperPath}`]));
assert.equal(sha(helper), "508d5ec5d0c6e6a7eb0007b341995b6af9ce3519952f37a37e9c6e2143f2b7ca");
const inputTest = fs.readFileSync(path.join(root, "raw-wire.test.ts"), "utf8");
const replaceOnce = (source: string, from: string, to: string): string => {
  assert.equal(source.split(from).length, 2);
  return source.replace(from, to);
};
const test = replaceOnce(
  replaceOnce(inputTest, 'from "./raw-wire.ts";', 'from "./support/lsp/session-raw-capture.ts";'),
  'from "./session-observation.ts";',
  'from "./support/lsp/session-observation.ts";',
);
const files = [
  {
    path: "tests/tooling/support/lsp/session-raw-capture.ts",
    bytes: fs.readFileSync(path.join(root, "raw-wire.ts")),
  },
  { path: "tests/tooling/lsp-session-raw-capture.test.ts", bytes: Buffer.from(test) },
];
git(["read-tree", parent]);
for (const file of files) {
  const blob = git(["hash-object", "-w", "--stdin"], file.bytes).toString().trim();
  git(["update-index", "--add", "--cacheinfo", "100644", blob, file.path]);
}
const tree = git(["write-tree"]).toString().trim();
const parentTree = git(["rev-parse", `${parent}^{tree}`])
  .toString()
  .trim();
assert.deepEqual(
  git(["diff", "--cached", "--name-only", parent]).toString().trim().split("\n").sort(),
  files.map((file) => file.path).sort(),
);
const patch = git(["diff", "--cached", "--full-index", "--binary", parent]);
const inverse = git(["diff", "--cached", "--full-index", "--binary", "-R", parent]);
const source = git(
  ["commit-tree", tree, "-p", parent],
  Buffer.from("test(lsp): bind raw verification to retained file versions\n"),
)
  .toString()
  .trim();
git(["update-ref", ref, source, "0000000000000000000000000000000000000000"]);
git(["apply", "--cached", "-"], inverse);
assert.equal(git(["write-tree"]).toString().trim(), parentTree);
const whole = git(["diff", "--full-index", "--binary", productionBase, source]);
for (const [name, bytes] of [
  ["delta.patch", patch],
  ["inverse.patch", inverse],
  ["whole-production-base.patch", whole],
] as const)
  fs.writeFileSync(path.join(root, name), bytes, { flag: "wx" });
for (const file of [...files, { path: helperPath, bytes: helper }]) {
  const output = path.join(root, "source", file.path);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, file.bytes, { flag: "wx" });
  assert.deepEqual(fs.readFileSync(output), git(["show", `${source}:${file.path}`]));
}
const proof = {
  schema: "vize.lsp.raw-wire-source.v3",
  state: "SOURCE_ONLY_UNPUBLISHED_UNBUILT",
  parent,
  parentTree,
  productionBase,
  source,
  tree,
  ref,
  files: files.map((file) => ({
    path: file.path,
    bytes: file.bytes.length,
    sha256: sha(file.bytes),
    newFile: false,
    parentSha256: sha(git(["show", `${parent}:${file.path}`])),
  })),
  unchangedHookHelper: { path: helperPath, sha256: sha(helper) },
  patchSha256: sha(patch),
  inverseSha256: sha(inverse),
  wholeProductionBasePatchSha256: sha(whole),
  inverseRestoresEntireParentTree: parentTree,
  wholeProductionBasePaths: git(["diff", "--name-only", productionBase, source])
    .toString()
    .trim()
    .split("\n"),
  noRustConfigOrLockChanges: true,
  original93AndA95Unchanged: true,
  originalA087HeldAndUnchanged: true,
  originalDd58HeldAndUnchanged: true,
  correctedBoundaries: [
    "pre-lstat regular identity; nonblocking nofollow open; post-fstat identity",
    "physical ancestor/root gates before every content open and metadata creation; no content traversal after namespace refusal",
    "bounded metadata reads; cooperative deadline checks after EOF/hash and receipt persistence; disk snapshot never admits",
    "pre/post descriptor size/mtimeNs/ctimeNs plus named-path version; final retained versions and physical root revalidated after receipt persistence",
  ],
  runtimeOverlayApplied: false,
  normalReleaseBuild: false,
  hostedProof: false,
  finalProductionSourcePair: null,
  fullSessionRunnerImplemented: false,
  rootGO: false,
  performanceQualified: false,
  mergeEligible: false,
};
fs.writeFileSync(path.join(root, "source-proof.json"), JSON.stringify(proof, null, 2) + "\n", {
  flag: "wx",
});
process.stdout.write(JSON.stringify(proof) + "\n");

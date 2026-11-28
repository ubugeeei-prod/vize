import assert from "node:assert/strict";
import { appendFileSync, cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { authority, runtimeArtifact } from "./authority.ts";
import { compiler, verifyRuntime, type CompilerReceipt, type RuntimeReceipt } from "./custody.ts";

const [operation] = process.argv.slice(2);
const tag = process.env.RELEASE_TAG;
if (tag) assert.match(tag, /^v\d+\.\d+\.\d+$/);
// The preceding immutable metadata step fetches exactly RELEASE_TAG into FETCH_HEAD.
const ref = tag ? "FETCH_HEAD" : "HEAD";
const selected = authority(ref);
const artifact = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), "native-runtime-package");
const planFile = path.join(
  process.env.RUNNER_TEMP ?? os.tmpdir(),
  "native-runtime-restore-plan.json",
);

if (operation === "plan") {
  const output = process.env.GITHUB_OUTPUT;
  assert(output, "the restore plan requires Actions step outputs");
  const required = selected.directory !== undefined;
  writeFileSync(
    planFile,
    JSON.stringify({ ...selected, artifact: runtimeArtifact, required }, null, 2) + "\n",
  );
  appendFileSync(output, `required=${required}\nartifact=${runtimeArtifact}\npath=${artifact}\n`);
  // A historical resume must publish its immutable inventory, including the
  // absence of products introduced only by a later source checkout.
  assert(process.env.GITHUB_ENV);
  appendFileSync(process.env.GITHUB_ENV, `RELEASE_JS_PACKAGES=${selected.directories.join(" ")}\n`);
} else if (operation === "stage") {
  assert(selected.directory, "the canonical inventory must require this runtime artifact");
  const plan = JSON.parse(readFileSync(planFile, "utf8")) as {
    source: string;
    directory: string;
    required: boolean;
  };
  assert.equal(plan.source, selected.source);
  assert.equal(plan.directory, selected.directory);
  assert.equal(plan.required, true);
  const receipt = JSON.parse(
    readFileSync(path.join(artifact, "receipt.json"), "utf8"),
  ) as RuntimeReceipt;
  const nativeRoot = path.resolve("npm/native/artifacts/bindings-x86_64-unknown-linux-gnu");
  const nativeReceipt = JSON.parse(
    readFileSync(path.join(nativeRoot, "build-receipt.x86_64-unknown-linux-gnu.json"), "utf8"),
  ) as CompilerReceipt;
  assert.deepEqual(receipt.compiler, nativeReceipt);
  compiler(
    nativeReceipt,
    path.join(nativeRoot, nativeReceipt.nodeFile),
    selected.source,
    receipt.compiler.releaseVersion,
  );
  const packageRoot = path.join(artifact, "package");
  verifyRuntime(packageRoot, receipt, selected.source, selected.directory);
  rmSync(selected.directory, { recursive: true, force: true });
  cpSync(packageRoot, selected.directory, { recursive: true });
  verifyRuntime(selected.directory, receipt, selected.source, selected.directory);
  console.log(
    JSON.stringify({
      source: selected.source,
      directory: selected.directory,
      artifact: runtimeArtifact,
      compiler: nativeReceipt,
      manifest: receipt.manifest,
      files: receipt.files,
    }),
  );
} else throw new Error("Expected native runtime restore operation: plan or stage.");

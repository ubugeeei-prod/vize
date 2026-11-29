import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { readPackageJson } from "../../../../support/release/smoke_release_install/manifest.ts";
import {
  assertCleanSource,
  command,
  consumerEnvironment,
  currentSource,
  output,
  readJson,
  repository,
  writeJson,
  type PackedProducts,
} from "./common.ts";
import { buildBaselineCli, packProduct, prepareManifest, stagePackage } from "./packaging.ts";
import { verifySourceCustody } from "./source-custody.ts";
import { selectSourceBaseline } from "./source-baseline.ts";

assert.equal(process.platform, "darwin", "normal native products require the macOS producer");
assert.ok(process.arch === "arm64" || process.arch === "x64");
const source = currentSource();
assertCleanSource(source);
const eventName = process.env.GITHUB_EVENT_NAME;
let baselineCommand = 0;
const baselineAuthority = selectSourceBaseline(
  source,
  {
    eventName,
    eventSource: process.env.GITHUB_SHA,
    eventRef: process.env.GITHUB_REF,
    requestedBase: process.env.VIZE_NATIVE_TARGET_BASE,
    event:
      eventName === "pull_request"
        ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"))
        : undefined,
  },
  (args) => command(`baseline-git-${++baselineCommand}`, ["git", ...args]).stdout,
);
const base = baselineAuthority.actualBase;
verifySourceCustody(baselineAuthority);
const artifacts = path.join(output, "products");
mkdirSync(artifacts, { recursive: true });
const nativeDirectory = path.join(repository, "npm/native");
const nativeManifest = readPackageJson(nativeDirectory);
const receiptFile = path.join(artifacts, "native-build-receipt.json");
const target = process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
command(
  "build-native",
  [
    process.execPath,
    path.join(repository, "tools/support/github/build-napi-package.ts"),
    nativeDirectory,
    path.join(repository, "crates/vize_vitrine/Cargo.toml"),
    "vize_vitrine",
    target,
  ],
  repository,
  {
    ...consumerEnvironment(),
    VIZE_RELEASE_VERSION: nativeManifest.version,
    VIZE_NATIVE_BUILD_RECEIPT: receiptFile,
  },
  20 * 60_000,
);
const nativeReceipt = readJson<PackedProducts["nativeReceipt"]>(receiptFile);
assert.equal(nativeReceipt.source, source);
const image = fileImage(path.join(nativeDirectory, nativeReceipt.nodeFile));
assert.equal(image.bytes, nativeReceipt.bytes);
assert.equal(image.sha256, nativeReceipt.sha256);
command("build-head-cli", ["vp", "run", "--filter", "./npm/cli", "build"]);
command(
  "test-existing-cli",
  ["vp", "run", "--filter", "./npm/cli", "test"],
  repository,
  consumerEnvironment(),
  10 * 60_000,
);
const baseline = buildBaselineCli(base);

const stagedNative = path.join(output, "staging/native");
stagePackage(nativeDirectory, stagedNative);
prepareManifest(stagedNative);
symlinkSync(
  path.join(nativeDirectory, "node_modules"),
  path.join(stagedNative, "node_modules"),
  "dir",
);
command("stage-native-platforms", [
  process.execPath,
  path.join(repository, "tools/support/github/stage-built-native-packages.ts"),
  stagedNative,
]);
const platform = `darwin-${process.arch}`;
const stagedPlatform = path.join(stagedNative, "npm", platform);
assert.equal(
  fileImage(path.join(stagedPlatform, nativeReceipt.nodeFile)).sha256,
  nativeReceipt.sha256,
);
const products = [
  packProduct("native", stagedNative, artifacts),
  packProduct("platform", stagedPlatform, artifacts),
];
for (const [id, directory] of [
  ["cli-base", baseline],
  ["cli-head", path.join(repository, "npm/cli")],
] as const) {
  const staging = path.join(output, "staging", id);
  stagePackage(directory, staging);
  prepareManifest(staging);
  products.push(packProduct(id, staging, artifacts));
}
command(
  "build-passive-observer",
  ["vp", "pack"],
  path.join(repository, "tools/ci/workflows/06-native-target-discovery"),
  { ...consumerEnvironment(), VIZE_NATIVE_TARGET_ARTIFACTS: artifacts },
);
const observerFiles = readdirSync(path.join(artifacts, "observer"), { recursive: true }).filter(
  (name): name is string => typeof name === "string" && name.endsWith(".mjs"),
);
for (const entry of ["runtime-hook.mjs", "binding-token.mjs", "verify-observer.mjs"])
  assert(observerFiles.includes(entry), `normal observer build must emit ${entry}`);
const observers = observerFiles.map((name) => {
  const file = path.join("observer", name);
  const image = fileImage(path.join(artifacts, file));
  return { file, bytes: image.bytes, sha256: image.sha256 };
});
const manifest: PackedProducts = {
  format: "vize.native-target.packed-products",
  formatVersion: 1,
  source,
  base,
  baselineAuthority,
  products,
  observers,
  nativeReceipt,
};
writeJson(path.join(artifacts, "products.json"), manifest);
copyFileSync(path.join(output, "source-custody.json"), path.join(artifacts, "source-custody.json"));
assertCleanSource(source);
console.log(JSON.stringify({ source, base, artifacts, products }));

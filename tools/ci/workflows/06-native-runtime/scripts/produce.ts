import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import {
  compiler,
  verifyRuntime,
  type RuntimeReceipt,
} from "../../../../support/release/native-runtime/custody.ts";
import { pack, stage } from "./packaging.ts";
import { sourcePackages } from "./package-plan.ts";
import {
  command,
  environment,
  json,
  output,
  repository,
  save,
  source,
  type Products,
} from "./common.ts";

const identity = source();
assert.equal(process.platform, "darwin");
const receiptFile = path.join(repository, "npm/native-host-fixture/.build/compiler-build.json");
const native = json<Products["native"]>(receiptFile);
assert.equal(native.source, identity);
const nativeDirectory = path.join(repository, "npm/native");
assert.equal(fileImage(path.join(nativeDirectory, native.nodeFile)).sha256, native.sha256);
const sdkArtifact = path.join(output, "sdk");
const sdkReceipt = json<RuntimeReceipt>(path.join(sdkArtifact, "receipt.json"));
const sdkRoot = path.join(sdkArtifact, "package");
verifyRuntime(sdkRoot, sdkReceipt, identity, "npm/native-runtime");
compiler(
  sdkReceipt.compiler,
  path.join(output, "sdk-native", sdkReceipt.compiler.nodeFile),
  identity,
  sdkReceipt.compiler.releaseVersion,
);
assert.equal(native.releaseVersion, sdkReceipt.compiler.releaseVersion);
assert.notEqual(
  native.nativeBuildToken,
  sdkReceipt.compiler.nativeBuildToken,
  "independent producer invocations must retain distinct identities",
);
copyFileSync(receiptFile, path.join(output, "application-compiler-build.json"));
// Only this checkout baseline receives the already authenticated producer receipt.
// Installed consumers keep the unmodified override-free environment.
command(
  "baseline-four-sfc-interactions",
  [process.execPath, "--test", "npm/native-host-fixture/test/application.test.ts"],
  repository,
  { ...environment(), VIZE_NATIVE_BUILD_RECEIPT: receiptFile },
);
copyFileSync(
  path.join(repository, "npm/native-host-fixture/.build/application-build.json"),
  path.join(output, "baseline-application-build.json"),
);
const products = [];
const wrapper = stage(nativeDirectory, "native");
symlinkSync(path.join(nativeDirectory, "node_modules"), path.join(wrapper, "node_modules"), "dir");
command("stage-normal-native-platform", [
  process.execPath,
  "tools/support/github/stage-built-native-packages.ts",
  wrapper,
]);
const platform = path.join(wrapper, "npm", `darwin-${process.arch}`);
assert.equal(fileImage(path.join(platform, native.nodeFile)).sha256, native.sha256);
products.push(pack(wrapper, "native"), pack(platform, "platform"));
for (const { directory, id } of sourcePackages)
  if (id !== "native" && id !== "runtime")
    products.push(pack(stage(path.join(repository, "npm", directory), id), id));
products.push(pack(stage(sdkRoot, "runtime"), "runtime"));
const archive = path.join(output, "source.tar.gz");
mkdirSync(output, { recursive: true });
command("archive-owning-source", [
  "git",
  "archive",
  "--format=tar.gz",
  "--prefix=source/",
  `--output=${archive}`,
  identity,
  "npm/native-runtime",
  "tools/fixtures/native-runtime-consumer",
  "tools/ci/workflows/06-native-runtime",
  "tools/config/pkl/package-tasks/npm/native-runtime",
]);
save(path.join(output, "products.json"), {
  format: "vize.native-runtime.products",
  formatVersion: 1,
  source: identity,
  native,
  sdkCompiler: sdkReceipt.compiler,
  products,
  sourceArchive: fileImage(archive),
  releaseChannel: "experimental-npm-only",
  roadmapCompletionCredit: false,
});
assert.equal(source(), identity);

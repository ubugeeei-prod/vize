import assert from "node:assert/strict";
import { cpSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { npmArgv } from "../../../../support/config/windows_consumer/common.ts";
import { assertInstalledPackage } from "../../../../support/release/smoke_release_install/manifest.ts";
import { fileImage, inside } from "../../../../support/release/computed_event_custody.ts";
import {
  command,
  consumer,
  environment,
  json,
  output,
  recorder,
  repository,
  save,
  type Products,
} from "./common.ts";

const products = json<Products>(path.join(output, "products.json"));
assert(!inside(repository, consumer), "The consumer must be outside the checkout.");
cpSync(path.join(repository, "tools/fixtures/native-runtime-consumer"), consumer, {
  recursive: true,
});
command(
  "install-clean-consumer",
  npmArgv(
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--save-exact",
    ...products.products.map((product) => product.file),
    "vue@3.5.42",
    "vite-plus@0.1.24",
    "typescript@6.0.3",
    "vue-tsc@3.3.14",
    "@types/node@25.9.2",
  ),
  consumer,
);
const modules = path.join(consumer, "node_modules");
for (const product of products.products)
  assertInstalledPackage(modules, { ...product, tarball: product.file, compatible: true });
const runtime = realpathSync(path.join(modules, "@vizejs/native-runtime"));
assert(inside(consumer, runtime));
for (const file of [
  "ios/Package.swift",
  "ios/Sources/NativeHostViewController.swift",
  "ios/PacketTests/NativeBridgePacketTests.swift",
  "ios/PacketTests/NativeBootstrapTests.swift",
  "resources/index.html",
])
  assert.equal(
    fileImage(path.join(runtime, file)).sha256,
    fileImage(path.join(repository, "npm/native-runtime", file)).sha256,
  );
const dts = readFileSync(path.join(runtime, "dist/index.d.mts"), "utf8");
assert(
  !dts.includes('declare module "*.vue"'),
  "Public SFC inference cannot be replaced with a generic shim.",
);
const compiler = path.join(modules, "vue-tsc/bin/vue-tsc.js");
command(
  "installed-positive-sfc-types",
  [process.execPath, compiler, "--noEmit", "-p", "tsconfig.json"],
  consumer,
);
writeFileSync(
  path.join(consumer, "tsconfig.negative.json"),
  JSON.stringify({ extends: "./tsconfig.json", include: ["types/negative.vue"] }) + "\n",
);
const negative = recorder.run(
  "installed-negative-sfc-types",
  [process.execPath, compiler, "--noEmit", "-p", "tsconfig.negative.json"],
  consumer,
  environment(),
  5 * 60_000,
);
assert.notEqual(negative.status, 0, "Invalid installed public SFC props must be rejected.");
const findings = `${negative.stdout}${negative.stderr}`;
assert.equal([...findings.matchAll(/error TS\d+:/g)].length, 4, findings);
assert.match(findings, /negative\.vue/);
command("installed-application-build", [process.execPath, "build.ts"], consumer);
const application = json<{
  compilerBuildToken: string;
  loadedNativeImage: string;
  sha256: string;
  gzipBytes: number;
}>(path.join(consumer, "application-build.json"));
assert(inside(consumer, realpathSync(application.loadedNativeImage)));
assert.equal(fileImage(application.loadedNativeImage).sha256, products.native.sha256);
assert.equal(application.compilerBuildToken, products.native.nativeBuildToken);
assert.equal(
  fileImage(path.join(consumer, "ios/Resources/application.js")).sha256,
  application.sha256,
);
const primitives = json<{ compilerBuildToken: string; sources: readonly unknown[] }>(
  path.join(runtime, "dist/sfc-build.json"),
);
assert.equal(primitives.compilerBuildToken, products.sdkCompiler.nativeBuildToken);
assert.equal(primitives.sources.length, 3);
save(path.join(output, "installed-consumer.json"), {
  source: products.source,
  products: products.products,
  native: products.native,
  sdkPrimitivesCompiler: products.sdkCompiler,
  application,
  primitiveBuild: primitives,
  positiveSfcTypes: true,
  negativeSfcFindings: 4,
  runtimePackage: runtime,
  consumer,
  releaseChannel: "experimental-npm-only",
  roadmapCompletionCredit: false,
});

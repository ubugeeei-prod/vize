import assert from "node:assert/strict";
import path from "node:path";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import {
  assertCleanSource,
  command,
  consumerEnvironment,
  currentSource,
  output,
  packedFile,
  writeJson,
} from "./common.ts";
import { installConsumer, readProducts } from "./consumer.ts";
import { measureStartup } from "./measure-startup.ts";
import { qualifyDiscovery, qualifyOrdinary } from "./qualify-runtime.ts";

const artifactRoot = process.env.VIZE_NATIVE_TARGET_PRODUCTS;
assert(artifactRoot, "the packed product artifact directory is required");
const source = currentSource();
assertCleanSource(source);
const products = readProducts(artifactRoot);
assert.equal(products.source, source, "consumer checkout must identify the exact built source");
assert.equal(products.nativeReceipt.source, source);
const base = installConsumer("base", "cli-base", products, artifactRoot);
const control = installConsumer("control", "cli-base", products, artifactRoot);
const head = installConsumer("head", "cli-head", products, artifactRoot);
const hook = qualifyOrdinary(base, head, products, artifactRoot);
const observerControl = products.observers.find((entry) =>
  entry.file.endsWith("/verify-observer.mjs"),
);
assert(observerControl);
command(
  "observer-negative-controls",
  [process.execPath, "--import", hook, packedFile(artifactRoot, observerControl)],
  head.root,
  {
    ...consumerEnvironment(),
    VIZE_NATIVE_TARGET_TRACE: path.join(output, "observer-negative-controls.trace.jsonl"),
    VIZE_NATIVE_TARGET_POISON_NATIVE: "1",
  },
);
qualifyDiscovery(head, hook);
measureStartup(base, control, head);
assertCleanSource(source);
writeJson(path.join(output, "qualification.json"), {
  format: "vize.native-target.packed-qualification",
  formatVersion: 1,
  source,
  base: products.base,
  node: process.version,
  platform: process.platform,
  architecture: process.arch,
  channel: "npm-cli",
  target: "ios-simulator",
  installedDiscovery: true,
  nativeImage: fileImage(head.nativeImage),
  products: products.products,
  ordinaryOutputsPreserved: true,
  ordinaryModuleClosurePreserved: true,
  discoveryNativeImages: 0,
  discoveryDeviceMutation: false,
  performanceAcceptance: "requires raw A/A and A/B review",
  roadmapCompletionCredit: false,
});

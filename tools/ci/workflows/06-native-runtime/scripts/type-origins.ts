import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { inside } from "../../../../support/release/computed_event_custody.ts";
import {
  compiler,
  verifyRuntime,
  type RuntimeReceipt,
} from "../../../../support/release/native-runtime/custody.ts";
import { admitDeclarationOrigins } from "../../../../support/release/native-runtime/declaration-origins.ts";
import type { Packet } from "../../../../support/release/native-runtime/type-contract.ts";
import { consumer, json, output, source, type Products } from "./common.ts";

/** Reuse the original producer's full source/image authority before mapping any note. */
export function installedDeclarationOrigins(runtime: string, installed: Packet) {
  const products = json<Products>(path.join(output, "products.json"));
  assert.equal(source(), products.source);
  const sdk = path.join(output, "sdk");
  const receipt = json<RuntimeReceipt>(path.join(sdk, "receipt.json"));
  const canonical = path.join(sdk, "package");
  verifyRuntime(canonical, receipt, products.source, "npm/native-runtime");
  assert.deepEqual(receipt.compiler, products.sdkCompiler);
  compiler(
    receipt.compiler,
    path.join(output, "sdk-native", receipt.compiler.nodeFile),
    products.source,
    products.sdkCompiler.releaseVersion,
  );
  assert.equal(
    path.relative(consumer, runtime).split(path.sep).join("/"),
    "node_modules/@vizejs/native-runtime",
  );
  function read(base: string, file: string): Buffer {
    assert(!path.posix.isAbsolute(file) && path.posix.normalize(file) === file);
    assert(!file.split("/").includes("..") && !file.includes("\\"));
    const target = path.join(base, file);
    const metadata = lstatSync(target);
    assert(metadata.isFile() && !metadata.isSymbolicLink());
    assert(inside(realpathSync(base), realpathSync(target)));
    return readFileSync(target);
  }
  return admitDeclarationOrigins(installed, {
    files: receipt.files,
    installed: (file) => read(runtime, file),
    canonical: (file) => read(canonical, file),
    oracle: () => read(consumer, "source-oracle/host-contract.ts"),
  });
}

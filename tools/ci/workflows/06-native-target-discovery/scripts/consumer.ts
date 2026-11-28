import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { npmArgv } from "../../../../support/config/windows_consumer/common.ts";
import { fileImage, inside } from "../../../../support/release/computed_event_custody.ts";
import {
  assertInstalledPackage,
  resolveInstalledBin,
} from "../../../../support/release/smoke_release_install/manifest.ts";
import {
  command,
  consumerEnvironment,
  output,
  packedFile,
  readJson,
  recorder,
  repository,
  type PackedProducts,
} from "./common.ts";

export interface InstalledConsumer {
  readonly id: string;
  readonly root: string;
  readonly cli: string;
  readonly packageRoot: string;
  readonly nativeImage: string;
}

export interface RuntimeEvent {
  readonly event: "resolve" | "require" | "dlopen" | "command";
  readonly value:
    | { readonly url?: string; readonly specifier?: string; readonly filename?: string }
    | readonly unknown[];
}

/** Installs the actual tarballs in a separate npm project, with the normal owned native image. */
export function installConsumer(
  id: string,
  cliId: string,
  products: PackedProducts,
  artifactRoot: string,
): InstalledConsumer {
  const root = path.join(output, "consumers", id);
  assert(!inside(repository, root), "consumer must be outside the checkout");
  mkdirSync(root, { recursive: true });
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: `native-target-${id}`, private: true, type: "module" }) + "\n",
  );
  const selected = [cliId, "native", "platform"].map((productId) => {
    const product = products.products.find((candidate) => candidate.id === productId);
    assert(product, productId);
    return product;
  });
  command(
    `install-${id}`,
    npmArgv(
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--save-exact",
      ...selected.map((product) => packedFile(artifactRoot, product)),
    ),
    root,
    consumerEnvironment(),
    10 * 60_000,
  );
  const modules = path.join(root, "node_modules");
  for (const product of selected)
    assertInstalledPackage(modules, { ...product, tarball: product.file, compatible: true });
  const packageRoot = realpathSync(path.join(modules, "vize"));
  assert(inside(root, packageRoot), "installed CLI cannot alias the checkout");
  const native = selected.find((product) => product.id === "platform")!;
  const nativeImage = path.join(modules, native.name, products.nativeReceipt.nodeFile);
  assert.equal(fileImage(nativeImage).sha256, products.nativeReceipt.sha256);
  const tokenEntry = products.observers.find((entry) => entry.file.endsWith("/binding-token.mjs"));
  assert(tokenEntry);
  const token = command(
    `token-${id}`,
    [process.execPath, packedFile(artifactRoot, tokenEntry)],
    root,
  );
  assert.equal(JSON.parse(token.stdout).token, products.nativeReceipt.nativeBuildToken);
  return {
    id,
    root,
    packageRoot,
    nativeImage: realpathSync(nativeImage),
    cli: resolveInstalledBin(root, "vize", "vize"),
  };
}

/** Tracing is deliberately separate from all startup measurements. */
export function traceConsumer(
  consumer: InstalledConsumer,
  label: string,
  args: readonly string[],
  hook: string,
  poisonNative = false,
  extraEnvironment: NodeJS.ProcessEnv = {},
) {
  const filename = path.join(output, `${label}.trace.jsonl`);
  const environment = {
    ...consumerEnvironment(),
    ...extraEnvironment,
    VIZE_NATIVE_TARGET_TRACE: filename,
    VIZE_NATIVE_TARGET_POISON_NATIVE: poisonNative ? "1" : "0",
  };
  const packet = recorder.run(
    label,
    [process.execPath, "--import", hook, consumer.cli, ...args],
    consumer.root,
    environment,
  );
  const events = readFileSync(filename, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RuntimeEvent);
  return { packet, events };
}

/** Identifies the separate emitted feature chunk from actual packed code, never its guessed name. */
export function discoveryChunks(consumer: InstalledConsumer): readonly string[] {
  const directory = path.join(consumer.packageRoot, "dist");
  const files = readdirSync(directory).filter(
    (file) =>
      file.endsWith(".mjs") &&
      readFileSync(path.join(directory, file), "utf8").includes("vize.native-target.inventory"),
  );
  assert(files.length > 0, "normal pack must emit the discovery implementation");
  assert(!files.includes("cli.mjs"), "discovery must remain a separate lazy chunk");
  return files.map((file) => realpathSync(path.join(directory, file)));
}

/** The complete observed ordinary CLI closure must stay inside its installed package graph. */
export function loadedCliFiles(
  consumer: InstalledConsumer,
  events: readonly RuntimeEvent[],
): readonly string[] {
  const files = new Set<string>();
  for (const event of events) {
    if (event.event !== "resolve" || Array.isArray(event.value)) continue;
    const value = event.value as { readonly url?: string };
    if (!value.url?.startsWith("file:")) continue;
    const file = realpathSync(fileURLToPath(value.url));
    assert(!inside(repository, file), "runtime cannot resolve code from the checkout");
    if (inside(consumer.packageRoot, file)) files.add(file);
  }
  return [...files].sort();
}

export function closureSizes(files: readonly string[]) {
  return {
    files: files.length,
    bytes: files.reduce((size, file) => size + fileImage(file).bytes, 0),
    gzipBytes: files.reduce(
      (size, file) => size + gzipSync(readFileSync(file), { level: 9 }).byteLength,
      0,
    ),
  };
}

export function readProducts(root: string): PackedProducts {
  const products = readJson<PackedProducts>(path.join(root, "products.json"));
  assert.equal(products.format, "vize.native-target.packed-products");
  assert.equal(products.formatVersion, 1);
  for (const product of [...products.products, ...products.observers]) packedFile(root, product);
  return products;
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  FORMATTER_GENERATOR_SHA,
  FORMATTER_VUE_PACKAGE_SHA,
  type InputManifest,
  type Inventory,
} from "../formatter-input-contract.ts";
import { assertFormatterInventory } from "../formatter-runtime-schema.ts";
import { encoded } from "../native-cache/cache-campaign-schema.ts";
import { digest, type FileDigest } from "./archive.ts";
import { originalJson, validateInputBundle, type Bundle } from "./bundles.ts";

function fixture(): { bundle: Bundle; manifestHash: string; providerHash: string } {
  const original: unknown = JSON.parse(
    readFileSync(new URL("../native-cache/original-corpus.json", import.meta.url), "utf8"),
  );
  assertFormatterInventory(original, "corpus");
  const files = [{ path: "package.json", bytes: 100, sha256: FORMATTER_VUE_PACKAGE_SHA }];
  const provider: Inventory = {
    root: "/synthetic/provider/vue",
    files,
    links: [],
    bytes: 100,
    sfcFiles: [],
    sha256: digest(encoded(files)),
  };
  const context = (name: "c2" | "optional-observer") => {
    const inventory = { ...structuredClone(original), root: `/synthetic/${name}` },
      definition = { args: ["fmt", "*.vue", "--check"], count: 1000 as const, context: name };
    return {
      inventory,
      definition,
      definitionSha256: digest(encoded(definition)),
      configContextSha256: digest(encoded(inventory.files.filter((f) => !f.path.endsWith(".vue")))),
    };
  };
  const manifest: InputManifest = {
    schema: "vize.formatter-inputs",
    version: 1,
    generatorSha256: FORMATTER_GENERATOR_SHA,
    vue: {
      originalRoot: provider.root,
      packageJsonSha256: FORMATTER_VUE_PACKAGE_SHA,
      version: "3.6.0-beta.10",
      inventory: provider,
    },
    corpora: { c2: context("c2"), "optional-observer": context("optional-observer") },
  };
  const body = Buffer.from(JSON.stringify(manifest, null, 2) + "\n"),
    images = new Map<string, FileDigest>();
  for (const [name, value] of Object.entries(manifest.corpora))
    for (const file of value.inventory.files)
      images.set(`${name}/${file.path}`, { bytes: file.bytes, sha256: file.sha256 });
  images.set("provider/vue/package.json", { bytes: 100, sha256: FORMATTER_VUE_PACKAGE_SHA });
  images.set("manifest.json", { bytes: body.length, sha256: digest(body) });
  return {
    bundle: { data: new Map([["manifest.json", body]]), images, bytesRetained: body.length },
    manifestHash: digest(body),
    providerHash: provider.sha256,
  };
}
test("input bundle joins complete independent original inventories and exact provider metadata without source-body rewriting", () => {
  const f = fixture(),
    before = {
      data: new Map([...f.bundle.data].map(([name, body]) => [name, Buffer.from(body)])),
      images: structuredClone(f.bundle.images),
      bytesRetained: f.bundle.bytesRetained,
    };
  const result = validateInputBundle(f.bundle, f.manifestHash, f.providerHash);
  assert.equal(result.files, 2012);
  assert.deepEqual(f.bundle, before);
  assert.equal(result.manifest.corpora.c2.inventory.sfcFiles.length, 1000);
  assert.equal(result.manifest.corpora["optional-observer"].inventory.sfcFiles.length, 1000);
});
test("missing extra changed source/provider files or changed manifest authority cannot pass whole bundle custody", () => {
  for (const mutate of [
    (b: Bundle) => {
      b.images.delete("c2/Component0000.vue");
    },
    (b: Bundle) => {
      b.images.set("provider/vue/unrecorded", { bytes: 0, sha256: digest("") });
    },
    (b: Bundle) => {
      b.images.set("optional-observer/Component0999.vue", { bytes: 1, sha256: digest("x") });
    },
  ]) {
    const f = fixture();
    mutate(f.bundle);
    assert.throws(() => validateInputBundle(f.bundle, f.manifestHash, f.providerHash));
  }
  const f = fixture();
  assert.throws(() => validateInputBundle(f.bundle, "0".repeat(64), f.providerHash));
  assert.throws(() => validateInputBundle(f.bundle, f.manifestHash, "0".repeat(64)));
  assert.throws(() =>
    originalJson(
      {
        data: new Map([["invalid.json", Buffer.from([255])]]),
        images: new Map(),
        bytesRetained: 1,
      },
      "invalid.json",
    ),
  );
});

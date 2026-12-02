/** Preserve both existing 1000-SFC input recipes; no CLI invocation or seed draw. */
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { encoded, object, sha } from "./native-cache/cache-campaign-schema.ts";
import {
  FORMATTER_GENERATOR_SHA,
  FORMATTER_SFC_INVENTORY_SHA,
  FORMATTER_VUE_PACKAGE_SHA,
  type Inventory,
  type InputManifest,
  type InputWorkload,
} from "./formatter-input-contract.ts";
import {
  assertFormatterInputManifest,
  assertFormatterTsconfig,
} from "./formatter-runtime-schema.ts";
export { FORMATTER_GENERATOR_SHA, FORMATTER_SFC_INVENTORY_SHA, FORMATTER_VUE_PACKAGE_SHA };
export type { Inventory, InputManifest };
const generator = fileURLToPath(
  new URL("../tools/benchmarks/scripts/generate.mjs", import.meta.url),
);

export function replaceVueProvider(configBytes: Uint8Array, before: string, after: string): Buffer {
  const text = Buffer.from(configBytes).toString("utf8");
  assert(Buffer.from(text).equals(Buffer.from(configBytes)), "invalid config UTF-8");
  const config: unknown = JSON.parse(text);
  object(config, "original tsconfig object required");
  object(config.compilerOptions, "compiler options required");
  object(config.compilerOptions.paths, "provider paths required");
  assert.deepEqual(config.compilerOptions.paths.vue, [before]);
  assert.equal(
    text,
    JSON.stringify(config, null, 2) + "\n",
    "original observer config bytes changed",
  );
  config.compilerOptions.paths.vue = [after];
  return Buffer.from(JSON.stringify(config, null, 2) + "\n");
}

function physicalInventory(directory: string, kind: "corpus" | "provider") {
  const files: Inventory["files"] = [];
  const walk = (owner: string) => {
    for (const name of readdirSync(owner).sort()) {
      const file = join(owner, name),
        info = lstatSync(file);
      assert(!info.isSymbolicLink(), "physical input must not escape through links");
      if (info.isDirectory()) walk(file);
      else if (info.isFile())
        files.push({
          path: relative(directory, file).replaceAll("\\", "/"),
          bytes: info.size,
          sha256: sha256(file),
        });
      else assert.fail("unsupported physical input entry");
    }
  };
  walk(directory);
  const inventory: Inventory = {
    root: directory,
    files,
    links: [],
    bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    sfcFiles: files.filter((file) => file.path.endsWith(".vue")).map((file) => file.path),
    sha256: kind === "provider" ? sha(encoded(files)) : sha(JSON.stringify({ files, links: [] })),
  };
  return inventory;
}

/** No skipped directories: hidden/new cache or output files also change custody. */
export function formatterCorpusInventory(directory: string): Inventory {
  return physicalInventory(directory, "corpus");
}

export function formatterVueInventory(directory: string): Inventory {
  assert.equal(sha256(join(directory, "package.json")), FORMATTER_VUE_PACKAGE_SHA);
  const metadata: unknown = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  object(metadata, "Vue package metadata required");
  assert.equal(metadata.name, "vue");
  assert.equal(metadata.version, "3.6.0-beta.10");
  return physicalInventory(directory, "provider");
}

export async function prepareFormatterInputs(owner: string, physicalVue: string) {
  assert(!existsSync(owner), "fresh input artifact owner required");
  assert.equal(sha256(generator), FORMATTER_GENERATOR_SHA);
  const vueRoot = realpathSync(physicalVue),
    originalVue = formatterVueInventory(vueRoot);
  const module: unknown = await import(pathToFileURL(generator).href);
  object(module, "frozen generator module required");
  assert(typeof module.generateCorpus === "function");
  const generateCorpus = module.generateCorpus;
  mkdirSync(owner, { recursive: true });
  const provider = join(owner, "provider", "vue");
  cpSync(vueRoot, provider, { recursive: true, dereference: false });
  assert.equal(formatterVueInventory(provider).sha256, originalVue.sha256);
  const prepareContext = (context: InputWorkload) => {
    const input = join(owner, context);
    generateCorpus({ fileCount: 1000, benchDir: input });
    const config: unknown = JSON.parse(readFileSync(join(input, "tsconfig.json"), "utf8"));
    assertFormatterTsconfig(config, "../node_modules/vue");
    if (context === "optional-observer") {
      config.compilerOptions.paths.vue = [vueRoot];
      writeFileSync(join(input, "tsconfig.json"), JSON.stringify(config, null, 2) + "\n");
    }
    const inventory = formatterCorpusInventory(input);
    assert.equal(inventory.files.length, 1005);
    assert.equal(inventory.sfcFiles.length, 1000);
    assert.deepEqual(inventory.links, []);
    assert.equal(
      sha(encoded(inventory.files.filter((file) => file.path.endsWith(".vue")))),
      FORMATTER_SFC_INVENTORY_SHA,
    );
    const definition = { args: ["fmt", "*.vue", "--check"], count: 1000 as const, context };
    return {
      inventory,
      definition,
      definitionSha256: sha(encoded(definition)),
      configContextSha256: sha(
        encoded(inventory.files.filter((file) => !file.path.endsWith(".vue"))),
      ),
    };
  };
  const corpora = {
    c2: prepareContext("c2"),
    "optional-observer": prepareContext("optional-observer"),
  };
  const manifest: InputManifest = {
    schema: "vize.formatter-inputs",
    version: 1,
    generatorSha256: FORMATTER_GENERATOR_SHA,
    vue: {
      originalRoot: vueRoot,
      packageJsonSha256: FORMATTER_VUE_PACKAGE_SHA,
      version: "3.6.0-beta.10",
      inventory: originalVue,
    },
    corpora,
  };
  assertFormatterInputManifest(manifest);
  writeJson(join(owner, "manifest.json"), manifest);
  return manifest;
}

export function materializeFormatterInputs(
  artifact: string,
  owner: string,
  expectedManifestSha256: string,
) {
  assert(!existsSync(owner), "fresh host input owner required");
  assert.equal(sha256(join(artifact, "manifest.json")), expectedManifestSha256);
  const raw: unknown = JSON.parse(readFileSync(join(artifact, "manifest.json"), "utf8"));
  assertFormatterInputManifest(raw);
  const manifest = raw;
  for (const context of ["c2", "optional-observer"] as const) {
    const bytes = readFileSync(join(artifact, context, "tsconfig.json"));
    const config: unknown = JSON.parse(bytes.toString("utf8"));
    assertFormatterTsconfig(
      config,
      context === "c2" ? "../node_modules/vue" : manifest.vue.originalRoot,
    );
    assert(
      bytes.equals(Buffer.from(JSON.stringify(config, null, 2) + (context === "c2" ? "" : "\n"))),
      "complete original tsconfig bytes/order changed",
    );
  }
  mkdirSync(owner, { recursive: true });
  const provider = join(owner, "provider", "vue");
  cpSync(join(artifact, "provider", "vue"), provider, { recursive: true, dereference: false });
  assert.equal(formatterVueInventory(provider).sha256, manifest.vue.inventory.sha256);
  const contexts: Record<string, { input: string; inventory: Inventory }> = {};
  for (const context of ["c2", "optional-observer"] as const) {
    const original = manifest.corpora[context];
    const originalInventory = formatterCorpusInventory(join(artifact, context));
    assert.deepEqual(originalInventory.files, original.inventory.files);
    assert.deepEqual(originalInventory.links, []);
    const input = join(owner, context);
    cpSync(join(artifact, context), input, { recursive: true, dereference: false });
    if (context === "optional-observer") {
      const path = join(input, "tsconfig.json"),
        before = readFileSync(path);
      const after = replaceVueProvider(before, manifest.vue.originalRoot, realpathSync(provider));
      assert(
        replaceVueProvider(after, realpathSync(provider), manifest.vue.originalRoot).equals(before),
      );
      writeFileSync(path, after);
      writeJson(join(owner, "provider-map.json"), {
        field: "compilerOptions.paths.vue[0]",
        before: manifest.vue.originalRoot,
        after: realpathSync(provider),
        originalBytesSha256: sha(before),
        derivedBytesSha256: sha(after),
        packageJsonSha256: FORMATTER_VUE_PACKAGE_SHA,
      });
    }
    const inventory = formatterCorpusInventory(input);
    assert.equal(inventory.sfcFiles.length, 1000);
    assert.equal(
      sha(encoded(inventory.files.filter((file) => file.path.endsWith(".vue")))),
      FORMATTER_SFC_INVENTORY_SHA,
    );
    contexts[context] = { input, inventory };
  }
  writeJson(join(owner, "materialized.json"), {
    originalManifestSha256: expectedManifestSha256,
    contexts,
  });
  return { manifest, provider, contexts };
}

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
  corpusInventory,
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { encoded, object, sha } from "./native-cache/cache-campaign-schema.ts";

export const FORMATTER_GENERATOR_SHA =
  "05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8";
export const FORMATTER_SFC_INVENTORY_SHA =
  "cab8a5930bc8e2fe036985bb7626636649f095681e6549496301119c4e1143f3";
export const FORMATTER_VUE_PACKAGE_SHA =
  "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9";
const generator = fileURLToPath(
  new URL("../tools/benchmarks/scripts/generate.mjs", import.meta.url),
);
export type Inventory = ReturnType<typeof corpusInventory>;
type Workload = "c2" | "optional-observer";
export type InputManifest = {
  schema: "vize.formatter-inputs";
  version: 1;
  generatorSha256: string;
  vue: {
    originalRoot: string;
    packageJsonSha256: string;
    version: "3.6.0-beta.10";
    inventory: Inventory;
  };
  corpora: Record<
    Workload,
    {
      inventory: Inventory;
      definition: { args: string[]; count: 1000; context: Workload };
      definitionSha256: string;
      configContextSha256: string;
    }
  >;
};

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

export function formatterVueInventory(directory: string) {
  assert.equal(sha256(join(directory, "package.json")), FORMATTER_VUE_PACKAGE_SHA);
  const metadata: unknown = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  object(metadata, "Vue package metadata required");
  assert.equal(metadata.name, "vue");
  assert.equal(metadata.version, "3.6.0-beta.10");
  const files: Inventory["files"] = [];
  const walk = (owner: string) => {
    for (const name of readdirSync(owner).sort()) {
      const file = join(owner, name),
        info = lstatSync(file);
      assert(!info.isSymbolicLink(), "physical provider must not escape through links");
      if (info.isDirectory()) walk(file);
      else if (info.isFile())
        files.push({ path: relative(directory, file), bytes: info.size, sha256: sha256(file) });
      else assert.fail("unsupported physical provider entry");
    }
  };
  walk(directory);
  const inventory: Inventory = {
    root: directory,
    files,
    links: [],
    bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    sfcFiles: files.filter((file) => file.path.endsWith(".vue")).map((file) => file.path),
    sha256: sha(encoded(files)),
  };
  return inventory;
}

export async function prepareFormatterInputs(owner: string, physicalVue: string) {
  assert(!existsSync(owner), "fresh input artifact owner required");
  assert.equal(sha256(generator), FORMATTER_GENERATOR_SHA);
  const vueRoot = realpathSync(physicalVue),
    originalVue = formatterVueInventory(vueRoot);
  const module: unknown = await import(pathToFileURL(generator).href);
  object(module, "frozen generator module required");
  assert(typeof module.generateCorpus === "function");
  mkdirSync(owner, { recursive: true });
  const provider = join(owner, "provider", "vue");
  cpSync(vueRoot, provider, { recursive: true, dereference: false });
  assert.equal(formatterVueInventory(provider).sha256, originalVue.sha256);
  const corpora = {} as InputManifest["corpora"];
  for (const context of ["c2", "optional-observer"] as const) {
    const input = join(owner, context);
    module.generateCorpus({ fileCount: 1000, benchDir: input });
    if (context === "optional-observer") {
      const config: unknown = JSON.parse(readFileSync(join(input, "tsconfig.json"), "utf8"));
      object(config, "generated config required");
      object(config.compilerOptions, "generated options required");
      object(config.compilerOptions.paths, "generated paths required");
      assert.deepEqual(config.compilerOptions.paths.vue, ["../node_modules/vue"]);
      config.compilerOptions.paths.vue = [vueRoot];
      writeFileSync(join(input, "tsconfig.json"), JSON.stringify(config, null, 2) + "\n");
    }
    const inventory = corpusInventory(input);
    assert.equal(inventory.files.length, 1005);
    assert.equal(inventory.sfcFiles.length, 1000);
    assert.deepEqual(inventory.links, []);
    assert.equal(
      sha(encoded(inventory.files.filter((file) => file.path.endsWith(".vue")))),
      FORMATTER_SFC_INVENTORY_SHA,
    );
    const definition = { args: ["fmt", "*.vue", "--check"], count: 1000 as const, context };
    corpora[context] = {
      inventory,
      definition,
      definitionSha256: sha(encoded(definition)),
      configContextSha256: sha(
        encoded(inventory.files.filter((file) => !file.path.endsWith(".vue"))),
      ),
    };
  }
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
  object(raw, "frozen input manifest required");
  assert.equal(raw.schema, "vize.formatter-inputs");
  assert.equal(raw.version, 1);
  assert.equal(raw.generatorSha256, FORMATTER_GENERATOR_SHA);
  const manifest = raw as InputManifest;
  mkdirSync(owner, { recursive: true });
  const provider = join(owner, "provider", "vue");
  cpSync(join(artifact, "provider", "vue"), provider, { recursive: true, dereference: false });
  assert.equal(formatterVueInventory(provider).sha256, manifest.vue.inventory.sha256);
  const contexts: Record<string, { input: string; inventory: Inventory }> = {};
  for (const context of ["c2", "optional-observer"] as const) {
    const original = manifest.corpora[context];
    assert.deepEqual(corpusInventory(join(artifact, context)).files, original.inventory.files);
    assert.deepEqual(corpusInventory(join(artifact, context)).links, []);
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
    const inventory = corpusInventory(input);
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

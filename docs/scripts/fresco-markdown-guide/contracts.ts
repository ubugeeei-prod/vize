/** Exact authored SFC and provider sources for current-compiler documentation qualification. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

import {
  markdownRecipes,
  markdownVueRecipes,
} from "../../../tools/support/documentation/markdown-recipes.ts";
import { verifyRecipeQuality } from "../../../tools/support/documentation/recipe-quality.ts";
import { fileIdentity, object } from "./native-producer.ts";

export const markdownGuide = "docs/fresco/markdown.md";
const root = resolve(import.meta.dirname, "../../..");

/** Admit every displayed source fence as one real file, retaining the original bytes. */
export function frescoMarkdownGuideRecipes(
  source = readFileSync(join(root, markdownGuide), "utf8"),
) {
  const recipes = [...markdownVueRecipes(source), ...markdownRecipes(source)];
  assert.deepEqual(
    recipes.map(({ filename }) => filename),
    ["markdown-example.vue", "note-provider.ts"],
    "Every displayed Markdown guide source must be enrolled",
  );
  assert.equal(
    [...source.matchAll(/^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gmu)].length,
    recipes.length * 2,
    "Additional or unsupported fences require an explicit source contract",
  );
  return recipes;
}

/** Materialize the actual authored files and require canonical format/lint before compiling. */
export async function materializeFrescoMarkdownGuide(consumer: string, evidence: string) {
  const directory = join(evidence, "markdown-guide");
  mkdirSync(directory, { recursive: true });
  copyFileSync(join(root, markdownGuide), join(directory, "markdown.md"));
  const recipes = frescoMarkdownGuideRecipes();
  for (const { filename, source } of recipes) {
    writeFileSync(join(consumer, filename), source);
    writeFileSync(join(directory, filename), source);
  }
  copyFileSync(
    join(root, "tests/_fixtures/docs/fresco-markdown-guide/entry.ts"),
    join(consumer, "markdown-guide-entry.ts"),
  );
  copyFileSync(
    join(root, "tests/_fixtures/docs/fresco-markdown-guide/consumer.ts"),
    join(consumer, "markdown-guide-consumer.ts"),
  );
  const identities = recipes.map(({ filename, line, source }) => ({
    document: markdownGuide,
    filename,
    line,
    sha256: createHash("sha256").update(source).digest("hex"),
  }));
  writeFileSync(join(directory, "sources.json"), `${JSON.stringify(identities, null, 2)}\n`);
  await verifyRecipeQuality(recipes, consumer, directory);
  writeFileSync(
    join(consumer, "markdown-guide.tsconfig.json"),
    `${JSON.stringify({ compilerOptions: { noEmit: true, strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, skipLibCheck: false, allowImportingTsExtensions: true, target: "ES2023", module: "ESNext", moduleResolution: "Bundler", types: ["node"], lib: ["ES2023", "DOM", "DOM.Iterable"] }, vueCompilerOptions: { target: 3.5, strictTemplates: true }, files: [...recipes.map(({ filename }) => `./${filename}`), "./markdown-guide-entry.ts"] }, null, 2)}\n`,
  );
  const requireUI = createRequire(join(root, "npm/ui/package.json"));
  const manifestFile = realpathSync(requireUI.resolve("vue-tsc/package.json"));
  const manifest: unknown = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.ok(object(manifest) && manifest.name === "vue-tsc" && object(manifest.bin));
  assert.ok(typeof manifest.bin["vue-tsc"] === "string");
  const cli = realpathSync(resolve(dirname(manifestFile), manifest.bin["vue-tsc"]));
  const entry = realpathSync(requireUI.resolve("vue-tsc"));
  const requireCompiler = createRequire(entry);
  const providers = {
    vueTsc: {
      manifest: fileIdentity(manifestFile),
      cli: fileIdentity(cli),
      index: fileIdentity(entry),
    },
    typescript: {
      manifest: fileIdentity(realpathSync(requireCompiler.resolve("typescript/package.json"))),
      shim: fileIdentity(realpathSync(requireCompiler.resolve("typescript/lib/tsc.js"))),
      implementation: fileIdentity(realpathSync(requireCompiler.resolve("typescript/lib/_tsc.js"))),
    },
  };
  writeFileSync(join(directory, "type-providers.json"), `${JSON.stringify(providers, null, 2)}\n`);
  return { directory, identities, cli, providers };
}

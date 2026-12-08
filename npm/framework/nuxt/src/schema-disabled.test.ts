import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

void test("Nuxt config and resolved options accept the module-disabled false sentinel", () => {
  const fixture = fileURLToPath(new URL("./disabled-config-consumer.fixture.ts", import.meta.url));
  const schema = fileURLToPath(new URL("./schema.ts", import.meta.url));
  const require = createRequire(import.meta.url);
  const nuxtRequire = createRequire(require.resolve("nuxt/package.json"));
  const schemaPackage = nuxtRequire.resolve("@nuxt/schema/package.json");
  const schemaMetadata: { types: string } = JSON.parse(readFileSync(schemaPackage, "utf8"));
  const source = `
import type { NuxtConfig, NuxtOptions } from "nuxt/schema";
import type { NuxtConfig as KitConfig, NuxtOptions as KitOptions } from "@nuxt/schema";

const config: NuxtConfig = { vize: false };
const options: Pick<NuxtOptions, "vize"> = { vize: false };
const kitConfig: KitConfig = { vize: false };
const kitOptions: Pick<KitOptions, "vize"> = { vize: false };
const enabled: NuxtConfig = { vize: { compiler: false, lint: false } };

// @ts-expect-error a number is not module options or the disabled sentinel
const invalidNumber: NuxtConfig = { vize: 42 };
// @ts-expect-error true is not the false-only disabled sentinel
const invalidTrue: NuxtConfig = { vize: true };
// @ts-expect-error option objects retain their existing field validation
const invalidOption: NuxtConfig = { vize: { unknownVizeOption: true } };

void [config, options, kitConfig, kitOptions, enabled, invalidNumber, invalidTrue, invalidOption];
`;
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
    types: [],
    // pnpm keeps this dependency beside Nuxt rather than the consuming module.
    paths: { "@nuxt/schema": [resolve(dirname(schemaPackage), schemaMetadata.types)] },
  };
  const host = ts.createCompilerHost(options, true);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) => {
    return file === fixture
      ? ts.createSourceFile(file, source, languageVersion, true)
      : getSourceFile(file, languageVersion, onError, shouldCreateNewSourceFile);
  };
  const program = ts.createProgram([fixture, schema], options, host);
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .filter(
      (diagnostic) => diagnostic.file?.fileName === fixture || diagnostic.file?.fileName === schema,
    )
    .map((diagnostic) => ({
      code: diagnostic.code,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    }));
  assert.deepEqual(diagnostics, []);
});

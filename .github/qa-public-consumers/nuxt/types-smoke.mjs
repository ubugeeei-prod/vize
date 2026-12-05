import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const nuxtRequire = createRequire(require.resolve("nuxt/package.json"));
const schemaPackage = nuxtRequire.resolve("@nuxt/schema/package.json");
const schemaMetadata = JSON.parse(readFileSync(schemaPackage, "utf8"));
const fixture = fileURLToPath(new URL("./public-disabled-config.fixture.ts", import.meta.url));
const source = `
import "@vizejs/nuxt";
import type { NuxtConfig, NuxtOptions } from "nuxt/schema";
import type { NuxtConfig as KitConfig, NuxtOptions as KitOptions } from "@nuxt/schema";
const config: NuxtConfig = { vize: false };
const options: Pick<NuxtOptions, "vize"> = { vize: false };
const kitConfig: KitConfig = { vize: false };
const kitOptions: Pick<KitOptions, "vize"> = { vize: false };
const enabled: NuxtConfig = { vize: { compiler: false, lint: false } };
// @ts-expect-error number is not an options object or false
const invalidNumber: NuxtConfig = { vize: 42 };
// @ts-expect-error true is not the false-only disabled sentinel
const invalidTrue: NuxtConfig = { vize: true };
// @ts-expect-error option field validation remains strict
const invalidOption: NuxtConfig = { vize: { unknownVizeOption: true } };
void [config, options, kitConfig, kitOptions, enabled, invalidNumber, invalidTrue, invalidOption];
`;
const config = {
  compilerOptions: {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    module: "ESNext",
    moduleResolution: "Bundler",
    target: "ESNext",
    types: [],
    paths: { "@nuxt/schema": [resolve(dirname(schemaPackage), schemaMetadata.types)] },
  },
  files: [fixture],
};
writeFileSync(fixture, source);
writeFileSync(new URL("tsconfig.types.json", import.meta.url), JSON.stringify(config, null, 2) + "\n");
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, fileURLToPath(new URL(".", import.meta.url)));
const program = ts.createProgram(parsed.fileNames, parsed.options);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)]
  .map((diagnostic) => ({ code: diagnostic.code, message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n") }));
const requested = JSON.parse(readFileSync(new URL("package.json", import.meta.url))).dependencies["@vizejs/nuxt"];
const installed = JSON.parse(readFileSync(new URL("node_modules/@vizejs/nuxt/package.json", import.meta.url))).version;
assert.equal(installed, requested);
const receipt = { package: "@vizejs/nuxt", version: installed, typescript: ts.version, passed: diagnostics.length === 0, diagnostics };
writeFileSync(new URL("types-receipt.json", import.meta.url), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
if (process.argv.includes("--baseline")) {
  assert.deepEqual(diagnostics.map(({ code }) => code), [2559, 2559, 2559, 2559]);
} else {
  assert.deepEqual(diagnostics, []);
}

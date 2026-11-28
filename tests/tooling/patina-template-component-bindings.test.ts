import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { loadFrozenTemplateCompiler } from "./support/patina-template-provider.ts";

const root = path.resolve(import.meta.dirname, "../..");
const fixture = JSON.parse(
  fs.readFileSync(
    path.join(
      root,
      "tests/_fixtures/differential/lint/legacy-instance-apis-9217/template-component-bindings.json",
    ),
    "utf8",
  ),
);
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const packageManifest = path.join(root, "tools/benchmarks/scripts/package.json");
const requireProvider = createRequire(
  process.env.VIZE_LEGACY_API_PROVIDER_MANIFEST ?? packageManifest,
);
const requireParser = createRequire(
  process.env.VIZE_LEGACY_API_SCRIPT_PARSER_MANIFEST ?? packageManifest,
);

type CompilerSfc = typeof import("vue-legacy-instance-oracle/compiler-sfc");
type BindingMetadata = NonNullable<ReturnType<CompilerSfc["compileScript"]>["bindings"]>;
interface CompilerDiagnostic {
  name: string;
  message: string;
  code?: unknown;
  loc?: unknown;
}

function compilerPacket(compiler: CompilerSfc, source: string) {
  const diagnostic = (error: string | CompilerDiagnostic) =>
    typeof error === "string"
      ? error
      : {
          name: error.name,
          message: error.message,
          code: error.code ?? null,
          loc: error.loc ?? null,
        };
  const parsed = compiler.parse(source, { filename: "Component.vue" });
  let script: { bindings: BindingMetadata; [field: string]: unknown } | null = null;
  let scriptError: { name: string; message: string } | null = null;
  try {
    const compiled = compiler.compileScript(parsed.descriptor, {
      id: "component-binding-control",
      inlineTemplate: false,
    });
    script = {
      content: compiled.content,
      bindings: compiled.bindings ?? {},
      imports: compiled.imports ?? {},
      scriptAst: compiled.scriptAst ?? null,
      scriptSetupAst: compiled.scriptSetupAst ?? null,
      map: compiled.map ?? null,
    };
  } catch (error) {
    const failure = error as Error;
    scriptError = { name: failure.name, message: failure.message };
  }
  const compiled = compiler.compileTemplate({
    id: "component-binding-control",
    filename: "Component.vue",
    source: parsed.descriptor.template?.content ?? "",
    compilerOptions: {
      mode: "module",
      prefixIdentifiers: true,
      bindingMetadata: script?.bindings ?? {},
    },
  });
  // This is the JSON observation boundary, preserving the entire selected
  // public fields/ASTs/maps without changing names, ranges or diagnostic order.
  return JSON.parse(
    JSON.stringify({
      parseErrors: parsed.errors.map(diagnostic),
      script,
      scriptError,
      template: {
        code: compiled.code,
        source: compiled.source,
        preamble: compiled.preamble ?? "",
        errors: compiled.errors.map(diagnostic),
        tips: compiled.tips,
        map: compiled.map ?? null,
      },
    }),
  );
}

await test("component-owned reserved spellings retain complete pinned compiler and reference observations", async () => {
  assert.equal(fixture.schema, 1);
  assert.equal(fixture.records.length, 30);
  assert.equal(new Set(fixture.records.map((record: { id: string }) => record.id)).size, 30);
  const scriptParser = requireParser("@typescript-eslint/parser");
  for (const [name, key] of [
    ["eslint", "eslint"],
    ["eslint-plugin-vue", "plugin"],
    ["vue-eslint-parser", "parser"],
  ]) {
    assert.equal(requireProvider(`${name}/package.json`).version, fixture.provider[key]);
  }
  assert.equal(scriptParser.version, fixture.provider.scriptParser);
  const plugin = requireProvider("eslint-plugin-vue");
  const directory = path.dirname(requireProvider.resolve("eslint-plugin-vue/package.json"));
  for (const source of [
    ...Object.values(fixture.provider.ruleSources),
    fixture.provider.utilitySource,
  ]) {
    assert.equal(hash(fs.readFileSync(path.join(directory, source.path))), source.sha256);
  }
  const { compiler } = loadFrozenTemplateCompiler(
    "template-component-bindings.json",
    fixture.compilerProvider,
    "sfc",
  );
  const { Linter } = requireProvider("eslint");
  const linter = new Linter();
  const config = {
    files: ["**/*.vue"],
    languageOptions: {
      parser: requireProvider("vue-eslint-parser"),
      parserOptions: {
        parser: { js: scriptParser, ts: scriptParser, tsx: scriptParser },
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
        extraFileExtensions: [".vue"],
      },
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    plugins: { vue: plugin },
    rules: {
      "vue/no-deprecated-dollar-listeners-api": "error",
      "vue/no-deprecated-dollar-scopedslots-api": "error",
    },
  };
  for (const expected of fixture.records) {
    await test(expected.id, () => {
      assert.equal(hash(expected.source), expected.sourceSha256);
      assert.deepEqual(
        linter.verify(expected.source, config, { filename: "Component.vue" }),
        expected.referenceMessages,
        "whole unfiltered reference packet",
      );
      const actual = compilerPacket(compiler, expected.source);
      assert.deepEqual(actual, expected.compiler, "whole compiler observation packet");
      assert.deepEqual(actual.parseErrors, []);
      assert.equal(actual.scriptError, null);
      assert.deepEqual(actual.template.errors, []);
      assert.equal(
        expected.productScope,
        expected.surface === "$listeners" ? "primary-listeners" : "unrepaired-scopedSlots-research",
      );
      if (expected.ownerExpectation === "setup-owned") {
        assert.match(actual.script.bindings[expected.surface], /^setup-/);
        assert.ok(actual.template.code.includes(`$setup.${expected.surface}`));
        assert.equal(expected.referenceMessages.length, 1, "preserve the reference blind spot");
      } else if (expected.ownerExpectation === "component-context") {
        assert.equal(actual.script.bindings[expected.surface], undefined);
        assert.ok(actual.template.code.includes(`_ctx.${expected.surface}`));
      }
      // Alias/factory research packets deliberately carry no suppression or
      // product-acceptance claim merely because compiler metadata is absent.
    });
  }
});

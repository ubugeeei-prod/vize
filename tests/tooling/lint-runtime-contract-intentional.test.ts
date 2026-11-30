import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import {
  baselineIntentionalReason,
  patinaIntentionalReason,
} from "../../tools/support/fixtures/lint_divergence/records.ts";

function finding(source: string, call: string, ruleId = "vue/prefer-use-template-ref") {
  const index = source.indexOf(call);
  assert(index >= 0);
  const position = (end: number) => {
    const rows = source.slice(0, end).split("\n");
    return { line: rows.length, column: rows.at(-1)!.length + 1 };
  };
  const start = position(index),
    end = position(index + call.length);
  return {
    file: "Comp.vue",
    ruleId,
    severity: "warning",
    ...start,
    endLine: end.line,
    endColumn: end.column,
    message: "Replace 'ref' with 'useTemplateRef'.",
  };
}

test("only the exact unshadowed call of an imported foreign ref factory is disclosed", () => {
  for (const module of ["vue-termui", "@common/utils/vueTools", "./tools"]) {
    for (const [imported, local] of [
      ["ref", "ref"],
      ["shallowRef", "createRef"],
    ]) {
      const specifier = imported === local ? imported : `${imported} as ${local}`;
      const call = `${local}<HTMLElement | null>(null)`;
      const source = `<script setup lang="ts">\nimport { ${specifier} } from '${module}'\nconst root = ${call}\n</script>\n<template><div ref="root" /></template>\n`;
      const at = finding(source, call);
      assert.match(baselineIntentionalReason(at, source) ?? "", /foreign wrapper/u);
      assert.equal(baselineIntentionalReason({ ...at, column: at.column + 1 }, source), null);
      assert.equal(baselineIntentionalReason({ ...at, endColumn: at.endColumn - 1 }, source), null);
      assert.equal(
        baselineIntentionalReason({ ...at, ruleId: "vue/no-ref-as-operand" }, source),
        null,
      );
    }
  }
});

test("Options API setup resolves the same foreign import and refuses local bindings", () => {
  for (const body of [
    "const root = ref(null); return { root }",
    "const reset = () => { const root = ref(null); return root }; return { reset }",
  ]) {
    const source = `<script>\nimport { ref } from './tools'\nexport default { setup() { ${body} } }\n</script>\n<template><div ref="root" /></template>`;
    assert.match(baselineIntentionalReason(finding(source, "ref(null)"), source) ?? "", /foreign/u);
    for (const shadow of [
      "const ref = value => value;",
      "let { ref } = tools;",
      "ref = value => value;",
      "function other(ref) {}",
    ]) {
      const changed = source.replace("setup() {", "setup() { " + shadow);
      assert.equal(baselineIntentionalReason(finding(changed, "ref(null)"), changed), null);
    }
  }
});

test("canonical factories, type-only names, shadows and text keep their normal verdict", () => {
  for (const importText of [
    "import { ref } from 'vue'",
    "import { ref } from '@vue/composition-api'",
    "import { ref } from '@nuxtjs/composition-api'",
    "import { ref } from '#imports'",
    "import type { ref } from './tools'",
    "import { type ref } from './tools'",
    "import { other as ref } from './tools'",
    "const ref = () => null",
  ]) {
    const source = `<script setup>\n${importText}\nconst root = ref(null)\n</script>\n<template><div ref="root" /></template>\n`;
    assert.equal(baselineIntentionalReason(finding(source, "ref(null)"), source), null, importText);
  }
  for (const declaration of [
    "function example(ref) { const root = ref(null) }",
    "const example = (ref) => { const root = ref(null) }",
    "const example = 'ref(null)'",
    "// ref(null)",
  ]) {
    const source = `<script setup>\nimport { ref } from './tools'\n${declaration}\n</script>`;
    assert.equal(
      baselineIntentionalReason(finding(source, "ref(null)"), source),
      null,
      declaration,
    );
  }
});

const vapor = `<script vapor lang="tsx">\ndefineRender(<legend>Component</legend>)\n</script>\n`;

test("the pinned Vue compiler supplies implicit Vapor exports and inferred names", () => {
  const require = createRequire(new URL("../package.json", import.meta.url));
  const compiler = require("@vue/compiler-sfc") as typeof import("@vue/compiler-sfc");
  const fixture = JSON.parse(
    readFileSync(new URL("../_fixtures/tooling/lint-vapor-runtime.json", import.meta.url), "utf8"),
  ) as {
    producer: { version: string; options: { id: string } };
    cases: { filename: string; source: string; sourceSha256: string; compiled: string }[];
  };
  const contract = (code: string) => {
    const ast = compiler.babelParse(code, { sourceType: "module", plugins: ["typescript", "jsx"] });
    const defaults = ast.program.body.filter((item) => item.type === "ExportDefaultDeclaration");
    assert.equal(defaults.length, 1);
    const declaration = defaults[0].declaration;
    const object = declaration.type === "CallExpression" ? declaration.arguments[0] : declaration;
    assert(object?.type === "ObjectExpression");
    const names = object.properties.flatMap((property) =>
      property.type === "ObjectProperty" &&
      property.key.type === "Identifier" &&
      property.key.name === "__name"
        ? [property.value]
        : [],
    );
    assert.equal(names.length, 1);
    const name = names[0];
    assert(name.type === "StringLiteral");
    if (declaration.type === "CallExpression") {
      const callee = declaration.callee;
      assert(callee.type === "Identifier");
      assert(
        ast.program.body.some(
          (item) =>
            item.type === "ImportDeclaration" &&
            item.source.value === "vue" &&
            item.specifiers.some(
              (specifier) =>
                specifier.type === "ImportSpecifier" &&
                specifier.imported.type === "Identifier" &&
                specifier.imported.name === "defineVaporComponent" &&
                specifier.local.name === callee.name,
            ),
        ),
      );
      return { export: "defineVaporComponent", name: name.value };
    }
    assert(
      object.properties.some(
        (property) =>
          property.type === "ObjectProperty" &&
          property.key.type === "Identifier" &&
          property.key.name === "__vapor" &&
          property.value.type === "BooleanLiteral" &&
          property.value.value,
      ),
    );
    return { export: "vapor object", name: name.value };
  };
  assert.equal(compiler.version, fixture.producer.version);
  for (const sample of fixture.cases) {
    assert.equal(createHash("sha256").update(sample.source).digest("hex"), sample.sourceSha256);
    const parsed = compiler.parse(sample.source, { filename: sample.filename });
    assert.deepEqual(parsed.errors, []);
    const actual = contract(
      compiler.compileScript(parsed.descriptor, fixture.producer.options).content,
    );
    assert.deepEqual(actual, contract(sample.compiled));
    assert.equal(actual.name, sample.filename.replace(/\.vue$/u, ""));
  }
});

test("implicit Vapor setup supplies a default export at the reported closing tag", () => {
  const at = {
    ...finding(vapor, "</script>", "vue/require-default-export"),
    message: "Missing default export.",
  };
  assert.match(baselineIntentionalReason(at, vapor) ?? "", /supplies its default/u);
  for (const source of [
    vapor.replace(" vapor", ""),
    vapor.replace(" vapor", " setup"),
    vapor.replace(" vapor", " setup vapor"),
    vapor.replace(" vapor", ' vapor="false"'),
    vapor.replace("defineRender(<legend>Component</legend>)", "const ="),
    "<!-- " + vapor + " -->",
  ]) {
    const reported = { ...finding(source, "</script>", at.ruleId), message: at.message };
    assert.equal(baselineIntentionalReason(reported, source), null, source);
  }
  assert.equal(baselineIntentionalReason({ ...at, column: 2 }, vapor), null);
  assert.equal(baselineIntentionalReason({ ...at, message: "Another error" }, vapor), null);
});

test("the implicit Vapor filename policy requires the exact fallback name and location", () => {
  const at = {
    file: "playground/src/Comp.vue",
    ruleId: "vue/multi-word-component-names",
    severity: "error",
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 1,
    message:
      '[vize:vue/multi-word-component-names] Component name "Comp" should be multi-word to avoid conflicts with HTML elements',
  };
  assert.match(patinaIntentionalReason(at, vapor) ?? "", /implicit Vapor/u);
  assert.match(
    patinaIntentionalReason({ ...at, line: 1n, column: 1n, endLine: 1n, endColumn: 1n }, vapor) ??
      "",
    /implicit Vapor/u,
  );
  for (const change of [{ file: "Other.vue" }, { line: 2 }, { message: "Another error" }])
    assert.equal(patinaIntentionalReason({ ...at, ...change }, vapor), null);
  for (const source of [
    vapor.replace(" vapor", " setup"),
    vapor.replace("defineRender", "defineOptions"),
    '<script>export default { name: "Other" }</script>\n' + vapor,
  ])
    assert.equal(patinaIntentionalReason(at, source), null);
});

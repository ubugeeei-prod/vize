import assert from "node:assert/strict";
import { test } from "node:test";

import { createVNode } from "vue";

import { generateOutput } from "../test/shaped-output.ts";

void test("generateOutput ignores export default text inside template literals", () => {
  const output = generateOutput(
    {
      code: [
        "const message = `",
        "export default fake",
        "`;",
        "export function render() {",
        "  return message;",
        "}",
      ].join("\n"),
      scopeId: "literalexport",
      hasScoped: false,
      styles: [],
    },
    {
      isProduction: true,
      isDev: false,
    },
  );

  assert.match(output, /export default fake/);
  assert.doesNotMatch(output, /const _sfc_main = fake/);
  assert.match(output, /const _sfc_main = \{ render \};/);
  assert.match(output, /export default _sfc_main;/);
});

void test("generateOutput preserves pure annotations on default exports", () => {
  const output = generateOutput(
    {
      code: [
        'import { defineComponent } from "vue";',
        "export default /*#__PURE__*/ defineComponent({ name: 'Annotated' });",
      ].join("\n"),
      scopeId: "annotated",
      hasScoped: false,
      styles: [],
    },
    {
      isProduction: true,
      isDev: false,
    },
  );

  assert.match(output, /const _sfc_main = \/\*#__PURE__\*\/ defineComponent/);
  assert.match(output, /export default _sfc_main;/);
});

void test("generateOutput exposes the SFC filename only in development", () => {
  const filePath = '/src/My "component".vue';
  for (const code of [
    "export default { name: 'Example' };",
    "const _sfc_main = {};\nexport default _sfc_main;",
    "export function render() { return null; }",
  ]) {
    const compiled = { code, scopeId: "filename", hasScoped: false };
    const development = generateOutput(compiled, {
      isProduction: false,
      isDev: true,
      isDevServer: true,
      filePath,
    });
    assert.ok(development.includes(`_sfc_main.__file = ${JSON.stringify(filePath)};`));
    assert.ok(development.indexOf("_sfc_main.__file") < development.indexOf("__hmrId"));

    const withoutHmr = generateOutput(compiled, {
      isProduction: false,
      isDev: false,
      isDevServer: true,
      filePath,
    });
    assert.ok(withoutHmr.includes(`_sfc_main.__file = ${JSON.stringify(filePath)};`));
    assert.doesNotMatch(withoutHmr, /__hmrId/);

    const production = generateOutput(compiled, {
      isProduction: true,
      isDev: false,
      isDevServer: true,
      filePath,
    });
    assert.doesNotMatch(production, /__file/);
    assert.ok(!production.includes(filePath));

    const developmentBuild = generateOutput(compiled, {
      isProduction: false,
      isDev: false,
      isDevServer: false,
      filePath,
    });
    assert.doesNotMatch(developmentBuild, /__file/);
  }
});

void test("Vue reads the development filename from a class component's vnode type", async () => {
  const compiled = {
    code: [
      "class Example {}",
      "Example.__vccOpts = { render() { return null; } };",
      "export default Example;",
    ].join("\n"),
    scopeId: "classfilename",
    hasScoped: false,
  };
  const filePath = "/src/Example.vue";
  for (const isProduction of [false, true]) {
    const code = generateOutput(compiled, {
      isProduction,
      isDev: false,
      isDevServer: true,
      filePath,
    });
    const { default: component } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
    const vnode = createVNode(component);
    const expected = isProduction ? undefined : filePath;
    assert.equal(vnode.type, component.__vccOpts);
    assert.equal(component.__file, expected);
    assert.equal(component.__vccOpts.__file, expected);
  }
});

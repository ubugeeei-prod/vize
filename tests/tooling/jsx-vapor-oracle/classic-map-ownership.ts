/** Execute original classic callbacks against the independent pinned Babel compiler. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import { transformSync, type PluginObj, type NodePath, type types } from "@babel/core";
import babelJsx from "@vue/babel-plugin-jsx";
import { Vue, window, installed } from "./runtime.ts";

type Case = { id: string; construct: boolean; source: string };
type Packet = Case & { code: string; diagnostics: unknown[] };
type Phase = { html: string; events: unknown[][]; warnings: string[] };
const cases: Case[] = JSON.parse(
  fs.readFileSync(
    new URL(
      "../../_fixtures/differential/jsx/classic-map-callback-ownership.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const packets: Packet[] = JSON.parse(fs.readFileSync(0, "utf8"));
const require = createRequire(import.meta.url);
assert.equal(require("@babel/core/package.json").version, "7.29.0");
assert.equal(require("@vue/babel-plugin-jsx/package.json").version, "2.0.1");
assert.equal(installed.vueVersion, "3.6.0-rc.10");
assert.equal(cases.length, 6);
assert.equal(packets.length, cases.length);

// This plugin only links runtime imports and exposes the original declaration.
// It never transforms JSX in candidate output.
function linker(): PluginObj {
  return {
    visitor: {
      ImportDeclaration(path: NodePath<types.ImportDeclaration>) {
        assert.equal(path.node.source.value, "vue");
        const t = require("@babel/core").types as typeof types;
        const properties = path.node.specifiers.map((specifier) => {
          assert.equal(specifier.type, "ImportSpecifier");
          return t.objectProperty(specifier.imported, specifier.local);
        });
        path.replaceWith(
          t.variableDeclaration("const", [
            t.variableDeclarator(t.objectPattern(properties), t.identifier("__Vue")),
          ]),
        );
      },
      ExportNamedDeclaration(path: NodePath<types.ExportNamedDeclaration>) {
        assert.ok(path.node.declaration);
        path.replaceWith(path.node.declaration);
      },
    },
  };
}

async function trace(code: string, construct: boolean) {
  const linked = transformSync(code, { configFile: false, babelrc: false, plugins: [linker] });
  assert.equal(typeof linked?.code, "string");
  const state = Vue.reactive({ items: ["A", "B"] });
  const events: unknown[][] = [];
  const record = (...values: unknown[]) => {
    events.push(values);
    return JSON.stringify(values);
  };
  const App = compileFunction(`"use strict";\n${linked!.code}\nreturn App`, [
    "__Vue",
    "state",
    "record",
  ])(Vue, state, record);
  const warnings: string[] = [];
  const app = Vue.createApp({
    render: () => (construct ? Reflect.construct(App, []) : App.call({ owner: "enclosing" })),
  });
  app.config.warnHandler = (message: string) => {
    warnings.push(message);
  };
  const host = window.document.createElement("div");
  const phases: Phase[] = [];
  const capture = () =>
    phases.push({ html: host.innerHTML, events: events.splice(0), warnings: warnings.splice(0) });
  try {
    app.mount(host as unknown as Parameters<typeof app.mount>[0]);
    capture();
    state.items = ["C", "D", "E"];
    await Vue.nextTick();
    capture();
    state.items = [];
    await Vue.nextTick();
    capture();
  } finally {
    app.unmount();
    capture();
  }
  assert.equal(phases.length, 4);
  return phases;
}

const observations = [];
const firstEvents: Record<string, unknown[][]> = {
  arguments: [
    ["arguments", 3, "A", 0, true],
    ["arguments", 3, "B", 1, true],
  ],
  "strict-this": [
    ["this", true],
    ["this", true],
  ],
  "named-self": [
    ["self", "function", "entry"],
    ["self", "function", "entry"],
  ],
  "new-target": [
    ["target", true],
    ["target", true],
  ],
  "lexical-arrow": [
    ["arrow", 3, true],
    ["arrow", 3, true],
  ],
  "nested-private-self": [
    ["nested-self", "function:entry"],
    ["nested-self", "function:entry"],
  ],
};
for (const [index, fixture] of cases.entries()) {
  const actual = packets[index];
  assert.ok(actual);
  assert.deepEqual({ id: actual.id, construct: actual.construct, source: actual.source }, fixture);
  assert.deepEqual(actual.diagnostics, []);
  const reference = transformSync(fixture.source, {
    configFile: false,
    babelrc: false,
    plugins: [[babelJsx, { optimize: false }]],
  });
  assert.equal(typeof reference?.code, "string");
  const expected = await trace(reference!.code!, fixture.construct);
  assert.deepEqual(
    expected[0]?.events,
    firstEvents[fixture.id],
    "the reference retains module/function ownership",
  );
  const observed = await trace(actual.code, fixture.construct);
  assert.deepEqual(
    observed,
    expected,
    `${fixture.id}: complete initial/update/empty/unmount traces`,
  );
  observations.push({ id: fixture.id, phases: observed });
}
process.stdout.write(
  JSON.stringify({ cases: observations.length, phases: observations.length * 4, observations }),
);

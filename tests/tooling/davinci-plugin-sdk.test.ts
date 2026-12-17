// P4-16 (charter #29): one real custom JS rule through vitrine's napi lane —
// batched L2 visits, static fact demands, deterministic output, per-plugin
// cost in the lint output, content-keyed results. Needs the native build
// (`build:native:test`, which `test:scripts` runs first).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { toolingProgram } from "./support/program-path.ts";

import { corpus, measure } from "./fixtures/davinci-plugin-sdk/bench.mjs";
import { definePlugin, runProxy } from "./fixtures/davinci-plugin-sdk/sdk.mjs";
import team from "./fixtures/davinci-plugin-sdk/team-conventions.mjs";
import { TODO_LIST } from "./fixtures/davinci-plugin-sdk/sources.mjs";
import { applyFixes } from "../../npm/plugin-sdk/fixes.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const native = createRequire(import.meta.url)(path.join(root, "npm/native/index.js"));
const lint = (source: string, plugins: unknown[], options = {}) =>
  native.lintWithPlugins(source, plugins, { filename: "TodoList.vue", ...options });

const EXPECTED = [
  {
    ruleId: "team-conventions/no-index-key",
    plugin: "team-conventions",
    severity: "warning",
    message: "Don't key a v-for by its index `i`; use a stable id such as `cell.id`.",
    start: 110,
    end: 118,
    line: 4,
    column: 42,
    endLine: 4,
    endColumn: 50,
  },
  {
    ruleId: "team-conventions/no-index-key",
    plugin: "team-conventions",
    severity: "warning",
    message: "Don't key a v-for by its index `index`; use a stable id such as `todo.id`.",
    start: 202,
    end: 214,
    line: 8,
    column: 40,
    endLine: 8,
    endColumn: 52,
  },
];

test("the team rule reports exactly the index keys, scope-correctly", () => {
  const out = lint(TODO_LIST, [team]);
  assert.deepEqual(out.diagnostics, EXPECTED);
  assert.equal(TODO_LIST.slice(110, 118), ':key="i"');
  assert.equal(TODO_LIST.slice(202, 214), ':key="index"');
});

test("the rule's output is byte-identical across two runs", () => {
  const [first, second] = [lint(TODO_LIST, [team]), lint(TODO_LIST, [team])];
  assert.equal(JSON.stringify(first.diagnostics), JSON.stringify(second.diagnostics));
  const stable = ({ name, version, contentKey, nodes, batchBytes, reports, cached }) =>
    JSON.stringify({ name, version, contentKey, nodes, batchBytes, reports, cached });
  assert.equal(first.plugins.map(stable).join(), second.plugins.map(stable).join());
});

test("every plugin's time is attributed in the lint output", () => {
  const slow = definePlugin({
    name: "slow-plugin",
    version: "0.0.1",
    visit: ["ui.element"],
    rules: {
      spin() {
        const until = process.hrtime.bigint() + 20_000_000n;
        while (process.hrtime.bigint() < until);
      },
    },
  });
  const out = lint(TODO_LIST, [team, slow]);
  assert.deepEqual(
    out.plugins.map(({ name, nodes, reports, cached }) => ({ name, nodes, reports, cached })),
    [
      { name: "team-conventions", nodes: 10, reports: 2, cached: false },
      // TODO_LIST's table keeps its authored rows: no implied `tbody` element.
      { name: "slow-plugin", nodes: 7, reports: 0, cached: false },
    ],
  );
  const [fast, spin] = out.plugins;
  assert.equal(spin.jsNs >= 20_000_000, true);
  assert.equal(spin.elapsedNs >= spin.jsNs, true);
  assert.equal(fast.elapsedNs > 0 && fast.elapsedNs < spin.elapsedNs, true);
  assert.deepEqual(out.diagnostics, EXPECTED);
});

test("results are content-keyed by the plugin's own version and code", () => {
  const first = lint(TODO_LIST, [team], { cache: true });
  const hit = lint(TODO_LIST, [team], { cache: true });
  assert.equal(first.plugins[0].cached, false);
  assert.deepEqual(
    [hit.plugins[0].cached, hit.plugins[0].contentKey, hit.plugins[0].nodes],
    [true, first.plugins[0].contentKey, 0],
  );
  assert.equal(JSON.stringify(hit.diagnostics), JSON.stringify(first.diagnostics));
  const bumped = definePlugin({ ...team, version: "1.0.1" });
  const edited = definePlugin({ ...team, rules: { "no-index-key"() {} } });
  const keys = [bumped, edited].map((plugin) => lint(TODO_LIST, [plugin], { cache: true }));
  assert.deepEqual(
    keys.map((out) => [
      out.plugins[0].cached,
      out.plugins[0].contentKey === first.plugins[0].contentKey,
    ]),
    [
      [false, false],
      [false, false],
    ],
  );
});

test("plugin results persist across Node processes under the manifest key", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "vize-plugin-cache-"));
  const child = [
    toolingProgram("plugins/compile-with-team-conventions.js"),
    JSON.stringify({
      nativeLibrary: path.join(root, "npm/native/index.js"),
      pluginModule: pathToFileURL(
        path.join(root, "tests/tooling/fixtures/davinci-plugin-sdk/team-conventions.mjs"),
      ).href,
      source: TODO_LIST,
    }),
  ];
  const run = () => {
    const result = spawnSync(process.execPath, [...child, dir], {
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  try {
    const first = run();
    const second = run();
    assert.deepEqual(first.diagnostics, EXPECTED);
    assert.deepEqual(second.diagnostics, EXPECTED);
    assert.deepEqual(
      [first.plugin.cached, second.plugin.cached, first.plugin.contentKey],
      [false, true, second.plugin.contentKey],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("captured plugin configuration invalidates a persisted result across processes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "vize-plugin-config-cache-"));
  const child = [
    toolingProgram("plugins/compile-with-plugin-configuration.js"),
    JSON.stringify({
      nativeLibrary: path.join(root, "npm/native/index.js"),
      sdkModule: pathToFileURL(path.join(root, "tests/tooling/fixtures/davinci-plugin-sdk/sdk.mjs"))
        .href,
      source: TODO_LIST,
    }),
  ];
  const run = (threshold: string) => {
    const result = spawnSync(process.execPath, [...child, dir, threshold], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  try {
    const first = run("one");
    const changed = run("two");
    const hit = run("two");
    assert.equal(first.fingerprint, changed.fingerprint);
    assert.notEqual(first.key, changed.key);
    assert.deepEqual(
      [first.cached, changed.cached, hit.cached, changed.key, hit.key],
      [false, false, true, hit.key, changed.key],
    );
    assert.deepEqual([first.messages, changed.messages, hit.messages], [["one"], ["two"], ["two"]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cache opt-in refuses missing or duplicate ambient declarations", () => {
  const plugin = {
    name: "ambient-rule",
    version: "1",
    fingerprint: "same-code",
    visit: ["ui.element"],
    demands: [],
    run: () => "[]",
  };
  assert.throws(() => lint(TODO_LIST, [plugin], { cache: true }), {
    message: "ambient-rule: invalid cacheInputs (declare cacheInputs, even when it is empty)",
  });
  assert.throws(
    () =>
      lint(
        TODO_LIST,
        [
          {
            ...plugin,
            cacheInputs: [
              { name: "config", value: "one" },
              { name: "config", value: "two" },
            ],
          },
        ],
        { cache: true },
      ),
    { message: "ambient-rule: invalid cacheInputs (input name `config` is duplicated)" },
  );
});

test("declared demands independently invalidate plugin results", () => {
  const plugin = {
    name: "static-rule",
    version: "1.0.0",
    fingerprint: "same-code",
    visit: ["ui.element"],
    demands: [],
    cacheInputs: [],
    run: () => "[]",
  };
  const first = lint(TODO_LIST, [plugin], { cache: true });
  const second = lint(TODO_LIST, [{ ...plugin, demands: ["templateScopes"] }], {
    cache: true,
  });
  assert.deepEqual([first.plugins[0].cached, second.plugins[0].cached], [false, false]);
  assert.notEqual(first.plugins[0].contentKey, second.plugins[0].contentKey);
});

test("demands are static: unknown groups refuse, undeclared reads throw", () => {
  const unknown = definePlugin({ ...team, demands: ["future-facts"] });
  assert.throws(() => lint(TODO_LIST, [unknown]), {
    message:
      "team-conventions: fact group `future-facts` is not available to JS plugins (available: templateScopes, bindings, undefined-refs, component-usages, reactivity, provide-inject, race-conditions, unused-bindings, component-signature, prop-types, emit-types, slot-types, reactivity-classes, component-references, binding-initializers, interpolation-parts)",
  });
  const undeclared = definePlugin({ ...team, demands: [] });
  assert.throws(() => lint(TODO_LIST, [undeclared]), {
    message:
      "team-conventions/no-index-key: fact group `templateScopes` was not declared in demands",
  });
});

test("the measured proxy arm reads the same document to the same reports", () => {
  const handle = native.openPluginDocument(TODO_LIST, "TodoList.vue");
  const batch = JSON.parse(team.run(JSON.stringify(batchOf(handle))));
  assert.deepEqual(runProxy(team, handle), batch);
  assert.deepEqual(
    batch.map((report: { node: number }) => report.node),
    [6, 11],
  );
});

test("every measured arm (batch, proxy, sync, worker) agrees on real files", async () => {
  const files = corpus().slice(0, 12);
  for (const module of ["team-conventions.mjs", "design-system.mjs", "i18n.mjs"]) {
    const { arms } = await measure(files, 1, module);
    assert.deepEqual(arms.proxy, arms.sync, module);
    assert.deepEqual(arms.worker, arms.sync, module);
    const counts = arms.sync.map((nodes: string) => (nodes === "" ? 0 : nodes.split(",").length));
    assert.deepEqual(arms.batch, counts, module);
  }
});

// The batch the host would send, rebuilt from the proxy handle (so both
// arms are fed one document).
function batchOf(handle) {
  const nodes = [];
  const parents = [];
  const facts = [];
  for (let id = 0; id < handle.count(); id += 1) {
    parents.push(handle.parent(id));
    const kind = handle.kind(id);
    if (kind === "ui.for" || kind === "ui.bind") {
      const aliasValue = handle.field(id, "alias.value");
      const alias = aliasValue === null ? undefined : { value: aliasValue };
      nodes.push({
        id,
        kind,
        name: handle.field(id, "name"),
        value: handle.field(id, "value"),
        alias,
      });
    }
    const scope = handle.scope(id);
    if (scope) facts.push([id, scope]);
  }
  return { schema: 1, parents, nodes, facts: { templateScopes: facts } };
}

await test("a real SDK rule joins model bindings to native lexical initializer facts", () => {
  const source = readFileSync(
    new URL(
      "../_fixtures/differential/linter/plugin-binding-initializers-14657/QueryTabs.vue.txt",
      import.meta.url,
    ),
    "utf8",
  );
  let initializers: unknown;
  const plugin = definePlugin({
    name: "url-tabs",
    version: "1",
    visit: ["ui.bind"],
    demands: ["bindings", "binding-initializers"],
    cacheInputs: [],
    rules: {
      "no-query-ref-model"(ctx) {
        initializers = [...ctx.facts("binding-initializers")];
        for (const node of ctx.nodes) {
          if (
            node.name === "model-value" &&
            ctx.facts("binding-initializers").get(node.value ?? "")?.callee === "useQueryRef"
          )
            ctx.report(node, "URL-backed tab state requires links.");
        }
      },
    },
  });
  const output = native.lintWithPlugins(source, [plugin], { filename: "QueryTabs.vue" });
  assert.deepEqual(initializers, [
    ["count", { callee: "ref", span: [70, 76] }],
    ["tab", { callee: "useQueryRef", span: [37, 55] }],
  ]);
  assert.deepEqual(output.diagnostics, [
    {
      ruleId: "url-tabs/no-query-ref-model",
      plugin: "url-tabs",
      severity: "warning",
      message: "URL-backed tab state requires links.",
      start: 104,
      end: 122,
      line: 5,
      column: 18,
      endLine: 5,
      endColumn: 36,
    },
  ]);
});

test("static attribute reports keep exact native ranges, fixes and cached diagnostics", () => {
  const source = readFileSync(
    new URL(
      "../_fixtures/differential/linter/plugin-static-attribute-14658/Alert.vue.txt",
      import.meta.url,
    ),
    "utf8",
  );
  const rule = definePlugin({
    name: "attribute-team",
    version: "1",
    visit: ["ui.component"],
    demands: [],
    cacheInputs: [],
    rules: {
      remove(ctx) {
        for (const node of ctx.nodes)
          if (node.name === "Alert")
            ctx.report(node, "Remove variant.", { attribute: "variant", fix: 'variant="solid"' });
      },
    },
  });
  const output = lint(source, [rule], { cache: true, validateDeterminism: true });
  assert.deepEqual(output.diagnostics, [
    {
      ruleId: "attribute-team/remove",
      plugin: "attribute-team",
      severity: "warning",
      message: "Remove variant.",
      start: 44,
      end: 60,
      line: 2,
      column: 29,
      endLine: 2,
      endColumn: 45,
    },
  ]);
  assert.deepEqual(output.fixes, [
    {
      ruleId: "attribute-team/remove",
      plugin: "attribute-team",
      start: 44,
      end: 60,
      text: 'variant="solid"',
    },
  ]);
  assert.equal(
    applyFixes(source, output.fixes),
    '<!-- head -->\n<template><Alert title="🙂" variant="solid" disabled :tone="tone" /></template>\n',
  );
  const hit = lint(source, [rule], { cache: true, validateDeterminism: true });
  assert.equal(hit.plugins[0].cached, true);
  assert.deepEqual(hit.diagnostics, output.diagnostics);
  assert.deepEqual(hit.fixes, output.fixes);
});

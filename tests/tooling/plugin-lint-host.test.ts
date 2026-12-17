// The JS half of the plugin lint host (#13074): every job arrives in one
// request; v2 rules see immutable records through a host-owned context and v1
// plugins keep their exact string packets.
import assert from "node:assert/strict";
import { test } from "node:test";

import { runPluginLintJobs } from "../../crates/vize_carton/src/config/loader/plugin-lint.js";
import { resolvePluginPlan } from "../../crates/vize_carton/src/config/loader/plugin-plan.js";
import { definePlugin } from "../../npm/plugin-sdk/index.js";
import {
  defineFragment,
  defineRule,
  defineVizePlugin,
  facts,
  records,
  type LintRule,
} from "../../npm/plugin-sdk/v2.js";

const batch = JSON.stringify({
  schema: 1,
  plugin: "@acme/design",
  file: "Button.vue",
  parents: [-1, 0, 1, 1],
  nodes: [
    { id: 0, kind: "ui.element", name: "div", attrs: [] },
    { id: 1, kind: "ui.element", name: "button", parent: 0, attrs: [["type", "button"]] },
    { id: 2, kind: "ui.bind", name: "color", value: "'red'", parent: 1 },
    {
      id: 3,
      kind: "ui.interpolation",
      value: "{{ t('a') }} {{ t('b') }}",
      parent: 1,
      parts: [
        { dynamic: true, value: "t('a')" },
        { dynamic: false, value: " " },
        { dynamic: true, value: "t('b')" },
      ],
    },
  ],
  facts: { templateScopes: [[0, []]] },
});

function plan(rule: LintRule<any, any, any, any, any>, options?: object) {
  const design = defineVizePlugin<{ token: string }>({
    apiVersion: 2,
    stability: "experimental",
    name: "@acme/design",
    version: "1.0.0",
    setup(api) {
      api.lint.rule(rule, options);
    },
  });
  return resolvePluginPlan([design({ token: "$brand" })], { runtime: "node" });
}

const request = (
  resolved: { digest: string },
  capability = "lint.rule",
  key = "@acme/design/no-raw-color",
  plugin = "@acme/design",
) => ({
  digest: resolved.digest,
  jobs: [{ plugin, capability, key, documents: [{ file: "Button.vue", batch }] }],
});

const reportsOf = (resolved: ReturnType<typeof plan>) =>
  runPluginLintJobs(resolved, request(resolved)).jobs[0].documents[0].reports;

test("a v2 rule dispatches typed records to its handlers once per document", () => {
  const seen: string[] = [];
  const rule = defineRule({
    id: "no-raw-color",
    fixable: "safe",
    messages: { raw: "Use {token} instead of {value}." },
    options: { token: "$default" },
    facts: { scopes: facts.templateScopes },
    visit: {
      ui: {
        element(node, ctx) {
          seen.push(`element ${node.name}`);
          assert.equal(ctx.file, "Button.vue");
        },
        bind(node, ctx) {
          seen.push(`bind ${node.name}`);
          assert.deepEqual([...ctx.facts.scopes.keys()], [0]);
          assert.deepEqual(
            [...ctx.ancestors(node, records.ui.element)].map((element) => element.name),
            ["button", "div"],
          );
          assert.throws(() => {
            (node as { value?: string }).value = "x";
          }, TypeError);
          ctx.report({
            node,
            messageId: "raw",
            data: { token: ctx.options.token, value: node.value! },
            fix: ctx.options.token,
          });
        },
      },
    },
  });
  const resolved = plan(rule, { token: "$brand" });
  const response = runPluginLintJobs(resolved, request(resolved));
  assert.deepEqual(seen, ["element div", "element button", "bind color"]);
  assert.equal(response.digest, resolved.digest);
  const [job] = response.jobs;
  assert.equal(job.capability, "lint.rule");
  assert.equal(typeof job.jsNs, "number");
  assert.deepEqual(job.documents, [
    {
      file: "Button.vue",
      reports: [
        { data: { token: "$brand", value: "'red'" }, fix: "$brand", messageId: "raw", node: 2 },
      ],
    },
  ]);
  const capability = resolved.plan.plugins[0].capabilities[0];
  assert.deepEqual(capability.data.visit, ["ui.bind", "ui.element"]);
  assert.deepEqual(capability.data.demands, ["templateScopes"]);
  assert.deepEqual(capability.data.options, { token: "$brand" });
});

test("parts, attributes, ranges, edits and severities become host targets", () => {
  const rule = defineRule({
    id: "no-raw-color",
    fixable: "unsafe",
    messages: { key: "Key {key}.", plain: "Plain." },
    visit: {
      ui: {
        interpolation(node, ctx) {
          const [first, , last] = node.parts;
          ctx.report({ node: last!, messageId: "key", data: { key: last!.value } });
          ctx.report({ node: first!, range: [2, 5], messageId: "plain", severity: "warn" });
        },
        element(node, ctx) {
          if (node.name !== "button") return;
          ctx.report({
            node,
            attribute: "type",
            messageId: "plain",
            fix: [
              { node, attribute: "type", text: "" },
              { node, text: "<button />" },
            ],
          });
        },
      },
    },
  });
  assert.deepEqual(reportsOf(plan(rule)), [
    {
      edits: [
        { attribute: "type", node: 1, text: "" },
        { node: 1, text: "<button />" },
      ],
      messageId: "plain",
      attribute: "type",
      node: 1,
    },
    { data: { key: "t('b')" }, messageId: "key", node: 3, part: 2 },
    { messageId: "plain", node: 3, part: 0, range: [2, 5], severity: "warn" },
  ]);
});

test("enter, exit, skip and stop control the walk", () => {
  const log: string[] = [];
  const walk = (stopAt?: string) =>
    defineRule({
      id: "no-raw-color",
      messages: { m: "m" },
      visit: {
        ui: {
          element: {
            enter(node, ctx) {
              log.push(`enter ${node.name}`);
              if (node.name === stopAt) ctx.stop();
              if (node.name === "button") ctx.skip();
            },
            exit(node) {
              log.push(`exit ${node.name}`);
            },
          },
          bind(node) {
            log.push(`bind ${node.name}`);
          },
          interpolation: true,
        },
      },
      run(ctx) {
        log.push(`run ${ctx.nodes.length}`);
      },
    });
  reportsOf(plan(walk()));
  assert.deepEqual(log, ["enter div", "enter button", "exit button", "exit div", "run 4"]);
  log.length = 0;
  reportsOf(plan(walk("div")));
  assert.deepEqual(log, ["enter div", "run 4"]);
});

test("fragments compose messages, facts, options and handlers", () => {
  const log: string[] = [];
  const shared = defineFragment({
    messages: { raw: "raw {value}" },
    facts: { scopes: facts.templateScopes },
    options: { strict: true },
    visit: {
      ui: {
        bind(node, ctx) {
          log.push(`fragment ${node.name} ${ctx.facts.scopes.size}`);
          ctx.report({ node, messageId: "raw", data: { value: node.value! } });
        },
      },
    },
  });
  const rule = defineRule({
    id: "no-raw-color",
    messages: { other: "other" },
    use: [shared],
    visit: {
      ui: {
        bind(node, ctx) {
          log.push(`own ${node.name} ${ctx.options.strict}`);
          ctx.report({ node, messageId: "other" });
        },
      },
    },
  });
  assert.deepEqual(reportsOf(plan(rule)), [
    { data: { value: "'red'" }, messageId: "raw", node: 2 },
    { messageId: "other", node: 2 },
  ]);
  assert.deepEqual(log, ["fragment color 1", "own color true"]);
});

test("plain JavaScript misuse fails closed at definition or report", () => {
  const define = (definition: object) => () => defineRule(definition as never);
  const visit = { ui: { bind() {} } };
  assert.throws(define({ id: "Bad", messages: { m: "m" }, visit }), /id must be kebab-case/);
  assert.throws(define({ id: "a", messages: {}, visit }), /at least one message id/);
  assert.throws(define({ id: "a", messages: { m: "m" }, visit: {} }), /must select a record kind/);
  assert.throws(
    define({ id: "a", messages: { m: "m" }, visit: { ui: { bnd() {} } } }),
    /unknown visitor key `ui.bnd`/,
  );
  assert.throws(
    define({ id: "a", messages: { m: "m" }, visit: { html: {} } }),
    /unknown visitor namespace `html`/,
  );
  assert.throws(
    define({ id: "a", messages: { m: "m" }, facts: { x: "bindings" }, visit }),
    /must be a fact token/,
  );
  assert.throws(define({ id: "a", messages: { m: "m" }, visit, kinds: [] }), /unknown field/);
  const optioned = defineRule({ id: "a", messages: { m: "m" }, options: { max: 1 }, visit });
  assert.throws(() => plan(optioned, { mx: 2 }), /`mx` is not one of the rule's options/);
  assert.throws(() => plan(optioned, { max: "2" }), /`max` must be a number like its default/);
  const reporting = (report: (ctx: never, node: never) => void, options = {}) =>
    plan(
      defineRule({
        id: "no-raw-color",
        messages: { raw: "Use {token}.", plain: "plain" },
        ...options,
        visit: { ui: { bind: (node, ctx) => report(ctx as never, node as never) } },
      }),
    );
  const cases: [(ctx: any, node: any) => void, RegExp, object?][] = [
    [
      (ctx, node) => ctx.report({ node: { ...node }, messageId: "plain" }),
      /a report needs a visited node/,
    ],
    [(ctx, node) => ctx.report({ node, messageId: "other" }), /undeclared message id `other`/],
    [(ctx, node) => ctx.report({ node, messageId: "raw" }), /needs data `token`/],
    [
      (ctx, node) => ctx.report({ node, messageId: "raw", data: { token: {} } }),
      /report data values/,
    ],
    [(ctx, node) => ctx.report({ node, messageId: "plain", fix: "x" }), /fixes need fixable/],
    [(ctx, node) => ctx.report({ node, messageId: "plain", severity: "error" }), /only lower/],
    [(ctx, node) => ctx.report({ node, messageId: "plain", range: [0, 99] }), /range must be/],
    [(ctx, node) => ctx.report({ node, attribute: "x", messageId: "plain" }), /static attribute/],
    [(ctx, node) => void ctx.ancestors(node, records.ui.for), /need that kind selected/],
    [
      (ctx) => ctx.report({ node: { dynamic: true, value: "x" }, messageId: "plain" }),
      /part of no visited record/,
    ],
    [
      () => {
        throw new Error("boom");
      },
      /\[plugin\/rule-failed\] @acme\/design @acme\/design\/no-raw-color: Button\.vue: boom/,
    ],
    [() => 1, /handlers return nothing/],
    [() => Promise.resolve(), /handlers return nothing/],
  ];
  for (const [report, message, options] of cases) {
    const resolved = reporting(report, options);
    assert.throws(() => runPluginLintJobs(resolved, request(resolved)), message);
  }
});

test("stale or unknown jobs are refused before any callback", () => {
  let runs = 0;
  const resolved = plan(
    defineRule({
      id: "no-raw-color",
      messages: { m: "m" },
      visit: { ui: { bind: () => void runs++ } },
    }),
  );
  assert.throws(
    () => runPluginLintJobs(resolved, { ...request(resolved), digest: "0".repeat(64) }),
    /\[plugin\/plan-stale\]/,
  );
  assert.throws(
    () => runPluginLintJobs(undefined as never, request(resolved)),
    /no longer lists plugins/,
  );
  assert.throws(
    () => runPluginLintJobs(resolved, request(resolved, "sfc.custom-block")),
    /is not a lint capability of the resolved plan/,
  );
  assert.equal(runs, 0);
});

test("v1 plugins keep their exact string packets through the adapter", () => {
  const received: string[] = [];
  const v1 = definePlugin({
    name: "team-conventions",
    version: "1.0.0",
    visit: ["ui.bind"],
    demands: [],
    cacheInputs: [],
    rules: {
      check(ctx) {
        for (const node of ctx.nodes) ctx.report(node, `bind ${node.name}`);
      },
    },
  });
  const original = Reflect.get(v1, "run") as (json: string) => string;
  const spied = { ...v1, run: (json: string) => (received.push(json), original(json)) };
  const resolved = resolvePluginPlan([spied], { runtime: "node" });
  const response = runPluginLintJobs(
    resolved,
    request(resolved, "lint.plugin-v1", "team-conventions", "team-conventions"),
  );
  assert.deepEqual(received, [batch]);
  assert.equal(response.jobs[0].documents[0].reports, original(batch));
});

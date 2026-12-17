import assert from "node:assert/strict";
import { test } from "node:test";
import { definePlugin, runBatch, type VisitBatch } from "../../npm/plugin-sdk/index.js";
import { defineRule, defineVizePlugin } from "../../npm/plugin-sdk/v2.js";
import { resolvePluginPlan } from "../../crates/vize_carton/src/config/loader/plugin-plan.js";
import { runPluginLintJobs } from "../../crates/vize_carton/src/config/loader/plugin-lint.js";

const batch: VisitBatch = {
  schema: 1,
  file: "Alert.vue",
  parents: [-1],
  facts: {},
  nodes: [
    {
      id: 0,
      kind: "ui.component",
      name: "Alert",
      attrs: [
        ["title", "t"],
        ["variant", "subtle"],
        ["disabled", null],
      ],
    },
  ],
};

test("v1 names a static attribute and retains legacy node fixes", () => {
  const plugin = definePlugin({
    name: "team",
    version: "1",
    rules: {
      remove(ctx) {
        ctx.report(ctx.nodes[0]!, "Remove variant.", { attribute: "variant", fix: "" });
        ctx.report(ctx.nodes[0]!, "Legacy whole element.", "<Alert/>");
      },
    },
  });
  assert.deepEqual(runBatch(plugin, batch), [
    { rule: "remove", node: 0, message: "Remove variant.", attribute: "variant", fix: "" },
    { rule: "remove", node: 0, message: "Legacy whole element.", fix: "<Alert/>" },
  ]);
});

test("v1 rejects missing attributes even on a forged record with a visited id", () => {
  const plugin = definePlugin({
    name: "team",
    version: "1",
    rules: {
      remove(ctx) {
        ctx.report({ ...ctx.nodes[0]!, attrs: [["tone", "invented"]] }, "x", { attribute: "tone" });
      },
    },
  });
  assert.throws(() => runBatch(plugin, batch), {
    name: "TypeError",
    message: "team/remove: attribute must name a static attribute of the reported node",
  });
});

function v2(attribute: string) {
  const team = defineVizePlugin({
    apiVersion: 2,
    stability: "experimental",
    name: "team",
    version: "1",
    setup(api) {
      api.lint.rule(
        defineRule({
          id: "remove",
          messages: { remove: "Remove variant." },
          fixable: "safe",
          visit: {
            ui: {
              component(node, ctx) {
                ctx.report({ node, attribute, messageId: "remove", fix: "" });
              },
            },
          },
        }),
      );
    },
  });
  const plan = resolvePluginPlan([team()], { runtime: "node" });
  return () =>
    runPluginLintJobs(plan, {
      digest: plan.digest,
      jobs: [
        {
          plugin: "team",
          capability: "lint.rule",
          key: "team/remove",
          documents: [{ file: "Alert.vue", batch: JSON.stringify(batch) }],
        },
      ],
    });
}

test("v2 preserves an attribute selector in its host-owned report packet", () => {
  const result = v2("variant")();
  assert.deepEqual(result.jobs[0]!.documents, [
    {
      file: "Alert.vue",
      reports: [{ node: 0, attribute: "variant", messageId: "remove", fix: "" }],
    },
  ]);
  assert.throws(v2("tone"), { code: "report-invalid" });
});

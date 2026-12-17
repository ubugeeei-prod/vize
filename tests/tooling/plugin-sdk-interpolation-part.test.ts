import assert from "node:assert/strict";
import { test } from "node:test";
import type { VisitBatch } from "../../npm/plugin-sdk/index.js";
import { defineVizePlugin } from "../../npm/plugin-sdk/v2.js";
import { resolvePluginPlan } from "../../crates/vize_carton/src/config/loader/plugin-plan.js";
import { runPluginLintJobs } from "../../crates/vize_carton/src/config/loader/plugin-lint.js";

const batch: VisitBatch = {
  schema: 1,
  file: "Probe.vue",
  parents: [-1, 0, -1],
  facts: {
    "interpolation-parts": [
      [
        1,
        [
          { value: "t('known')", dynamic: true, start: 9, end: 19 },
          { value: " ", dynamic: false, start: 22, end: 23 },
          { value: "t('blockKnown')", dynamic: true, start: 26, end: 41 },
        ],
      ],
    ],
  },
  nodes: [
    { id: 1, kind: "ui.interpolation", value: "{{ t('known') }} {{ t('blockKnown') }}" },
    { id: 2, kind: "ui.bind", name: "title", value: "t('x')" },
  ],
};

function run(report: (nodes: readonly { kind: string }[]) => Record<string, unknown>) {
  const i18n = defineVizePlugin({
    apiVersion: 2,
    stability: "experimental",
    name: "i18n",
    version: "1",
    setup(api) {
      api.lint.rule({
        id: "no-missing-keys",
        meta: { messages: { missing: "Missing {key}." }, fixable: "safe" },
        visit: ["ui.interpolation", "ui.bind"],
        demands: ["interpolation-parts"],
        run(ctx) {
          ctx.report({ ...report(ctx.nodes), messageId: "missing", data: { key: "k" } } as never);
        },
      });
    },
  });
  const plan = resolvePluginPlan([i18n()], { runtime: "node" });
  return () =>
    runPluginLintJobs(plan, {
      digest: plan.digest,
      jobs: [
        {
          plugin: "i18n",
          capability: "lint.rule",
          key: "i18n/no-missing-keys",
          documents: [{ file: "Probe.vue", batch: JSON.stringify(batch) }],
        },
      ],
    });
}

test("v2 reads interpolation parts and forwards a part selector to the host", () => {
  const result = run((nodes) => ({ node: nodes[0], part: 2, fix: "t('other')" }))();
  assert.deepEqual(result.jobs[0]!.documents, [
    {
      file: "Probe.vue",
      reports: [
        { data: { key: "k" }, fix: "t('other')", messageId: "missing", node: 1, part: 2 },
      ],
    },
  ]);
});

test("v2 refuses part selectors that cannot name an interpolation part", () => {
  for (const invalid of [
    (nodes: readonly { kind: string }[]) => ({ node: nodes[1], part: 0 }),
    (nodes: readonly { kind: string }[]) => ({ node: nodes[0], part: -1 }),
    (nodes: readonly { kind: string }[]) => ({ node: nodes[0], part: 1.5 }),
    (nodes: readonly { kind: string }[]) => ({ node: nodes[0], part: "1" }),
    (nodes: readonly { kind: string }[]) => ({ node: nodes[0], part: 0, attribute: "x" }),
  ]) {
    assert.throws(run(invalid), { code: "report-invalid" });
  }
});

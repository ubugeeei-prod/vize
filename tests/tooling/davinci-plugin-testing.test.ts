// `@vizejs/plugin-sdk/testing` runs rules through the native lint pipeline:
// records, planning, the host lint runtime and authored-span mapping.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  formatResults,
  lintRule,
  record,
  runRecords,
  testRule,
} from "../../linter/plugin-sdk/testing.js";
import { defineRule, facts, records } from "../../linter/plugin-sdk/v2.js";

const fixture = new URL(
  "../_fixtures/differential/linter/plugin-interpolation-14869/",
  import.meta.url,
);
const probe = readFileSync(new URL("Probe.vue.txt", fixture), "utf8");
const keys = Object.keys(JSON.parse(readFileSync(new URL("locales/en.json.txt", fixture), "utf8")));

const keyOf = (expression: string) => /^\$?t\(\s*(['"])([^'"]+)\1\s*[,)]/.exec(expression)?.[2];

const noMissingKeys = defineRule({
  id: "no-missing-keys",
  defaultLevel: "error",
  fixable: "unsafe",
  messages: { missing: "'{key}' does not exist in localization messages." },
  options: { keys: [] as readonly string[], fallback: "" },
  visit: {
    ui: {
      interpolation(node, ctx) {
        for (const part of node.parts) {
          const key = part.dynamic ? keyOf(part.value) : undefined;
          if (key && !ctx.options.keys.includes(key))
            ctx.report({
              node: part,
              messageId: "missing",
              data: { key },
              ...(ctx.options.fallback ? { fix: `t('${ctx.options.fallback}')` } : {}),
            });
        }
      },
      bind(node, ctx) {
        const key = node.value && keyOf(node.value);
        if (key && !ctx.options.keys.includes(key))
          ctx.report({ node, range: [0, node.value!.length], messageId: "missing", data: { key } });
      },
    },
    vue: {
      directive(node, ctx) {
        const key = node.name === "t" ? /^'([^']+)'$/.exec(node.value ?? "")?.[1] : undefined;
        if (key && !ctx.options.keys.includes(key))
          ctx.report({ node, messageId: "missing", data: { key } });
      },
    },
  },
});

for (const { name, run } of testRule(noMissingKeys, {
  options: { keys },
  valid: [
    "<template><p>{{ t('known') }}</p></template>",
    {
      name: "keys come from options",
      code: "<template>{{ t('x') }}</template>",
      options: { keys: ["x"] },
    },
  ],
  invalid: [
    {
      name: "the issue reproduction reports each call",
      code: probe
        .replace("{{ t('template.missing') }}", "{{ «t('template.missing')» }}")
        .replace(`:title="t('attribute.missing')"`, `:title="«t('attribute.missing')»"`)
        .replace(`v-t="'directive.missing'"`, `«v-t="'directive.missing'"»`)
        .replace("{{ t('blockKnown') }}", "{{ «t('blockKnown')» }}"),
      errors: [
        { messageId: "missing", data: { key: "template.missing" } },
        { messageId: "missing", data: { key: "attribute.missing" } },
        { messageId: "missing", data: { key: "directive.missing" } },
        { messageId: "missing", data: { key: "blockKnown" }, severity: "error" },
      ],
    },
    {
      name: "a fix replaces only its call in a shared run",
      code: "<template><p>{{ t('known') }} {{ «t('gone')» }}</p></template>",
      options: { keys, fallback: "known" },
      errors: [{ messageId: "missing", data: { key: "gone" } }],
      output: "<template><p>{{ t('known') }} {{ t('known') }}</p></template>",
    },
  ],
  refused: [
    {
      name: "the host refuses templates plugin records cannot represent",
      code: '<template lang="pug">p hi</template>',
      refuses: /inline HTML template|cannot represent/,
    },
  ],
}))
  test(name, run);

test("lintRule batches documents and reports exact positions", async () => {
  const results = await lintRule(
    noMissingKeys,
    [{ code: probe, filename: "Probe.vue" }, { code: "<template>{{ t('a') }}</template>" }],
    { options: { keys } },
  );
  assert.deepEqual(
    results.map((result) => result.filename),
    ["Probe.vue", "Test.vue"],
  );
  assert.equal(
    formatResults(results),
    [
      "Probe.vue:10:9-10:30 error test/no-missing-keys: 'template.missing' does not exist in localization messages.",
      "Probe.vue:11:14-11:36 error test/no-missing-keys: 'attribute.missing' does not exist in localization messages.",
      "Probe.vue:12:6-12:31 error test/no-missing-keys: 'directive.missing' does not exist in localization messages.",
      "Probe.vue:13:26-13:41 error test/no-missing-keys: 'blockKnown' does not exist in localization messages.",
      "Test.vue:1:14-1:20 error test/no-missing-keys: 'a' does not exist in localization messages.",
    ].join("\n"),
  );
});

test("invalid reports from a rule are refused by the host", async () => {
  const forged = defineRule({
    id: "forged",
    messages: { m: "m" },
    visit: {
      ui: {
        element: (node, ctx) => ctx.report({ node, attribute: "missing" as never, messageId: "m" }),
      },
    },
  });
  await assert.rejects(
    lintRule(forged, [{ code: "<template><p /></template>" }]),
    /report-invalid/,
  );
});

test("runRecords runs handlers on built records without lowering a template", async () => {
  const reports = await runRecords(
    noMissingKeys,
    [
      record(
        records.ui.element,
        { name: "p", attrs: [] },
        record(records.ui.bind, { name: "title", value: "t('x')" }),
        record(records.ui.interpolation, {
          value: "{{ t('y') }} {{ t('known') }}",
          parts: [
            { dynamic: true, value: "t('y')" },
            { dynamic: false, value: " " },
            { dynamic: true, value: "t('known')" },
          ],
        }),
      ),
    ],
    { options: { keys } },
  );
  assert.deepEqual(reports, [
    {
      messageId: "missing",
      data: { key: "x" },
      node: { id: 1, parent: 0, kind: "ui.bind", name: "title", value: "t('x')" },
      range: [0, 6],
    },
    { messageId: "missing", data: { key: "y" }, node: { dynamic: true, value: "t('y')" } },
  ]);
  const scoped = defineRule({
    id: "scoped",
    messages: { scope: "{names}" },
    facts: { scopes: facts.templateScopes },
    visit: {
      ui: {
        for(node, ctx) {
          const names = ctx.facts.scopes.get(node.id)?.map((entry) => entry.name) ?? [];
          ctx.report({ node, messageId: "scope", data: { names: names.join(",") } });
        },
      },
    },
  });
  const loop = record(records.ui.for, {
    value: "rows",
    alias: { value: "row", key: "i", index: null },
  });
  assert.deepEqual(
    (
      await runRecords(scoped, [loop], {
        facts: {
          scopes: new Map([
            [
              0,
              [
                { name: "row", position: "value" as const },
                { name: "i", position: "key" as const },
              ],
            ],
          ]),
        },
      })
    ).map((report) => report.data),
    [{ names: "row,i" }],
  );
});

test("v2 projects nested script calls and custom block ranges without a template", async () => {
  const rule = defineRule({
    id: "project",
    messages: { seen: "{value}" },
    visit: {
      script: {
        call(node, ctx) {
          if (node.name !== "t" || !node.firstStringArgument) return;
          const [parent] = ctx.ancestors(node, records.script.call);
          ctx.report({
            node,
            messageId: "seen",
            data: { value: [parent?.name ?? "-", node.firstStringArgument].join("/") },
          });
        },
      },
      sfc: {
        customBlock(node, ctx) {
          const attrs = Object.fromEntries(node.attributes);
          if (node.name !== "i18n" || attrs.lang !== "json" || "src" in attrs) return;
          const start = node.value.indexOf("key");
          ctx.report({
            node,
            range: [start, start + 3],
            messageId: "seen",
            data: { value: attrs.locale ?? "" },
          });
        },
      },
    },
  });
  const code = [
    '<script lang="ts">const a = t("a")</script>',
    '<script setup lang="ts">',
    'const text = "t(ignored)" // t("comment")',
    'const b: string = wrap(t("b\\u002ec"))',
    "const c = t(dynamic)",
    "</script>",
    '<i18n locale="en" lang="json">{"😀":"key"}</i18n>',
    '<i18n src="./other.json" lang="json"></i18n>',
  ].join("\r\n");
  const expected = formatResults(await lintRule(rule, [{ code }]));
  assert.equal(
    expected,
    [
      "Test.vue:1:29-1:35 error test/project: -/a",
      "Test.vue:4:24-4:37 error test/project: wrap/b.c",
      "Test.vue:7:38-7:41 error test/project: en",
    ].join("\n"),
  );
  for (const template of [
    '<template lang="pug">p hello</template>',
    '<template src="./view.html"/>',
  ]) {
    const result = await lintRule(rule, [{ code: code + "\r\n" + template }]);
    assert.equal(formatResults(result), expected);
  }
});

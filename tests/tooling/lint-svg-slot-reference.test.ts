import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { compileTemplate, parse } from "@vue/compiler-sfc";
import { baselineIntentionalReason } from "../../tools/support/fixtures/lint_divergence/records.ts";
import { ruleSemanticsBaselineReason } from "../../tools/support/fixtures/lint_divergence/rule_semantics_intentional.ts";

const message = "Custom elements in iteration require 'v-bind:key' directives.";
function finding(source: string, needle = "<slot") {
  const at = source.indexOf(needle);
  assert(at >= 0);
  const lines = source.slice(0, at).split("\n");
  return {
    file: "Fixture.vue",
    ruleId: "vue/valid-v-for",
    severity: "error" as const,
    line: lines.length,
    column: lines.at(-1)!.length + 1,
    endLine: lines.length,
    endColumn: lines.at(-1)!.length + 2,
    message,
  };
}
function compiledTemplate(source: string) {
  const parsed = parse(source);
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.descriptor.template);
  const result = compileTemplate({
    source: parsed.descriptor.template.content,
    filename: "Fixture.vue",
    id: "slot-reference",
  });
  assert.deepEqual(result.errors, []);
  return result.code;
}

void test("the complete pinned Vue Data UI SVG slot is a Vue renderSlot, not a custom component", () => {
  const root = new URL("../_fixtures/differential/lint/svg-slot-key-12336/", import.meta.url);
  const packet = JSON.parse(fs.readFileSync(new URL("source.json", root), "utf8"));
  const raw = gunzipSync(fs.readFileSync(new URL("vue-ui-ridgeline.vue.gz", root)));
  assert.equal(raw.length, packet.source.bytes);
  assert.equal(createHash("sha256").update(raw).digest("hex"), packet.source.sha256);
  const source = raw.toString("utf8");
  assert.match(compiledTemplate(source), /_renderSlot\([^)]*["']time-label["']/u);
  assert.match(
    baselineIntentionalReason(packet.finding, source) ?? "",
    /slot outlet.*not a custom component/u,
  );
});

void test("only exact loop slot outlets explain the custom-component key message", () => {
  for (const wrapper of ["div", "svg"]) {
    const source = `<template><${wrapper}><template v-for="n in items"><slot name="axis" /></template></${wrapper}></template>`;
    assert.match(compiledTemplate(source), /_renderSlot\(/u);
    assert.match(ruleSemanticsBaselineReason(finding(source), source) ?? "", /slot outlet/u);
    assert.equal(ruleSemanticsBaselineReason(finding(source, `<${wrapper}>`), source), null);
    assert.equal(
      ruleSemanticsBaselineReason(
        { ...finding(source), message: "Expected 'v-for' directives to have an alias." },
        source,
      ),
      null,
    );
  }
  for (const [body, needle] of [
    ['<template v-for="n in items"><Slot /></template>', "<Slot"],
    ['<template v-for="n in items"><Widget /></template>', "<Widget"],
    ['<div v-pre><slot v-for="n in items" /></div>', "<slot"],
    ['<slot name="axis" />', "<slot"],
  ]) {
    const source = `<template><svg>${body}</svg></template>`;
    assert.equal(ruleSemanticsBaselineReason(finding(source, needle), source), null, body);
  }
});

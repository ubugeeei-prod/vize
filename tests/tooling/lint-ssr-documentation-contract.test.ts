import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  currentRuleDocumentationJson,
  currentRuleDocumentationPacket,
  currentRuleDocumentationPlain,
} from "./support/current-rule-documentation.ts";

const rule = "ssr/no-browser-globals-in-ssr";
const beforePath = "docs/content/rules/ssr.md";
const afterPath = "docs/content/rules/reference/ssr-no-browser-globals-in-ssr.md";
const messages = [
  ["window", 2, 15, 21],
  ["navigator", 3, 14, 23],
  ["document", 7, 29, 49],
].map(([name, line, column, endColumn]) => ({
  ruleId: rule,
  ruleDocsPath: beforePath,
  severity: 1,
  message: `[vize:${rule}] '${name}' is a browser-only global and is not available in SSR`,
  line,
  column,
  endLine: line,
  endColumn,
}));
const original = [
  { file: "WidthLabel.vue", messages, errorCount: 0, warningCount: 3 },
];

void test("SSR current CLI expectations retain every authored packet field and original byte", () => {
  const saved = structuredClone(original);
  const current = currentRuleDocumentationPacket(original);
  for (const message of current[0]!.messages) assert.equal(message.ruleDocsPath, afterPath);
  for (const message of current[0]!.messages) message.ruleDocsPath = beforePath;
  assert.deepEqual(current, original);
  assert.deepEqual(original, saved, "historical expectation remains unchanged");

  for (const ending of ["", "\n"]) {
    const json = JSON.stringify(original, null, 2) + ending;
    assert.equal(
      currentRuleDocumentationJson(json),
      json.replaceAll(`"${beforePath}"`, `"${afterPath}"`),
    );
  }
  const plain = messages.map((message) =>
    `  WidthLabel.vue:${message.line}:${message.column} warning ${rule} ${message.message}\n` +
    `    Reference: ${beforePath}\n`,
  ).join("");
  assert.equal(currentRuleDocumentationPlain(plain, rule), plain.replaceAll(beforePath, afterPath));
  for (const locale of ["", "ja/"]) {
    const page = new URL(`../../docs/content/${locale}rules/reference/ssr-no-browser-globals-in-ssr.md`, import.meta.url);
    assert.match(fs.readFileSync(page, "utf8"), /^title: "ssr\/no-browser-globals-in-ssr"$/mu);
  }
});

void test("SSR expectation projection refuses foreign rules, references, counters and output drift", () => {
  for (const patch of [
    { ruleId: "ssr/future-rule" },
    { ruleDocsPath: undefined },
    { ruleDocsPath: "docs/content/rules/vue.md" },
    { ruleDocsPath: afterPath },
    { severity: 0 },
  ]) assert.throws(() => currentRuleDocumentationPacket([
    { ...original[0], messages: [{ ...messages[0], ...patch }], warningCount: 1 },
  ]));
  for (const patch of [{ errorCount: 1 }, { warningCount: 2 }, { extra: true }])
    assert.throws(() => currentRuleDocumentationPacket([{ ...original[0], ...patch }]));
  const expected = currentRuleDocumentationPacket(original);
  for (const field of ["ruleId", "ruleDocsPath", "severity", "message", "line", "column", "endLine", "endColumn"]) {
    const actual = structuredClone(expected);
    actual[0]!.messages[0]![field] = "changed";
    assert.throws(() => assert.deepEqual(actual, expected), field);
  }
  const json = JSON.stringify(original, null, 2);
  assert.throws(() => currentRuleDocumentationJson(` ${json}`), /canonical authored JSON bytes/u);
  assert.throws(() => currentRuleDocumentationPlain(`    Reference: ${afterPath}\n`, rule));
});

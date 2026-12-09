import assert from "node:assert/strict";
import test from "node:test";
import { cliPublicRuleReferences } from "./support/cli-public-rule-references.ts";

void test("CLI references change only the exact reference line and preserve all other bytes", () => {
  const page = "docs/content/rules/reference/css-no-display-none.md";
  for (const ending of ["\n", "\r\n", ""]) {
    const before = `header 🙂\nmessage contains ${page}\n    Reference: ${page}${ending}`;
    const expected = `header 🙂\nmessage contains ${page}\n    Reference: https://github.com/ubugeeei-prod/vize/blob/main/${page}${ending}`;
    assert.equal(cliPublicRuleReferences(before), expected);
    assert.equal(before, `header 🙂\nmessage contains ${page}\n    Reference: ${page}${ending}`);
    assert.throws(() => cliPublicRuleReferences(expected));
  }
});

void test("JSON, library fields, help text and external URLs retain their whole original bytes", () => {
  const before =
    '{"ruleDocsPath":"docs/content/rules/reference/css-no-display-none.md"}\n' +
    "    Help: docs/content/rules/reference/css-no-display-none.md\n" +
    "    Reference: https://example.com/owned-rule\n";
  assert.equal(cliPublicRuleReferences(before), before);
  assert.equal(cliPublicRuleReferences("clean report\n"), "clean report\n");
});

void test("foreign and malformed repository reference lines refuse without qualifying a result", () => {
  for (const before of [
    "    Reference: docs/content/rules/reference/nonexistent-rule.md\n",
    "    Reference: docs/content/../foreign.md\n",
    "    Reference: docs/content/rules/reference/css-no-display-none.md trailing\n",
  ])
    assert.throws(() => cliPublicRuleReferences(before));
});

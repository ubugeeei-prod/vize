import assert from "node:assert/strict";
import { test } from "node:test";
import { asArray, asRecord, readJsonRecord } from "../../tools/support/json-value.ts";
import { currentCliExpectation } from "./support/n8n-cli-current-expectation.ts";

const fixture = (name: string) =>
  readJsonRecord(new URL(`../_fixtures/differential/lint/n8n-cli-config/${name}`, import.meta.url));
const projection = readJsonRecord(new URL("../_fixtures/n8n-cli-adoption.json", import.meta.url));
const nativeRule = Object.fromEntries(
  Object.entries(asRecord(projection.oracleRules)).map(([rule, oracle]) => [String(oracle), rule]),
);
const messages = (packets: unknown) =>
  asArray(packets).flatMap((packet) =>
    asArray(asRecord(packet).messages).map((message) => asRecord(message)),
  );
const range = (message: Record<string, unknown>) =>
  [message.line, message.column, message.endLine, message.endColumn].join(":");
const reference = (rule: unknown) =>
  `docs/content/rules/reference/${String(rule).replace("/", "-")}.md`;

void test("frozen authored envelopes project to current links and provider ranges only", () => {
  const cases = fixture("cases.json");
  const captures = asArray(asRecord(cases.oracleCapture).captures).map((row) => asRecord(row));
  let casing = 0;
  for (const [index, row] of asArray(cases.cliExpectations).entries()) {
    const expectation = asRecord(row);
    const frozen = structuredClone(expectation.packets);
    const provider = messages(captures[index]!.packets);
    const current = currentCliExpectation(
      expectation.packets,
      captures[index]!.packets,
      nativeRule,
    );
    assert.deepEqual(expectation.packets, frozen, "the frozen envelope is never mutated");
    for (const [at, message] of messages(current).entries()) {
      const before = messages(frozen)[at]!;
      const projected: Record<string, unknown> = {
        ...before,
        ruleDocsPath: reference(before.ruleId),
      };
      if (before.ruleId === "vue/component-name-in-template-casing") {
        casing++;
        assert.equal(provider.length, 1);
        assert.notEqual(range(before), range(provider[0]!));
        projected.endLine = provider[0]!.endLine;
        projected.endColumn = provider[0]!.endColumn;
      }
      assert.deepEqual(message, projected, "every other authored field stays exact");
    }
  }
  assert.equal(casing, 2);
});

void test("overwritten child content takes the provider range and the CLI's source order", () => {
  const routing = fixture("semantic-routing.json");
  const sourceCase = asArray(routing.cases)
    .map((row) => asRecord(row))
    .find(({ id }) => id === "content--html-comment-scripted")!;
  const provider = [
    {
      messages: [
        { ruleId: "vue/no-v-html", line: 4, column: 16, endLine: 4, endColumn: 32 },
        { ruleId: "vue/no-child-content", line: 4, column: 33, endLine: 4, endColumn: 47 },
      ],
    },
  ];
  const current = messages(currentCliExpectation(sourceCase.cliExpectations, provider, nativeRule));
  assert.deepEqual(
    messages(sourceCase.cliExpectations).map((message) => [message.ruleId, range(message)]),
    [
      ["vue/no-child-content", "4:11:4:33"],
      ["vue/no-v-html", "4:16:4:32"],
    ],
  );
  assert.deepEqual(
    current.map((message) => [message.ruleId, range(message)]),
    [
      ["vue/no-v-html", "4:16:4:32"],
      ["vue/no-child-content", "4:33:4:47"],
    ],
  );
  assert.throws(
    () => currentCliExpectation(sourceCase.cliExpectations, [{ messages: [] }], nativeRule),
    /independent vue\/no-child-content finding 0/u,
  );
});

void test("a rule outside the reviewed documentation histories is refused", () => {
  const packet = [
    {
      file: "Probe.vue",
      messages: [
        { ruleId: "vue/future-rule", ruleDocsPath: "docs/content/rules/vue.md", severity: 2 },
      ],
      errorCount: 1,
      warningCount: 0,
    },
  ];
  assert.throws(
    () => currentCliExpectation(packet, [], nativeRule),
    /finite authored documentation/u,
  );
});

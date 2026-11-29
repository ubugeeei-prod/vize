import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(
  new URL("../_fixtures/differential/lint/overwritten-child-content-8285/", import.meta.url),
);
const req = createRequire(new URL("../../tools/benchmarks/scripts/package.json", import.meta.url));
type LintResult = { filePath: string; [key: string]: unknown };
type Observation =
  | { ok: true; result: LintResult[] }
  | { ok: false; error: { name: string; message: string; stack?: string } };
type Diagnostic = { rule: string; start: number; end: number };
type Message = { ruleId: string; line: number; column: number; endLine: number; endColumn: number };
type Snapshot = {
  api: { diagnostics: Diagnostic[]; errorCount: number };
  packet: { messages: Message[]; errorCount: number }[];
};
type Config = {
  linter: {
    rules: Record<string, unknown>;
    ruleOptions: Record<string, unknown> & {
      "vue/component-name-in-template-casing": { casing: unknown };
    };
  };
  oracleRules: Record<string, string>;
};
const read = <T>(...parts: string[]) => JSON.parse(readFileSync(join(root, ...parts), "utf8")) as T;
const ids = read<string[]>("controls.json");
const config = read<Config>("config.json");
const identity = read<{ providers: Record<string, unknown>; rules: unknown }>(
  "independent",
  "providers.json",
);

function authoredFilenameOnly(results: LintResult[], id: string) {
  assert.equal(results.length, 1, id);
  assert.equal(results[0].filePath, join(root, `${id}.vue`), id);
  return results.map((result) => ({ ...result, filePath: `${id}.vue` }));
}

await test("all36 whole official Vue-base packets reproduce twice with all51 explicit rules", async () => {
  assert.equal(ids.length, 36);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(Object.keys(config.linter.rules).length, 51);
  const providers = Object.fromEntries(
    Object.keys(identity.providers).map((name) => [
      name,
      {
        version: req(`${name}/package.json`).version,
        sha256: createHash("sha256")
          .update(readFileSync(req.resolve(name)))
          .digest("hex"),
      },
    ]),
  );
  assert.deepEqual(providers, identity.providers);
  const { ESLint } = req("eslint");
  const vue = req("eslint-plugin-vue");
  const rules: Record<string, unknown[]> = Object.fromEntries(
    Object.entries(config.oracleRules).map(([native, oracle]) => [
      oracle,
      [
        "error",
        ...(config.linter.ruleOptions[native] === undefined
          ? []
          : [config.linter.ruleOptions[native]]),
      ],
    ]),
  );
  rules["vue/component-name-in-template-casing"] = [
    "error",
    config.linter.ruleOptions["vue/component-name-in-template-casing"].casing,
  ];
  assert.deepEqual(rules, identity.rules);
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    ignore: false,
    overrideConfig: [
      ...vue.configs["flat/base"],
      {
        files: ["**/*.vue"],
        languageOptions: {
          parser: req("vue-eslint-parser"),
          parserOptions: {
            parser: req("@typescript-eslint/parser"),
            ecmaVersion: "latest",
            sourceType: "module",
          },
        },
        plugins: { vue },
        rules,
      },
    ],
  });
  const packets: { id: string; observations: Observation[] }[] = [];
  for (const id of ids) {
    const control = read<{ id: string; source: string }>("controls", `${id}.json`);
    assert.equal(control.id, id);
    const observations: Observation[] = [];
    for (let repeat = 0; repeat < 2; repeat++) {
      try {
        observations.push({
          ok: true,
          result: await eslint.lintText(control.source, { filePath: `${id}.vue` }),
        });
      } catch (caught) {
        const error = caught as Error;
        observations.push({
          ok: false,
          error: { name: error.name, message: error.message, stack: error.stack },
        });
      }
    }
    packets.push({ id, observations });
  }
  const artifact = fileURLToPath(
    new URL("../../target/differential/overwritten-child-content-8285/", import.meta.url),
  );
  mkdirSync(artifact, { recursive: true });
  writeFileSync(
    join(artifact, "whole-provider.json"),
    `${JSON.stringify({ providers, rules, packets }, null, 2)}\n`,
  );
  for (const { id, observations } of packets) {
    for (const observation of observations) {
      assert.equal(observation.ok, true, JSON.stringify(observation));
      assert.deepEqual(
        authoredFilenameOnly(observation.result, id),
        read<{ result: unknown }>("independent", `${id}.json`).result,
        id,
      );
    }
    assert.deepEqual(observations[0], observations[1], id);
  }
});

await test("the whole historical delta owns12 comment findings and corrects12 child ranges", () => {
  const changed: string[] = [];
  const ownedCommentFindings: string[] = [];
  const correctedChildRanges: string[] = [];
  for (const id of ids) {
    const before = read<Snapshot>("source-before", `${id}.json`);
    const after = read<Snapshot>("native", `${id}.json`);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    changed.push(id);
    const expectedDelta = structuredClone(after);

    const beforeDiagnostic = before.api.diagnostics.find(
      (diagnostic) => diagnostic.rule === "vue/no-child-content",
    );
    if (beforeDiagnostic === undefined) {
      assert.match(id, /-(?:comment|empty-comment|comment-whitespace)-/);
      ownedCommentFindings.push(id);
      expectedDelta.api.diagnostics = expectedDelta.api.diagnostics.filter(
        (diagnostic) => diagnostic.rule !== "vue/no-child-content",
      );
      expectedDelta.api.errorCount--;
      expectedDelta.packet[0].messages = expectedDelta.packet[0].messages.filter(
        (message) => message.ruleId !== "vue/no-child-content",
      );
      expectedDelta.packet[0].errorCount--;
    } else {
      correctedChildRanges.push(id);
      const afterDiagnostic = expectedDelta.api.diagnostics.find(
        (diagnostic) => diagnostic.rule === "vue/no-child-content",
      );
      assert.ok(afterDiagnostic, id);
      assert.equal(afterDiagnostic.start, beforeDiagnostic.end, id);
      afterDiagnostic.start = beforeDiagnostic.start;
      afterDiagnostic.end = beforeDiagnostic.end;

      const beforeMessage = before.packet[0].messages.find(
        (message) => message.ruleId === "vue/no-child-content",
      );
      const afterMessage = expectedDelta.packet[0].messages.find(
        (message) => message.ruleId === "vue/no-child-content",
      );
      assert.ok(beforeMessage && afterMessage, id);
      assert.deepEqual(
        { line: afterMessage.line, column: afterMessage.column },
        { line: beforeMessage.endLine, column: beforeMessage.endColumn },
        id,
      );
      Object.assign(afterMessage, {
        line: beforeMessage.line,
        column: beforeMessage.column,
        endLine: beforeMessage.endLine,
        endColumn: beforeMessage.endColumn,
      });
    }
    assert.deepEqual(expectedDelta, before, id);
  }
  assert.equal(changed.length, 24);
  assert.equal(ownedCommentFindings.length, 12);
  assert.equal(correctedChildRanges.length, 12);
});

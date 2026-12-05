import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { wholeJson as currentLintOracle } from "./lint-default-correctness-reference.mjs";
import { loadCases as loadSlotCases, wholeJson as slotOracle } from "./slot-style-fix-reference.ts";
import { currentDocumentation, exact } from "./support/nuxt-render-scope-packets.ts";
import type { ProcessPacket } from "./support/nuxt-render-scope-packets.ts";
import {
  currentRuleDocumentationJson,
  currentRuleDocumentationMessages,
  currentRuleDocumentationPacket,
  currentRuleDocumentationPlain,
} from "./support/current-rule-documentation.ts";
import { withoutHelp } from "./support/lint-help-policy.ts";

await test("finite current rule links preserve complete authored packets, messages and counters", () => {
  let packets = 0;
  let messageArrays = 0;
  const verify = (original: unknown) => {
    const saved = JSON.stringify(original);
    const projected = currentRuleDocumentationPacket(original) as {
      messages: Record<string, unknown>[];
    }[];
    const before = original as { messages: Record<string, unknown>[] }[];
    for (const [fileIndex, file] of projected.entries()) {
      for (const [index, message] of file.messages.entries()) {
        assert.equal(
          message.ruleDocsPath,
          message.ruleId === "cross-file"
            ? "docs/content/rules/cross-file.md"
            : `docs/content/rules/reference/${String(message.ruleId).replace("/", "-")}.md`,
        );
        message.ruleDocsPath = before[fileIndex]!.messages[index]!.ruleDocsPath;
      }
    }
    assert.deepEqual(projected, original, "all non-documentation fields remain exact");
    assert.equal(JSON.stringify(original), saved, "historical packet remains untouched");
    packets++;
  };
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const row of value) visit(row);
      return;
    }
    if (value === null || typeof value !== "object") return;
    const row = value as Record<string, unknown>;
    if (
      typeof row.filename === "string" &&
      typeof row.source === "string" &&
      Array.isArray(row.diagnostics)
    )
      verify(currentLintOracle(row));
    for (const field of ["afterCli", "afterCliPacket", "afterPacket"])
      if (Array.isArray(row[field])) verify(row[field]);
    if (Array.isArray(row.expectedCliErrors)) {
      const projected = currentRuleDocumentationMessages(row.expectedCliErrors);
      for (const [index, message] of projected.entries())
        message.ruleDocsPath = row.expectedCliErrors[index].ruleDocsPath;
      assert.deepEqual(projected, row.expectedCliErrors);
      messageArrays++;
    }
    for (const child of Object.values(row)) visit(child);
  };
  for (const relative of [
    "differential/lint-regressions/computed-local-reactivity-8756/controls.json",
    "differential/lint/bare-reserved-8090/cases.json",
    "differential/lint/props-deep-destructure-8090/cases.json",
    "differential/lint/public-vue-imports-8090/cases.json",
    "differential/lint/reserved-prefix-8090/cases.json",
    "differential/lint/reserved-suppression-8090/cases.json",
    "differential/lint/runtime-prop-defaults-8564/cases.json",
    "differential/lint/setup-emits-6097/cases.json",
    "differential/lint/setup-export-default-8090/cases.json",
    "differential/lint/setup-export-default-8090/default-route-controls.json",
    "differential/lint/typed-prop-default-prefilter-8564/current-range-cases.json",
    "differential/linter/a11y-listbox-focus-10925/cases.json",
    "lint-default-correctness/current-range-cases.json",
  ]) {
    const file = new URL(`../_fixtures/${relative}`, import.meta.url);
    const original = fs.readFileSync(file);
    visit(JSON.parse(original.toString("utf8")));
    assert.ok(fs.readFileSync(file).equals(original));
  }
  const slot = loadSlotCases(fileURLToPath(new URL("../../", import.meta.url)));
  for (const row of slot.cases)
    for (const fixed of [false, true]) verify(slotOracle(row, fixed, row.originalRules));
  assert.ok(packets > 500, String(packets));
  assert.ok(messageArrays > 0);
});

await test("cross-file directives retain complete historical packets with current rule pages", () => {
  const file = new URL(
    "../_fixtures/differential/linter/cross-file-directives-10912/source-cases.json",
    import.meta.url,
  );
  const original = fs.readFileSync(file);
  const corpus = JSON.parse(original.toString("utf8")) as {
    cases: {
      beforePacket: { messages: Record<string, unknown>[] }[];
      afterPacket: { messages: Record<string, unknown>[] }[];
    }[];
  };
  assert.equal(corpus.cases.length, 25);
  for (const entry of corpus.cases) {
    for (const before of [entry.beforePacket, entry.afterPacket]) {
      const current = currentRuleDocumentationPacket(before);
      for (const [fileIndex, row] of current.entries()) {
        for (const [index, message] of row.messages.entries()) {
          assert.equal(
            message.ruleDocsPath,
            message.ruleId === "vue/comment-directive"
              ? "docs/content/guide/lint-execution.md"
              : message.ruleId === "cross-file"
                ? "docs/content/rules/cross-file.md"
                : `docs/content/rules/reference/${String(message.ruleId).replace("/", "-")}.md`,
          );
          message.ruleDocsPath = before[fileIndex]!.messages[index]!.ruleDocsPath;
        }
      }
      assert.deepEqual(current, before);
    }
  }
  assert.ok(fs.readFileSync(file).equals(original));
});

await test("current rule projections refuse unknown rules, foreign paths and counter changes", () => {
  const message = {
    ruleId: "script/no-async-in-computed",
    ruleDocsPath: "docs/content/rules/type-and-script.md",
    severity: 2,
    message: "exact authored message",
    line: 1,
    column: 2,
    endLine: 1,
    endColumn: 8,
  };
  const packet = [{ file: "App.vue", messages: [message], errorCount: 1, warningCount: 0 }];
  for (const ruleDocsPath of [
    undefined,
    "docs/content/rules/vue.md",
    "docs/content/rules/reference/script-no-async-in-computed.md",
    "../foreign.md",
  ])
    assert.throws(
      () => currentRuleDocumentationMessages([{ ...message, ruleDocsPath }]),
      /frozen rule documentation URL/u,
    );
  assert.throws(
    () => currentRuleDocumentationMessages([{ ...message, ruleId: "script/foreign" }]),
    /finite authored documentation rule/u,
  );
  assert.throws(
    () => currentRuleDocumentationPacket([{ ...packet[0], errorCount: 0 }]),
    /authored error counter/u,
  );
  assert.throws(
    () => currentRuleDocumentationPacket([{ ...packet[0], warningCount: 1 }]),
    /authored warning counter/u,
  );
  assert.throws(
    () => currentRuleDocumentationPacket([{ ...packet[0], futureCounter: 0 }]),
    /complete authored packet fields/u,
  );
  const expected = currentRuleDocumentationPacket(packet);
  for (const field of ["message", "line", "column", "severity", "ruleId", "ruleDocsPath"]) {
    const actual = structuredClone(expected) as typeof packet;
    Object.assign(actual[0]!.messages[0]!, { [field]: "changed" });
    assert.notDeepEqual(actual, expected, field);
  }
});

await test("Nuxt process docs expectations preserve every non-URL byte and process field", () => {
  const packet = [
    {
      file: "src/layouts/bare.vue",
      messages: [
        {
          ruleId: "vue/no-unused-vars",
          ruleDocsPath: "docs/content/rules/vue.md",
          severity: 1,
          message: "Variable 'item' is defined by v-for but never used",
          line: 1,
          column: 44,
          endLine: 1,
          endColumn: 48,
        },
      ],
      errorCount: 0,
      warningCount: 1,
    },
  ];
  const oldPath = "docs/content/rules/vue.md";
  const currentPath = "docs/content/rules/reference/vue-no-unused-vars.md";
  for (const ending of ["", "\n"]) {
    const json = JSON.stringify(packet, null, 2) + ending;
    assert.equal(currentRuleDocumentationJson(json), json.replace(oldPath, currentPath));
  }
  for (const newline of ["\n", "\r\n"]) {
    const plain = [
      "Patina lint report: 1 warning in 1 file",
      "src/layouts/bare.vue",
      "  src/layouts/bare.vue:1:44 warning vue/no-unused-vars Variable 'item' is defined by v-for but never used",
      `    Reference: ${oldPath}`,
      "    Help:",
      "      Preserve this exact authored explanation",
      "",
    ].join(newline);
    assert.equal(currentRuleDocumentationPlain(plain), plain.replace(oldPath, currentPath));
  }
  for (const format of ["json", "plain"]) {
    const stdout =
      format === "json"
        ? JSON.stringify(packet, null, 2)
        : `  bare.vue:1:44 warning vue/no-unused-vars unused item\n    Reference: ${oldPath}\n`;
    const before: ProcessPacket = {
      command: "/public/vize",
      cwd: "/authored",
      args: ["lint", "--format", format],
      status: 0,
      signal: null,
      error: null,
      stdout,
      stderr: "retained exact stderr",
    };
    const saved = structuredClone(before);
    const actual = {
      ...before,
      command: "/source/vize",
      stdout: stdout.replace(oldPath, currentPath),
    };
    assert.throws(() => exact(actual, before));
    const expected = currentDocumentation(before);
    exact(actual, expected);
    assert.deepEqual(before, saved);
    assert.deepEqual({ ...expected, stdout: before.stdout }, before);
    assert.throws(() => exact({ ...actual, status: 1 }, expected));
    assert.throws(() => exact({ ...actual, stderr: "changed" }, expected));
  }
});

await test("Nuxt process docs expectations reject unknown formats, rules and references", () => {
  const header = "  bare.vue:1:44 warning vue/no-unused-vars unused item\n";
  const oldPath = "docs/content/rules/vue.md";
  for (const reference of [
    "docs/content/rules/index.md",
    "docs/content/rules/reference/vue-no-unused-vars.md",
    "../foreign.md",
  ])
    assert.throws(
      () => currentRuleDocumentationPlain(header + `    Reference: ${reference}\n`),
      /frozen rule documentation URL/u,
    );
  assert.throws(
    () =>
      currentRuleDocumentationPlain(
        header.replace("vue/no-unused-vars", "vue/foreign") + `    Reference: ${oldPath}\n`,
      ),
    /finite authored documentation rule/u,
  );
  assert.throws(
    () => currentRuleDocumentationPlain(`    Reference: ${oldPath}\n`),
    /preceding authored diagnostic rule/u,
  );
  assert.throws(() => currentRuleDocumentationJson(" [ ] "), /canonical authored JSON bytes/u);
  const process: ProcessPacket = {
    command: "/public/vize",
    cwd: "/authored",
    args: ["lint"],
    status: 0,
    signal: null,
    error: null,
    stdout: "[]",
    stderr: "",
  };
  assert.throws(() => currentDocumentation(process), /explicit authored report format/u);
  assert.throws(
    () => currentDocumentation({ ...process, args: ["lint", "--format", "future"] }),
    /finite authored report format/u,
  );
});

await test("remaining CLI documentation contracts preserve all migration and return packet fields", () => {
  let checked = 0;
  const verify = (packet: unknown) => {
    const saved = JSON.stringify(packet);
    const current = currentRuleDocumentationPacket(packet);
    const before = packet as { messages: Record<string, unknown>[] }[];
    for (const [fileIndex, row] of current.entries()) {
      for (const [index, message] of row.messages.entries()) {
        assert.equal(
          message.ruleDocsPath,
          `docs/content/rules/reference/${String(message.ruleId).replace("/", "-")}.md`,
        );
        message.ruleDocsPath = before[fileIndex]!.messages[index]!.ruleDocsPath;
      }
    }
    assert.deepEqual(current, packet);
    assert.equal(JSON.stringify(packet), saved);
    checked++;
  };
  for (const [relative, kind, count] of [
    ["lint-default-migrations/current-range-cases.json", "migration", 12],
    ["differential/lint/return-prefilter-8090/cases.json", "return", 16],
  ] as const) {
    const file = new URL(`../_fixtures/${relative}`, import.meta.url);
    const original = fs.readFileSync(file);
    const corpus = JSON.parse(original.toString("utf8"));
    assert.equal(corpus.cases.length, count);
    for (const row of corpus.cases) {
      const findings =
        kind === "migration"
          ? [
              row.diagnostics,
              row.diagnostics,
              row.essentialDiagnostics,
              row.diagnostics,
              row.diagnostics,
              row.diagnostics,
              [],
              row.baselineDiagnostics,
              ...corpus.configuredVueVersions.map((version: string) =>
                version === "3" ? row.diagnostics : row.baselineDiagnostics,
              ),
              row.essentialDiagnostics,
            ]
          : [row.diagnostics, row.diagnostics, row.diagnostics, row.diagnostics, [], [], []];
      for (const diagnostics of findings) verify(withoutHelp(currentLintOracle(row, diagnostics)));
    }
    assert.ok(fs.readFileSync(file).equals(original));
  }
  assert.equal(checked, 144 + 112);
  const component = {
    ruleId: "vue/require-component-registration",
    ruleDocsPath: "docs/content/rules/vue.md",
    severity: 1,
    message: "Component is used but not explicitly imported",
    line: 3,
    column: 6,
    endLine: 3,
    endColumn: 14,
  };
  verify([{ file: "my-panel.vue", messages: [component], errorCount: 0, warningCount: 1 }]);
  assert.throws(
    () =>
      currentRuleDocumentationMessages([
        { ...component, ruleDocsPath: "docs/content/rules/type-and-script.md" },
      ]),
    /frozen rule documentation URL/u,
  );
  assert.throws(
    () =>
      currentRuleDocumentationMessages([
        {
          ...component,
          ruleDocsPath: "docs/content/rules/reference/vue-require-component-registration.md",
        },
      ]),
    /frozen rule documentation URL/u,
  );
});

await test("CSS boundary docs preserve every original whole packet and canonical stdout byte outside the exact references", () => {
  const file = new URL(
    "../_fixtures/differential/css-engine-boundary-cli-3295/expected.json",
    import.meta.url,
  );
  const original = fs.readFileSync(file);
  const frozen = JSON.parse(original.toString("utf8"));
  const cases = Object.values(frozen.cases) as { messages: Record<string, unknown>[] }[][];
  assert.equal(cases.length, 15);
  let changed = 0;
  for (const packet of cases) {
    const saved = structuredClone(packet);
    const current = currentRuleDocumentationPacket(packet);
    for (const [fileIndex, row] of current.entries()) {
      for (const [index, message] of row.messages.entries()) {
        assert(["a11y/no-redundant-roles", "css/no-important"].includes(String(message.ruleId)));
        assert.equal(
          message.ruleDocsPath,
          `docs/content/rules/reference/${String(message.ruleId).replace("/", "-")}.md`,
        );
        message.ruleDocsPath = packet[fileIndex].messages[index].ruleDocsPath;
        changed++;
      }
    }
    assert.deepEqual(
      current,
      saved,
      "complete non-reference diagnostic fields, order and counters",
    );
    assert.deepEqual(packet, saved, "all historical expected objects stay untouched");
    const stdout = JSON.stringify(packet, null, 2) + "\n";
    const expected = stdout
      .replaceAll(
        "docs/content/rules/accessibility.md",
        "docs/content/rules/reference/a11y-no-redundant-roles.md",
      )
      .replaceAll(
        "docs/content/rules/musea-and-css.md",
        "docs/content/rules/reference/css-no-important.md",
      );
    assert.equal(currentRuleDocumentationJson(stdout), expected);
  }
  assert.equal(changed, 9);
  assert.deepEqual(fs.readFileSync(file), original);
  for (const [ruleId, before] of [
    ["a11y/no-redundant-roles", "accessibility"],
    ["css/no-important", "musea-and-css"],
  ]) {
    const message = { ruleId, ruleDocsPath: `docs/content/rules/${before}.md`, severity: 1 };
    for (const ruleDocsPath of [
      "../foreign.md",
      "docs/content/rules/index.md",
      `docs/content/rules/reference/${ruleId.replace("/", "-")}.md`,
    ])
      assert.throws(
        () => currentRuleDocumentationMessages([{ ...message, ruleDocsPath }]),
        /frozen rule documentation URL/u,
      );
  }
});

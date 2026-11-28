import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { ESLint } from "eslint";
import { qualifyRealProjects } from "./real-projects.ts";

type Consumer = Parameters<typeof qualifyRealProjects>[0];
type Phase = "installed" | "reference" | "repeated";

void test("retains the initial shared-rule identity rejection before host construction", async () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "vize-eslint-rejected-identity-"));
  const evidence = path.join(output, "report.json");
  const previousEvidence = process.env.VIZE_ESLINT_PROJECT_EVIDENCE;
  process.env.VIZE_ESLINT_PROJECT_EVIDENCE = evidence;
  const native: Consumer["native"] = { lintPatinaSfc: () => ({ marker: "unreachable" }) };
  const original = native.lintPatinaSfc;
  class UnreachableHost {
    constructor() {
      assert.fail("a rejected bridge must never construct the host");
    }
  }
  try {
    await assert.rejects(
      qualifyRealProjects({
        ESLint: UnreachableHost as unknown as Consumer["ESLint"],
        plugin: { rules: {}, configs: { recommended: {} } },
        bridge: { rules: {} },
        native,
        projectRoot: "unreachable application source",
      }),
      { code: "ERR_ASSERTION", message: /the installed adapter must retain the shared rules/ },
    );
    const report = JSON.parse(fs.readFileSync(evidence, "utf8"));
    assert.deepEqual(report.projects, []);
    assert.equal(report.error.name, "AssertionError");
    assert.equal(report.error.ownProperties.code, "ERR_ASSERTION");
    assert.equal(native.lintPatinaSfc, original);
  } finally {
    if (previousEvidence === undefined) delete process.env.VIZE_ESLINT_PROJECT_EVIDENCE;
    else process.env.VIZE_ESLINT_PROJECT_EVIDENCE = previousEvidence;
    fs.rmSync(output, { recursive: true, force: true });
  }
});

for (const rejected of ["installed", "reference", "repeated"] as const) {
  void test(`retains the returned native packet when ${rejected} linting rejects`, async () => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), "vize-eslint-rejected-packet-"));
    const evidence = path.join(output, "report.json");
    const previousEvidence = process.env.VIZE_ESLINT_PROJECT_EVIDENCE;
    process.env.VIZE_ESLINT_PROJECT_EVIDENCE = evidence;
    const rules = {};
    const native: Consumer["native"] = {
      lintPatinaSfc(_source, options) {
        return { filename: options?.filename, marker: "returned-before-rejection" };
      },
    };
    const original = native.lintPatinaSfc;
    let instances = 0;
    // Only the asynchronous transport fails here. Actual host/native semantics
    // remain covered by the separate packed-consumer matrix.
    class RejectingTransport {
      readonly role: Exclude<Phase, "repeated"> = instances++ === 0 ? "installed" : "reference";
      invocations = 0;

      async lintText(
        source: string,
        { filePath }: { filePath: string },
      ): Promise<ESLint.LintResult[]> {
        const phase: Phase =
          this.role === "installed" && this.invocations++ > 0 ? "repeated" : this.role;
        native.lintPatinaSfc(source, { filename: filePath });
        if (phase === rejected) throw new Error(`${phase} transport rejection`);
        return [
          {
            filePath,
            messages: [],
            suppressedMessages: [],
            errorCount: 0,
            fatalErrorCount: 0,
            warningCount: 0,
            fixableErrorCount: 0,
            fixableWarningCount: 0,
            usedDeprecatedRules: [],
          },
        ];
      }
    }
    try {
      await assert.rejects(
        qualifyRealProjects({
          ESLint: RejectingTransport as unknown as Consumer["ESLint"],
          plugin: { rules, configs: { recommended: {} } },
          bridge: { rules },
          native,
          projectRoot: path.resolve(import.meta.dirname, "../../../.."),
        }),
        { message: `${rejected} transport rejection` },
      );
      const report = JSON.parse(fs.readFileSync(evidence, "utf8")) as {
        projects: {
          files: {
            source: string;
            installedCalls: { source: string; result: { marker: string } }[];
            referenceCalls: { source: string; result: { marker: string } }[];
            repeatedCalls?: { source: string; result: { marker: string } }[];
          }[];
        }[];
      };
      const row = report.projects[0]!.files[0]!;
      const groups = [row.installedCalls, row.referenceCalls, row.repeatedCalls ?? []];
      const expected =
        rejected === "installed" ? [1, 0, 0] : rejected === "reference" ? [1, 1, 0] : [1, 1, 1];
      assert.deepEqual(
        groups.map((calls) => calls.length),
        expected,
      );
      for (const calls of groups) {
        for (const call of calls) {
          assert.equal(call.source, row.source);
          assert.equal(call.result.marker, "returned-before-rejection");
        }
      }
      assert.equal(native.lintPatinaSfc, original, "failure restores the original native function");
    } finally {
      if (previousEvidence === undefined) delete process.env.VIZE_ESLINT_PROJECT_EVIDENCE;
      else process.env.VIZE_ESLINT_PROJECT_EVIDENCE = previousEvidence;
      fs.rmSync(output, { recursive: true, force: true });
    }
  });
}

import { currentRuleDocumentationPacket } from "./support/current-rule-documentation.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { expectedBuildIdentity, validateBuildReceipt } from "../differential/build-receipt.ts";

import type { PinnedInput } from "./support/lint-cli-evidence.ts";

interface CommaCase {
  readonly id: string;
  readonly filename: string;
  readonly source: string;
  readonly fixed: string;
  readonly finding?: { readonly target: string; readonly left: string; readonly right: string };
}
interface CommaSource {
  readonly issue: number;
  readonly author: unknown;
  readonly inputs: readonly PinnedInput[];
  readonly caseCount: number;
}
interface CommaRun {
  readonly id: string;
  readonly mode: string;
  readonly argv: readonly string[];
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error: { readonly name: string; readonly message: string } | null;
  readonly stdout: string;
  readonly stderr: string;
  output?: { readonly text: string; readonly bytes: number; readonly sha256: string };
  expected?: unknown;
  actual?: unknown;
}
interface CommaEvidence {
  readonly schema: string;
  readonly version: number;
  readonly runs: CommaRun[];
  build?: unknown;
  fixture?: CommaSource;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = path.join(root, "crates/vize_patina/tests/fixtures/issue-7963");
const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const rule = "nuxt/nuxt-config-keys-order";

function expectedJson(entry: CommaCase, fixed: boolean) {
  const messages = [];
  if (!fixed && entry.finding) {
    const start = entry.source.indexOf(entry.finding.target);
    assert.ok(start >= 0, entry.id);
    const location = (offset: number) => {
      const lines = entry.source.slice(0, offset).split("\n");
      return { line: lines.length, column: Array.from(lines.at(-1)!).length + 1 };
    };
    const from = location(start);
    const to = location(start + entry.finding.target.length);
    messages.push({
      ruleId: rule,
      ruleDocsPath: "docs/content/rules/index.md",
      severity: 2,
      message: `[vize:${rule}] Expected config key "${entry.finding.left}" to come after "${entry.finding.right}"`,
      line: from.line,
      column: from.column,
      endLine: to.line,
      endColumn: to.column,
    });
  }
  return [{ file: entry.filename, messages, errorCount: messages.length, warningCount: 0 }];
}

await test("source CLI preserves Nuxt comma style through full lint/fix/check/idempotence", () => {
  const artifact = path.join(root, "target/differential/nuxt-key-order-comma-cli.json");
  fs.mkdirSync(path.dirname(artifact), { recursive: true });
  const evidence: CommaEvidence = {
    schema: "vize.lint.nuxt-key-order-comma",
    version: 1,
    runs: [],
  };
  const persist = () => fs.writeFileSync(artifact, JSON.stringify(evidence, null, 2) + "\n");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-comma-"));
  try {
    const build = expectedBuildIdentity(root);
    const receipt: unknown = JSON.parse(
      fs.readFileSync(path.join(root, build.binaryPath + ".differential-build.json"), "utf8"),
    );
    evidence.build = { receipt, expected: build };
    const source = JSON.parse(
      fs.readFileSync(path.join(fixture, "source.json"), "utf8"),
    ) as CommaSource;
    evidence.fixture = source;
    persist();
    validateBuildReceipt(receipt, build);
    assert.equal(source.issue, 7963);
    assert.deepEqual(source.author, {
      login: "ubugeeei",
      id: 71201308,
      coAuthor: "ubugeeei <71201308+ubugeeei@users.noreply.github.com>",
    });
    for (const input of source.inputs) {
      const bytes = fs.readFileSync(path.join(fixture, input.file));
      assert.equal(bytes.length, input.bytes, input.file);
      assert.equal(sha256(bytes), input.sha256, input.file);
    }
    const cases = JSON.parse(
      fs.readFileSync(path.join(fixture, "cases.json"), "utf8"),
    ) as CommaCase[];
    assert.equal(cases.length, source.caseCount);
    assert.equal(
      cases[0].source,
      fs.readFileSync(path.join(fixture, "nuxt.config.ts.fixture"), "utf8"),
    );
    assert.equal(
      cases[0].fixed,
      fs.readFileSync(path.join(fixture, "expected.config.ts.fixture"), "utf8"),
    );
    for (const entry of cases) {
      fs.writeFileSync(path.join(directory, entry.filename), entry.source);
      for (const mode of ["lint", "fix", "check", "refix"]) {
        const shouldFix = mode === "fix" || mode === "refix";
        const args = [
          "lint",
          "--no-config",
          "--preset",
          "nuxt",
          "--format",
          "json",
          "--locale",
          "en",
          "--help-level",
          "none",
          ...(shouldFix ? ["--fix"] : []),
          entry.filename,
        ];
        const run = spawnSync(path.join(root, build.binaryPath), args, {
          cwd: directory,
          env: process.env,
          encoding: "utf8",
          timeout: 60_000,
          maxBuffer: 4 * 1024 * 1024,
        });
        const observation: CommaRun = {
          id: entry.id,
          mode,
          argv: args,
          status: run.status,
          signal: run.signal,
          error: run.error ? { name: run.error.name, message: run.error.message } : null,
          stdout: run.stdout ?? "",
          stderr: run.stderr ?? "",
        };
        evidence.runs.push(observation);
        persist();
        const output = fs.readFileSync(path.join(directory, entry.filename));
        observation.output = {
          text: output.toString("utf8"),
          bytes: output.length,
          sha256: sha256(output),
        };
        observation.expected = currentRuleDocumentationPacket(expectedJson(entry, mode !== "lint"));
        persist();
        assert.equal(observation.error, null, entry.id);
        assert.equal(run.signal, null, entry.id);
        assert.equal(
          run.status,
          mode === "lint" && entry.finding ? 1 : 0,
          JSON.stringify(observation),
        );
        assert.equal(observation.stderr, "", JSON.stringify(observation));
        assert.equal(
          output.toString("utf8"),
          mode === "lint" ? entry.source : entry.fixed,
          entry.id,
        );
        observation.actual = JSON.parse(observation.stdout);
        persist();
        assert.deepEqual(observation.actual, observation.expected, JSON.stringify(observation));
      }
      fs.unlinkSync(path.join(directory, entry.filename));
    }
    assert.equal(evidence.runs.length, 60);
    console.log("VIZE_NUXT_COMMA_FIX", JSON.stringify({ ...build, runs: evidence.runs.length }));
  } finally {
    try {
      persist();
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
});

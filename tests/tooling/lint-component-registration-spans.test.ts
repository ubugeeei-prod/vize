import { currentRuleDocumentationPacket } from "./support/current-rule-documentation.ts";
import { writeVueConfigFixture } from "./support/vue-config-fixture.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { expectedBuildIdentity, validateBuildReceipt } from "../differential/build-receipt.ts";

import type { CliCapture, PinnedBytes } from "./support/lint-cli-evidence.ts";

interface RegistrationManifest {
  readonly author: { readonly login: string; readonly id: number };
  readonly files: Readonly<Record<string, PinnedBytes>>;
  readonly expectedOriginalRange: unknown;
}
interface RegistrationEvidence {
  readonly schema: string;
  readonly version: number;
  readonly issue: number;
  readonly nativeHandled: number;
  cliQualified: number;
  readonly runs: unknown[];
  manifest?: RegistrationManifest;
  build?: unknown;
  ansi?: { readonly source: string; readonly run: CliCapture };
}
type RegistrationCase = readonly [
  input: string,
  filename: string,
  tags: readonly string[],
  routerInstalled?: boolean,
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = path.join(root, "crates/vize_patina/tests/fixtures/issue-7979");
const rule = "vue/require-component-registration";
const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const help = "Import the component in <script setup> or register it in components option";

function position(source: string, offset: number) {
  const lines = source.slice(0, offset).split("\n");
  // The published lint JSON uses one-based UTF-16 columns, matching ESLint.
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

function expected(source: string, filename: string, tags: readonly string[]) {
  let cursor = 0;
  const messages = tags.map((tag) => {
    const start = source.indexOf(`<${tag}`, cursor) + 1;
    assert.ok(start > cursor);
    const end = start + tag.length;
    assert.equal(source.slice(start, end), tag);
    cursor = end;
    const from = position(source, start);
    const to = position(source, end);
    return {
      ruleId: rule,
      ruleDocsPath: "docs/content/rules/vue.md",
      severity: 1,
      message: `[vize:${rule}] Component is used but not explicitly imported`,
      line: from.line,
      column: from.column,
      endLine: to.line,
      endColumn: to.column,
      help,
    };
  });
  return [{ file: filename, messages, errorCount: 0, warningCount: tags.length }];
}

function capture(binary: string, args: readonly string[], directory: string): CliCapture {
  const run = spawnSync(binary, args, {
    cwd: directory,
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: "1" },
  });
  return {
    args,
    status: run.status,
    signal: run.signal,
    error: run.error ? { name: run.error.name, message: run.error.message } : null,
    stdout: run.stdout ?? "",
    stderr: run.stderr ?? "",
  };
}

await test("original component-registration CLI findings point to whole physical tag names", () => {
  const artifact = path.join(root, "target/differential/lint-component-registration-spans.json");
  fs.mkdirSync(path.dirname(artifact), { recursive: true });
  const evidence: RegistrationEvidence = {
    schema: "vize.lint.component-registration-spans",
    version: 1,
    issue: 7979,
    nativeHandled: 0,
    cliQualified: 0,
    runs: [],
  };
  const persist = () => fs.writeFileSync(artifact, JSON.stringify(evidence, null, 2) + "\n");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-registration-spans-"));
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(fixture, "source.json"), "utf8"),
    ) as RegistrationManifest;
    assert.equal(manifest.author.login, "ubugeeei");
    assert.equal(manifest.author.id, 71201308);
    evidence.manifest = manifest;
    for (const [file, pin] of Object.entries(manifest.files)) {
      const bytes = fs.readFileSync(path.join(fixture, file));
      assert.equal(bytes.length, pin.bytes, file);
      assert.equal(sha256(bytes), pin.sha256, file);
    }
    const originalIssue = fs.readFileSync(path.join(fixture, "original-issue.md"), "utf8");
    const original = fs.readFileSync(path.join(fixture, "my-panel.vue.txt"), "utf8");
    const config = fs.readFileSync(path.join(fixture, "vize.config.json"), "utf8");
    assert.equal(originalIssue.match(/```vue\n([\s\S]*?)```/)![1], original);
    assert.equal(originalIssue.match(/```json\n([\s\S]*?)```/)![1], config);
    writeVueConfigFixture(directory, config);
    const build = expectedBuildIdentity(root);
    const receipt: unknown = JSON.parse(
      fs.readFileSync(path.join(root, build.binaryPath + ".differential-build.json"), "utf8"),
    );
    evidence.build = { expected: build, receipt };
    persist();
    validateBuildReceipt(receipt, build);
    const binary = path.join(root, build.binaryPath);
    const router = path.join(directory, "node_modules/vue-router");
    for (const [input, filename, tags, routerInstalled = false] of [
      ["my-panel.vue.txt", "my-panel.vue", ["MyButton"]],
      ["crlf-panel.vue.txt", "my-panel.vue", ["MyButton"]],
      ["UnicodePanel.vue.txt", "UnicodePanel.vue", ["MissingPanel", "my-button"]],
      // Router components are registered only by an installed vue-router.
      ["RegisteredPanel.vue.txt", "RegisteredPanel.vue", ["router-link"]],
      ["RegisteredPanel.vue.txt", "RegisteredPanel.vue", [], true],
    ] as readonly RegistrationCase[]) {
      fs.rmSync(router, { recursive: true, force: true });
      if (routerInstalled) {
        fs.mkdirSync(router, { recursive: true });
        fs.writeFileSync(path.join(router, "package.json"), '{"name":"vue-router"}\n');
      }
      const bytes = fs.readFileSync(path.join(fixture, input));
      const source = bytes.toString("utf8");
      fs.writeFileSync(path.join(directory, filename), bytes);
      if (input === "crlf-panel.vue.txt") assert.equal(source, original.replaceAll("\n", "\r\n"));
      const oracle = currentRuleDocumentationPacket(expected(source, filename, tags));
      if (input === "my-panel.vue.txt") {
        const { line, column, endLine, endColumn } = oracle[0].messages[0];
        assert.deepEqual({ line, column, endLine, endColumn }, manifest.expectedOriginalRange);
      }
      const run = capture(
        binary,
        ["lint", filename, "--format", "json", "--locale", "en", "--help-level", "full"],
        directory,
      );
      evidence.runs.push({
        input,
        filename,
        routerInstalled,
        source,
        bytes: bytes.length,
        sha256: sha256(bytes),
        oracle,
        run,
      });
      persist();
      assert.equal(run.error, null, JSON.stringify(run));
      assert.equal(run.signal, null, JSON.stringify(run));
      assert.equal(run.status, 0, JSON.stringify(run));
      assert.equal(run.stderr, "");
      assert.deepEqual(JSON.parse(run.stdout), oracle);
      assert.equal(sha256(fs.readFileSync(path.join(directory, filename))), sha256(bytes));
      evidence.cliQualified++;
      persist();
      if (input === "my-panel.vue.txt") {
        const ansi = capture(
          binary,
          ["lint", filename, "--format", "ansi", "--locale", "en", "--help-level", "none"],
          directory,
        );
        evidence.ansi = { source, run: ansi };
        persist();
        assert.equal(ansi.error, null, JSON.stringify(ansi));
        assert.equal(ansi.signal, null, JSON.stringify(ansi));
        assert.equal(ansi.status, 0, JSON.stringify(ansi));
        assert.equal(ansi.stderr, "");
        const visible = stripVTControlCharacters(ansi.stdout);
        assert.match(visible, /my-panel\.vue:3:6/);
        assert.match(visible, /MyButton>OK<\/MyButton>/);
        assert.match(visible, /────────/);
      }
    }
    assert.equal(evidence.cliQualified, 5);
  } finally {
    persist();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

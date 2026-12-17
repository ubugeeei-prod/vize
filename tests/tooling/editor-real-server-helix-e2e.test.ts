import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import { linesBetween, stripAnsi } from "../../tools/commands/editors/helix/assert-helix-health.ts";
import { testAndBenchmarkTasks } from "../../tools/config/vite-plus/tasks/test-benchmark.ts";
import { readRepoFile } from "./support/github-workflows.ts";

function taskCommand(name: string): string {
  return (testAndBenchmarkTasks as Readonly<Record<string, { command: string }>>)[name].command;
}

test("the Helix real-server scenario has a task that runs its Rust Script launcher", () => {
  assert.equal(
    taskCommand("test:helix-extension:real-server"),
    "'rust-script' 'tools/commands/editors/helix/run-real-server.rs'",
  );
});

test("CI checks the package with a pinned official Helix before the server scenario", () => {
  const action = readAutomationPrograms(".github", "actions", "vscode-host-smoke", "action.yml");
  const installAt = action.indexOf("- name: Install pinned Helix");
  const healthAt = action.indexOf("- name: Check the Helix package with the official CLI");
  const scenarioAt = action.indexOf("- name: Run the Helix scenario against the real server");

  assert.ok(installAt >= 0, "editor host CI must install the official Helix binary");
  assert.ok(healthAt > installAt, "Helix health checks must use the pinned binary");
  assert.ok(scenarioAt > healthAt, "the package must pass Helix health before the scenario");

  const install = action.slice(installAt, healthAt);
  assert.match(install, /HELIX_VERSION: \d+\.\d+\.\d+/);
  assert.match(install, /HELIX_SHA256: [0-9a-f]{64}/);
  assert.match(install, /bash \.github\/actions\/vscode-host-smoke\/download-artifact\.sh/);
  assert.match(install, /"\$\{HELIX_SHA256\}"/);
  assert.match(install, /helix-\$\{HELIX_VERSION\}-x86_64-linux\.tar\.xz/);

  const health = action.slice(healthAt, scenarioAt);
  assert.match(health, /XDG_CONFIG_HOME: \$\{\{ runner\.temp \}\}\/helix-config/);
  assert.match(health, /HELIX_RUNTIME: \$\{\{ runner\.temp \}\}\/helix\/runtime/);
  assert.match(health, /VIZE_SERVER_PATH: \$\{\{ github\.workspace \}\}\/target\/ci\/vize/);
  assert.match(health, /node tools\/commands\/editors\/helix\/assert-helix-health\.ts/);

  const scenario = action.slice(scenarioAt);
  assert.match(scenario, /VIZE_SERVER_PATH: \$\{\{ github\.workspace \}\}\/target\/ci\/vize/);
  assert.match(scenario, /vp run --workspace-root test:helix-extension:real-server/);
});

test("the official Helix health guard checks both packaged language entries exactly", () => {
  const health = readRepoFile("tools", "commands", "editors", "helix", "assert-helix-health.ts");

  assert.match(health, /path\.join\(path\.dirname\(cli\), "vize-lsp"\)/);
  assert.match(health, /\["--health", language\]/);
  assert.match(health, /for \(const language of \["vue", "art-vue"\]\)/);
  assert.match(health, /configured\.length !== 1 \|\| configured\[0\] !== expectedServer/);
  assert.match(health, /result\.status !== 0/);
  assert.doesNotMatch(health, /configured\.includes\(/);
});

test("the Helix health parser preserves UTF-8 and isolates configured servers", () => {
  const output = [
    "Configured language servers:",
    "\u001B[32m✓\u001B[0m vize: /tmp/vize-lsp",
    "Configured debug adapter: None",
  ].join("\n");
  assert.deepEqual(
    linesBetween(stripAnsi(output), "Configured language servers:", "Configured debug adapter:"),
    ["✓ vize: /tmp/vize-lsp"],
  );
});

test("the Helix scenario pins complete responses for every advertised feature", () => {
  const scenario = readRepoFile("tools", "commands", "editors", "helix", "run-real-server.rs");
  const contract = readRepoFile("tools", "support", "editors", "lsp_smoke.rs");

  for (const method of [
    "textDocument/completion",
    "textDocument/hover",
    "textDocument/codeAction",
    "textDocument/formatting",
    "textDocument/semanticTokens/full",
    "textDocument/rename",
  ]) {
    assert.match(contract, new RegExp(method.replace("/", "\\/")));
  }

  assert.match(contract, /assert_json_eq\([\s\S]*expected_diagnostics\(\)/);
  assert.match(contract, /assert_json_eq\(&completion, expected_completion\(\)/);
  assert.match(contract, /assert_json_eq\(&hover, expected_hover\(\)/);
  assert.match(contract, /assert_json_eq\(&code_actions, expected_code_actions\(&uri\)/);
  assert.match(contract, /assert_json_eq\([\s\S]*"semantic tokens"/);
  assert.match(contract, /assert_json_eq\(&rename, expected_rename\(&uri\)/);
  assert.match(scenario, /run_editor_contract\(&repo, "helix"\)/);
  assert.match(contract, /assert_json_eq\(&response, expected_formatting\(\)/);
  assert.doesNotMatch(contract, /\.includes\(|\.contains\(/);

  // Helix sends no feature overrides, so formatting follows server project defaults.
  assert.match(scenario, /common::read_text\(repo\.join\("editors\/helix\/languages\.toml"\)\)/);
  assert.match(contract, /let options = json!\(\{\}\)/);
  assert.match(contract, /document_formatting_provider != Some\(&Value::Bool\(true\)\)/);
});

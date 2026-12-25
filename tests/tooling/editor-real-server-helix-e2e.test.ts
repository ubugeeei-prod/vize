import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { linesBetween, stripAnsi } from "../../.x/commands/editors/helix/assert-helix-health.ts";
import { testAndBenchmarkTasks } from "../../.x/config/vite-plus/tasks/test-benchmark.ts";
import { readRepoFile } from "./support/github-workflows.ts";

const healthScript = fileURLToPath(
  new URL("../../.x/commands/editors/helix/assert-helix-health.ts", import.meta.url),
);

function taskCommand(name: string): string {
  return (testAndBenchmarkTasks as Readonly<Record<string, { command: string }>>)[name].command;
}

test("the Helix real-server scenario has a task that runs its Rust Script launcher", () => {
  assert.equal(
    taskCommand("test:helix-extension:real-server"),
    "'rust-script' '.x/commands/editors/helix/run-real-server.rs'",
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
  assert.match(health, /node \.x\/commands\/editors\/helix\/assert-helix-health\.ts/);

  const scenario = action.slice(scenarioAt);
  assert.match(scenario, /VIZE_SERVER_PATH: \$\{\{ github\.workspace \}\}\/target\/ci\/vize/);
  assert.match(scenario, /vp run --workspace-root test:helix-extension:real-server/);
});

function runHealthGuard(options: { sibling: boolean; extraServer?: string }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-helix-health-"));
  try {
    const bin = path.join(root, "release");
    fs.mkdirSync(bin);
    const cli = path.join(bin, "vize");
    fs.writeFileSync(cli, "#!/bin/sh\n", { mode: 0o755 });
    const server = path.join(bin, "vize-lsp");
    if (options.sibling) fs.writeFileSync(server, "#!/bin/sh\n", { mode: 0o755 });

    const configHome = path.join(root, "config");
    fs.mkdirSync(path.join(configHome, "helix"), { recursive: true });
    fs.writeFileSync(
      path.join(configHome, "helix", "languages.toml"),
      readRepoFile("language_tools", "editors", "helix", "languages.toml"),
    );
    const runtime = path.join(root, "runtime");
    fs.mkdirSync(runtime);

    // The fake Helix resolves `vize-lsp` from PATH like the real one and logs each call.
    const calls = path.join(root, "calls.log");
    const hx = path.join(root, "hx");
    fs.writeFileSync(
      hx,
      [
        "#!/bin/sh",
        'resolved="$(realpath "$(command -v vize-lsp)")" || exit 3',
        `printf '%s %s\\n' "$*" "$resolved" >> '${calls}'`,
        "echo 'Configured language servers:'",
        `printf '\\033[32m✓\\033[0m vize: %s\\n' "$resolved"`,
        ...(options.extraServer ? [`echo '✓ other: ${options.extraServer}'`] : []),
        "echo 'Configured debug adapter: None'",
      ].join("\n"),
      { mode: 0o755 },
    );

    const result = spawnSync(process.execPath, [healthScript, hx], {
      encoding: "utf8",
      env: {
        ...process.env,
        VIZE_SERVER_PATH: cli,
        XDG_CONFIG_HOME: configHome,
        HELIX_RUNTIME: runtime,
      },
      timeout: 10_000,
    });
    const log = fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "";
    return { result, log, server: options.sibling ? fs.realpathSync(server) : server };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("the official Helix health guard checks both packaged languages against the sibling server", () => {
  const { result, log, server } = runHealthGuard({ sibling: true });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(log, `--health vue ${server}\n--health art-vue ${server}\n`);
});

test("the official Helix health guard rejects a missing sibling server", () => {
  const { result, log } = runHealthGuard({ sibling: false });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Vize server does not exist/);
  assert.equal(log, "");
});

test("the official Helix health guard rejects extra configured servers", () => {
  const { result } = runHealthGuard({ sibling: true, extraServer: "/tmp/other-lsp" });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /did not resolve exactly the packaged Vize server/);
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
  const scenario = readRepoFile(".x", "commands", "editors", "helix", "run-real-server.rs");
  const contract = readRepoFile(".x", "support", "editors", "lsp_smoke.rs");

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
  assert.match(
    scenario,
    /common::read_text\(repo\.join\("language_tools\/editors\/helix\/languages\.toml"\)\)/,
  );
  assert.match(contract, /let options = json!\(\{\}\)/);
  assert.match(contract, /document_formatting_provider != Some\(&Value::Bool\(true\)\)/);
});

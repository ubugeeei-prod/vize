// `vue.plugins` lint rules hosted inside Oxlint (#13074): one sidecar per
// Oxlint process, host-owned severities, and visible failures.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(packageDir, "../../../..");
const pluginEntry = path.join(workspaceRoot, "npm/linter/oxlint/dist/index.mjs");
const sdk = pathToFileURL(path.join(workspaceRoot, "npm/plugin-sdk/v2.js")).href;
// Oxlint reports physical paths (macOS tmpdir is a symlink).
const fixtureRoot = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-vize-plugin-rules-")),
);
const oxlint = findOxlintBin();
// Oxlint visits a Vue file through its script, so the fixture has one.
const BUTTON =
  "<script setup>\nconst label = 'Go';\n</script>\n\n<template>\n  <button :color=\"'red'\" :size=\"'big'\">{{ label }}</button>\n</template>\n";

try {
  const project = createFixture("project", "");
  const result = runOxlint(project, ["Button.vue", "Other.vue"]);
  const diagnostics = report(result.output);
  assert.deepEqual(
    diagnostics.map(({ code, message, filename }) => [code, message.split("\n")[0], filename]),
    [
      [
        "vize(plugin-errors)",
        "[@acme/design/no-raw-color] Use a token instead of 'red'. Keep the full message. (at <template>:6:11)",
        "Button.vue",
      ],
      [
        "vize(plugin-warnings)",
        "[@acme/design/no-raw-size] Avoid size 'big'. (at <template>:6:26)",
        "Button.vue",
      ],
      [
        "vize(plugin-errors)",
        "[@acme/design/no-raw-color] Use a token instead of 'red'. Keep the full message. (at <template>:6:11)",
        "Other.vue",
      ],
      [
        "vize(plugin-warnings)",
        "[@acme/design/no-raw-size] Avoid size 'big'. (at <template>:6:26)",
        "Other.vue",
      ],
    ],
    result.output,
  );
  // The wrapper transports a Vue file outside its config root. Discovery must
  // follow the authenticated original path, for scripted and scriptless SFCs.
  fs.writeFileSync(
    path.join(project, "Static.vue"),
    "<template><button :color=\"'red'\" /></template>",
  );
  const transported = runOxlint(project, ["Button.vue", "Static.vue"], true);
  assert.equal(transported.exitCode, 1, transported.output);
  assert.ok(transported.output.length > 0, transported.stderr);
  const carried = report(transported.output);
  assert.equal(carried.length, 3, transported.output);
  assert.deepEqual([...new Set(carried.map((row) => row.filename))].sort(), [
    "Button.vue",
    "Static.vue",
  ]);
  for (const row of carried.filter((row) => row.code === "vize(plugin-errors)")) {
    assert.equal(
      row.message,
      "[@acme/design/no-raw-color] Use a token instead of 'red'. Keep the full message.",
    );
  }
  // The native session evaluated the config once and its sidecar once, for both files.
  assert.equal(fs.readFileSync(path.join(project, "evaluations.log"), "utf8"), "x\nx\nx\nx\n");

  // #14780: preserve the original project plugin/config/files. The same
  // session must keep the enabled rule on Alert and both rules on Other.
  const scoped = createReportedFixture("scoped");
  const { PluginLintSession } = createRequire(import.meta.url)("@vizejs/native") as {
    PluginLintSession: new (config: string) => {
      enabled: boolean;
      lint(source: string, filename: string): unknown;
    };
  };
  const session = new PluginLintSession(path.join(scoped, "vite.config.mjs"));
  assert.equal(session.enabled, true);
  for (const [file, rules] of [
    ["src/Alert.vue", ["no-ubadge"]],
    ["src/Other.vue", ["no-ualert", "no-ubadge"]],
    ["src/Alert.vue", ["no-ubadge"]],
  ] as const) {
    const filename = path.join(scoped, file);
    assert.deepEqual(
      session.lint(fs.readFileSync(filename, "utf8"), filename),
      expectedNativePacket(filename, rules),
    );
  }
  for (const wrapper of [false, true]) {
    const observed = runOxlint(scoped, ["src/Alert.vue", "src/Other.vue"], wrapper);
    assert.equal(observed.exitCode, 1, observed.stderr);
    assert.deepEqual(report(observed.output), [
      expectedOxlintPacket("src/Alert.vue", "no-ubadge", wrapper),
      expectedOxlintPacket("src/Other.vue", "no-ualert", wrapper),
      expectedOxlintPacket("src/Other.vue", "no-ubadge", wrapper),
    ]);
  }

  // Rules disabled at the root can be enabled only by a matching entry.
  const entryOnly = createReportedFixture("entry-only");
  const config = path.join(entryOnly, "vite.config.mjs");
  fs.writeFileSync(
    config,
    fs
      .readFileSync(config, "utf8")
      .replace(
        "'team/no-ualert': 'error', 'team/no-ubadge': 'error'",
        "'team/no-ualert': 'off', 'team/no-ubadge': 'off'",
      )
      .replace("files: ['src/Alert.vue']", "basePath: 'src', files: ['*.vue', '!Other.vue']")
      .replace("'team/no-ualert': 'off' } },", "'team/no-ualert': 'warn' } },"),
  );
  const entrySession = new PluginLintSession(config);
  assert.equal(entrySession.enabled, true);
  for (const [file, rules] of [
    ["src/Other.vue", []],
    ["src/Alert.vue", ["no-ualert"]],
    ["src/Other.vue", []],
  ] as const) {
    const filename = path.join(entryOnly, file);
    assert.deepEqual(
      entrySession.lint(fs.readFileSync(filename, "utf8"), filename),
      expectedNativePacket(filename, rules, "warning"),
    );
  }

  const failing = createFixture("failing", 'throw new Error("rule-specificreason");');
  const failed = report(runOxlint(failing, ["Button.vue"]).output);
  assert.deepEqual(
    failed.map(({ code, message }) => [code, message]),
    [
      [
        "vize(plugin-errors)",
        `[plugin/rule-failed] @acme/design @acme/design/no-raw-color: ${path.join(failing, "Button.vue")}: rule-specificreason`,
      ],
    ],
  );
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

console.log("oxlint-plugin-vize plugin rule tests passed!");

function createFixture(name: string, failure: string): string {
  const fixture = path.join(fixtureRoot, name);
  fs.mkdirSync(fixture, { recursive: true });
  fs.mkdirSync(path.join(fixture, "node_modules/oxlint/bin"), { recursive: true });
  fs.symlinkSync(oxlint, path.join(fixture, "node_modules/oxlint/bin/oxlint"));
  const log = JSON.stringify(path.join(fixture, "evaluations.log"));
  fs.writeFileSync(
    path.join(fixture, "vite.config.mjs"),
    `import { appendFileSync } from "node:fs";
import { defineVizePlugin } from ${JSON.stringify(sdk)};
appendFileSync(${log}, "x\\n");
setInterval(() => {}, 1000);
const design = defineVizePlugin({
  apiVersion: 2, stability: "experimental", name: "@acme/design", version: "1.0.0",
  setup(api) {
    api.lint.rule({
      id: "no-raw-color",
      meta: { messages: { raw: "Use a token instead of {value}. Keep the full message." }, defaultLevel: "error" },
      visit: ["ui.bind"],
      run(context) {
        ${failure}
        for (const node of context.nodes)
          if (node.name === "color") context.report({ node, messageId: "raw", data: { value: node.value } });
      },
    });
    api.lint.rule({
      id: "no-raw-size",
      meta: { messages: { raw: "Avoid size {value}." }, defaultLevel: "warn" },
      visit: ["ui.bind"],
      run(context) {
        for (const node of context.nodes)
          if (node.name === "size") context.report({ node, messageId: "raw", data: { value: node.value } });
      },
    });
  },
});
export default { vue: { plugins: [design()] } };
`,
  );
  fs.writeFileSync(
    path.join(fixture, ".oxlintrc.json"),
    JSON.stringify(
      {
        jsPlugins: [pluginEntry],
        settings: { vize: { helpLevel: "none", preset: "incremental", pluginRules: true } },
        rules: { "vize/plugin-errors": "error", "vize/plugin-warnings": "warn" },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(path.join(fixture, "Button.vue"), BUTTON);
  fs.writeFileSync(path.join(fixture, "Other.vue"), BUTTON);
  return fixture;
}

function report(output: string): Array<{ code: string; message: string; filename: string }> {
  const parsed = JSON.parse(output) as {
    diagnostics: Array<{ code: string; message: string; filename: string }>;
  };
  return parsed.diagnostics.sort(
    (left, right) =>
      left.filename.localeCompare(right.filename) || left.code.localeCompare(right.code),
  );
}

function findOxlintBin(): string {
  const pnpmStoreDir = path.join(workspaceRoot, "node_modules", ".pnpm");
  const candidate = fs
    .readdirSync(pnpmStoreDir)
    .filter((entry) => entry.startsWith("oxlint@"))
    .sort((left, right) => right.localeCompare(left))
    .map((entry) => path.join(pnpmStoreDir, entry, "node_modules", "oxlint", "bin", "oxlint"))
    .find((entry) => fs.existsSync(entry));
  if (!candidate) throw new Error(`Unable to locate the oxlint binary in ${pnpmStoreDir}`);
  return candidate;
}

function runOxlint(
  fixture: string,
  files: string[],
  wrapper = false,
): { exitCode: number; output: string; stderr: string } {
  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  const result = spawnSync(
    wrapper ? process.execPath : oxlint,
    [
      ...(wrapper ? [path.join(workspaceRoot, "npm/linter/oxlint/bin/oxlint-vize")] : []),
      "-c",
      ".oxlintrc.json",
      "-f",
      "json",
      ...files,
    ],
    {
      cwd: fixture,
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60_000,
    },
  );
  if (result.error) throw result.error;
  return {
    exitCode: result.status ?? 1,
    output: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

function createReportedFixture(name: string): string {
  const fixture = createFixture(name, "");
  const inputs = path.join(
    workspaceRoot,
    "tests/_fixtures/differential/linter/plugin-session-entry-scopes-14780",
  );
  for (const file of ["rule.mjs", "vite.config.mjs", "src/Alert.vue", "src/Other.vue"]) {
    const destination = path.join(fixture, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(inputs, `${file}.txt`), destination);
  }
  const config = JSON.parse(fs.readFileSync(path.join(inputs, ".oxlintrc.json.txt"), "utf8"));
  config.jsPlugins = [pluginEntry];
  fs.writeFileSync(path.join(fixture, ".oxlintrc.json"), JSON.stringify(config));
  fs.mkdirSync(path.join(fixture, "node_modules/@vizejs"), { recursive: true });
  fs.symlinkSync(
    path.join(workspaceRoot, "npm/plugin-sdk"),
    path.join(fixture, "node_modules/@vizejs/plugin-sdk"),
    "junction",
  );
  return fixture;
}

function expectedNativePacket(filename: string, rules: readonly string[], severity = "error") {
  return {
    filename,
    errorCount: severity === "error" ? rules.length : 0,
    warningCount: severity === "warning" ? rules.length : 0,
    diagnostics: rules.map((rule) => {
      const alert = rule === "no-ualert";
      return {
        rule: `team/${rule}`,
        severity,
        message: alert ? "Use Alert." : "Use Badge.",
        help: null,
        fix: null,
        location: {
          start: { line: 4, column: alert ? 11 : 35, offset: alert ? 58 : 82 },
          end: { line: 4, column: alert ? 35 : 45, offset: alert ? 82 : 92 },
        },
      };
    }),
  };
}

function expectedOxlintPacket(filename: string, rule: string, wrapper: boolean) {
  const alert = rule === "no-ualert";
  return {
    message: `[team/${rule}] ${alert ? "Use Alert." : "Use Badge."}${wrapper ? "" : ` (at <template>:4:${alert ? 11 : 35})`}`,
    code: "vize(plugin-errors)",
    severity: "error",
    filename,
    labels: [
      {
        span: wrapper
          ? {
              offset: alert ? 58 : 82,
              length: alert ? 24 : 10,
              line: 4,
              column: alert ? 11 : 35,
            }
          : { offset: 16, length: 0, line: 2, column: 2 },
      },
    ],
  };
}

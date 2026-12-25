import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resetFixtureDir } from "./test-support/fixture-dir.ts";
import {
  corpus as attributeCorpus,
  referenceFor as attributeReference,
  presentation as attributePresentation,
  sourceFor as attributeSource,
  type AttributeCase,
} from "../../../../tests/tooling/support/patina-attribute-ignore-contract.ts";

const packageDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(packageDir, "../../../..");
const pluginEntry = path.join(workspaceRoot, "linter/adapters/oxlint/dist/index.mjs");
const fixtureDir = path.join(
  workspaceRoot,
  "target",
  "vize-tests",
  "oxlint-plugin-vize-casing-options-test",
);
const configPath = path.join(fixtureDir, ".oxlintrc.json");
const vuePath = path.join(fixtureDir, "Casing.vue");
const selfClosingPath = path.join(fixtureDir, "SelfClosing.vue");
const ruleOptionsPath = path.join(fixtureDir, "RuleOptions.vue");
const oxlintEnv = { ...process.env };
delete oxlintEnv.GITHUB_ACTIONS;

function findOxlintBin() {
  const pnpmStoreDir = path.join(workspaceRoot, "node_modules", ".pnpm");
  const candidates = fs
    .readdirSync(pnpmStoreDir)
    .filter((entry) => entry.startsWith("oxlint@"))
    .sort((left, right) => right.localeCompare(left))
    .map((entry) => path.join(pnpmStoreDir, entry, "node_modules", "oxlint", "bin", "oxlint"))
    .filter((entry) => fs.existsSync(entry));
  const match = candidates[0];
  if (match == null) {
    throw new Error(`Unable to locate the oxlint binary in ${pnpmStoreDir}`);
  }
  return match;
}

function runOxlint(args: readonly string[]) {
  let output = "";
  let exitCode = 0;
  try {
    output = String(
      execFileSync(findOxlintBin(), args, {
        cwd: fixtureDir,
        encoding: "utf8",
        env: oxlintEnv,
        stdio: "pipe",
      }),
    );
  } catch (error) {
    const execError = error as {
      status?: number;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
    };
    exitCode = execError.status ?? 1;
    output = String(execError.stdout ?? "") + String(execError.stderr ?? "");
  }
  return { exitCode, output: normalizeOutput(output) };
}

function normalizeOutput(output: string): string {
  return output
    .replace(/^WARNING: JS plugins are experimental and not subject to semver\.\n/gmu, "")
    .replace(
      /^Breaking changes are possible while JS plugins support is under development\.\n/gmu,
      "",
    )
    .trim();
}

resetFixtureDir(fixtureDir);
fs.writeFileSync(
  configPath,
  JSON.stringify(
    {
      plugins: ["vue"],
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "none", preset: "incremental" } },
      rules: {
        "no-unused-vars": "off",
        "vize/vue/component-name-in-template-casing": ["error", "kebab-case"],
        "vize/script/custom-event-name-casing": ["error", "kebab-case"],
      },
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  vuePath,
  `<template>
  <my-widget />
  <MyWidget />
</template>

<script setup lang="ts">
import MyWidget from './MyWidget.vue';

const emit = defineEmits<{ 'keep-original': []; keepOriginal: [] }>();

emit('keep-original');
emit('keepOriginal');
</script>
`,
);

const run = runOxlint(["-c", ".oxlintrc.json", "-f", "json", "Casing.vue"]);
assert.notEqual(run.exitCode, 0, "kebab-case violations should fail lint");
assert.doesNotMatch(run.output, /does not accept options/u);
const payload = JSON.parse(run.output) as {
  diagnostics: Array<{ code: string; message: string }>;
};
assert.equal(
  payload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/component-name-in-template-casing)",
  ).length,
  1,
);
assert.equal(
  payload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(script/custom-event-name-casing)",
  ).length,
  1,
);
assert.match(
  payload.diagnostics.map((diagnostic) => diagnostic.message).join("\n"),
  /Custom event name 'keepOriginal' is not kebab-case/u,
);

fs.writeFileSync(
  configPath,
  JSON.stringify(
    {
      plugins: ["vue"],
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "none", preset: "incremental" } },
      rules: {
        "vize/vue/html-self-closing": [
          "error",
          {
            html: {
              void: "any",
              normal: "never",
              component: "any",
            },
            svg: "any",
            math: "any",
          },
        ],
      },
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  selfClosingPath,
  `<template>
  <img>
  <div />
  <MyWidget></MyWidget>
  <svg><path></path></svg>
  {{ ready }}
</template>

<script setup lang="ts">
const ready = true;
</script>
`,
);

const selfClosingRun = runOxlint(["-c", ".oxlintrc.json", "-f", "json", "SelfClosing.vue"]);
assert.notEqual(selfClosingRun.exitCode, 0, "html-self-closing violations should fail lint");
assert.doesNotMatch(selfClosingRun.output, /does not accept options/u);
const selfClosingPayload = JSON.parse(selfClosingRun.output) as {
  diagnostics: Array<{ code: string; message: string }>;
};
assert.equal(
  selfClosingPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/html-self-closing)",
  ).length,
  1,
);
assert.match(
  selfClosingPayload.diagnostics.map((diagnostic) => diagnostic.message).join("\n"),
  /Element must not use self-closing syntax/u,
);

fs.writeFileSync(
  configPath,
  JSON.stringify(
    {
      plugins: ["vue"],
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "none", preset: "incremental" } },
      rules: {
        "vize/vue/no-mutating-props": ["error", { shallowOnly: true }],
        "vize/vue/sfc-element-order": [
          "error",
          { order: ["template", "script:not([setup])", "script[setup]", "style"] },
        ],
        "vize/vue/v-on-event-hyphenation": ["error", "never"],
        "vize/vue/v-bind-style": ["error", "longform"],
        "vize/vue/v-on-style": ["error", "longform"],
        "vize/vue/v-slot-style": [
          "error",
          { atComponent: "longform", default: "v-slot", named: "longform" },
        ],
        "vize/vue/html-quotes": ["error", "single", { avoidEscape: true }],
        "vize/vue/mustache-interpolation-spacing": ["error", "never"],
        "vize/vue/attribute-hyphenation": ["error", "never"],
      },
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  ruleOptionsPath,
  `<template>
  <MyWidget :modelValue="props.count" my-prop="value" @my-event="handler" title="don't" />
  <MyWidget #default="slot">{{ slot.item }}</MyWidget>
  <MyWidget><template #header>Header</template></MyWidget>
</template>

<script setup lang="ts">
const props = defineProps<{ count: number; profile: { name: string } }>();
props.profile.name = 'Ada';
props.count = 1;
</script>

<script lang="ts">
export default {};
</script>

<style></style>
`,
);

const ruleOptionsRun = runOxlint(["-c", ".oxlintrc.json", "-f", "json", "RuleOptions.vue"]);
assert.notEqual(ruleOptionsRun.exitCode, 0, "configured Vue rule options should fail lint");
assert.doesNotMatch(ruleOptionsRun.output, /does not accept options/u);
const ruleOptionsPayload = JSON.parse(ruleOptionsRun.output) as {
  diagnostics: Array<{ code: string; message: string }>;
};
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/no-mutating-props)",
  ).length,
  1,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/sfc-element-order)",
  ).length,
  1,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/v-on-event-hyphenation)",
  ).length,
  1,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/v-bind-style)",
  ).length,
  1,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter((diagnostic) => diagnostic.code === "vize(vue/v-on-style)")
    .length,
  1,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/v-slot-style)",
  ).length,
  2,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter((diagnostic) => diagnostic.code === "vize(vue/html-quotes)")
    .length,
  4,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/mustache-interpolation-spacing)",
  ).length,
  2,
);
assert.equal(
  ruleOptionsPayload.diagnostics.filter(
    (diagnostic) => diagnostic.code === "vize(vue/attribute-hyphenation)",
  ).length,
  1,
);

const eventSource = fs.readFileSync(
  path.join(
    workspaceRoot,
    "tests/_fixtures/differential/linter/v-on-event-ignore-6097/ColorPalette.vue.txt",
  ),
  "utf8",
);
const eventPath = path.join(fixtureDir, "EventIgnore.vue");
fs.writeFileSync(eventPath, eventSource);
function eventFindings(options: "always" | { ignore: string[] }) {
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "full", preset: "incremental" } },
      rules: { "vize/vue/v-on-event-hyphenation": ["warn", options] },
    }),
  );
  const result = runOxlint(["--config", configPath, "--format", "json", eventPath]);
  assert.equal(result.exitCode, 0, result.output);
  const payload = JSON.parse(result.output) as {
    diagnostics: Array<{ code: string; message: string }>;
  };
  assert.ok(
    payload.diagnostics.every((finding) => finding.code === "vize(vue/v-on-event-hyphenation)"),
  );
  assert.equal(fs.readFileSync(eventPath, "utf8"), eventSource);
  return payload.diagnostics;
}
const eventOriginal = eventFindings("always");
assert.equal(eventOriginal.length, 2);
assert.match(eventOriginal[0]!.message, /update:model-value/u);
assert.match(eventOriginal[1]!.message, /row-click/u);
assert.deepEqual(eventFindings({ ignore: ["update:"] }), eventOriginal.slice(1));
assert.deepEqual(eventFindings({ ignore: [] }), eventOriginal);
assert.deepEqual(eventFindings({ ignore: ["Update:"] }), eventOriginal);
assert.deepEqual(eventFindings({ ignore: ["update:*"] }), eventOriginal);
console.log("✅ oxlint-plugin-vize casing option tests passed!");

// Run the genuine packed plugin/host over the original registered SFCs. Native
// and CLI tests own complete authored spans and edits. Direct-host labels keep
// their existing carrier boundary: retain every raw field and prove that an
// ignore removes only the independently identified findings, without claiming
// template-coordinate support for that host.
interface AttributeHostFinding {
  code: string;
  message: string;
  severity: string;
  filename: string;
}
function attributeFindings(row: AttributeCase, options: unknown[]) {
  const source = attributeSource(row);
  const selected = path.join(fixtureDir, row.filename);
  fs.writeFileSync(selected, source);
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      plugins: ["vue"],
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "none", preset: "incremental" } },
      rules: { "no-unused-vars": "off", "vize/vue/attribute-hyphenation": ["warn", ...options] },
    }),
  );
  const result = runOxlint(["--config", configPath, "--format", "json", row.filename]);
  console.log(
    "vize-attribute-ignore-oxlint " + JSON.stringify({ id: row.id, source, options, ...result }),
  );
  assert.equal(result.exitCode, 0, result.output);
  assert.equal(fs.readFileSync(selected, "utf8"), source);
  const payload = JSON.parse(result.output) as { diagnostics: AttributeHostFinding[] };
  assert.deepEqual(
    payload.diagnostics.map(({ code, message, severity, filename }) => ({
      code,
      message,
      severity,
      filename,
    })),
    attributeReference(row).verify[0]!.messages.map((finding) => ({
      code: "vize(vue/attribute-hyphenation)",
      severity: "warning",
      filename: row.filename,
      message: `${attributePresentation(finding).message} (at <template>:${finding.line}:${finding.column})`,
    })),
    row.id,
  );
  return payload.diagnostics;
}
const attributeBaselines = new Map<
  string,
  { row: AttributeCase; findings: AttributeHostFinding[] }
>();
for (const id of ["always-default", "never-default"]) {
  const row = attributeCorpus.valid.find((row) => row.id === id)!;
  attributeBaselines.set(row.policy as string, {
    row,
    findings: attributeFindings(row, [row.policy]),
  });
}
for (const row of attributeCorpus.valid) {
  const style = typeof row.policy === "string" ? row.policy : (row.policy.style ?? "always");
  const baseline = attributeBaselines.get(style)!;
  const original = attributeReference(baseline.row).verify[0]!.messages;
  const retained = attributeReference(row).verify[0]!.messages.map((finding) => {
    const index = original.findIndex(
      (candidate) =>
        candidate.line === finding.line &&
        candidate.column === finding.column &&
        candidate.endLine === finding.endLine &&
        candidate.endColumn === finding.endColumn &&
        candidate.messageId === finding.messageId,
    );
    assert.notEqual(
      index,
      -1,
      "independent finding belongs to the unchanged source/style baseline",
    );
    return baseline.findings[index];
  });
  const forms =
    typeof row.policy === "string"
      ? [[row.policy]]
      : [[row.policy], [style, { ignore: row.policy.ignore ?? [] }]];
  for (const options of forms) assert.deepEqual(attributeFindings(row, options), retained, row.id);
}

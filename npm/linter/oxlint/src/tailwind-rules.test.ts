// The Tailwind design-system rules through Oxlint, against a real Tailwind v4
// project: a theme value, an `@utility` and an `@custom-variant` must be known,
// a typo must not, and two padding classes in one list must conflict.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { resetFixtureDir } from "./test-support/fixture-dir.ts";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = path.resolve(packageDir, "../../..");
const pluginEntry = path.join(packageDir, "dist/index.mjs");
const cliEntry = path.join(packageDir, "dist/cli.mjs");
const projectSource = path.join(packageDir, "src/test-support/tailwind-v4");
const fixtureDir = path.join(workspaceRoot, "target/vize-tests/oxlint-plugin-vize-tailwind-rules");
const store = path.join(workspaceRoot, "node_modules", ".pnpm");

/** A Tailwind v4 package from the workspace install (`@nuxt/ui` depends on it). */
function storePackage(name: string): string | undefined {
  const prefix = `${name.replace("/", "+")}@4.`;
  const entry = fs.existsSync(store)
    ? fs
        .readdirSync(store)
        .filter((candidate) => candidate.startsWith(prefix))
        .sort()
        .at(-1)
    : undefined;
  const dir = entry && path.join(store, entry, "node_modules", name);
  return dir && fs.existsSync(dir) ? dir : undefined;
}

const tailwind = {
  tailwindcss: storePackage("tailwindcss"),
  "@tailwindcss/node": storePackage("@tailwindcss/node"),
};
const skip =
  tailwind.tailwindcss && tailwind["@tailwindcss/node"]
    ? false
    : "the workspace install has no Tailwind v4 packages";

function findOxlintBin(): string {
  const match = fs
    .readdirSync(store)
    .filter((entry) => entry.startsWith("oxlint@"))
    .sort((left, right) => right.localeCompare(left))
    .map((entry) => path.join(store, entry, "node_modules", "oxlint", "bin", "oxlint"))
    .find((entry) => fs.existsSync(entry));
  assert.ok(match, `Unable to locate the oxlint binary in ${store}`);
  return match;
}

/** Copy the project and link the workspace's Tailwind install into it. */
function prepareProject(
  settings: Record<string, unknown>,
  rules: Record<string, unknown> = {},
): void {
  resetFixtureDir(fixtureDir);
  fs.cpSync(projectSource, fixtureDir, { recursive: true });
  for (const [name, installed] of Object.entries(tailwind)) {
    const link = path.join(fixtureDir, "node_modules", name);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(fs.realpathSync(installed!), link, "dir");
  }
  const oxlint = path.join(fixtureDir, "node_modules/oxlint/bin/oxlint");
  fs.mkdirSync(path.dirname(oxlint), { recursive: true });
  fs.symlinkSync(findOxlintBin(), oxlint);
  fs.writeFileSync(
    path.join(fixtureDir, ".oxlintrc.json"),
    JSON.stringify({
      plugins: ["vue"],
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "none", preset: "incremental", ...settings } },
      rules: {
        "vize/ecosystem/tailwind-no-unknown-classes": ["error", { ignore: ["^js-"] }],
        "vize/ecosystem/tailwind-no-conflicting-classes": "error",
        "vize/ecosystem/tailwind-no-deprecated-classes": "error",
        "vize/ecosystem/tailwind-enforce-canonical-classes": "error",
        ...rules,
      },
    }),
  );
}

function lint(
  file = "src/components/Card.vue",
  host: "oxlint" | "oxlint-vize" = "oxlint",
): Array<{ code: string; message: string }> {
  let output: string;
  try {
    const args = ["-c", ".oxlintrc.json", "-f", "json", file];
    output = execFileSync(
      host === "oxlint" ? findOxlintBin() : process.execPath,
      host === "oxlint" ? args : [cliEntry, ...args],
      { cwd: fixtureDir, encoding: "utf8", stdio: "pipe" },
    );
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string };
    output = `${failure.stdout ?? ""}${failure.stderr ?? ""}`;
  }
  const json = output.slice(output.indexOf("{"));
  return (JSON.parse(json) as { diagnostics: Array<{ code: string; message: string }> })
    .diagnostics;
}

void test(
  "theme values, @utility and @custom-variant are known; typos and overrides are reported",
  { skip },
  () => {
    prepareProject({ tailwind: { entry: "src/app.css", callees: ["tw"] } });
    const messages = lint()
      .filter((diagnostic) => /tailwind-no-(unknown|conflicting)-classes/u.test(diagnostic.code))
      .map(
        (diagnostic) => `${diagnostic.code} ${diagnostic.message.replace(/ \(at [^)]*\)$/u, "")}`,
      )
      .sort();
    assert.deepEqual(messages, [
      "vize(ecosystem/tailwind-no-conflicting-classes) `p-4` overrides `p-2`: both set `padding`",
      "vize(ecosystem/tailwind-no-unknown-classes) Unknown Tailwind CSS class `rounded-wer`",
    ]);
  },
);

void test("a missing entry is reported once instead of guessing", { skip }, () => {
  prepareProject({ tailwind: { entry: "src/missing.css" } });
  const notices = lint().filter((diagnostic) => diagnostic.message.includes("checks are skipped"));
  assert.equal(notices.length, 1, JSON.stringify(notices));
  assert.match(notices[0]!.message, /`src\/missing\.css` was not found/u);
});

void test("legacy names and arbitrary values get Tailwind's own spelling", { skip }, () => {
  prepareProject({ tailwind: { entry: "src/app.css" } });
  // A template-only SFC needs the public CLI's original-source carrier: raw
  // Oxlint has no script Program on which to invoke a JavaScript plugin.
  const messages = lint("src/components/Legacy.vue", "oxlint-vize")
    .filter((diagnostic) => diagnostic.code.startsWith("vize(ecosystem/tailwind-"))
    .map((diagnostic) => `${diagnostic.code} ${diagnostic.message.replace(/ \(at [^)]*\)$/u, "")}`)
    .sort();
  assert.deepEqual(messages, [
    "vize(ecosystem/tailwind-enforce-canonical-classes) `flex-grow` is written `grow` in Tailwind CSS",
    "vize(ecosystem/tailwind-enforce-canonical-classes) `p-[16px]` is written `p-4` in Tailwind CSS",
    "vize(ecosystem/tailwind-no-deprecated-classes) `flex-grow` is a legacy Tailwind CSS class; use `grow`",
  ]);
});

const layoutRules = {
  "vize/ecosystem/tailwind-enforce-consistent-class-order": "error",
  "vize/ecosystem/tailwind-enforce-consistent-line-wrapping": [
    "error",
    { printWidth: 80, classesPerLine: 2 },
  ],
};

void test(
  "oxlint-vize diagnoses template-only Tailwind order and configured wrapping",
  { skip },
  () => {
    prepareProject({ tailwind: { entry: "src/app.css", callees: ["tw"] } }, layoutRules);
    const codes = lint("src/components/Fixes.vue", "oxlint-vize").map(
      (diagnostic) => diagnostic.code,
    );
    for (const rule of [
      "no-deprecated-classes",
      "enforce-canonical-classes",
      "enforce-consistent-class-order",
      "enforce-consistent-line-wrapping",
    ]) {
      assert.ok(codes.includes(`vize(ecosystem/tailwind-${rule})`), `${rule}: ${codes.join(", ")}`);
    }
    assert.ok(!codes.includes("vize(ecosystem/tailwind-no-unknown-classes)"));
  },
);

void test(
  "ESLint fixes all four rules on unsaved template text and reaches a stable result",
  { skip },
  async () => {
    prepareProject({ tailwind: { entry: "src/app.css", callees: ["tw"] } }, layoutRules);
    const require = createRequire(import.meta.url);
    const { Linter } = require("eslint");
    const parser = require("vue-eslint-parser");
    const { default: plugin } = await import("../dist/eslint.mjs");
    const filename = path.join(fixtureDir, "src/components/Fixes.vue");
    // Exercise attribute columns after astral text in the unsaved buffer.
    const source = fs.readFileSync(filename, "utf8").replace("😀\n  <div", "😀<div");
    const authored = JSON.parse(fs.readFileSync(path.join(fixtureDir, ".oxlintrc.json"), "utf8"));
    const config = [
      {
        files: ["**/*.vue"],
        languageOptions: { parser },
        plugins: { vize: plugin },
        settings: authored.settings,
        rules: authored.rules,
      },
    ];
    const linter = new Linter({ cwd: workspaceRoot });
    const messages = linter.verify(source, config, { filename });
    for (const rule of [
      "no-deprecated-classes",
      "enforce-canonical-classes",
      "enforce-consistent-class-order",
      "enforce-consistent-line-wrapping",
    ]) {
      assert.ok(
        messages.some(
          (message: { ruleId: string }) => message.ruleId === `vize/ecosystem/tailwind-${rule}`,
        ),
        rule,
      );
    }
    for (const message of messages) {
      assert.ok(message.fix, JSON.stringify(message));
      if (/tailwind-(no-deprecated|enforce-canonical)-classes$/u.test(message.ruleId)) {
        assert.equal(message.endLine, message.line);
        const target = source
          .split("\n")
          [message.line - 1]!.slice(message.column - 1, message.endColumn - 1);
        assert.ok(["flex-grow", "hover:flex-grow", "p-[16px]"].includes(target), target);
      }
    }
    // Keep the physical file different: fixes must use the complete unsaved source.
    fs.writeFileSync(filename, "<template><div /></template>\n");
    const expected = `<template>
  😀<div class="
    flex grow
    p-4 text-sm
  " :class="tw('flex p-4 text-sm')">Card</div>
  <div :class="{ 'hover:grow': active, 'p-4': !active }" />
</template>
`;
    const fixed = linter.verifyAndFix(source, config, { filename });
    assert.equal(fixed.fixed, true);
    assert.equal(fixed.output, expected);
    assert.deepEqual(fixed.messages, []);
    const again = linter.verifyAndFix(fixed.output, config, { filename });
    assert.equal(again.fixed, false);
    assert.equal(again.output, expected);
    assert.deepEqual(again.messages, []);
    assert.equal(fs.readFileSync(filename, "utf8"), "<template><div /></template>\n");
  },
);

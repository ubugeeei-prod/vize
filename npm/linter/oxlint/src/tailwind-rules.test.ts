// The Tailwind design-system rules through Oxlint, against a real Tailwind v4
// project: a theme value, an `@utility` and an `@custom-variant` must be known,
// a typo must not, and two padding classes in one list must conflict.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { resetFixtureDir } from "./test-support/fixture-dir.ts";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = path.resolve(packageDir, "../../..");
const pluginEntry = path.join(packageDir, "dist/index.mjs");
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
function prepareProject(settings: Record<string, unknown>): void {
  resetFixtureDir(fixtureDir);
  fs.cpSync(projectSource, fixtureDir, { recursive: true });
  for (const [name, installed] of Object.entries(tailwind)) {
    const link = path.join(fixtureDir, "node_modules", name);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(fs.realpathSync(installed!), link, "dir");
  }
  fs.writeFileSync(
    path.join(fixtureDir, ".oxlintrc.json"),
    JSON.stringify({
      plugins: ["vue"],
      jsPlugins: [pluginEntry],
      settings: { vize: { helpLevel: "none", preset: "incremental", ...settings } },
      rules: {
        "vize/ecosystem/tailwind-no-unknown-classes": ["error", { ignore: ["^js-"] }],
        "vize/ecosystem/tailwind-no-conflicting-classes": "error",
      },
    }),
  );
}

function lint(): Array<{ code: string; message: string }> {
  let output: string;
  try {
    output = execFileSync(
      findOxlintBin(),
      ["-c", ".oxlintrc.json", "-f", "json", "src/components/Card.vue"],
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
      .filter((diagnostic) => diagnostic.code.startsWith("vize(ecosystem/tailwind-"))
      .map(
        (diagnostic) =>
          `${diagnostic.code} ${diagnostic.message.replace(/ \(at [^)]*\)$/u, "")}`,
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

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

import { sourceLibraryNames } from "../../tools/support/lib/packages.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

test("the registered Babel package is published and smoked with the native compiler", () => {
  const workflow = read(".github/workflows/release.yml");
  const packages = workflow.match(/^  RELEASE_JS_PACKAGES: (.+)$/m)?.[1].split(" ");
  const smokePackages = read(".github/workflows/06-native-smoke.yml")
    .match(/^  RELEASE_JS_PACKAGES: (.+)$/m)?.[1]
    .split(" ");
  assert.ok(packages && smokePackages, "both package inventories are required");
  assert.equal(packages.includes("npm/builder/babel"), true, "the registered plugin is released");
  assert.deepEqual(
    smokePackages,
    packages,
    "release preserves the complete native runtime package inventory",
  );
  const build = read(".github/actions/release-build-packages/action.yml");
  assert.ok(
    build.includes("--filter './npm/builder/babel...'"),
    "release builds install the Babel package graph",
  );
  assert.ok(
    build.includes("vp run --filter './npm/builder/babel' build"),
    "both Babel entrypoints and declarations are built",
  );
  assert.match(
    build,
    /^          npm\/builder\/babel$/m,
    "the built Babel package enters the npm artifact",
  );
  for (const source of sourceLibraryNames.map((name) => `npm/lib/${name}`)) {
    assert.equal(packages.includes(source), false, "unpublished sources cannot block npm release");
  }
  const action = parse(build);
  const artifact = action.runs.steps.find((step: { uses?: string }) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.ok(
    artifact?.with.path
      .split(/\r?\n/)
      .map((entry: string) => entry.trim())
      .includes("npm/lib/*"),
    "every modular source archive remains a build artifact",
  );
  assert.ok(
    build.includes("node tools/commands/lib/build.ts --all"),
    "every registered source archive is generated",
  );
  const babel = JSON.parse(read("npm/builder/babel/package.json"));
  const native = JSON.parse(read("npm/native/package.json"));
  assert.equal(
    babel.version,
    native.version,
    "the release stamp starts with matching package versions",
  );
  assert.equal(babel.dependencies["@vizejs/native"], "workspace:*");
});

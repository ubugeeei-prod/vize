import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  type MatrixProject,
  typecheckCorpusGlobs,
  typecheckSourceTsconfig,
} from "../../tools/support/compat/fixtures/tool-matrix-command.ts";
import { collectVueInputPaths } from "../../tools/support/compat/fixtures/tool-matrix-inputs.ts";
import { typecheckUnits } from "../../tools/support/compat/fixtures/typecheck-targets.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const registryPath = path.join(root, "tests", "_fixtures", "vue-ecosystem-fixtures.json");

const expectedCorpus = {
  "vue-vben-admin": ["playground/src/**/*.vue"],
  hoppscotch: ["packages/hoppscotch-common/src/**/*.vue"],
  "element-plus": ["packages/**/*.vue", "ssr-testing/**/*.vue"],
  "reka-ui": ["packages/core/**/*.vue"],
  primevue: ["packages/primevue/src/**/*.vue"],
  "primevue-volt": ["apps/volt/**/*.vue"],
  "primevue-showcase": ["apps/showcase/**/*.vue"],
} as const;

test("typecheck corpus globs pin the tsconfig-owned Vue sources", () => {
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8")) as {
    projects: Array<{
      id: string;
      typecheckPerformance?: { corpusGlobs?: string[] };
    }>;
  };
  const actual = Object.fromEntries(
    registry.projects
      .filter((project) => project.typecheckPerformance?.corpusGlobs != null)
      .map((project) => [project.id, project.typecheckPerformance?.corpusGlobs]),
  );
  assert.deepEqual(actual, expectedCorpus);
});

test("Buefy checks the library and docs with their own configs and built workspace types", () => {
  type Project = MatrixProject & {
    id: string;
    fixturePath: string;
    typecheckSetup?: {
      enabled: boolean;
      lockfile: string;
      prepare: string[];
      requiredOutputs: string[];
    };
  };
  const { projects } = JSON.parse(fs.readFileSync(registryPath, "utf8")) as { projects: Project[] };
  const project = projects.find(({ id }) => id === "buefy");
  assert.ok(project);
  const units = typecheckUnits(project);
  assert.deepEqual(
    units.map((unit) => [unit.id, typecheckSourceTsconfig(unit), typecheckCorpusGlobs(unit)]),
    [
      ["buefy", "packages/buefy/tsconfig.json", ["packages/buefy/src/**/*.vue"]],
      ["buefy@docs", "packages/docs/tsconfig.json", ["packages/docs/src/**/*.vue"]],
    ],
  );
  assert.ok(project.typecheckSetup?.enabled);
  assert.equal(project.typecheckSetup.lockfile, "package-lock.json");
  assert.deepEqual(project.typecheckSetup.prepare, [
    "npm",
    "run",
    "build:dts",
    "--workspace=buefy",
  ]);
  assert.ok(project.typecheckSetup.requiredOutputs.includes("packages/buefy/dist/buefy.d.ts"));

  // When hydrated, every original Vue input must belong to exactly one target.
  assert.deepEqual(project.vueGlobs, ["**/*.vue"]);
  const fixture = path.resolve(root, project.fixturePath);
  if (fs.existsSync(path.join(fixture, "package.json"))) {
    const inputs = units.flatMap((unit) =>
      collectVueInputPaths(fixture, typecheckCorpusGlobs(unit)),
    );
    assert.deepEqual(inputs.sort(), collectVueInputPaths(fixture, project.vueGlobs).sort());
  }
});

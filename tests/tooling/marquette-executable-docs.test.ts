import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { markdownRecipes } from "../../tools/support/documentation/markdown-recipes.ts";
import { planSourceChecks } from "../../tools/support/compat/github/plan-source-checks.ts";
import {
  planAffectedJs,
  readJsWorkspace,
} from "../../tools/support/compat/github/plan-affected-js.ts";

const root = resolve(import.meta.dirname, "../..");
const read = (file: string): unknown =>
  JSON.parse(readFileSync(resolve(root, file), "utf8")) as unknown;
function object(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
}
function namedCase(file: string, name: string): Record<string, unknown> {
  const document = read(`tests/fixtures/test-run-evidence/${file}`);
  object(document);
  assert.ok(Array.isArray(document.cases));
  const result: unknown = document.cases.find((row: unknown) => {
    object(row);
    return row.name === name;
  });
  object(result);
  return result;
}

void test("all nine actual README modules have unique complete source identities", () => {
  const recipes = markdownRecipes(readFileSync(resolve(root, "npm/marquette/README.md"), "utf8"));
  assert.equal(recipes.length, 9);
  assert.equal(new Set(recipes.map(({ filename }) => filename)).size, 9);
  assert.ok(
    recipes.some(({ source }) => source.includes('"@vizejs/marquette/native-build/admission"')),
  );
  assert.ok(recipes.some(({ source }) => source.includes('"@vizejs/marquette/navigation/links"')));
});

void test("unnamed, duplicated, empty, and traversal recipe packets fail closed", () => {
  const named = '```ts filename="one.ts"\nexport const value = 1;\n```';
  for (const source of [
    "```ts\nexport const value = 1;\n```",
    `${named}\n${named}`,
    '```ts filename="empty.ts"\n\n```',
    '```ts filename="../escaped.ts"\nexport const value = 1;\n```',
    `  ${named.replaceAll("\n", "\n  ")}`,
    named.replaceAll("```", "~~~"),
  ])
    assert.throws(() => markdownRecipes(source));
});

void test("documentation inputs preserve independent canonical evidence, candidate, check, and genesis fixtures", async () => {
  const inputs: unknown = await import(
    pathToFileURL(resolve(root, "npm/marquette/examples/test-run-inputs.ts")).href
  );
  object(inputs);
  assert.deepEqual(inputs.rawEvidence, read("tests/fixtures/test-run-evidence/valid.json"));
  const admission = namedCase("admission-decisions.json", "admitted-exact-candidate");
  assert.deepEqual(inputs.candidate, admission.candidate);
  assert.equal(inputs.now, admission.now);
  assert.deepEqual(
    inputs.retainedCheck,
    namedCase("check-decisions.json", "verified-release-bound-check").check,
  );
  const transitions = read("tests/fixtures/test-run-evidence/transition-decisions.json");
  object(transitions);
  object(transitions.transitions);
  assert.deepEqual(inputs.nextTransition, transitions.transitions.genesis);
  assert.equal(inputs.chainTip, null);
  assert.equal(
    inputs.expectedAdmissionId,
    `test-run:${readFileSync(resolve(root, "tests/fixtures/test-run-evidence/valid.sha256"), "utf8").trim()}`,
  );
});

void test("the actual executable README selects Marquette before general prose skips", () => {
  const source = planSourceChecks(["npm/marquette/README.md"]);
  assert.equal(source.js, true);
  assert.equal(source.tooling, true);
  const workspace = readJsWorkspace(root);
  const plan = planAffectedJs(workspace, ["npm/marquette/README.md"]);
  assert.ok(plan.packages.includes("npm/marquette"));
  assert.ok(plan.groups.includes("ui"));
  assert.equal(plan.scope, "affected");
  const schema = planAffectedJs(
    workspace,
    ["crates/vize_marquette/schema/application-contract.schema.json"],
    { packages: ["vize_marquette"], scope: "affected" },
  );
  assert.ok(schema.packages.includes("npm/marquette"));
  const other = planAffectedJs(workspace, ["npm/cli/README.md"]);
  assert.equal(other.scope, "none");
  for (const file of ["markdown-recipes.ts", "recipe-quality.ts"]) {
    const shared = planAffectedJs(workspace, [`tools/support/documentation/${file}`]);
    assert.ok(shared.packages.includes("npm/marquette"));
    assert.ok(shared.packages.includes("tools"));
  }
  for (const file of ["pnpm-pack-provider.ts", "vite-managed-pnpm.ts"]) {
    const shared = planAffectedJs(workspace, [`tools/support/compat/package-managers/${file}`]);
    assert.ok(shared.packages.includes("npm/marquette"));
    assert.ok(shared.packages.includes("tools"));
    assert.equal(shared.packages.includes("npm/framework/nuxt"), file === "pnpm-pack-provider.ts");
  }
  const adjacent = planAffectedJs(workspace, ["tools/support/compat/package-managers/unknown.ts"]);
  assert.ok(adjacent.packages.includes("tools"));
  assert.ok(!adjacent.packages.includes("npm/marquette"));
  assert.ok(!adjacent.packages.includes("npm/framework/nuxt"));
  const unknown = planAffectedJs(workspace, ["tools/support/documentation/unknown-reader.ts"]);
  assert.ok(unknown.packages.includes("tools"));
  assert.ok(!unknown.packages.includes("npm/marquette"));
});

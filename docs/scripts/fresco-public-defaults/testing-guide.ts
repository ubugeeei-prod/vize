/** Materialize exact displayed Fresco tests for the fresh public-package consumer. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { markdownRecipes } from "../../../tools/support/documentation/markdown-recipes.ts";
import { verifyRecipeQuality } from "../../../tools/support/documentation/recipe-quality.ts";

export const testingGuide = "docs/fresco/testing.md";
const root = resolve(import.meta.dirname, "../../..");

/** Every displayed TypeScript fence must be one admitted complete test module. */
export function frescoTestingGuideRecipes(source = readFileSync(join(root, testingGuide), "utf8")) {
  const recipes = markdownRecipes(source);
  assert.deepEqual(
    recipes.map(({ filename }) => filename),
    ["semantic-queries.test.ts", "frames-input.test.ts"],
    "Every displayed Fresco testing module must be enrolled",
  );
  return recipes;
}

/** Preserve displayed bytes and require root-owned formatting/lint before strict public typing. */
export async function materializeFrescoTestingGuide(consumer: string, evidence: string) {
  const recipes = frescoTestingGuideRecipes();
  const directory = join(evidence, "testing-guide");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "testing.md"), readFileSync(join(root, testingGuide)));
  const modules = recipes.map(({ filename, source }) => {
    const target = join(consumer, filename);
    writeFileSync(target, source);
    writeFileSync(join(directory, filename), source);
    return target;
  });
  const identities = recipes.map(({ filename, line, source }) => ({
    document: testingGuide,
    filename,
    line,
    sha256: createHash("sha256").update(source).digest("hex"),
  }));
  writeFileSync(join(directory, "modules.json"), `${JSON.stringify(identities, null, 2)}\n`);
  await verifyRecipeQuality(recipes, consumer, directory);
  return { modules, identities };
}

/** An exit-zero Node invocation must have executed both real tests, without skips or TODOs. */
export function verifyTestingGuideTap(output: string): void {
  assert.doesNotMatch(output, /\[Vue warn\]|\bWarning:/u, "Displayed tests must be warning-free");
  const executed = [...output.matchAll(/^ok [1-9]\d* - (.+)$/gmu)].map((match) => match[1]!);
  assert.deepEqual(
    executed.sort(),
    ["finds the save button", "records controlled input and its projections"],
    "Both named test bodies must execute; successful empty test files are not admission",
  );
  for (const [field, value] of [
    ["tests", 2],
    ["pass", 2],
    ["fail", 0],
    ["cancelled", 0],
    ["skipped", 0],
    ["todo", 0],
  ] as const) {
    const matches = [...output.matchAll(new RegExp(`^# ${field} (\\d+)$`, "gmu"))];
    assert.equal(matches.length, 1, `One actual Node ${field} summary is required`);
    assert.equal(Number(matches[0]![1]), value, `Actual displayed test ${field}`);
  }
}

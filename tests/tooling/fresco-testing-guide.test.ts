import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  frescoTestingGuideRecipes,
  testingGuide,
  verifyTestingGuideTap,
} from "../../docs/scripts/fresco-public-defaults/testing-guide.ts";

const root = resolve(import.meta.dirname, "../..");
const source = readFileSync(resolve(root, testingGuide), "utf8");

void test("the actual guide contains two complete named test modules with independent imports", () => {
  const recipes = frescoTestingGuideRecipes();
  assert.equal(recipes.length, 2);
  for (const recipe of recipes) {
    assert.ok(recipe.source.includes('from "node:assert/strict"'));
    assert.ok(recipe.source.includes('from "node:test"'));
    assert.ok(recipe.source.includes('from "vue"'));
    assert.ok(recipe.source.includes('from "@vizejs/fresco/testing"'));
  }
});

void test("unnamed, traversal, duplicated, extra and unsupported displayed tests fail enrollment", () => {
  for (const mutation of [
    source.replace(' filename="semantic-queries.test.ts"', ""),
    source.replace('filename="frames-input.test.ts"', 'filename="../escaped.test.ts"'),
    source.replace('filename="frames-input.test.ts"', 'filename="semantic-queries.test.ts"'),
    `${source}\n\n\`\`\`ts filename="extra.test.ts"\nexport {};\n\`\`\`\n`,
    source.replaceAll("```", "~~~"),
  ]) {
    assert.notEqual(mutation, source);
    assert.throws(() => frescoTestingGuideRecipes(mutation));
  }
});

void test("successful exit alone cannot admit missing, skipped, cancelled or TODO guide tests", () => {
  const summary = "# tests 2\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n";
  const valid =
    "ok 1 - finds the save button\nok 2 - records controlled input and its projections\n" + summary;
  verifyTestingGuideTap(valid);
  for (const mutation of [
    "",
    summary,
    "ok 1 - semantic-queries.test.ts\nok 2 - frames-input.test.ts\n" + summary,
    `${valid}${valid}`,
    valid.replace("# tests 2", "# tests 0"),
    valid.replace("# pass 2", "# pass 1"),
    `# [Vue warn]: invalid public prop\n${valid}`,
    ...["fail", "cancelled", "skipped", "todo"].map((name) =>
      valid.replace(`# ${name} 0`, `# ${name} 1`),
    ),
  ])
    assert.throws(() => verifyTestingGuideTap(mutation));
});

void test("Docs explicitly selects the declared workspace owner of its formatter and linter", () => {
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
    name: string;
    devDependencies: Record<string, string>;
  };
  assert.ok(manifest.devDependencies.oxfmt && manifest.devDependencies.oxlint);
  for (const filename of [
    "tools/ci/workflows/11-docs-build/workflow.pkl",
    ".github/workflows/11-docs-build.yml",
  ])
    assert.ok(
      readFileSync(resolve(root, filename), "utf8").includes(`--filter '${manifest.name}'`),
      `${filename}: the root provider owner must be selected`,
    );
});

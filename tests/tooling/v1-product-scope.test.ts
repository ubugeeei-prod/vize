import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { realProjectMatrix } from "../../tools/support/compat/github/real-project-matrix-plan.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";
import { productChannel } from "../../tools/support/release/product-channels.ts";

const root = path.resolve(import.meta.dirname, "../..");
const matrix = buildV1SupportMatrix(root);

void test("Glyph and Musea require actual cases and host rows on each Vue line", () => {
  for (const product of ["formatter", "musea"] as const) {
    assert.equal(productChannel(product), "v1-alpha");
    assert.ok(matrix.scope.included.includes(product));
    for (const vue of ["2.7", "3.x"]) {
      const applies = (row: { product: string; vue: string }) =>
        row.product === product && row.vue === vue;
      const sources = matrix.combinations.filter(applies);
      assert.deepEqual(
        sources.map(({ sourceKind }) => sourceKind).toSorted(),
        product === "formatter" ? ["art-vue", "vue"] : ["art-vue"],
      );
      assert.equal(matrix.caseSelectors.filter(applies).length, sources.length * 5);
      assert.equal(
        matrix.requiredRows.filter(applies).length,
        matrix.counts.hostRuntimeCombinations,
      );
    }
  }
  for (const product of ["ui", "fresco", "davinci", "dialects"] as const) {
    assert.equal(productChannel(product), "v2-preview");
    assert.ok(!matrix.scope.included.includes(product));
  }
});

void test("the v1 corpus retains all registry pins, secondary checker targets and non-SFC projects", () => {
  const corpus = matrix.realProjects;
  assert.equal(matrix.knownGaps.find(({ id }) => id === "real-projects")?.state, "blocking");
  const registry = JSON.parse(readFileSync(path.join(root, corpus.registry), "utf8")) as {
    projects: {
      id: string;
      revision: string;
      expectedVueFileCount?: number;
      typecheckPerformance?: { targets?: { id: string }[] };
    }[];
  };
  assert.equal(corpus.projectCount, registry.projects.length);
  assert.equal(corpus.projects.length, registry.projects.length);
  for (const fixture of registry.projects) {
    const targets = fixture.typecheckPerformance?.targets ?? [];
    assert.deepEqual(
      corpus.projects.find(({ id }) => id === fixture.id),
      {
        id: fixture.id,
        revision: fixture.revision,
        typecheckTargets: [fixture.id, ...targets.slice(1).map(({ id }) => `${fixture.id}@${id}`)],
        requiresNonSfcInputs: fixture.expectedVueFileCount === 0,
      },
    );
  }
  assert.equal(
    corpus.typecheckTargetCount,
    corpus.projects.flatMap((p) => p.typecheckTargets).length,
  );
});

void test("real-project binding covers every registered project once across all enforced shards", () => {
  const corpus = matrix.contentMapper.runtimeAndCorpus.find(
    (entry) => entry.id === "real-projects",
  );
  assert.ok(corpus);
  assert.equal(corpus.qualification, "bound");
  assert.equal(corpus.receipts.length, 22);
  assert.equal(new Set(corpus.receipts.map((receipt) => receipt.digest)).size, 22);
  const shards = realProjectMatrix(
    JSON.parse(readFileSync(path.join(root, matrix.realProjects.registry), "utf8")),
  );
  const ids = corpus.receipts.flatMap((receipt, index) => {
    assert.equal(receipt.artifact, "real-project-matrix-" + index);
    assert.equal(receipt.job, `real projects (${shards[index]!.name})`);
    assert.ok(receipt.steps.includes("Enforce typechecker baseline divergence"));
    assert.ok(receipt.steps.includes("Enforce all real-project surface verdicts"));
    const projects = /^real projects \((.+)\)$/u.exec(receipt.job);
    assert.ok(projects);
    return projects[1]!.split(", ");
  });
  assert.deepEqual(
    ids.toSorted(),
    matrix.realProjects.projects.map((project) => project.id).toSorted(),
  );
  assert.equal(matrix.realProjects.typecheckTargetCount, 164);
  assert.equal(
    matrix.realProjects.registrySha256,
    "4b579bccf8433c7c5a5e3cc66a4a23334fcaeb809dd9fdafa34a3f462af57548",
  );
});

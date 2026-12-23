import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "../five-case-receipts.ts";
import type { ProjectProduct } from "../project-five-case-receipts.ts";
import { buildV1SupportMatrix } from "../support-matrix.ts";
import { nuxt2Expectation, type Nuxt2Observation } from "./expected.ts";
import { NUXT2_VUE_FIXTURES, nuxt2Combinations } from "./plan.ts";

function selectors() {
  const matrix = buildV1SupportMatrix();
  const combinations = new Set(nuxt2Combinations(matrix).map(({ id }) => id));
  return matrix.caseSelectors.filter((row) => combinations.has(row.combinationId));
}

function packet(projects: Nuxt2Observation[], id: string) {
  const selector = selectors().find((row) => row.id === id);
  assert.ok(selector, id);
  const rows = projects
    .filter((project) => project.combination === selector.combinationId)
    .flatMap((project) => project.cases)
    .filter((row) => row.case === selector.case)
    .flatMap((row) => row.rows);
  assert.ok(rows.length > 0, id);
  return {
    diagnosticsSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        compiled: "bundles" in observed ? observed.bundles : observed.compiled,
        lint: "lint" in observed ? observed.lint.findings : null,
      })),
    ),
    authoredRangesSha256: digest(
      rows.map(({ topology, source, range }) => ({ topology, source, range })),
    ),
    editsSha256: digest(rows.map(({ topology, edit }) => ({ topology, edit }))),
    generatedOutputSha256: digest(rows.map(({ topology, observed }) => ({ topology, observed }))),
    orderingSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        order: ("bundles" in observed ? observed.bundles : observed.compiled).map(
          ({ name, errors }) => ({ name, errors }),
        ),
      })),
    ),
    exitBehaviorSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        status: observed.status,
        lint: "lint" in observed ? observed.lint.status : null,
      })),
    ),
  };
}

/** Nuxt 2 keeps its own compiler; Vize's module adds its lint to the build and the session. */
export const nuxt2Product: ProjectProduct<Nuxt2Observation> = {
  id: "nuxt2",
  worker: "nuxt2-five-case/worker.ts",
  target: ".",
  installs: Object.fromEntries(
    Object.values(NUXT2_VUE_FIXTURES).map((name) => [
      name,
      `tests/fixtures/qualification/v1-nuxt-five-case/${name}`,
    ]),
  ),
  // The worker reports through JSON, so an absent and an undefined key are equal.
  projects: () =>
    JSON.parse(
      JSON.stringify(nuxt2Combinations(buildV1SupportMatrix()).map(nuxt2Expectation)),
    ) as Nuxt2Observation[],
  selectors,
  packet,
};

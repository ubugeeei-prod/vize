import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "../five-case-receipts.ts";
import type { ProjectProduct } from "../project-five-case-receipts.ts";
import { buildV1SupportMatrix } from "../support-matrix.ts";
import { nuxtExpectation, type NuxtObservation } from "./expected.ts";
import { NUXT_VUE_FIXTURES, nuxtCombinations } from "./plan.ts";

function selectors() {
  const matrix = buildV1SupportMatrix();
  const combinations = new Set(nuxtCombinations(matrix).map(({ id }) => id));
  return matrix.caseSelectors.filter((row) => combinations.has(row.combinationId));
}

function packet(projects: NuxtObservation[], id: string) {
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
        error: "report" in observed ? observed.report : "error" in observed ? observed.error : null,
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
        order: "output" in observed ? (observed.output?.bundles ?? null) : null,
      })),
    ),
    exitBehaviorSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        status: "page" in observed ? observed.page.status : observed.status,
      })),
    ),
  };
}

export const nuxtProduct: ProjectProduct<NuxtObservation> = {
  id: "nuxt",
  worker: "nuxt-five-case/worker.ts",
  target: ".",
  installs: Object.fromEntries(
    Object.values(NUXT_VUE_FIXTURES).map((name) => [
      name,
      `tests/fixtures/qualification/v1-nuxt-five-case/${name}`,
    ]),
  ),
  // The worker reports through JSON, so an absent and an undefined key are equal.
  projects: () =>
    JSON.parse(
      JSON.stringify(nuxtCombinations(buildV1SupportMatrix()).map(nuxtExpectation)),
    ) as NuxtObservation[],
  selectors,
  packet,
};

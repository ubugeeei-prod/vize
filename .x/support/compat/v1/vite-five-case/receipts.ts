import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "../five-case-receipts.ts";
import type { ProjectProduct } from "../project-five-case-receipts.ts";
import { buildV1SupportMatrix } from "../support-matrix.ts";
import { viteExpectation, type ViteObservation } from "./expected.ts";
import { VITE_VUE_FIXTURES, viteCombinations } from "./plan.ts";

function selectors() {
  const matrix = buildV1SupportMatrix();
  const combinations = new Set(viteCombinations(matrix).map(({ id }) => id));
  return matrix.caseSelectors.filter((row) => combinations.has(row.combinationId));
}

function packet(projects: ViteObservation[], id: string) {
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
        error:
          "served" in observed ? observed.overlay : "error" in observed ? observed.error : null,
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
        order: "message" in observed ? observed.message : (observed.output?.modules ?? null),
      })),
    ),
    exitBehaviorSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        status: "served" in observed ? observed.served.status : observed.status,
      })),
    ),
  };
}

export const viteProduct: ProjectProduct<ViteObservation> = {
  id: "vite",
  worker: "vite-five-case/worker.ts",
  target: "npm/builder/vite",
  installs: Object.fromEntries(
    Object.values(VITE_VUE_FIXTURES).map((name) => [
      name,
      `tests/fixtures/qualification/v1-vite-five-case/${name}`,
    ]),
  ),
  // The worker reports through JSON, so an absent and an undefined key are equal.
  projects: () =>
    JSON.parse(
      JSON.stringify(viteCombinations(buildV1SupportMatrix()).map(viteExpectation)),
    ) as ViteObservation[],
  selectors,
  packet,
};

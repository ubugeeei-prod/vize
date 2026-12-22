import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "../five-case-receipts.ts";
import type { ProjectProduct } from "../project-five-case-receipts.ts";
import { buildV1SupportMatrix } from "../support-matrix.ts";
import { VITE_VUE_FIXTURES } from "../vite-five-case/plan.ts";
import { museaExpectation, type MuseaObservation } from "./expected.ts";
import { museaCombinations } from "./plan.ts";

function selectors() {
  const matrix = buildV1SupportMatrix();
  const combinations = new Set(museaCombinations(matrix).map(({ id }) => id));
  return matrix.caseSelectors.filter((row) => combinations.has(row.combinationId));
}

function packet(projects: MuseaObservation[], id: string) {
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
        error: "error" in observed ? observed.error : null,
        terminal: "terminal" in observed ? observed.terminal : null,
      })),
    ),
    authoredRangesSha256: digest(
      rows.map(({ topology, source, range }) => ({ topology, source, range })),
    ),
    editsSha256: digest(
      rows.map(({ topology, edit, observed }) => ({
        topology,
        edit,
        message: "message" in observed ? observed.message : null,
      })),
    ),
    generatedOutputSha256: digest(rows.map(({ topology, observed }) => ({ topology, observed }))),
    orderingSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        order: "output" in observed ? (observed.output?.modules ?? null) : observed.arts,
      })),
    ),
    exitBehaviorSha256: digest(
      rows.map(({ topology, observed }) => ({ topology, status: observed.status })),
    ),
  };
}

export const museaProduct: ProjectProduct<MuseaObservation> = {
  id: "musea",
  worker: "musea-five-case/worker.ts",
  target: ".",
  // The Vite rows pin the same Vue, Vite and hosts.
  installs: Object.fromEntries(
    museaCombinations(buildV1SupportMatrix())
      .map(({ vue }) => VITE_VUE_FIXTURES[vue]!)
      .map((name) => [name, `tests/fixtures/qualification/v1-vite-five-case/${name}`]),
  ),
  // The worker reports through JSON, so an absent and an undefined key are equal.
  projects: () =>
    JSON.parse(
      JSON.stringify(museaCombinations(buildV1SupportMatrix()).map(museaExpectation)),
    ) as MuseaObservation[],
  selectors,
  packet,
  museaIntegration: "vite-gallery",
};

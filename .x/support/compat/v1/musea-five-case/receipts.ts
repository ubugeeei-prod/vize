import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "../five-case-receipts.ts";
import type { ProjectProduct } from "../project-five-case-receipts.ts";
import { buildV1SupportMatrix } from "../support-matrix.ts";
import { VITE_VUE_FIXTURES } from "../vite-five-case/plan.ts";
import { museaExpectation, type MuseaObservation } from "./expected.ts";
import { integrationCombinations, museaCombinations, type MuseaPart } from "./plan.ts";

const combinationsOf = (part: MuseaPart) =>
  (part === "nuxt" ? integrationCombinations : museaCombinations)(buildV1SupportMatrix());

function selectors(part: MuseaPart) {
  const matrix = buildV1SupportMatrix();
  const combinations = new Set(combinationsOf(part).map(({ id }) => id));
  return matrix.caseSelectors.filter((row) => combinations.has(row.combinationId));
}

function packet(projects: MuseaObservation[], id: string) {
  const selector = selectors("vite-gallery").find((row) => row.id === id);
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

const product = (
  id: string,
  worker: string,
  part: MuseaPart,
): ProjectProduct<MuseaObservation> => ({
  id,
  worker,
  target: ".",
  // The Vite rows pin the same Vue, Vite and hosts.
  installs: Object.fromEntries(
    combinationsOf(part)
      .map(({ vue }) => VITE_VUE_FIXTURES[vue]!)
      .map((name) => [name, `tests/fixtures/qualification/v1-vite-five-case/${name}`]),
  ),
  // The worker reports through JSON, so an absent and an undefined key are equal.
  projects: () =>
    JSON.parse(
      JSON.stringify(combinationsOf(part).map((row) => museaExpectation(row, part))),
    ) as MuseaObservation[],
  selectors: () => selectors(part),
  packet,
  museaIntegration: part,
});

export const museaProduct = product("musea", "musea-five-case/worker.ts", "vite-gallery");
export const museaNuxtProduct = product("musea-nuxt", "musea-nuxt-five-case/worker.ts", "nuxt");

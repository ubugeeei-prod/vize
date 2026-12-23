import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "../five-case-receipts.ts";
import { integrationCombinations } from "../musea-five-case/plan.ts";
import type { ProjectProduct } from "../project-five-case-receipts.ts";
import { buildV1SupportMatrix } from "../support-matrix.ts";
import { VITE_VUE_FIXTURES } from "../vite-five-case/plan.ts";
import { editorExpectation, type EditorObservation } from "./expected.ts";

function selectors() {
  const matrix = buildV1SupportMatrix();
  const combinations = new Set(integrationCombinations(matrix).map(({ id }) => id));
  return matrix.caseSelectors.filter((row) => combinations.has(row.combinationId));
}

function packet(projects: EditorObservation[], id: string) {
  const selector = selectors().find((row) => row.id === id);
  assert.ok(selector, id);
  const rows = projects
    .filter((project) => project.combination === selector.combinationId)
    .flatMap((project) => project.cases)
    .filter((row) => row.case === selector.case)
    .flatMap((row) => row.rows);
  assert.ok(rows.length > 0, id);
  return {
    // The extension shows no message; Musea's parser says what is wrong with the file.
    diagnosticsSha256: digest(
      rows.map(({ topology, observed }) => ({
        topology,
        shown: observed.diagnostics,
        error: "error" in observed.parsed ? observed.parsed.error : null,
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
        order: observed.tokens.map(([text]) => text),
      })),
    ),
    exitBehaviorSha256: digest(
      rows.map(({ topology, observed }) => ({ topology, status: observed.status })),
    ),
  };
}

export const museaEditorProduct: ProjectProduct<EditorObservation> = {
  id: "musea-editor",
  worker: "musea-editor-five-case/worker.ts",
  target: ".",
  // The Vite rows pin the same Vue and Vite.
  installs: Object.fromEntries(
    integrationCombinations(buildV1SupportMatrix())
      .map(({ vue }) => VITE_VUE_FIXTURES[vue]!)
      .map((name) => [name, `tests/fixtures/qualification/v1-vite-five-case/${name}`]),
  ),
  // The worker reports through JSON, so an absent and an undefined key are equal.
  projects: () =>
    JSON.parse(
      JSON.stringify(integrationCombinations(buildV1SupportMatrix()).map(editorExpectation)),
    ) as EditorObservation[],
  selectors,
  packet,
  museaIntegration: "vscode-art",
};

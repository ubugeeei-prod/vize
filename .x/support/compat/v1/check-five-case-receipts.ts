import assert from "node:assert/strict";
import { checkProjects, checkSelectors, type CheckProject } from "./check-five-case.ts";
import { digestV1FiveCaseValue as digest } from "./five-case-receipts.ts";
import type { ProjectProduct } from "./project-five-case-receipts.ts";

function packet(projects: CheckProject[], id: string) {
  const rows = projects.flatMap((p) =>
    p.cases.filter((row) => row.id === id).map((row) => ({ row, control: p.control })),
  );
  assert.equal(rows.length, 1);
  const { row, control } = rows[0]!;
  const files = row.report.files;
  return {
    diagnosticsSha256: digest({ files, control: control.report }),
    authoredRangesSha256: digest(
      files.map(({ file, diagnostics }, index) => ({
        file,
        text: row.files[index]!.text,
        positions: diagnostics.map((d) => /^error:\d+:\d+/u.exec(d)![0]),
      })),
    ),
    editsSha256: digest(row.edits),
    generatedOutputSha256: digest({ report: row.report, progress: row.progress }),
    orderingSha256: digest({
      files: files.map((f) => f.file),
      programs: row.report.programs.map((p) => p.files),
      diagnostics: files.map((f) => f.diagnostics),
    }),
    exitBehaviorSha256: digest({ status: row.status, control: control.status }),
  };
}

export const checkProduct: ProjectProduct<CheckProject> = {
  id: "vize-check",
  worker: "check-five-case-worker.ts",
  projects: checkProjects,
  selectors: checkSelectors,
  packet,
};

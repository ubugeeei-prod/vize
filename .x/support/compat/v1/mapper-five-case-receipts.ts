import assert from "node:assert/strict";
import { digestV1FiveCaseValue as digest } from "./five-case-receipts.ts";
import { mapperProjects, mapperSelectors, type MapperProject } from "./mapper-five-case.ts";
import type { ProjectProduct } from "./project-five-case-receipts.ts";

function packet(projects: MapperProject[], id: string) {
  const rows = projects.flatMap((p) =>
    p.cases.filter((row) => row.id === id).map((row) => ({ row, control: p.control })),
  );
  assert.equal(rows.length, 1);
  const { row, control } = rows[0]!;
  const lines = row.stdout.split("\n").slice(0, -1);
  const positions = lines.map((line) => /^(.+)\((\d+),(\d+)\): /u.exec(line)!.slice(1));
  return {
    diagnosticsSha256: digest({ lines, control: control.stdout }),
    authoredRangesSha256: digest({ files: row.files, positions }),
    editsSha256: digest(row.edits),
    generatedOutputSha256: digest(row.stdout),
    orderingSha256: digest(positions.map(([file]) => file)),
    exitBehaviorSha256: digest({ status: row.status, control: control.status }),
  };
}

export const mapperProduct: ProjectProduct<MapperProject> = {
  id: "content-mapper",
  worker: "mapper-five-case-worker.ts",
  projects: mapperProjects,
  selectors: mapperSelectors,
  packet,
};
